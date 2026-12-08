import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makePlotData, plans, plotFiles } from '../src/plot/data.ts';
import { estimatePlot, inspectPlot, pickBlock, pointZones } from '../src/plot/inspect.ts';
import { toMetres, validPlot } from '../src/plot/geometry.ts';
import { measureRoadWidth, widthClass } from '../src/plot/roads.ts';
import { evaluateBuildingControl, evaluateCondition } from '../src/plot/rules.ts';

export const points = [
  { id: 'silom', label: 'Silom Road', point: [100.5306, 13.7274], road: 'Si Lom Road' },
  { id: 'sathorn-north', label: 'Sathorn North', point: [100.5266, 13.721], road: 'Sathon Nuea Road' },
  { id: 'rama-iv', label: 'Rama IV', point: [100.53171, 13.73126], road: 'Rama IV Road' },
  { id: 'narathiwat', label: 'Narathiwat', point: [100.52945, 13.7228], road: 'Naradhiwas Rajanagarindra Road' },
  { id: 'sathorn-narathiwat', label: 'Sathorn North near Narathiwat', point: [100.52916, 13.7218], road: 'ถนนสาทรเหนือ' },
  { id: 'narrow-soi', label: 'Soi Sala Daeng 1', point: [100.54058, 13.72661], road: 'Soi Sala Daeng 1' },
  { id: 'corner', label: 'Soi Sathon 4 corner', point: [100.53684, 13.7241] },
  { id: 'residential', label: 'Residential ย.10', point: [100.5366, 13.7169] },
  { id: 'convent', label: 'Convent Road', point: [100.53525, 13.72364], road: 'Convent Road' },
  { id: 'piphat', label: 'Soi Si Lom 3', point: [100.53188, 13.7248], road: 'Soi Si Lom 3' },
  { id: 'park-edge', label: 'Lumphini Park edge', point: [100.54184, 13.72758], road: 'Rama IV Road' },
];

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const generated = name => read(`../public/plot/${name}`);

// Independent even/odd test against the full Z2 polygons in WGS84.
function insideRing([x, y], ring) {
  let parity = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < xi + (xj - xi) * (y - yi) / (yj - yi)) parity = !parity;
  }
  return parity;
}

function referenceZones({ features }, point) {
  return features.filter(({ geometry }) => {
    if (!geometry) return false;
    const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
    return polygons.some(([outer, ...holes]) => insideRing(point, outer) && !holes.some(ring => insideRing(point, ring)));
  }).map(({ properties }) => [properties.zone, properties.subzone ?? null]).sort();
}

const display = value => value == null ? '—' : value.toFixed(2);

async function run() {
  const [files, reference, benchmark] = await Promise.all([
    Promise.all(Object.entries(plotFiles).map(async ([key, filename]) => [key, await generated(filename)])),
    Promise.all(plans.map(plan => read(`../../pocs/poc-z2-bma-zoning-data/data/zones-${plan}.geojson`))),
    read('../../pocs/poc-z5-road-width/data/road_40_benchmark.json'),
  ]);
  const data = makePlotData(Object.fromEntries(files));
  let ruleFile = 'rules-silom.json';
  const rules = await generated(ruleFile).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    ruleFile = 'rules-silom.stub.json';
    return generated(ruleFile);
  });
  const z5 = benchmark.segments.find(row => row.layer === 0 && row.objectid === 353);
  const sathorn = data.roads.find(row => row.properties.id === 'bma:0:353');
  assert.ok(sathorn);
  const measured = measureRoadWidth(toMetres([z5.mid_lon, z5.mid_lat]), sathorn, data.publicWays);
  assert.ok(measured !== null && Math.abs(measured - z5.pbw_width_m) < 1.5, `Sathorn Z5 point: ${measured} vs ${z5.pbw_width_m}`);
  const table = [];
  for (const test of points) {
    const block = estimatePlot(test.point, data);
    assert.ok(block, `${test.label} picks a plot`);
    const view = inspectPlot(block.ring, test.point, data, rules);
    const labels = plans.map((plan, i) => {
      const hits = pointZones(plan, test.point, data);
      assert.deepEqual(hits.map(hit => [hit.code, hit.subzone]).sort(), referenceZones(reference[i], test.point), `${test.label}: ${plan} Z2 point match`);
      assert.ok(view.zoning[i].rows.length, `${test.label}: ${plan} block intersection`);
      return hits.map(hit => hit.subzone || hit.code).join(', ') || 'Unmapped';
    });
    const primary = view.roads[0];
    assert.ok(primary?.frontage > 0 && view.area > 0 && view.perimeter > 0 && view.depth > 0, test.label);
    assert.ok(view.station && Number.isFinite(view.station.distance));
    if (test.road) assert.ok(view.roads.some(road => (road.english || road.name) === test.road), `${test.label}: attached to ${test.road}`);
    assert.ok(view.roads.every((road, i) => i === 0 || view.roads[i - 1].frontage >= road.frontage));
    if (test.id === 'sathorn-north') {
      const road = view.roads.find(road => road.english === test.road);
      assert.equal(road.bmaWidth, z5.road_width);
      assert.equal(road.conflict, true);
      assert.ok(road.dolWidth !== null && Math.abs(road.dolWidth - z5.pbw_width_m) < 1.5, 'Sathorn block frontage agrees with Z5');
    }
    if (test.id === 'rama-iv') assert.ok(primary.bmaWidth !== null, 'Rama IV uses an available BMA record');
    if (test.id === 'corner') assert.ok(view.roads.some(road => /Sathon 4/.test(road.english)));
    if (test.id === 'residential') assert.ok(labels[0].startsWith('ย.10'));
    table.push([test.label, test.point.join(', '), ...labels, primary.english || primary.name || 'Unnamed public way',
      display(primary.bmaWidth), display(primary.dolWidth), primary.conflict ? 'Yes' : primary.bmaWidth == null || primary.dolWidth == null ? '—' : 'No',
      display(view.area), display(primary.frontage)]);
  }
  assert.equal(pickBlock([100.51, 13.7], data), undefined);
  assert.equal(validPlot([[[0, 0], [4, 4], [0, 4], [4, 0], [0, 0]]]), false);
  assert.notEqual(widthClass(17.5), widthClass(46.28));
  const condition = { text: '', minRoadWidthM: 10, maxFloorAreaM2: 500, maxDistanceToStationM: 500 };
  const scenario = { width: 8, floorArea: null, height: null, stationDistance: 500, frontage: 15, setback: null, distanceToOppositeRoadBoundary: null };
  assert.deepEqual(evaluateCondition(condition, scenario).map(row => row.outcome), ['fail', 'unknown', 'pass']);
  assert.equal(evaluateCondition(condition, { ...scenario, width: 12 })[0].outcome, 'pass');
  const control = { appliesTo: { buildingTypes: ['*'], minFloorAreaM2: 500 }, requirement: { minRoadWidthM: 10 } };
  assert.equal(evaluateBuildingControl(control, { ...scenario, floorArea: 300 }, 'condo').applies, 'no');
  assert.equal(evaluateBuildingControl(control, { ...scenario, floorArea: 500, width: 12 }, 'condo').requirements[0].outcome, 'pass');
  console.log(`Rules: ${ruleFile}`);
  console.log(`Sathorn North Z5 reference: ${z5.road_width} m BMA, ${z5.pbw_width_m} m DOL. Same reference point: ${display(measured)} m DOL.`);
  console.log('| Test | Lon, lat | 2556 | 2568 draft | Primary road | BMA m | DOL m | Conflict | Area m² | Frontage m |');
  console.log('|---|---|---|---|---|---:|---:|---|---:|---:|');
  for (const row of table) console.log(`| ${row.join(' | ')} |`);
}

if (import.meta.main) await run();
