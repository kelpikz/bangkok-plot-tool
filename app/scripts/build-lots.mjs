// Splits each city block into lots. BMA land-ownership outlines that fit a block well become
// lots as they are. The rest of the block is split into estimated lots using building outlines
// and their road frontage. The app uses these lots when a click falls in a block larger than LOT_SPLIT_M2.
// Blocks that fail a check are left out; the app then uses its building-centre split.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { Delaunay } from 'd3-delaunay';
import { difference as rawDifference, intersection as rawIntersection, setPrecision, union as rawUnion } from 'polyclip-ts';
import {
  bounds, closest, contains, cross, crossings, distanceToLine, dot, lerp, length, lineDistanceToPolygon, overlaps,
  polygonArea, segments, signedArea, subtract, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { LOT_SPLIT_M2 } from '../src/plot/inspect.ts';
import { BOX, OUT } from './plot-env.mjs';
import { MIN_AREA_M2, readBuildings } from './plot-buildings.mjs';

const root = new URL('../../', import.meta.url);
const output = new URL('lots.json', OUT);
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
const BOUNDARY_PAD_M = 0.02; // Covers the centimetre snap used for clipping.
const lumphiniPark = toMetres([100.54114, 13.72935]);
const studyEdges = [...toMetres(BOX.slice(0, 2)), ...toMetres(BOX.slice(2))];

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
    // A corner has no single perpendicular. The study boundary is not a road.
    if (!nearest?.inside || nearest.studyEdge || nearest.fraction === 0 || nearest.fraction === 1 || distance < STEP_M) continue;
    if (dot(subtract(seed, point), subtract(nearest.hit, point)) >= 0) continue;
    const ray = [point, nearest.hit];
    const box = bounds([ray]);
    if (edges.some(({ a, b, box: edgeBox }) => a !== nearest.a && overlaps(box, edgeBox)
      && crossings(...ray, a, b).some(t => t > 0.001 && t < 0.999))) continue;
    if (nearby.some(obstacle => overlaps(obstacle.box, box, BUILDING_CLEARANCE_M)
      && lineDistanceToPolygon(ray, obstacle.polygon) <= BUILDING_CLEARANCE_M)) continue;
    // Count from the road so samples on nearby projections line up.
    for (let step = 0; step < distance; step += STEP_M) yield lerp(nearest.hit, point, step / distance);
  }
}

const snap = ring => ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
const closed = ring => [...ring, ring[0]];

const key = ([x, y]) => `${x.toFixed(5)},${y.toFixed(5)}`;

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
  // Outer rings turn the same way as the cells; holes turn the other way.
  // Small cells can have zero area, so use the sum of all cells for the direction.
  const turn = Math.sign(cells.reduce((sum, cell) => sum + signedArea(cell), 0));
  const outers = rings.filter(ring => Math.sign(signedArea(ring)) === turn);
  const holes = rings.filter(ring => Math.sign(signedArea(ring)) !== turn);
  return { outers: outers.map(ring => [ring]), holes: holes.map(ring => [ring]) };
}

// `whole` is the full block when `block` is only the rest after the BMA outlines are cut out.
function splitBlock(block, buildings, nearbyBuildings, whole, debug = false) {
  const [x0, y0, x1, y1] = bounds(block);
  const owners = [];
  const points = [];
  // Near-duplicate seeds produce unstable cells. Keep one per 5 cm.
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
  const boundary = block.flatMap(ring => [...segments(ring)]).map(([a, b]) => ({
    a, b, box: bounds([[a, b]]),
    // Study edges and the sides next to a BMA outline are not roads.
    studyEdge: studyEdges.some((edge, i) => Math.abs(a[i % 2] - edge) < 0.02 && Math.abs(b[i % 2] - edge) < 0.02)
      || !whole.some(ring => distanceToLine(lerp(a, b, 0.5), ring) < 0.05),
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
  return cells.map(list => {
    if (!list.length) return [];
    // Holes are removed in a separate step, so a hole that touches its outer line is not lost.
    try {
      const { outers, holes } = joinCells(list);
      const lot = intersection(outline, outers.map(polygon => polygon.map(snap)));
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

const shapeArea = shape => shape.reduce((total, polygon) => total + polygonArea(polygon), 0);

// A box that misses every boundary edge lies wholly inside or outside the polygon.
const boundaryEdges = polygon => polygon.flatMap(ring => [...segments(ring)].map(([a, b]) =>
  ({ a, b, box: bounds([[a, b]]) })));
function touchesBoundary(box, edges) {
  return edges.some(({ a, b, box: edgeBox }) => {
    if (!overlaps(box, edgeBox, BOUNDARY_PAD_M)) return false;
    // Clip the segment to the padded box, rejecting a long diagonal that only overlaps its bounds.
    let start = 0, end = 1;
    for (let axis = 0; axis < 2; axis++) {
      const delta = b[axis] - a[axis];
      const min = box[axis] - BOUNDARY_PAD_M, max = box[axis + 2] + BOUNDARY_PAD_M;
      if (!delta) {
        if (a[axis] < min || a[axis] > max) return false;
        continue;
      }
      const first = (min - a[axis]) / delta, last = (max - a[axis]) / delta;
      start = Math.max(start, Math.min(first, last));
      end = Math.min(end, Math.max(first, last));
      if (start > end) return false;
    }
    return true;
  });
}

// A point inside the polygon: the middle of the longest stretch of the line through the middle of its box.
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

// The building for one block: as it is when its centre is inside. When only a real part is inside
// (the centre can fall in an alley cut out of the block), the part inside, with a point on it.
function partInBlock(building, outline, outlineBox, outlineSnap, edges) {
  if (contains(building.point, outline)) return building;
  if (!overlaps(building.box, outlineBox)) return null;
  if (!touchesBoundary(building.box, edges)) return null;
  try {
    const part = intersection(outlineSnap, building.shape.map(polygon => polygon.map(snap)));
    const area = shapeArea(part);
    if (area < MIN_AREA_M2 && area < building.area * PART_SHARE) return null;
    const rings = part.map(([ring]) => ring);
    const largest = part.reduce((best, polygon) => polygonArea(polygon) > polygonArea(best) ? polygon : best);
    return { ...building, shape: part, rings, box: bounds(rings), area, point: pointInside(largest) };
  } catch {
    return null;
  }
}

function dissolve(polygons) {
  let shape = [];
  for (let i = 0; i < polygons.length; i += 32) shape = union(shape, ...polygons.slice(i, i + 32));
  return shape;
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
    // A piece with its own building is a lot, however small. Only empty pieces merge.
    let keep = false;
    if (building && overlaps(box, building.box)) {
      try {
        keep = contains(building.point, polygon)
          || shapeArea(intersection(polygon.map(snap), building.shape.map(part => part.map(snap)))) >= MIN_AREA_M2;
      } catch {
        keep = contains(building.point, polygon);
      }
    }
    return { edges: edgesOf(polygon), box, area, keep, pieces: [polygon], neighbours: new Map() };
  });
  for (const [i, lot] of lots.entries()) for (let j = i + 1; j < lots.length; j++) {
    const other = lots[j];
    if (lot.keep && other.keep) continue;
    if (!overlaps(lot.box, other.box, 0.02)) continue;
    const shared = sharedLength(lot.edges, other.edges);
    if (shared < 0.1) continue;
    lot.neighbours.set(other, shared);
    other.neighbours.set(lot, shared);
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

const started = Date.now();
// A ring is stored as one flat list in whole decimetres of the app's local metre plane
// (see toMetres): the first point, then the step from each point to the next.
// decodeRing in src/plot/data.ts reads it back.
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
  // Rounding can pinch a ring in two or collapse a thin hole.
  const repaired = union([rings]).map(part => part.map(quantize).filter(ring => ring.length));
  return repaired.flatMap(part => {
    if (!part.length || polygonArea(part) < 1) return [];
    if (validPlot(part)) return [part];
    return openPinches(part);
  });
}

// Opens each pinch point (where the outline crosses or touches itself) with a small square cut.
// A hole that touches the outer line (a courtyard against the block edge) is a pinch too.
// A wider cut is tried when a narrow one leaves an invalid outline.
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
  // Leave the block boundary and junctions in place. Simplify each shared line once.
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
  // Keep the shared vertices from the same Voronoi edges on both sides of a lot line.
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

function cutsBuilding(shape, outline, box) {
  for (const building of buildings) {
    if (building.area < MIN_AREA_M2 || !overlaps(building.box, box)) continue;
    const inBlock = shapeArea(intersection(outline, building.shape));
    if (inBlock < MIN_AREA_M2) continue;
    const inside = shapeArea(intersection(shape, building.shape));
    const outside = inBlock - inside;
    if ((inside > inBlock * CROSS_SHARE && inside < inBlock * (1 - CROSS_SHARE))
      || (inside > CROSS_AREA_M2 && outside > CROSS_AREA_M2)) return true;
  }
  return false;
}

// BMA outlines (as polygons in metres) that lie at least PARCEL_FIT inside this block, clipped to it.
// Where two overlap, the larger one wins.
function blockParcels(outline, box) {
  const found = [];
  for (const polygon of parcelPolygons) {
    if (!overlaps(polygon.box, box)) continue;
    const clipped = intersection(outline, polygon.shape);
    const area = shapeArea(clipped);
    if (area < polygon.area * PARCEL_FIT || polygon.area < MIN_LOT_M2) continue;
    // The BMA layer is not aligned with the buildings. An outline that cuts one is not used.
    if (cutsBuilding(clipped, outline, box)) { cutParcels.add(polygon.id); continue; }
    found.push(...clipped.map(shape => ({ shape, area: polygonArea(shape), id: polygon.id })));
  }
  const kept = [];
  for (const parcel of found.sort((a, b) => b.area - a.area)) {
    const others = kept.map(({ shape }) => shape);
    const overlap = others.reduce((sum, shape) => sum + shapeArea(intersection(parcel.shape, shape)), 0);
    if (overlap > parcel.area * PARCEL_OVERLAP) continue;
    // A small overlap is cut away so no two lots overlap.
    const trimmed = overlap > 0 ? difference(parcel.shape, ...others) : [parcel.shape];
    kept.push(...trimmed.map(shape => ({ shape, id: parcel.id })));
  }
  for (const { id } of kept) usedParcels.add(id);
  return kept.flatMap(({ shape }) => roundLot(shape));
}

const perimeter = polygon => polygon.reduce((sum, ring) =>
  sum + [...segments(ring)].reduce((total, [a, b]) => total + length(subtract(b, a)), 0), 0);

// Length of the lot's outline that lies on a road side of the block (not the study edge).
function roadFrontage(polygon, whole) {
  let total = 0;
  for (const ring of polygon) for (const [a, b] of segments(ring)) {
    const span = length(subtract(b, a));
    const count = Math.max(1, Math.ceil(span / 0.5));
    for (let k = 0; k < count; k++) {
      const point = lerp(a, b, (k + 0.5) / count);
      if (studyEdges.some((edge, i) => Math.abs(point[i % 2] - edge) < 0.3)) continue;
      if (whole.some(ring => distanceToLine(point, ring) < 0.3)) total += span / count;
    }
  }
  return total;
}

// The buildings with a real part (or their centre) inside the lot.
function heldBuildings(polygon, buildings, skip) {
  const box = bounds(polygon);
  return buildings.filter(building => building !== skip && overlaps(building.box, box)
    && (contains(building.point, polygon) || shapeArea(intersection(polygon, building.shape)) >= MIN_AREA_M2));
}

// Joins `part` to `target`. Returns the new target outline, or null when the result is not one valid lot.
function joinLots(target, ...parts) {
  try {
    const joined = union(target, ...parts);
    const rounded = joined.length === 1 ? roundLot(joined[0]) : [];
    return rounded.length === 1 ? rounded[0] : null;
  } catch {
    return null;
  }
}

// A lot with no building of its own, that is thin or has no road frontage, joins the neighbour
// it shares the longest edge with.
function mergeEmpty(lots, buildings, whole, stats) {
  for (const lot of lots) {
    lot.empty = !lot.parcel && !heldBuildings(lot.polygon, buildings).length;
    lot.area = polygonArea(lot.polygon);
    lot.frontage = null;
  }
  const poor = lot => {
    lot.frontage ??= roadFrontage(lot.polygon, whole);
    return lot.area < MIN_LOT_M2 || 2 * lot.area / perimeter(lot.polygon) < MIN_LOT_WIDTH_M || lot.frontage < MIN_FRONTAGE_M;
  };
  for (const lot of [...lots].sort((a, b) => a.area - b.area)) {
    if (lot.gone || !lot.empty || !poor(lot)) continue;
    const box = bounds(lot.polygon);
    const edges = edgesOf(lot.polygon);
    let target = null;
    let longest = 0.1;
    for (const other of lots) {
      if (other === lot || other.gone || !overlaps(box, bounds(other.polygon), 0.02)) continue;
      const shared = sharedLength(edges, edgesOf(other.polygon));
      if (shared <= longest) continue;
      target = other;
      longest = shared;
    }
    const polygon = target && joinLots(target.polygon, lot.polygon);
    if (!polygon) continue;
    target.polygon = polygon;
    target.area = polygonArea(polygon);
    target.frontage = null;
    lot.gone = true;
    stats.mergedEmpty++;
  }
  return lots.filter(lot => !lot.gone);
}

// Hands the pieces of a lot that no longer hold a building to the neighbour they share the longest edge with.
// A neighbour that has road frontage is preferred. A piece that cannot join stays a lot of its own.
function giveToNeighbours(orphans, lots, whole, stats) {
  for (const orphan of orphans.sort((a, b) => polygonArea(a) - polygonArea(b))) {
    const box = bounds(orphan);
    const edges = edgesOf(orphan);
    const options = [];
    for (const other of lots) {
      if (other.gone || other.parcel || !overlaps(box, bounds(other.polygon), 0.02)) continue;
      const shared = sharedLength(edges, edgesOf(other.polygon));
      if (shared > 0.1) options.push({ other, shared, road: roadFrontage(other.polygon, whole) >= MIN_FRONTAGE_M });
    }
    options.sort((a, b) => Number(b.road) - Number(a.road) || b.shared - a.shared);
    const joined = options.map(({ other }) => [other, joinLots(other.polygon, orphan)]).find(([, polygon]) => polygon);
    if (joined) { joined[0].polygon = joined[1]; stats.orphanPieces++; } else lots.push({ polygon: orphan });
  }
}

// A building split by lot lines goes whole to the lot that holds most of it. The cut is taken from the other lots.
// Pieces of those lots that hold no building of their own, or are cut off from it, go to a neighbour.
function claimSplitBuildings(lots, buildings, whole, stats) {
  const wholeBox = bounds(whole);
  const big = buildings.filter(building => building.area >= MIN_AREA_M2 && overlaps(building.box, wholeBox));
  const edges = boundaryEdges(whole);
  // Building footprints have already been normalized by union in readBuildings.
  const blockPieces = footprint => {
    if (touchesBoundary(bounds(footprint), edges)) return intersection(whole, footprint);
    return contains(footprint[0][0], whole) ? [footprint] : [];
  };
  // Each connected piece of a building inside the block is treated alone: an alley can cut a building in two.
  const pieces = big.sort((a, b) => b.area - a.area).flatMap(building => building.shape
    .flatMap(blockPieces).map(footprint => ({ building, footprint })));
  for (const { building, footprint } of pieces) {
    if (polygonArea(footprint) < MIN_PIECE_M2) continue;
    const box = bounds(footprint);
    const parts = lots.filter(lot => !lot.gone && overlaps(bounds(lot.polygon), box))
      .map(lot => {
        const overlap = intersection(lot.polygon, footprint);
        return { lot, overlap, area: shapeArea(overlap) };
      })
      .filter(({ area }) => area > 0.5)
      .sort((a, b) => b.area - a.area);
    if (parts.length < 2 || parts[0].lot.parcel) continue;
    const main = parts[0].lot;
    const orphans = [];
    let waiting = parts.slice(1).filter(({ lot }) => !lot.parcel);
    // A lot whose part reaches the main lot only through a third lot waits for the third.
    for (let pass = 0; pass < 2 && waiting.length; pass++) {
      const next = [];
      for (const part of waiting) {
        const { lot, overlap } = part;
        const joined = joinLots(main.polygon, ...overlap);
        if (!joined) { next.push(part); continue; }
        main.polygon = joined;
        stats.movedBuildingParts++;
        const rest = difference(lot.polygon, footprint).flatMap(polygon => roundLot(polygon));
        const keeps = rest.filter(polygon => heldBuildings(polygon, big, building).length);
        if (keeps.length) {
          lot.polygon = keeps[0];
          lots.push(...keeps.slice(1).map(polygon => ({ polygon })));
        } else {
          lot.gone = true;
        }
        orphans.push(...rest.filter(polygon => !keeps.includes(polygon)));
      }
      waiting = next;
    }
    giveToNeighbours(orphans, lots, whole, stats);
  }
  return lots.filter(lot => !lot.gone);
}

const blocksFile = JSON.parse(await readFile(new URL('blocks.geojson', OUT), 'utf8'));
const buildings = await readBuildings();
const usedParcels = new Set();
const cutParcels = new Set();
// This file covers only part of the city. Outlines outside BOX are never needed.
const boxMetres = [...toMetres(BOX.slice(0, 2)), ...toMetres(BOX.slice(2))];
const parcelPolygons = JSON.parse(await readFile(parcelsFile, 'utf8')).features.flatMap(({ geometry, properties }) =>
  (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map(coordinates => {
    const shape = coordinates.map(ring => snap(ring.map(toMetres)));
    return { shape, box: bounds(shape), area: polygonArea(shape), id: properties.OBJECTID };
  })).filter(parcel => overlaps(parcel.box, boxMetres));
const features = [];
const stats = { blocks: 0, split: 0, whole: 0, failed: 0, lots: 0, dropped: 0, filledGaps: 0, mergedFragments: 0, centreFallback: 0, wholeFallback: 0, parcels: 0, slivers: 0, mergedEmpty: 0, movedBuildingParts: 0, orphanPieces: 0 };
const only = process.env.BLOCK ? Number(process.env.BLOCK) : null;
for (const { geometry, properties } of blocksFile.features) {
  if (only !== null && properties.id !== only) continue;
  stats.blocks++;
  const block = geometry.coordinates.map(ring => ring.map(toMetres));
  const area = polygonArea(block);
  const box = bounds(block);
  if (overlaps(box, [...lumphiniPark, ...lumphiniPark]) && contains(lumphiniPark, block)) {
    // The park buildings belong to one site.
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
    const debug = only !== null;
    const parcels = blockParcels(whole, box);
    const nearby = buildings.filter(building => overlaps(building.box, box));
    // The rest of the block, without the BMA outlines.
    const rest = parcels.length ? difference(whole, ...parcels) : [block];
    const lots = [];
    for (const outline of rest) {
      const parts = new Map();
      const outlineBox = bounds(outline);
      const outlineSnap = outline.map(snap);
      const edges = boundaryEdges(outline);
      for (const building of nearby) {
        const part = building.area >= MIN_AREA_M2 && partInBlock(building, outline, outlineBox, outlineSnap, edges);
        if (part) parts.set(building, part);
      }
      const inside = [...parts.values()];
      // The parts stand in for their buildings, so that no building is its own obstacle.
      const around = nearby.map(building => parts.get(building) ?? building);
      if (inside.length >= 2) {
        try {
          lots.push(...prepareLots(outline.map(snap), splitBlock(outline, inside, around, whole, debug), inside, stats, debug));
        } catch (error) {
          if (debug) console.warn(error.stack);
          console.warn(`block ${properties.id}: using building centres (${error.message.slice(0, 75)})`);
          try {
            lots.push(...prepareLots(outline.map(snap), centreLots(outline.map(snap), inside), inside, stats, debug));
            stats.centreFallback++;
          } catch (centreError) {
            // Last resort: the whole piece of the block is one lot.
            const single = roundLot(outline.map(snap));
            if (single.length !== 1) throw centreError;
            console.warn(`block ${properties.id}: one lot for the block (${centreError.message.slice(0, 75)})`);
            lots.push(...single);
            stats.wholeFallback++;
          }
        }
      } else if (parcels.length && polygonArea(outline) >= MIN_LOT_M2) {
        // Too few buildings to split: the rest piece is one lot.
        lots.push(...roundLot(outline));
      } else if (parcels.length) {
        stats.slivers++;
      }
    }
    if (!parcels.length && lots.length === 0) { stats.whole++; continue; }
    const finished = mergeEmpty(claimSplitBuildings([
      ...parcels.map(polygon => ({ polygon, parcel: true })),
      ...lots.map(polygon => ({ polygon })),
    ], nearby, whole, stats), nearby, whole, stats);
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
console.log('lots.json', Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
console.log('BMA outlines used', usedParcels.size, [...usedParcels].sort((a, b) => a - b).join(' '));
console.log('BMA outlines rejected (cut a building)', cutParcels.size);
console.log({ buildings: buildings.length, ...stats, seconds: Math.round((Date.now() - started) / 1000) });
console.log('STATS', JSON.stringify({ buildings: buildings.length, ...stats }));
