// Splits each city block into lots. BMA land-ownership outlines that fit a block well become
// lots as they are. The rest of the block is split into estimated lots using building outlines
// and their road frontage. The app uses these lots when a click falls in a block larger than LOT_SPLIT_M2.
// Blocks that fail a check are left out; the app then uses its building-centre split.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { Delaunay } from 'd3-delaunay';
import { difference as rawDifference, intersection as rawIntersection, setPrecision, union as rawUnion } from 'polyclip-ts';
import {
  bounds, closest, contains, cross, crossings, distanceToLine, dot, lerp, length, lineDistanceToPolygon, overlaps,
  polygonArea, segments, signedArea, subtract, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { LOT_SPLIT_M2 } from '../src/plot/inspect.ts';
import { BOX, OUT } from './plot-env.mjs';
import { MIN_AREA_M2, openBuildingsArchive, readBuildings } from './plot-buildings.mjs';

const root = new URL('../../', import.meta.url);
const parcelsFile = new URL('pocs/poc-parcels/data/bma_city_data_silom_ownership.geojson', root);
const PARCEL_FIT = 0.9; // A BMA outline must lie this much inside one block to be used.
const PARCEL_OVERLAP = 0.1; // Of two overlapping outlines, the smaller is skipped above this share.
const STEP_M = 1; // Distance between points on a building outline. Larger steps give zigzag lot lines.
const INSET_M = 0.45;
const MAX_FRONTAGE_M = 35;
const BUILDING_CLEARANCE_M = 0.5;
const MIN_LOT_M2 = 35;
const MIN_LOT_WIDTH_M = 5; // An empty lot thinner than this (2 x area / perimeter) joins a neighbour.
const MIN_FRONTAGE_M = 2; // An empty lot with less road frontage joins a neighbour.
const CROSS_SHARE = 0.05; // A BMA outline that holds this share to 1 - this share of a building cuts it.
const CROSS_AREA_M2 = 3; // Or this much on both sides.
const SIMPLIFY_M = 0.35;
const MIN_PIECE_M2 = 5; // A piece of a building inside the block smaller than this is left where it is.
const PART_SHARE = 0.3; // A building counts for a block when its centre is inside, or this share of it (or MIN_AREA_M2) is.
const lumphiniPark = toMetres([100.54114, 13.72935]);

setPrecision(0.000001);

// polyclip-ts can throw on nearly coincident edges. Retry with the points snapped to 1, 5, then 20 cm.
const SNAP_STEPS_M = [0.01, 0.05, 0.2];
const snapDeep = (shape, step) => typeof shape[0] === 'number'
  ? [Math.round(shape[0] / step) * step, Math.round(shape[1] / step) * step]
  : shape.map(part => snapDeep(part, step));
const retrying = operation => (...shapes) => {
  try {
    return operation(...shapes);
  } catch (error) {
    for (const step of SNAP_STEPS_M) {
      try {
        return operation(...shapes.map(shape => snapDeep(shape, step)));
      } catch {
        // Try the next, coarser step.
      }
    }
    throw error;
  }
};
const difference = retrying(rawDifference);
const intersection = retrying(rawIntersection);
const union = retrying(rawUnion);

const snap = ring => ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
const closed = ring => [...ring, ring[0]];
const key = ([x, y]) => `${x.toFixed(5)},${y.toFixed(5)}`;
const shapeArea = shape => shape.reduce((total, polygon) => total + polygonArea(polygon), 0);

// Fast 2D uniform spatial grid for segment/polygon bounding boxes.
function makeEdgeGrid(edges, cellSize = 25) {
  const cells = new Map();
  for (const edge of edges) {
    const [w, s, e, n] = edge.box;
    const x0 = Math.floor(w / cellSize), x1 = Math.floor(e / cellSize);
    const y0 = Math.floor(s / cellSize), y1 = Math.floor(n / cellSize);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = (x + 100000) * 200000 + (y + 100000);
      let list = cells.get(k);
      if (!list) { list = []; cells.set(k, list); }
      list.push(edge);
    }
  }
  return {
    hasOverlap(box, pad = 0) {
      const x0 = Math.floor((box[0] - pad) / cellSize), x1 = Math.floor((box[2] + pad) / cellSize);
      const y0 = Math.floor((box[1] - pad) / cellSize), y1 = Math.floor((box[3] + pad) / cellSize);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const list = cells.get((x + 100000) * 200000 + (y + 100000));
        if (!list) continue;
        for (const edge of list) {
          if (overlaps(box, edge.box, pad)) return true;
        }
      }
      return false;
    },
    nearPoint(point, pad) {
      const x0 = Math.floor((point[0] - pad) / cellSize), x1 = Math.floor((point[0] + pad) / cellSize);
      const y0 = Math.floor((point[1] - pad) / cellSize), y1 = Math.floor((point[1] + pad) / cellSize);
      if (x0 === x1 && y0 === y1) return cells.get((x0 + 100000) * 200000 + (y0 + 100000)) ?? [];
      const seen = new Set();
      const out = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const list = cells.get((x + 100000) * 200000 + (y + 100000));
        if (!list) continue;
        for (const edge of list) {
          if (seen.has(edge)) continue;
          seen.add(edge);
          out.push(edge);
        }
      }
      return out;
    },
  };
}

function ringEdges(polygon) {
  return polygon.flatMap(ring => [...segments(ring)].map(([a, b]) => ({ a, b, box: bounds([[a, b]]) })));
}

// Fast O(V) Sutherland-Hodgman rectangle clipper.
// Reduces a 400-vertex city block to ~6 vertices around a small lot/building before calling polyclip-ts.
function clipRingToRect(ring, [x0, y0, x1, y1]) {
  let pts = ring.slice(0, -1);
  if (pts.length < 3) return null;
  const clip = (inside, intersect) => {
    const out = [];
    let prev = pts[pts.length - 1];
    let prevIn = inside(prev);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const currIn = inside(curr);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
    pts = out;
  };
  clip(p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]);
  if (pts.length < 3) return null;
  clip(p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]);
  if (pts.length < 3) return null;
  clip(p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]);
  if (pts.length < 3) return null;
  clip(p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]);
  if (pts.length < 3) return null;
  return [...pts, pts[0]];
}

function clipPolyToRect(polygon, box, pad = 1) {
  const rect = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  const outer = clipRingToRect(polygon[0], rect);
  if (!outer) return null;
  const out = [outer];
  for (let i = 1; i < polygon.length; i++) {
    const hole = clipRingToRect(polygon[i], rect);
    if (hole) out.push(hole);
  }
  return out;
}

// Fast exact check: is a polygon completely inside `container` without touching its boundary?
function strictlyInside(polygon, polyBox, container, containerGrid) {
  if (containerGrid.hasOverlap(polyBox, 0.02)) return false;
  return contains(polygon[0][0], container);
}

// Fast exact check: is a polygon completely disjoint from `container`?
function strictlyOutside(polygon, polyBox, container, containerGrid) {
  if (containerGrid.hasOverlap(polyBox, 0.02)) return false;
  return !contains(polygon[0][0], container);
}

function outlineSamples(building, block, neighbours) {
  const points = [];
  for (const ring of building.rings) {
    const direction = Math.sign(signedArea(ring));
    for (const [a, b] of segments(ring)) {
      const [dx, dy] = subtract(b, a);
      const span = Math.hypot(dx, dy);
      const count = Math.ceil(span / STEP_M);
      const offset = INSET_M * direction / span;
      for (let k = 0; k < count; k++) {
        const point = lerp(a, b, (k + 0.5) / count);
        const seed = [point[0] - dy * offset, point[1] + dx * offset];
        if (!contains(seed, [ring]) || (block && !contains(seed, block))) continue;
        if (neighbours.some(({ box, polygon }) => overlaps([...seed, ...seed], box) && contains(seed, polygon))) continue;
        points.push({ point, seed, insideBlock: !block || contains(point, block) });
      }
    }
  }
  return points;
}

function* frontageSamples(points, building, boundary, obstacles, interior) {
  const edges = boundary.filter(edge => overlaps(edge.box, building.box, MAX_FRONTAGE_M));
  const nearby = obstacles.filter(obstacle => obstacle.building !== building
    && overlaps(obstacle.box, building.box, MAX_FRONTAGE_M + obstacle.clearance));
  for (const { point, seed, insideBlock } of points) {
    if (!insideBlock) continue;
    const pointBox = [...point, ...point];
    let nearest;
    let distance = MAX_FRONTAGE_M;
    for (const { a, b, box, studyEdge } of edges) {
      if (!overlaps(pointBox, box, distance)) continue;
      const hit = closest(point, a, b);
      if (hit.dist >= distance) continue;
      distance = hit.dist;
      nearest = { ...hit, a, b, studyEdge, inside: cross(subtract(b, a), subtract(point, a)) * interior > 0 };
    }
    if (!nearest?.inside || nearest.studyEdge || nearest.fraction === 0 || nearest.fraction === 1 || distance < STEP_M) continue;
    if (dot(subtract(seed, point), subtract(nearest.hit, point)) >= 0) continue;
    const ray = [point, nearest.hit];
    const box = bounds([ray]);
    if (edges.some(({ a, b, box: edgeBox }) => a !== nearest.a && overlaps(box, edgeBox)
      && crossings(...ray, a, b).some(t => t > 0.001 && t < 0.999))) continue;
    if (nearby.some(obstacle => overlaps(obstacle.box, box, BUILDING_CLEARANCE_M)
      && lineDistanceToPolygon(ray, obstacle.polygon) <= BUILDING_CLEARANCE_M)) continue;
    for (let step = 0; step < distance; step += STEP_M) yield lerp(nearest.hit, point, step / distance);
  }
}

// Join the Voronoi cells of one building: edges shared by two of its cells cancel out,
// and the edges that are left form the outline of its lot.
function joinCells(cells) {
  const edges = new Map();
  for (const cell of cells) {
    for (let i = 1; i < cell.length; i++) {
      const a = cell[i - 1], b = cell[i];
      const ka = key(a), kb = key(b);
      if (ka === kb) continue;
      const reverse = `${kb}|${ka}`;
      if (edges.has(reverse)) edges.delete(reverse);
      else edges.set(`${ka}|${kb}`, { a, ka, kb });
    }
  }
  const from = new Map();
  for (const edge of edges.values()) {
    if (!from.has(edge.ka)) from.set(edge.ka, []);
    from.get(edge.ka).push(edge);
  }
  const rings = [];
  for (const list of from.values()) {
    while (list.length) {
      let edge = list.pop();
      const start = edge.ka;
      const ring = [edge.a];
      while (edge.kb !== start) {
        const next = from.get(edge.kb);
        if (!next?.length) throw new Error('open lot outline');
        edge = next.pop();
        ring.push(edge.a);
      }
      if (ring.length >= 3) rings.push(closed(ring));
    }
  }
  const turn = Math.sign(cells.reduce((sum, cell) => sum + signedArea(cell), 0));
  const outers = rings.filter(ring => Math.sign(signedArea(ring)) === turn);
  const holes = rings.filter(ring => Math.sign(signedArea(ring)) !== turn);
  return { outers: outers.map(ring => [ring]), holes: holes.map(ring => [ring]) };
}

function dissolve(polygons) {
  if (!polygons.length) return [];
  if (polygons.length === 1) return polygons;
  try {
    return union(...polygons);
  } catch {
    let shape = [];
    for (let i = 0; i < polygons.length; i += 32) shape = union(shape, ...polygons.slice(i, i + 32));
    return shape;
  }
}

function splitBlock(block, buildings, nearbyBuildings, whole, studyEdges, debug = false) {
  const [x0, y0, x1, y1] = bounds(block);
  const owners = [];
  const points = [];
  const seen = new Set();
  const add = (samples, index) => {
    for (const point of samples) {
      const cell = `${Math.round(point[0] * 20)},${Math.round(point[1] * 20)}`;
      if (seen.has(cell)) continue;
      seen.add(cell);
      points.push(point);
      owners.push(index);
    }
  };
  const [outer] = block;
  const wholeGrid = makeEdgeGrid(ringEdges(whole), 25);
  const nearWholeEdge = point => wholeGrid.nearPoint(point, 0.06).some(({ a, b }) => closest(point, a, b).dist < 0.05);
  const boundary = block.flatMap(ring => [...segments(ring)]).map(([a, b]) => ({
    a, b, box: bounds([[a, b]]),
    studyEdge: studyEdges.some((edge, i) => Math.abs(a[i % 2] - edge) < 0.02 && Math.abs(b[i % 2] - edge) < 0.02)
      || !nearWholeEdge(lerp(a, b, 0.5)),
  }));
  const obstacles = nearbyBuildings.flatMap(building => building.rings.map(ring =>
    ({ building, polygon: [ring], box: bounds([ring]), clearance: BUILDING_CLEARANCE_M })));
  const outlines = buildings.map(building => outlineSamples(building,
    boundary.some(edge => overlaps(edge.box, building.box)) ? block : null,
    obstacles.filter(obstacle => obstacle.building !== building && overlaps(obstacle.box, building.box))));
  outlines.forEach((outline, i) => add(outline.length ? outline.map(({ seed }) => seed) : [buildings[i].point], i));
  const interior = Math.sign(signedArea(outer));
  buildings.forEach((building, index) => add(
    frontageSamples(outlines[index], building, boundary, obstacles, interior), index,
  ));
  const voronoi = Delaunay.from(points).voronoi([x0 - 1, y0 - 1, x1 + 1, y1 + 1]);
  const cells = buildings.map(() => []);
  points.forEach((_, i) => {
    const cell = voronoi.cellPolygon(i);
    if (cell) cells[owners[i]].push(cell);
  });
  const outline = block.map(snap);
  const outlineGrid = makeEdgeGrid(ringEdges(outline), 25);
  return cells.map(list => {
    if (!list.length) return [];
    try {
      const { outers, holes } = joinCells(list);
      const snappedOuters = outers.map(polygon => polygon.map(snap));
      const oBox = bounds(snappedOuters.flat());
      let lot;
      // Fast path: if all outer rings lie strictly inside the block boundary, skip polyclip intersection.
      if (snappedOuters.length === 1 && strictlyInside(snappedOuters[0], oBox, outline, outlineGrid)) {
        lot = snappedOuters;
      } else {
        const localOutline = outline[0].length > 24 ? clipPolyToRect(outline, oBox, 1) : outline;
        lot = localOutline ? intersection(localOutline, snappedOuters) : [];
      }
      const result = holes.length ? difference(lot, ...holes.map(polygon => polygon.map(snap))) : lot;
      const cellArea = shapeArea(list.map(cell => [cell]));
      if (shapeArea(result) <= cellArea + 1 && (result.length || !outers.length)) return result;
    } catch {
      // Cells at a junction can produce a pinched outline. Union the cells directly.
    }
    if (debug) console.log(`Joining ${list.length} cells with polygon union`);
    return intersection(outline, dissolve(list.map(cell => [snap(cell)])));
  });
}

function pointInside(polygon) {
  const [x0, y0, x1, y1] = bounds(polygon);
  const y = (y0 + y1) / 2;
  const xs = polygon.flatMap(ring => [...segments(ring)].filter(([a, b]) => (a[1] <= y) !== (b[1] <= y))
    .map(([a, b]) => lerp(a, b, (y - a[1]) / (b[1] - a[1]))[0])).sort((a, b) => a - b);
  let best = [(x0 + x1) / 2, y];
  let widest = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > widest) { widest = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y]; }
  }
  return best;
}

function partInBlock(building, outline, outlineBox, outlineSnap, outlineGrid) {
  if (contains(building.point, outline)) return building;
  if (!overlaps(building.box, outlineBox)) return null;
  // If no edge of outline touches building.box and no ring start of building is inside outline, they are disjoint.
  if (!outlineGrid.hasOverlap(building.box, 0.05) && !building.rings.some(ring => contains(ring[0], outline))) return null;
  try {
    const localOutline = outlineSnap[0].length > 24 ? clipPolyToRect(outlineSnap, building.box, 1) : outlineSnap;
    if (!localOutline) return null;
    const part = intersection(localOutline, building.shape.map(polygon => polygon.map(snap)));
    const area = shapeArea(part);
    if (area < MIN_AREA_M2 && area < building.area * PART_SHARE) return null;
    const rings = part.map(([ring]) => ring);
    const largest = part.reduce((best, polygon) => polygonArea(polygon) > polygonArea(best) ? polygon : best);
    return { ...building, shape: part, rings, box: bounds(rings), area, point: pointInside(largest) };
  } catch {
    return null;
  }
}

function edgesOf(rings) {
  return rings.flatMap(ring => [...segments(ring)].flatMap(([a, b]) => {
    const span = length(subtract(b, a));
    return span > 0 ? [{ a, b, span, box: bounds([[a, b]]) }] : [];
  }));
}

function sharedLength(first, second) {
  let total = 0;
  for (const { a, b, span, box } of first) for (const edge of second) {
    if (!overlaps(box, edge.box, 0.02)) continue;
    const delta = subtract(b, a);
    if (Math.abs(cross(delta, subtract(edge.a, a))) > span * 0.02
      || Math.abs(cross(delta, subtract(edge.b, a))) > span * 0.02) continue;
    const from = closest(edge.a, a, b).fraction;
    const to = closest(edge.b, a, b).fraction;
    total += Math.abs(to - from) * span;
  }
  return total;
}

function mergeFragments(pieces, stats) {
  const lots = pieces.map(({ polygon, building }) => {
    const area = polygonArea(polygon);
    const box = bounds(polygon);
    let keep = false;
    if (building && overlaps(box, building.box)) {
      try {
        keep = contains(building.point, polygon)
          || shapeArea(intersection(polygon.map(snap), building.shape.map(part => part.map(snap)))) >= MIN_AREA_M2;
      } catch {
        keep = contains(building.point, polygon);
      }
    }
    return { edges: null, box, area, keep, pieces: [polygon], neighbours: new Map() };
  });
  const getEdges = lot => (lot.edges ??= edgesOf(lot.pieces[0]));
  // Sort by box[0] for sweep-line early exit on x-overlap.
  const ordered = [...lots].sort((a, b) => a.box[0] - b.box[0]);
  for (let i = 0; i < ordered.length; i++) {
    const lot = ordered[i];
    const maxX = lot.box[2] + 0.02;
    for (let j = i + 1; j < ordered.length && ordered[j].box[0] <= maxX; j++) {
      const other = ordered[j];
      if (lot.keep && other.keep) continue;
      if (!overlaps(lot.box, other.box, 0.02)) continue;
      const shared = sharedLength(getEdges(lot), getEdges(other));
      if (shared < 0.1) continue;
      lot.neighbours.set(other, shared);
      other.neighbours.set(lot, shared);
    }
  }
  lots.sort((a, b) => a.area - b.area);
  for (const lot of lots) {
    if (lot.keep || !lot.neighbours.size) continue;
    const [target] = [...lot.neighbours].reduce((best, entry) => entry[1] > best[1] ? entry : best);
    target.pieces.push(...lot.pieces);
    target.neighbours.delete(lot);
    for (const [other, shared] of lot.neighbours) {
      other.neighbours.delete(lot);
      if (other === target) continue;
      const combined = (target.neighbours.get(other) ?? 0) + shared;
      target.neighbours.set(other, combined);
      other.neighbours.set(target, combined);
    }
    lot.pieces = [];
    lot.neighbours.clear();
    stats.mergedFragments++;
  }
  return lots.flatMap(({ pieces }) => pieces.length > 1 ? dissolve(pieces) : pieces);
}

function quantize(ring) {
  const out = [];
  for (const [x, y] of ring.slice(0, -1)) {
    const point = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    const last = out[out.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out.length >= 3 ? closed(out) : [];
}

function roundLot(polygon) {
  const [outer, ...holes] = polygon.map(quantize);
  if (!outer.length) return [];
  const rings = [outer, ...holes.filter(ring => ring.length)];
  if (validPlot(rings)) return [rings];
  const repaired = union([rings]).map(part => part.map(quantize).filter(ring => ring.length));
  return repaired.flatMap(part => {
    if (!part.length || polygonArea(part) < 1) return [];
    if (validPlot(part)) return [part];
    return openPinches(part);
  });
}

function openPinches(polygon) {
  const points = new Map();
  for (const [i, ring] of polygon.entries()) {
    const edges = [...segments(ring)];
    for (const [j, [a, b]] of edges.entries()) {
      const later = edges.slice(j + 2, j === 0 ? -1 : undefined);
      for (const [c, d] of [...later, ...polygon.slice(0, i).flatMap(ring => [...segments(ring)])]) {
        for (const t of crossings(a, b, c, d)) {
          const point = lerp(a, b, t);
          points.set(key(point), point);
        }
      }
    }
    for (const point of i ? ring.slice(0, -1) : []) {
      if (polygon.slice(0, i).some(earlier => distanceToLine(point, earlier) < 0.02)) points.set(key(point), point);
    }
  }
  if (!points.size) return [];
  for (const r of [0.16, 0.5, 1]) {
    const cuts = [...points.values()].map(([x, y]) => [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r], [x - r, y - r]]]);
    const parts = difference(polygon, ...cuts).map(part => part.map(quantize).filter(ring => ring.length))
      .filter(part => part.length && validPlot(part));
    if (parts.length) return parts;
  }
  return [];
}

function simplifyLine(line) {
  const keep = new Set([0, line.length - 1]);
  function visit(start, end) {
    let farthest = -1;
    let distance = SIMPLIFY_M;
    for (let i = start + 1; i < end; i++) {
      const offset = closest(line[i], line[start], line[end]).dist;
      if (offset <= distance) continue;
      distance = offset;
      farthest = i;
    }
    if (farthest < 0) return;
    keep.add(farthest);
    visit(start, farthest);
    visit(farthest, end);
  }
  visit(0, line.length - 1);
  return line.filter((_, i) => keep.has(i));
}

function simplifySharedEdges(lots) {
  const links = new Map();
  for (const polygon of lots) for (const ring of polygon) for (const [a, b] of segments(ring)) {
    const ka = key(a), kb = key(b);
    if (!links.has(ka)) links.set(ka, new Map());
    if (!links.has(kb)) links.set(kb, new Map());
    const count = (links.get(ka).get(kb) ?? 0) + 1;
    links.get(ka).set(kb, count);
    links.get(kb).set(ka, count);
  }
  const canRemove = point => {
    const neighbours = links.get(key(point));
    return neighbours.size === 2 && [...neighbours.values()].every(count => count === 2);
  };
  const simplified = new Map();
  const candidates = lots.map(polygon => polygon.map(ring => {
    const first = ring.findIndex(point => !canRemove(point));
    if (first < 0) return ring;
    const points = closed([...ring.slice(first, -1), ...ring.slice(0, first)]);
    const result = [points[0]];
    let start = 0;
    for (let end = 1; end < points.length; end++) {
      if (canRemove(points[end])) continue;
      if (end === start + 1) {
        result.push(points[end]);
      } else {
        const reverse = key(points[start + 1]) > key(points[end - 1])
          || (key(points[start + 1]) === key(points[end - 1]) && key(points[start]) > key(points[end]));
        const line = points.slice(start, end + 1);
        if (reverse) line.reverse();
        const id = line.map(key).join('|');
        if (!simplified.has(id)) simplified.set(id, simplifyLine(line));
        const shared = simplified.get(id);
        result.push(...(reverse ? [...shared].reverse() : shared).slice(1));
      }
      start = end;
    }
    return result;
  }));
  return candidates.every((polygon, i) => validPlot(polygon)
    && polygon.every((ring, j) => signedArea(ring) * signedArea(lots[i][j]) > 0)) ? candidates : lots;
}

function centreLots(block, buildings) {
  const [x0, y0, x1, y1] = bounds(block);
  const voronoi = Delaunay.from(buildings.map(building => building.point)).voronoi([x0 - 1, y0 - 1, x1 + 1, y1 + 1]);
  return buildings.map((_, i) => {
    const cell = voronoi.cellPolygon(i);
    return cell ? intersection(block, [snap(cell)]) : [];
  });
}

function prepareLots(block, lots, buildings, stats, debug) {
  const area = polygonArea(block);
  const pieces = lots.flatMap((polygons, i) => polygons
    .filter(polygon => polygonArea(polygon) > 0)
    .map(polygon => ({ polygon, building: buildings[i] })));
  const present = shapeArea(pieces.map(({ polygon }) => polygon));
  const gaps = present < area * 0.998
    ? difference(block, dissolve(pieces.map(({ polygon }) => polygon))).filter(polygon => polygonArea(polygon) >= 1)
    : [];
  pieces.push(...gaps.map(polygon => ({ polygon })));
  const mergeStats = { mergedFragments: 0 };
  const merged = mergeFragments(pieces, mergeStats);
  const rounded = merged.map(roundLot);
  const good = rounded.flat();
  const covered = shapeArea(good);
  const dropped = rounded.filter(parts => !parts.length).length;
  if (debug) console.log({ coverage: [area, present, shapeArea(merged), covered], dropped });
  if (Math.abs(covered - area) >= area * 0.01) throw new Error(`coverage: lots cover ${Math.round(covered)} of ${Math.round(area)} m²`);
  stats.dropped += dropped;
  stats.filledGaps += gaps.length;
  stats.mergedFragments += mergeStats.mergedFragments;
  return simplifySharedEdges(good);
}

function encodeRing(ring) {
  const out = [];
  let px = 0, py = 0;
  for (const [x, y] of ring.slice(0, -1)) {
    const qx = Math.round(x * 10), qy = Math.round(y * 10);
    out.push(qx - px, qy - py);
    px = qx; py = qy;
  }
  return out;
}

const perimeter = polygon => polygon.reduce((sum, ring) =>
  sum + [...segments(ring)].reduce((total, [a, b]) => total + length(subtract(b, a)), 0), 0);

function roadFrontage(polygon, wholeGrid, studyEdges) {
  let total = 0;
  for (const ring of polygon) for (const [a, b] of segments(ring)) {
    const segBox = bounds([[a, b]]);
    if (!wholeGrid.hasOverlap(segBox, 0.35)) continue;
    const span = length(subtract(b, a));
    const count = Math.max(1, Math.ceil(span / 0.5));
    for (let k = 0; k < count; k++) {
      const point = lerp(a, b, (k + 0.5) / count);
      if (studyEdges.some((edge, i) => Math.abs(point[i % 2] - edge) < 0.3)) continue;
      if (wholeGrid.nearPoint(point, 0.35).some(({ a: ea, b: eb }) => closest(point, ea, eb).dist < 0.3)) total += span / count;
    }
  }
  return total;
}

// Fast exact check: is `inner` strictly inside `outer` (no edge of `outer` overlaps `innerBox`, and a vertex of `inner` is inside `outer`)?
function polyStrictlyContains(outer, inner, innerBox) {
  for (const ring of outer) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const minX = a[0] < b[0] ? a[0] : b[0], maxX = a[0] > b[0] ? a[0] : b[0];
      if (maxX < innerBox[0] - 0.02 || minX > innerBox[2] + 0.02) continue;
      const minY = a[1] < b[1] ? a[1] : b[1], maxY = a[1] > b[1] ? a[1] : b[1];
      if (maxY < innerBox[1] - 0.02 || minY > innerBox[3] + 0.02) continue;
      return false;
    }
  }
  return contains(inner[0][0], outer);
}

function hasHeldBuilding(polygon, polyBox, buildings, skip) {
  const overlapping = [];
  for (const building of buildings) {
    if (building === skip || !overlaps(building.box, polyBox)) continue;
    if (contains(building.point, polygon)) return true;
    overlapping.push(building);
  }
  for (const building of overlapping) {
    if (shapeArea(intersection(polygon, building.shape)) >= MIN_AREA_M2) return true;
  }
  return false;
}

function joinLots(target, ...parts) {
  try {
    const joined = union(target, ...parts);
    const rounded = joined.length === 1 ? roundLot(joined[0]) : [];
    return rounded.length === 1 ? rounded[0] : null;
  } catch {
    return null;
  }
}

function mergeEmpty(lots, buildings, wholeGrid, studyEdges, stats) {
  for (const lot of lots) {
    lot.box ??= bounds(lot.polygon);
    lot.edges = null;
    lot.empty = !lot.parcel && !hasHeldBuilding(lot.polygon, lot.box, buildings);
    lot.area = polygonArea(lot.polygon);
    lot.frontage = null;
  }
  const getEdges = lot => (lot.edges ??= edgesOf(lot.polygon));
  const poor = lot => {
    lot.frontage ??= roadFrontage(lot.polygon, wholeGrid, studyEdges);
    return lot.area < MIN_LOT_M2 || 2 * lot.area / perimeter(lot.polygon) < MIN_LOT_WIDTH_M || lot.frontage < MIN_FRONTAGE_M;
  };
  for (const lot of [...lots].sort((a, b) => a.area - b.area)) {
    if (lot.gone || !lot.empty || !poor(lot)) continue;
    const box = lot.box;
    const edges = getEdges(lot);
    let target = null;
    let longest = 0.1;
    for (const other of lots) {
      if (other === lot || other.gone || !overlaps(box, other.box, 0.02)) continue;
      const shared = sharedLength(edges, getEdges(other));
      if (shared <= longest) continue;
      target = other;
      longest = shared;
    }
    const polygon = target && joinLots(target.polygon, lot.polygon);
    if (!polygon) continue;
    target.polygon = polygon;
    target.box = bounds(polygon);
    target.edges = null;
    target.area = polygonArea(polygon);
    target.frontage = null;
    lot.gone = true;
    stats.mergedEmpty++;
  }
  return lots.filter(lot => !lot.gone);
}

function giveToNeighbours(orphans, lots, wholeGrid, studyEdges, stats) {
  for (const orphan of orphans.sort((a, b) => polygonArea(a) - polygonArea(b))) {
    const box = bounds(orphan);
    const edges = edgesOf(orphan);
    const options = [];
    for (const other of lots) {
      if (other.gone || other.parcel || !overlaps(box, other.box, 0.02)) continue;
      const shared = sharedLength(edges, edgesOf(other.polygon));
      if (shared > 0.1) options.push({ other, shared, road: roadFrontage(other.polygon, wholeGrid, studyEdges) >= MIN_FRONTAGE_M });
    }
    options.sort((a, b) => Number(b.road) - Number(a.road) || b.shared - a.shared);
    const joined = options.map(({ other }) => [other, joinLots(other.polygon, orphan)]).find(([, polygon]) => polygon);
    if (joined) {
      joined[0].polygon = joined[1];
      joined[0].box = bounds(joined[1]);
      joined[0].edges = null;
      stats.orphanPieces++;
    } else {
      lots.push({ polygon: orphan, box, edges: null });
    }
  }
}

function claimSplitBuildings(lots, buildings, whole, wholeBox, wholeGrid, studyEdges, stats) {
  for (const lot of lots) lot.box ??= bounds(lot.polygon);
  const big = buildings.filter(building => building.area >= MIN_AREA_M2 && overlaps(building.box, wholeBox));
  const pieces = [];
  for (const building of big.sort((a, b) => b.area - a.area)) {
    for (const footprint of building.shape) {
      const fbox = building.shape.length === 1 ? building.box : bounds(footprint);
      if (!overlaps(fbox, wholeBox)) continue;
      // Fast path: skip polyclip intersection when footprint does not touch whole's boundary.
      if (strictlyInside(footprint, fbox, whole, wholeGrid)) {
        pieces.push({ building, footprint, box: fbox, area: building.shape.length === 1 ? building.area : polygonArea(footprint) });
      } else if (!strictlyOutside(footprint, fbox, whole, wholeGrid)) {
        const localWhole = whole[0].length > 24 ? clipPolyToRect(whole, fbox, 1) : whole;
        if (!localWhole) continue;
        for (const clipped of intersection(localWhole, footprint)) {
          const area = polygonArea(clipped);
          if (area >= MIN_PIECE_M2) pieces.push({ building, footprint: clipped, box: bounds(clipped), area });
        }
      }
    }
  }
  for (const { building, footprint, box, area: fpArea } of pieces) {
    if (fpArea < MIN_PIECE_M2) continue;
    const candidates = [];
    let centreIdx = -1;
    for (const lot of lots) {
      if (lot.gone || !overlaps(lot.box, box)) continue;
      if (centreIdx < 0 && contains(building.point, lot.polygon)) centreIdx = candidates.length;
      candidates.push(lot);
    }
    if (candidates.length < 2) continue;
    // Check the lot containing the building centre first; if it strictly contains footprint (or holds >= fpArea - 0.1), building is not split!
    if (centreIdx > 0) {
      const tmp = candidates[0];
      candidates[0] = candidates[centreIdx];
      candidates[centreIdx] = tmp;
    }
    if (polyStrictlyContains(candidates[0].polygon, footprint, box)) continue;
    const firstArea = shapeArea(intersection(candidates[0].polygon, footprint));
    if (firstArea >= fpArea - 0.1) continue;
    const parts = firstArea > 0.5 ? [{ lot: candidates[0], area: firstArea }] : [];
    let accounted = firstArea;
    for (let i = 1; i < candidates.length; i++) {
      if (fpArea - accounted <= 0.1) break;
      const a = shapeArea(intersection(candidates[i].polygon, footprint));
      if (a > 0.5) { parts.push({ lot: candidates[i], area: a }); accounted += a; }
    }
    if (parts.length < 2) continue;
    parts.sort((a, b) => b.area - a.area);
    if (parts[0].lot.parcel) continue;
    const main = parts[0].lot;
    const orphans = [];
    let waiting = parts.slice(1).map(({ lot }) => lot).filter(lot => !lot.parcel);
    for (let pass = 0; pass < 2 && waiting.length; pass++) {
      const next = [];
      for (const lot of waiting) {
        const joined = joinLots(main.polygon, ...intersection(lot.polygon, footprint));
        if (!joined) { next.push(lot); continue; }
        main.polygon = joined;
        main.box = bounds(joined);
        main.edges = null;
        stats.movedBuildingParts++;
        const rest = difference(lot.polygon, footprint).flatMap(polygon => roundLot(polygon));
        const keeps = rest.filter(polygon => hasHeldBuilding(polygon, bounds(polygon), big, building));
        if (keeps.length) {
          lot.polygon = keeps[0];
          lot.box = bounds(keeps[0]);
          lot.edges = null;
          lots.push(...keeps.slice(1).map(polygon => ({ polygon, box: bounds(polygon), edges: null })));
        } else {
          lot.gone = true;
        }
        orphans.push(...rest.filter(polygon => !keeps.includes(polygon)));
      }
      waiting = next;
    }
    giveToNeighbours(orphans, lots, wholeGrid, studyEdges, stats);
  }
  return lots.filter(lot => !lot.gone);
}

export async function loadLotsShared() {
  const [pmtiles, rawParcels] = await Promise.all([
    openBuildingsArchive(),
    readFile(parcelsFile, 'utf8').then(JSON.parse),
  ]);
  const allParcels = rawParcels.features.flatMap(({ geometry, properties }) =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map(coordinates => {
      const shape = coordinates.map(ring => snap(ring.map(toMetres)));
      return { shape, box: bounds(shape), area: polygonArea(shape), id: properties.OBJECTID };
    }));
  return { pmtiles, allParcels, close: () => pmtiles.close() };
}

export async function buildLots({
  box = BOX,
  out = OUT,
  only = process.env.BLOCK ? Number(process.env.BLOCK) : null,
  shared = null,
  logGzip = false,
} = {}) {
  const started = Date.now();
  const ownedShared = !shared;
  const data = shared ?? await loadLotsShared();
  try {
    const studyEdges = [...toMetres(box.slice(0, 2)), ...toMetres(box.slice(2))];
    const boxMetres = studyEdges;
    const output = new URL('lots.json', out);
    const blocksFile = JSON.parse(await readFile(new URL('blocks.geojson', out), 'utf8'));
    const PROF = Boolean(process.env.PLOT_PROFILE);
    const T = { readBuildings: 0, partInBlock: 0, splitBlock: 0, prepareLots: 0, claimSplit: 0, mergeEmpty: 0 };
    const timed = (k, fn) => { if (!PROF) return fn(); const s = performance.now(); const r = fn(); T[k] += performance.now() - s; return r; };
    const _tb = performance.now();
    const buildings = await readBuildings(box, data.pmtiles);
    T.readBuildings += performance.now() - _tb;
    const usedParcels = new Set();
    const cutParcels = new Set();
    const parcelPolygons = data.allParcels.filter(parcel => overlaps(parcel.box, boxMetres));

    function cutsBuilding(shape, outline, bBox) {
      for (const building of buildings) {
        if (building.area < MIN_AREA_M2 || !overlaps(building.box, bBox)) continue;
        const inBlock = shapeArea(intersection(outline, building.shape));
        if (inBlock < MIN_AREA_M2) continue;
        const inside = shapeArea(intersection(shape, building.shape));
        const outside = inBlock - inside;
        if ((inside > inBlock * CROSS_SHARE && inside < inBlock * (1 - CROSS_SHARE))
          || (inside > CROSS_AREA_M2 && outside > CROSS_AREA_M2)) return true;
      }
      return false;
    }

    function blockParcels(outline, bBox) {
      if (!parcelPolygons.length) return [];
      const found = [];
      for (const polygon of parcelPolygons) {
        if (!overlaps(polygon.box, bBox)) continue;
        const clipped = intersection(outline, polygon.shape);
        const area = shapeArea(clipped);
        if (area < polygon.area * PARCEL_FIT || polygon.area < MIN_LOT_M2) continue;
        if (cutsBuilding(clipped, outline, bBox)) { cutParcels.add(polygon.id); continue; }
        found.push(...clipped.map(shape => ({ shape, area: polygonArea(shape), id: polygon.id })));
      }
      const kept = [];
      for (const parcel of found.sort((a, b) => b.area - a.area)) {
        const others = kept.map(({ shape }) => shape);
        const overlap = others.reduce((sum, shape) => sum + shapeArea(intersection(parcel.shape, shape)), 0);
        if (overlap > parcel.area * PARCEL_OVERLAP) continue;
        const trimmed = overlap > 0 ? difference(parcel.shape, ...others) : [parcel.shape];
        kept.push(...trimmed.map(shape => ({ shape, id: parcel.id })));
      }
      for (const { id } of kept) usedParcels.add(id);
      return kept.flatMap(({ shape }) => roundLot(shape));
    }

    const features = [];
    const stats = { blocks: 0, split: 0, whole: 0, failed: 0, lots: 0, dropped: 0, filledGaps: 0, mergedFragments: 0, centreFallback: 0, wholeFallback: 0, parcels: 0, slivers: 0, mergedEmpty: 0, movedBuildingParts: 0, orphanPieces: 0 };
    for (const { geometry, properties } of blocksFile.features) {
      if (only !== null && properties.id !== only) continue;
      stats.blocks++;
      const block = geometry.coordinates.map(ring => ring.map(toMetres));
      const area = polygonArea(block);
      const bBox = bounds(block);
      if (overlaps(bBox, [...lumphiniPark, ...lumphiniPark]) && contains(lumphiniPark, block)) {
        const park = roundLot(block);
        if (park.length === 1) {
          const simplified = park[0].map(simplifyLine);
          const outline = validPlot(simplified) && Math.abs(polygonArea(simplified) - area) < area * 0.001
            ? simplified : park[0];
          features.push([properties.id, [outline.map(encodeRing)]]);
          stats.whole++;
          stats.lots++;
          continue;
        }
      }
      if (area <= LOT_SPLIT_M2) { stats.whole++; continue; }
      try {
        const whole = block.map(snap);
        const wholeBox = bounds(whole);
        const wholeGrid = makeEdgeGrid(ringEdges(whole), 25);
        const debug = only !== null;
        const parcels = blockParcels(whole, bBox);
        const nearby = buildings.filter(building => overlaps(building.box, bBox));
        const rest = parcels.length ? difference(whole, ...parcels) : [block];
        const lots = [];
        for (const outline of rest) {
          const outlineBox = rest.length === 1 && !parcels.length ? bBox : bounds(outline);
          const outlineSnap = rest.length === 1 && !parcels.length ? whole : outline.map(snap);
          const outlineGrid = rest.length === 1 && !parcels.length ? wholeGrid : makeEdgeGrid(ringEdges(outlineSnap), 25);
          const parts = new Map();
          for (const building of nearby) {
            const part = building.area >= MIN_AREA_M2 && timed('partInBlock', () => partInBlock(building, outline, outlineBox, outlineSnap, outlineGrid));
            if (part) parts.set(building, part);
          }
          const inside = [...parts.values()];
          const around = nearby.map(building => parts.get(building) ?? building);
          if (inside.length >= 2) {
            try {
              const _sp = timed('splitBlock', () => splitBlock(outline, inside, around, whole, studyEdges, debug));
              lots.push(...timed('prepareLots', () => prepareLots(outlineSnap, _sp, inside, stats, debug)));
            } catch (error) {
              if (debug) console.warn(error.stack);
              console.warn(`block ${properties.id}: using building centres (${error.message.slice(0, 75)})`);
              try {
                lots.push(...prepareLots(outlineSnap, centreLots(outlineSnap, inside), inside, stats, debug));
                stats.centreFallback++;
              } catch (centreError) {
                const single = roundLot(outlineSnap);
                if (single.length !== 1) throw centreError;
                console.warn(`block ${properties.id}: one lot for the block (${centreError.message.slice(0, 75)})`);
                lots.push(...single);
                stats.wholeFallback++;
              }
            }
          } else if (parcels.length && polygonArea(outline) >= MIN_LOT_M2) {
            lots.push(...roundLot(outline));
          } else if (parcels.length) {
            stats.slivers++;
          }
        }
        if (!parcels.length && lots.length === 0) { stats.whole++; continue; }
        const _cs = timed('claimSplit', () => claimSplitBuildings([
          ...parcels.map(polygon => ({ polygon, parcel: true })),
          ...lots.map(polygon => ({ polygon })),
        ], nearby, whole, wholeBox, wholeGrid, studyEdges, stats));
        const finished = timed('mergeEmpty', () => mergeEmpty(_cs, nearby, wholeGrid, studyEdges, stats));
        for (const { polygon, parcel } of finished) {
          features.push(parcel ? [properties.id, [polygon.map(encodeRing)], 1] : [properties.id, [polygon.map(encodeRing)]]);
        }
        stats.split++;
        stats.parcels += parcels.length;
        stats.lots += finished.length;
      } catch (error) {
        stats.failed++;
        console.warn(`block ${properties.id}: ${error.message.slice(0, 120)}`);
      }
    }
    const json = JSON.stringify({ format: '[block id, pieces[rings[flat decimetre steps]], 1 when the lot is a BMA outline]', lots: features });
    if (only === null) await writeFile(output, json);
    if (logGzip) console.log('lots.json', Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
    console.log('BMA outlines used', usedParcels.size, [...usedParcels].sort((a, b) => a - b).join(' '));
    console.log('BMA outlines rejected (cut a building)', cutParcels.size);
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log({ buildings: buildings.length, ...stats, seconds });
    const fullStats = { buildings: buildings.length, ...stats };
    if (PROF) console.log('TIMINGS_MS', JSON.stringify(Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(v)]))));
    console.log('STATS', JSON.stringify(fullStats));
    return fullStats;
  } finally {
    if (ownedShared) await data.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildLots({ box: BOX, out: OUT, logGzip: true });
}
