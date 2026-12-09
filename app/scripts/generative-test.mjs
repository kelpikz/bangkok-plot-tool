import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { combinePlots } from '../src/plot/combine.ts';
import { HIGH_RISE_M, plotSides, requiredLandOpenPct } from '../src/plot/envelope.ts';
import { designToGeoJSON, generateDesigns, openGroundToGeoJSON } from '../src/plot/generative.ts';
import { bounds, contains, polygonArea, toLngLat, toMetres } from '../src/plot/geometry.ts';
import { inspectPlot } from '../src/plot/inspect.ts';
import { openCells, rulesFile } from './plot-cells.mjs';
import { points } from './plot-test.mjs';

const rules = JSON.parse(await readFile(rulesFile, 'utf8'));
const cells = await openCells();

function assertDesignIntegrity(design, plotMetric, plotArea, label) {
  assert.ok(design.floors.length > 0, `${label}/${design.id}: has at least 1 floor`);
  const floorSum = design.floors.reduce((s, f) => s + f.area, 0);
  assert.ok(Math.abs(floorSum - design.metrics.gfaM2) < 0.5,
    `${label}/${design.id}: floor sum (${floorSum.toFixed(1)}) matches gfaM2 (${design.metrics.gfaM2.toFixed(1)})`);
  assert.ok(design.metrics.heightM > 0 && Number.isFinite(design.metrics.heightM), `${label}/${design.id}: valid height`);
  assert.ok(design.metrics.footprintM2 > 0 && design.metrics.footprintM2 <= plotArea + 1,
    `${label}/${design.id}: footprint (${design.metrics.footprintM2}) within plot area (${plotArea})`);
  assert.ok(Math.abs(design.metrics.openGroundM2 - Math.max(0, plotArea - design.metrics.footprintM2)) < 2,
    `${label}/${design.id}: openGroundM2 matches plotArea - footprintM2`);
  assert.ok(design.programs.length > 0, `${label}/${design.id}: has program breakdown`);
  const progSum = design.programs.reduce((s, p) => s + p.areaM2, 0);
  assert.ok(Math.abs(progSum - design.metrics.gfaM2) < 1,
    `${label}/${design.id}: program sum (${progSum.toFixed(1)}) matches gfaM2 (${design.metrics.gfaM2.toFixed(1)})`);
  assert.ok(design.planPreview.plotPath.startsWith('M'), `${label}/${design.id}: valid SVG plotPath`);
  assert.ok(design.sectionBars.length >= design.floors.length, `${label}/${design.id}: has section bars`);

  // Every generated floor polygon centroid/vertex must stay inside the plot boundary
  for (const floor of design.floors) {
    assert.ok(floor.top > floor.base, `${label}/${design.id}: floor ${floor.level} top > base`);
    for (const poly of floor.polygons) {
      for (const vertex of poly[0].slice(0, -1)) {
        assert.ok(contains(vertex, plotMetric),
          `${label}/${design.id}: floor ${floor.level} vertex stays inside plot`);
      }
    }
  }

  // GeoJSON conversion produces one feature per non-empty floor with valid colors
  const fc = designToGeoJSON(design);
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, design.floors.filter(f => f.polygons.length > 0).length);
  for (const feature of fc.features) {
    assert.ok(/^#[0-9a-f]{6}$/i.test(feature.properties.color), `${label}/${design.id}: valid hex color`);
    assert.ok(feature.properties.top > feature.properties.base, `${label}/${design.id}: valid extrusion heights`);
  }
  const og = openGroundToGeoJSON(design);
  assert.equal(og.type, 'FeatureCollection');
}

// 1. Test across all 11 real Bangkok reference plots
let totalDesignsChecked = 0;
for (const test of points) {
  const { data, estimate } = await cells.plotAt(test.point);
  assert.ok(estimate, `${test.id} has plot`);
  const inspection = inspectPlot(estimate.ring, test.point, data, rules);
  const plotMetric = estimate.ring.map(r => r.map(toMetres));
  const primaryWidth = inspection.roads[0]?.bmaWidth ?? inspection.roads[0]?.dolWidth ?? 12;
  const sides = plotSides(plotMetric, inspection.roads.map((r, i) => ({
    id: r.id,
    name: r.english || r.name || 'Road',
    edges: r.edges,
    width: i === 0 ? primaryWidth : r.bmaWidth ?? r.dolWidth ?? null,
  })));

  const designs = generateDesigns({
    plot: plotMetric,
    sides,
    inspection,
    rules,
    activePlan: '2556',
    buildingType: 'condo',
    roadWidth: primaryWidth,
    farBonusPct: 0,
    goal: 'balanced',
    variation: 0,
  });

  if (inspection.area >= 200) {
    assert.ok(designs.length >= 2, `${test.id} (${Math.round(inspection.area)} m²) produces ≥ 2 designs, got ${designs.length}`);
  }
  for (const d of designs) {
    assertDesignIntegrity(d, plotMetric, inspection.area, test.id);
    totalDesignsChecked++;
  }
}

// 2. Test on a combined multi-plot real site (~1,600+ m²) across goals, road widths, and variations
{
  const { data } = await cells.load([100.5435, 13.7185, 100.5465, 13.7208]);
  const lots = [...data.lots.values()].flat().filter(l => polygonArea(l.shape) > 350 && polygonArea(l.shape) < 1500);
  let merged = null;
  for (let i = 0; i < lots.length && !merged; i++) {
    for (let j = i + 1; j < lots.length && !merged; j++) {
      const r = combinePlots([lots[i].shape.map(p => p.map(toLngLat)), lots[j].shape.map(p => p.map(toLngLat))]);
      if (r.ok && r.area >= 1200) merged = r;
    }
  }
  assert.ok(merged, 'Found a ≥ 1,200 m² combined real site');
  const fullData = (await cells.load(bounds(merged.polygon))).data;
  const inspection = inspectPlot(merged.polygon, undefined, fullData, rules);
  const plotMetric = merged.polygon.map(r => r.map(toMetres));
  const sidesWide = plotSides(plotMetric, inspection.roads.map((r, i) => ({
    id: r.id, name: r.english || r.name || 'Road', edges: r.edges, width: i === 0 ? 12 : 10,
  })));
  const sidesNarrow = plotSides(plotMetric, inspection.roads.map((r, i) => ({
    id: r.id, name: r.english || r.name || 'Road', edges: r.edges, width: i === 0 ? 6 : 6,
  })));

  // Wide road (12 m): should generate ≥ 4 distinct archetypes including high-rise & sub-23 m options
  const wideDesigns = generateDesigns({
    plot: plotMetric, sides: sidesWide, inspection, rules, activePlan: '2556',
    buildingType: 'condo', roadWidth: 12, farBonusPct: 0, goal: 'balanced', variation: 0,
  });
  assert.ok(wideDesigns.length >= 4, `Combined site on 12 m road produces ≥ 4 designs, got ${wideDesigns.length}`);
  const archetypes = new Set(wideDesigns.map(d => d.archetype));
  assert.ok(archetypes.size >= 4, `Distinct archetypes generated: ${[...archetypes].join(', ')}`);
  for (const d of wideDesigns) assertDesignIntegrity(d, plotMetric, inspection.area, 'combined-wide');

  // Verify low-rise goal keeps every generated design strictly under 23 m
  const lowRiseDesigns = generateDesigns({
    plot: plotMetric, sides: sidesWide, inspection, rules, activePlan: '2556',
    buildingType: 'condo', roadWidth: 12, farBonusPct: 0, goal: 'low-rise', variation: 0,
  });
  assert.ok(lowRiseDesigns.length >= 2, 'low-rise goal returns designs');
  for (const d of lowRiseDesigns) {
    assert.ok(d.metrics.heightM < HIGH_RISE_M, `low-rise goal design ${d.id} stays < 23 m (got ${d.metrics.heightM} m)`);
    assertDesignIntegrity(d, plotMetric, inspection.area, 'combined-lowrise');
  }

  // Narrow road (6 m): sub-23 m design should pass road-width rule, while any ≥ 23 m design must flag fail
  const narrowDesigns = generateDesigns({
    plot: plotMetric, sides: sidesNarrow, inspection, rules, activePlan: '2556',
    buildingType: 'condo', roadWidth: 6, farBonusPct: 0, goal: 'balanced', variation: 0,
  });
  assert.ok(narrowDesigns.some(d => d.metrics.heightM < HIGH_RISE_M && d.compliance.status !== 'fail'),
    'Narrow 6 m road still yields compliant sub-23 m design');
  for (const d of narrowDesigns) {
    if (d.metrics.heightM >= HIGH_RISE_M) {
      assert.equal(d.compliance.status, 'fail', `High-rise on 6 m road (${d.id}) must report fail`);
    }
  }

  // Green goal increases or preserves open ground on top design
  const greenDesigns = generateDesigns({
    plot: plotMetric, sides: sidesWide, inspection, rules, activePlan: '2556',
    buildingType: 'condo', roadWidth: 12, farBonusPct: 0, goal: 'green', variation: 0,
  });
  assert.ok(greenDesigns[0].metrics.openGroundPct >= requiredLandOpenPct('condo', greenDesigns[0].metrics.heightM),
    `Green goal top design meets land open-space minimum (${greenDesigns[0].metrics.openGroundPct.toFixed(1)}%)`);

  // Variation changes geometry/metrics cleanly without errors
  const var1 = generateDesigns({
    plot: plotMetric, sides: sidesWide, inspection, rules, activePlan: '2556',
    buildingType: 'condo', roadWidth: 12, farBonusPct: 0, goal: 'balanced', variation: 1,
  });
  assert.ok(var1.length >= 3, 'Variation #1 generates valid designs');
  for (const d of var1) assertDesignIntegrity(d, plotMetric, inspection.area, 'combined-var1');
}

console.log(`generative-test: all checks passed (${totalDesignsChecked} reference-plot designs + combined/goal/variation checks)`);
