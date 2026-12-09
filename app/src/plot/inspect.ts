import { intersection } from 'polyclip-ts';
import type { Geom } from 'polyclip-ts';
import { plans } from './data.ts';
import type { Plan, PlotData } from './data.ts';
import { inBounds } from './extent.ts';
import type { XY } from './extent.ts';
import {
  bounds, contains, cross, dimensions, distanceToPolygon, dot, length, lerp, lineDistanceToPolygon, overlaps,
  polygonArea, signedArea, subtract, toLngLat, toMetres, validPlot,
} from './geometry.ts';
import type { Polygon } from './geometry.ts';
import { attachedRoads, plotDepth } from './roads.ts';
import type { Rules } from './rules.ts';

export function pickBlock(point: XY, data: PlotData) {
  const metrePoint = toMetres(point);
  return data.blocks.find(block => inBounds(metrePoint, block.box) && contains(metrePoint, block.shape));
}

// Blocks larger than this split into one lot per building. Smaller blocks are usually one building.
export const LOT_SPLIT_M2 = 400;

// Keep the part of a convex polygon on the near side of the line between two sites.
function clipHalfPlane(cell: XY[], site: XY, other: XY): XY[] {
  const normal = subtract(other, site);
  const mid: XY = [(site[0] + other[0]) / 2, (site[1] + other[1]) / 2];
  const side = (p: XY) => dot(subtract(p, mid), normal);
  const out: XY[] = [];
  for (let i = 0; i < cell.length; i++) {
    const a = cell[i];
    const b = cell[(i + 1) % cell.length];
    const sa = side(a);
    const sb = side(b);
    if (sa <= 0) out.push(a);
    if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0)) out.push(lerp(a, b, sa / (sa - sb)));
  }
  return out;
}

// Sutherland–Hodgman: clip any ring with a convex polygon.
function clipToConvex(ring: XY[], convex: XY[]): XY[] {
  const orientation = Math.sign(signedArea([...convex, convex[0]])) || 1;
  let output = ring.slice(0, -1);
  for (let i = 0; i < convex.length && output.length; i++) {
    const a = convex[i];
    const b = convex[(i + 1) % convex.length];
    const inside = (p: XY) => orientation * cross(subtract(b, a), subtract(p, a)) >= 0;
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      const pIn = inside(p);
      const qIn = inside(q);
      if (pIn) output.push(p);
      if (pIn !== qIn) {
        const d = subtract(q, p);
        const e = subtract(b, a);
        const t = cross(subtract(a, p), e) / cross(d, e);
        output.push(lerp(p, q, t));
      }
    }
  }
  return output.length >= 3 ? [...output, output[0]] : [];
}

// Remove repeated points that clipping leaves behind.
function tidy(ring: XY[]): XY[] {
  const out: XY[] = [];
  for (const point of ring.slice(0, -1)) {
    if (!out.length || length(subtract(point, out[out.length - 1])) > 0.01) out.push(point);
  }
  while (out.length > 1 && length(subtract(out[0], out[out.length - 1])) <= 0.01) out.pop();
  return out.length >= 3 ? [...out, out[0]] : [];
}

/**
 * Find a deed parcel under the click, or estimate the plot from blocks and lots.
 * Small blocks are returned whole. Larger blocks use prebuilt ownership outlines
 * or estimated lots, and fall back to cells around building centres.
 */
export function estimatePlot(point: XY, data: PlotData): { ring: Polygon; kind: 'block' | 'lot' | 'parcel' } | undefined {
  const click = toMetres(point);
  const parcel = data.parcels.find(row => inBounds(click, row.box) && contains(click, row.shape));
  if (parcel) return { ring: parcel.shape.map(ring => ring.map(toLngLat)), kind: 'parcel' };
  const block = pickBlock(point, data);
  if (!block) return undefined;
  const whole = { ring: block.ring, kind: 'block' as const };
  if (polygonArea(block.shape) <= LOT_SPLIT_M2) return whole;
  const lots = data.lots.get(block.id);
  if (lots?.length) {
    const hit = lots.find(lot => inBounds(click, lot.box) && contains(click, lot.shape))
      // Simplified lot lines can leave thin gaps. Use the nearest lot there.
      ?? lots.reduce((best, lot) => distanceToPolygon(click, lot.shape) < distanceToPolygon(click, best.shape) ? lot : best);
    if (distanceToPolygon(click, hit.shape) < 2 || contains(click, hit.shape)) {
      return { ring: hit.shape.map(ring => ring.map(toLngLat)), kind: hit.parcel ? 'parcel' : 'lot' };
    }
  }
  const sites = data.sites.filter(site => inBounds(site, block.box) && contains(site, block.shape));
  if (sites.length < 2) return whole;
  const near = sites.reduce((best, site) => length(subtract(site, click)) < length(subtract(best, click)) ? site : best);
  const [x0, y0, x1, y1] = block.box;
  let cell: XY[] = [[x0 - 1, y0 - 1], [x1 + 1, y0 - 1], [x1 + 1, y1 + 1], [x0 - 1, y1 + 1]];
  for (const other of sites) {
    if (other !== near && cell.length) cell = clipHalfPlane(cell, near, other);
  }
  if (cell.length < 3) return whole;
  // Exact clipping first. polyclip-ts can throw on some inputs, so fall back to a simple clip.
  try {
    const pieces = intersection(block.shape as Geom, [[...cell, cell[0]]] as Geom);
    const piece = pieces.find(polygon => contains(click, polygon as Polygon)) as Polygon | undefined;
    if (piece && validPlot(piece) && polygonArea(piece) >= 1) return { ring: piece.map(ring => ring.map(toLngLat)), kind: 'lot' };
  } catch {
    // Use the fallback below.
  }
  const outer = tidy(clipToConvex(block.shape[0], cell));
  if (outer.length < 4) return whole;
  // Keep a hole (an inner public way) only when it lies fully inside the lot.
  const holes = block.shape.slice(1).filter(hole => hole.every(p => contains(p, [outer]) && distanceToPolygon(p, [outer]) > 0.01));
  const lot = [outer, ...holes];
  if (polygonArea(lot) < 1 || !contains(click, lot)) return whole;
  return { ring: lot.map(ring => ring.map(toLngLat)), kind: 'lot' };
}

export function pointZones(plan: Plan, point: XY, data: PlotData) {
  const metrePoint = toMetres(point);
  return data.zones[plan].filter(row => inBounds(metrePoint, row.box) && row.shape.some((polygon, i) => inBounds(metrePoint, row.boxes[i]) && contains(metrePoint, polygon)))
    .map(row => row.properties);
}

// Zone shares come from a grid of sample points inside the plot. Polygon clipping
// (polyclip-ts) crashed on some real BMA blocks, and sampling cannot fail.
const SAMPLES = 4000;

function plotSamples(plot: Polygon, box: ReturnType<typeof bounds>) {
  const step = Math.max(0.25, Math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / SAMPLES));
  const points: XY[] = [];
  for (let x = box[0] + step / 2; x < box[2]; x += step) {
    for (let y = box[1] + step / 2; y < box[3]; y += step) {
      const point: XY = [x, y];
      if (contains(point, plot)) points.push(point);
    }
  }
  return points;
}

function zoneShares(plan: Plan, box: ReturnType<typeof bounds>, points: XY[], totalArea: number, data: PlotData, rules: Rules) {
  const candidates = data.zones[plan].filter(row => overlaps(box, row.box));
  const grouped = new Map<string, { count: number; properties: PlotData['zones'][Plan][number]['properties'] }>();
  let covered = 0;
  let multiple = 0;
  for (const point of points) {
    const keys = new Set<string>();
    for (const row of candidates) {
      if (!inBounds(point, row.box) || !row.shape.some((polygon, i) => inBounds(point, row.boxes[i]) && contains(point, polygon))) continue;
      const { code, subzone, layerFar, layerOsr } = row.properties;
      const key = JSON.stringify([code, subzone, layerFar, layerOsr]);
      if (keys.has(key)) continue;
      keys.add(key);
      const current = grouped.get(key);
      if (current) current.count++;
      else grouped.set(key, { count: 1, properties: row.properties });
    }
    if (keys.size) covered++;
    if (keys.size > 1) multiple += keys.size - 1;
  }
  const scale = points.length ? totalArea / points.length : 0;
  const cover = covered * scale;
  const rows = [...grouped.values()].map(({ count, properties }) => {
    const { code, subzone, layerFar, layerOsr } = properties;
    const zone = rules.zones[`${plan}:${code}`];
    const override = subzone ? zone?.subzones?.[subzone] : undefined;
    const far = override && Object.hasOwn(override, 'far') ? override.far ?? null : zone?.far ?? null;
    const osr = override && Object.hasOwn(override, 'osr') ? override.osr ?? null : zone?.osr ?? null;
    const area = count * scale;
    const floorArea = far === null ? null : far * area;
    return { code, subzone, area, share: area / totalArea * 100, far, osr, floorArea,
      openSpace: osr === null || floorArea === null ? null : osr / 100 * floorArea,
      layerFar, layerOsr, mismatch: (far !== null && layerFar !== null && far !== layerFar)
        || (osr !== null && layerOsr !== null && osr !== layerOsr),
      category: zone?.category, rule: zone,
    };
  }).filter(row => row.area > 0.001).sort((a, b) => b.area - a.area);
  return { plan, rows, uncovered: Math.max(0, totalArea - cover), overlap: multiple * scale };
}

function polygonDistance(a: Polygon, b: Polygon) {
  const distance = Math.min(...a.map(ring => lineDistanceToPolygon(ring, b)));
  return distance === 0 || contains(b[0][0], a) ? 0 : distance;
}

function nearestStation(plot: Polygon, data: PlotData) {
  let best: (PlotData['stations'][number]['properties'] & { distance: number }) | null = null;
  for (const { shape, properties } of data.stations) {
    const distance = shape.point ? distanceToPolygon(shape.point, plot)
      : shape.lines ? Math.min(...shape.lines.map(line => lineDistanceToPolygon(line, plot)))
      : Math.min(...shape.polygons.map(polygon => polygonDistance(plot, polygon)));
    if (!best || distance < best.distance) best = { ...properties, distance };
  }
  return best;
}

export function inspectPlot(ring: Polygon, point: XY | undefined, data: PlotData, rules: Rules) {
  const plot = ring.map(line => line.map(toMetres));
  const metrics = dimensions(plot);
  const roads = attachedRoads(plot, data);
  const box = bounds(plot);
  const samples = plotSamples(plot, box);
  const height = data.height.filter(row => overlaps(row.box, box, 0.001)
    && row.shape.some((polygon, i) => overlaps(row.boxes[i], box, 0.001) && polygonDistance(plot, polygon) < 0.001)).map(row => row.properties);
  return {
    ...metrics, roads, height, depth: plotDepth(plot, roads[0]),
    touchedStudyEdge: ring.some(line => line.some(([x, y]) =>
      [x, y, x, y].some((value, i) => Math.abs(value - data.area[i]) < 0.0000001))),
    zoning: plans.map(plan => ({
      ...zoneShares(plan, box, samples, metrics.area, data, rules),
      clickedZones: point ? pointZones(plan, point, data) : [],
    })),
    station: nearestStation(plot, data),
  };
}

export type Inspection = ReturnType<typeof inspectPlot>;
