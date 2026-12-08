// Reads packed plot cells (scripts/pack-cells.mjs) the way the app does: the cells around a plot, merged.
// PLOT_CELLS=<dir> reads another folder (default: app/public/plot/cells).
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeCell, makePlotData, mergeCells } from '../src/plot/data.ts';
import { boxOf, cellsFor } from '../src/plot/extent.ts';
import { bounds } from '../src/plot/geometry.ts';
import { estimatePlot } from '../src/plot/inspect.ts';

const defaultDir = fileURLToPath(new URL('../public/plot/cells/', import.meta.url));
export const rulesFile = fileURLToPath(new URL('../public/plot/rules-silom.json', import.meta.url));
const read = async path => JSON.parse(await readFile(path, 'utf8'));

export async function openCells(dir = process.env.PLOT_CELLS ? resolve(process.env.PLOT_CELLS) : defaultDir) {
  const manifest = await read(`${dir}/index.json`);
  const cells = new Map();
  const cell = key => {
    if (!cells.has(key)) cells.set(key, readFile(`${dir}/${key}.bin`).then(bytes => decodeCell(bytes, key)));
    return cells.get(key);
  };
  const areas = new Map();
  // `area` is a point [lng, lat] or a box [west, south, east, north]. The same cells give the same object back.
  async function load(area) {
    const box = area.length === 2 ? [...area, ...area] : area;
    const keys = cellsFor(box, manifest);
    if (!keys.length) throw new Error('No plot data here');
    const id = keys.join(',');
    if (!areas.has(id)) {
      const rows = await Promise.all(keys.map(cell));
      const files = mergeCells(rows.map(row => row[0]), rows.map(row => row[1]));
      areas.set(id, { files, keys, data: makePlotData(files, boxOf(keys)) });
    }
    return areas.get(id);
  }
  // The same two steps as the click in usePlot.ts: the cells around the click, then the cells around the plot found.
  async function plotAt(point) {
    const nearby = await load(point);
    const estimate = estimatePlot(point, nearby.data);
    return { ...(estimate ? await load(bounds(estimate.ring)) : nearby), estimate };
  }
  return { dir, manifest, load, plotAt, all: () => load(boxOf(Object.keys(manifest.cells))) };
}
