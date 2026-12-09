import { intersection } from 'polyclip-ts';
import type { Geom } from 'polyclip-ts';
import type { PlotData } from './data.ts';
import type { Bounds, XY } from './extent.ts';
import {
  bounds, closest, contains, crossings, distanceToLine, length, lerp, lineDistanceToPolygon,
  overlaps, polygonArea, segments, subtract, toMetres,
} from './geometry.ts';
import type { Polygon } from './geometry.ts';

export type HighwayTier = 'highway' | 'highway_link' | 'major';

export type HighwayLine = {
  tier: HighwayTier;
  name: string;
  line: XY[];
  box: Bounds;
};

export type HighwayHit = {
  name: string;
  tier: HighwayTier | 'corridor';
};

// Official BMA 2568 draft zoning code for road and highway rights-of-way ("road").
const ROAD_ZONE_CODE = 'ถนน';

// Half-widths (metres) around highway centrelines when checking clicks, drawn edges, and polygons.
const POINT_HALF_WIDTH: Record<HighwayTier, number> = { highway: 7, highway_link: 4.5, major: 3 };
const DRAWN_HALF_WIDTH: Record<HighwayTier, number> = { highway: 6, highway_link: 4, major: 2 };
const ESTIMATE_HALF_WIDTH: Record<HighwayTier, number> = { highway: 1.5, highway_link: 1.5, major: 0 };

// Thresholds for 2568-draft road-corridor ('ถนน') polygon overlap.
// Small edge slivers (e.g. 1-2% from GIS layer alignment) are allowed; actual highway overlaps are blocked.
const DRAFT_POINT_EDGE_MARGIN_M = 1;
const DRAFT_DRAWN_SHARE = 0.08;
const DRAFT_DRAWN_MIN_AREA_M2 = 25;
const DRAFT_DRAWN_MIN_AREA_SHARE = 0.03;
const DRAFT_ESTIMATE_SHARE = 0.2;

/**
 * Classifies a basemap vector-tile road feature (Protomaps `roads` or OpenMapTiles `transportation`)
 * into a highway tier. Tunnels are ignored because land above underground tunnels can still be built on.
 */
export function classifyBasemapRoad(properties: Record<string, unknown> | undefined | null): HighwayTier | null {
  if (!properties) return null;
  if (properties.is_tunnel === true || properties.is_tunnel === 1 || properties.brunnel === 'tunnel') return null;

  const kind = typeof properties.kind === 'string' ? properties.kind : '';
  const detail = typeof properties.kind_detail === 'string' ? properties.kind_detail : '';
  const cls = typeof properties.class === 'string' ? properties.class : '';
  const isLink = properties.is_link === true || properties.is_link === 1 || properties.ramp === 1 || properties.ramp === true || detail.endsWith('_link');

  if (kind === 'highway' || /^(motorway|motorway_link|trunk|trunk_link)$/.test(detail) || cls === 'motorway' || cls === 'trunk') {
    return isLink ? 'highway_link' : 'highway';
  }
  if (/^(primary|primary_link|secondary|secondary_link)$/.test(detail) || cls === 'primary' || cls === 'secondary') {
    return 'major';
  }
  return null;
}

export function basemapRoadName(properties: Record<string, unknown> | undefined | null): string {
  if (!properties) return '';
  for (const key of ['name:en', 'name_en', 'name:latin', 'name', 'name:th']) {
    const value = properties[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function segmentDistance(a: XY, b: XY, c: XY, d: XY): number {
  if (crossings(a, b, c, d).length) return 0;
  return Math.min(closest(a, c, d).dist, closest(b, c, d).dist, closest(c, a, b).dist, closest(d, a, b).dist);
}

function segmentDistanceToLine(a: XY, b: XY, line: XY[]): number {
  let best = Infinity;
  for (const [c, d] of segments(line)) {
    const dist = segmentDistance(a, b, c, d);
    if (dist < best) best = dist;
    if (best === 0) return 0;
  }
  return best;
}

function draftRoadPolygons(data?: PlotData) {
  if (!data) return [];
  return data.zones['2568-draft']
    .filter(zone => zone.properties.code === ROAD_ZONE_CODE)
    .flatMap(zone => zone.shape.map((polygon, i) => ({ polygon, box: zone.boxes[i] })));
}

function bmaMajorRoads(data?: PlotData) {
  if (!data) return [];
  return data.roads.filter(road => road.properties.layer === 0);
}

function insideCorridorInterior(point: XY, polygon: Polygon, margin: number): boolean {
  if (!contains(point, polygon)) return false;
  return Math.min(...polygon.map(ring => distanceToLine(point, ring))) > margin;
}

function overlapArea(a: Polygon, b: Polygon): number {
  try {
    return intersection(a as Geom, b as Geom).reduce((sum, piece) => sum + polygonArea(piece as Polygon), 0);
  } catch {
    // Fallback to coarse grid sampling if polyclip-ts fails on a degenerate polygon.
    const box = bounds(a);
    const step = Math.max(1, Math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 600));
    let hit = 0;
    let total = 0;
    for (let x = box[0] + step / 2; x < box[2]; x += step) {
      for (let y = box[1] + step / 2; y < box[3]; y += step) {
        if (!contains([x, y], a)) continue;
        total++;
        if (contains([x, y], b)) hit++;
      }
    }
    return total ? polygonArea(a) * (hit / total) : 0;
  }
}

/**
 * Checks whether a single WGS84 point lies on a major highway or road corridor.
 * `includeMajor` adds ground-level primary/secondary arterial roads (used when placing custom plot corners).
 */
export function pointOnHighway(
  point: XY,
  data?: PlotData,
  highways: HighwayLine[] = [],
  { includeMajor = false } = {},
): HighwayHit | null {
  const m = toMetres(point);
  const box: Bounds = [m[0], m[1], m[0], m[1]];

  for (const road of highways) {
    if (road.tier === 'major' && !includeMajor) continue;
    const half = POINT_HALF_WIDTH[road.tier];
    if (!overlaps(box, road.box, half)) continue;
    if (distanceToLine(m, road.line) <= half) return { name: road.name, tier: road.tier };
  }

  for (const corridor of draftRoadPolygons(data)) {
    if (overlaps(box, corridor.box) && insideCorridorInterior(m, corridor.polygon, DRAFT_POINT_EDGE_MARGIN_M)) {
      return { name: '', tier: 'corridor' };
    }
  }

  if (includeMajor) {
    for (const road of bmaMajorRoads(data)) {
      const half = Math.min(POINT_HALF_WIDTH.major, (road.properties.width ?? 12) / 4);
      if (!overlaps(box, road.box, half)) continue;
      if (distanceToLine(m, road.line) <= half) {
        return { name: road.properties.en || road.properties.name, tier: 'major' };
      }
    }
  }

  return null;
}

/**
 * Checks whether a drawn plot edge between two WGS84 corners crosses a major highway or road corridor.
 */
export function segmentCrossesHighway(
  start: XY,
  end: XY,
  data?: PlotData,
  highways: HighwayLine[] = [],
): HighwayHit | null {
  const a = toMetres(start);
  const b = toMetres(end);
  const box = bounds([[a, b]]);

  for (const road of highways) {
    const half = DRAWN_HALF_WIDTH[road.tier];
    if (!overlaps(box, road.box, half)) continue;
    if (segmentDistanceToLine(a, b, road.line) <= half) return { name: road.name, tier: road.tier };
  }

  const corridors = draftRoadPolygons(data).filter(corridor => overlaps(box, corridor.box));
  if (corridors.length) {
    const span = length(subtract(b, a));
    const steps = Math.max(1, Math.ceil(span / 3));
    for (let i = 0; i <= steps; i++) {
      const sample = lerp(a, b, i / steps);
      const sampleBox: Bounds = [sample[0], sample[1], sample[0], sample[1]];
      if (corridors.some(corridor => overlaps(sampleBox, corridor.box) && insideCorridorInterior(sample, corridor.polygon, 1.5))) {
        return { name: '', tier: 'corridor' };
      }
    }
  }

  for (const road of bmaMajorRoads(data)) {
    if (!overlaps(box, road.box, DRAWN_HALF_WIDTH.major)) continue;
    if (segmentDistanceToLine(a, b, road.line) <= DRAWN_HALF_WIDTH.major) {
      return { name: road.properties.en || road.properties.name, tier: 'major' };
    }
  }

  return null;
}

/**
 * Checks whether a plot polygon (in WGS84) overlaps a major highway or road corridor.
 * - `mode: 'estimate'` blocks estimated blocks/lots that sit under expressways or major road corridors.
 * - `mode: 'drawn'` also blocks custom drawn or edited plots that cross major arterial roads.
 */
export function plotOverlapsHighway(
  polygon: Polygon,
  data?: PlotData,
  highways: HighwayLine[] = [],
  mode: 'estimate' | 'drawn' = 'drawn',
): HighwayHit | null {
  const plot = polygon.map(ring => ring.map(toMetres));
  const area = polygonArea(plot);
  if (area <= 0) return null;
  const box = bounds(plot);
  const halfWidths = mode === 'drawn' ? DRAWN_HALF_WIDTH : ESTIMATE_HALF_WIDTH;

  for (const road of highways) {
    const half = halfWidths[road.tier];
    if (!half || !overlaps(box, road.box, half)) continue;
    if (lineDistanceToPolygon(road.line, plot) <= half) {
      return { name: road.name, tier: road.tier };
    }
  }

  if (mode === 'drawn') {
    for (const road of bmaMajorRoads(data)) {
      if (!overlaps(box, road.box, DRAWN_HALF_WIDTH.major)) continue;
      if (lineDistanceToPolygon(road.line, plot) <= DRAWN_HALF_WIDTH.major) {
        return { name: road.properties.en || road.properties.name, tier: 'major' };
      }
    }
  }

  const corridors = draftRoadPolygons(data).filter(corridor => overlaps(box, corridor.box));
  if (corridors.length) {
    let covered = 0;
    for (const corridor of corridors) covered += overlapArea(plot, corridor.polygon);
    const share = covered / area;
    if (mode === 'drawn') {
      if (share >= DRAFT_DRAWN_SHARE || (covered >= DRAFT_DRAWN_MIN_AREA_M2 && share >= DRAFT_DRAWN_MIN_AREA_SHARE)) {
        return { name: '', tier: 'corridor' };
      }
    } else if (share >= DRAFT_ESTIMATE_SHARE) {
      return { name: '', tier: 'corridor' };
    }
  }

  return null;
}

export function highwayMessage(hit: HighwayHit, action: 'select' | 'draw' | 'edit'): string {
  const target = hit.name ? ` (${hit.name})` : '';
  if (action === 'select') return `Cannot select a plot over a major highway${target}. Pick a land parcel instead.`;
  if (action === 'edit') return `Plots cannot overlap a major highway${target}. Drag the corner back onto buildable land.`;
  return `Plots cannot be drawn over a major highway${target}. Place corners on buildable land instead.`;
}
