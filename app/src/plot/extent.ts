export type XY = [number, number];
export type Bounds = [number, number, number, number];

// Clicks must be inside SILOM_BOUNDS (the dashed outline).
export const SILOM_BOUNDS: Bounds = [100.524, 13.715, 100.545, 13.732];
// Plot data covers about 330 m more on each side, so blocks at the click-area edge stay complete.
const MARGIN = 0.003;
export const DATA_BOUNDS: Bounds = [
  SILOM_BOUNDS[0] - MARGIN, SILOM_BOUNDS[1] - MARGIN, SILOM_BOUNDS[2] + MARGIN, SILOM_BOUNDS[3] + MARGIN,
];

export function inBounds([x, y]: XY, [west, south, east, north]: Bounds = SILOM_BOUNDS) {
  return x >= west && x <= east && y >= south && y <= north;
}

export function boundsRing([west, south, east, north]: Bounds): XY[] {
  return [[west, south], [east, south], [east, north], [west, north], [west, south]];
}
