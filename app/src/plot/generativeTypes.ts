import type { Plan } from './data.ts';
import type { Side } from './envelope.ts';
import type { Polygon } from './geometry.ts';
import type { Inspection } from './inspect.ts';
import type { Outcome, Rules } from './rules.ts';

export type GenerativeGoal = 'balanced' | 'max-far' | 'low-rise' | 'green';

export type FloorRole = 'lobby' | 'podium' | 'amenity' | 'tower' | 'crown';

export type DesignArchetype =
  | 'lowrise-boutique'
  | 'podium-tower'
  | 'courtyard-block'
  | 'twin-towers'
  | 'slope-terrace';

export type GeneratedFloor = {
  level: number;        // 1-based floor number
  base: number;         // bottom elevation in metres
  top: number;          // top elevation in metres
  height: number;       // floor-to-floor height in metres
  role: FloorRole;
  color: string;        // hex color for 3D extrusion & diagrams
  area: number;         // floor area in m² (exact sum of polygon areas)
  polygons: Polygon[];  // metric polygons
};

export type PlanPreview = {
  viewBox: string;
  plotPath: string;
  buildablePath: string;
  footprintPaths: string[];
  towerPaths: string[];
  roadSegment: [number, number, number, number] | null;
};

export type SectionBar = {
  level: number;
  x0: number;           // normalized [0..1] across plot depth (0 = road edge, 1 = rear edge)
  x1: number;           // normalized [0..1]
  base: number;         // metres
  top: number;          // metres
  role: FloorRole;
  color: string;
};

export type DesignCheck = {
  label: string;
  detail: string;
  outcome: Outcome;
};

export type ProgramSummary = {
  role: FloorRole;
  label: string;
  color: string;
  floors: number;
  areaM2: number;
};

export type DesignMetrics = {
  floors: number;
  heightM: number;
  gfaM2: number;
  footprintM2: number;
  openGroundM2: number;
  openGroundPct: number;
  farUsed: number;
  farMax: number | null;
  farUtilizationPct: number | null;
  sellableAreaM2: number;
  sellableRatio: number;
  estimatedUnits: number | null;
  unitLabel: string;
  parkingSpaces: number;
  eiaRequired: boolean;
  eiaReason: string | null;
};

export type GeneratedDesign = {
  id: string;
  archetype: DesignArchetype;
  name: string;
  tagline: string;
  highlights: string[];
  floors: GeneratedFloor[];
  footprintPolygons: Polygon[];
  openGroundPolygons: Polygon[];
  programs: ProgramSummary[];
  metrics: DesignMetrics;
  compliance: {
    status: 'pass' | 'review' | 'fail';
    checks: DesignCheck[];
    score: number;
  };
  planPreview: PlanPreview;
  sectionBars: SectionBar[];
};

export type GenerateOptions = {
  plot: Polygon;               // metric plot polygon
  sides: Side[];               // plot sides with road widths from plotSides()
  inspection: Inspection;
  rules: Rules;
  activePlan: Plan;
  buildingType: string;
  roadWidth: number | null;
  farBonusPct: number;
  goal: GenerativeGoal;
  variation: number;           // 0, 1, 2, ... for design variations
};
