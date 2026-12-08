import fs from 'node:fs/promises';
import {PMTiles} from '../../poc-a-maplibre-open/data/tools/node_modules/pmtiles/dist/esm/index.js';
import {VectorTile} from '../../poc-a-maplibre-open/data/tools/node_modules/@mapbox/vector-tile/index.js';
import {PbfReader} from '../../poc-a-maplibre-open/data/tools/node_modules/pbf/index.js';
import {decodeOverpass, tileId} from './osm.mjs';

const archive = new URL('../../data-probe/data/tiles/bma/bma.pmtiles', import.meta.url);
const file = await fs.open(archive);
const tiles = new PMTiles({
  getKey: () => archive.href,
  async getBytes(offset, length) {
    const buffer = Buffer.alloc(length);
    const {bytesRead} = await file.read(buffer, 0, length, offset);
    return {data: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + bytesRead)};
  }
});
const {minLon: west, minLat: south, maxLon: east, maxLat: north, maxZoom} = await tiles.getHeader();
const inBox = ([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north;
const round = n => +n.toFixed(6);
const tileXY = (lon, lat, z) => {
  const scale = 2 ** z;
  return [Math.floor((lon + 180) / 360 * scale),
    Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale)];
};

function names(properties) {
  return [...new Set(['name', 'name:th', 'name:en', 'name:th-Latn', 'name:latin',
    'alt_name', 'short_name', 'old_name'].flatMap(key => String(properties[key] || '').split(';'))
    .map(value => value.trim()).filter(Boolean))];
}

function extend(box, [lon, lat]) {
  box[0] = Math.min(box[0], lon);
  box[1] = Math.min(box[1], lat);
  box[2] = Math.max(box[2], lon);
  box[3] = Math.max(box[3], lat);
}

function lineMiddle(line) {
  const lengths = line.slice(1).map(([lon, lat], i) =>
    Math.hypot((lon - line[i][0]) * 0.972, lat - line[i][1]));
  const length = lengths.reduce((sum, leg) => sum + leg, 0);
  let remaining = length / 2;
  const index = lengths.findIndex(leg => {
    if (remaining <= leg && leg > 0) return true;
    remaining -= leg;
    return false;
  });
  if (index < 0) return null;
  const fraction = remaining / lengths[index];
  return {length, point: line[index].map((value, axis) => value + fraction * (line[index + 1][axis] - value))};
}

// Vector tile lines can extend past the extract. Clip each leg to the public bbox.
function clipLine(line) {
  const fragments = [];
  let fragment = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const delta = b.map((value, axis) => value - a[axis]);
    let from = 0, to = 1;
    for (const [axis, min, max] of [[0, west, east], [1, south, north]]) {
      if (!delta[axis]) {
        if (a[axis] < min || a[axis] > max) to = -1;
        continue;
      }
      const p = (min - a[axis]) / delta[axis], q = (max - a[axis]) / delta[axis];
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    }
    if (from < to) {
      if (!fragment.length) fragment.push(a.map((value, axis) => value + from * delta[axis]));
      fragment.push(a.map((value, axis) => value + to * delta[axis]));
    }
    if (fragment.length && to !== 1) {
      fragments.push(fragment);
      fragment = [];
    }
  }
  if (fragment.length) fragments.push(fragment);
  return fragments;
}

const pois = new Map();
const roads = new Map();
const roadKinds = new Set(['highway', 'major_road', 'medium_road', 'minor_road', 'path', 'other']);
for (let z = 11; z <= maxZoom; z++) {
  const [xmin, ymin] = tileXY(west, north, z);
  const [xmax, ymax] = tileXY(east, south, z);
  for (let x = xmin; x <= xmax; x++) {
    for (let y = ymin; y <= ymax; y++) {
      const tile = await tiles.getZxy(z, x, y);
      if (!tile) continue;
      const layers = new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers;
      for (const layer of [layers.pois, layers.places]) {
        for (let i = 0; i < (layer?.length ?? 0); i++) {
          const feature = layer.feature(i);
          if (feature.type !== 1) continue;
          const p = feature.properties;
          const aliases = names(p);
          if (!aliases.length) continue;
          const {coordinates} = feature.toGeoJSON(x, y, z).geometry;
          for (const point of Array.isArray(coordinates[0]) ? coordinates : [coordinates]) {
            if (!inBox(point)) continue;
            const kind = p.kind_detail || p.kind || 'poi';
            const minZoom = p.min_zoom ?? z;
            const key = feature.id ? `${layer.name}/${feature.id}/${kind}` :
              `${kind}/${aliases[0]}/${point.map(n => n.toFixed(4))}`;
            const previous = pois.get(key);
            pois.set(key, {names: [...new Set([...aliases, ...(previous?.names || [])])], kind,
              tileKind: p.kind, lon: round(point[0]), lat: round(point[1]), wikidata: p.wikidata,
              z: Math.min(minZoom, previous?.z ?? minZoom), tileId: feature.id});
          }
        }
      }
      if (z !== maxZoom) continue;
      const layer = layers.roads;
      for (let i = 0; i < (layer?.length ?? 0); i++) {
        const feature = layer.feature(i);
        const p = feature.properties;
        if (feature.type !== 2 || !roadKinds.has(p.kind)) continue;
        const aliases = names(p);
        if (!aliases.length) continue;
        const {coordinates, type} = feature.toGeoJSON(x, y, z).geometry;
        const key = aliases[0].normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
        const road = roads.get(key) || {names: new Set(), bbox: [Infinity, Infinity, -Infinity, -Infinity], length: 0};
        for (const line of type === 'LineString' ? [coordinates] : coordinates) {
          for (const fragment of clipLine(line)) {
            const middle = lineMiddle(fragment);
            if (!middle) continue;
            aliases.forEach(name => road.names.add(name));
            fragment.forEach(point => extend(road.bbox, point));
            if (middle.length > road.length) {
              road.length = middle.length;
              [road.lon, road.lat] = middle.point.map(round);
            }
            const prominence = p.min_zoom ?? z;
            road.z = Math.min(prominence, road.z ?? prominence);
            roads.set(key, road);
          }
        }
      }
    }
  }
}

const data = new URL('../data/source/', import.meta.url);
const namesById = new Set([...pois.values()].map(record => record.tileId));
try {
  const osm = decodeOverpass(await fs.readFile(new URL('bangkok-osm.json', data), 'utf8'));
  for (const element of osm.elements) {
    if (element.tags?.building && element.type !== 'node') {
      namesById.add(tileId(element));
    }
  }
} catch (error) {
  console.warn(`Named Overpass footprints unavailable: ${error.message.slice(0, 100)}`);
}

function clipRing(ring, axis, boundary, sign) {
  const result = [];
  let previous = ring.at(-1);
  for (const point of ring) {
    const inside = sign * (point[axis] - boundary) >= 0;
    const previousInside = sign * (previous[axis] - boundary) >= 0;
    if (inside !== previousInside) {
      const t = (boundary - previous[axis]) / (point[axis] - previous[axis]);
      result.push(previous.map((value, i) => value + t * (point[i] - value)));
    }
    if (inside) result.push(point);
    previous = point;
  }
  return result;
}

const areas = new Map();
const namedBuildings = [];
const [xmin, ymin] = tileXY(west, north, maxZoom);
const [xmax, ymax] = tileXY(east, south, maxZoom);
for (let x = xmin; x <= xmax; x++) {
  for (let y = ymin; y <= ymax; y++) {
    const tile = await tiles.getZxy(maxZoom, x, y);
    if (!tile) continue;
    const layer = new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers.buildings;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i);
      if (!feature.id || feature.type !== 3) continue;
      const p = feature.properties;
      const aliases = p.name ? names(p) : [];
      if (!namesById.has(feature.id) && !aliases.length) continue;
      const scale = (40075016.69 * 0.9715 / 2 ** maxZoom / feature.extent) ** 2;
      const signedArea = feature.loadGeometry().reduce((sum, ring) => {
        const clipped = [[0, 0, 1], [0, feature.extent, -1], [1, 0, 1], [1, feature.extent, -1]]
          .reduce((polygon, args) => clipRing(polygon, ...args), ring.map(({x, y}) => [x, y]));
        return sum + clipped.reduce((area, [x, y], j) => {
          const [nextX, nextY] = clipped[(j + 1) % clipped.length];
          return area + x * nextY - y * nextX;
        }, 0) / 2;
      }, 0);
      areas.set(feature.id, (areas.get(feature.id) || 0) + Math.abs(signedArea) * scale);
      if (aliases.length) {
        const geometry = feature.toGeoJSON(x, y, maxZoom).geometry;
        const bbox = [Infinity, Infinity, -Infinity, -Infinity];
        for (const point of geometry.coordinates.flat(geometry.type === 'Polygon' ? 1 : 2)) extend(bbox, point);
        const point = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
        if (inBox(point)) namedBuildings.push({names: aliases, kind: p.kind_detail || 'building',
          tileKind: 'building', lon: round(point[0]), lat: round(point[1]), tileId: feature.id});
      }
    }
  }
}
await file.close();
await fs.writeFile(new URL('tile-building-areas.json', data), JSON.stringify(Object.fromEntries(
  [...areas].map(([id, area]) => [id, Math.round(area)]))));
await fs.writeFile(new URL('tile-pois.json', data), JSON.stringify([...pois.values(), ...namedBuildings]));
await fs.writeFile(new URL('tile-roads.json', data), JSON.stringify([...roads.values()].map(road => ({
  ...road, kind: 'street', names: [...road.names], bbox: road.bbox.map(round)
}))));
console.log(`${pois.size} named point features, ${roads.size} named streets, ${areas.size} named footprints, ${namedBuildings.length} named building fragments`);
