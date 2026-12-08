// Splits each city block into estimated lots using building outlines and their road frontage.
// The app uses these lots when a click falls in a block larger than LOT_SPLIT_M2.
// Blocks that fail a check are left out; the app then uses its building-centre split.
import { open, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { Delaunay } from 'd3-delaunay';
import { difference, intersection, setPrecision } from 'polyclip-ts';
import { DATA_BOUNDS, inBounds } from '../src/plot/extent.ts';
import {
  bounds, closest, contains, cross, lerp, length, lineDistanceToPolygon, overlaps,
  polygonArea, segments, signedArea, subtract, toLngLat, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { LOT_SPLIT_M2 } from '../src/plot/inspect.ts';

const root = new URL('../../', import.meta.url);
const output = new URL('app/public/plot/lots.json', root);
const MIN_AREA_M2 = 40; // Skip sheds, kiosks and roof parts.
const STEP_M = 1; // Distance between points on a building outline. Larger steps give zigzag lot lines.
const MAX_FRONTAGE_M = 25;
const BUILDING_CLEARANCE_M = 0.5;
const SIMPLIFY_M = 0.75;
const studyEdges = [...toMetres(DATA_BOUNDS.slice(0, 2)), ...toMetres(DATA_BOUNDS.slice(2))];

setPrecision(0.000001);

function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : ring[0];
}

// Building outlines from the local tiles. Pieces of one building (cut at tile edges) share an id.
async function readBuildings() {
  const archive = await open(new URL('pocs/data-probe/data/tiles/bma/bma.pmtiles', root));
  try {
    const tiles = new PMTiles({
      getKey: () => 'local-bma',
      getBytes: async (offset, size) => {
        const bytes = new Uint8Array(size);
        const { bytesRead } = await archive.read(bytes, 0, size, offset);
        return { data: bytes.slice(0, bytesRead).buffer };
      },
    });
    const z = (await tiles.getHeader()).maxZoom;
    const size = 2 ** z;
    const tileX = x => Math.floor((x + 180) / 360 * size);
    const tileY = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * size);
    const [w, s, e, n] = DATA_BOUNDS;
    const byId = new Map();
    for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) {
      const tile = await tiles.getZxy(z, x, y);
      const layer = tile && new VectorTile(new PbfReader(tile.data)).layers.buildings;
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const row = layer.feature(i);
        const geometry = row.toGeoJSON(x, y, z).geometry;
        const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        const id = row.id ?? `${x}/${y}/${i}`;
        const building = byId.get(id) ?? { id, rings: [] };
        byId.set(id, building);
        for (const [outer] of parts) building.rings.push(outer.map(toMetres));
      }
    }
    return [...byId.values()].flatMap(building => {
      const areas = building.rings.map(ring => Math.abs(signedArea(ring)));
      const total = areas.reduce((sum, value) => sum + value, 0);
      const largest = building.rings[areas.indexOf(Math.max(...areas))];
      if (!largest?.length) return [];
      const point = centroid(largest);
      return inBounds(toLngLat(point), DATA_BOUNDS)
        ? [{ ...building, point, box: bounds(building.rings), area: total }] : [];
    });
  } finally {
    await archive.close();
  }
}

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
      nearest = { ...hit, studyEdge, inside: cross(subtract(b, a), subtract(point, a)) * interior > 0 };
    }
    // A corner has no single perpendicular. The study boundary is not a road.
    if (!nearest?.inside || nearest.studyEdge || nearest.fraction === 0 || nearest.fraction === 1 || distance < STEP_M) continue;
    const ray = [point, nearest.hit];
    const box = bounds([ray]);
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
    const { outers, holes } = joinCells(list);
    const lot = intersection(outline, outers.map(polygon => polygon.map(snap)));
    // Clipping to the block can only make a lot smaller than its cells.
    const cellArea = list.reduce((sum, cell) => sum + Math.abs(signedArea(cell)), 0);
    const result = holes.length ? difference(lot, ...holes.map(polygon => polygon.map(snap))) : lot;
    if (result.reduce((sum, polygon) => sum + polygonArea(polygon), 0) > cellArea + 1) throw new Error('overlap: a lot is larger than its cells');
    if (debug) {
      const cellArea = list.reduce((sum, cell) => sum + Math.abs(signedArea(cell)), 0);
      const ringArea = outers.reduce((sum, [r]) => sum + Math.abs(signedArea(r)), 0) - holes.reduce((sum, [r]) => sum + Math.abs(signedArea(r)), 0);
      console.log(`cells ${list.length} cellArea ${cellArea.toFixed(1)} rings ${outers.length}/${holes.length} ringArea ${ringArea.toFixed(1)} lot ${lot.reduce((s2, p) => s2 + polygonArea(p), 0).toFixed(1)}`);
    }
    return result;
  });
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
const stats = { blocks: 0, split: 0, whole: 0, failed: 0, lots: 0, dropped: 0 };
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
    // Round to the stored decimetres before the checks, so the checks see the stored shape.
    const lots = splitBlock(block, inside, nearby, only !== null).map(shape => shape.map(polygon => {
      const simple = polygon.map(ring => quantize(simplify(ring, SIMPLIFY_M)));
      return validPlot(simple) ? simple : polygon.map(quantize);
    }).filter(polygon => polygon.every(ring => ring.length >= 4) && polygonArea(polygon) >= 1));
    const covered = lots.flat().reduce((sum, polygon) => sum + polygonArea(polygon), 0);
    if (Math.abs(covered - area) / area >= 0.01) throw new Error(`coverage: lots cover ${Math.round(covered)} of ${Math.round(area)} m²`);
    // Skip empty lots (a building fully covered by another building in the data) and lots
    // that touch themselves. A click on a skipped lot uses the app's building-centre split.
    const good = lots.filter(shape => shape.length && shape.every(validPlot));
    for (const shape of good) features.push([properties.id, shape.map(polygon => polygon.map(encodeRing))]);
    stats.split++;
    stats.lots += good.length;
    stats.dropped += lots.filter(shape => shape.length).length - good.length;
  } catch (error) {
    stats.failed++;
    console.warn(`block ${properties.id}: ${error.message.slice(0, 120)}`);
  }
}
const json = JSON.stringify({ format: '[block id, pieces[rings[flat decimetre steps]]]', lots: features });
await writeFile(output, json);
console.log('lots.json', Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
console.log({ buildings: buildings.length, ...stats, seconds: Math.round((Date.now() - started) / 1000) });
