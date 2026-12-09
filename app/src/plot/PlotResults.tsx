import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Plan, PlotData } from './data';
import type { XY } from './extent';
import { bounds, toMetres } from './geometry';
import type { Polygon } from './geometry';
import { buildFloors, FLOOR_HEIGHT, floorsToGeoJSON, HIGH_RISE_M, plotSides, requiredLandOpenPct, sideGap, slopeRoad } from './envelope';
import type { Floor, Side, SideRoad } from './envelope';
import { EnvelopeDiagram } from './EnvelopeDiagram';
import { designToGeoJSON, generateDesigns, openGroundToGeoJSON } from './generative';
import { GenerativeDesigns } from './GenerativeDesigns';
import type { GeneratedDesign, GenerativeGoal } from './generativeTypes';
import { inspectPlot } from './inspect';
import type { Inspection } from './inspect';
import { evaluateBuildingControl, evaluateCondition } from './rules';
import type { Check, Rules, Scenario, Source, Use } from './rules';
import type { SelectionKind } from './usePlot';

type Selection = { polygon: Polygon; clicked?: XY; kind: SelectionKind; sourceCount?: number };
type Shares = Inspection['zoning'][number];
type Row = Shares['rows'][number];
type Step = 1 | 2 | 3;
type Envelope = { count: number; floors: Floor[]; sides: Side[]; error?: string };
type Status = 'fail' | 'pass' | 'review' | 'none';

const planNames: Record<Plan, string> = { '2556': '2013 plan', '2568-draft': '2568 draft' };
const planNotes: Record<Plan, string> = { '2556': 'In force', '2568-draft': 'Proposed' };
const plotLabels: Record<SelectionKind, [string, string]> = {
  block: ['Estimated block', 'City block, not a legal parcel.'],
  lot: ['Estimated lot', 'Land nearest to one building. Not a legal parcel. Drag the corners to fit the real plot.'],
  parcel: ['BMA outline', 'Land-ownership outline from the BMA city data layer. Not a title deed.'],
  combined: ['Combined plot', 'Merged from multiple adjacent plots. Drag corners to fit the survey boundary.'],
  edited: ['Edited estimate', 'Adjusted plot outline. Not a legal parcel.'],
  drawn: ['Custom outline', 'Check the boundaries against a land survey.'],
};
const kindTitle = (selection: Selection) => selection.kind === 'combined' && selection.sourceCount
  ? `Combined (${selection.sourceCount} plots)`
  : plotLabels[selection.kind][0];
const shortTypeLabels: Record<string, string> = {
  'detached-house': 'Detached house',
  'row-house': 'Row house',
  condo: 'Condo',
  office: 'Office',
  hotel: 'Hotel',
  retail: 'Retail',
  warehouse: 'Warehouse',
  factory: 'Factory',
};
const statusText: Record<Status, string> = { fail: 'Fail', pass: 'Pass', review: 'Review', none: 'Not triggered' };
const ROAD_PRESETS = [6, 10, 12, 16, 20];
const DEFAULT_FLOORS = 7; // 22.4 m: just under the 23 m high-rise limit
const MAX_FLOORS = 80;
const MIN_COVERAGE_PCT = 20;
const MAX_COVERAGE_PCT = 100;
const BONUS_STEP_PCT = 5;
const MAX_BONUS_PCT = 20;

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const oneDecimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const format = (value: number) => number.format(value);
const fmt1 = (value: number) => oneDecimal.format(value);
const withUnit = (value: number | null, unit: string) => value === null ? 'Unknown' : `${format(value)} ${unit}`;
const inputNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const mainRow = (shares?: Shares) => shares?.rows.reduce<Row | undefined>((best, row) => !best || row.share > best.share ? row : best, undefined);
const statusOf = (checks: Check[]): Status => checks.some(c => c.outcome === 'fail') ? 'fail'
  : checks.length && checks.every(c => c.outcome === 'pass') ? 'pass' : 'review';
const totalArea = (floors: Floor[]) => floors.reduce((sum, floor) => sum + floor.area, 0);
const sideCount = (n: number) => `${n} ${n === 1 ? 'side' : 'sides'}`;

function roadTierMessage(width: number | null, conflict: boolean): { text: string; tone: 'warn' | 'known' } {
  if (conflict) return { text: 'BMA and DOL widths disagree across a rule limit. Enter the legal road width to resolve it.', tone: 'warn' };
  if (width === null) return { text: 'Enter the legal road width to see which access thresholds are met.', tone: 'warn' };
  if (width < 10) return { text: `${fmt1(width)} m road. Below the 10 m high-rise and extra-large access threshold.`, tone: 'warn' };
  if (width < 12) return { text: `${fmt1(width)} m road. Meets the ≥10 m high-rise and extra-large road-width threshold.`, tone: 'known' };
  if (width < 16) return { text: `${fmt1(width)} m road. Meets ≥10 m high-rise access and ≥12 m hotel thresholds.`, tone: 'known' };
  if (width < 20) return { text: `${fmt1(width)} m road. Meets ≥16 m threshold for larger office and retail uses.`, tone: 'known' };
  return { text: `${fmt1(width)} m road. Meets ≥20 m threshold for the largest arterial-access tiers.`, tone: 'known' };
}

function gapText(side: Side, height: number, slope?: SideRoad) {
  const ground = sideGap(side, FLOOR_HEIGHT, height, slope);
  const top = sideGap(side, height, height, slope);
  return ground === top ? `${format(ground)} m` : `${format(ground)} → ${format(top)} m`;
}

function SourceLine({ source, rules, unverified }: { source?: Source; rules: Rules; unverified?: boolean }) {
  const reference = rules.meta.sources?.find(row => row.id === source?.id);
  const url = source?.url || source?.pdfUrl || reference?.url;
  const title = source?.title || reference?.title || source?.id || 'Source';
  const citation = [source?.clause ? `clause ${source.clause}` : '', source?.page ? `p. ${source.page}` : ''].filter(Boolean).join(', ');
  const text = `Source${citation ? ` · ${citation}` : ''}`;
  return <small className="plot-source">
    {url && /^https?:\/\//i.test(url) ? <a href={url} target="_blank" rel="noreferrer" title={title}>{text}</a> : <span title={title}>{text}</span>}
    {unverified && <span className="plot-badge plot-unknown">unverified</span>}
  </small>;
}

function Results({ checks }: { checks: Check[] }) {
  return <ul className="plot-checks">{checks.map(({ label, outcome }, index) => <li key={index}>
    <span>{label}</span><span className={`plot-badge plot-${outcome}`}>{outcome}</span>
  </li>)}</ul>;
}

function StatusBadge({ status }: { status: Status }) {
  const tone = status === 'review' ? 'unknown' : status === 'none' ? 'muted' : status;
  return <span className={`plot-badge plot-${tone}`}>{statusText[status]}</span>;
}

function StepSite({
  selection, view, primary, defaultWidth, width, widthOverride, setWidthOverride, roadInputRef,
  editing, onFocus, onToggleEditing, onStartDrawing, onStartCombining, onNext, radius,
}: {
  selection: Selection;
  view: Inspection;
  primary: Inspection['roads'][number] | undefined;
  defaultWidth: number | null;
  width: number | null;
  widthOverride: string;
  setWidthOverride: (value: string) => void;
  roadInputRef: React.RefObject<HTMLInputElement | null>;
  editing: boolean;
  onFocus: () => void;
  onToggleEditing: () => void;
  onStartDrawing: () => void;
  onStartCombining: () => void;
  onNext: () => void;
  radius: number;
}) {
  const [, note] = plotLabels[selection.kind];
  const kind = kindTitle(selection);
  const invalidOverride = widthOverride !== '' && !(Number(widthOverride) > 0);
  const tier = roadTierMessage(width, !!primary?.conflict && widthOverride === '');
  const autoLabel = defaultWidth === null ? 'Unknown' : `Measured (${fmt1(defaultWidth)} m)`;
  const roadSourceLine = primary
    ? `${primary.english || primary.name || 'Unnamed public way'} · BMA ${withUnit(primary.bmaWidth, 'm')} · DOL ${withUnit(primary.dolWidth, 'm')}`
    : 'No mapped road within 3 m of the outline';

  return (
    <section className="guide-step" id="guide-panel-1" role="tabpanel" aria-labelledby="guide-tab-1">
      <div className="guide-step-head">
        <div>
          <p className="guide-eyebrow">Step 01 · Verify inputs</p>
          <h3>Start with the site</h3>
          <p className="guide-intro">Check the outline and enter or confirm the road width.</p>
        </div>
        <span className="guide-counter">01 / 03</span>
      </div>

      <article className="guide-card">
        <div className="guide-card-head">
          <span className="guide-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none"><path d="M3 5.5 8 3l8.5 2.4-.6 9-6.3 2.5-6.7-3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
          </span>
          <div>
            <h4>{kind}</h4>
            <p className="plot-note">{note}</p>
          </div>
        </div>
        <div className="guide-lot-area">{whole.format(view.area)} <span>m²</span></div>
        <p className="guide-lot-dims">
          {primary ? `${format(primary.frontage)} m frontage` : 'No road frontage'}
          {view.depth != null ? ` × ${fmt1(view.depth)} m depth` : ''}
        </p>
        <p className="plot-note">{format(view.perimeter)} m perimeter · {view.sides[0]?.length ?? 0} corners</p>
        {view.touchedStudyEdge && <p className="plot-warning">The outline touches the study boundary. The block may be cut short.</p>}
        <div className="guide-btn-row">
          <button type="button" onClick={onFocus}>Zoom to plot</button>
          <button type="button" className={editing ? 'plot-filled' : ''} aria-pressed={editing} onClick={onToggleEditing}>
            {editing ? 'Done editing' : 'Edit corners'}
          </button>
          <button type="button" onClick={onStartCombining}>Combine plots</button>
          <button type="button" onClick={onStartDrawing}>Draw a plot</button>
        </div>
        <p className="plot-note guide-combine-tip">Tip: Shift-click an adjacent plot on the map to combine plots.</p>
        <details className="plot-more">
          <summary>Side lengths</summary>
          {view.sides.map((sides, i) => <Fragment key={i}>
            {view.sides.length > 1 && <p>{i === 0 ? 'Outer boundary' : `Inner ring ${i}`}</p>}
            <ol className="plot-sides">{sides.map((side, j) => <li key={j}>{withUnit(side, 'm')}</li>)}</ol>
          </Fragment>)}
        </details>
      </article>

      <article className="guide-card">
        <div className="guide-card-head">
          <span className="guide-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none"><path d="M6 2 3 18M14 2l3 16M10 3v3m0 3v3m0 3v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
          </span>
          <div>
            <h4>Road access</h4>
            <p className="plot-note">{roadSourceLine}</p>
          </div>
        </div>
        <p className="guide-road-why">Road width controls the height slope, road setback, and high-rise eligibility.</p>
        <label className="guide-field-label" htmlFor="guide-road-width">Legal road width</label>
        <div className="guide-input-wrap">
          <input
            ref={roadInputRef}
            id="guide-road-width"
            name="road-width"
            type="number"
            min="0.01"
            step="any"
            value={widthOverride}
            onChange={event => setWidthOverride(event.target.value)}
            placeholder={defaultWidth === null ? 'Enter width' : format(defaultWidth)}
          />
          <span>m</span>
        </div>
        {invalidOverride && <p className="plot-warning">Enter a width greater than zero.</p>}
        <div className="guide-presets" role="group" aria-label="Road width presets">
          <button type="button" className="guide-chip" aria-pressed={widthOverride === ''} onClick={() => setWidthOverride('')}>
            {autoLabel}
          </button>
          {ROAD_PRESETS.map(preset => (
            <button key={preset} type="button" className="guide-chip"
              aria-pressed={widthOverride !== '' && Number(widthOverride) === preset}
              onClick={() => setWidthOverride(String(preset))}>
              {preset} m
            </button>
          ))}
        </div>
        <p className={`guide-tier guide-tier-${tier.tone}`}>{tier.text}</p>

        {view.roads.length > 1 && (
          <details className="plot-more">
            <summary>All attached roads ({view.roads.length})</summary>
            {view.roads.map((road, i) => (
              <div className="plot-road" key={road.id}>
                <div className="plot-road-name">
                  <strong>{road.english || road.name || 'Unnamed public way'}</strong>
                  {i === 0 && <span className="plot-badge">Primary</span>}
                </div>
                {road.english && road.name && road.english !== road.name && <p className="plot-note" lang="th">{road.name}</p>}
                <dl className="plot-facts plot-three">
                  <div><dt>Frontage</dt><dd>{withUnit(road.frontage, 'm')}</dd></div>
                  <div><dt>BMA</dt><dd>{withUnit(road.bmaWidth, 'm')}</dd></div>
                  <div><dt>DOL</dt><dd>{withUnit(road.dolWidth, 'm')}</dd></div>
                </dl>
              </div>
            ))}
          </details>
        )}

        {view.station && (
          <div className="guide-transit">
            <span className="guide-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 20 20" fill="none"><rect x="4" y="2.5" width="12" height="12.5" rx="3" stroke="currentColor" strokeWidth="1.4" /><path d="M5 8h10M7 15l-2 3m8-3 2 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><circle cx="7.2" cy="11.8" r=".8" fill="currentColor" /><circle cx="12.8" cy="11.8" r=".8" fill="currentColor" /></svg>
            </span>
            <div>
              <strong>{view.station.name} station</strong>
              <p className="plot-note">
                {withUnit(view.station.distance, 'm')} straight-line to {view.station.kind} ·{' '}
                {view.station.distance <= radius ? `Within ${radius} m` : `Beyond ${radius} m`}
              </p>
            </div>
          </div>
        )}
      </article>

      <div className="guide-nav">
        <span className="plot-note">1 of 3 · Site &amp; road</span>
        <button type="button" className="plot-filled" onClick={onNext}>Next: Building →</button>
      </div>
    </section>
  );
}

function StepBuilding({
  rules, activeShares, activePlan, buildingType, setBuildingType,
  designMode, setDesignMode, designs, activeDesign, onSelectDesign,
  goal, setGoal, variation, onNextVariation, onApplyManual,
  envelope, floorCount, setFloorCount, coveragePct, setCoveragePct,
  plotArea, depth, roadWidth, roadNeedsInput, roadConflict,
  scenarioMaxArea, bonusPct, osrPct, landOpenPct,
  actualOpenGround, osrRequired, landOpenRequired, openGroundFails, fitCoveragePct,
  onView3d, onJumpRoad, onBack, onNext,
}: {
  rules: Rules;
  activeShares?: Shares;
  activePlan: Plan;
  buildingType: string;
  setBuildingType: (id: string) => void;
  designMode: 'generative' | 'manual';
  setDesignMode: (mode: 'generative' | 'manual') => void;
  designs: GeneratedDesign[];
  activeDesign: GeneratedDesign | null;
  onSelectDesign: (id: string) => void;
  goal: GenerativeGoal;
  setGoal: (goal: GenerativeGoal) => void;
  variation: number;
  onNextVariation: () => void;
  onApplyManual: (design: GeneratedDesign) => void;
  envelope: Envelope;
  floorCount: number;
  setFloorCount: (count: number) => void;
  coveragePct: number;
  setCoveragePct: (pct: number) => void;
  plotArea: number;
  depth: number | null;
  roadWidth: number | null;
  roadNeedsInput: boolean;
  roadConflict: boolean;
  scenarioMaxArea: number | null;
  bonusPct: number;
  osrPct: number | null;
  landOpenPct: number;
  actualOpenGround: number;
  osrRequired: number | null;
  landOpenRequired: number;
  openGroundFails: boolean;
  fitCoveragePct: number | null;
  onView3d: () => void;
  onJumpRoad: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const zone = mainRow(activeShares);
  const selectedType = rules.buildingTypes.find(t => t.id === buildingType) ?? rules.buildingTypes[0];
  const selectedUse = zone?.rule?.uses?.find(u => u.buildingType === buildingType);
  const useStatus: Use['status'] = selectedUse?.status ?? 'unknown';

  const height = floorCount * FLOOR_HEIGHT;
  const total = totalArea(envelope.floors);
  const floorsWithSpace = envelope.floors.filter(floor => floor.polygons.length > 0).length;
  const emptyFloors = Math.max(0, floorCount - floorsWithSpace);
  const groundArea = envelope.floors[0]?.area ?? 0;
  const usagePct = scenarioMaxArea && scenarioMaxArea > 0 ? Math.round((total / scenarioMaxArea) * 100) : null;
  const actualOpenPct = plotArea > 0 ? Math.round((actualOpenGround / plotArea) * 100) : 0;
  const requiredOpenGround = Math.max(osrRequired ?? 0, landOpenRequired);
  const controllingOpenRule = osrRequired !== null && osrRequired > landOpenRequired
    ? `${planNames[activePlan]} OSR ${format(osrPct!)}%`
    : `${landOpenPct}% land rule`;

  const slope = slopeRoad(envelope.sides);
  const roadSides = [...new Map(envelope.sides.flatMap(side => side.road ? [[side.road.id, side] as const] : [])).values()];
  const neighbourSide = envelope.sides.find(side => !side.road);
  const countSides = (test: (side: Side) => boolean) => envelope.sides.filter(test).length;

  return (
    <section className="guide-step" id="guide-panel-2" role="tabpanel" aria-labelledby="guide-tab-2">
      <div className="guide-step-head">
        <div>
          <p className="guide-eyebrow">Step 02 · Design what fits</p>
          <h3>Shape a building</h3>
          <p className="guide-intro">Choose a use, compare generative designs, or tune manually.</p>
        </div>
        <span className="guide-counter">02 / 03</span>
      </div>

      <div className="guide-section-row">
        <h4>Building use</h4>
        <div className="guide-legend" aria-label="Use status legend">
          <span><i className="guide-dot guide-dot-allowed" />Allowed</span>
          <span><i className="guide-dot guide-dot-conditional" />Conditional</span>
          <span><i className="guide-dot guide-dot-prohibited" />Prohibited</span>
        </div>
      </div>

      <div className="guide-use-grid" role="group" aria-label="Building type">
        {rules.buildingTypes.map(type => {
          const status = zone?.rule?.uses?.find(u => u.buildingType === type.id)?.status ?? 'unknown';
          const short = shortTypeLabels[type.id] ?? type.label;
          return (
            <button
              key={type.id}
              type="button"
              className="guide-use-chip"
              title={`${type.label} · ${status}`}
              aria-pressed={buildingType === type.id}
              onClick={() => setBuildingType(type.id)}
            >
              <span className={`guide-dot guide-dot-${status}`} aria-hidden="true" />
              <span>{short}</span>
            </button>
          );
        })}
      </div>

      <p className="guide-use-detail" data-testid="plot-use">
        <strong>{selectedType.label} · {useStatus}</strong> in the {planNames[activePlan]}.
        {selectedUse?.conditions?.length ? ' Review conditions in step 3.' : ''}
      </p>

      {roadNeedsInput && (
        <button type="button" className="guide-nudge" onClick={onJumpRoad}>
          <span><span className="guide-nudge-icon" aria-hidden="true">!</span>{roadConflict ? 'Road width conflict' : 'Road width unknown'}</span>
          <span>Set width in step 1 →</span>
        </button>
      )}

      <div className="guide-mode-toggle" role="group" aria-label="Building design mode">
        <button type="button" className="guide-mode-btn" aria-pressed={designMode === 'generative'}
          onClick={() => setDesignMode('generative')}>
          Generative designs ({designs.length})
        </button>
        <button type="button" className="guide-mode-btn" aria-pressed={designMode === 'manual'}
          onClick={() => setDesignMode('manual')}>
          Manual envelope
        </button>
      </div>

      {designMode === 'generative' ? (
        <>
          <GenerativeDesigns
            designs={designs}
            selectedId={activeDesign?.id ?? null}
            onSelect={onSelectDesign}
            goal={goal}
            onGoalChange={setGoal}
            variation={variation}
            onNextVariation={onNextVariation}
            onView3d={onView3d}
            onApplyManual={onApplyManual}
          />
          {activeDesign && (
            <article className="guide-card guide-designer">
              <div className="guide-section-row">
                <h4>{activeDesign.name} · Section</h4>
                <span className="plot-note">{activeDesign.metrics.floors}F · {fmt1(activeDesign.metrics.heightM)} m</span>
              </div>
              <EnvelopeDiagram
                floors={envelope.floors}
                sides={envelope.sides}
                depth={depth}
                roadWidth={roadWidth}
                floorCount={activeDesign.metrics.floors}
                sectionBars={activeDesign.sectionBars}
                totalHeightM={activeDesign.metrics.heightM}
              />
              <div className="guide-diagram-key">
                <span><i className="guide-key-envelope" />Buildable envelope</span>
                <span><i className="guide-key-slope" />2:1 height slope · MR 55 cl. 44</span>
              </div>
            </article>
          )}
        </>
      ) : (
      <article className="guide-card guide-designer">
        <div className="guide-section-row">
          <h4>Building envelope</h4>
          <span className="plot-note">{format(FLOOR_HEIGHT)} m per floor</span>
        </div>

        <div className="guide-slider-head">
          <label htmlFor="guide-floors"><strong>Floors</strong></label>
          <output htmlFor="guide-floors" className="guide-floor-out">
            {floorCount} {floorCount === 1 ? 'floor' : 'floors'} <span>· {fmt1(height)} m</span>
          </output>
        </div>
        <input
          id="guide-floors"
          className="guide-range"
          type="range"
          min="1"
          max={MAX_FLOORS}
          step="1"
          value={floorCount}
          onChange={event => setFloorCount(Number(event.target.value))}
        />
        <div className="guide-range-ends" aria-hidden="true"><span>1 floor</span><span>{MAX_FLOORS} floors</span></div>

        <div className="guide-slider-head">
          <label htmlFor="guide-coverage"><strong>Footprint (open ground)</strong></label>
          <output htmlFor="guide-coverage" className="guide-floor-out">
            {coveragePct}% <span>· {whole.format(actualOpenGround)} m² open ({actualOpenPct}%)</span>
          </output>
        </div>
        <input
          id="guide-coverage"
          className="guide-range"
          type="range"
          min={MIN_COVERAGE_PCT}
          max={MAX_COVERAGE_PCT}
          step="1"
          value={coveragePct}
          onChange={event => setCoveragePct(Number(event.target.value))}
        />
        <div className="guide-range-ends" aria-hidden="true">
          <span>{MIN_COVERAGE_PCT}% · more open ground</span>
          <span>{MAX_COVERAGE_PCT}% · full buildable</span>
        </div>

        <EnvelopeDiagram floors={envelope.floors} sides={envelope.sides} depth={depth} roadWidth={roadWidth} floorCount={floorCount} coveragePct={coveragePct} />
        <div className="guide-diagram-key">
          <span><i className="guide-key-plate" />Floor plates</span>
          {coveragePct < 100 && <span><i className="guide-key-envelope" />Buildable envelope</span>}
          <span><i className="guide-key-slope" />2:1 height slope · MR 55 cl. 44</span>
        </div>

        {envelope.error && <p className="plot-warning">Could not calculate the floors ({envelope.error}).</p>}
        {!envelope.error && emptyFloors > 0 && (
          <p className="guide-model-alert">{emptyFloors} upper {emptyFloors === 1 ? 'floor has' : 'floors have'} no space inside the legal setbacks.</p>
        )}
        {!envelope.error && emptyFloors === 0 && height >= HIGH_RISE_M && (
          <p className="plot-note">High-rise ({HIGH_RISE_M} m+): applies 6 m minimum setback on all sides (MR 33 cl. 4).</p>
        )}
        {!envelope.error && emptyFloors === 0 && height < HIGH_RISE_M && roadWidth === null && (
          <p className="plot-note">Unknown road width uses the strictest fallback road setback and slope.</p>
        )}

        <div className="guide-budget">
          <div className="guide-budget-head">
            <strong>FAR budget{bonusPct > 0 ? ` (+${bonusPct}% bonus)` : ''}</strong>
            <span>
              {scenarioMaxArea !== null
                ? `${whole.format(total)} / ${whole.format(scenarioMaxArea)} m² · ${usagePct}%`
                : `${whole.format(total)} m² · no FAR cap`}
            </span>
          </div>
          <div className="guide-bar" role="progressbar" aria-label="Share of FAR budget used"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, usagePct ?? 0)}>
            <div className={`guide-bar-fill${scenarioMaxArea !== null && total > scenarioMaxArea ? ' over' : ''}`}
              style={{ width: `${Math.min(100, usagePct ?? 0)}%` }} />
          </div>
        </div>

        <dl className="guide-metrics">
          <div><dt>Floors</dt><dd>{floorsWithSpace < floorCount ? `${floorsWithSpace}/${floorCount}` : floorCount}</dd></div>
          <div><dt>Height</dt><dd>{fmt1(height)} m</dd></div>
          <div><dt>Footprint</dt><dd>{whole.format(groundArea)} m²</dd></div>
          <div><dt>Open ground</dt><dd className={openGroundFails ? 'guide-metric-fail' : ''}>{whole.format(actualOpenGround)} m²</dd></div>
        </dl>
        {openGroundFails ? (
          <div className="guide-open-alert" role="status">
            <span>
              Open ground ({whole.format(actualOpenGround)} m²) is under the {whole.format(requiredOpenGround)} m² minimum ({controllingOpenRule}).
            </span>
            {fitCoveragePct !== null && fitCoveragePct < coveragePct && (
              <button type="button" onClick={() => setCoveragePct(fitCoveragePct)}>Fit {fitCoveragePct}%</button>
            )}
          </div>
        ) : (
          <p className="plot-note">
            Open ground: {whole.format(actualOpenGround)} m² ({actualOpenPct}% of plot) · meets ≥ {whole.format(requiredOpenGround)} m² ({controllingOpenRule}).
          </p>
        )}

        <button type="button" className="plot-filled guide-wide-btn" onClick={onView3d}>View in 3D</button>

        <details className="plot-more">
          <summary>Setbacks by side &amp; calculation method</summary>
          <ul className="plot-checks">
            {roadSides.map(side => <li key={side.road!.id}>
              <span>{side.road!.name} · {side.road!.width === null ? 'width unknown' : `${format(side.road!.width)} m wide`} · {sideCount(countSides(item => item.road?.id === side.road!.id))}</span>
              <strong>{gapText(side, height, slope)}</strong>
            </li>)}
            {neighbourSide && <li><span>Neighbour · {sideCount(countSides(side => !side.road))}</span><strong>{gapText(neighbourSide, height, slope)}</strong></li>}
          </ul>
          <ul className="plot-rule-list">
            <li><p>Road side: 6 m from centre line if under 10 m wide, width ÷ 10 if 10–20 m, 2 m if wider (MR 55 cl. 41).</p></li>
            <li><p>Height slope: ≤ 2× distance to the far side of the widest road (MR 55 cl. 44 &amp; 46).</p></li>
            <li><p>Neighbour side: 2 m up to 9 m high, 3 m above (MR 55 cl. 50). High-rise ≥23 m: 6 m all sides (MR 33 cl. 4).</p></li>
          </ul>
        </details>
      </article>
      )}

      <div className="guide-nav">
        <button type="button" onClick={onBack}>← Site &amp; road</button>
        <button type="button" className="plot-filled" onClick={onNext}>Rules &amp; checks →</button>
      </div>
    </section>
  );
}

function StepRules({
  view, rules, stub, activePlan, setActivePlan, buildingType, scenario,
  selectedBonuses, toggleBonus, bonusPct, baseMaxArea, scenarioMaxArea,
  envelope, simulatedTotal, actualOpenGround, osrRequired, landOpenPct, landOpenRequired,
  overrides, setOverrides, onBack,
}: {
  view: Inspection;
  rules: Rules;
  stub: boolean;
  activePlan: Plan;
  setActivePlan: (plan: Plan) => void;
  buildingType: string;
  scenario: Scenario;
  selectedBonuses: Set<number>;
  toggleBonus: (index: number) => void;
  bonusPct: number;
  baseMaxArea: number | null;
  scenarioMaxArea: number | null;
  envelope: Envelope;
  simulatedTotal: number;
  actualOpenGround: number;
  osrRequired: number | null;
  landOpenPct: number;
  landOpenRequired: number;
  overrides: { floorArea: string; height: string; setback: string; oppositeBoundary: string };
  setOverrides: (next: { floorArea: string; height: string; setback: string; oppositeBoundary: string }) => void;
  onBack: () => void;
}) {
  const shares2013 = view.zoning.find(s => s.plan === '2556');
  const sharesDraft = view.zoning.find(s => s.plan === '2568-draft');
  const activeShares = view.zoning.find(s => s.plan === activePlan) ?? view.zoning[0];
  const zone = mainRow(activeShares);
  const zone2013 = mainRow(shares2013);
  const zoneDraft = mainRow(sharesDraft);
  const use = zone?.rule?.uses?.find(item => item.buildingType === buildingType);

  const deltaParts: string[] = [];
  if (zone2013 && zoneDraft) {
    const code13 = zone2013.subzone || zone2013.code;
    const code68 = zoneDraft.subzone || zoneDraft.code;
    if (code13 !== code68) deltaParts.push(`Zone ${code13} → ${code68}`);
    if (zone2013.far !== null && zoneDraft.far !== null && zone2013.far !== zoneDraft.far) {
      deltaParts.push(`FAR ${format(zone2013.far)} → ${format(zoneDraft.far)}`);
    }
    if (zone2013.osr !== null && zoneDraft.osr !== null && zone2013.osr !== zoneDraft.osr) {
      deltaParts.push(`OSR ${format(zone2013.osr)}% → ${format(zoneDraft.osr)}%`);
    }
    const use13 = zone2013.rule?.uses?.find(u => u.buildingType === buildingType)?.status;
    const use68 = zoneDraft.rule?.uses?.find(u => u.buildingType === buildingType)?.status;
    if (use13 && use68 && use13 !== use68) deltaParts.push(`Use ${use13} → ${use68}`);
  }

  const bonuses = zone?.rule?.bonuses ?? [];
  const overlays = [...new Map(view.height.map(overlay => [`${overlay.code}:${overlay.site}`, overlay])).values()];

  const controlResults = rules.buildingControl.flatMap(rule => {
    const result = evaluateBuildingControl(rule, scenario, buildingType);
    if (!result) return [];
    const status: Status = result.applies === 'no' ? 'none' : statusOf(result.requirements);
    return [{ rule, result, status }];
  });
  const activeControls = controlResults.filter(item => item.status !== 'none');
  const inactiveControls = controlResults.filter(item => item.status === 'none');
  const order: Status[] = ['fail', 'review', 'pass', 'none'];
  activeControls.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  const emptyFloors = envelope.count - envelope.floors.filter(f => f.polygons.length > 0).length;
  const farStatus: Status = scenarioMaxArea === null ? 'review' : simulatedTotal > scenarioMaxArea + 1 ? 'fail' : 'pass';
  const osrStatus: Status = osrRequired === null ? 'review' : actualOpenGround + 0.5 >= osrRequired ? 'pass' : 'fail';
  const landOpenStatus: Status = actualOpenGround + 0.5 >= landOpenRequired ? 'pass' : 'fail';
  const useStatus: Status = use?.status === 'prohibited' ? 'fail' : use?.status === 'allowed' ? 'pass' : 'review';
  const envelopeStatus: Status = envelope.error || emptyFloors > 0 ? 'fail' : 'pass';

  return (
    <section className="guide-step" id="guide-panel-3" role="tabpanel" aria-labelledby="guide-tab-3">
      <div className="guide-step-head">
        <div>
          <p className="guide-eyebrow">Step 03 · Verify compliance</p>
          <h3>Review the rules</h3>
          <p className="guide-intro">Compare plans and check what applies to this building.</p>
        </div>
        <span className="guide-counter">03 / 03</span>
      </div>

      {stub && <p className="plot-notice">Fallback rule table. Use conditions and draft ratios are not available.</p>}

      <div className="guide-plan-toggle" role="group" aria-label="Planning rules">
        {view.zoning.map(shares => (
          <button
            key={shares.plan}
            type="button"
            className="guide-plan-btn"
            aria-pressed={shares.plan === activePlan}
            onClick={() => setActivePlan(shares.plan)}
          >
            {planNames[shares.plan]}
            <small>{planNotes[shares.plan]}</small>
          </button>
        ))}
      </div>

      {zone ? (
        <>
          <div className="guide-plan-facts">
            <div><small>Zone</small><strong>{zone.subzone || zone.code}</strong></div>
            <div><small>FAR</small><strong>{zone.far === null ? '?' : format(zone.far)}</strong></div>
            <div><small>OSR</small><strong>{zone.osr === null ? '?' : `${format(zone.osr)}%`}</strong></div>
          </div>
          <p className="plot-note guide-plan-cat">
            {zone.category || 'Unknown category'}
            {baseMaxArea !== null ? ` · Base max ${whole.format(baseMaxArea)} m²` : ''}
            {zone.openSpace !== null ? ` · Min open space at max ${whole.format(zone.openSpace)} m²` : ''}
          </p>
          {deltaParts.length > 0 && (
            <p className="guide-delta">2568 draft change: {deltaParts.join(' · ')}.</p>
          )}
          {zone.mismatch && (
            <p className="plot-warning">Map layer gives FAR {zone.layerFar ?? '?'} and OSR {zone.layerOsr === null ? '?' : `${zone.layerOsr}%`}. Figures use the rule table.</p>
          )}
          {activeShares && activeShares.rows.length > 1 && (
            <p className="plot-note">Split across {activeShares.rows.length} zones ({activeShares.rows.map(r => `${r.subzone || r.code} ${format(r.share)}%`).join(', ')}).</p>
          )}
          {activeShares && activeShares.uncovered >= 0.1 && (
            <p className="plot-note">{withUnit(activeShares.uncovered, 'm²')} is outside the mapped zones.</p>
          )}
          {activeShares && activeShares.overlap >= 0.1 && (
            <p className="plot-warning">Mapped zones overlap by {withUnit(activeShares.overlap, 'm²')}.</p>
          )}
        </>
      ) : (
        <p className="plot-note">No zone polygon covers this outline.</p>
      )}

      {bonuses.length > 0 && baseMaxArea !== null && (
        <article className="guide-card">
          <div className="guide-bonus-head">
            <div>
              <h4>FAR bonus simulator</h4>
              <p className="plot-note">Try qualifying measures · up to +{MAX_BONUS_PCT}%</p>
            </div>
            <div className="guide-bonus-result">
              <strong>{whole.format(scenarioMaxArea ?? baseMaxArea)} m²</strong>
              <span>+{bonusPct}% simulated</span>
            </div>
          </div>
          <div className="guide-bonus-grid">
            {bonuses.map((bonus, i) => {
              const shortLabel = bonus.text.split('.')[0];
              return (
                <label className="guide-bonus-item" key={i} title={bonus.text}>
                  <input type="checkbox" checked={selectedBonuses.has(i)} onChange={() => toggleBonus(i)} />
                  <span>{shortLabel}</span>
                </label>
              );
            })}
          </div>
          <p className="plot-note">Each checked measure models +{BONUS_STEP_PCT}% (combined cap +{MAX_BONUS_PCT}%). Confirm legal eligibility.</p>
          <details className="plot-more">
            <summary>Bonus eligibility rules ({bonuses.length})</summary>
            <ul className="plot-rule-list">{bonuses.map((bonus, i) => <li key={i}>
              <p>{bonus.farBonusPct != null && <strong>Up to +{bonus.farBonusPct}% · </strong>}{bonus.text}</p>
              {bonus.condition && <p className="plot-note">{bonus.condition}</p>}
              <SourceLine source={bonus.source ?? zone?.rule?.source} rules={rules} unverified={!bonus.verified} />
            </li>)}</ul>
          </details>
        </article>
      )}

      <div className="guide-section-row guide-checks-title">
        <h4>Compliance checklist</h4>
        <span className="plot-note">Live scenario</span>
      </div>

      <ul className="guide-checklist">
        <li>
          <div>
            <strong>Building use ({use?.status ?? 'unknown'})</strong>
            <p className="plot-note">
              {use?.conditions?.length
                ? `${use.conditions.length} zoning ${use.conditions.length === 1 ? 'condition' : 'conditions'} below.`
                : useStatus === 'pass' ? `Allowed in ${zone?.subzone || zone?.code || 'this zone'} under the ${planNames[activePlan]}.`
                  : useStatus === 'fail' ? `Prohibited in ${zone?.subzone || zone?.code || 'this zone'} under the ${planNames[activePlan]}.`
                    : 'Verify zoning use permission.'}
            </p>
          </div>
          <StatusBadge status={useStatus} />
        </li>

        {use?.conditions?.map((condition, i) => {
          const checks = evaluateCondition(condition, scenario);
          return (
            <li key={`cond-${i}`} className="guide-check-expand">
              <details className="plot-rule">
                <summary><span>{condition.text}</span><StatusBadge status={statusOf(checks)} /></summary>
                <Results checks={checks} />
                <SourceLine source={use.source ?? zone?.rule?.source} rules={rules} unverified={!use.verified} />
              </details>
            </li>
          );
        })}

        <li>
          <div>
            <strong>FAR floor-area limit</strong>
            <p className="plot-note">
              {scenarioMaxArea !== null
                ? `${whole.format(simulatedTotal)} m² simulated vs ${whole.format(scenarioMaxArea)} m² budget.`
                : 'No numeric FAR cap in this plan table.'}
            </p>
          </div>
          <StatusBadge status={farStatus} />
        </li>

        <li>
          <div>
            <strong>Open ground · City plan (OSR)</strong>
            <p className="plot-note">
              {osrRequired !== null && zone?.osr != null
                ? `${whole.format(actualOpenGround)} m² open vs ≥ ${whole.format(osrRequired)} m² (${format(zone.osr)}% of floor area).`
                : 'No numeric OSR ratio in this plan table.'}
            </p>
          </div>
          <StatusBadge status={osrStatus} />
        </li>

        <li>
          <div>
            <strong>Open ground · Building law ({landOpenPct}% of land)</strong>
            <p className="plot-note">
              {whole.format(actualOpenGround)} m² open vs ≥ {whole.format(landOpenRequired)} m² ({landOpenPct}% of plot).
            </p>
          </div>
          <StatusBadge status={landOpenStatus} />
        </li>

        <li>
          <div>
            <strong>Building envelope setbacks</strong>
            <p className="plot-note">
              {envelope.error
                ? `Envelope error: ${envelope.error}`
                : emptyFloors > 0
                  ? `${emptyFloors} upper ${emptyFloors === 1 ? 'floor has' : 'floors have'} no space inside setbacks.`
                  : `All ${envelope.count} floors fit inside the modelled setbacks.`}
            </p>
          </div>
          <StatusBadge status={envelopeStatus} />
        </li>

        {activeControls.map(({ rule, result, status }) => (
          <li key={rule.id} className="guide-check-expand">
            <details className="plot-rule">
              <summary><span>{rule.title}</span><StatusBadge status={status} /></summary>
              <p>{rule.text}</p>
              {!!result.triggers.length && <Results checks={result.triggers} />}
              <Results checks={result.requirements} />
              <SourceLine source={rule.source} rules={rules} unverified={!rule.verified} />
            </details>
          </li>
        ))}

        {overlays.map(overlay => {
          const rule = rules.overlays.heightControl?.find(item => overlay.urls.includes(item.pdfUrl));
          return (
            <li key={`${overlay.code}:${overlay.site}`} className="guide-check-expand">
              <details className="plot-rule">
                <summary><span>Height overlay · {overlay.name || overlay.code}</span><StatusBadge status="review" /></summary>
                <p>{overlay.site}{rule?.maxHeightM != null ? ` · Height limit ${withUnit(rule.maxHeightM, 'm')}` : ' · No numeric limit in BMA layer.'}</p>
                {rule?.note && <p className="plot-note">{rule.note}</p>}
                {overlay.type === 7 && <p className="plot-note">Applies to some large retail buildings and signs.</p>}
                <small className="plot-source">{overlay.urls.map((url, i) =>
                  <a key={url} href={url} target="_blank" rel="noreferrer">Gazette{i > 0 ? ` (${i + 1})` : ''}</a>)}</small>
              </details>
            </li>
          );
        })}
      </ul>

      {inactiveControls.length > 0 && (
        <details className="plot-more">
          <summary>Rules not triggered at this size ({inactiveControls.length})</summary>
          <ul className="plot-rule-list">{inactiveControls.map(({ rule, result }) => <li key={rule.id}>
            <details className="plot-rule">
              <summary><span>{rule.title}</span><StatusBadge status="none" /></summary>
              <p>{rule.text}</p>
              {!!result.triggers.length && <Results checks={result.triggers} />}
              <SourceLine source={rule.source} rules={rules} unverified={!rule.verified} />
            </details>
          </li>)}</ul>
        </details>
      )}

      <details className="plot-more">
        <summary>Override proposal numbers for checks</summary>
        <div className="plot-inputs">
          <label className="plot-field">Floor area (m²)
            <input type="number" min="0" step="any" placeholder={whole.format(simulatedTotal)}
              value={overrides.floorArea} onChange={e => setOverrides({ ...overrides, floorArea: e.target.value })} />
          </label>
          <label className="plot-field">Height (m)
            <input type="number" min="0" step="any" placeholder={fmt1(envelope.count * FLOOR_HEIGHT)}
              value={overrides.height} onChange={e => setOverrides({ ...overrides, height: e.target.value })} />
          </label>
          <label className="plot-field">Setback (m)
            <input type="number" min="0" step="any"
              value={overrides.setback} onChange={e => setOverrides({ ...overrides, setback: e.target.value })} />
          </label>
          <label className="plot-field">Opposite road boundary (m)
            <input type="number" min="0" step="any"
              value={overrides.oppositeBoundary} onChange={e => setOverrides({ ...overrides, oppositeBoundary: e.target.value })} />
          </label>
        </div>
      </details>

      {!!zone?.rule?.notes?.length && (
        <details className="plot-more">
          <summary>Plan notes ({zone.rule.notes.length})</summary>
          {zone.rule.notes.map((note, i) => <p className="plot-note" key={i}>{note}</p>)}
        </details>
      )}

      <div className="guide-source-footer">
        <SourceLine source={zone?.rule?.source} rules={rules} />
        <p className="plot-note">{rules.meta.disclaimer} Map data · BMA, Department of Lands, OpenStreetMap contributors.</p>
      </div>

      <div className="guide-nav">
        <button type="button" onClick={onBack}>← Building</button>
        <span className="plot-note">3 of 3 · Rules &amp; checks</span>
      </div>
    </section>
  );
}

export default function PlotResults({
  selection, data, rules, stub, editing, busy, message,
  onFocus, onStartDrawing, onStartCombining, onToggleEditing, onClear, onBuilding, onView3d,
}: {
  selection: Selection;
  data: PlotData;
  rules: Rules;
  stub: boolean;
  editing: boolean;
  busy: boolean;
  message: string;
  onFocus: () => void;
  onStartDrawing: () => void;
  onStartCombining: () => void;
  onToggleEditing: () => void;
  onClear: () => void;
  onBuilding: (building?: FeatureCollection, plot?: Polygon, openGround?: FeatureCollection) => void;
  onView3d: (center: [number, number]) => void;
}) {
  const view = useMemo(() => inspectPlot(selection.polygon, selection.clicked, data, rules), [selection, data, rules]);
  const [step, setStep] = useState<Step>(2);
  const [activePlan, setActivePlan] = useState<Plan>(view.zoning[0]?.plan ?? '2556');
  const [buildingType, setBuildingType] = useState(() => {
    if ((selection.kind === 'combined' || view.area >= 1200) && rules.buildingTypes.some(t => t.id === 'condo')) {
      return 'condo';
    }
    return rules.buildingTypes[0].id;
  });
  const [widthOverride, setWidthOverride] = useState('');
  const [designMode, setDesignMode] = useState<'generative' | 'manual'>('generative');
  const [goal, setGoal] = useState<GenerativeGoal>('balanced');
  const [variation, setVariation] = useState(0);
  const [selectedDesignId, setSelectedDesignId] = useState<string | null>(null);
  const [floorCount, setFloorCount] = useState(DEFAULT_FLOORS);
  const [coveragePct, setCoveragePct] = useState(MAX_COVERAGE_PCT);
  const [selectedBonuses, setSelectedBonuses] = useState<Set<number>>(() => new Set());
  const [overrides, setOverrides] = useState({ floorArea: '', height: '', setback: '', oppositeBoundary: '' });
  const bodyRef = useRef<HTMLDivElement>(null);
  const roadInputRef = useRef<HTMLInputElement>(null);

  const primary = view.roads[0];
  const defaultWidth = primary?.bmaWidth ?? primary?.dolWidth ?? null;
  const parsedOverride = widthOverride ? inputNumber(widthOverride) : null;
  const width = widthOverride ? (parsedOverride !== null && parsedOverride > 0 ? parsedOverride : null) : defaultWidth;
  const roadConflict = !!primary?.conflict && widthOverride === '';
  const roadNeedsInput = width === null || roadConflict;

  const plot = useMemo(() => selection.polygon.map(ring => ring.map(toMetres)), [selection]);
  const sideRoads = view.roads.map((road, i) => ({
    id: road.id,
    name: road.english || road.name || 'Unnamed public way',
    edges: road.edges,
    width: i === 0 ? width : road.bmaWidth ?? road.dolWidth ?? null,
  }));
  const roadKey = JSON.stringify(sideRoads);
  const sides = useMemo(() => plotSides(plot, sideRoads), [plot, roadKey]);

  const activeShares = view.zoning.find(s => s.plan === activePlan) ?? view.zoning[0];
  const zone = mainRow(activeShares);
  const baseMaxArea = activeShares?.rows.length && activeShares.rows.every(row => row.floorArea !== null)
    ? activeShares.rows.reduce((sum, row) => sum + row.floorArea!, 0) : null;
  const availableBonuses = zone?.rule?.bonuses?.length ?? 0;
  const activeBonusCount = [...selectedBonuses].filter(i => i < availableBonuses).length;
  const bonusPct = Math.min(MAX_BONUS_PCT, activeBonusCount * BONUS_STEP_PCT);
  const scenarioMaxArea = baseMaxArea !== null ? baseMaxArea * (1 + bonusPct / 100) : null;

  const designs = useMemo<GeneratedDesign[]>(() => {
    try {
      return generateDesigns({
        plot,
        sides,
        inspection: view,
        rules,
        activePlan,
        buildingType,
        roadWidth: width,
        farBonusPct: bonusPct,
        goal,
        variation,
      });
    } catch (error) {
      console.error('Generative design engine failed', error);
      return [];
    }
  }, [plot, sides, view, rules, activePlan, buildingType, width, bonusPct, goal, variation]);

  const activeDesign = designMode === 'generative'
    ? (designs.find(design => design.id === selectedDesignId) ?? designs[0] ?? null)
    : null;

  const envelope = useMemo<Envelope>(() => {
    try {
      return { count: floorCount, sides, floors: buildFloors(plot, sides, floorCount, coveragePct) };
    } catch (error) {
      return { count: floorCount, sides, floors: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [plot, sides, floorCount, coveragePct]);

  const building = useMemo(
    () => (activeDesign ? designToGeoJSON(activeDesign) : floorsToGeoJSON(envelope.floors)),
    [activeDesign, envelope],
  );
  const openGroundGeo = useMemo(
    () => (activeDesign ? openGroundToGeoJSON(activeDesign) : undefined),
    [activeDesign],
  );

  useEffect(() => { onBuilding(building, selection.polygon, openGroundGeo); }, [building, selection, openGroundGeo, onBuilding]);
  useEffect(() => () => onBuilding(undefined), [onBuilding]);

  const manualTotal = totalArea(envelope.floors);
  const manualHeight = floorCount * FLOOR_HEIGHT;
  const manualGround = envelope.floors[0]?.area ?? 0;

  const simulatedTotal = activeDesign ? activeDesign.metrics.gfaM2 : manualTotal;
  const simulatedHeight = activeDesign ? activeDesign.metrics.heightM : manualHeight;
  const groundArea = activeDesign ? activeDesign.metrics.footprintM2 : manualGround;
  const actualOpenGround = activeDesign ? activeDesign.metrics.openGroundM2 : Math.max(0, view.area - manualGround);
  const osrPct = zone?.osr ?? null;
  const osrRequired = osrPct !== null ? (osrPct / 100) * simulatedTotal : null;
  const landOpenPct = requiredLandOpenPct(buildingType, simulatedHeight);
  const landOpenRequired = (landOpenPct / 100) * view.area;
  const osrFails = osrRequired !== null && actualOpenGround + 0.5 < osrRequired;
  const landOpenFails = actualOpenGround + 0.5 < landOpenRequired;
  const openGroundFails = osrFails || landOpenFails;

  // Estimate the highest coverage % (in [20, 99]) that meets both OSR and the land open-space rule (for manual mode).
  const fitCoveragePct = useMemo(() => {
    if (!openGroundFails || manualGround <= 0) return null;
    const fullGround = manualGround / (coveragePct / 100);
    if (fullGround <= 0) return null;
    const effectiveFloors = manualTotal / manualGround;
    const maxForLand = view.area * (1 - landOpenPct / 100);
    const maxForOsr = osrPct !== null ? view.area / (1 + (osrPct / 100) * effectiveFloors) : Infinity;
    const targetGround = Math.min(maxForLand, maxForOsr);
    const pct = Math.floor((targetGround / fullGround) * 100) - 1;
    if (pct < MIN_COVERAGE_PCT) return null;
    return Math.min(MAX_COVERAGE_PCT - 1, pct);
  }, [openGroundFails, manualGround, coveragePct, manualTotal, view.area, landOpenPct, osrPct]);

  const handleApplyManual = (design: GeneratedDesign) => {
    const targetFloors = Math.min(MAX_FLOORS, Math.max(1, design.metrics.floors));
    setFloorCount(targetFloors);
    try {
      const fullFloors = buildFloors(plot, sides, targetFloors, 100);
      const fullGround = fullFloors[0]?.area ?? 0;
      if (fullGround > 0) {
        const approxPct = Math.round((design.metrics.footprintM2 / fullGround) * 100);
        setCoveragePct(Math.max(MIN_COVERAGE_PCT, Math.min(MAX_COVERAGE_PCT, approxPct)));
      }
    } catch {
      setCoveragePct(MAX_COVERAGE_PCT);
    }
    setDesignMode('manual');
  };

  const widestRoadWidth = useMemo(() => {
    const widths = sideRoads.map(r => r.width).filter((w): w is number => w !== null && w > 0);
    return widths.length ? Math.max(...widths) : null;
  }, [roadKey]);
  const scenarioWidth = widthOverride
    ? (width !== null && width > 0 ? width : null)
    : widestRoadWidth;
  const scenario: Scenario = {
    width: scenarioWidth,
    floorArea: overrides.floorArea ? inputNumber(overrides.floorArea) : simulatedTotal,
    height: overrides.height ? inputNumber(overrides.height) : simulatedHeight,
    stationDistance: view.station?.distance ?? null,
    frontage: primary?.frontage ?? null,
    setback: inputNumber(overrides.setback),
    distanceToOppositeRoadBoundary: inputNumber(overrides.oppositeBoundary),
  };

  // Compute live top-bar status verdict from use, FAR, open ground, setbacks, road width, and building control checks.
  const activeUse = zone?.rule?.uses?.find(u => u.buildingType === buildingType);
  const useConditionFail = activeUse?.conditions?.some(c => statusOf(evaluateCondition(c, scenario)) === 'fail') ?? false;
  const controlFail = rules.buildingControl.some(rule => {
    const res = evaluateBuildingControl(rule, scenario, buildingType);
    return res && res.applies !== 'no' && statusOf(res.requirements) === 'fail';
  });
  const emptyFloors = activeDesign
    ? 0
    : envelope.count - envelope.floors.filter(f => f.polygons.length > 0).length;
  const hasFail = activeUse?.status === 'prohibited' || useConditionFail || controlFail || openGroundFails
    || (scenarioMaxArea !== null && simulatedTotal > scenarioMaxArea + 1)
    || (!activeDesign && (!!envelope.error || emptyFloors > 0))
    || (activeDesign?.compliance.status === 'fail');
  const verdict = hasFail
    ? { label: 'Fails a check', tone: 'fail' as const }
    : roadConflict
      ? { label: 'Width conflict', tone: 'unknown' as const }
      : width === null
        ? { label: 'Needs road width', tone: 'unknown' as const }
        : activeDesign?.compliance.status === 'pass'
          ? { label: 'Compliant', tone: 'pass' as const }
          : { label: 'Review checks', tone: 'unknown' as const };

  const handleSelectBuildingType = (nextType: string) => {
    setBuildingType(nextType);
    setSelectedDesignId(null);
  };
  const handleSelectGoal = (nextGoal: GenerativeGoal) => {
    setGoal(nextGoal);
    setSelectedDesignId(null);
  };

  const goStep = (next: Step) => {
    setStep(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };
  const jumpToRoad = () => {
    goStep(1);
    requestAnimationFrame(() => roadInputRef.current?.focus());
  };
  const toggleBonus = (index: number) => {
    setSelectedBonuses(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };
  const handleView3d = () => {
    const [x0, y0, x1, y1] = bounds(selection.polygon);
    onView3d([(x0 + x1) / 2, (y0 + y1) / 2]);
  };
  const kind = kindTitle(selection);
  const zoneLabel = zone ? (zone.subzone || zone.code) : 'Unzoned';
  const radius = rules.overlays.stationRadiusM ?? 500;

  return (
    <>
      <header className="guide-status-bar">
        <div className="guide-site">
          <span className="guide-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
              <path d="M3 5.5 8 3l8.5 2.4-.6 9-6.3 2.5-6.7-3z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <circle cx="3" cy="5.5" r="1.1" fill="currentColor" /><circle cx="16.5" cy="5.4" r="1.1" fill="currentColor" />
              <circle cx="15.9" cy="14.4" r="1.1" fill="currentColor" /><circle cx="9.6" cy="16.9" r="1.1" fill="currentColor" />
            </svg>
          </span>
          <div className="guide-site-text">
            <span className="guide-eyebrow">{kind}</span>
            <div className="guide-site-line">
              <strong data-testid="plot-area">{whole.format(view.area)} m²</strong>
              <span className="guide-sep">·</span>
              <span>{zoneLabel}</span>
            </div>
          </div>
        </div>
        <div className="guide-live">
          <span className={`guide-verdict plot-badge plot-${verdict.tone}`}>{verdict.label}</span>
          <div className="guide-live-area">
            <small>FLOOR AREA</small>
            <strong data-testid="building-area">{whole.format(simulatedTotal)} m²</strong>
          </div>
          <button type="button" className="plot-close" aria-label="Clear selected plot" onClick={onClear}>×</button>
        </div>
      </header>

      <nav className="guide-steps" role="tablist" aria-label="Plot feasibility steps">
        <button type="button" role="tab" id="guide-tab-1" aria-controls="guide-panel-1" aria-selected={step === 1}
          className="guide-step-tab" onClick={() => goStep(1)}>
          <span className="guide-step-num">1</span>
          <span>Site &amp; road</span>
          {roadNeedsInput && <span className="guide-pending-dot" aria-label="Road width needs attention" />}
        </button>
        <button type="button" role="tab" id="guide-tab-2" aria-controls="guide-panel-2" aria-selected={step === 2}
          className="guide-step-tab" onClick={() => goStep(2)}>
          <span className="guide-step-num">2</span>
          <span>Building</span>
        </button>
        <button type="button" role="tab" id="guide-tab-3" aria-controls="guide-panel-3" aria-selected={step === 3}
          className="guide-step-tab" onClick={() => goStep(3)}>
          <span className="guide-step-num">3</span>
          <span>Rules &amp; checks</span>
        </button>
      </nav>

      <div ref={bodyRef} className="plot-body guide-body" aria-busy={busy}>
        {message && <p className="plot-notice" role="status">{message}</p>}
        {editing && (
          <div className="guide-editing-bar" role="status">
            <span>Drag a corner or use arrow keys to adjust.</span>
            <button type="button" className="plot-filled" onClick={onToggleEditing}>Done editing</button>
          </div>
        )}
        {step === 1 && (
          <StepSite
            selection={selection}
            view={view}
            primary={primary}
            defaultWidth={defaultWidth}
            width={width}
            widthOverride={widthOverride}
            setWidthOverride={setWidthOverride}
            roadInputRef={roadInputRef}
            editing={editing}
            onFocus={onFocus}
            onToggleEditing={onToggleEditing}
            onStartDrawing={onStartDrawing}
            onStartCombining={onStartCombining}
            onNext={() => goStep(2)}
            radius={radius}
          />
        )}
        {step === 2 && (
          <StepBuilding
            rules={rules}
            activeShares={activeShares}
            activePlan={activePlan}
            buildingType={buildingType}
            setBuildingType={handleSelectBuildingType}
            designMode={designMode}
            setDesignMode={setDesignMode}
            designs={designs}
            activeDesign={activeDesign}
            onSelectDesign={setSelectedDesignId}
            goal={goal}
            setGoal={handleSelectGoal}
            variation={variation}
            onNextVariation={() => setVariation(v => v + 1)}
            onApplyManual={handleApplyManual}
            envelope={envelope}
            floorCount={floorCount}
            setFloorCount={setFloorCount}
            coveragePct={coveragePct}
            setCoveragePct={setCoveragePct}
            plotArea={view.area}
            depth={view.depth}
            roadWidth={width}
            roadNeedsInput={roadNeedsInput}
            roadConflict={roadConflict}
            scenarioMaxArea={scenarioMaxArea}
            bonusPct={bonusPct}
            osrPct={osrPct}
            landOpenPct={landOpenPct}
            actualOpenGround={actualOpenGround}
            osrRequired={osrRequired}
            landOpenRequired={landOpenRequired}
            openGroundFails={openGroundFails}
            fitCoveragePct={fitCoveragePct}
            onView3d={handleView3d}
            onJumpRoad={jumpToRoad}
            onBack={() => goStep(1)}
            onNext={() => goStep(3)}
          />
        )}
        {step === 3 && (
          <StepRules
            view={view}
            rules={rules}
            stub={stub}
            activePlan={activePlan}
            setActivePlan={setActivePlan}
            buildingType={buildingType}
            scenario={scenario}
            selectedBonuses={selectedBonuses}
            toggleBonus={toggleBonus}
            bonusPct={bonusPct}
            baseMaxArea={baseMaxArea}
            scenarioMaxArea={scenarioMaxArea}
            envelope={activeDesign
              ? {
                count: activeDesign.metrics.floors,
                sides,
                floors: activeDesign.floors.map(f => ({ base: f.base, top: f.top, area: f.area, polygons: f.polygons })),
              }
              : envelope}
            simulatedTotal={simulatedTotal}
            actualOpenGround={actualOpenGround}
            osrRequired={osrRequired}
            landOpenPct={landOpenPct}
            landOpenRequired={landOpenRequired}
            overrides={overrides}
            setOverrides={setOverrides}
            onBack={() => goStep(2)}
          />
        )}
      </div>
    </>
  );
}
