import * as ClipperModule from 'clipper-lib';
import type { FeatureCollection, MultiPolygon as GeoMultiPolygon } from 'geojson';
import { HIGH_RISE_M, requiredLandOpenPct, sideGap, slopeRoad } from './envelope.ts';
import type { Side, SideRoad } from './envelope.ts';
import type { XY } from './extent.ts';
import {
  bounds, dot, length, polygonArea, signedArea, subtract, toLngLat,
} from './geometry.ts';
import type { Polygon } from './geometry.ts';
import type {
  DesignArchetype, DesignCheck, DesignMetrics, FloorRole, GeneratedDesign, GeneratedFloor,
  GenerateOptions, GenerativeGoal, PlanPreview, ProgramSummary, SectionBar,
} from './generativeTypes.ts';
import { evaluateBuildingControl, evaluateCondition } from './rules.ts';
import type { Outcome, Scenario } from './rules.ts';

const C = (ClipperModule as unknown as { default?: typeof ClipperModule }).default ?? ClipperModule;
const S = 1000; // Clipper integer precision: 1 mm.
type Paths = ClipperModule.Paths;

export const ROLE_COLORS: Record<FloorRole, string> = {
  lobby: '#c98a5b',
  podium: '#6d838f',
  amenity: '#2e9468',
  tower: '#167b87',
  crown: '#3b505c',
};

const TOWER_ALT_COLOR = '#1d8b96';

export const ROLE_LABELS: Record<FloorRole, string> = {
  lobby: 'Lobby / Retail',
  podium: 'Podium / Parking',
  amenity: 'Amenity / Sky Deck',
  tower: 'Typical Floors',
  crown: 'Penthouse / Crown',
};

const toPoint = ([x, y]: XY) => ({ X: Math.round(x * S), Y: Math.round(y * S) });
const toPath = (ring: XY[]) => ring.slice(0, -1).map(toPoint);
const fromPath = (path: ClipperModule.Path): XY[] => {
  const ring = path.map(({ X, Y }) => [X / S, Y / S] as XY);
  return [...ring, ring[0]];
};

function exPolysToPolys(tree: ClipperModule.PolyTree, minAreaM2 = 1): Polygon[] {
  const minScaled = minAreaM2 * S * S;
  return C.JS.PolyTreeToExPolygons(tree)
    .filter(({ outer }) => Math.abs(C.Clipper.Area(outer)) >= minScaled)
    .map(({ outer, holes }) => [
      fromPath(outer),
      ...holes.filter(h => Math.abs(C.Clipper.Area(h)) >= 0.5 * S * S).map(fromPath),
    ]);
}

function polysArea(polygons: Polygon[]): number {
  return polygons.reduce((sum, poly) => sum + polygonArea(poly), 0);
}

function polysToPaths(polygons: Polygon[]): Paths {
  return polygons.flatMap(poly => poly.map(toPath));
}

function clipPaths(
  subject: Paths,
  clip: Paths,
  op: ClipperModule.ClipType,
  clipFill: ClipperModule.PolyFillType = C.PolyFillType.pftEvenOdd,
): Paths {
  if (!subject.length && op !== C.ClipType.ctUnion) return [];
  const clipper = new C.Clipper();
  if (subject.length) clipper.AddPaths(subject, C.PolyType.ptSubject, true);
  if (clip.length) clipper.AddPaths(clip, C.PolyType.ptClip, true);
  const out: Paths = [];
  clipper.Execute(op, out, C.PolyFillType.pftEvenOdd, clipFill);
  return out;
}

function clipToPolygons(
  subject: Paths,
  clip: Paths,
  op: ClipperModule.ClipType,
  minAreaM2 = 1,
  clipFill: ClipperModule.PolyFillType = C.PolyFillType.pftEvenOdd,
): Polygon[] {
  if (!subject.length && op !== C.ClipType.ctUnion) return [];
  const clipper = new C.Clipper();
  if (subject.length) clipper.AddPaths(subject, C.PolyType.ptSubject, true);
  if (clip.length) clipper.AddPaths(clip, C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  clipper.Execute(op, tree, C.PolyFillType.pftEvenOdd, clipFill);
  return exPolysToPolys(tree, minAreaM2);
}

// Pairwise union of clean per-floor path sets so stacked identical floors never cancel under EvenOdd.
function unionFloorPaths(floorPathList: Paths[]): Paths {
  let acc: Paths = [];
  for (const next of floorPathList) {
    if (!next.length) continue;
    acc = acc.length ? clipPaths(acc, next, C.ClipType.ctUnion, C.PolyFillType.pftEvenOdd) : next;
  }
  return acc;
}

function pathsArea(paths: Paths): number {
  if (!paths.length) return 0;
  return polysArea(clipToPolygons(paths, [], C.ClipType.ctUnion, 0.05));
}

function insetPaths(paths: Paths, deltaM: number): Paths {
  if (deltaM <= 1e-4 || !paths.length) return paths;
  const offset = new C.ClipperOffset(2.5, 0.02 * S);
  offset.AddPaths(paths, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const out: Paths = [];
  offset.Execute(out, -deltaM * S);
  return out;
}

function shrinkToArea(subject: Paths, targetAreaM2: number): Paths {
  const full = pathsArea(subject);
  if (full <= targetAreaM2 || full <= 0.5) return subject;
  if (targetAreaM2 <= 1) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const path of subject) for (const { X, Y } of path) {
    if (X < minX) minX = X;
    if (Y < minY) minY = Y;
    if (X > maxX) maxX = X;
    if (Y > maxY) maxY = Y;
  }
  let lo = 0;
  let hi = Math.max(0.5, Math.min(maxX - minX, maxY - minY) / (2 * S));
  let best = subject;
  let bestDiff = Math.abs(full - targetAreaM2);
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const candidate = insetPaths(subject, mid);
    const area = candidate.length ? pathsArea(candidate) : 0;
    if (area > 0.5) {
      const diff = Math.abs(area - targetAreaM2);
      if (diff < bestDiff) {
        best = candidate;
        bestDiff = diff;
      }
    }
    if (area > targetAreaM2) lo = mid;
    else hi = mid;
  }
  return best;
}

function cutStrips(sides: Side[], gaps: number[], cache: Map<string, Paths>): Paths {
  const cut: Paths = [];
  for (const [i, { a, b }] of sides.entries()) {
    const gap = gaps[i];
    if (gap <= 1e-5) continue;
    const key = `${i}:${gap.toFixed(3)}`;
    let strip = cache.get(key);
    if (!strip) {
      const offset = new C.ClipperOffset(2, 0.02 * S);
      offset.AddPath([toPoint(a), toPoint(b)], C.JoinType.jtRound, C.EndType.etOpenRound);
      strip = [];
      offset.Execute(strip, gap * S);
      cache.set(key, strip);
    }
    cut.push(...strip);
  }
  return cut;
}

// Local road-aligned coordinate frame: u runs along primary road frontage, v points into the plot.
type Frame = {
  origin: XY;
  u: XY;
  v: XY;
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  roadU0: number | null;
  roadU1: number | null;
};

function polygonCentroid(ring: XY[]): XY {
  const pts = ring.slice(0, -1);
  let area2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    const cross = x0 * y1 - x1 * y0;
    area2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(area2) < 1e-6) {
    return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  }
  return [cx / (3 * area2), cy / (3 * area2)];
}

function computeFrame(plot: Polygon, sides: Side[], slope?: SideRoad): Frame {
  const roadSides = sides.filter(s => s.road && (!slope || s.road.id === slope.id));
  const pool = roadSides.length ? roadSides : sides.filter(s => s.road);
  const candidates = pool.length ? pool : sides;
  const best = candidates.reduce((a, b) =>
    length(subtract(b.b, b.a)) > length(subtract(a.b, a.a)) ? b : a,
  );
  const edge = subtract(best.b, best.a);
  const edgeLen = Math.max(1e-6, length(edge));
  let u: XY = [edge[0] / edgeLen, edge[1] / edgeLen];
  let v: XY = [-u[1], u[0]];
  const center = polygonCentroid(plot[0]);
  if (dot(subtract(center, best.a), v) < 0) {
    v = [-v[0], -v[1]];
    u = [-u[0], -u[1]];
  }
  const origin = best.a;
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const pt of plot[0].slice(0, -1)) {
    const rel = subtract(pt, origin);
    const pu = dot(rel, u);
    const pv = dot(rel, v);
    if (pu < uMin) uMin = pu;
    if (pu > uMax) uMax = pu;
    if (pv < vMin) vMin = pv;
    if (pv > vMax) vMax = pv;
  }
  let roadU0: number | null = null;
  let roadU1: number | null = null;
  if (pool.length) {
    const us = pool.flatMap(s => [dot(subtract(s.a, origin), u), dot(subtract(s.b, origin), u)]);
    roadU0 = Math.min(...us);
    roadU1 = Math.max(...us);
  }
  return { origin, u, v, uMin, uMax, vMin, vMax, roadU0, roadU1 };
}

function fromUV(frame: Frame, pu: number, pv: number): XY {
  return [
    frame.origin[0] + frame.u[0] * pu + frame.v[0] * pv,
    frame.origin[1] + frame.u[1] * pu + frame.v[1] * pv,
  ];
}

function toUV(frame: Frame, pt: XY): XY {
  const rel = subtract(pt, frame.origin);
  return [dot(rel, frame.u), dot(rel, frame.v)];
}

function uvRectPath(frame: Frame, u0: number, u1: number, v0: number, v1: number): Paths {
  if (u1 - u0 < 0.5 || v1 - v0 < 0.5) return [];
  const corners: XY[] = [
    fromUV(frame, u0, v0),
    fromUV(frame, u1, v0),
    fromUV(frame, u1, v1),
    fromUV(frame, u0, v1),
  ];
  return [corners.map(toPoint)];
}

function uvBoundsOfPaths(frame: Frame, paths: Paths): [number, number, number, number] | null {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const path of paths) for (const { X, Y } of path) {
    const [pu, pv] = toUV(frame, [X / S, Y / S]);
    if (pu < u0) u0 = pu;
    if (pu > u1) u1 = pu;
    if (pv < v0) v0 = pv;
    if (pv > v1) v1 = pv;
  }
  return Number.isFinite(u0) ? [u0, u1, v0, v1] : null;
}

// Legal envelope helper: caches fixed-side setback base per totalHeight regime (<=9, 9-23, >=23).
type EnvelopeContext = {
  plot: Polygon;
  plotPaths: Paths;
  plotArea: number;
  sides: Side[];
  slope?: SideRoad;
  sloped: boolean[];
  strips: Map<string, Paths>;
  frame: Frame;
};

function legalBasePaths(ctx: EnvelopeContext, totalHeight: number): Paths {
  const fixed = ctx.sides.map((side, i) => ctx.sloped[i] ? 0 : sideGap(side, 3, totalHeight, ctx.slope));
  return clipPaths(ctx.plotPaths, cutStrips(ctx.sides, fixed, ctx.strips), C.ClipType.ctDifference, C.PolyFillType.pftNonZero);
}

function legalFloorPaths(ctx: EnvelopeContext, base: Paths, top: number, totalHeight: number): Paths {
  if (!base.length) return [];
  const gaps = ctx.sides.map((side, i) => ctx.sloped[i] ? sideGap(side, top, totalHeight, ctx.slope) : 0);
  return clipPaths(base, cutStrips(ctx.sides, gaps, ctx.strips), C.ClipType.ctDifference, C.PolyFillType.pftNonZero);
}

// Building-type architectural parameters (grounded in Bangkok practice & primer.html).
type UseProfile = {
  lobbyH: number;
  lowRiseLobbyH: number;
  podiumH: number;
  amenityH: number;
  typicalH: number;
  lowRiseTypicalH: number;
  lowRiseMaxFloors: number;
  highRiseMaxFloors: number;
  allowHighRise: boolean;
  sellableRatio: number;
  unitSizeM2: number | null;
  unitLabel: string;
  typicalLabel: string;
};

function useProfile(buildingType: string): UseProfile {
  switch (buildingType) {
    case 'detached-house':
      return {
        lobbyH: 3.2, lowRiseLobbyH: 3.2, podiumH: 3.0, amenityH: 3.0, typicalH: 3.0, lowRiseTypicalH: 3.0,
        lowRiseMaxFloors: 3, highRiseMaxFloors: 4, allowHighRise: false,
        sellableRatio: 0.85, unitSizeM2: 240, unitLabel: 'Residences', typicalLabel: 'Living Floors',
      };
    case 'row-house':
      return {
        lobbyH: 3.4, lowRiseLobbyH: 3.2, podiumH: 3.0, amenityH: 3.0, typicalH: 3.0, lowRiseTypicalH: 3.0,
        lowRiseMaxFloors: 4, highRiseMaxFloors: 5, allowHighRise: false,
        sellableRatio: 0.82, unitSizeM2: 140, unitLabel: 'Townhomes', typicalLabel: 'Townhome Floors',
      };
    case 'condo':
      return {
        lobbyH: 4.2, lowRiseLobbyH: 3.2, podiumH: 3.0, amenityH: 3.6, typicalH: 3.0, lowRiseTypicalH: 2.8,
        lowRiseMaxFloors: 8, highRiseMaxFloors: 42, allowHighRise: true,
        sellableRatio: 0.62, unitSizeM2: 42, unitLabel: 'Est. units', typicalLabel: 'Residential Tower',
      };
    case 'hotel':
      return {
        lobbyH: 4.5, lowRiseLobbyH: 3.6, podiumH: 3.2, amenityH: 3.8, typicalH: 3.1, lowRiseTypicalH: 3.0,
        lowRiseMaxFloors: 7, highRiseMaxFloors: 40, allowHighRise: true,
        sellableRatio: 0.68, unitSizeM2: 36, unitLabel: 'Est. keys', typicalLabel: 'Guestroom Floors',
      };
    case 'office':
      return {
        lobbyH: 5.0, lowRiseLobbyH: 4.0, podiumH: 3.4, amenityH: 4.0, typicalH: 3.6, lowRiseTypicalH: 3.4,
        lowRiseMaxFloors: 6, highRiseMaxFloors: 42, allowHighRise: true,
        sellableRatio: 0.78, unitSizeM2: null, unitLabel: 'FAR used', typicalLabel: 'Office Floors',
      };
    case 'retail':
      return {
        lobbyH: 4.6, lowRiseLobbyH: 4.2, podiumH: 4.0, amenityH: 3.8, typicalH: 3.8, lowRiseTypicalH: 3.8,
        lowRiseMaxFloors: 5, highRiseMaxFloors: 10, allowHighRise: true,
        sellableRatio: 0.72, unitSizeM2: null, unitLabel: 'FAR used', typicalLabel: 'Retail Floors',
      };
    default: // warehouse, factory
      return {
        lobbyH: 6.0, lowRiseLobbyH: 6.0, podiumH: 5.0, amenityH: 4.0, typicalH: 5.0, lowRiseTypicalH: 5.0,
        lowRiseMaxFloors: 3, highRiseMaxFloors: 3, allowHighRise: false,
        sellableRatio: 0.90, unitSizeM2: null, unitLabel: 'FAR used', typicalLabel: 'Industrial Floors',
      };
  }
}

type FloorSpec = {
  role: FloorRole;
  height: number;
  mask: Paths;
};

function buildMassingFloors(
  ctx: EnvelopeContext,
  specs: FloorSpec[],
  maxFarArea: number | null,
  minPieceAreaM2: number,
): GeneratedFloor[] {
  if (!specs.length) return [];
  const totalHeight = specs.reduce((s, f) => s + f.height, 0);
  const baseLegal = legalBasePaths(ctx, totalHeight);
  if (!baseLegal.length) return [];

  const floors: GeneratedFloor[] = [];
  let elevation = 0;
  let runningGfa = 0;
  let towerIndex = 0;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const base = elevation;
    const top = elevation + spec.height;
    const legalAtTop = legalFloorPaths(ctx, baseLegal, top, totalHeight);
    let shapePaths = spec.mask.length
      ? clipPaths(legalAtTop, spec.mask, C.ClipType.ctIntersection)
      : legalAtTop;

    // If adding this full floor would exceed the FAR budget, stop or slim the top floor cleanly.
    let polygons = clipToPolygons(shapePaths, [], C.ClipType.ctUnion, minPieceAreaM2);
    let area = polysArea(polygons);
    if (area < minPieceAreaM2) break;

    if (maxFarArea !== null && runningGfa + area > maxFarArea + 0.5) {
      const remaining = maxFarArea - runningGfa;
      if (floors.length >= 1 && remaining < Math.max(minPieceAreaM2, area * 0.35)) break;
      if (remaining >= minPieceAreaM2) {
        shapePaths = shrinkToArea(shapePaths, remaining);
        polygons = clipToPolygons(shapePaths, [], C.ClipType.ctUnion, minPieceAreaM2);
        area = polysArea(polygons);
        if (area < minPieceAreaM2) break;
      } else {
        break;
      }
    }

    const color = spec.role === 'tower'
      ? (towerIndex++ % 2 === 0 ? ROLE_COLORS.tower : TOWER_ALT_COLOR)
      : ROLE_COLORS[spec.role];

    floors.push({
      level: floors.length + 1,
      base,
      top,
      height: spec.height,
      role: spec.role,
      color,
      area,
      polygons,
    });
    runningGfa += area;
    elevation = top;
  }

  // Re-verify if actual stopped height dropped across the 23 m threshold: no violation occurs because
  // >= 23 m setbacks are strictly larger (more conservative) than < 23 m setbacks!
  return floors;
}

// Compute safe max ground footprint area so open ground passes both land rule and OSR.
function targetGroundCap(
  plotArea: number,
  buildingType: string,
  expectedHeight: number,
  expectedFloors: number,
  osrPct: number | null,
  goal: GenerativeGoal,
): number {
  const landOpen = requiredLandOpenPct(buildingType, expectedHeight);
  const desiredOpenPct = goal === 'green' ? Math.max(landOpen + 16, 46) : landOpen + 1.5;
  const capByLand = plotArea * (1 - desiredOpenPct / 100);
  const capByOsr = osrPct !== null
    ? plotArea / (1 + ((osrPct / 100) * Math.max(1, expectedFloors)) * 1.03)
    : Infinity;
  return Math.max(10, Math.min(capByLand, capByOsr));
}

function buildPlanPreview(
  ctx: EnvelopeContext,
  buildablePolys: Polygon[],
  footprintPolys: Polygon[],
  towerPolys: Polygon[],
): PlanPreview {
  const W = 120, H = 90, PAD = 9;
  const f = ctx.frame;
  const spanU = Math.max(1, f.uMax - f.uMin);
  const spanV = Math.max(1, f.vMax - f.vMin);
  const scale = Math.min((W - 2 * PAD) / spanU, (H - 2 * PAD - 4) / spanV);
  const ox = (W - spanU * scale) / 2;
  const oy = (H - spanV * scale) / 2 - 2;

  const proj = (pt: XY): [number, number] => {
    const [pu, pv] = toUV(f, pt);
    const x = ox + (pu - f.uMin) * scale;
    const y = H - oy - (pv - f.vMin) * scale;
    return [x, y];
  };

  const polyToD = (poly: Polygon) => poly.map(ring => {
    const pts = ring.slice(0, -1).map(proj);
    if (pts.length < 3) return '';
    return `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
  }).join('');

  const roadSegment: [number, number, number, number] | null = f.roadU0 !== null && f.roadU1 !== null
    ? [
      Math.max(4, ox + (f.roadU0 - f.uMin) * scale),
      Math.min(H - 3, H - oy + 3),
      Math.min(W - 4, ox + (f.roadU1 - f.uMin) * scale),
      Math.min(H - 3, H - oy + 3),
    ]
    : null;

  return {
    viewBox: `0 0 ${W} ${H}`,
    plotPath: polyToD(ctx.plot),
    buildablePath: buildablePolys.map(polyToD).join(''),
    footprintPaths: footprintPolys.map(polyToD).filter(Boolean),
    towerPaths: towerPolys.map(polyToD).filter(Boolean),
    roadSegment,
  };
}

function buildSectionBars(ctx: EnvelopeContext, floors: GeneratedFloor[]): SectionBar[] {
  const f = ctx.frame;
  const spanV = Math.max(1, f.vMax - f.vMin);
  const bars: SectionBar[] = [];
  for (const floor of floors) {
    if (!floor.polygons.length) continue;
    // Emit one section bar per disconnected building piece (so Twin Towers & Courtyard show gaps!).
    for (const poly of floor.polygons) {
      let v0 = Infinity, v1 = -Infinity;
      for (const pt of poly[0].slice(0, -1)) {
        const [, pv] = toUV(f, pt);
        if (pv < v0) v0 = pv;
        if (pv > v1) v1 = pv;
      }
      if (Number.isFinite(v0) && v1 > v0 + 0.3) {
        bars.push({
          level: floor.level,
          x0: Math.max(0, Math.min(1, (v0 - f.vMin) / spanV)),
          x1: Math.max(0, Math.min(1, (v1 - f.vMin) / spanV)),
          base: floor.base,
          top: floor.top,
          role: floor.role,
          color: floor.color,
        });
      }
    }
  }
  return bars;
}

function finalizeDesign(
  ctx: EnvelopeContext,
  options: GenerateOptions,
  profile: UseProfile,
  archetype: DesignArchetype,
  name: string,
  tagline: string,
  highlights: string[],
  floors: GeneratedFloor[],
  maxFarArea: number | null,
  farMax: number | null,
  osrPct: number | null,
  maxOverlayHeightM: number | null,
): GeneratedDesign | null {
  if (!floors.length) return null;

  const gfaM2 = floors.reduce((sum, f) => sum + f.area, 0);
  if (gfaM2 < 10) return null;
  const heightM = floors[floors.length - 1].top;

  // Ground shadow = exact pairwise union of all floor polygons so open ground never counts under overhangs.
  const footprintPaths = unionFloorPaths(floors.map(f => polysToPaths(f.polygons)));
  const footprintPolygons = clipToPolygons(footprintPaths, [], C.ClipType.ctUnion, 0.5);
  const footprintM2 = Math.min(ctx.plotArea, polysArea(footprintPolygons));
  const openGroundPolygons = clipToPolygons(ctx.plotPaths, footprintPaths, C.ClipType.ctDifference, 0.5);
  const openGroundM2 = Math.max(0, ctx.plotArea - footprintM2);
  const openGroundPct = ctx.plotArea > 0 ? (openGroundM2 / ctx.plotArea) * 100 : 0;

  // Program mix breakdown
  const progMap = new Map<FloorRole, ProgramSummary>();
  for (const floor of floors) {
    const existing = progMap.get(floor.role);
    if (existing) {
      existing.floors += 1;
      existing.areaM2 += floor.area;
    } else {
      const label = floor.role === 'tower' ? profile.typicalLabel : ROLE_LABELS[floor.role];
      progMap.set(floor.role, {
        role: floor.role,
        label,
        color: ROLE_COLORS[floor.role],
        floors: 1,
        areaM2: floor.area,
      });
    }
  }
  const roleOrder: FloorRole[] = ['lobby', 'podium', 'amenity', 'tower', 'crown'];
  const programs = roleOrder.flatMap(r => progMap.has(r) ? [progMap.get(r)!] : []);

  // Developer feasibility metrics
  const podiumArea = progMap.get('podium')?.areaM2 ?? 0;
  const amenityArea = progMap.get('amenity')?.areaM2 ?? 0;
  const netProgramArea = Math.max(0, gfaM2 - podiumArea - amenityArea * 0.5);
  const sellableAreaM2 = netProgramArea * profile.sellableRatio;
  const estimatedUnits = profile.unitSizeM2 !== null
    ? Math.max(1, Math.round(sellableAreaM2 / profile.unitSizeM2))
    : null;
  const parkingSpaces = gfaM2 > 2000
    ? Math.max(Math.ceil(gfaM2 / 120), estimatedUnits ? Math.ceil(estimatedUnits * 0.65) : 0)
    : Math.max(2, Math.ceil(gfaM2 / 160));
  const isResOrHotel = options.buildingType === 'condo' || options.buildingType === 'hotel';
  const eiaRequired = isResOrHotel && (gfaM2 >= 4000 || (estimatedUnits ?? 0) >= 80);
  const eiaReason = eiaRequired
    ? (estimatedUnits && estimatedUnits >= 80 && gfaM2 >= 4000
      ? `${estimatedUnits} est. units (≥ 80) and ${Math.round(gfaM2).toLocaleString('en')} m² (≥ 4,000 m²)`
      : estimatedUnits && estimatedUnits >= 80
        ? `${estimatedUnits} est. units (≥ 80 unit threshold)`
        : `${Math.round(gfaM2).toLocaleString('en')} m² floor area (≥ 4,000 m² threshold)`)
    : null;

  const farUsed = ctx.plotArea > 0 ? gfaM2 / ctx.plotArea : 0;
  const farUtilizationPct = maxFarArea && maxFarArea > 0 ? (gfaM2 / maxFarArea) * 100 : null;

  const metrics: DesignMetrics = {
    floors: floors.length,
    heightM,
    gfaM2,
    footprintM2,
    openGroundM2,
    openGroundPct,
    farUsed,
    farMax,
    farUtilizationPct,
    sellableAreaM2,
    sellableRatio: profile.sellableRatio,
    estimatedUnits,
    unitLabel: profile.unitLabel,
    parkingSpaces,
    eiaRequired,
    eiaReason,
  };

  // Compliance evaluation
  const checks: DesignCheck[] = [];
  const shares = options.inspection.zoning.find(s => s.plan === options.activePlan) ?? options.inspection.zoning[0];
  const mainZone = shares?.rows.reduce((a, b) => (b.share > a.share ? b : a), shares.rows[0]);
  const useRule = mainZone?.rule?.uses?.find(u => u.buildingType === options.buildingType);
  const primaryRoad = options.inspection.roads[0];
  const accessRoadWidth = options.roadWidth !== null && ctx.slope?.width != null
    ? Math.max(options.roadWidth, ctx.slope.width)
    : (options.roadWidth ?? ctx.slope?.width ?? null);
  const scenario: Scenario = {
    width: accessRoadWidth,
    floorArea: gfaM2,
    height: heightM,
    stationDistance: options.inspection.station?.distance ?? null,
    frontage: primaryRoad?.frontage ?? null,
    setback: null,
    distanceToOppositeRoadBoundary: null,
  };

  // 1. Building use
  const useOutcome: Outcome = useRule?.status === 'prohibited' ? 'fail'
    : useRule?.status === 'allowed' ? 'pass' : 'unknown';
  checks.push({
    label: 'Zoning use',
    detail: useRule ? `${options.buildingType} is ${useRule.status}` : 'Verify zoning use',
    outcome: useOutcome,
  });

  // 2. FAR
  if (maxFarArea !== null) {
    const ok = gfaM2 <= maxFarArea + 1;
    checks.push({
      label: 'FAR budget',
      detail: `${Math.round(gfaM2).toLocaleString('en')} / ${Math.round(maxFarArea).toLocaleString('en')} m²`,
      outcome: ok ? 'pass' : 'fail',
    });
  }

  // 3. OSR
  if (osrPct !== null) {
    const osrReq = (osrPct / 100) * gfaM2;
    const ok = openGroundM2 + 0.5 >= osrReq;
    checks.push({
      label: `OSR ${osrPct}%`,
      detail: `${Math.round(openGroundM2)} m² open vs ≥ ${Math.round(osrReq)} m²`,
      outcome: ok ? 'pass' : 'fail',
    });
  }

  // 4. Land open-space rule (30% / 10%)
  const landPct = requiredLandOpenPct(options.buildingType, heightM);
  const landReq = (landPct / 100) * ctx.plotArea;
  checks.push({
    label: `${landPct}% open land`,
    detail: `${Math.round(openGroundM2)} m² open vs ≥ ${Math.round(landReq)} m²`,
    outcome: openGroundM2 + 0.5 >= landReq ? 'pass' : 'fail',
  });

  // 5. High-rise / extra-large road width & frontage (MR 33 / MR 50; corner plots use widest attached road)
  const isHighOrExtraLarge = heightM >= HIGH_RISE_M || gfaM2 >= 10000;
  if (isHighOrExtraLarge) {
    const minRoad = gfaM2 > 30000 ? 18 : 10;
    const roadOut: Outcome = accessRoadWidth === null ? 'unknown' : accessRoadWidth >= minRoad ? 'pass' : 'fail';
    checks.push({
      label: `Road ≥ ${minRoad} m`,
      detail: accessRoadWidth === null ? 'Enter road width in step 1' : `${accessRoadWidth.toFixed(1)} m road for high-rise/extra-large`,
      outcome: roadOut,
    });
    if (primaryRoad) {
      checks.push({
        label: 'Frontage ≥ 12 m',
        detail: `${primaryRoad.frontage.toFixed(1)} m frontage`,
        outcome: primaryRoad.frontage >= 12 ? 'pass' : 'fail',
      });
    }
  } else {
    checks.push({
      label: 'Under 23 m',
      detail: `${heightM.toFixed(1)} m avoids high-rise rules`,
      outcome: 'pass',
    });
  }

  // 6. Height overlay limit
  if (maxOverlayHeightM !== null) {
    checks.push({
      label: `Overlay ≤ ${maxOverlayHeightM} m`,
      detail: `${heightM.toFixed(1)} m vs ${maxOverlayHeightM} m overlay cap`,
      outcome: heightM <= maxOverlayHeightM + 0.05 ? 'pass' : 'fail',
    });
  }

  // 7. Zone use conditions & building control rules
  const condFail = useRule?.conditions?.some(c => evaluateCondition(c, scenario).some(r => r.outcome === 'fail')) ?? false;
  if (condFail) {
    checks.push({
      label: 'Zone condition',
      detail: 'Fails a zoning road-width or size condition (see step 3)',
      outcome: 'fail',
    });
  }
  const bcFail = options.rules.buildingControl.some(rule => {
    const res = evaluateBuildingControl(rule, scenario, options.buildingType);
    return res && res.applies !== 'no' && res.requirements.some(r => r.outcome === 'fail');
  });
  if (bcFail && !checks.some(c => c.outcome === 'fail')) {
    checks.push({
      label: 'Building control',
      detail: 'Fails a ministerial regulation threshold (see step 3)',
      outcome: 'fail',
    });
  }

  const hasFail = checks.some(c => c.outcome === 'fail');
  const hasReview = checks.some(c => c.outcome === 'unknown');
  const status: 'pass' | 'review' | 'fail' = hasFail ? 'fail' : hasReview ? 'review' : 'pass';

  // Goal-aligned ranking score
  const farScore = farUtilizationPct !== null ? Math.min(100, farUtilizationPct) : Math.min(100, farUsed * 14);
  const openScore = Math.min(100, openGroundPct * 1.6);
  const sub23Bonus = heightM < HIGH_RISE_M ? 30 : 0;
  let score = status === 'pass' ? 1000 : status === 'review' ? 500 : 0;
  if (options.goal === 'max-far') score += farScore * 2.2 + openScore * 0.2;
  else if (options.goal === 'low-rise') score += sub23Bonus * 3 + farScore * 1.1 + openScore * 0.4;
  else if (options.goal === 'green') score += openScore * 2.0 + farScore * 0.7;
  else score += farScore * 1.2 + openScore * 0.6 + (archetype === 'podium-tower' || archetype === 'lowrise-boutique' ? 12 : 0);

  // Plan preview + Section bars
  const buildablePolys = clipToPolygons(
    legalFloorPaths(ctx, legalBasePaths(ctx, heightM), floors[0].top, heightM),
    [], C.ClipType.ctUnion, 0.5,
  );
  const upperTower = floors.filter(f => f.role === 'tower' || f.role === 'crown').at(-1) ?? floors[floors.length - 1];
  const planPreview = buildPlanPreview(ctx, buildablePolys, footprintPolygons, upperTower.polygons);
  const sectionBars = buildSectionBars(ctx, floors);

  return {
    id: archetype,
    archetype,
    name,
    tagline,
    highlights,
    floors,
    footprintPolygons,
    openGroundPolygons,
    programs,
    metrics,
    compliance: { status, checks, score },
    planPreview,
    sectionBars,
  };
}

export function generateDesigns(options: GenerateOptions): GeneratedDesign[] {
  const { plot, sides, inspection, rules, activePlan, buildingType, roadWidth, farBonusPct, goal, variation } = options;
  const plotArea = polygonArea(plot);
  if (plotArea < 20) return [];

  const slope = slopeRoad(sides);
  const ctx: EnvelopeContext = {
    plot,
    plotPaths: plot.map(toPath),
    plotArea,
    sides,
    slope,
    sloped: sides.map(s => !!slope && s.road?.id === slope.id),
    strips: new Map(),
    frame: computeFrame(plot, sides, slope),
  };

  const shares = inspection.zoning.find(s => s.plan === activePlan) ?? inspection.zoning[0];
  const mainZone = shares?.rows.reduce((a, b) => (b.share > a.share ? b : a), shares.rows[0]);
  const baseMaxArea = shares?.rows.length && shares.rows.every(r => r.floorArea !== null)
    ? shares.rows.reduce((sum, r) => sum + r.floorArea!, 0) : null;
  const maxFarArea = baseMaxArea !== null ? baseMaxArea * (1 + farBonusPct / 100) : null;
  const farMax = mainZone?.far != null ? mainZone.far * (1 + farBonusPct / 100) : null;
  const osrPct = mainZone?.osr ?? null;

  // Check numeric height-control overlay limits
  const overlayLimits = inspection.height
    .map(ov => rules.overlays.heightControl?.find(item => ov.urls.includes(item.pdfUrl))?.maxHeightM)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const maxOverlayHeightM = overlayLimits.length ? Math.min(...overlayLimits) : null;

  const profile = useProfile(buildingType);
  const minPieceAreaM2 = plotArea < 200 ? 4 : 18;
  const capHeight = (desired: number) => maxOverlayHeightM !== null ? Math.min(desired, maxOverlayHeightM) : desired;
  const vShift = ((variation % 3) - 1) * 0.14; // -0.14, 0, +0.14 along uAxis

  const results: GeneratedDesign[] = [];

  // ─── 1. LOW-RISE BOUTIQUE (strictly < 23 m) ─────────────────────────────────
  {
    const maxH = capHeight(HIGH_RISE_M - 0.1);
    const maxF = Math.min(
      profile.lowRiseMaxFloors,
      Math.max(1, 1 + Math.floor((maxH - profile.lowRiseLobbyH + 1e-6) / profile.lowRiseTypicalH)),
    );
    const estH = profile.lowRiseLobbyH + (maxF - 1) * profile.lowRiseTypicalH;
    const baseLegal = legalBasePaths(ctx, estH);
    const groundLegal = legalFloorPaths(ctx, baseLegal, profile.lowRiseLobbyH, estH);
    if (groundLegal.length) {
      const groundCap = targetGroundCap(plotArea, buildingType, estH, maxF, osrPct, goal);
      let mask = shrinkToArea(groundLegal, groundCap);
      // Slight variation trim on front/rear for architectural articulation
      const uv = uvBoundsOfPaths(ctx.frame, mask);
      if (uv && variation > 0 && uv[3] - uv[2] > 14) {
        const trim = (variation % 3) * 1.2;
        mask = clipPaths(mask, uvRectPath(ctx.frame, uv[0] - 1, uv[1] + 1, uv[2] + trim, uv[3] + 1), C.ClipType.ctIntersection);
      }
      const specs: FloorSpec[] = Array.from({ length: maxF }, (_, i) => ({
        role: i === 0 ? 'lobby' : 'tower',
        height: i === 0 ? profile.lowRiseLobbyH : profile.lowRiseTypicalH,
        mask,
      }));
      // On roads < 10 m wide, keep the low-rise boutique under the 10,000 m² extra-large threshold too
      // so it remains fully compliant without requiring a ≥ 10 m road.
      const accessW = roadWidth !== null && slope?.width != null ? Math.max(roadWidth, slope.width) : (roadWidth ?? slope?.width ?? null);
      const narrowCap = accessW !== null && accessW < 10 ? 9900 : null;
      const effectiveLowRiseCap = narrowCap !== null && maxFarArea !== null
        ? Math.min(maxFarArea, narrowCap)
        : (narrowCap ?? maxFarArea);
      const floors = buildMassingFloors(ctx, specs, effectiveLowRiseCap, minPieceAreaM2);
      const label = buildingType === 'detached-house' ? 'Garden Villa'
        : buildingType === 'row-house' ? 'Boutique Townhomes'
          : buildingType === 'office' ? 'Low-Rise Office'
            : `Low-Rise ${floors.length}F Boutique`;
      const design = finalizeDesign(
        ctx, options, profile, 'lowrise-boutique', label,
        'Stays under the 23 m high-rise threshold to avoid 6 m setbacks and fire-loop overhead.',
        ['Under 23 m limit', 'No 10 m road hurdle'],
        floors, maxFarArea, farMax, osrPct, maxOverlayHeightM,
      );
      if (design) results.push(design);
    }
  }

  // ─── 2. PODIUM + SLIM TOWER (High-Density Urban Landmark) ───────────────────
  {
    const tryHighRise = profile.allowHighRise && goal !== 'low-rise' && (maxOverlayHeightM === null || maxOverlayHeightM >= HIGH_RISE_M);
    const probeHeight = tryHighRise ? capHeight(60) : capHeight(HIGH_RISE_M - 0.2);
    const hrBase = legalBasePaths(ctx, probeHeight);
    const hrGround = legalFloorPaths(ctx, hrBase, profile.lobbyH, probeHeight);
    const hrArea = pathsArea(hrGround);
    const useHighRise = tryHighRise && hrArea >= 75;

    const targetBase = useHighRise ? hrBase : legalBasePaths(ctx, capHeight(HIGH_RISE_M - 0.2));
    const targetGround = useHighRise ? hrGround : legalFloorPaths(ctx, targetBase, profile.lobbyH, capHeight(HIGH_RISE_M - 0.2));
    const uv = uvBoundsOfPaths(ctx.frame, targetGround);

    if (uv && pathsArea(targetGround) >= 35) {
      const spanU = uv[1] - uv[0];
      const spanV = uv[3] - uv[2];
      const podiumFloors = useHighRise ? (2 + (variation % 3)) : 1; // 2, 3, or 4 parking/retail podium floors
      const maxTowerFloors = useHighRise ? profile.highRiseMaxFloors - podiumFloors - 2 : Math.max(2, profile.lowRiseMaxFloors - 2);
      const capH = useHighRise ? capHeight(profile.lobbyH + podiumFloors * profile.podiumH + profile.amenityH + maxTowerFloors * profile.typicalH) : capHeight(HIGH_RISE_M - 0.2);

      // Podium footprint respects open-ground rules (leaves landscaped front/perimeter open ground)
      const estTotalFloors = useHighRise ? Math.min(24, podiumFloors + 12) : profile.lowRiseMaxFloors;
      const podiumCap = targetGroundCap(plotArea, buildingType, capH, estTotalFloors, osrPct, goal);
      const podiumMask = shrinkToArea(targetGround, podiumCap);

      // Slender oriented tower centered on the podium's meaty centroid (slightly rear-biased to clear 2:1 slope)
      const podiumPolys = clipToPolygons(podiumMask, [], C.ClipType.ctUnion, 1);
      const mainPodium = podiumPolys.reduce((a, b) => polygonArea(b) > polygonArea(a) ? b : a, podiumPolys[0]);
      const [podCenterU, podCenterV] = mainPodium ? toUV(ctx.frame, polygonCentroid(mainPodium[0])) : [(uv[0] + uv[1]) / 2, (uv[2] + uv[3]) / 2];
      const desiredTowerDepth = Math.min(spanV * 0.72, Math.max(12, goal === 'green' ? 14 : Math.min(22, spanV * 0.45)));
      const desiredTowerWidth = Math.min(spanU * (goal === 'max-far' ? 0.78 : 0.65), Math.max(14, spanU * 0.58));
      const centerU = podCenterU + vShift * spanU;
      const tu0 = Math.max(uv[0], Math.min(uv[1] - desiredTowerWidth, centerU - desiredTowerWidth / 2));
      const tu1 = tu0 + desiredTowerWidth;
      const centerV = Math.min(uv[3] - desiredTowerDepth / 2, Math.max(uv[2] + desiredTowerDepth / 2, podCenterV + spanV * 0.08));
      const tv0 = Math.max(uv[2], centerV - desiredTowerDepth / 2);
      const tv1 = Math.min(uv[3], tv0 + desiredTowerDepth);
      let towerMask = clipPaths(podiumMask, uvRectPath(ctx.frame, tu0, tu1, tv0, tv1), C.ClipType.ctIntersection);
      if (pathsArea(towerMask) < Math.max(55, pathsArea(podiumMask) * 0.22)) {
        towerMask = shrinkToArea(podiumMask, pathsArea(podiumMask) * 0.48);
      }

      // Amenity sky-deck sits slightly inset from podium
      const amenityMask = shrinkToArea(podiumMask, pathsArea(podiumMask) * 0.86);

      const specs: FloorSpec[] = [
        { role: 'lobby', height: profile.lobbyH, mask: podiumMask },
        ...Array.from({ length: podiumFloors }, () => ({ role: 'podium' as const, height: profile.podiumH, mask: podiumMask })),
        { role: 'amenity', height: profile.amenityH, mask: amenityMask },
      ];
      let currentH = specs.reduce((s, f) => s + f.height, 0);
      const towerFloorH = useHighRise ? profile.typicalH : profile.lowRiseTypicalH;
      for (let t = 0; t < maxTowerFloors; t++) {
        if (currentH + towerFloorH > capH + 0.05) break;
        specs.push({ role: 'tower', height: towerFloorH, mask: towerMask });
        currentH += towerFloorH;
      }

      const floors = buildMassingFloors(ctx, specs, maxFarArea, Math.max(minPieceAreaM2, useHighRise ? 45 : 15));
      if (floors.length >= 3) {
        const isTower = floors[floors.length - 1].top >= HIGH_RISE_M;
        const design = finalizeDesign(
          ctx, options, profile, 'podium-tower',
          isTower ? 'Podium + Slim Tower' : 'Podium + Setback Loft',
          isTower
            ? 'Wide parking/retail podium topped by an amenity sky-deck and daylight-proportioned tower.'
            : 'Stepped base podium with a setback upper residential volume under 23 m.',
          isTower
            ? [`${podiumFloors}F podium + sky deck`, 'Rear-set tower clears 2:1 slope']
            : ['Stepped massing', 'Planted mid-level deck'],
          floors, maxFarArea, farMax, osrPct, maxOverlayHeightM,
        );
        if (design) results.push(design);
      }
    }
  }

  // ─── 3. DAYLIGHT COURTYARD (Perimeter / U-Wing around Open Garden) ─────────
  {
    const allowMidHigh = profile.allowHighRise && goal !== 'low-rise' && (roadWidth === null || roadWidth >= 10)
      && plotArea >= 1000 && (maxOverlayHeightM === null || maxOverlayHeightM >= 32);
    const maxF = allowMidHigh ? 10 : Math.min(profile.lowRiseMaxFloors, 7);
    const floorH = allowMidHigh ? profile.typicalH : profile.lowRiseTypicalH;
    const estH = capHeight(profile.lobbyH + (maxF - 1) * floorH);
    const baseLegal = legalBasePaths(ctx, estH);
    const groundLegal = legalFloorPaths(ctx, baseLegal, profile.lobbyH, estH);
    const uv = uvBoundsOfPaths(ctx.frame, groundLegal);

    if (uv && pathsArea(groundLegal) >= 55) {
      const spanU = uv[1] - uv[0];
      const spanV = uv[3] - uv[2];
      // Carve an open-to-sky inner courtyard (or U-shaped front/rear court on shallower plots)
      const courtFrac = goal === 'green' ? 0.44 : 0.34;
      const courtW = Math.max(4.5, spanU * courtFrac);
      const courtD = Math.max(4.5, spanV * courtFrac);
      const cuCenter = (uv[0] + uv[1]) / 2 + vShift * spanU * 0.5;
      const cu0 = cuCenter - courtW / 2;
      const cu1 = cuCenter + courtW / 2;
      // On deep plots (> 24 m buildable), enclose central court; on shallower plots, open U-court to rear/front
      const central = spanV >= 24 && variation % 2 === 0;
      const cv0 = central ? (uv[2] + uv[3]) / 2 - courtD / 2 : uv[3] - courtD;
      const cv1 = central ? (uv[2] + uv[3]) / 2 + courtD / 2 : uv[3] + 2;
      const courtRect = uvRectPath(ctx.frame, cu0, cu1, cv0, cv1);
      let ringMask = clipPaths(groundLegal, courtRect, C.ClipType.ctDifference);
      if (pathsArea(ringMask) < 30) {
        ringMask = shrinkToArea(groundLegal, pathsArea(groundLegal) * 0.65);
      }
      // Ensure open-ground compliance
      const cap = targetGroundCap(plotArea, buildingType, estH, maxF, osrPct, goal);
      if (pathsArea(ringMask) > cap) ringMask = shrinkToArea(ringMask, cap);

      const specs: FloorSpec[] = [];
      let h = 0;
      for (let i = 0; i < maxF; i++) {
        const fh = i === 0 ? profile.lobbyH : floorH;
        if (h + fh > estH + 0.05) break;
        specs.push({ role: i === 0 ? 'lobby' : 'tower', height: fh, mask: ringMask });
        h += fh;
      }
      const floors = buildMassingFloors(ctx, specs, maxFarArea, minPieceAreaM2);
      const design = finalizeDesign(
        ctx, options, profile, 'courtyard-block', 'Daylight Courtyard',
        central
          ? 'Perimeter block wrapped around an open-to-sky landscaped central garden court.'
          : 'U-shaped daylight wings framing a landscaped breeze court for cross-ventilation.',
        ['Cross-ventilated wings', 'Landscaped garden court'],
        floors, maxFarArea, farMax, osrPct, maxOverlayHeightM,
      );
      if (design) results.push(design);
    }
  }

  // ─── 4. TWIN TOWERS / SPLIT WINGS (Ideal for Combined & Wide Sites) ─────────
  {
    const tryHigh = profile.allowHighRise && goal !== 'low-rise' && plotArea >= 950
      && (maxOverlayHeightM === null || maxOverlayHeightM >= 32);
    const probeH = tryHigh ? capHeight(48) : capHeight(HIGH_RISE_M - 0.2);
    const probeBase = legalBasePaths(ctx, probeH);
    const probeGround = legalFloorPaths(ctx, probeBase, profile.lobbyH, probeH);
    const useHigh = tryHigh && pathsArea(probeGround) >= 240;

    const estH = useHigh ? probeH : capHeight(HIGH_RISE_M - 0.2);
    const baseLegal = useHigh ? probeBase : legalBasePaths(ctx, estH);
    const groundLegal = useHigh ? probeGround : legalFloorPaths(ctx, baseLegal, profile.lobbyH, estH);
    const uv = uvBoundsOfPaths(ctx.frame, groundLegal);

    if (uv && pathsArea(groundLegal) >= 70) {
      const spanU = uv[1] - uv[0];
      const spanV = uv[3] - uv[2];
      const splitAlongU = (spanU >= spanV * 0.9 && variation % 2 === 0) || spanV < 18;
      const gap = Math.min(9, Math.max(5.5, (splitAlongU ? spanU : spanV) * 0.18));
      const midU = (uv[0] + uv[1]) / 2 + vShift * spanU * 0.35;
      const midV = (uv[2] + uv[3]) / 2;

      const cutCorridor = splitAlongU
        ? uvRectPath(ctx.frame, midU - gap / 2, midU + gap / 2, uv[2] - 2, uv[3] + 2)
        : uvRectPath(ctx.frame, uv[0] - 2, uv[1] + 2, midV - gap / 2, midV + gap / 2);

      let splitMask = clipPaths(groundLegal, cutCorridor, C.ClipType.ctDifference);
      const splitPolys = clipToPolygons(splitMask, [], C.ClipType.ctUnion, minPieceAreaM2);

      if (splitPolys.length >= 2) {
        const cap = targetGroundCap(plotArea, buildingType, estH, useHigh ? 16 : 7, osrPct, goal);
        if (pathsArea(splitMask) > cap) splitMask = shrinkToArea(splitMask, cap);

        const sharedPodium = useHigh && variation % 2 === 1;
        const podiumMask = sharedPodium ? shrinkToArea(groundLegal, cap) : splitMask;
        const specs: FloorSpec[] = [];
        let h = 0;

        if (sharedPodium) {
          specs.push({ role: 'lobby', height: profile.lobbyH, mask: podiumMask });
          specs.push({ role: 'podium', height: profile.podiumH, mask: podiumMask });
          specs.push({ role: 'amenity', height: profile.amenityH, mask: podiumMask });
          h = profile.lobbyH + profile.podiumH + profile.amenityH;
        } else {
          specs.push({ role: 'lobby', height: profile.lobbyH, mask: splitMask });
          h = profile.lobbyH;
        }

        const floorH = useHigh ? profile.typicalH : profile.lowRiseTypicalH;
        const maxF = useHigh ? Math.min(28, profile.highRiseMaxFloors) : profile.lowRiseMaxFloors;
        while (specs.length < maxF && h + floorH <= estH + 0.05) {
          specs.push({ role: 'tower', height: floorH, mask: splitMask });
          h += floorH;
        }

        const floors = buildMassingFloors(ctx, specs, maxFarArea, minPieceAreaM2);
        const isTwinHigh = floors.length > 0 && floors[floors.length - 1].top >= HIGH_RISE_M;
        const design = finalizeDesign(
          ctx, options, profile, 'twin-towers',
          isTwinHigh ? 'Twin Towers' : 'Split Garden Wings',
          isTwinHigh
            ? 'Two slender towers separated by a landscaped breeze-way for corner views and privacy.'
            : 'Two separated low-rise wings divided by a central landscaped breeze-way.',
          [`${Math.round(gap)} m breeze corridor`, sharedPodium ? 'Shared garden podium' : 'Dual independent cores'],
          floors, maxFarArea, farMax, osrPct, maxOverlayHeightM,
        );
        if (design) results.push(design);
      }
    }
  }

  // ─── 5. 2:1 STEPPED TERRACE (Slope-Sculpted FAR Maximizer) ──────────────────
  {
    const tryHigh = profile.allowHighRise && goal !== 'low-rise' && (roadWidth === null || roadWidth >= 10)
      && (maxOverlayHeightM === null || maxOverlayHeightM >= 28);
    const probeH = tryHigh ? capHeight(38) : capHeight(HIGH_RISE_M - 0.2);
    const probeBase = legalBasePaths(ctx, probeH);
    const probeGround = legalFloorPaths(ctx, probeBase, profile.lobbyH, probeH);
    const useHigh = tryHigh && pathsArea(probeGround) >= 120;

    const estH = useHigh ? probeH : capHeight(HIGH_RISE_M - 0.2);
    const baseLegal = useHigh ? probeBase : legalBasePaths(ctx, estH);
    const groundLegal = useHigh ? probeGround : legalFloorPaths(ctx, baseLegal, profile.lobbyH, estH);
    const uv = uvBoundsOfPaths(ctx.frame, groundLegal);

    if (uv && pathsArea(groundLegal) >= 40) {
      const spanV = uv[3] - uv[2];
      const maxF = useHigh ? Math.min(14, profile.highRiseMaxFloors) : profile.lowRiseMaxFloors;
      const floorH = useHigh ? profile.typicalH : profile.lowRiseTypicalH;
      const cap = targetGroundCap(plotArea, buildingType, estH, maxF, osrPct, goal);
      const lowerMask = shrinkToArea(groundLegal, cap);
      const midStepV = uv[2] + spanV * 0.22;
      const upperStepV = uv[2] + spanV * 0.44;
      const midMask = clipPaths(lowerMask, uvRectPath(ctx.frame, uv[0] - 2, uv[1] + 2, midStepV, uv[3] + 2), C.ClipType.ctIntersection);
      const upperMask = clipPaths(lowerMask, uvRectPath(ctx.frame, uv[0] - 2, uv[1] + 2, upperStepV, uv[3] + 2), C.ClipType.ctIntersection);

      const specs: FloorSpec[] = [];
      let h = 0;
      const midStart = Math.max(2, Math.floor(maxF * 0.35));
      const upperStart = Math.max(midStart + 2, Math.floor(maxF * 0.7));
      for (let i = 0; i < maxF; i++) {
        const isMidTrans = i === midStart;
        const fh = i === 0 ? profile.lobbyH : isMidTrans ? profile.amenityH : floorH;
        if (h + fh > estH + 0.05) break;
        const role: FloorRole = i === 0 ? 'lobby' : isMidTrans ? 'amenity' : i === maxF - 1 && i >= upperStart ? 'crown' : 'tower';
        const mask = i >= upperStart && pathsArea(upperMask) >= minPieceAreaM2
          ? upperMask
          : i >= midStart && pathsArea(midMask) >= minPieceAreaM2
            ? midMask
            : lowerMask;
        specs.push({ role, height: fh, mask });
        h += fh;
      }

      const floors = buildMassingFloors(ctx, specs, maxFarArea, minPieceAreaM2);
      const design = finalizeDesign(
        ctx, options, profile, 'slope-terrace', '2:1 Stepped Terrace',
        'Terraced silhouette stepping back along the 2:1 road daylight plane with planted roof decks.',
        ['Sculpted to 2:1 slope', 'Planted sky terraces'],
        floors, maxFarArea, farMax, osrPct, maxOverlayHeightM,
      );
      if (design) results.push(design);
    }
  }

  // Sort by compliance status & goal-aligned score
  results.sort((a, b) => b.compliance.score - a.compliance.score);
  return results;
}

export function designToGeoJSON(
  design: GeneratedDesign,
): FeatureCollection<GeoMultiPolygon, { base: number; top: number; color: string; role: FloorRole; level: number }> {
  return {
    type: 'FeatureCollection',
    features: design.floors.filter(floor => floor.polygons.length > 0).map(floor => ({
      type: 'Feature',
      geometry: {
        type: 'MultiPolygon',
        coordinates: floor.polygons.map(polygon => polygon.map(ring => ring.map(toLngLat))),
      },
      properties: {
        base: floor.base,
        top: floor.base + 0.93 * floor.height,
        color: floor.color,
        role: floor.role,
        level: floor.level,
      },
    })),
  };
}

export function openGroundToGeoJSON(
  design: GeneratedDesign,
): FeatureCollection<GeoMultiPolygon, { kind: 'open-ground' }> {
  if (!design.openGroundPolygons.length) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: {
        type: 'MultiPolygon',
        coordinates: design.openGroundPolygons.map(polygon => polygon.map(ring => ring.map(toLngLat))),
      },
      properties: { kind: 'open-ground' },
    }],
  };
}
