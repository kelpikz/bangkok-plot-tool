export type XY = [number, number];
export type Bounds = [number, number, number, number];

// Plot data is built and loaded in 0.01° cells (scripts/build-cells.mjs, scripts/pack-cells.mjs).
// The manifest (plot/cells/index.json) lists the built cells. Each value is the extent of the blocks the cell owns.
// Blocks can stick out of their cell.
export type Manifest = { cells: Record<string, Bounds> };

// Roads are matched up to 65 m from a plot edge and the width scan reaches 150 m. 0.0015° is about 160 m.
export const CELL_MARGIN = 0.0015;

export function inBounds([x, y]: XY, [west, south, east, north]: Bounds) {
  return x >= west && x <= east && y >= south && y <= north;
}

export function boundsRing([west, south, east, north]: Bounds): XY[] {
  return [[west, south], [east, south], [east, north], [west, north], [west, south]];
}

// Only scripts/build-plot-data.mjs uses this (it writes the rules stub meta). The app reads the cell manifest.
export const CLICK_BOUNDS: Bounds = [100.513, 13.703, 100.557, 13.747];

const cellIndex = ([x, y]: XY): XY => [Math.floor(x * 100), Math.floor(y * 100)];
export const cellKey = (point: XY) => cellIndex(point).join('_');
const cellBox = (key: string): Bounds => {
  const [x, y] = key.split('_').map(Number);
  return [x / 100, y / 100, (x + 1) / 100, (y + 1) / 100];
};
const touches = ([w1, s1, e1, n1]: Bounds, [w2, s2, e2, n2]: Bounds) => w1 <= e2 && w2 <= e1 && s1 <= n2 && s2 <= n1;
const grow = ([w, s, e, n]: Bounds, by: number): Bounds => [w - by, s - by, e + by, n + by];

export function boxOf(keys: string[]): Bounds {
  const boxes = keys.map(cellBox);
  return [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
}

// Clicks and corners must be inside a built cell.
export const inBuiltCell = (point: XY, manifest: Manifest) => cellKey(point) in manifest.cells;

// The cells that hold what a plot in `box` needs: cells within the margin of the box,
// and cells whose blocks reach the box. Only built cells count.
export function cellsFor(box: Bounds, manifest: Manifest) {
  const wide = grow(box, CELL_MARGIN);
  return Object.entries(manifest.cells)
    .filter(([key, extent]) => touches(cellBox(key), wide) || touches(extent, box)).map(([key]) => key).sort();
}

// The sides of the built cells that have no built cell next to them. Used for the dashed outline.
export function cellOutline(manifest: Manifest): XY[][] {
  const lines: XY[][] = [];
  for (const key of Object.keys(manifest.cells)) {
    const [x, y] = key.split('_').map(Number);
    const [w, s, e, n] = cellBox(key);
    const missing = (dx: number, dy: number) => !(`${x + dx}_${y + dy}` in manifest.cells);
    if (missing(-1, 0)) lines.push([[w, s], [w, n]]);
    if (missing(1, 0)) lines.push([[e, s], [e, n]]);
    if (missing(0, -1)) lines.push([[w, s], [e, s]]);
    if (missing(0, 1)) lines.push([[w, n], [e, n]]);
  }
  return lines;
}
