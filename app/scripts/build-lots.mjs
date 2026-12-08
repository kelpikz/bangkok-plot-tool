// Splits each city block into estimated lots using building outlines and their road frontage.
// The app uses these lots when a click falls in a block larger than LOT_SPLIT_M2.
// Blocks that fail a check are left out; the app then uses its building-centre split.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { Delaunay } from 'd3-delaunay';
import { difference, intersection, setPrecision, union } from 'polyclip-ts';
import { DATA_BOUNDS } from '../src/plot/extent.ts';
import {
  bounds, closest, contains, cross, crossings, lerp, length, lineDistanceToPolygon, overlaps,
  polygonArea, segments, signedArea, subtract, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { LOT_SPLIT_M2 } from '../src/plot/inspect.ts';
import { MIN_AREA_M2, readBuildings } from './plot-buildings.mjs';

const root = new URL('../../', import.meta.url);
const output = new URL('app/public/plot/lots.json', root);
const STEP_M = 1; // Distance between points on a building outline. Larger steps give zigzag lot lines.
const MAX_FRONTAGE_M = 35;
const BUILDING_CLEARANCE_M = 0.5;
const SIMPLIFY_M = 0.45;
const studyEdges = [...toMetres(DATA_BOUNDS.slice(0, 2)), ...toMetres(DATA_BOUNDS.slice(2))];

setPrecision(0.000001);

function samples(rings) {
  const points = [];
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1];
      const b = ring[i];
      const count = Math.max(1, Math.ceil(length(subtract(b, a)) / STEP_M));
      for (let k = 0; k < count; k++) points.push(lerp(a, b, k / count));
    }
  }
  return points;
}

function* frontageSamples(points, building, boundary, obstacles, interior) {
  const edges = boundary.filter(edge => overlaps(edge.box, building.box, MAX_FRONTAGE_M));
  const nearby = obstacles.filter(obstacle => obstacle.building !== building
    && overlaps(obstacle.box, building.box, MAX_FRONTAGE_M + obstacle.clearance));
  for (const point of points) {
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
    const ray = [point, nearest.hit];
    const box = bounds([ray]);
    if (edges.some(({ a, b, box: edgeBox }) => a !== nearest.a && overlaps(box, edgeBox)
      && crossings(...ray, a, b).some(t => t > 0.001 && t < 0.999))) continue;
    if (nearby.some(obstacle => overlaps(obstacle.box, box, obstacle.clearance)
      && lineDistanceToPolygon(ray, obstacle.polygon) <= obstacle.clearance)) continue;
    // Count from the road so samples on nearby projections line up.
    for (let step = 0; step < distance; step += STEP_M) yield lerp(nearest.hit, point, step / distance);
  }
}

const snap = ring => ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
const closed = ring => [...ring, ring[0]];

// Douglas-Peucker on a closed ring. Keeps the first point and the point farthest from it.
function simplify(ring, tolerance) {
  const open = ring.slice(0, -1);
  if (open.length < 5) return ring;
  const far = open.reduce((best, p, i) => length(subtract(p, open[0])) > length(subtract(open[best], open[0])) ? i : best, 0);
  const keep = new Set([0, far]);
  const visit = (i, j) => {
    let best = -1, max = tolerance;
    const a = open[i], b = open[j % open.length];
    const ab = subtract(b, a);
    const len = length(ab) || 1;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs(cross(ab, subtract(open[k], a))) / len;
      if (d > max) { max = d; best = k; }
    }
    if (best < 0) return;
    keep.add(best);
    visit(i, best);
    visit(best, j);
  };
  visit(0, far);
  visit(far, open.length);
  const out = open.filter((_, i) => keep.has(i));
  return out.length >= 3 ? closed(out) : ring;
}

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

function splitBlock(block, buildings, nearbyBuildings, debug = false) {
  const [x0, y0, x1, y1] = bounds(block);
  const owners = [];
  const points = [];
  // Shared walls give points only millimetres apart. Their tiny cells are unstable, so keep one per 5 cm.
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
  const outlines = buildings.map(building => samples(building.rings));
  outlines.forEach(add);
  const [outer, ...holes] = block;
  const boundary = [...segments(outer)].map(([a, b]) => ({
    a, b, box: bounds([[a, b]]),
    studyEdge: studyEdges.some((edge, i) => Math.abs(a[i % 2] - edge) < 0.02 && Math.abs(b[i % 2] - edge) < 0.02),
  }));
  const obstacles = [
    ...nearbyBuildings.flatMap(building => building.rings.map(ring =>
      ({ building, polygon: [ring], box: bounds([ring]), clearance: BUILDING_CLEARANCE_M }))),
    ...holes.map(ring => ({ polygon: [ring], box: bounds([ring]), clearance: 0 })),
  ];
  const interior = Math.sign(signedArea(outer));
  buildings.forEach((building, index) => add(frontageSamples(outlines[index], building, boundary, obstacles, interior), index));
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

function mergeBackLots(polygons, block, stats) {
  const boundary = edgesOf(block).filter(({ a, b }) => !studyEdges.some(
    (edge, i) => Math.abs(a[i % 2] - edge) < 0.02 && Math.abs(b[i % 2] - edge) < 0.02,
  ));
  const lots = polygons.map(polygon => {
    const edges = edgesOf(polygon);
    return { edges, box: bounds(polygon), frontage: sharedLength(edges, boundary), pieces: [polygon], neighbours: new Map() };
  });
  for (const [i, lot] of lots.entries()) for (let j = i + 1; j < lots.length; j++) {
    const other = lots[j];
    if (lot.frontage >= 3 && other.frontage >= 3) continue;
    if (!overlaps(lot.box, other.box, 0.02)) continue;
    const shared = sharedLength(lot.edges, other.edges);
    if (shared < 0.1) continue;
    lot.neighbours.set(other, shared);
    other.neighbours.set(lot, shared);
  }
  // Start with the smallest pieces so isolated slivers join an adjacent lot.
  lots.sort((a, b) => shapeArea(a.pieces) - shapeArea(b.pieces));
  for (const lot of lots) {
    if (lot.frontage >= 3 || !lot.neighbours.size) continue;
    const [target] = [...lot.neighbours].sort((a, b) => b[1] - a[1])[0];
    target.pieces.push(...lot.pieces);
    target.frontage += lot.frontage;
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
    stats.mergedBack++;
  }
  return lots.flatMap(({ pieces }) => pieces.length > 1 ? dissolve(pieces) : pieces);
}

function fillGaps(block, lots, stats) {
  const gaps = difference(block, dissolve(lots)).filter(polygon => polygonArea(polygon) >= 1);
  if (!gaps.length) return lots;
  const boxes = lots.map(bounds);
  for (const gap of gaps) {
    const box = bounds(gap);
    const edges = edgesOf(gap);
    let best = -1, shared = 0;
    for (const [i, lot] of lots.entries()) {
      if (!overlaps(boxes[i], box, 0.02)) continue;
      const border = sharedLength(edges, edgesOf(lot));
      if (border > shared) { best = i; shared = border; }
    }
    if (best < 0) {
      lots.push(gap);
      boxes.push(box);
    } else {
      const joined = union(lots[best], gap);
      if (joined.length === 1) {
        lots[best] = joined[0];
        boxes[best] = bounds(joined[0]);
      } else {
        lots.push(gap);
        boxes.push(box);
      }
    }
  }
  stats.filledGaps += gaps.length;
  return lots;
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

function roundLot(polygon, simplifyRing = true) {
  const rounded = polygon.map(quantize);
  if (!rounded[0].length) return [];
  if (simplifyRing) {
    const [outer, ...holes] = polygon.map(ring => quantize(simplify(ring, SIMPLIFY_M)));
    const simple = [outer, ...holes.filter(ring => ring.length)];
    if (outer.length && validPlot(simple)) return [simple];
  }
  const rings = rounded.filter(ring => ring.length);
  if (validPlot(rings)) return [rings];
  // Rounding can pinch a ring in two or collapse a thin hole.
  const repaired = union([rings]).map(part => part.map(quantize).filter(ring => ring.length));
  return repaired.flatMap(part => {
    if (!part.length || polygonArea(part) < 1) return [];
    if (validPlot(part)) return [part];
    return openPinches(part);
  });
}

function openPinches(polygon) {
  const cuts = new Map();
  for (const [i, ring] of polygon.entries()) {
    const edges = [...segments(ring)];
    for (const [j, [a, b]] of edges.entries()) {
      const later = edges.slice(j + 2, j === 0 ? -1 : undefined);
      for (const [c, d] of [...later, ...polygon.slice(0, i).flatMap(ring => [...segments(ring)])]) {
        for (const t of crossings(a, b, c, d)) {
          const [x, y] = lerp(a, b, t);
          const r = 0.16;
          cuts.set(key([x, y]), [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r], [x - r, y - r]]]);
        }
      }
    }
  }
  if (!cuts.size) return [];
  return difference(polygon, ...cuts.values()).map(part => part.map(quantize).filter(ring => ring.length))
    .filter(part => part.length && validPlot(part));
}

function centreLots(block, buildings) {
  const [x0, y0, x1, y1] = bounds(block);
  const voronoi = Delaunay.from(buildings.map(building => building.point)).voronoi([x0 - 1, y0 - 1, x1 + 1, y1 + 1]);
  return buildings.flatMap((_, i) => {
    const cell = voronoi.cellPolygon(i);
    return cell ? intersection(block, [snap(cell)]) : [];
  });
}

function prepareLots(block, lots, stats, debug) {
  const area = polygonArea(block);
  const present = lots.filter(polygon => polygonArea(polygon) >= 1);
  const filled = shapeArea(present) < area * 0.998 ? fillGaps(block, present, stats) : present;
  const merged = mergeBackLots(filled, block, stats);
  let rounded = merged.map(polygon => roundLot(polygon));
  if (Math.abs(shapeArea(rounded.flat()) - area) >= area * 0.01) {
    rounded = merged.map(polygon => roundLot(polygon, false));
  }
  const good = rounded.flat();
  const covered = shapeArea(good);
  const dropped = rounded.filter(pieces => !pieces.length).length;
  if (debug) console.log({ coverage: [area, shapeArea(present), shapeArea(merged), covered], dropped });
  if (Math.abs(covered - area) >= area * 0.01) throw new Error(`coverage: lots cover ${Math.round(covered)} of ${Math.round(area)} m²`);
  stats.dropped += dropped;
  return good;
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

const blocksFile = JSON.parse(await readFile(new URL('app/public/plot/blocks.geojson', root), 'utf8'));
const buildings = await readBuildings();
const features = [];
const stats = { blocks: 0, split: 0, whole: 0, failed: 0, lots: 0, dropped: 0, filledGaps: 0, mergedBack: 0, centreFallback: 0 };
const only = process.env.BLOCK ? Number(process.env.BLOCK) : null;
for (const { geometry, properties } of blocksFile.features) {
  if (only !== null && properties.id !== only) continue;
  stats.blocks++;
  const block = geometry.coordinates.map(ring => ring.map(toMetres));
  const area = polygonArea(block);
  const box = bounds(block);
  const nearby = buildings.filter(building => overlaps(building.box, box));
  const inside = nearby.filter(building => building.area >= MIN_AREA_M2 && contains(building.point, block));
  if (area <= LOT_SPLIT_M2 || inside.length < 2) { stats.whole++; continue; }
  try {
    const outline = block.map(snap);
    const debug = only !== null;
    let good;
    try {
      good = prepareLots(outline, splitBlock(block, inside, nearby, debug).flat(), stats, debug);
    } catch (error) {
      console.warn(`block ${properties.id}: using building centres (${error.message.slice(0, 75)})`);
      good = prepareLots(outline, centreLots(outline, inside), stats, debug);
      stats.centreFallback++;
    }
    for (const polygon of good) features.push([properties.id, [polygon.map(encodeRing)]]);
    stats.split++;
    stats.lots += good.length;
  } catch (error) {
    stats.failed++;
    console.warn(`block ${properties.id}: ${error.message.slice(0, 120)}`);
  }
}
const json = JSON.stringify({ format: '[block id, pieces[rings[flat decimetre steps]]]', lots: features });
if (only === null) await writeFile(output, json);
console.log('lots.json', Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
console.log({ buildings: buildings.length, ...stats, seconds: Math.round((Date.now() - started) / 1000) });
