import type { PlotData, RoadLine } from './data.ts';
import type { Bounds, XY } from './extent.ts';
import {
  bounds, closest, contains, crossings, distanceToPolygon, dot, length, lerp, overlaps,
  segments, signedArea, subtract, toMetres,
} from './geometry.ts';
import type { Polygon } from './geometry.ts';

const thresholds = [6, 10, 12, 16, 20, 30];
const frontageDistance = 3;
const maxCenterlineDistance = 65;
// Plot data is cut at the edge of its area. These are the west, south, east and north edges in metres.
const studyEdges = (area: Bounds) => [...toMetres([area[0], area[1]]), ...toMetres([area[2], area[3]])];
export const widthClass = (width: number) => thresholds.filter(limit => width >= limit).length;

function normalizedName(value: string) {
  return value.toLowerCase().replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 0xe50)).replace(/\s/g, '');
}

function roadKey({ properties }: RoadLine) {
  return normalizedName(properties.en || properties.name || properties.id);
}

type RoadSegment = ReturnType<typeof indexSegments>[number];
function indexSegments(lines: RoadLine[]) {
  return lines.flatMap(road => [...segments(road.line)].map(([a, b], index) => ({
    road, a, b, index, box: bounds([[a, b]]),
  })));
}

function matchRoad(point: XY, direction: XY, outward: XY, candidates: RoadSegment[], fallback: boolean) {
  const box = [...point, ...point] as [number, number, number, number];
  const matches = [];
  for (const segment of candidates) {
    const { road, a, b } = segment;
    const radius = fallback ? (road.properties.width ?? 4) / 2 + frontageDistance : maxCenterlineDistance;
    if (!overlaps(segment.box, box, radius)) continue;
    const hit = closest(point, a, b);
    if (hit.dist > radius) continue;
    const parallel = Math.min(1, Math.abs(dot(direction, hit.tangent)));
    const delta = subtract(hit.hit, point);
    const forward = dot(delta, outward);
    if (forward < -2 || parallel < 0.5) continue;
    const penalty = (Math.acos(parallel) * 180 / Math.PI) * 0.45;
    matches.push({ ...hit, ...segment, score: hit.dist + penalty + (road.properties.layer === null ? 2 : 0) });
  }
  matches.sort((a, b) => a.score - b.score);
  const first = matches[0];
  if (!first) return null;
  const duplicates = matches.filter(row => roadKey(row.road) === roadKey(first.road) &&
    length(subtract(row.hit, first.hit)) <= 8 && Math.abs(dot(first.tangent, row.tangent)) >= 0.9);
  const bma = duplicates.filter(row => row.road.properties.layer !== null);
  const sameCorridor = !fallback && matches.find(row => row.road.properties.layer !== null &&
    row.road.properties.width !== null && roadKey(row.road) === roadKey(first.road) &&
    length(subtract(row.hit, first.hit)) <= 25 && Math.abs(dot(first.tangent, row.tangent)) >= 0.9);
  const recorded = bma.find(row => row.road.properties.width !== null) || sameCorridor;
  const best = recorded || bma[0] || first;
  const duplicateWidths = [...new Set([...bma, best].filter(row => row.road.properties.layer !== null)
    .map(row => row.road.properties.width))];
  return { ...best, duplicateWidths };
}
type RoadMatch = NonNullable<ReturnType<typeof matchRoad>>;

function mergeIntervals(intervals: XY[], maxGap: number) {
  const merged: XY[] = [];
  for (const [lo, hi] of intervals.sort((a, b) => a[0] - b[0])) {
    const prior = merged.at(-1);
    if (prior && lo - prior[1] <= maxGap) prior[1] = Math.max(prior[1], hi);
    else merged.push([lo, hi]);
  }
  return merged;
}

// Z5 method. Cross the public-way polygons at right angles, join sheet seams,
// then bridge median gaps up to 8.5 m around the road centreline.
function transect(point: XY, tangent: XY, ways: PlotData['publicWays'], study: number[]) {
  const normal: XY = [-tangent[1], tangent[0]];
  const a: XY = [point[0] - 150 * normal[0], point[1] - 150 * normal[1]];
  const b: XY = [point[0] + 150 * normal[0], point[1] + 150 * normal[1]];
  const box = bounds([[a, b]]);
  const intervals: XY[] = [];
  for (const { polygon, box: wayBounds } of ways) {
    if (!overlaps(box, wayBounds)) continue;
    const hits = [0, 1];
    for (const ring of polygon) for (const [c, d] of segments(ring)) hits.push(...crossings(a, b, c, d));
    hits.sort((x, y) => x - y);
    for (let i = 1; i < hits.length; i++) {
      const [lo, hi] = [hits[i - 1], hits[i]];
      if ((hi - lo) * 300 >= 0.05 && contains(lerp(a, b, (lo + hi) / 2), polygon)) {
        intervals.push([lo * 300 - 150, hi * 300 - 150]);
      }
    }
  }
  const distanceFromCenter = ([lo, hi]: XY) => Math.max(0, lo, -hi);
  const joined = mergeIntervals(mergeIntervals(intervals, 0.1), 8.5);
  const widths = joined.filter(row => distanceFromCenter(row) <= 6)
    .sort((a, b) => distanceFromCenter(a) - distanceFromCenter(b) || b[1] - b[0] - (a[1] - a[0]));
  const selected = widths[0];
  if (!selected || selected[0] <= -149.95 || selected[1] >= 149.95 || selected[1] - selected[0] > 120) return null;
  for (const distance of selected) {
    const point: XY = lerp(a, b, (distance + 150) / 300);
    if (Math.min(...study.map((value, index) => Math.abs(value - point[index % 2]))) < 0.05) return null;
  }
  return selected[1] - selected[0];
}

export function measureRoadWidth(point: XY, road: RoadLine, ways: PlotData['publicWays'], area: Bounds) {
  const study = studyEdges(area);
  let along = 0;
  let nearest = { dist: Infinity, along: 0 };
  const legs = [...segments(road.line)].flatMap(([a, b]) => {
    const span = length(subtract(a, b));
    if (!span) return [];
    const hit = closest(point, a, b);
    if (hit.dist < nearest.dist) nearest = { dist: hit.dist, along: along + span * hit.fraction };
    const leg = { a, b, tangent: hit.tangent, start: along, span };
    along += span;
    return [leg];
  });
  if (!legs.length) return null;
  const offsets = [...new Set([-15, 0, 15].map(offset => Math.max(0, Math.min(along, nearest.along + offset))))];
  const widths = offsets.flatMap(offset => {
    const leg = legs.find(leg => offset <= leg.start + leg.span) ?? legs[legs.length - 1];
    const width = transect(lerp(leg.a, leg.b, (offset - leg.start) / leg.span), leg.tangent, ways, study);
    return width === null ? [] : [width];
  }).sort((a, b) => a - b);
  return widths.length ? (widths[Math.floor((widths.length - 1) / 2)] + widths[Math.floor(widths.length / 2)]) / 2 : null;
}

type FrontagePart = { span: number; point: XY; direction: XY; match: RoadMatch | null; dol: boolean; name: string; edge: string; edgeLength: number };
export type AttachedRoad = {
  id: string;
  name: string;
  english: string;
  frontage: number;
  estimatedFrontage: number;
  bmaWidth: number | null;
  dolWidth: number | null;
  conflict: boolean;
  duplicateWidths: (number | null)[];
  direction: XY;
  // Plot sides along this road, as "ring:side". A side counts when the road covers half of it or more.
  edges: string[];
};

export function attachedRoads(plot: Polygon, data: PlotData): AttachedRoad[] {
  // The edge of the loaded cells. Cell borders inside it are not data edges.
  const study = studyEdges(data.area);
  const box = bounds(plot);
  const nearbyWays = data.publicWays.filter(row => overlaps(row.box, box, frontageDistance));
  const localRoads = data.roads.filter(road => overlaps(road.box, box, maxCenterlineDistance));
  const roads = indexSegments(localRoads);
  const roadNames = new Map(localRoads.filter(road => road.properties.name).map(road => [normalizedName(road.properties.name), roadKey(road)]));
  const fallback = indexSegments(data.fallback.filter(road => overlaps(road.box, box, maxCenterlineDistance)));
  const frontages = new Map<string, FrontagePart[]>();
  for (const [ringIndex, ring] of plot.entries()) {
    const interiorLeft = (signedArea(ring) > 0) === (ringIndex === 0);
    for (const [edgeIndex, [a, b]] of [...segments(ring)].entries()) {
      if (study.some((edge, index) => Math.abs(a[index % 2] - edge) < 0.02 && Math.abs(b[index % 2] - edge) < 0.02)) continue;
      const delta = subtract(b, a);
      const edgeLength = length(delta);
      if (!edgeLength) continue;
      const direction = lerp([0, 0], delta, 1 / edgeLength);
      const outward: XY = interiorLeft ? [direction[1], -direction[0]] : [-direction[1], direction[0]];
      const count = Math.ceil(edgeLength / 1.5);
      for (let i = 0; i < count; i++) {
        const point = lerp(a, b, (i + 0.5) / count);
        const pointBox = [...point, ...point] as [number, number, number, number];
        const dol = nearbyWays.find(row => overlaps(row.box, pointBox, frontageDistance)
          && distanceToPolygon(point, row.polygon) <= frontageDistance);
        const match = dol ? matchRoad(point, direction, outward, roads, false)
          : matchRoad(point, direction, outward, fallback, true);
        if (!match && !dol) continue;
        const namedWay = dol && roadNames.get(normalizedName(dol.properties.name));
        const key = match ? roadKey(match.road) : namedWay || `dol:${dol?.properties.id}`;
        const parts = frontages.get(key) ?? [];
        parts.push({
          span: edgeLength / count, point, direction, match, dol: !!dol, name: dol?.properties.name ?? '',
          edge: `${ringIndex}:${edgeIndex}`, edgeLength,
        });
        frontages.set(key, parts);
      }
    }
  }
  const hasDolFrontage = [...frontages.values()].some(parts => parts.reduce((sum, part) => sum + (part.dol ? part.span : 0), 0) >= 3);
  return [...frontages].flatMap(([id, frontageParts]) => {
    const parts = hasDolFrontage ? frontageParts.filter(part => part.dol) : frontageParts;
    const frontage = parts.reduce((sum, part) => sum + part.span, 0);
    if (frontage < 3) return [];
    const dolParts = parts.filter(part => part.dol && part.match);
    const representative = (dolParts.length ? dolParts : parts)[Math.floor((dolParts.length || parts.length) / 2)];
    const match = representative.match;
    const props = match?.road.properties;
    const bmaWidth = props?.layer != null ? props.width : null;
    const dolWidth = match && dolParts.length ? measureRoadWidth(representative.point, match.road, data.publicWays, data.area) : null;
    const covered = new Map<string, { span: number; length: number }>();
    for (const part of parts) {
      const row = covered.get(part.edge) ?? { span: 0, length: part.edgeLength };
      row.span += part.span;
      covered.set(part.edge, row);
    }
    return [{
      id, name: props?.name || representative.name, english: props?.en ?? '', frontage,
      estimatedFrontage: parts.reduce((sum, part) => part.dol ? sum : sum + part.span, 0),
      bmaWidth, dolWidth,
      conflict: bmaWidth !== null && dolWidth !== null && widthClass(bmaWidth) !== widthClass(dolWidth),
      duplicateWidths: match?.duplicateWidths ?? [],
      direction: match?.tangent ?? representative.direction,
      edges: [...covered].filter(([, row]) => row.span >= row.length / 2 - 1e-9).map(([edge]) => edge),
    }];
  }).sort((a, b) => b.frontage - a.frontage);
}

export function plotDepth(plot: Polygon, primary: AttachedRoad | undefined) {
  if (!primary) return null;
  const normal: XY = [-primary.direction[1], primary.direction[0]];
  const positions = plot[0].map(point => dot(point, normal));
  return Math.max(...positions) - Math.min(...positions);
}
