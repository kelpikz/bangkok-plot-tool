// Clicks a grid of points over the built cells and runs the full inspection for each.
// Each click loads data like the app does (the cells around the click). The load is not timed.
// It reports crashes, plot sizes, invalid outlines and plots with no attached road.
// It also runs each plot on the data of all cells, and counts plots that differ in area or road.
import { readFile } from 'node:fs/promises';
import { boxOf } from '../src/plot/extent.ts';
import { toMetres, validPlot } from '../src/plot/geometry.ts';
import { inspectPlot } from '../src/plot/inspect.ts';
import { openCells, rulesFile } from './plot-cells.mjs';

const cells = await openCells();
const everything = await cells.all();
const rules = JSON.parse(await readFile(rulesFile, 'utf8'));

const N = 20;
const [w, s, e, n] = boxOf(Object.keys(cells.manifest.cells));
const areas = [];
const counts = { clicks: 0, noPlot: 0, block: 0, lot: 0, parcel: 0, failed: 0, invalid: 0, noRoad: 0, differs: 0 };
let slowest = 0;
let slowestAt = '';
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const point = [w + (e - w) * (i + 0.5) / N, s + (n - s) * (j + 0.5) / N];
  counts.clicks++;
  const { data, estimate } = await cells.plotAt(point);
  if (!estimate) { counts.noPlot++; continue; }
  counts[estimate.kind]++;
  if (!validPlot(estimate.ring.map(ring => ring.map(toMetres)))) counts.invalid++;
  const started = performance.now();
  try {
    const view = inspectPlot(estimate.ring, point, data, rules);
    const took = performance.now() - started;
    if (took > slowest) { slowest = took; slowestAt = `${point.map(v => v.toFixed(5))}, ${Math.round(view.area)} m²`; }
    areas.push(view.area);
    if (!view.roads.length) counts.noRoad++;
    const full = inspectPlot(estimate.ring, point, everything.data, rules);
    const road = view.roads[0];
    if (Math.abs(full.area - view.area) > 0.01 || full.roads[0]?.id !== road?.id || Math.abs((full.roads[0]?.frontage ?? 0) - (road?.frontage ?? 0)) > 0.01) {
      counts.differs++;
      console.log(`click ${point.map(v => v.toFixed(5))}: cells and all-cells data differ: area ${view.area.toFixed(2)} / ${full.area.toFixed(2)}, road ${road?.id} / ${full.roads[0]?.id}, frontage ${road?.frontage.toFixed(2)} / ${full.roads[0]?.frontage.toFixed(2)}`);
    }
  } catch (error) {
    counts.failed++;
    console.log(`click ${point.map(v => v.toFixed(5))}: ${error.message}`);
  }
}
areas.sort((a, b) => a - b);
const pct = p => Math.round(areas[Math.min(areas.length - 1, Math.floor(p * areas.length))]);
console.log(counts);
console.log(`plot area m²: p10 ${pct(0.1)}, median ${pct(0.5)}, p90 ${pct(0.9)}, max ${pct(1)}`);
console.log(`slowest inspection: ${slowest.toFixed(0)} ms (${slowestAt})`);
if (counts.failed || counts.invalid) process.exitCode = 1;
