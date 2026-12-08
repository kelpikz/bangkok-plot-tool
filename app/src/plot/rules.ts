import type { Plan } from './data.ts';

export type Source = { id?: string; clause?: string; page?: number | string | null; title?: string; url?: string; pdfUrl?: string };
export type Condition = {
  text: string;
  minRoadWidthM?: number | null;
  maxFloorAreaM2?: number | null;
  maxHeightM?: number | null;
  maxDistanceToStationM?: number | null;
};
export type Use = {
  buildingType: string;
  status: 'allowed' | 'prohibited' | 'conditional' | 'unknown';
  conditions: Condition[];
  source?: Source;
  verified: boolean;
};
export type Bonus = { text: string; farBonusPct?: number | null; condition?: string; source?: Source; verified: boolean };
type Ratios = { far?: number | null; osr?: number | null };
export type ZoneRule = Ratios & {
  plan: Plan;
  code: string;
  category: string;
  subzones: Record<string, Ratios>;
  source?: Source;
  uses: Use[];
  bonuses: Bonus[];
  notes: string[];
};
export type BuildingControl = {
  id: string;
  title: string;
  text: string;
  appliesTo: { buildingTypes: string[]; minFloorAreaM2?: number | null; minHeightM?: number | null };
  requirement: { minRoadWidthM?: number | null; minFrontageM?: number | null; setbackM?: number | null; maxHeightFormula?: string | null };
  source?: Source;
  verified: boolean;
};
export type Rules = {
  meta: { disclaimer: string; sources: (Source & { id: string; title: string; url: string })[] };
  buildingTypes: { id: string; label: string }[];
  zones: Record<string, ZoneRule>;
  buildingControl: BuildingControl[];
  overlays: { stationRadiusM: number; heightControl: { name: string; gazette: string; pdfUrl: string; maxHeightM: number | null; note: string }[] };
};

export type Scenario = {
  width: number | null;
  floorArea: number | null;
  height: number | null;
  stationDistance: number | null;
  frontage: number | null;
  setback: number | null;
  distanceToOppositeRoadBoundary: number | null;
};
export type Outcome = 'pass' | 'fail' | 'unknown';
export type Check = { label: string; outcome: Outcome };

function check(label: string, actual: number | null, limit: number | null | undefined, direction: 'min' | 'max'): Check[] {
  if (limit == null) return [];
  if (actual == null) return [{ label, outcome: 'unknown' }];
  const passes = direction === 'min' ? actual >= limit : actual <= limit;
  return [{ label, outcome: passes ? 'pass' : 'fail' }];
}

export function evaluateCondition(condition: Condition, scenario: Scenario): Check[] {
  const result = [
    ...check(`Road width ≥ ${condition.minRoadWidthM} m`, scenario.width, condition.minRoadWidthM, 'min'),
    ...check(`Floor area ≤ ${condition.maxFloorAreaM2} m²`, scenario.floorArea, condition.maxFloorAreaM2, 'max'),
    ...check(`Height ≤ ${condition.maxHeightM} m`, scenario.height, condition.maxHeightM, 'max'),
    ...check(`Station distance ≤ ${condition.maxDistanceToStationM} m`, scenario.stationDistance, condition.maxDistanceToStationM, 'max'),
  ];
  return result.length ? result : [{ label: 'Manual review', outcome: 'unknown' }];
}

export function evaluateBuildingControl(rule: BuildingControl, scenario: Scenario, buildingType: string) {
  if (!rule.appliesTo.buildingTypes.some(type => type === buildingType || type === '*')) return null;
  const { minFloorAreaM2, minHeightM } = rule.appliesTo;
  const triggers = [
    ...check(`Applies at floor area ≥ ${minFloorAreaM2} m²`, scenario.floorArea, minFloorAreaM2, 'min'),
    ...check(`Applies at height ≥ ${minHeightM} m`, scenario.height, minHeightM, 'min'),
  ];
  const applies = triggers.some(item => item.outcome === 'fail') ? 'no'
    : triggers.length && triggers.every(item => item.outcome === 'pass') ? 'numeric triggers met' : 'unknown';
  const { minRoadWidthM, minFrontageM, setbackM, maxHeightFormula } = rule.requirement;
  const requirements = [
    ...check(`Road width ≥ ${minRoadWidthM} m`, scenario.width, minRoadWidthM, 'min'),
    ...check(`Frontage ≥ ${minFrontageM} m`, scenario.frontage, minFrontageM, 'min'),
    ...check(`Setback ≥ ${setbackM} m`, scenario.setback, setbackM, 'min'),
  ];
  if (maxHeightFormula === '2 * distanceToOppositeRoadBoundaryM' && scenario.distanceToOppositeRoadBoundary !== null) {
    const limit = 2 * scenario.distanceToOppositeRoadBoundary;
    requirements.push(...check(`Height ≤ ${limit} m (twice the opposite-boundary distance)`, scenario.height, limit, 'max'));
  } else if (maxHeightFormula) {
    requirements.push({ label: 'Height limit from the opposite road boundary', outcome: 'unknown' });
  }
  if (!requirements.length) requirements.push({ label: 'Manual review', outcome: 'unknown' });
  return { applies, triggers, requirements };
}
