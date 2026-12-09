import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { buffer } from '@turf/buffer';
import { PbfReader } from 'pbf';
import { difference, intersection, setPrecision, union } from 'polyclip-ts';
import { CLICK_BOUNDS, boundsRing, inBounds } from '../src/plot/extent.ts';
import {
  bounds, closest, contains, cross, distanceToLine, distanceToPolygon, dot, length, lerp, overlaps, polygonArea,
  segments, signedArea, subtract, toLngLat, toMetres, validPlot,
} from '../src/plot/geometry.ts';
import { BOX, KEEP, OUT } from './plot-env.mjs';
import { MIN_AREA_M2, openBuildingsArchive, readBuildings } from './plot-buildings.mjs';

const root = new URL('../../', import.meta.url);
const z2 = 'pocs/poc-z2-bma-zoning-data/data/';
const z4 = 'pocs/poc-z4-real-zoning-map/data/';
const z5 = 'pocs/poc-z5-road-width/data/';
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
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

// 0.01-degree spatial grid for city-wide GeoJSON layers (built once per worker).
function buildGeoGrid(features, extractParts, cellSize = 0.01) {
  const cells = new Map();
  const entries = [];
  for (const row of features) {
    const rawParts = extractParts(row.geometry);
    if (!rawParts.length) continue;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    const parts = [];
    const partBoxes = [];
    for (const part of rawParts) {
      if (!part?.length) continue;
      const rings = Array.isArray(part[0]?.[0]) ? part : [part];
      if (!rings[0]?.length) continue;
      const b = bounds(rings);
      if (!Number.isFinite(b[0])) continue;
      parts.push(part);
      partBoxes.push(b);
      if (b[0] < w) w = b[0];
      if (b[1] < s) s = b[1];
      if (b[2] > e) e = b[2];
      if (b[3] > n) n = b[3];
    }
    if (!parts.length) continue;
    const entry = { row, parts, partBoxes, box: [w, s, e, n] };
    entries.push(entry);
    const x0 = Math.floor(w / cellSize), x1 = Math.floor(e / cellSize);
    const y0 = Math.floor(s / cellSize), y1 = Math.floor(n / cellSize);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x}_${y}`;
      let list = cells.get(k);
      if (!list) { list = []; cells.set(k, list); }
      list.push(entry);
    }
  }
  return { cells, cellSize, query(box) {
    const x0 = Math.floor(box[0] / cellSize), x1 = Math.floor(box[2] / cellSize);
    const y0 = Math.floor(box[1] / cellSize), y1 = Math.floor(box[3] / cellSize);
    const seen = new Set();
    const out = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const list = cells.get(`${x}_${y}`);
      if (!list) continue;
      for (const entry of list) {
        if (seen.has(entry)) continue;
        seen.add(entry);
        if (overlaps(entry.box, box)) out.push(entry);
      }
    }
    return out;
  } };
}

// Fast 2D uniform grid for metric bounding boxes (roads, DOL polygons, buildings).
function makeMetricGrid(items, cellSize = 50) {
  const cells = new Map();
  for (const item of items) {
    const [w, s, e, n] = item.box;
    const x0 = Math.floor(w / cellSize), x1 = Math.floor(e / cellSize);
    const y0 = Math.floor(s / cellSize), y1 = Math.floor(n / cellSize);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = (x + 100000) * 200000 + (y + 100000);
      let list = cells.get(k);
      if (!list) { list = []; cells.set(k, list); }
      list.push(item);
    }
  }
  return {
    queryBox(box, pad = 0) {
      const x0 = Math.floor((box[0] - pad) / cellSize), x1 = Math.floor((box[2] + pad) / cellSize);
      const y0 = Math.floor((box[1] - pad) / cellSize), y1 = Math.floor((box[3] + pad) / cellSize);
      if (x0 === x1 && y0 === y1) return cells.get((x0 + 100000) * 200000 + (y0 + 100000)) ?? [];
      const seen = new Set();
      const out = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const list = cells.get((x + 100000) * 200000 + (y + 100000));
        if (!list) continue;
        for (const item of list) {
          if (seen.has(item)) continue;
          seen.add(item);
          out.push(item);
        }
      }
      return out;
    },
    queryPoint(point, pad = 0) {
      return this.queryBox([point[0], point[1], point[0], point[1]], pad);
    },
  };
}

export async function loadSharedData({ onlyBlocks = false } = {}) {
  const coreReads = [
    read(z5 + 'bma_public_way_layer7.geojson'),
    read(z5 + 'road_bma_0.geojson'),
    read(z5 + 'road_bma_1.geojson'),
    openBuildingsArchive(),
  ];
  const extraReads = onlyBlocks ? [] : [
    read(z5 + 'bmagi_ordinance_zones.geojson'),
    read(z4 + 'stations.geojson'),
    read(z4 + 'zone-rules.json'),
    read(z2 + 'zones-2556.geojson'),
    read(z2 + 'zones-2568-draft.geojson'),
  ];
  const [ways, road0, road1, pmtiles, ordinance, stations, legalTable, zone2556, zone2568] =
    await Promise.all([...coreReads, ...extraReads]);

  const waysGrid = buildGeoGrid(
    ways.features.filter(row => /^[123]$/.test(row.properties.PBW_TYPE)),
    polygonParts,
  );
  const road0Grid = buildGeoGrid(road0.features, lineParts);
  const road1Grid = buildGeoGrid(road1.features, lineParts);
  const ordinanceGrid = ordinance ? buildGeoGrid(ordinance.features, polygonParts) : null;
  const zoneGrids = zone2556 && zone2568
    ? [buildGeoGrid(zone2556.features, polygonParts), buildGeoGrid(zone2568.features, polygonParts)]
    : null;

  return {
    waysGrid, road0Grid, road1Grid, pmtiles,
    ordinanceGrid, stations, legalTable, zoneGrids,
    close: () => pmtiles.close(),
  };
}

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

function tileCorner(x, y, size) {
  return [x / size * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI];
}

const roadSegments = roads => roads.flatMap(road => road.lines.flatMap(line =>
  [...segments(line)].map(([a, b]) => ({ a, b, box: bounds([[a, b]]), properties: road.properties }))));

const lineLength = line => [...segments(line)].reduce((sum, [a, b]) => sum + length(subtract(a, b)), 0);
const closedLoop = line => length(subtract(line[0], line.at(-1))) <= 0.01;

function buffered(line, width) {
  const shape = buffer(feature('LineString', line.map(toLngLat), {}), width / 2, { units: 'meters', steps: 4 });
  return polygonParts(shape?.geometry).map(metric);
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

export async function buildPlotData({
  box = BOX,
  keep = KEEP,
  out = OUT,
  onlyBlocks = false,
  shared = null,
  writeSites = false,
  logGzip = false,
} = {}) {
  const ownedShared = !shared;
  const data = shared ?? await loadSharedData({ onlyBlocks });
  try {
    const study = [boundsRing(box).map(toMetres)];
    const studyBounds = bounds(study);
    const keepShape = keep && [boundsRing(keep).map(toMetres)];
    const keepBounds = keepShape && bounds(keepShape);
    let retries = 0;

    async function save(name, payload) {
      if (!out || (onlyBlocks && name !== 'blocks.geojson')) return;
      const json = JSON.stringify(payload);
      await writeFile(new URL(name, out), json);
      if (logGzip) console.log(name, Buffer.byteLength(json), 'bytes;', gzipSync(json).length, 'gzip');
    }

    function clipPolygonsGrid(grid, props) {
      return grid.query(box).flatMap(({ row, parts, partBoxes }) => {
        const candidates = [];
        for (let i = 0; i < parts.length; i++) {
          if (overlaps(partBoxes[i], box)) candidates.push(metric(parts[i]));
        }
        if (!candidates.length) return [];
        const clipped = intersection(study, candidates);
        return clipped.length ? [{ polygons: clipped, properties: props(row.properties) }] : [];
      });
    }

    function cutPolygons(rows) {
      if (!keepShape || onlyBlocks) return rows;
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

    function readBmaRoads(grid, layer) {
      return grid.query(box).flatMap(({ row, parts, partBoxes }) => {
        const p = row.properties;
        const lines = [];
        for (let i = 0; i < parts.length; i++) {
          if (!overlaps(partBoxes[i], box)) continue;
          for (const clipped of clipLine(parts[i].map(toMetres), studyBounds)) lines.push(clipped);
        }
        if (!lines.length) return [];
        return [{ lines, properties: {
          id: `bma:${layer}:${p.OBJECTID}`, layer, name: cleanText(p.ROAD_NAME), en: '',
          width: validWidth(p.ROAD_WIDTH), surfaceWidth: validWidth(p.SURFACE_WIDTH),
        } }];
      });
    }

    async function readOsmRoads() {
      const { tiles, z } = data.pmtiles;
      const size = 2 ** z;
      const tileX = x => Math.floor((x + 180) / 360 * size);
      const tileY = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * size);
      const [w, s, e, n] = box;
      const roads = [];
      const highwayCorridors = [];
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
          // Expressways (including elevated bridges, excluding underground tunnels) are cut out of buildable
          // blocks, but kept out of roads.geojson because they do not provide legal road frontage.
          if (!p.is_tunnel && (p.kind === 'highway' || /^(motorway|motorway_link|trunk|trunk_link)$/.test(highway))) {
            const lines = lineParts(row.toGeoJSON(x, y, z).geometry)
              .flatMap(line => clipLine(line.map(toMetres), [...cornerA, ...cornerB]));
            if (lines.length) {
              const width = highway.endsWith('_link') || p.is_link ? 9 : 14;
              highwayCorridors.push({ lines, properties: { width } });
            }
            continue;
          }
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
      return { roads, highwayCorridors };
    }

    function inferEnglish(bmaRoads, osmRoads) {
      const osmByName = new Map();
      for (const row of osmRoads) {
        if (row.properties.name && row.properties.en && !osmByName.has(row.properties.name)) {
          osmByName.set(row.properties.name, row.properties.en);
        }
      }
      const candGrid = makeMetricGrid(roadSegments(osmRoads.filter(road => road.properties.en)), 50);
      for (const { lines, properties } of bmaRoads) {
        const exact = osmByName.get(properties.name);
        if (exact) { properties.en = exact; continue; }
        const votes = new Map();
        for (const [a, b] of lines.flatMap(line => [...segments(line)])) {
          const edge = subtract(b, a);
          const edgeLen = length(edge);
          const mid = lerp(a, b, 0.5);
          const midBox = [...mid, ...mid];
          let best = 14;
          let name;
          for (const candidate of candGrid.queryPoint(mid, 14)) {
            if (!overlaps(midBox, candidate.box, best)) continue;
            const { dist, tangent } = closest(mid, candidate.a, candidate.b);
            if (dist >= best || Math.abs(dot(edge, tangent)) < edgeLen * 0.88) continue;
            best = dist;
            name = candidate.properties.en;
          }
          if (name) votes.set(name, (votes.get(name) ?? 0) + edgeLen);
        }
        properties.en = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      }
    }

    if (out) await mkdir(out, { recursive: true });

    const publicWays = clipPolygonsGrid(data.waysGrid,
      p => ({ id: p.OBJECTID, kind: Number(p.PBW_TYPE), name: cleanText(p.PBW_NAME) }));
    await save('public-ways.geojson', polygonCollection(publicWays));

    const bmaRoads = [...readBmaRoads(data.road0Grid, 0), ...readBmaRoads(data.road1Grid, 1)];
    const { roads: osmRoads, highwayCorridors } = await readOsmRoads();
    inferEnglish(bmaRoads, osmRoads);

    const dol = publicWays.flatMap(row => row.polygons);
    const dolBounds = publicWays.flatMap(({ polygons, properties }) => polygons.map(polygon =>
      ({ polygon, box: bounds(polygon), kind: properties.kind })));
    const dolGrid = makeMetricGrid(dolBounds, 50);
    const dolRoadsGrid = makeMetricGrid(dolBounds.filter(({ kind }) => kind === 1), 50);
    const coveredByGrid = (point, grid, pad = 0) => {
      const pbox = [point[0], point[1], point[0], point[1]];
      for (const { polygon, box: itemBox } of grid.queryPoint(point, pad)) {
        if (overlaps(pbox, itemBox, pad) && distanceToPolygon(point, polygon) <= pad) return true;
      }
      return false;
    };
    const coveredByDol = point => coveredByGrid(point, dolGrid, 0.75);
    const sameRoad = (properties, other) => (properties.name && properties.name === other.name)
      || (properties.en && properties.en === other.en);
    const namedSegGrid = makeMetricGrid(
      roadSegments([...bmaRoads, ...osmRoads].filter(({ properties }) => properties.name || properties.en)),
      50,
    );

    function followsPublicRoad(line) {
      let parallel = 0;
      for (const [a, b] of segments(line)) {
        const direction = subtract(b, a);
        const span = length(direction);
        const count = Math.ceil(span / 3);
        for (let i = 0; i < count; i++) {
          const point = lerp(a, b, (i + 0.5) / count);
          if (!coveredByGrid(point, dolRoadsGrid, 5)) continue;
          const pbox = [point[0], point[1], point[0], point[1]];
          for (const road of namedSegGrid.queryPoint(point, 12)) {
            if (!overlaps(pbox, road.box, 12)) continue;
            if (closest(point, road.a, road.b).dist <= 12
              && Math.abs(dot(direction, subtract(road.b, road.a))) >= span * length(subtract(road.b, road.a)) * 0.9) {
              parallel += span / count;
              break;
            }
          }
        }
      }
      return parallel > lineLength(line) / 2;
    }

    const buildings = await readBuildings(box, data.pmtiles);
    const buildingsGrid = makeMetricGrid(buildings, 50);

    function turnaround(line) {
      const a = polygonArea([line]);
      if (!closedLoop(line) || a < 80 || a > 400) return false;
      const lbox = bounds([line]);
      return !buildingsGrid.queryBox(lbox).some(building => overlaps(lbox, building.box) && contains(building.point, [line]));
    }

    function crossesBuilding(line) {
      const lbox = bounds([line]);
      const nearby = buildingsGrid.queryBox(lbox).filter(building => building.area >= 40 && overlaps(lbox, building.box));
      if (!nearby.length) return false;
      const points = [...segments(line)].flatMap(([a, b]) => {
        const count = Math.ceil(length(subtract(b, a)) / 2);
        return Array.from({ length: count }, (_, i) => lerp(a, b, (i + 0.5) / count));
      });
      return nearby.some(building => building.rings.some(ring => points.filter(point =>
        contains(point, [ring]) && distanceToLine(point, ring) > 1,
      ).length >= 3));
    }

    function cuttableOsmRoads(osmRows, network) {
      const driveways = new Set(osmRows.filter(row => row.unnamedService).flatMap(({ lines }) =>
        lines.filter(line => closedLoop(line) && lineLength(line) < 60 && !turnaround(line))));
      const links = network.flatMap(({ lines, properties }) => lines.filter(line => !driveways.has(line)).flatMap(line =>
        [...segments(line)].map(([a, b]) => ({ a, b, line, properties, box: bounds([[a, b]]) }))));
      const linksGrid = makeMetricGrid(links, 50);
      return osmRows.map(row => ({ ...row, lines: row.lines.filter(line => {
        if (driveways.has(line)) return false;
        const ends = [line[0], line.at(-1)];
        if (row.unnamedService && turnaround(line)) return true;
        const connections = ends.map(point => {
          const pbox = [point[0], point[1], point[0], point[1]];
          return linksGrid.queryPoint(point, 1.5).filter(link => link.line !== line
            && overlaps(pbox, link.box, 1.5) && closest(point, link.a, link.b).dist <= 1.5);
        });
        const attached = connections.map((conns, i) => conns.length > 0
          || studyBounds.some((edge, j) => Math.abs(edge - ends[i][j % 2]) < 0.02));
        const span = lineLength(line);
        const named = row.properties.name || row.properties.en;
        const deadEnd = attached.indexOf(false);
        if (deadEnd >= 0 && row.service && span < 70) {
          const tip = ends[deadEnd];
          const tbox = [tip[0], tip[1], tip[0], tip[1]];
          const servesBuilding = buildingsGrid.queryPoint(tip, 16).some(building => building.area >= 20
            && overlaps(tbox, building.box, 16));
          const sameNameBranch = named && connections[1 - deadEnd].some(link => sameRoad(row.properties, link.properties));
          if (!servesBuilding && (sameNameBranch || !named)) return false;
        }
        if (row.unnamedService && (crossesBuilding(line) || followsPublicRoad(line))) return false;
        if (named || span >= 30) return true;
        return !closedLoop(line) && attached.every(Boolean);
      }) }));
    }

    const osmCuts = cuttableOsmRoads(osmRoads, [...osmRoads, ...bmaRoads]);
    const namedOsmGrid = makeMetricGrid(
      roadSegments(osmCuts.filter(({ properties }) => properties.name || properties.en)),
      50,
    );
    const mappedOsm = (properties, point, a, b) => {
      const direction = subtract(b, a);
      const dirLen = length(direction);
      const pbox = [point[0], point[1], point[0], point[1]];
      for (const road of namedOsmGrid.queryPoint(point, 7)) {
        if (sameRoad(properties, road.properties) && overlaps(pbox, road.box, 7)
          && closest(point, road.a, road.b).dist <= 7
          && Math.abs(dot(direction, subtract(road.b, road.a))) >= dirLen * length(subtract(road.b, road.a)) * 0.9) {
          return true;
        }
      }
      return false;
    };

    const bmaCuts = bmaRoads.map(row => ({ ...row, lines: row.lines.flatMap(line =>
      uncoveredRuns(line, (point, a, b) => {
        const officialGrid = (row.properties.width ?? 0) >= 45 ? dolRoadsGrid : dolGrid;
        return coveredByGrid(point, officialGrid, 0.75) || (!row.properties.width && mappedOsm(row.properties, point, a, b));
      }, 0.1)),
    }));
    const roadBuffers = rows => rows.flatMap(({ lines, properties }) =>
      lines.flatMap(line => buffered(line, properties.width ?? 4)));
    const bmaBuffers = roadBuffers(bmaCuts);
    const bmaCoverageGrid = makeMetricGrid(bmaBuffers.map(polygon => ({ polygon, box: bounds(polygon) })), 50);
    const osmRemainder = osmCuts.map(row => ({ ...row, lines: row.lines.flatMap(line =>
      uncoveredRuns(line, point => coveredByDol(point) || coveredByGrid(point, bmaCoverageGrid), 0.1)),
    }));
    const fallback = [...bmaCuts, ...osmRemainder].filter(row => row.lines.length);
    const turnarounds = osmCuts.filter(row => row.unnamedService)
      .flatMap(({ lines }) => lines.filter(line => turnaround(line)).map(line => [line]));
    const cuts = [
      ...bmaBuffers,
      ...roadBuffers(osmRemainder),
      ...roadBuffers(highwayCorridors),
      ...roadSeamCuts([...bmaCuts, ...osmCuts]),
      ...turnarounds,
    ];

    // polyclip-ts can fail on near-equal edges. Points rounded to 1 cm avoid most failures.
    // A failed union or difference is tried again at 5 cm, then 20 cm.
    function robustUnion(merged, items) {
      for (const perMetre of SNAPS) {
        try { return union(merged, ...items.map(snapTo(perMetre))); } catch { retries++; }
      }
      for (const item of items) {
        try { merged = union(merged, snapTo(20)(item)); } catch { retries += 100; }
      }
      return merged;
    }

    // Divide-and-conquer pairwise merge (O(N log N) instead of O(N^2) linear accumulation).
    function dissolve(polygons) {
      if (!polygons.length) return [];
      const sorted = polygons.map(p => ({ p, x: bounds(p)[0] })).sort((a, b) => a.x - b.x);
      let groups = [];
      for (let i = 0; i < sorted.length; i += 24) {
        groups.push(robustUnion([], sorted.slice(i, i + 24).map(item => item.p)));
      }
      while (groups.length > 1) {
        const next = [];
        for (let i = 0; i < groups.length; i += 2) {
          next.push(i + 1 < groups.length ? robustUnion(groups[i], groups[i + 1]) : groups[i]);
        }
        groups = next;
      }
      return groups[0];
    }

    const dissolved = dissolve([...dol, ...cuts]);
    let land;
    for (const boxShape of [...(keep ? [] : [study]), ...SNAPS.map(perMetre => snapTo(perMetre)(study))]) {
      try { land = difference(boxShape, dissolved); break; } catch { retries += 1000; }
    }
    if (!land) throw new Error('difference failed at every snap step');
    const polygons = land.filter(polygon => polygonArea(polygon) >= 35).map(removeThinNotches)
      .sort((a, b) => polygonArea(b) - polygonArea(a));
    const touchesEdge = ([outer]) => outer.some(([x, y]) => [x - studyBounds[0], y - studyBounds[1], studyBounds[2] - x, studyBounds[3] - y]
      .some(gap => Math.abs(gap) < 0.02));
    const blockFeatures = polygons.map((polygon, i) =>
      feature('Polygon', geo([polygon])[0], keep ? { id: i + 1, edge: touchesEdge(polygon) } : { id: i + 1 }));
    await save('blocks.geojson', collection(blockFeatures));
    if (onlyBlocks) return { blockFeatures, retries };

    if (writeSites) {
      const keepFilter = point => !keep || inBounds(point, keep);
      const sites = buildings.filter(building => building.area >= MIN_AREA_M2)
        .map(({ point }) => toLngLat(point).map(value => Number(value.toFixed(7)))).filter(keepFilter);
      await save('building-sites.geojson', collection([
        feature('MultiPoint', sites, { minAreaM2: MIN_AREA_M2, source: 'bma.pmtiles buildings layer' }),
      ]));
    }

    const outlines = rows => cutLines(rows).map(({ lines, properties }) => feature('MultiLineString', lines.map(line => line.map(ll)), properties));
    await save('roads.geojson', collection([...outlines(bmaRoads), ...outlines(osmRoads)]));
    await save('fallback-roads.geojson', collection(outlines(fallback)));

    function stationData(stations) {
      const platforms = stations.features.filter(row => row.properties.kind === 'platform');
      const mapped = new Set(platforms.flatMap(({ properties: p }) => p.lines.map(line => `${p.stationId}/${line}`)));
      return collection(stations.features.flatMap(({ geometry, properties: p }) => {
        const lines = p.kind === 'platform' ? p.lines : p.lines.filter(line => !mapped.has(`${p.stationId}/${line}`));
        const point = toMetres(geometry.coordinates);
        if (!lines.length || !overlaps([...point, ...point], studyBounds, 1500)) return [];
        const shape = p.footprint ?? geometry;
        return [feature(shape.type, shape.coordinates, { name: p.name, lines, kind: p.kind === 'platform' ? 'platform' : 'station point' })];
      }));
    }

    await save('stations.geojson', stationData(data.stations));
    const height = clipPolygonsGrid(data.ordinanceGrid, p => ({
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
      const clipped = clipPolygonsGrid(data.zoneGrids[i], p => ({
        code: p.zone, subzone: p.subzone, layerFar: p.far_layer, layerOsr: p.osr_layer,
      }));
      await save(`zones-${plan}.geojson`, polygonCollection(clipped));
      for (const code of new Set(clipped.map(row => row.properties.code))) {
        const entry = plan === '2556' ? data.legalTable[code] : data.legalTable[plan][code];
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
      bbox: box, retries, clickBox: CLICK_BOUNDS, blocks: sizes.length, min: percentile(0), p10: percentile(0.1), p25: percentile(0.25),
      p50: percentile(0.5), p75: percentile(0.75), p90: percentile(0.9), max: percentile(1),
      bins: [0, 10, 100, 1000, 10000, 100000].map((lo, i, limits) => sizes.filter(size => size >= lo && size < (limits[i + 1] ?? Infinity)).length),
      landM2: Math.round(area(polygons)), dolPolygons: dol.length, bmaRoads: bmaRoads.length,
      osmRoads: osmRoads.length, fallbackRoads: fallback.length, unnamedServiceRoads: fallback.filter(row => row.unnamedService).length,
    }));
    return { blockFeatures, retries };
  } finally {
    if (ownedShared) await data.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildPlotData({
    box: BOX,
    keep: KEEP,
    out: OUT,
    onlyBlocks: Boolean(process.env.PLOT_ONLY_BLOCKS),
    writeSites: false,
    logGzip: true,
  });
}
