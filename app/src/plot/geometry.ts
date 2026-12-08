import type { Bounds, XY } from './extent.ts';

export type Polygon = XY[][];
export type MultiPolygon = Polygon[];

// Local WGS84 tangent plane at Silom. All geometry calculations use metres.
const longitude = 100.5345;
const latitude = 13.7235;
const lat = latitude * Math.PI / 180;
const flattening = 0.00669437999014;
const radiusScale = Math.sqrt(1 - flattening * Math.sin(lat) ** 2);
const eastScale = Math.PI / 180 * 6378137 * Math.cos(lat) / radiusScale;
const northScale = Math.PI / 180 * 6378137 * (1 - flattening) / radiusScale ** 3;

export const toMetres = ([x, y]: XY): XY => [(x - longitude) * eastScale, (y - latitude) * northScale];
export const toLngLat = ([x, y]: XY): XY => [x / eastScale + longitude, y / northScale + latitude];
export const length = ([x, y]: XY) => Math.hypot(x, y);
export const subtract = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
export const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: XY, b: XY) => a[0] * b[1] - a[1] * b[0];
export const lerp = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function bounds(lines: XY[][]): Bounds {
  const box: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of lines) for (const [x, y] of line) {
    box[0] = Math.min(x, box[0]);
    box[1] = Math.min(y, box[1]);
    box[2] = Math.max(x, box[2]);
    box[3] = Math.max(y, box[3]);
  }
  return box;
}

export function overlaps(a: Bounds, b: Bounds, pad = 0) {
  return a[0] <= b[2] + pad && a[2] + pad >= b[0] && a[1] <= b[3] + pad && a[3] + pad >= b[1];
}

export function* segments(line: XY[]) {
  for (let i = 1; i < line.length; i++) yield [line[i - 1], line[i]] as const;
}

export function signedArea(ring: XY[]) {
  let area = 0;
  for (const [a, b] of segments(ring)) area += cross(a, b);
  return area / 2;
}

export function polygonArea(polygon: Polygon) {
  return Math.abs(signedArea(polygon[0])) - polygon.slice(1).reduce((sum, ring) => sum + Math.abs(signedArea(ring)), 0);
}

export function closest(point: XY, a: XY, b: XY) {
  const delta = subtract(b, a);
  const span = length(delta);
  const fraction = span ? Math.max(0, Math.min(1, dot(subtract(point, a), delta) / span ** 2)) : 0;
  const hit = lerp(a, b, fraction);
  return { hit, dist: length(subtract(point, hit)), fraction, tangent: lerp([0, 0], delta, span ? 1 / span : 0) };
}

function ringLocation([x, y]: XY, ring: XY[]) {
  let inside = false;
  for (const [a, b] of segments(ring)) {
    if (x >= Math.min(a[0], b[0]) - 1e-9 && x <= Math.max(a[0], b[0]) + 1e-9 &&
        y >= Math.min(a[1], b[1]) - 1e-9 && y <= Math.max(a[1], b[1]) + 1e-9 &&
        closest([x, y], a, b).dist <= 1e-9) return 0;
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? 1 : -1;
}

export function contains(point: XY, polygon: Polygon) {
  return ringLocation(point, polygon[0]) >= 0 && !polygon.slice(1).some(ring => ringLocation(point, ring) === 1);
}

export function distanceToLine(point: XY, line: XY[]) {
  let distance = Infinity;
  for (const [a, b] of segments(line)) distance = Math.min(distance, closest(point, a, b).dist);
  return distance;
}

export function distanceToPolygon(point: XY, polygon: Polygon) {
  return contains(point, polygon) ? 0 : Math.min(...polygon.map(ring => distanceToLine(point, ring)));
}

// Fractions along a-b where it crosses c-d. Collinear overlaps supply their endpoints.
export function crossings(a: XY, b: XY, c: XY, d: XY): number[] {
  const ab = subtract(b, a);
  const cd = subtract(d, c);
  const ac = subtract(c, a);
  const denominator = cross(ab, cd);
  if (Math.abs(denominator) > 1e-9) {
    const u = cross(ac, cd) / denominator;
    const v = cross(ac, ab) / denominator;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u] : [];
  }
  if (Math.abs(cross(ac, ab)) > 1e-9) return [];
  const squared = dot(ab, ab);
  if (!squared) return closest(a, c, d).dist < 1e-9 ? [0] : [];
  const ends = [dot(ac, ab) / squared, dot(subtract(d, a), ab) / squared].sort((x, y) => x - y);
  return ends[0] <= 1 && ends[1] >= 0 ? [Math.max(0, ends[0]), Math.min(1, ends[1])] : [];
}

export function lineDistanceToPolygon(line: XY[], polygon: Polygon) {
  if (line.some(point => contains(point, polygon))) return 0;
  let distance = Infinity;
  for (const ring of polygon) for (const [a, b] of segments(ring)) for (const [c, d] of segments(line)) {
    if (crossings(a, b, c, d).length) return 0;
    distance = Math.min(distance, closest(a, c, d).dist, closest(b, c, d).dist, closest(c, a, b).dist, closest(d, a, b).dist);
  }
  return distance;
}

export function validPlot(polygon: Polygon) {
  if (polygonArea(polygon) < 1) return false;
  for (const [ringIndex, ring] of polygon.entries()) {
    const edges = [...segments(ring)];
    if (ringIndex > 0 && !ring.slice(0, -1).every(point => ringLocation(point, polygon[0]) === 1)) return false;
    for (const [i, [a, b]] of edges.entries()) {
      if (length(subtract(a, b)) < 0.001) return false;
      for (let j = i + 2; j < edges.length; j++) {
        if (i === 0 && j === edges.length - 1) continue;
        if (crossings(a, b, ...edges[j]).length) return false;
      }
      for (const earlier of polygon.slice(0, ringIndex)) {
        for (const [c, d] of segments(earlier)) if (crossings(a, b, c, d).length) return false;
      }
    }
  }
  return true;
}

export function dimensions(polygon: Polygon) {
  const sides = polygon.map(ring => [...segments(ring)].map(([a, b]) => length(subtract(a, b))));
  return { area: polygonArea(polygon), sides, perimeter: sides.flat().reduce((total, side) => total + side, 0) };
}
