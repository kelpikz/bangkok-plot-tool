import assert from 'node:assert/strict';
import { open } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { bounds, toLngLat, toMetres } from '../src/plot/geometry.ts';
import {
  basemapRoadName, classifyBasemapRoad, highwayMessage, plotOverlapsHighway, pointOnHighway, segmentCrossesHighway,
} from '../src/plot/highways.ts';
import { openCells } from './plot-cells.mjs';
import { points } from './plot-test.mjs';

async function loadBasemapHighways(box) {
  const archive = await open(new URL('../public/tiles/bma.pmtiles', import.meta.url));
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
    const [w, s, e, n] = box;
    const highways = [];
    for (let x = tileX(w); x <= tileX(e); x++) {
      for (let y = tileY(n); y <= tileY(s); y++) {
        const tile = await tiles.getZxy(z, x, y);
        if (!tile) continue;
        const layer = new VectorTile(new PbfReader(tile.data)).layers.roads;
        if (!layer) continue;
        for (let i = 0; i < layer.length; i++) {
          const feature = layer.feature(i);
          const tier = classifyBasemapRoad(feature.properties);
          if (!tier) continue;
          const geometry = feature.toGeoJSON(x, y, z).geometry;
          const lines = geometry.type === 'LineString' ? [geometry.coordinates]
            : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
          const name = basemapRoadName(feature.properties);
          for (const raw of lines) {
            if (raw.length < 2) continue;
            const line = raw.map(toMetres);
            highways.push({ tier, name, line, box: bounds([line]) });
          }
        }
      }
    }
    return highways;
  } finally {
    await archive.close();
  }
}

function squareAround(lngLat, halfM = 15) {
  const [x, y] = toMetres(lngLat);
  const corners = [
    toLngLat([x - halfM, y - halfM]),
    toLngLat([x + halfM, y - halfM]),
    toLngLat([x + halfM, y + halfM]),
    toLngLat([x - halfM, y + halfM]),
  ];
  return [[...corners, corners[0]]];
}

// 1. Unit tests for basemap classification (Protomaps & OpenMapTiles schemas)
assert.equal(classifyBasemapRoad({ kind: 'highway', kind_detail: 'motorway', is_bridge: true }), 'highway');
assert.equal(classifyBasemapRoad({ kind: 'highway', kind_detail: 'motorway_link', is_link: true }), 'highway_link');
assert.equal(classifyBasemapRoad({ kind: 'highway', kind_detail: 'motorway', is_tunnel: true }), null);
assert.equal(classifyBasemapRoad({ kind: 'major_road', kind_detail: 'primary' }), 'major');
assert.equal(classifyBasemapRoad({ kind: 'major_road', kind_detail: 'secondary' }), 'major');
assert.equal(classifyBasemapRoad({ kind: 'minor_road', kind_detail: 'residential' }), null);
assert.equal(classifyBasemapRoad({ class: 'motorway', brunnel: 'bridge' }), 'highway');
assert.equal(classifyBasemapRoad({ class: 'motorway', ramp: 1 }), 'highway_link');
assert.equal(classifyBasemapRoad({ class: 'motorway', brunnel: 'tunnel' }), null);
assert.equal(classifyBasemapRoad({ class: 'primary' }), 'major');
assert.equal(classifyBasemapRoad({ class: 'minor' }), null);

const cells = await openCells();
const highways = await loadBasemapHighways([100.51, 13.70, 100.56, 13.75]);
assert.ok(highways.some(row => row.tier === 'highway' && /Sirat Expressway/i.test(row.name)), 'Loaded Sirat Expressway from local PMTiles');
assert.ok(highways.some(row => row.tier === 'highway' && /Chaloem Mahanakhon Expressway/i.test(row.name)), 'Loaded Chaloem Mahanakhon Expressway');

// 2. All 11 reference plots must remain selectable and unblocked
for (const test of points) {
  const { data, estimate } = await cells.plotAt(test.point);
  assert.ok(estimate, `${test.id} resolves an estimated plot`);
  assert.equal(pointOnHighway(test.point, data, highways, { includeMajor: false }), null, `${test.id} click not blocked`);
  assert.equal(plotOverlapsHighway(estimate.ring, data, highways, 'estimate'), null, `${test.id} estimate not blocked`);
}

// 3. Existing E2E custom-drawn plot on Soi Sala Daeng 1 must remain allowed
const e2eDrawn = [[[100.54049, 13.72656], [100.54070, 13.72656], [100.54070, 13.72672], [100.54049, 13.72672], [100.54049, 13.72656]]];
const e2eData = (await cells.load(bounds(e2eDrawn))).data;
for (const corner of e2eDrawn[0].slice(0, -1)) {
  assert.equal(pointOnHighway(corner, e2eData, highways, { includeMajor: true }), null, 'e2e-drawn corner allowed');
}
assert.equal(plotOverlapsHighway(e2eDrawn, e2eData, highways, 'drawn'), null, 'e2e-drawn polygon allowed');

// 4. Valid land parcels right beside Sirat Expressway must remain selectable
for (const valid of [
  { label: 'Central Labour Court (east of Sirat)', pt: [100.5194, 13.7360] },
  { label: 'West of Sirat (Trok Chalong Krung)', pt: [100.5177, 13.7358] },
]) {
  const { data, estimate } = await cells.plotAt(valid.pt);
  assert.ok(estimate, `${valid.label} finds an estimate`);
  assert.equal(pointOnHighway(valid.pt, data, highways, { includeMajor: false }), null, `${valid.label} click allowed`);
  assert.equal(plotOverlapsHighway(estimate.ring, data, highways, 'estimate'), null, `${valid.label} estimate allowed`);
}

// 5. Screenshot bug: block 51730081 over Sirat Expressway near Hua Lamphong must be blocked (click & draw)
const siratClick = [100.5186, 13.7359];
const siratLoaded = await cells.plotAt(siratClick);
assert.ok(siratLoaded.estimate, 'Raw cell still contains block 51730081 before filtering');
const siratPointHit = pointOnHighway(siratClick, siratLoaded.data, highways, { includeMajor: false });
assert.ok(siratPointHit, 'Clicking on Sirat Expressway is blocked');
assert.match(highwayMessage(siratPointHit, 'select'), /major highway/i);
const siratEstHit = plotOverlapsHighway(siratLoaded.estimate.ring, siratLoaded.data, highways, 'estimate');
assert.ok(siratEstHit, 'Block 51730081 estimate over Sirat Expressway is blocked');
// Also verify fallback when basemap highways array is empty (2568-draft ถนน still blocks block 51730081)
assert.ok(plotOverlapsHighway(siratLoaded.estimate.ring, siratLoaded.data, [], 'estimate'), 'Block 51730081 blocked even without basemap tiles');

// 6. Sirat Expressway ramp (motorway_link not covered by draft ถนน) must be blocked
const rampClick = [100.5175, 13.7388];
const rampLoaded = await cells.plotAt(rampClick);
assert.ok(pointOnHighway(rampClick, rampLoaded.data, highways, { includeMajor: false }), 'Clicking Sirat ramp is blocked');
assert.ok(plotOverlapsHighway(squareAround(rampClick, 12), rampLoaded.data, highways, 'drawn'), 'Drawing over Sirat ramp is blocked');

// 7. Drawing plots over major expressways & arterial highways must be blocked
const highwaySamples = [
  { label: 'Sirat Expressway', find: row => row.tier === 'highway' && /Sirat Expressway/i.test(row.name) },
  { label: 'Chaloem Mahanakhon Expressway', find: row => row.tier === 'highway' && /Chaloem Mahanakhon Expressway/i.test(row.name) },
  { label: 'Rama IV Road', find: row => row.tier === 'major' && /Rama IV Road/i.test(row.name) },
  { label: 'Sathon Nuea Road', find: row => row.tier === 'major' && /Sathon Nuea Road/i.test(row.name) },
  { label: 'Si Lom Road', find: row => row.tier === 'major' && /Si Lom Road/i.test(row.name) },
];
for (const sample of highwaySamples) {
  const road = highways.find(row => {
    if (!sample.find(row)) return false;
    const [lng, lat] = toLngLat(row.line[Math.floor(row.line.length / 2)]);
    return lng > 100.515 && lng < 100.555 && lat > 13.705 && lat < 13.745;
  });
  assert.ok(road, `Found sample line for ${sample.label}`);
  const mid = toLngLat(road.line[Math.floor(road.line.length / 2)]);
  const box = squareAround(mid, 15);
  const { data } = await cells.load(bounds(box));
  assert.ok(pointOnHighway(mid, data, highways, { includeMajor: true }), `Drawing corner on ${sample.label} is blocked`);
  assert.ok(plotOverlapsHighway(box, data, highways, 'drawn'), `Drawn plot over ${sample.label} is blocked`);
}

// 8. Spanning a drawn plot across Sirat Expressway (all corners on valid land, edges cross the highway) must be blocked
const spanSirat = [[
  [100.5177, 13.7357],
  [100.5194, 13.7357],
  [100.5194, 13.7361],
  [100.5177, 13.7361],
  [100.5177, 13.7357],
]];
const spanData = (await cells.load(bounds(spanSirat))).data;
assert.equal(pointOnHighway(spanSirat[0][0], spanData, highways, { includeMajor: true }), null, 'West corner is valid land');
assert.equal(pointOnHighway(spanSirat[0][1], spanData, highways, { includeMajor: true }), null, 'East corner is valid land');
assert.ok(segmentCrossesHighway(spanSirat[0][0], spanSirat[0][1], spanData, highways), 'Edge crossing Sirat Expressway is blocked');
assert.ok(plotOverlapsHighway(spanSirat, spanData, highways, 'drawn'), 'Polygon spanning Sirat Expressway is blocked');

console.log('All highway plot-blocking tests passed.');
