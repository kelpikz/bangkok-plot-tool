/**
 * Test browser-compatible Turf road lookup on 5 representative Bangkok plots.
 *
 * Run: node scripts/test_road_lookup.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';
import { buildRoadIndex, lookupRoadFrontage } from './road_lookup.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

async function loadJson(name) {
  return JSON.parse(await fs.readFile(path.join(DATA_DIR, name), 'utf-8'));
}

const TEST_PLOTS = [
  {
    name: '1. Silom Rd (Bang Rak, central arterial)',
    plot: turf.polygon([[
      [100.526437, 13.725914],
      [100.526783, 13.72604],
      [100.526671, 13.726337],
      [100.526324, 13.726211],
      [100.526437, 13.725914],
    ]]),
    frontageEdgeIndex: 0, // Edge facing Silom Rd
  },
  {
    name: '2. Sukhumvit Soi 24 (Khlong Toei, central soi)',
    plot: turf.polygon([[
      [100.568637, 13.727741],
      [100.568524, 13.727494],
      [100.568777, 13.727382],
      [100.56889, 13.72763],
      [100.568637, 13.727741],
    ]]),
    frontageEdgeIndex: 0,
  },
  {
    name: '3. Asok Montri / Sukhumvit 21 (Watthana, >2m disagreement)',
    plot: turf.polygon([[
      [100.562491, 13.74421],
      [100.562421, 13.743901],
      [100.562737, 13.743832],
      [100.562807, 13.744141],
      [100.562491, 13.74421],
    ]]),
    frontageEdgeIndex: 0,
  },
  {
    name: '4. Phetkasem 69 Yaek 5-1 (Bang Khae, outer narrow soi)',
    plot: turf.polygon([[
      [100.379739, 13.696865],
      [100.379641, 13.697069],
      [100.379474, 13.696993],
      [100.379572, 13.696788],
      [100.379739, 13.696865],
    ]]),
    frontageEdgeIndex: 0,
  },
  {
    name: '5. Soi Silom 30 (Bang Rak, missing ROAD_WIDTH null)',
    plot: turf.polygon([[
      [100.520107, 13.72392],
      [100.52008, 13.724144],
      [100.519896, 13.724123],
      [100.519924, 13.723898],
      [100.520107, 13.72392],
    ]]),
    frontageEdgeIndex: 0,
  },
  {
    name: '6a. Corner plot marking Silom Rd edge (edge 0)',
    plot: turf.polygon([[
      [100.530775, 13.727114],
      [100.530992, 13.72719],
      [100.53107, 13.726977],
      [100.530853, 13.726901],
      [100.530775, 13.727114],
    ]]),
    frontageEdgeIndex: 0,
  },
  {
    name: '6b. Same corner plot marking Soi Silom 3 edge (edge 3)',
    plot: turf.polygon([[
      [100.530775, 13.727114],
      [100.530992, 13.72719],
      [100.53107, 13.726977],
      [100.530853, 13.726901],
      [100.530775, 13.727114],
    ]]),
    frontageEdgeIndex: 3,
  },
  {
    name: '7. Invalid >100m check: Soi Chumchon Ruam Samakkhi (Bang Na, ROAD_WIDTH=300)',
    plot: turf.polygon([[
      [100.594823, 13.667242],
      [100.595044, 13.667175],
      [100.595099, 13.667348],
      [100.594878, 13.667415],
      [100.594823, 13.667242],
    ]]),
    frontageEdgeIndex: 0,
  },
];

async function main() {
  const tLoad0 = performance.now();
  const [r0, r1, pw] = await Promise.all([
    loadJson('road_bma_0.geojson'),
    loadJson('road_bma_1.geojson'),
    loadJson('bma_public_way_layer7.geojson'),
  ]);
  const loadMs = Number((performance.now() - tLoad0).toFixed(1));

  const tIdx0 = performance.now();
  const index = buildRoadIndex(
    [
      { layerId: 0, label: 'BMA ROAD_BMA layer 0 (Public Works)', collection: r0 },
      { layerId: 1, label: 'BMA ROAD_BMA layer 1 (District Offices)', collection: r1 },
    ],
    pw
  );
  const indexBuildMs = Number((performance.now() - tIdx0).toFixed(1));

  console.log(
    `Loaded JSON in ${loadMs} ms; built RBush indices (${index.roadCount} roads, ${index.publicWayCount} PBW polygons) in ${indexBuildMs} ms\n`
  );

  const results = [];
  for (const tc of TEST_PLOTS) {
    // Run once for cold-cache measurement and 10x warm average
    const res = lookupRoadFrontage(tc.plot, tc.frontageEdgeIndex, index);
    const tWarm0 = performance.now();
    for (let i = 0; i < 10; i++) {
      lookupRoadFrontage(tc.plot, tc.frontageEdgeIndex, index);
    }
    const warmAvgMs = Number(((performance.now() - tWarm0) / 10).toFixed(2));
    results.push({ testName: tc.name, warmAvgMs, ...res });
    console.log(`[${tc.name}]`);
    console.log(
      `  road=${res.roadName} (${res.districtName}) | L${res.layerId} OID=${res.objectId} | dist=${res.distanceToRoadM}m angle=${res.angleDiffDeg}deg`
    );
    console.log(
      `  ROAD_WIDTH=${res.roadWidth} (raw=${res.rawRoadWidth}) | PBW_width=${res.measuredPublicWayWidth} (transects=${JSON.stringify(res.transectWidthsM)})`
    );
    console.log(`  source=${res.sourceLabel}`);
    console.log(`  warning=${res.warning}`);
    console.log(`  timing: cold=${res.lookupMs} ms, warmAvg=${warmAvgMs} ms\n`);
  }

  await fs.writeFile(
    path.join(DATA_DIR, 'road_lookup_test_results.json'),
    JSON.stringify({ loadMs, indexBuildMs, results }, null, 2),
    'utf-8'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
