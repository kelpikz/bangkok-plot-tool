import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { buffer } from '@turf/buffer';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { difference, intersection, setPrecision, union } from 'polyclip-ts';
import { CLICK_BOUNDS, boundsRing } from '../src/plot/extent.ts';
import {
  bounds, closest, contains, cross, distanceToLine, distanceToPolygon, dot, length, lerp, overlaps, polygonArea,
  segments, signedArea, subtract, toLngLat, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { BOX, KEEP, OUT } from './plot-env.mjs';
import { readBuildings } from './plot-buildings.mjs';

const root = new URL('../../', import.meta.url);
const ONLY_BLOCKS = Boolean(process.env.PLOT_ONLY_BLOCKS);
const z2 = 'pocs/poc-z2-bma-zoning-data/data/';
const z4 = 'pocs/poc-z4-real-zoning-map/data/';
const z5 = 'pocs/poc-z5-road-width/data/';
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const study = [boundsRing(BOX).map(toMetres)];
const studyBounds = bounds(study);
// With a cell box, every output is cut to the cell. Pieces from next cells then fit edge to edge.
const keepShape = KEEP && [boundsRing(KEEP).map(toMetres)];
const keepBounds = keepShape && bounds(keepShape);
const area = shape => shape.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
const feature = (type, coordinates, properties) => ({ type: 'Feature', geometry: { type, coordinates }, properties });
const collection = features => ({ type: 'FeatureCollection', features });
const ll = point => toLngLat(point).map(value => Number(value.toFixed(8)));
const polygonParts = geometry => geometry?.type === 'Polygon' ? [geometry.coordinates] :
  geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
const lineParts = geometry => geometry?.type === 'LineString' ? [geometry.coordinates] :
  geometry?.type === 'MultiLineString' ? geometry.coordinates : [];
const metric = polygon => polygon.map(ring => ring.map(toMetres));
const geo = shape => shape.map(polygon => polygon.map(ring => ring.map(ll)));
const cleanText = value => typeof value === 'string' ? value.trim() : '';
const validWidth = value => typeof value === 'number' && value > 0 && value <= 100 ? value : null;

setPrecision(0.000001);

const SNAPS = [100, 20, 5];
const snapTo = perMetre => polygon => polygon.map(ring => ring.map(([x, y]) =>
  [Math.round(x * perMetre) / perMetre, Math.round(y * perMetre) / perMetre]));
let retries = 0;

async function save(name, payload) {
  if (ONLY_BLOCKS && name !== 'blocks.geojson') return;
  const json = JSON.stringify(payload);
  await writeFile(new URL(name, OUT), json);
  console.log(name, Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
}

function clipPolygons(features, props) {
  return features.flatMap(row => {
    const polygons = polygonParts(row.geometry);
    const candidates = polygons.filter(polygon => overlaps(bounds(polygon), BOX)).map(metric);
    if (!candidates.length) return [];
    const clipped = intersection(study, candidates);
    return clipped.length ? [{ polygons: clipped, properties: props(row.properties) }] : [];
  });
}

function cutPolygons(rows) {
  if (!keepShape || ONLY_BLOCKS) return rows;
  return rows.flatMap(row => {
    let polygons;
    try { polygons = intersection(keepShape, row.polygons); } catch { polygons = intersection(snapTo(100)(keepShape), row.polygons.map(snapTo(100))); }
    return polygons.length ? [{ ...row, polygons }] : [];
  });
}

function cutLines(rows) {
  if (!keepBounds) return rows;
  return rows.flatMap(row => {
    const lines = row.lines.flatMap(line => clipLine(line, keepBounds));
    return lines.length ? [{ ...row, lines }] : [];
  });
}

const polygonCollection = rows => collection(cutPolygons(rows).map(({ polygons, properties }) => feature('MultiPolygon', geo(polygons), properties)));

// Liang-Barsky segment clipping. Runs of retained segments keep their shared vertices.
function clipLine(line, box) {
  const parts = [];
  let current;
  for (const [a, b] of segments(line)) {
    let start = 0;
    let end = 1;
    for (const axis of [0, 1]) {
      const delta = b[axis] - a[axis];
      const lo = box[axis];
      const hi = box[axis + 2];
      if (!delta) {
        if (a[axis] < lo || a[axis] > hi) end = -1;
        continue;
      }
      const t = [(lo - a[axis]) / delta, (hi - a[axis]) / delta];
      start = Math.max(start, Math.min(...t));
      end = Math.min(end, Math.max(...t));
    }
    if (start >= end || length(subtract(a, b)) < 0.01) { current = undefined; continue; }
    if (start > 0 || !current) {
      current = [lerp(a, b, start)];
      parts.push(current);
    }
    current.push(lerp(a, b, end));
    if (end < 1) current = undefined;
  }
  return parts;
}

function readBmaRoads(data, layer) {
  return data.features.flatMap(({ geometry, properties: p }) => {
    const lines = lineParts(geometry).filter(line => overlaps(bounds([line]), BOX))
      .flatMap(line => clipLine(line.map(toMetres), studyBounds));
    if (!lines.length) return [];
    return [{ lines, properties: {
      id: `bma:${layer}:${p.OBJECTID}`, layer, name: cleanText(p.ROAD_NAME), en: '',
      width: validWidth(p.ROAD_WIDTH), surfaceWidth: validWidth(p.SURFACE_WIDTH),
    } }];
  });
}

function tileCorner(x, y, size) {
  return [x / size * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI];
}

async function readOsmRoads() {
  const archive = await open(new URL('pocs/data-probe/data/tiles/bma/bma.pmtiles', root));
  try {
    const tiles = new PMTiles({
      getKey: () => 'local-bma',
      getBytes: async (offset, length) => {
        const bytes = new Uint8Array(length);
        const { bytesRead } = await archive.read(bytes, 0, length, offset);
        return { data: bytes.slice(0, bytesRead).buffer };
      },
    });
    const z = (await tiles.getHeader()).maxZoom;
    const size = 2 ** z;
    const tileX = x => Math.floor((x + 180) / 360 * size);
    const tileY = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * size);
    const [w, s, e, n] = BOX;
    const roads = [];
    for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) {
      const tile = await tiles.getZxy(z, x, y);
      if (!tile) continue;
      const layer = new VectorTile(new PbfReader(tile.data)).layers.roads;
      if (!layer) continue;
      const [west, north] = tileCorner(x, y, size);
      const [east, south] = tileCorner(x + 1, y + 1, size);
      const cornerA = toMetres([Math.max(w, west), Math.max(s, south)]);
      const cornerB = toMetres([Math.min(e, east), Math.min(n, north)]);
      for (let i = 0; i < layer.length; i++) {
        const row = layer.feature(i);
        const p = row.properties;
        const highway = String(p.kind_detail ?? '');
        if (!/^(primary|secondary|tertiary|unclassified|residential|living_street|service)$/.test(highway) ||
          p.is_bridge || p.is_tunnel) continue;
        const lines = lineParts(row.toGeoJSON(x, y, z).geometry)
          .flatMap(line => clipLine(line.map(toMetres), [...cornerA, ...cornerB]));
        if (!lines.length) continue;
        const name = cleanText(p['name:th']) || cleanText(p.name);
        const en = cleanText(p['name:en']);
        const unnamedService = highway === 'service' && !name && !en;
        roads.push({ lines, unnamedService, service: highway === 'service', properties: {
          id: `osm:${row.id ?? `${x}:${y}:${i}`}`, layer: null,
          name, en,
          width: validWidth(Number(p.width)), surfaceWidth: null,
        } });
      }
    }
    return roads;
  } finally {
    await archive.close();
  }
}

const roadSegments = roads => roads.flatMap(road => road.lines.flatMap(line =>
  [...segments(line)].map(([a, b]) => ({ a, b, box: bounds([[a, b]]), properties: road.properties }))));

function inferEnglish(bmaRoads, osmRoads) {
  const candidates = roadSegments(osmRoads.filter(road => road.properties.en));
  for (const { lines, properties } of bmaRoads) {
    const exact = osmRoads.find(row => row.properties.name === properties.name && row.properties.en);
    if (exact) { properties.en = exact.properties.en; continue; }
    const votes = new Map();
    for (const [a, b] of lines.flatMap(line => [...segments(line)])) {
      const edge = subtract(b, a);
      const mid = lerp(a, b, 0.5);
      const box = [...mid, ...mid];
      let best = 14;
      let name;
      for (const candidate of candidates) {
        if (!overlaps(box, candidate.box, best)) continue;
        const { dist, tangent } = closest(mid, candidate.a, candidate.b);
        if (dist >= best || Math.abs(dot(edge, tangent)) < length(edge) * 0.88) continue;
        best = dist;
        name = candidate.properties.en;
      }
      if (name) votes.set(name, (votes.get(name) ?? 0) + length(edge));
    }
    properties.en = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }
}

function uncoveredRuns(line, isCovered, minLength = 5) {
  const runs = [];
  let run;
  for (const [a, b] of segments(line)) {
    const count = Math.ceil(length(subtract(b, a)) / 3);
    let continuing = false;
    for (let i = 0; i < count; i++) {
      if (isCovered(lerp(a, b, (i + 0.5) / count), a, b)) { run = undefined; continuing = false; continue; }
      if (!run) { run = [lerp(a, b, i / count)]; runs.push(run); }
      const end = lerp(a, b, (i + 1) / count);
      if (continuing) run[run.length - 1] = end;
      else run.push(end);
      continuing = true;
    }
  }
  return runs.filter(points => lineLength(points) >= minLength);
}

function buffered(line, width) {
  const shape = buffer(feature('LineString', line.map(toLngLat), {}), width / 2, { units: 'meters', steps: 4 });
  return polygonParts(shape?.geometry).map(metric);
}

const lineLength = line => [...segments(line)].reduce((sum, [a, b]) => sum + length(subtract(a, b)), 0);

function roadEnds(lines, properties) {
  const name = properties.en || properties.name;
  if (!name) return [];
  return lines.flatMap(line => [[line[0], line[1]], [line.at(-1), line.at(-2)]].map(([point, inner]) =>
    ({ line, name, point, outward: subtract(point, inner), width: properties.width ?? 4 })));
}

function isRoadSeam(a, b) {
  if (a.name !== b.name || a.line === b.line) return false;
  const gap = subtract(b.point, a.point);
  const distance = length(gap);
  return distance > (a.width + b.width) / 2 - 0.1 && distance <= 8
    && dot(gap, a.outward) >= distance * length(a.outward) * 0.8
    && dot(gap, b.outward) <= -distance * length(b.outward) * 0.8;
}

function crossesBuilding(line, buildings) {
  const box = bounds([line]);
  const nearby = buildings.filter(building => building.area >= 40 && overlaps(box, building.box));
  if (!nearby.length) return false;
  const points = [...segments(line)].flatMap(([a, b]) => {
    const count = Math.ceil(length(subtract(b, a)) / 2);
    return Array.from({ length: count }, (_, i) => lerp(a, b, (i + 0.5) / count));
  });
  return nearby.some(building => building.rings.some(ring => points.filter(point =>
    contains(point, [ring]) && distanceToLine(point, ring) > 1,
  ).length >= 3));
}

function cuttableOsmRoads(osmRoads, network, buildings) {
  const driveways = new Set(osmRoads.filter(row => row.unnamedService).flatMap(({ lines }) =>
    lines.filter(line => closedLoop(line) && lineLength(line) < 60 && !turnaround(line, buildings))));
  const links = network.flatMap(({ lines, properties }) => lines.filter(line => !driveways.has(line)).flatMap(line =>
    [...segments(line)].map(([a, b]) => ({ a, b, line, properties, box: bounds([[a, b]]) }))));
  return osmRoads.map(row => ({ ...row, lines: row.lines.filter(line => {
    if (driveways.has(line)) return false;
    const ends = [line[0], line.at(-1)];
    if (row.unnamedService && turnaround(line, buildings)) return true;
    const connections = ends.map(point => links.filter(link => link.line !== line
      && overlaps([...point, ...point], link.box, 1.5) && closest(point, link.a, link.b).dist <= 1.5));
    const attached = connections.map((links, i) => links.length > 0
      || studyBounds.some((edge, j) => Math.abs(edge - ends[i][j % 2]) < 0.02));
    const span = lineLength(line);
    const named = row.properties.name || row.properties.en;
    const deadEnd = attached.indexOf(false);
    // A short service spur into vacant land can carry the main road's name.
    if (deadEnd >= 0 && row.service && span < 70) {
      const tip = ends[deadEnd];
      const servesBuilding = buildings.some(building => building.area >= 20
        && overlaps([...tip, ...tip], building.box, 16));
      const sameNameBranch = named && connections[1 - deadEnd].some(link => sameRoad(row.properties, link.properties));
      if (!servesBuilding && (sameNameBranch || !named)) return false;
    }
    if (row.unnamedService && (crossesBuilding(line, buildings) || followsPublicRoad(line))) return false;
    if (named || span >= 30) return true;
    return !closedLoop(line) && attached.every(Boolean);
  }) }));
}

const closedLoop = line => length(subtract(line[0], line.at(-1))) <= 0.01;

function turnaround(line, buildings) {
  const area = polygonArea([line]);
  if (!closedLoop(line) || area < 80 || area > 400) return false;
  const box = bounds([line]);
  return !buildings.some(building => overlaps(box, building.box) && contains(building.point, [line]));
}

function roadSeamCuts(rows) {
  const ends = rows.flatMap(({ lines, properties }) => roadEnds(lines, properties));
  const cuts = [];
  for (const [i, a] of ends.entries()) for (let j = i + 1; j < ends.length; j++) {
    const b = ends[j];
    if (!isRoadSeam(a, b)) continue;
    cuts.push(...buffered([a.point, b.point], Math.min(a.width, b.width)));
  }
  return cuts;
}

function removeThinNotches(polygon) {
  const [outer, ...holes] = polygon;
  const points = outer.slice(0, -1);
  const direction = Math.sign(signedArea(outer));
  const cleaned = points.filter((tip, i) => {
    const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length];
    const left = subtract(a, tip), right = subtract(b, tip);
    const span = length(left) * length(right);
    return cross(left, right) * direction <= 0 || dot(left, right) <= span * 0.99
      || Math.max(length(left), length(right)) > 25 || length(subtract(a, b)) > 2.5;
  });
  if (cleaned.length < 3 || cleaned.length === points.length) return polygon;
  const candidate = [[...cleaned, cleaned[0]], ...holes];
  return validPlot(candidate) ? candidate : polygon;
}

function stationData(stations) {
  const platforms = stations.features.filter(row => row.properties.kind === 'platform');
  const mapped = new Set(platforms.flatMap(({ properties: p }) => p.lines.map(line => `${p.stationId}/${line}`)));
  return collection(stations.features.flatMap(({ geometry, properties: p }) => {
    const lines = p.kind === 'platform' ? p.lines : p.lines.filter(line => !mapped.has(`${p.stationId}/${line}`));
    const point = toMetres(geometry.coordinates);
    // Include nearby stations outside the click area so the nearest result is valid near its edge.
    if (!lines.length || !overlaps([...point, ...point], studyBounds, 1500)) return [];
    const shape = p.footprint ?? geometry;
    return [feature(shape.type, shape.coordinates, { name: p.name, lines, kind: p.kind === 'platform' ? 'platform' : 'station point' })];
  }));
}

await mkdir(OUT, { recursive: true });
const [ways, road0, road1, ordinance, stations, legalTable, ...zones] = await Promise.all([
  read(z5 + 'bma_public_way_layer7.geojson'), read(z5 + 'road_bma_0.geojson'), read(z5 + 'road_bma_1.geojson'),
  read(z5 + 'bmagi_ordinance_zones.geojson'), read(z4 + 'stations.geojson'), read(z4 + 'zone-rules.json'),
  read(z2 + 'zones-2556.geojson'), read(z2 + 'zones-2568-draft.geojson'),
]);

const publicWays = clipPolygons(ways.features.filter(row => /^[123]$/.test(row.properties.PBW_TYPE)),
  p => ({ id: p.OBJECTID, kind: Number(p.PBW_TYPE), name: cleanText(p.PBW_NAME) }));
await save('public-ways.geojson', polygonCollection(publicWays));

const bmaRoads = [...readBmaRoads(road0, 0), ...readBmaRoads(road1, 1)];
const osmRoads = await readOsmRoads();
inferEnglish(bmaRoads, osmRoads);

const dol = publicWays.flatMap(row => row.polygons);
const dolBounds = publicWays.flatMap(({ polygons, properties }) => polygons.map(polygon =>
  ({ polygon, box: bounds(polygon), kind: properties.kind })));
const coveredBy = (point, shapes, pad = 0) => shapes.some(({ polygon, box }) =>
  overlaps([...point, ...point], box, pad) && distanceToPolygon(point, polygon) <= pad);
const coveredByDol = point => coveredBy(point, dolBounds, 0.75);
const sameRoad = (properties, other) => (properties.name && properties.name === other.name)
  || (properties.en && properties.en === other.en);
const dolRoads = dolBounds.filter(({ kind }) => kind === 1);
const namedSegments = roadSegments([...bmaRoads, ...osmRoads].filter(({ properties }) => properties.name || properties.en));
function followsPublicRoad(line) {
  let parallel = 0;
  for (const [a, b] of segments(line)) {
    const direction = subtract(b, a);
    const span = length(direction);
    const count = Math.ceil(span / 3);
    for (let i = 0; i < count; i++) {
      const point = lerp(a, b, (i + 0.5) / count);
      if (!coveredBy(point, dolRoads, 5)) continue;
      if (namedSegments.some(road => overlaps([...point, ...point], road.box, 12)
        && closest(point, road.a, road.b).dist <= 12
        && Math.abs(dot(direction, subtract(road.b, road.a))) >= span * length(subtract(road.b, road.a)) * 0.9)) {
        parallel += span / count;
      }
    }
  }
  return parallel > lineLength(line) / 2;
}
const buildings = await readBuildings();
// Use the OSM line where an unmeasured BMA road traces the same street.
const osmCuts = cuttableOsmRoads(osmRoads, [...osmRoads, ...bmaRoads], buildings);
const namedOsmSegments = roadSegments(osmCuts.filter(({ properties }) => properties.name || properties.en));
const mappedOsm = (properties, point, a, b) => {
  const direction = subtract(b, a);
  return namedOsmSegments.some(road => sameRoad(properties, road.properties)
    && overlaps([...point, ...point], road.box, 7) && closest(point, road.a, road.b).dist <= 7
    && Math.abs(dot(direction, subtract(road.b, road.a))) >= length(direction) * length(subtract(road.b, road.a)) * 0.9);
};
const bmaCuts = bmaRoads.map(row => ({ ...row, lines: row.lines.flatMap(line =>
  uncoveredRuns(line, (point, a, b) => {
    // A wide BMA corridor can include a canal between its carriageways.
    const official = (row.properties.width ?? 0) >= 45 ? dolRoads : dolBounds;
    return coveredBy(point, official, 0.75) || (!row.properties.width && mappedOsm(row.properties, point, a, b));
  }, 0.1)),
}));
const roadBuffers = rows => rows.flatMap(({ lines, properties }) =>
  lines.flatMap(line => buffered(line, properties.width ?? 4)));
const bmaBuffers = roadBuffers(bmaCuts);
const bmaCoverage = bmaBuffers.map(polygon => ({ polygon, box: bounds(polygon) }));
const osmRemainder = osmCuts.map(row => ({ ...row, lines: row.lines.flatMap(line =>
  uncoveredRuns(line, point => coveredByDol(point) || coveredBy(point, bmaCoverage), 0.1)),
}));
const fallback = [...bmaCuts, ...osmRemainder].filter(row => row.lines.length);
const turnarounds = osmCuts.filter(row => row.unnamedService)
  .flatMap(({ lines }) => lines.filter(line => turnaround(line, buildings)).map(line => [line]));
const cuts = [
  ...bmaBuffers,
  ...roadBuffers(osmRemainder),
  ...roadSeamCuts([...bmaCuts, ...osmCuts]),
  ...turnarounds,
];
// polyclip-ts can fail on near-equal edges. Points rounded to 1 cm avoid most failures.
// A failed union or difference is tried again at 5 cm, then 20 cm.
function robustUnion(merged, items) {
  for (const perMetre of SNAPS) {
    try { return union(merged, ...items.map(snapTo(perMetre))); } catch { retries++; }
  }
  // Last resort: add the polygons one by one and skip the ones that fail.
  for (const item of items) {
    try { merged = union(merged, snapTo(20)(item)); } catch { retries += 100; }
  }
  return merged;
}
function dissolve(polygons) {
  let merged = [];
  for (let i = 0; i < polygons.length; i += 40) merged = robustUnion(merged, polygons.slice(i, i + 40));
  return merged;
}
const dissolved = dissolve([...dol, ...cuts]);
// The plain box is tried first only without a cell box, so the Silom output stays the same.
let land;
for (const box of [...(KEEP ? [] : [study]), ...SNAPS.map(perMetre => snapTo(perMetre)(study))]) {
  try { land = difference(box, dissolved); break; } catch { retries += 1000; }
}
if (!land) throw new Error('difference failed at every snap step');
const polygons = land.filter(polygon => polygonArea(polygon) >= 35).map(removeThinNotches)
  .sort((a, b) => polygonArea(b) - polygonArea(a));
// A block that touches the window edge may continue outside it. build-cells.mjs reads the edge flag.
const touchesEdge = ([outer]) => outer.some(([x, y]) => [x - studyBounds[0], y - studyBounds[1], studyBounds[2] - x, studyBounds[3] - y]
  .some(gap => Math.abs(gap) < 0.02));
await save('blocks.geojson', collection(polygons.map((polygon, i) =>
  feature('Polygon', geo([polygon])[0], KEEP ? { id: i + 1, edge: touchesEdge(polygon) } : { id: i + 1 }))));
if (ONLY_BLOCKS) process.exit(0);
const outlines = rows => cutLines(rows).map(({ lines, properties }) => feature('MultiLineString', lines.map(line => line.map(ll)), properties));
await save('roads.geojson', collection([...outlines(bmaRoads), ...outlines(osmRoads)]));
await save('fallback-roads.geojson', collection(outlines(fallback)));
await save('stations.geojson', stationData(stations));
const height = clipPolygons(ordinance.features, p => ({
  code: p.BD_CODE, type: p.BD_TYPE, name: cleanText(p.BD_SHORTNAME || p.BD_FULLNAME),
  site: cleanText(p.BD_SITE), gazette: cleanText(p.BD_DETAIL),
  urls: [p.BD_URL1, p.BD_URL2, p.BD_URL3].map(cleanText).filter(url => /^https?:\/\//i.test(url)),
}));
await save('height-control.geojson', polygonCollection(height));

const stub = {
  meta: { area: 'Silom / Sala Daeng', bbox: CLICK_BOUNDS,
    disclaimer: 'Reference only. The fallback contains sourced ratios and has no verified use conditions.',
    sources: [
      { id: 'plan-2556', title: 'Bangkok Comprehensive Plan 2556', url: 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf', localPath: null },
      { id: 'plan-draft', title: 'Bangkok plan revision draft', url: 'https://plan4bangkok.com/process/', localPath: null },
    ] },
  buildingTypes: [{ id: 'condo', label: 'Condominium' }, { id: 'office', label: 'Office' }, { id: 'hotel', label: 'Hotel' }],
  zones: {}, buildingControl: [], overlays: { stationRadiusM: 500, heightControl: [] },
};
for (const [i, plan] of ['2556', '2568-draft'].entries()) {
  const clipped = clipPolygons(zones[i].features, p => ({
    code: p.zone, subzone: p.subzone, layerFar: p.far_layer, layerOsr: p.osr_layer,
  }));
  await save(`zones-${plan}.geojson`, polygonCollection(clipped));
  for (const code of new Set(clipped.map(row => row.properties.code))) {
    // Z4's draft table has colours only. Leave draft ratios unknown until the rules file arrives.
    const entry = plan === '2556' ? legalTable[code] : legalTable[plan][code];
    const source = { id: plan === '2556' ? 'plan-2556' : 'plan-draft', clause: entry?.clause ?? '', page: entry?.page ?? null };
    stub.zones[`${plan}:${code}`] = {
      plan, code, category: entry?.category ?? '', far: entry?.far ?? null, osr: entry?.osr ?? null,
      source, subzones: {}, bonuses: [], notes: [],
      uses: stub.buildingTypes.map(({ id }) => ({ buildingType: id, status: 'unknown', conditions: [], source, verified: false })),
    };
  }
}
await save('rules-silom.stub.json', stub);
const sizes = polygons.map(polygonArea).sort((a, b) => a - b);
const percentile = p => Math.round(sizes[Math.round(p * (sizes.length - 1))]);
console.log(JSON.stringify({
  bbox: BOX, retries, clickBox: CLICK_BOUNDS, blocks: sizes.length, min: percentile(0), p10: percentile(0.1), p25: percentile(0.25),
  p50: percentile(0.5), p75: percentile(0.75), p90: percentile(0.9), max: percentile(1),
  bins: [0, 10, 100, 1000, 10000, 100000].map((lo, i, limits) => sizes.filter(size => size >= lo && size < (limits[i + 1] ?? Infinity)).length),
  landM2: Math.round(area(polygons)), dolPolygons: dol.length, bmaRoads: bmaRoads.length,
  osmRoads: osmRoads.length, fallbackRoads: fallback.length, unnamedServiceRoads: fallback.filter(row => row.unnamedService).length,
}));
