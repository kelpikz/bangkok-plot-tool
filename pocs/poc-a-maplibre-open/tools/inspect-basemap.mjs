import fs from 'node:fs/promises';
import {VectorTile} from '../data/tools/node_modules/@mapbox/vector-tile/index.js';
import {PbfReader} from '../data/tools/node_modules/pbf/index.js';

const dir = new URL('../data/', import.meta.url);
const osm = JSON.parse(await fs.readFile(new URL('reference/osm', dir), 'utf8'));
const info = JSON.parse(await fs.readFile(new URL('tilejson.json', dir), 'utf8'));
const buildings = osm.elements.filter(e => e.type !== 'node' && (e.tags?.building || e.tags?.['building:part']));
const points = new Map(osm.elements.filter(e => e.type === 'node').map(e => [e.id, [e.lon, e.lat]]));
const ways = new Map(osm.elements.filter(e => e.type === 'way').map(e => [e.id, e]));
const shapes = new Map();
const bbox = [100.525, 13.718, 100.54, 13.728];
function overlaps(w, s, e, n) { return w < bbox[2] && s < bbox[3] && e > bbox[0] && n > bbox[1]; }
for (const building of buildings) {
  const nodes = building.type === 'way' ? building.nodes : building.members.flatMap(m => ways.get(m.ref)?.nodes || []);
  const coords = nodes.map(id => points.get(id)).filter(Boolean);
  if (!coords.length) continue;
  const xs = coords.map(p => p[0]), ys = coords.map(p => p[1]);
  if (!overlaps(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) continue;
  shapes.set(`${building.type}:${building.id}`, building.tags);
}
const z = 14;
const xAt = lon => Math.floor((lon + 180) / 360 * 2 ** z);
const yAt = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);
const tasks = [];
for (let x = xAt(bbox[0]); x <= xAt(bbox[2]); x++) {
  for (let y = yAt(bbox[3]); y <= yAt(bbox[1]); y++) tasks.push([x, y]);
}
const selected = new Map();
for (const [x, y] of tasks) {
  const url = info.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y);
  const name = new URL(`reference/ofm-${z}-${x}-${y}.pbf`, dir);
  const buffer = await fs.readFile(name).catch(async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(name, data);
    return data;
  });
  const layer = new VectorTile(new PbfReader(buffer)).layers.building;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const geometry = feature.toGeoJSON(x, y, z).geometry;
    const coordinates = geometry.coordinates.flat(geometry.type === 'MultiPolygon' ? 2 : 1);
    const xs = coordinates.map(p => p[0]), ys = coordinates.map(p => p[1]);
    if (overlaps(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) selected.set(feature.id, feature.properties);
  }
}
const visible = [...selected].filter(([, props]) => !('hide_3d' in props));
function numericHeight(tags) { return /^(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)\s*(?:m)?$/i.test((tags?.height || tags?.['building:height'] || '').trim()); }
function standardTags(id) {
  const type = {2: 'way', 3: 'relation'}[id % 10];
  return type ? shapes.get(`${type}:${Math.floor(id / 10)}`) : undefined;
}
function heightAgrees(tags, properties) {
  return numericHeight(tags) && Math.ceil(parseFloat(tags.height || tags['building:height'])) === properties.render_height;
}
function counts(features) {
  return {tileFeatures: features.length, standardIdMatches: features.filter(([id]) => standardTags(id)).length,
    positiveRenderHeight: features.filter(([, p]) => p.render_height > 0).length,
    tileHeightFive: features.filter(([, p]) => p.render_height === 5).length,
    explicitOsmHeight: features.filter(([id]) => numericHeight(standardTags(id))).length,
    explicitHeightAgrees: features.filter(([id, p]) => heightAgrees(standardTags(id), p)).length,
    nonstandardIdAndHeightAgrees: features.filter(([id, p]) => id % 10 === 0 &&
      heightAgrees(shapes.get(`way:${Math.floor(id / 10)}`), p)).length,
    otherHeightTags: features.filter(([id]) => {
      const t = standardTags(id);
      return (t?.height || t?.['building:height']) && !numericHeight(t);
    }).map(([id]) => standardTags(id).height || standardTags(id)['building:height']),
    levelsOnly: features.filter(([id]) => {
      const t = standardTags(id);
      return t && !t.height && !t['building:height'] && +(t['building:levels'] || t.levels) > 0;
    }).length};
}
const output = {tiles: tasks.map(([x, y]) => [z, x, y]), osmBuildingBboxes: shapes.size,
  osmExplicitHeight: [...shapes.values()].filter(numericHeight).length,
  all: counts([...selected]), extrusion: counts(visible),
  unmatchedStandardIds: [...selected.keys()].filter(id => id % 10 > 0 && !standardTags(id)).slice(0, 15)};
await fs.writeFile(new URL('basemap-counts.json', dir), JSON.stringify(output, null, 2));
console.log(output);
