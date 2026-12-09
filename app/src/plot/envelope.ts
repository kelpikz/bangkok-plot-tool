import * as ClipperModule from 'clipper-lib';
import type { FeatureCollection, MultiPolygon as GeoMultiPolygon } from 'geojson';
import type { XY } from './extent.ts';
import { segments, signedArea, toLngLat } from './geometry.ts';
import type { Polygon } from './geometry.ts';

// clipper-lib is CommonJS. The bundler puts it on `default`.
const C = (ClipperModule as unknown as { default?: typeof ClipperModule }).default ?? ClipperModule;
const S = 1000; // Clipper works on integers: 1 unit = 1 mm.
export const FLOOR_HEIGHT = 3.2;
export const HIGH_RISE_M = 23;

export type SideRoad = { id: string; name: string; width: number | null };
export type Side = { a: XY; b: XY; road?: SideRoad };
export type Floor = { base: number; top: number; area: number; polygons: Polygon[] };

// MR 55 cl. 41: gap from a road edge. Under 10 m wide, keep 6 m from the centre line.
export function roadGap(width: number) {
  if (width < 10) return Math.max(0, 6 - width / 2);
  return width <= 20 ? width / 10 : 2;
}

// Each side of the plot, with the road along it (if any). A side on two roads takes the wider one.
export function plotSides(plot: Polygon, roads: (SideRoad & { edges: string[] })[]): Side[] {
  const byEdge = new Map<string, SideRoad>();
  for (const { edges, ...road } of roads) for (const edge of edges) {
    const current = byEdge.get(edge);
    if (!current || (road.width ?? 0) > (current.width ?? 0)) byEdge.set(edge, road);
  }
  return plot.flatMap((ring, r) => [...segments(ring)].map(([a, b], i) => ({ a, b, road: byEdge.get(`${r}:${i}`) })));
}

// The road that sets the height slope: the widest road (MR 55 cl. 46 for corner plots).
export function slopeRoad(sides: Side[]) {
  let best: SideRoad | undefined;
  for (const { road } of sides) if (road && (!best || (road.width ?? 0) > (best.width ?? 0))) best = road;
  return best;
}

// Gap for one side at a floor whose top is `top` metres, in a building `height` metres high.
// A road with no known width uses 0 m, which gives the largest gap.
export function sideGap(side: Side, top: number, height: number, slope?: SideRoad) {
  let gap: number;
  if (side.road) {
    const width = side.road.width ?? 0;
    gap = roadGap(width);
    // MR 55 cl. 44: height ≤ 2 × distance to the far road boundary.
    if (slope && side.road.id === slope.id) gap = Math.max(gap, top / 2 - width);
  } else {
    // MR 55 cl. 50: a wall with windows, 2 m up to 9 m high and 3 m above.
    gap = height <= 9 ? 2 : 3;
  }
  // MR 33 cl. 4: a high-rise building keeps 6 m on all sides.
  if (height >= HIGH_RISE_M) gap = Math.max(gap, 6);
  return gap;
}

const toPoint = ([x, y]: XY) => ({ X: Math.round(x * S), Y: Math.round(y * S) });
const toPath = (ring: XY[]) => ring.slice(0, -1).map(toPoint);
const fromPath = (path: ClipperModule.Path): XY[] => {
  const ring = path.map(({ X, Y }) => [X / S, Y / S] as XY);
  return [...ring, ring[0]];
};

// Exact distance: remove every point closer to a side than that side's gap.
type Paths = ClipperModule.Paths;

// The area within each side's gap: a strip with round ends. `strips` keeps each one for reuse.
function cutAreas(sides: Side[], gaps: number[], strips: Map<string, Paths>) {
  const cut: Paths = [];
  for (const [i, { a, b }] of sides.entries()) {
    if (gaps[i] <= 1e-6) continue;
    const key = `${i}:${gaps[i].toFixed(3)}`;
    let strip = strips.get(key);
    if (!strip) {
      const offset = new C.ClipperOffset(2, 0.02 * S);
      offset.AddPath([toPoint(a), toPoint(b)], C.JoinType.jtRound, C.EndType.etOpenRound);
      strip = [];
      offset.Execute(strip, gaps[i] * S);
      strips.set(key, strip);
    }
    cut.push(...strip);
  }
  return cut;
}

function difference(subject: Paths, cut: Paths) {
  const clipper = new C.Clipper();
  if (subject.length) clipper.AddPaths(subject, C.PolyType.ptSubject, true);
  if (cut.length) clipper.AddPaths(cut, C.PolyType.ptClip, true);
  return clipper;
}

// Exact distance: remove every point closer to a side than that side's gap.
function footprint(subject: Paths, cut: Paths) {
  const tree = new C.PolyTree();
  difference(subject, cut).Execute(C.ClipType.ctDifference, tree, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
  const polygons = C.JS.PolyTreeToExPolygons(tree)
    .filter(({ outer }) => Math.abs(C.Clipper.Area(outer)) > 0.01 * S * S)
    .map(({ outer, holes }) => [outer, ...holes].map(fromPath));
  const area = polygons.reduce((sum, polygon) =>
    sum + Math.abs(signedArea(polygon[0])) - polygon.slice(1).reduce((holes, ring) => holes + Math.abs(signedArea(ring)), 0), 0);
  return { area, polygons };
}

// Plot and sides in metres. Returns one footprint per floor, from the ground up.
export function buildFloors(plot: Polygon, sides: Side[], count: number): Floor[] {
  const height = count * FLOOR_HEIGHT;
  const slope = slopeRoad(sides);
  const sloped = sides.map(side => !!slope && side.road?.id === slope.id);
  const strips = new Map<string, Paths>();
  // Only the sides on the slope road change from floor to floor. Cut the other sides once.
  const fixed = sides.map((side, i) => sloped[i] ? 0 : sideGap(side, FLOOR_HEIGHT, height, slope));
  const base: Paths = [];
  difference(plot.map(toPath), cutAreas(sides, fixed, strips))
    .Execute(C.ClipType.ctDifference, base, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
  const cache = new Map<string, ReturnType<typeof footprint>>();
  return Array.from({ length: count }, (_, i) => {
    const top = (i + 1) * FLOOR_HEIGHT;
    const gaps = sides.map((side, j) => sloped[j] ? sideGap(side, top, height, slope) : 0);
    const key = gaps.map(gap => gap.toFixed(3)).join(',');
    let shape = cache.get(key);
    if (!shape) {
      shape = footprint(base, cutAreas(sides, gaps, strips));
      cache.set(key, shape);
    }
    return { base: i * FLOOR_HEIGHT, top, ...shape };
  });
}

// One map feature per floor. A small gap between slabs makes each floor visible.
export function floorsToGeoJSON(floors: Floor[]): FeatureCollection<GeoMultiPolygon, { base: number; top: number }> {
  return {
    type: 'FeatureCollection',
    features: floors.filter(floor => floor.polygons.length).map(floor => ({
      type: 'Feature',
      geometry: { type: 'MultiPolygon', coordinates: floor.polygons.map(polygon => polygon.map(ring => ring.map(toLngLat))) },
      properties: { base: floor.base, top: floor.base + 0.94 * FLOOR_HEIGHT },
    })),
  };
}
