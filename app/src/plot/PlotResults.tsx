import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Plan, PlotData } from './data';
import type { XY } from './extent';
import { bounds, toMetres } from './geometry';
import type { Polygon } from './geometry';
import { buildFloors, FLOOR_HEIGHT, floorsToGeoJSON, HIGH_RISE_M, plotSides, sideGap, slopeRoad } from './envelope';
import type { Floor, Side, SideRoad } from './envelope';
import { inspectPlot } from './inspect';
import type { Inspection } from './inspect';
import { evaluateBuildingControl, evaluateCondition } from './rules';
import type { Check, Rules, Scenario, Source, Use } from './rules';

type Selection = { polygon: Polygon; clicked?: XY; kind: 'block' | 'lot' | 'parcel' | 'edited' | 'drawn' };
type Shares = Inspection['zoning'][number];
type Row = Shares['rows'][number];
type Tab = 'plot' | 'road' | 'zoning' | 'building' | 'checks';
type Envelope = { count: number; floors: Floor[]; sides: Side[]; error?: string };
type Status = 'fail' | 'pass' | 'review' | 'none';

const planNames: Record<Plan, string> = { '2556': '2013 plan', '2568-draft': '2568 draft' };
const planNotes: Record<Plan, string> = { '2556': 'in force', '2568-draft': 'proposed' };
const plotLabels: Record<Selection['kind'], [string, string]> = {
  block: ['Estimated block', 'City block, not a legal parcel.'],
  lot: ['Estimated lot', 'Land nearest to one building. Not a legal parcel. Drag the corners to fit the real plot.'],
  parcel: ['BMA outline', 'Land-ownership outline from the BMA city data layer. Not a title deed. Reuse rights not confirmed.'],
  edited: ['Edited estimate', 'Not a legal parcel.'],
  drawn: ['Custom outline', 'Check the boundaries against a land survey.'],
};
const useBadge: Record<Use['status'], string> = { allowed: 'pass', prohibited: 'fail', conditional: 'unknown', unknown: 'unknown' };
const statusText: Record<Status, string> = { fail: 'Fails', pass: 'Passes', review: 'Needs review', none: 'Does not apply' };
const tabs: [Tab, string][] = [['plot', 'Plot'], ['road', 'Road'], ['zoning', 'Zoning'], ['building', 'Building'], ['checks', 'Checks']];
const DEFAULT_FLOORS = 7; // 22.4 m: just under the high-rise limit
const MAX_FLOORS = 80;

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const format = (value: number) => number.format(value);
const withUnit = (value: number | null, unit: string) => value === null ? 'Unknown' : `${format(value)} ${unit}`;
const inputNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const mainRow = (shares?: Shares) => shares?.rows.reduce<Row | undefined>((best, row) => !best || row.share > best.share ? row : best, undefined);
const statusOf = (checks: Check[]): Status => checks.some(c => c.outcome === 'fail') ? 'fail'
  : checks.length && checks.every(c => c.outcome === 'pass') ? 'pass' : 'review';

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

function Stat({ label, value, sub, testId }: { label: string; value: string; sub?: ReactNode; testId?: string }) {
  return <div className="plot-stat"><dt>{label}</dt><dd data-testid={testId}>{value}</dd>{sub && <dd className="plot-note">{sub}</dd>}</div>;
}

function Summary({ selection, view, width, widthSource, inForce, building, setBuilding, rules, open, envelope }: {
  selection: Selection; view: Inspection; width: number | null; widthSource: string; inForce?: Shares;
  building: string; setBuilding: (id: string) => void; rules: Rules; open: (tab: Tab) => void; envelope: Envelope;
}) {
  const [kind, note] = plotLabels[selection.kind];
  const primary = view.roads[0];
  const zone = mainRow(inForce);
  const use = zone?.rule?.uses?.find(item => item.buildingType === building);
  return <section className="plot-summary" aria-label="Summary">
    <p className="plot-kind"><span className="plot-badge plot-unknown">{kind}</span> <span className="plot-note">{note}</span></p>
    <dl className="plot-stats">
      <Stat label="Area" value={`${whole.format(view.area)} m²`} testId="plot-area" />
      <Stat label="Frontage" value={withUnit(primary?.frontage ?? null, 'm')} />
      <Stat label="Road width" value={withUnit(width, 'm')} sub={widthSource} />
    </dl>
    <button type="button" className="plot-link-row" onClick={() => open('road')}>
      <span><strong>{primary ? primary.english || primary.name || 'Unnamed public way' : 'No road found within 3 m'}</strong></span>
      {primary?.conflict && <span className="plot-badge plot-fail">width conflict</span>}
      <span aria-hidden="true">›</span>
    </button>
    <button type="button" className="plot-link-row plot-zone-row" onClick={() => open('zoning')}>
      {zone ? <span>
        <strong>{zone.subzone || zone.code}</strong> {zone.category}
        <span className="plot-note"> · {inForce && planNames[inForce.plan]}{inForce && inForce.rows.length > 1 ? ` · ${inForce.rows.length} zones` : ''}</span>
        <span className="plot-zone-figures">FAR {zone.far === null ? '?' : format(zone.far)} · OSR {zone.osr === null ? '?' : `${format(zone.osr)}%`} · Max floor area {zone.floorArea === null ? '?' : `${whole.format(zone.floorArea)} m²`}</span>
      </span> : <span>No zone covers this plot</span>}
      <span aria-hidden="true">›</span>
    </button>
    <button type="button" className="plot-link-row" onClick={() => open('building')}>
      <span><strong>Allowed building</strong>{' '}
        <span className="plot-zone-figures">{envelope.count} floors · {whole.format(totalArea(envelope.floors))} m² floor area</span></span>
      <span aria-hidden="true">›</span>
    </button>
    <div className="plot-use">
      <label className="plot-field plot-inline">Building type
        <select value={building} onChange={event => setBuilding(event.target.value)}>
          {rules.buildingTypes.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
        </select>
      </label>
      <span className={`plot-badge plot-big plot-${useBadge[use?.status ?? 'unknown']}`} data-testid="plot-use">{use?.status ?? 'unknown'}</span>
    </div>
  </section>;
}

function PlotTab({ selection, view }: { selection: Selection; view: Inspection }) {
  return <>
    <h3>Plot outline and dimensions</h3>
    <dl className="plot-facts plot-metrics">
      <div><dt>Area</dt><dd>{withUnit(view.area, 'm²')}</dd></div>
      <div><dt>Perimeter</dt><dd>{withUnit(view.perimeter, 'm')}</dd></div>
      <div><dt>Depth</dt><dd>{withUnit(view.depth, 'm')}</dd></div>
      <div><dt>Corners</dt><dd>{view.sides[0]?.length ?? 0}</dd></div>
    </dl>
    <p className="plot-note">{plotLabels[selection.kind][1]}</p>
    {view.touchedStudyEdge && <p className="plot-warning">The outline touches the study boundary. The block can be cut short.</p>}
    <details className="plot-more"><summary>Side lengths</summary>
      {view.sides.map((sides, i) => <Fragment key={i}>
        {view.sides.length > 1 && <p>{i === 0 ? 'Outer boundary' : `Inner ring ${i}`}</p>}
        <ol className="plot-sides">{sides.map((side, j) => <li key={j}>{withUnit(side, 'm')}</li>)}</ol>
      </Fragment>)}
    </details>
  </>;
}

function RoadTab({ roads, override, setOverride }: { roads: Inspection['roads']; override: string; setOverride: (value: string) => void }) {
  const primary = roads[0];
  const defaultWidth = primary?.bmaWidth ?? primary?.dolWidth ?? null;
  return <>
    <h3>Road</h3>
    {!roads.length && <p className="plot-note">No mapped road within 3 m of the plot.</p>}
    {roads.map((road, i) => <article className="plot-road" key={road.id}>
      <div className="plot-road-name"><strong>{road.english || road.name || 'Unnamed public way'}</strong>
        {i === 0 && <span className="plot-badge">Primary</span>}</div>
      {road.english && road.name && road.english !== road.name && <p className="plot-note" lang="th">{road.name}</p>}
      <dl className="plot-facts plot-three">
        <div><dt>Frontage</dt><dd>{withUnit(road.frontage, 'm')}</dd></div>
        <div><dt>BMA width</dt><dd>{withUnit(road.bmaWidth, 'm')}</dd></div>
        <div><dt>DOL width</dt><dd>{withUnit(road.dolWidth, 'm')}</dd></div>
      </dl>
      {road.conflict && <p className="plot-warning">Width class conflict. The BMA and DOL widths are on different sides of a rule limit. Enter the width to use.</p>}
      {(road.estimatedFrontage > 0.5 || road.duplicateWidths.length > 1) && <p className="plot-note">
        {road.estimatedFrontage > 0.5 && `${withUnit(road.estimatedFrontage, 'm')} of frontage uses an estimated road edge. `}
        {road.duplicateWidths.length > 1 && `Nearby BMA records: ${road.duplicateWidths.map(w => withUnit(w, 'm')).join(', ')}.`}
      </p>}
    </article>)}
    <label className="plot-field">Width to use (m)
      <input name="road-width" type="number" min="0.01" step="any" value={override} onChange={event => setOverride(event.target.value)}
        placeholder={defaultWidth === null ? 'Enter width' : format(defaultWidth)} />
    </label>
    {override !== '' && !(Number(override) > 0) && <p className="plot-warning">Enter a width greater than zero.</p>}
    <p className="plot-note">BMA width: from the city road records. DOL width: measured from the land-office road polygon.</p>
  </>;
}

function ZoneDetails({ shares, rules, building, scenario }: { shares: Shares; rules: Rules; building: string; scenario: Scenario }) {
  return <div className="plot-plan">
    {!shares.rows.length && <p className="plot-note">No zone polygon covers this outline.</p>}
    {shares.rows.map((row, index) => {
      const use = row.rule?.uses?.find(item => item.buildingType === building);
      return <div className="plot-zone" key={`${row.code}:${row.subzone}:${index}`}>
        <div className="plot-zone-code"><strong>{row.subzone || row.code}</strong><span>{row.category || 'Unknown category'}</span>
          <span className="plot-share">{format(row.share)}% of plot</span></div>
        <dl className="plot-facts">
          <div><dt>FAR</dt><dd>{row.far === null ? 'Unknown' : format(row.far)}</dd></div>
          <div><dt>OSR</dt><dd>{row.osr === null ? 'Unknown' : `${format(row.osr)}%`}</dd></div>
          <div><dt>Max floor area</dt><dd>{withUnit(row.floorArea, 'm²')}</dd></div>
          <div><dt>Min open space</dt><dd>{withUnit(row.openSpace, 'm²')}</dd></div>
        </dl>
        <SourceLine source={row.rule?.source} rules={rules} />
        {row.mismatch && <p className="plot-warning">The map layer gives FAR {row.layerFar ?? 'unknown'} and OSR {row.layerOsr === null ? 'unknown' : `${row.layerOsr}%`}. The numbers above use the rule table.</p>}
        <div className="plot-use-line"><span>Building use</span><span className={`plot-badge plot-${useBadge[use?.status ?? 'unknown']}`}>{use?.status ?? 'unknown'}</span></div>
        {!!use?.conditions?.length && <ul className="plot-rule-list">{use.conditions.map((condition, i) => {
          const checks = evaluateCondition(condition, scenario);
          return <li key={i}><details className="plot-rule">
            <summary><span>{condition.text}</span><StatusBadge status={statusOf(checks)} /></summary>
            <Results checks={checks} />
            <SourceLine source={use.source ?? row.rule?.source} rules={rules} unverified={!use.verified} />
          </details></li>;
        })}</ul>}
        {!!row.rule?.bonuses?.length && <details className="plot-more plot-bonuses">
          <summary>FAR bonuses ({row.rule.bonuses.length})</summary>
          <ul className="plot-rule-list">{row.rule.bonuses.map((bonus, i) => <li key={i}>
            <p>{bonus.farBonusPct != null && <strong>+{bonus.farBonusPct}% · </strong>}{bonus.text}</p>
            {bonus.condition && <p className="plot-note">{bonus.condition}</p>}
            <SourceLine source={bonus.source ?? row.rule?.source} rules={rules} unverified={!bonus.verified} />
          </li>)}</ul>
        </details>}
        {!!row.rule?.notes?.length && <details className="plot-more">
          <summary>Plan notes ({row.rule.notes.length})</summary>
          {row.rule.notes.map((note, i) => <p className="plot-note" key={i}>{note}</p>)}
        </details>}
      </div>;
    })}
    {shares.uncovered >= 0.1 && <p className="plot-note">{withUnit(shares.uncovered, 'm²')} is outside the mapped zones.</p>}
    {shares.overlap >= 0.1 && <p className="plot-warning">Mapped zones overlap by {withUnit(shares.overlap, 'm²')}.</p>}
    {shares.rows.length > 1 && <p className="plot-note">Each floor area uses only the land inside that zone.</p>}
  </div>;
}

function ZoningTab({ view, rules, building, scenario, stub }: { view: Inspection; rules: Rules; building: string; scenario: Scenario; stub: boolean }) {
  const [plan, setPlan] = useState<Plan>(view.zoning[0]?.plan ?? '2556');
  const selected = view.zoning.find(shares => shares.plan === plan) ?? view.zoning[0];
  const radius = rules.overlays.stationRadiusM ?? 500;
  const cells = (pick: (row: Row) => string) => view.zoning.map(shares => {
    const row = mainRow(shares);
    return <td key={shares.plan}>{row ? pick(row) : '—'}</td>;
  });
  const overlays = [...new Map(view.height.map(overlay => [`${overlay.code}:${overlay.site}`, overlay])).values()];
  return <>
    <h3>Zoning rules</h3>
    {stub && <p className="plot-notice">Fallback rule table. Use conditions and draft ratios are not available.</p>}
    <table className="plot-compare">
      <thead><tr><th scope="col"></th>{view.zoning.map(shares => <th scope="col" key={shares.plan}>
        {planNames[shares.plan]}<small>{planNotes[shares.plan]}</small></th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Zone</th>{cells(row => row.subzone || row.code)}</tr>
        <tr><th scope="row">FAR</th>{cells(row => row.far === null ? '?' : format(row.far))}</tr>
        <tr><th scope="row">OSR</th>{cells(row => row.osr === null ? '?' : `${format(row.osr)}%`)}</tr>
        <tr><th scope="row">Max floor</th>{cells(row => row.floorArea === null ? '?' : `${whole.format(row.floorArea)} m²`)}</tr>
        <tr><th scope="row">Use</th>{cells(row => row.rule?.uses?.find(item => item.buildingType === building)?.status ?? 'unknown')}</tr>
      </tbody>
    </table>
    {view.station && <p className="plot-station plot-note"><strong>{view.station.name}</strong> station · {withUnit(view.station.distance, 'm')} straight-line to {view.station.kind}.
      {' '}{view.station.distance <= radius ? 'Within' : 'Beyond'} {radius} m.</p>}
    <div className="plot-segment" role="group" aria-label="Plan details">
      {view.zoning.map(shares => <button type="button" key={shares.plan} aria-pressed={shares.plan === selected?.plan}
        onClick={() => setPlan(shares.plan)}>{planNames[shares.plan]}</button>)}
    </div>
    {selected && <ZoneDetails shares={selected} rules={rules} building={building} scenario={scenario} />}
    {!!overlays.length && <details className="plot-more">
      <summary>Height-control areas ({overlays.length})</summary>
      {overlays.map(overlay => {
        const rule = rules.overlays.heightControl?.find(item => overlay.urls.includes(item.pdfUrl));
        return <div className="plot-zone" key={`${overlay.code}:${overlay.site}`}>
          <p><strong>{overlay.name || overlay.code}</strong> {overlay.site}</p>
          {overlay.type === 7 && <p className="plot-note">Applies to some large retail buildings and signs.</p>}
          <p className="plot-note">{rule?.maxHeightM != null ? `Height limit · ${withUnit(rule.maxHeightM, 'm')}` : 'The BMA layer gives no height limit.'}</p>
          {rule?.note && <p className="plot-note">{rule.note}</p>}
          <small className="plot-source">{overlay.urls.map((url, i) =>
            <a key={url} href={url} target="_blank" rel="noreferrer">Gazette{i > 0 ? ` (${i + 1})` : ''}</a>)}</small>
        </div>;
      })}
    </details>}
  </>;
}

const sideCount = (n: number) => `${n} ${n === 1 ? 'side' : 'sides'}`;
const totalArea = (floors: Floor[]) => floors.reduce((sum, floor) => sum + floor.area, 0);

function gapText(side: Side, height: number, slope?: SideRoad) {
  const ground = sideGap(side, FLOOR_HEIGHT, height, slope);
  const top = sideGap(side, height, height, slope);
  return ground === top ? `${format(ground)} m` : `${format(ground)} → ${format(top)} m`;
}

function BuildingTab({ envelope, setCount, maxFloorArea, onView3d }: {
  envelope: Envelope; setCount: (count: number) => void; maxFloorArea: number | null; onView3d: () => void;
}) {
  const { count, floors, sides, error } = envelope;
  const height = count * FLOOR_HEIGHT;
  const total = totalArea(floors);
  const slope = slopeRoad(sides);
  const roads = [...new Map(sides.flatMap(side => side.road ? [[side.road.id, side] as const] : [])).values()];
  const neighbour = sides.find(side => !side.road);
  const count1 = (test: (side: Side) => boolean) => sides.filter(test).length;
  return <>
    <h3>Allowed building</h3>
    <p className="plot-note">The green floors on the map show where a building can go. Each floor keeps the legal gap from each side of the plot.</p>
    <label className="plot-field">Floors · {count} ({format(height)} m high)
      <input type="range" min="1" max={MAX_FLOORS} step="1" value={count} onChange={event => setCount(Number(event.target.value))} />
    </label>
    <div className="plot-actions plot-building-actions"><button type="button" className="plot-filled" onClick={onView3d}>View in 3D</button></div>
    {error && <p className="plot-warning">Could not calculate the floors ({error}).</p>}
    <dl className="plot-facts plot-metrics">
      <div><dt>Height</dt><dd>{format(height)} m</dd></div>
      <div><dt>Floors with space</dt><dd>{floors.filter(floor => floor.polygons.length).length} of {count}</dd></div>
      <div><dt>Ground floor</dt><dd>{whole.format(floors[0]?.area ?? 0)} m²</dd></div>
      <div><dt>Total floor area</dt><dd data-testid="building-area">{whole.format(total)} m²</dd></div>
    </dl>
    {height >= HIGH_RISE_M && <p className="plot-note">The building is {HIGH_RISE_M} m or higher, so it is a high-rise. It must keep 6 m from all sides.</p>}
    {maxFloorArea !== null && (total > maxFloorArea
      ? <p className="plot-warning">This is more than the zoning allows ({whole.format(maxFloorArea)} m² from the FAR). Use fewer floors.</p>
      : <p className="plot-note">The zoning allows up to {whole.format(maxFloorArea)} m² of floor area (FAR).</p>)}
    <h4>Gaps from the plot sides</h4>
    <ul className="plot-checks">
      {roads.map(side => <li key={side.road!.id}>
        <span>{side.road!.name} · {side.road!.width === null ? 'width unknown' : `${format(side.road!.width)} m wide`} · {sideCount(count1(item => item.road?.id === side.road!.id))}</span>
        <strong>{gapText(side, height, slope)}</strong>
      </li>)}
      {neighbour && <li><span>Neighbour · {sideCount(count1(side => !side.road))}</span><strong>{gapText(neighbour, height, slope)}</strong></li>}
    </ul>
    {slope && <p className="plot-note">Height slope from {slope.name}: a floor h metres high keeps h ÷ 2 − {slope.width === null ? 'W' : format(slope.width)} m from this road. An arrow shows the gap at the ground floor and at the top floor.</p>}
    {roads.some(side => side.road!.width === null) && <p className="plot-warning">A road has no known width. Its gap uses the largest value. Enter the width in the Road tab.</p>}
    <details className="plot-more"><summary>How this is calculated</summary>
      <ul className="plot-rule-list">
        <li><p>Road side: 6 m from the centre line if the road is under 10 m wide, one tenth of the width if 10–20 m, 2 m if wider (MR 55 cl. 41).</p></li>
        <li><p>Height: at most two times the distance to the far side of the widest road (MR 55 cl. 44 and 46).</p></li>
        <li><p>Neighbour side: 2 m up to 9 m high, 3 m above (MR 55 cl. 50). This assumes walls with windows.</p></li>
        <li><p>High-rise, {HIGH_RISE_M} m or higher: 6 m on all sides (MR 33 cl. 4).</p></li>
        <li><p>Each floor is {format(FLOOR_HEIGHT)} m high. The floor shape removes every point that is too near a side (exact distance), so inside corners can be round.</p></li>
        <li><p>Not included: the 4 m corner cut, balconies, parking and fire access.</p></li>
      </ul>
    </details>
  </>;
}

function StatusBadge({ status }: { status: Status }) {
  const tone = status === 'review' ? 'unknown' : status === 'none' ? 'muted' : status;
  return <span className={`plot-badge plot-${tone}`}>{statusText[status]}</span>;
}

function ChecksTab({ rules, scenario, building, inputs }: {
  rules: Rules; scenario: Scenario; building: string;
  inputs: { label: string; value: string; set: (value: string) => void }[];
}) {
  const results = rules.buildingControl.flatMap(rule => {
    const result = evaluateBuildingControl(rule, scenario, building);
    if (!result) return [];
    const status: Status = result.applies === 'no' ? 'none' : statusOf(result.requirements);
    return [{ rule, result, status }];
  });
  const order: Status[] = ['fail', 'pass', 'review', 'none'];
  const counts = order.map(status => [status, results.filter(item => item.status === status).length] as const).filter(([, n]) => n);
  const filled = inputs.some(input => input.value !== '');
  return <>
    <h3>Building control checks</h3>
    <div className="plot-proposal">
      {!filled && <p className="plot-note">Add numbers for your building to run more checks.</p>}
      <div className="plot-inputs">{inputs.map(input => <label className="plot-field" key={input.label}>{input.label}
        <input type="number" min="0" step="any" value={input.value} onChange={event => input.set(event.target.value)} />
      </label>)}</div>
    </div>
    {!results.length && <p className="plot-note">No building-control rules for this building type.</p>}
    <p className="plot-counts">{counts.map(([status, n]) => <span key={status}><StatusBadge status={status} /> {n}</span>)}</p>
    <ul className="plot-rule-list">{[...results].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map(({ rule, result, status }) => <li key={rule.id}>
      <details className="plot-rule">
        <summary><span>{rule.title}</span><StatusBadge status={status} /></summary>
        <p>{rule.text}</p>
        {!!result.triggers.length && <Results checks={result.triggers} />}
        {result.applies !== 'no' && <Results checks={result.requirements} />}
        <SourceLine source={rule.source} rules={rules} unverified={!rule.verified} />
      </details>
    </li>)}</ul>
  </>;
}

export default function PlotResults({ selection, data, rules, stub, onBuilding, onView3d }: {
  selection: Selection; data: PlotData; rules: Rules; stub: boolean;
  onBuilding: (building?: FeatureCollection, plot?: Polygon) => void; onView3d: (center: [number, number]) => void;
}) {
  const view = useMemo(() => inspectPlot(selection.polygon, selection.clicked, data, rules), [selection, data, rules]);
  const [tab, setTab] = useState<Tab>('zoning');
  const [buildingType, setBuildingType] = useState(rules.buildingTypes[0].id);
  const [widthOverride, setWidthOverride] = useState('');
  const [floorArea, setFloorArea] = useState('');
  const [height, setHeight] = useState('');
  const [setback, setSetback] = useState('');
  const [oppositeBoundary, setOppositeBoundary] = useState('');
  const [floorCount, setFloorCount] = useState(DEFAULT_FLOORS);
  const primary = view.roads[0];
  const width = widthOverride ? inputNumber(widthOverride) : primary?.bmaWidth ?? primary?.dolWidth ?? null;
  const widthSource = widthOverride ? 'your value' : primary?.bmaWidth != null ? 'BMA record' : primary?.dolWidth != null ? 'DOL measured' : 'enter in Road';
  const scenario: Scenario = {
    width: width !== null && width > 0 ? width : null, floorArea: inputNumber(floorArea), height: inputNumber(height),
    stationDistance: view.station?.distance ?? null, frontage: primary?.frontage ?? null, setback: inputNumber(setback),
    distanceToOppositeRoadBoundary: inputNumber(oppositeBoundary),
  };
  const plot = useMemo(() => selection.polygon.map(ring => ring.map(toMetres)), [selection]);
  const sideRoads = view.roads.map((road, i) => ({
    id: road.id, name: road.english || road.name || 'Unnamed public way', edges: road.edges,
    width: i === 0 ? scenario.width : road.bmaWidth ?? road.dolWidth ?? null,
  }));
  const roadKey = JSON.stringify(sideRoads);
  // roadKey holds sideRoads, so the sides change only when a road or width changes.
  const sides = useMemo(() => plotSides(plot, sideRoads), [plot, roadKey]);
  const envelope = useMemo<Envelope>(() => {
    try {
      return { count: floorCount, sides, floors: buildFloors(plot, sides, floorCount) };
    } catch (error) {
      return { count: floorCount, sides, floors: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [plot, sides, floorCount]);
  const building = useMemo(() => floorsToGeoJSON(envelope.floors), [envelope]);
  useEffect(() => { onBuilding(building, selection.polygon); }, [building, selection, onBuilding]);
  useEffect(() => () => onBuilding(undefined), [onBuilding]);
  const inForce = view.zoning.find(s => s.plan === '2556') ?? view.zoning[0];
  const maxFloorArea = inForce?.rows.length && inForce.rows.every(row => row.floorArea !== null)
    ? inForce.rows.reduce((sum, row) => sum + row.floorArea!, 0) : null;
  const view3d = () => {
    const [x0, y0, x1, y1] = bounds(selection.polygon);
    onView3d([(x0 + x1) / 2, (y0 + y1) / 2]);
  };
  const inputs = [
    { label: 'Floor area (m²)', value: floorArea, set: setFloorArea },
    { label: 'Height (m)', value: height, set: setHeight },
    { label: 'Setback (m)', value: setback, set: setSetback },
    { label: 'Distance to opposite road boundary (m)', value: oppositeBoundary, set: setOppositeBoundary },
  ];
  return <>
    <Summary selection={selection} view={view} width={scenario.width} widthSource={widthSource} inForce={inForce}
      building={buildingType} setBuilding={setBuildingType} rules={rules} open={setTab} envelope={envelope} />
    <div className="plot-tabs" role="tablist" aria-label="Plot details">
      {tabs.map(([id, label]) => <button type="button" role="tab" key={id} id={`plot-tab-${id}`} aria-selected={tab === id}
        aria-controls={`plot-panel-${id}`} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {tabs.map(([id]) => <section className="plot-tabpanel" key={id} id={`plot-panel-${id}`} role="tabpanel"
      aria-labelledby={`plot-tab-${id}`} hidden={tab !== id}>
      {id === 'plot' && <PlotTab selection={selection} view={view} />}
      {id === 'road' && <RoadTab roads={view.roads} override={widthOverride} setOverride={setWidthOverride} />}
      {id === 'zoning' && <ZoningTab view={view} rules={rules} building={buildingType} scenario={scenario} stub={stub} />}
      {id === 'building' && <BuildingTab envelope={envelope} setCount={setFloorCount} maxFloorArea={maxFloorArea} onView3d={view3d} />}
      {id === 'checks' && <ChecksTab rules={rules} scenario={scenario} building={buildingType} inputs={inputs} />}
    </section>)}
    <p className="plot-note plot-footer">{rules.meta.disclaimer} Map data · BMA, Department of Lands, OpenStreetMap contributors.</p>
  </>;
}
