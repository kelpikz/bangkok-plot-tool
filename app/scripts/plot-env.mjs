import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// PLOT_BOX="w,s,e,n"  data window (default: Silom data bounds)
// PLOT_OUT=<dir>      output folder (default: app/public/plot)
// PLOT_KEEP="w,s,e,n" cell box. Set only by build-cells.mjs. Cuts the outputs to this box.
const DATA_BOUNDS = [100.51, 13.70, 100.56, 13.75]; // default window when PLOT_BOX is not set
const parse = text => text ? text.split(',').map(Number) : undefined;
export const BOX = parse(process.env.PLOT_BOX) ?? DATA_BOUNDS;
export const KEEP = parse(process.env.PLOT_KEEP);
export const OUT = process.env.PLOT_OUT ? pathToFileURL(resolve(process.env.PLOT_OUT) + '/') : new URL('../public/plot/', import.meta.url);
// A cell owns a point when it lies in [west, east) x [south, north).
export const inKeep = ([x, y]) => !KEEP || (x >= KEEP[0] && x < KEEP[2] && y >= KEEP[1] && y < KEEP[3]);
