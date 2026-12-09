import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { combinePlots, pointInPlot, samePlot } from '../src/plot/combine.ts';
import { buildFloors, plotSides, requiredLandOpenPct } from '../src/plot/envelope.ts';
import { bounds, polygonArea, toLngLat, toMetres, validPlot } from '../src/plot/geometry.ts';
import { inspectPlot } from '../src/plot/inspect.ts';
import { openCells, rulesFile } from './plot-cells.mjs';

const origin = toMetres([100.5446, 13.7192]);
const rectLngLat = (x0, y0, x1, y1) => {
  const ring = [
    toLngLat([origin[0] + x0, origin[1] + y0]),
    toLngLat([origin[0] + x1, origin[1] + y0]),
    toLngLat([origin[0] + x1, origin[1] + y1]),
    toLngLat([origin[0] + x0, origin[1] + y1]),
  ];
  return [[...ring, ring[0]]];
};

// 1. Merging two touching plots simplifies collinear seam vertices cleanly
{
  const a = rectLngLat(0, 0, 20, 30);
  const b = rectLngLat(20, 0, 40, 30);
  const res = combinePlots([a, b]);
  assert.equal(res.ok, true, 'Two touching plots combine cleanly');
  assert.ok(Math.abs(res.area - 1200) < 2, `Combined area should be ~1200 m², got ${res.area}`);
  assert.equal(res.polygon[0].length - 1, 4, `Collinear seam corners should simplify to 4 corners, got ${res.polygon[0].length - 1}`);
  assert.ok(validPlot(res.polygon.map(r => r.map(toMetres))), 'Merged polygon is validPlot');
}

// 2. Bridging a sub-metre quantization seam (0.35 m)
{
  const a = rectLngLat(0, 0, 20, 30);
  const b = rectLngLat(20.35, 0, 40.35, 30);
  const res = combinePlots([a, b]);
  assert.equal(res.ok, true, 'Sub-metre 0.35 m seam bridges cleanly');
  assert.ok(res.area > 1190 && res.area < 1230, `Seam-closed area reasonable, got ${res.area}`);
}

// 3. Disconnected plots separated by a 3 m soi must NOT combine
{
  const a = rectLngLat(0, 0, 20, 30);
  const b = rectLngLat(23, 0, 43, 30);
  const res = combinePlots([a, b]);
  assert.equal(res.ok, false, 'Plots across a 3 m soi must not combine');
  assert.equal(res.reason, 'disconnected');
  assert.equal(res.groups, 2);
}

// 4. L-shaped 3-plot combination + footprint coverage / open-ground envelope scaling
{
  const p1 = rectLngLat(0, 0, 20, 20);
  const p2 = rectLngLat(20, 0, 40, 20);
  const p3 = rectLngLat(0, 20, 20, 40);
  const merged = combinePlots([p1, p2, p3]);
  assert.equal(merged.ok, true, '3-plot L-shape combines cleanly');
  assert.ok(Math.abs(merged.area - 1200) < 3, `L-shape area ~1200 m², got ${merged.area}`);

  const metricPoly = merged.polygon.map(r => r.map(toMetres));
  const sides = plotSides(metricPoly, [{ id: 'road-1', name: 'Test Soi', width: 12, edges: ['0:0'] }]);
  const full = buildFloors(metricPoly, sides, 7, 100);
  const cov70 = buildFloors(metricPoly, sides, 7, 70);
  const cov40 = buildFloors(metricPoly, sides, 7, 40);

  const g100 = full[0].area;
  const g70 = cov70[0].area;
  const g40 = cov40[0].area;
  assert.ok(g100 > 400, `Full buildable ground area positive (${g100})`);
  assert.ok(Math.abs(g70 / g100 - 0.7) < 0.04, `70% coverage ratio ~0.70, got ${(g70 / g100).toFixed(3)}`);
  assert.ok(Math.abs(g40 / g100 - 0.4) < 0.05, `40% coverage ratio ~0.40, got ${(g40 / g100).toFixed(3)}`);

  // Upper floors must never exceed ground footprint area (never overhang open ground)
  for (const floor of cov70) {
    assert.ok(floor.area <= g70 + 0.1, `Upper floor (${floor.area}) must not exceed ground (${g70})`);
  }
  // Open ground increases monotonically as coverage decreases
  assert.ok(merged.area - g40 > merged.area - g70 && merged.area - g70 > merged.area - g100);
}

// 5. Required land open-space percentage rules
assert.equal(requiredLandOpenPct('condo', 18), 30);
assert.equal(requiredLandOpenPct('detached-house', 12), 30);
assert.equal(requiredLandOpenPct('office', 18), 10);
assert.equal(requiredLandOpenPct('office', 25.6), 30);

// 6. pointInPlot and samePlot helpers
{
  const a = rectLngLat(0, 0, 20, 20);
  const b = rectLngLat(20, 0, 40, 20);
  const insideA = toLngLat([origin[0] + 10, origin[1] + 10]);
  assert.equal(pointInPlot(insideA, a), true);
  assert.equal(pointInPlot(insideA, b), false);
  assert.equal(samePlot(a, a), true);
  assert.equal(samePlot(a, b), false);
}

// 7. Real Bangkok lot data: merge 2 adjacent lots from Yen Akat and run full inspectPlot
{
  const cells = await openCells();
  const { data } = await cells.load([100.5435, 13.7185, 100.5460, 13.7205]);
  const lots = [...data.lots.values()].flat().filter(l => polygonArea(l.shape) > 80 && polygonArea(l.shape) < 1200);
  let mergedReal = null;
  for (let i = 0; i < lots.length && !mergedReal; i++) {
    for (let j = i + 1; j < lots.length && !mergedReal; j++) {
      const aLng = lots[i].shape.map(r => r.map(toLngLat));
      const bLng = lots[j].shape.map(r => r.map(toLngLat));
      const res = combinePlots([aLng, bLng]);
      if (res.ok) mergedReal = { res, aArea: polygonArea(lots[i].shape), bArea: polygonArea(lots[j].shape) };
    }
  }
  assert.ok(mergedReal, 'Found and merged two adjacent real Bangkok lots');
  const sum = mergedReal.aArea + mergedReal.bArea;
  assert.ok(Math.abs(mergedReal.res.area - sum) / sum < 0.05,
    `Real merged area (${mergedReal.res.area.toFixed(1)}) matches sum (${sum.toFixed(1)}) within 5%`);

  const rules = JSON.parse(await readFile(rulesFile, 'utf8'));
  const { data: fullData } = await cells.load(bounds(mergedReal.res.polygon));
  const inspection = inspectPlot(mergedReal.res.polygon, undefined, fullData, rules);
  assert.ok(inspection.area > 150, `Inspected combined plot area valid (${inspection.area})`);
  assert.ok(inspection.zoning.length > 0, 'Combined plot resolves zoning rules');
}

console.log('combine-test: all checks passed');
