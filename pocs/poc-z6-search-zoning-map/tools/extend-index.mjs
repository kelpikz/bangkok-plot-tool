import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {gunzipSync, gzipSync} from 'node:zlib';
import '../search.js';

let core;
globalThis.BangkokIndexPayload = (_, encoded) => {
  core = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')));
};
await import('../../poc-a2-search/data/index/core.js');
delete globalThis.BangkokIndexPayload;

const {exactKey, streetKey, terms} = BangkokSearch;
const oldStarts = new Uint32Array(Uint8Array.fromBase64(core.offsets).buffer);
const oldIds = new Uint32Array(Uint8Array.fromBase64(core.postings).buffer);
const positions = new Map(core.keys.map((key, i) => [key, oldIds.subarray(oldStarts[i], oldStarts[i + 1])]));

function addAliases(id, aliases) {
  const row = core.rows[id];
  row[1] = [...new Set([...(row[1]?.split('\n') ?? []), ...aliases])].filter(Boolean).join('\n');
  for (const alias of aliases) {
    const keys = [exactKey(alias), ...terms(alias)];
    if (core.kinds[row[2]] === 'street') keys.push(streetKey(alias));
    for (const key of keys) {
      const ids = positions.get(key) || [];
      if (!ids.includes(id)) positions.set(key, [...ids, id].sort((a, b) => a - b));
    }
  }
}

function contains({type, coordinates}, [lon, lat]) {
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  function insideRing(ring) {
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1];
      const [x2, y2] = ring[i];
      if ((y1 > lat) !== (y2 > lat) && lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1)) inside = !inside;
    }
    return inside;
  }
  return polygons.some(([shell, ...holes]) => insideRing(shell) && !holes.some(insideRing));
}

const {features} = JSON.parse(await readFile(new URL('../data/bma-admin-area.geojson', import.meta.url), 'utf8'));
const districts = new Set();
const subdistricts = new Set();
function addDivision(name, kind, names, code, ids, geometry, parent) {
  let candidates = core.rows.flatMap((row, id) => row[0] === name && core.kinds[row[2]] === kind ? [id] : []);
  if (candidates.length > 1) {
    candidates = candidates.filter(id => contains(geometry, core.rows[id].slice(3, 5).map(value => value / 1e6)));
  }
  assert.equal(candidates.length, 1, name + ' ' + code);
  const [id] = candidates;
  assert.ok(!ids.has(id), code);
  ids.add(id);
  core.rows[id][9] = [code, parent];
  addAliases(id, names);
}

const addedDistricts = new Set();
for (const {properties: bma, geometry} of features) {
  const district = 'เขต' + bma.DISTRICT_NAME_T;
  const subdistrict = 'แขวง' + bma.SUBDISTRICT_NAME_T;
  if (!addedDistricts.has(bma.DISTRICT_CODE)) {
    addDivision(district, 'district', [district, bma.DISTRICT_NAME_T, bma.DISTRICT_NAME_E,
      bma.DISTRICT_NAME_E + ' District'], bma.DISTRICT_CODE, districts);
    addedDistricts.add(bma.DISTRICT_CODE);
  }
  addDivision(subdistrict, 'subdistrict', [subdistrict, bma.SUBDISTRICT_NAME_T, bma.SUBDISTRICT_NAME_E,
    bma.SUBDISTRICT_NAME_E + ' Subdistrict', subdistrict + ' ' + district,
    bma.SUBDISTRICT_NAME_E + ' ' + bma.DISTRICT_NAME_E], bma.SUBDISTRICT_CODE, subdistricts, geometry,
  district + ' · ' + bma.DISTRICT_NAME_E);
}
assert.equal(districts.size, 50);
assert.equal(subdistricts.size, 180);

// The Debaratna and Charan Sanitwong pins use vertices on their named roads
// inside BMA. Both vertices come from z15 in the Protomaps BMA archive.
const changes = [
  ['ท่าอากาศยานดอนเมือง', 'airport', ['Don Mueang Airport', 'DMK']],
  ['สถาบันเทคโนโลยีพระจอมเกล้าเจ้าคุณทหารลาดกระบัง', 'university', ['KMITL', 'Lat Krabang KMITL']],
  ['ศูนย์เรียนรู้ป่าชายเลนบางขุนเทียน', 'park', ['Bang Khun Thian Mangrove Learning Center', 'Bang Khun Thian seaside', 'ชายทะเลบางขุนเทียน']],
  ['ถนนพระรามที่ 4', 'street', ['ถนนพระราม 4', 'Rama 4 Road']],
  ['ถนนเทพรัตน', 'street', ['Bang Na-Trat Road', 'ถนนบางนา-ตราด'], [100.621494, 13.670481]],
  ['ถนนจรัญสนิทวงศ์', 'street', [], [100.478425, 13.769427]]
];

for (const [name, kind, aliases, point] of changes) {
  const candidates = core.rows.flatMap((row, id) => row[0] === name && core.kinds[row[2]] === kind ? [id] : []);
  assert.equal(candidates.length, 1, name);
  const [id] = candidates;
  const row = core.rows[id];
  if (point) [row[3], row[4]] = point.map(coordinate => Math.round(coordinate * 1e6));
  addAliases(id, aliases);
}

core.keys = [...positions.keys()].sort();
const starts = [0];
const ids = [];
for (const key of core.keys) {
  for (const id of positions.get(key)) ids.push(id);
  starts.push(ids.length);
}
core.offsets = Buffer.from(Uint32Array.from(starts).buffer).toString('base64');
core.postings = Buffer.from(Uint32Array.from(ids).buffer).toString('base64');
const payload = Buffer.from(JSON.stringify(core));
const compressed = gzipSync(payload);
const script = Buffer.from(`BangkokIndexPayload("core","${compressed.toString('base64')}");\n`);
const original = new URL('../../poc-a2-search/data/index/build.json', import.meta.url);
const metadata = JSON.parse(await readFile(original, 'utf8'));
metadata.core = {rows: core.rows.length, terms: core.keys.length, raw: payload.length, gzipped: compressed.length,
  script: script.length, scriptGzipped: gzipSync(script).length};
metadata.z6 = {officialDistricts: districts.size, officialSubdistricts: subdistricts.size,
  aliases: changes.map(([name, , aliases, point]) => ({name, aliases, point}))};
await writeFile(new URL('../data/index/core.js', import.meta.url), script);
await writeFile(new URL('../data/index/build.json', import.meta.url), `${JSON.stringify(metadata, null, 2)}\n`);
