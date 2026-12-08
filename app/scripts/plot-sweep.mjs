// Clicks a grid of points over the study area and runs the full inspection for each.
// It reports crashes, plot sizes, invalid outlines and plots with no attached road.
import { readFile } from 'node:fs/promises';
import { makePlotData, plotFiles } from '../src/plot/data.ts';
import { SILOM_BOUNDS } from '../src/plot/extent.ts';
import { toMetres, validPlot } from '../src/plot/geometry.ts';
import { estimatePlot, inspectPlot } from '../src/plot/inspect.ts';

const read = async name => JSON.parse(await readFile(new URL(`../public/plot/${name}`, import.meta.url), 'utf8'));
const files = await Promise.all(Object.entries(plotFiles).map(async ([key, name]) => [key, await read(name)]));
const data = makePlotData(Object.fromEntries(files));
const rules = await read('rules-silom.json');

const N = 20;
const [w, s, e, n] = SILOM_BOUNDS;
const areas = [];
const counts = { clicks: 0, noPlot: 0, block: 0, lot: 0, parcel: 0, failed: 0, invalid: 0, noRoad: 0 };
let slowest = 0;
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const point = [w + (e - w) * (i + 0.5) / N, s + (n - s) * (j + 0.5) / N];
  counts.clicks++;
  const estimate = estimatePlot(point, data);
  if (!estimate) { counts.noPlot++; continue; }
  counts[estimate.kind]++;
  if (!validPlot(estimate.ring.map(ring => ring.map(toMetres)))) counts.invalid++;
  const started = performance.now();
  try {
    const view = inspectPlot(estimate.ring, point, data, rules);
    areas.push(view.area);
    if (!view.roads.length) counts.noRoad++;
  } catch (error) {
    counts.failed++;
    console.log(`click ${point.map(v => v.toFixed(5))}: ${error.message}`);
  }
  slowest = Math.max(slowest, performance.now() - started);
}
areas.sort((a, b) => a - b);
const pct = p => Math.round(areas[Math.min(areas.length - 1, Math.floor(p * areas.length))]);
console.log(counts);
console.log(`plot area m²: p10 ${pct(0.1)}, median ${pct(0.5)}, p90 ${pct(0.9)}, max ${pct(1)}`);
console.log(`slowest inspection: ${slowest.toFixed(0)} ms`);
if (counts.failed) process.exitCode = 1;
