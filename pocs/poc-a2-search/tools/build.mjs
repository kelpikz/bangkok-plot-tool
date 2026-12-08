import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {gzipSync} from 'node:zlib';
import {decodeOverpass, tileId} from './osm.mjs';
import '../search.js';

const {compact, exactKey, terms, streetKey} = globalThis.BangkokSearch;
const source = new URL('../data/source/', import.meta.url);
const output = new URL('../data/index/', import.meta.url);
const read = name => fs.readFile(new URL(name, source), 'utf8');
const json = async name => JSON.parse(await read(name));
const unique = values => [...new Set(values.filter(Boolean).map(value => value.trim()).filter(Boolean))];
const started = performance.now();
const landmarks = new Map(Object.entries({airport: 85, temple: 54, mall: 48, park: 46, station: 39,
  university: 48, hospital: 36, government: 30, attraction: 43, marketplace: 54, museum: 41, landmark: 53}));
const kindAliases = new Map(Object.entries({aerodrome: 'airport', place_of_worship: 'temple',
  buddhist: 'temple', buddhist_temple: 'temple', hindu_temple: 'temple', shopping_mall: 'mall',
  train_station: 'station', subway_station: 'station', railway_station: 'station', metro_station: 'station',
  halt: 'station', light_rail_station: 'station', tourist_attraction: 'attraction', tourist_spot: 'attraction',
  castle: 'landmark', skyscraper: 'landmark', townhall: 'government', government_building: 'government',
  government_office: 'government', college_and_university: 'university', public_park: 'park'}));
const category = kind => kindAliases.get(kind) || kind || 'place';
const shopWords = /shop|store|service|restaurant|cafe|coffee|tea|salon|clinic|pharmacy|eatery|studio|parking|food|bar|mcdonald|ร้าน|คาเฟ่|คลินิก|อาหาร/i;
const kindsApart = new Set(['street', 'district', 'subdistrict', 'neighborhood', 'station', 'bus_stop', 'stop', 'information']);
const areaById = await json('tile-building-areas.json');
const overpass = decodeOverpass(await read('bangkok-osm.json'));
const localOsm = await json('local-osm.json');

function railNetwork(tags) {
  const description = Object.entries(tags).filter(([key]) => /^(?:network|operator|line|brand)(?::|$)/.test(key))
    .map(([, value]) => value).join(' ');
  if (/\barl\b|airport rail|airport link|asia era one|แอร์พอร์ต|รถไฟฟ้าเชื่อมท่าอากาศยาน|เอเชีย\s*เอรา\s*วัน/i.test(description)) return 'Airport Rail Link';
  if (/railway of thailand|srt|การรถไฟแห่งประเทศไทย|รถไฟชานเมือง|red line|สายสีแดง/i.test(description)) return 'SRT';
  if (/\bmrt\b|\bbem\b|bangkok monorail|rapid transit authority|การรถไฟฟ้าขนส่งมวลชน|สายสีน้ำเงิน|สายสีม่วง|สายสีเหลือง|สายสีชมพู/i.test(description)) return 'MRT';
  if (/\bbtsc?\b|bangkok mass transit|skytrain|รถไฟฟ้าบีทีเอส|ระบบขนส่งมวลชนกรุงเทพ|สายสีทอง/i.test(description)) return 'BTS';
  if (/^(?:BL|PP|YL|PK)\d+$/i.test(tags.ref)) return 'MRT';
  if (/^(?:N|E|W|S|G)\d+$/i.test(tags.ref) && tags.station === 'subway') return 'BTS';
  return '';
}

function osmKind(tags) {
  if (tags.aeroway === 'aerodrome') return 'airport';
  if (['station', 'halt'].includes(tags.railway) || (tags.public_transport === 'station' && tags.train === 'yes')) return 'station';
  if (tags.building && +(tags.height || tags['note:height']) >= 100) return 'landmark';
  if (tags.amenity === 'place_of_worship') return tags.religion === 'buddhist' ? 'temple' : 'place_of_worship';
  if (tags.historic === 'castle') return 'landmark';
  if (tags.office === 'government') return 'government';
  return category(tags.amenity || tags.shop || tags.leisure || tags.tourism || tags.historic || tags.office ||
    (tags.building ? 'building' : 'place'));
}

function osmRecord(element) {
  const t = element.tags;
  const kind = osmKind(t);
  const names = unique([t.name || t['addr:housename'], t['name:en'] || t['addr:housename:en'],
    t['name:th'] || t['addr:housename:th'], t['name:th-Latn'],
    ...['alt_name', 'alt_name:en', 'alt_name:th', 'short_name', 'short_name:en', 'short_name:th',
      'official_name:en', 'official_name:th', 'old_name', 'old_name:en'].flatMap(key => (t[key] || '').split(';'))]);
  const id = tileId(element);
  const b = element.bounds;
  const lon = element.lon ?? (b ? (b.minlon + b.maxlon) / 2 : NaN);
  const lat = element.lat ?? (b ? (b.minlat + b.maxlat) / 2 : NaN);
  const network = kind === 'station' ? railNetwork(t) : '';
  return {names, lon, lat, kind, id, network, source: 'osm', wikidata: t.wikidata, area: element.area || areaById[id] || 0};
}

const entities = new Map();
for (const row of await json('tile-pois.json')) {
  const administrative = ['administrative', 'locality', 'neighbourhood', 'macrohood', 'microhood', 'locality'].includes(row.tileKind);
  if (administrative) continue;
  const kind = category(row.tileKind === 'place_of_worship' && row.kind !== 'buddhist' ? row.kind : row.tileKind);
  const id = row.tileId || `${row.names[0]}/${row.lon}/${row.lat}`;
  entities.set(id, {...row, kind, id, area: areaById[row.tileId] || 0, source: 'tiles'});
}
for (const element of [...overpass.elements, ...localOsm]) {
  const record = osmRecord(element);
  if (!valid(record)) continue;
  const previous = entities.get(record.id);
  if (previous) {
    record.z = previous.z;
    record.names = unique([...record.names, ...previous.names]);
    if (!element.area && element.type !== 'node') ({lon: record.lon, lat: record.lat} = previous);
    if (!landmarks.has(record.kind) && landmarks.has(previous.kind)) record.kind = previous.kind;
  }
  entities.set(record.id, record);
}

const divisions = (await read('divisions.jsonl')).trimEnd().split('\n').map(JSON.parse);
const bangkok = divisions.find(row => row.en === 'Bangkok' && row.subtype === 'region');
const local = divisions.filter(row => row.hierarchies.some(path => path.some(entry => entry.division_id === bangkok.id)));
const thaiDistricts = new Map(local.filter(row => row.subtype === 'macrohood' && row.en)
  .map(row => [compact(row.en), row]));
const admin = [];
for (const row of local) {
  const district = row.subtype === 'county';
  if (!district && !row.name?.startsWith('แขวง')) continue;
  const thai = district ? thaiDistricts.get(compact(row.en || row.name)) : row;
  const shortEn = row.en?.replace(/\s+(?:Subdistrict|District)$/iu, '');
  const shortTh = (thai?.th || thai?.name || '').replace(/^(?:เขต|แขวง)\s*/u, '');
  const name = shortTh && `${district ? 'เขต' : 'แขวง'}${shortTh}`;
  const names = unique([name, shortEn && `${shortEn} ${district ? 'District' : 'Subdistrict'}`, shortTh, shortEn,
    shortEn && `${district ? 'Khet' : 'Khwaeng'} ${shortEn}`]);
  admin.push({...row, names, kind: district ? 'district' : 'subdistrict', source: 'divisions',
    wikidata: row.wikidata || thai?.wikidata});
}

const roads = (await json('tile-roads.json')).map(row => ({...row, source: 'tiles'}));

function valid(record) {
  return record.names.length && record.lon >= 100.3279 && record.lon <= 100.9385 &&
    record.lat >= 13.4939 && record.lat <= 13.9551;
}

function variants(record) {
  const {kind, names, network} = record;
  let aliases = [];
  if (kind === 'marketplace') aliases = names.map(name => name.replace(/\s+(?:weekend\s+)?market$/iu, ''));
  if (kind === 'airport') aliases = names.map(name => name.replace(/\s+(?:international\s+)?airport$/iu, '').replace(/^ท่าอากาศยาน/u, ''));
  if (network) {
    const labels = network === 'Airport Rail Link' ? [network, 'ARL'] : [network];
    aliases.push(...labels.flatMap(label => names.flatMap(name => [`${label} ${name}`, `${name} ${label}`])));
  }
  // OSM records the tower's former name in its Commons category and Wikipedia confirms it.
  if (record.wikidata === 'Q1640197') aliases.push('MahaNakhon', 'มหานคร');
  return unique([...names, ...aliases]);
}

function prominence(record) {
  const zoom = record.z ?? 17;
  const area = Math.min(26, Math.max(0, 5 * Math.log2((record.area || 0) / 300 + 1)));
  const roadClass = record.kind === 'street' ? 60 : 0;
  const adminClass = record.kind === 'district' ? 14 : record.kind === 'subdistrict' ? 10 : 0;
  const osm = record.source === 'overture' ? 0 : 17;
  return Math.round((landmarks.get(record.kind) || 0) + roadClass + adminClass + osm +
    Math.max(0, 17 - zoom) * 5 + area + (record.wikidata ? 35 : 0) +
    (record.network ? 14 : 0) + (record.confidence || 0) * 24);
}

function compatible(a, b) {
  if (a.kind === b.kind) return !a.network || !b.network || a.network === b.network;
  const road = a.kind === 'street' ? a : b.kind === 'street' ? b : null;
  const other = road === a ? b : a;
  if (road && other.source !== 'overture' && other.kind === 'attraction' &&
    other.names.some(name => /^(?:ถนน|ซอย)|\b(?:road|street)\b/iu.test(name))) return true;
  if (kindsApart.has(a.kind) || kindsApart.has(b.kind)) return false;
  return true;
}

const exactCells = new Map();
const trustedCells = new Map();
const distance = (a, b) => Math.hypot((a.lon - b.lon) * 108000, (a.lat - b.lat) * 111195);
const cell = (lon, lat) => [Math.floor(lon * 108000 / 150), Math.floor(lat * 111195 / 150)];
function* cellsNear(record) {
  const [x, y] = cell(record.lon, record.lat);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) yield `${x + dx}/${y + dy}`;
}

function nearlySame(a, b) {
  if (Math.min(a.length, b.length) < 7 || Math.abs(a.length - b.length) > 1) return false;
  if (a[0] !== b[0] || a[1] !== b[1]) return false;
  if (a.length > b.length) [a, b] = [b, a];
  let errors = 0;
  for (let i = 0, j = 0; i < a.length; i++, j++) {
    if (a[i] === b[j]) continue;
    if (++errors > 1) return false;
    if (a.length !== b.length) i--;
  }
  return true;
}

const records = [];
let exactDuplicates = 0, similarDuplicates = 0;
const getKeys = names => unique(names.map(compact));
function addRecord(record) {
  if (!valid(record)) return;
  const keys = getKeys(record.names);
  if (!keys.length) return;
  const near = [...cellsNear(record)];
  const ownCell = cell(record.lon, record.lat).join('/');
  let duplicate, nearest = 150;
  for (const key of keys) {
    for (const location of near) {
      for (const previous of exactCells.get(`${location}/${key}`) || []) {
        const separation = distance(record, previous);
        if (separation >= nearest || !compatible(record, previous) ||
          (record.wikidata && previous.wikidata && record.wikidata !== previous.wikidata)) continue;
        duplicate = previous;
        nearest = separation;
      }
    }
  }
  if (duplicate) exactDuplicates++;
  if (!duplicate && record.source === 'overture') {
    for (const location of near) {
      for (const previous of trustedCells.get(location) || []) {
        const separation = distance(record, previous);
        if (separation >= nearest || !compatible(record, previous)) continue;
        if (!previous.keys.some(a => keys.some(b => nearlySame(a, b)))) continue;
        duplicate = previous;
        nearest = separation;
      }
    }
    if (duplicate) similarDuplicates++;
  }
  if (duplicate) {
    // Keep coordinates from the stronger source, and keep new spellings from both.
    duplicate.names = unique([...duplicate.names, ...record.names]);
    if (record.kind === 'street' && duplicate.kind !== 'street') {
      const {bbox, lon, lat} = record;
      Object.assign(duplicate, {kind: 'street', bbox, lon, lat});
    }
    return;
  }
  record.keys = keys;
  record.rank = prominence(record);
  records.push(record);
  for (const key of keys) {
    const bucketKey = `${ownCell}/${key}`;
    const bucket = exactCells.get(bucketKey);
    if (bucket) bucket.push(record);
    else exactCells.set(bucketKey, [record]);
  }
  if (record.source !== 'overture' && !kindsApart.has(record.kind)) {
    const bucket = trustedCells.get(ownCell);
    if (bucket) bucket.push(record);
    else trustedCells.set(ownCell, [record]);
  }
}

const trusted = [...entities.values(), ...admin, ...roads].sort((a, b) => prominence(b) - prominence(a));
trusted.forEach(addRecord);
let overtureRows = 0, missingName = 0;
const datasets = new Set();
const overture = [];
for await (const line of createInterface({input: createReadStream(new URL('places.jsonl', source)), crlfDelay: Infinity})) {
  const row = JSON.parse(line);
  overtureRows++;
  row.datasets.forEach(dataset => datasets.add(dataset));
  const names = unique([row.name, row.en, row.th]);
  if (!names.length || !getKeys(names).length) {
    missingName++;
    continue;
  }
  overture.push({names, lon: row.lon, lat: row.lat, source: 'overture', confidence: row.confidence,
    kind: category(kindAliases.get(row.kind) || kindAliases.get(row.basic_category) || row.kind || row.basic_category)});
}
overture.sort((a, b) => prominence(b) - prominence(a)).forEach(addRecord);

const core = [], pois = [];
const coreKinds = new Set(['street', 'district', 'subdistrict', ...landmarks.keys()]);
for (const row of records) {
  row.names = variants(row);
  row.tenant = !landmarks.has(row.kind) && !kindsApart.has(row.kind) &&
    (shopWords.test(row.kind) || row.names.some(name => shopWords.test(name))) &&
    [...cellsNear(row)].some(location => (trustedCells.get(location) || []).some(parent =>
      landmarks.has(parent.kind) && distance(row, parent) < 150 && parent.keys.some(parentKey =>
        parentKey.length >= 5 && row.keys.some(key => key !== parentKey && key.includes(parentKey)))));
  const prominent = row.source !== 'overture' && (row.wikidata || row.z <= 13 || row.area >= 8000);
  (coreKinds.has(row.kind) && row.source !== 'overture' || prominent ? core : pois).push(row);
}

const base64 = values => Buffer.from(values.buffer).toString('base64');
async function writeIndex(name, records) {
  const kinds = [...new Set(records.map(row => row.kind))];
  const networks = ['', ...new Set(records.map(row => row.network).filter(Boolean))];
  const lists = new Map();
  const rows = records.map((row, id) => {
    const keys = new Set(row.names.flatMap(name => [...terms(name), exactKey(name)]).filter(key => key !== '='));
    if (row.kind === 'street') row.names.forEach(name => keys.add(streetKey(name)));
    for (const key of keys) {
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).push(id);
    }
    const item = [row.names[0], row.names.slice(1).join('\n'), kinds.indexOf(row.kind),
      Math.round(row.lon * 1e6), Math.round(row.lat * 1e6), row.rank];
    if (row.bbox || row.network || row.tenant) item.push(row.bbox || null, networks.indexOf(row.network || ''), row.tenant ? 1 : 0);
    return item;
  });
  const keys = [...lists.keys()].sort();
  const offsets = new Uint32Array(keys.length + 1);
  keys.forEach((key, i) => { offsets[i + 1] = offsets[i] + lists.get(key).length; });
  const postings = new Uint32Array(offsets.at(-1));
  keys.forEach((key, i) => postings.set(lists.get(key), offsets[i]));
  const payload = JSON.stringify({kinds, networks, rows, keys, offsets: base64(offsets), postings: base64(postings)});
  const gz = gzipSync(payload, {level: 6});
  const script = `// Bangkok BMA search database. See REPORT.md for data licences.\n` +
    `globalThis.BangkokIndexPayload('${name}','${gz.toString('base64')}');\n`;
  await fs.writeFile(new URL(`${name}.js`, output), script);
  return {rows: rows.length, terms: keys.length, raw: Buffer.byteLength(payload), gzipped: gz.length,
    script: Buffer.byteLength(script), scriptGzipped: gzipSync(script).length};
}

const stats = {tilePOIs: entities.size, overpassRecovered: overpass.elements.length, overpassTruncated: overpass.truncated,
  localOsm: localOsm.length, roads: roads.length, districts: admin.filter(row => row.kind === 'district').length,
  subdistricts: admin.filter(row => row.kind === 'subdistrict').length,
  stations: Object.fromEntries(['BTS', 'MRT', 'Airport Rail Link', 'SRT', ''].map(network => [network || 'untagged',
    core.filter(row => row.kind === 'station' && (row.network || '') === network).length])),
  overtureRows, missingName, datasets: [...datasets].sort(), exactDuplicates, similarDuplicates,
  core: await writeIndex('core', core), pois: await writeIndex('pois', pois)};
stats.buildMs = performance.now() - started;
await fs.writeFile(new URL('build.json', output), JSON.stringify(stats, null, 2) + '\n');
console.log(stats);
