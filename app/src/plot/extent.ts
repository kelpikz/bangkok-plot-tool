export type XY = [number, number];
export type Bounds = [number, number, number, number];

// Plot data covers inner Bangkok (scripts/build-cells.mjs builds it in 0.01° cells).
export const DATA_BOUNDS: Bounds = [100.51, 13.70, 100.56, 13.75];
// Clicks must be inside CLICK_BOUNDS (the dashed outline). It is about 330 m inside the data,
// so the roads and blocks around a clicked plot stay complete.
const MARGIN = 0.003;
export const CLICK_BOUNDS: Bounds = [
  DATA_BOUNDS[0] + MARGIN, DATA_BOUNDS[1] + MARGIN, DATA_BOUNDS[2] - MARGIN, DATA_BOUNDS[3] - MARGIN,
];

export function inBounds([x, y]: XY, [west, south, east, north]: Bounds = CLICK_BOUNDS) {
  return x >= west && x <= east && y >= south && y <= north;
}

export function boundsRing([west, south, east, north]: Bounds): XY[] {
  return [[west, south], [east, south], [east, north], [west, north], [west, south]];
}
