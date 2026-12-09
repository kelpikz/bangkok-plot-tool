import * as ClipperModule from 'clipper-lib';
import { intersection, union } from 'polyclip-ts';
import type { Geom } from 'polyclip-ts';
import type { XY } from './extent.ts';
import {
  bounds, closest, contains, length, lineDistanceToPolygon, overlaps,
  polygonArea, subtract, toLngLat, toMetres, validPlot,
} from './geometry.ts';
import type { Polygon } from './geometry.ts';

const C = (ClipperModule as unknown as { default?: typeof ClipperModule }).default ?? ClipperModule;
const SCALE = 1000; // Clipper integer precision: 1 mm.

// Maximum gap between adjacent decimetre-quantized lots to bridge during union.
// Kept well below narrow alleys/roads (>= 2 m) so disconnected parcels across a road never merge.
export const MAX_SEAM_GAP_M = 0.8;
const CLOSE_OFFSET_M = 0.45;
const MIN_HOLE_M2 = 2;
const SIMPLIFY_TOLERANCE_M = 0.08;

export type CombineResult =
  | { ok: true; polygon: Polygon; area: number }
  | { ok: false; reason: 'too-few' | 'disconnected' | 'invalid'; groups: number };

const toClipperPath = (ring: XY[]) => ring.slice(0, -1).map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromClipperPath = (path: ClipperModule.Path): XY[] => {
  const ring = path.map(({ X, Y }) => [X / SCALE, Y / SCALE] as XY);
  return [...ring, ring[0]];
};

export function polygonDistanceM(a: Polygon, b: Polygon): number {
  const d1 = Math.min(...a.map(ring => lineDistanceToPolygon(ring, b)));
  if (d1 === 0) return 0;
  const d2 = Math.min(...b.map(ring => lineDistanceToPolygon(ring, a)));
  if (d2 === 0) return 0;
  return Math.min(d1, d2);
}

/**
 * Checks whether a set of metre polygons forms one connected component within `maxGapM`.
 */
function isConnectedWithin(polygons: Polygon[], maxGapM: number): boolean {
  if (polygons.length <= 1) return true;
  const boxes = polygons.map(p => bounds(p));
  const visited = new Set<number>([0]);
  const queue = [0];
  while (queue.length) {
    const i = queue.pop()!;
    for (let j = 0; j < polygons.length; j++) {
      if (visited.has(j)) continue;
      if (!overlaps(boxes[i], boxes[j], maxGapM)) continue;
      if (polygonDistanceM(polygons[i], polygons[j]) <= maxGapM) {
        visited.add(j);
        queue.push(j);
      }
    }
  }
  return visited.size === polygons.length;
}

/**
 * Morphological closing (+offset then -offset) with miter joins to bridge sub-metre quantization
 * seams between genuinely adjacent lots without rounding sharp parcel corners.
 */
function closeSeams(polygons: Polygon[], offsetM: number): Polygon[] {
  const paths: ClipperModule.Paths = polygons.flatMap(poly => poly.map(toClipperPath));
  const grow = new C.ClipperOffset(2.5, 0.02 * SCALE);
  grow.AddPaths(paths, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const expanded: ClipperModule.Paths = [];
  grow.Execute(expanded, offsetM * SCALE);

  const shrink = new C.ClipperOffset(2.5, 0.02 * SCALE);
  shrink.AddPaths(expanded, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const tree = new C.PolyTree();
  shrink.Execute(tree, -offsetM * SCALE);

  return C.JS.PolyTreeToExPolygons(tree)
    .filter(({ outer }) => Math.abs(C.Clipper.Area(outer)) > 0.5 * SCALE * SCALE)
    .map(({ outer, holes }) => [outer, ...holes].map(fromClipperPath));
}

/**
 * Removes duplicate consecutive points and near-collinear mid-edge vertices so merged plots
 * have clean, draggable corners in Edit mode.
 */
export function simplifyRing(ring: XY[], toleranceM = SIMPLIFY_TOLERANCE_M): XY[] {
  const dedup: XY[] = [];
  for (const point of ring.slice(0, -1)) {
    const prev = dedup[dedup.length - 1];
    if (!prev || length(subtract(point, prev)) > 0.05) dedup.push(point);
  }
  while (dedup.length > 1 && length(subtract(dedup[0], dedup[dedup.length - 1])) <= 0.05) dedup.pop();
  if (dedup.length < 3) return ring;

  let current = dedup;
  for (let pass = 0; pass < 4; pass++) {
    const next: XY[] = [];
    const n = current.length;
    for (let i = 0; i < n; i++) {
      const prev = current[(i - 1 + n) % n];
      const curr = current[i];
      const after = current[(i + 1) % n];
      if (closest(curr, prev, after).dist > toleranceM) next.push(curr);
    }
    if (next.length < 3 || next.length === current.length) break;
    current = next;
  }
  return [...current, current[0]];
}

function cleanMergedPolygon(poly: Polygon): Polygon {
  const [outer, ...rawHoles] = poly;
  const holes = rawHoles.filter(hole => polygonArea([hole]) >= MIN_HOLE_M2);
  const candidate: Polygon = [simplifyRing(outer), ...holes.map(hole => simplifyRing(hole))];
  if (validPlot(candidate)) return candidate;
  const unsimplified: Polygon = [outer, ...holes];
  return validPlot(unsimplified) ? unsimplified : poly;
}

/**
 * Combines 2+ adjacent WGS84 plot polygons into a single valid WGS84 polygon.
 */
export function combinePlots(polygonsLngLat: Polygon[]): CombineResult {
  if (polygonsLngLat.length < 2) {
    return { ok: false, reason: 'too-few', groups: polygonsLngLat.length };
  }
  const metricPolys = polygonsLngLat.map(poly => poly.map(ring => ring.map(toMetres)));

  let pieces: Polygon[] = [];
  try {
    const merged = union(metricPolys[0] as Geom, ...(metricPolys.slice(1) as Geom[]));
    pieces = merged as Polygon[];
  } catch {
    pieces = closeSeams(metricPolys, 0.05);
  }

  if (pieces.length > 1) {
    if (!isConnectedWithin(pieces, MAX_SEAM_GAP_M)) {
      return { ok: false, reason: 'disconnected', groups: pieces.length };
    }
    const closed = closeSeams(pieces, CLOSE_OFFSET_M);
    if (closed.length !== 1) {
      return { ok: false, reason: 'disconnected', groups: Math.max(2, closed.length) };
    }
    pieces = closed;
  }

  if (pieces.length !== 1) {
    return { ok: false, reason: 'invalid', groups: pieces.length };
  }

  const cleaned = cleanMergedPolygon(pieces[0]);
  if (!validPlot(cleaned)) {
    return { ok: false, reason: 'invalid', groups: 1 };
  }
  const area = polygonArea(cleaned);
  return {
    ok: true,
    polygon: cleaned.map(ring => ring.map(toLngLat)),
    area,
  };
}

/**
 * Returns true when a WGS84 point falls inside a WGS84 plot polygon.
 */
export function pointInPlot(pointLngLat: XY, plotLngLat: Polygon): boolean {
  const pt = toMetres(pointLngLat);
  const poly = plotLngLat.map(ring => ring.map(toMetres));
  const box = bounds(poly);
  return overlaps([pt[0], pt[1], pt[0], pt[1]], box) && contains(pt, poly);
}

/**
 * Returns true if two WGS84 polygons represent the same plot (high mutual overlap).
 */
export function samePlot(aLngLat: Polygon, bLngLat: Polygon): boolean {
  const a = aLngLat.map(ring => ring.map(toMetres));
  const b = bLngLat.map(ring => ring.map(toMetres));
  if (!overlaps(bounds(a), bounds(b))) return false;
  const areaA = polygonArea(a);
  const areaB = polygonArea(b);
  if (areaA <= 0 || areaB <= 0) return false;
  if (Math.abs(areaA - areaB) / Math.max(areaA, areaB) > 0.1) return false;
  try {
    const overlap = intersection(a as Geom, b as Geom).reduce((sum, piece) => sum + polygonArea(piece as Polygon), 0);
    return overlap / Math.min(areaA, areaB) > 0.9;
  } catch {
    return false;
  }
}
