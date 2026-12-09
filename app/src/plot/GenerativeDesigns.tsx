import type { GeneratedDesign, GenerativeGoal } from './generativeTypes';

type Status = GeneratedDesign['compliance']['status'];

const GOALS: { id: GenerativeGoal; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'max-far', label: 'Max FAR' },
  { id: 'low-rise', label: 'Under 23 m' },
  { id: 'green', label: 'Max open' },
];

const STATUS_BADGE: Record<Status, { label: string; className: string }> = {
  pass: { label: 'Compliant', className: 'plot-pass' },
  review: { label: 'Review', className: 'plot-unknown' },
  fail: { label: 'Constrained', className: 'plot-fail' },
};

const CHECK_BADGE = { pass: 'Pass', fail: 'Fail', unknown: 'Review' } as const;

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const twoDecimal = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const pct = (value: number) => `${Math.round(value)}%`;

function PlanThumb({ design }: { design: GeneratedDesign }) {
  const { viewBox, plotPath, buildablePath, footprintPaths, towerPaths, roadSegment } = design.planPreview;
  return (
    <svg className="gen-thumb" width="74" height="56" viewBox={viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <path className="gen-thumb-plot" d={plotPath} fill="#e8f3ee" stroke="#9cc9b8" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {roadSegment && (
        <line className="gen-thumb-road" x1={roadSegment[0]} y1={roadSegment[1]} x2={roadSegment[2]} y2={roadSegment[3]}
          stroke="#c9d1cd" strokeWidth="5" strokeLinecap="butt" vectorEffect="non-scaling-stroke" />
      )}
      <path className="gen-thumb-buildable" d={buildablePath} fill="none" stroke="#128066" strokeWidth="1"
        strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />
      {footprintPaths.map((d, i) => (
        <path key={`f${i}`} className="gen-thumb-podium" d={d} fill="#5f8a8f" fillOpacity="0.85" stroke="#3f6a70" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
      ))}
      {towerPaths.map((d, i) => (
        <path key={`t${i}`} className="gen-thumb-tower" d={d} fill="#167b87" stroke="#0e5760" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function DesignCard({ design, selected, onSelect }: { design: GeneratedDesign; selected: boolean; onSelect: () => void }) {
  const { metrics } = design;
  const badge = STATUS_BADGE[design.compliance.status];
  return (
    <button type="button" className="gen-card" aria-pressed={selected} onClick={onSelect}>
      <PlanThumb design={design} />
      <span className="gen-card-body">
        <span className="gen-card-head">
          <strong className="gen-card-name">{design.name}</strong>
          <span className={`plot-badge ${badge.className}`}>{badge.label}</span>
        </span>
        <span className="gen-tagline">{design.tagline}</span>
        <span className="gen-stats">
          <span className="gen-stat">
            {whole.format(metrics.gfaM2)} m²
            {metrics.farUtilizationPct !== null && ` · ${pct(metrics.farUtilizationPct)} FAR`}
          </span>
          <span className="gen-stat">{metrics.floors}F · {oneDecimal.format(metrics.heightM)} m</span>
          <span className="gen-stat">{pct(metrics.openGroundPct)} open</span>
        </span>
      </span>
    </button>
  );
}

function Detail({ design, onView3d, onApplyManual }: {
  design: GeneratedDesign;
  onView3d: () => void;
  onApplyManual: (design: GeneratedDesign) => void;
}) {
  const { metrics, programs, floors, compliance } = design;
  const gfa = metrics.gfaM2;
  const scheduleTotal = floors.reduce((sum, floor) => sum + floor.area, 0);
  const schedule = [...floors].sort((a, b) => b.level - a.level);
  const roleLabels = new Map(programs.map(program => [program.role, program.label]));
  const unitValue = metrics.estimatedUnits !== null
    ? whole.format(metrics.estimatedUnits)
    : twoDecimal.format(metrics.farUsed);

  return (
    <article className="gen-detail" aria-label={`${design.name} details`}>
      <div className="gen-highlights">
        {design.highlights.map(text => <span key={text} className="gen-tag">{text}</span>)}
        {compliance.checks.map((check, i) => (
          <span key={i} className={`gen-check plot-${check.outcome}`} title={`${check.label}: ${check.detail}`}>
            <i aria-hidden="true" />
            {check.label}
            <span className="gen-sr">: {CHECK_BADGE[check.outcome]}. {check.detail}</span>
          </span>
        ))}
      </div>

      <div className="gen-program">
        <div className="gen-program-head">
          <h4>Program mix</h4>
          <span className="plot-note">{whole.format(gfa)} m² total</span>
        </div>
        <div className="gen-program-bar" role="img"
          aria-label={`Program mix: ${programs.map(p => `${p.label} ${whole.format(p.areaM2)} m²`).join(', ')}`}>
          {programs.map(program => (
            <span key={program.role} title={`${program.label} · ${whole.format(program.areaM2)} m²`}
              style={{ width: `${gfa > 0 ? (program.areaM2 / gfa) * 100 : 0}%`, background: program.color }} />
          ))}
        </div>
        <ul className="gen-program-legend">
          {programs.map(program => (
            <li key={program.role}>
              <i style={{ background: program.color }} aria-hidden="true" />
              <span>{program.label}</span>
              <small>{program.floors}F · {whole.format(program.areaM2)} m²</small>
            </li>
          ))}
        </ul>
      </div>

      <dl className="guide-metrics gen-metrics">
        <div>
          <dt>Sellable NSA</dt>
          <dd>{whole.format(metrics.sellableAreaM2)} m²<small>~{Math.round(metrics.sellableRatio * 100)}%</small></dd>
        </div>
        <div>
          <dt>{metrics.estimatedUnits !== null ? metrics.unitLabel : 'FAR used'}</dt>
          <dd>{unitValue}</dd>
        </div>
        <div>
          <dt>Parking</dt>
          <dd>{whole.format(metrics.parkingSpaces)}<small>spaces</small></dd>
        </div>
        <div>
          <dt>Open ground</dt>
          <dd>{whole.format(metrics.openGroundM2)} m²<small>{pct(metrics.openGroundPct)}</small></dd>
        </div>
      </dl>

      {metrics.eiaRequired && (
        <p className="gen-eia" role="note">
          <strong>EIA likely required</strong>
          {metrics.eiaReason ? `: ${metrics.eiaReason}` : '.'}
        </p>
      )}

      <div className="gen-actions">
        <button type="button" className="plot-filled" onClick={onView3d}>View in 3D</button>
        <button type="button" onClick={() => onApplyManual(design)}>Tune in manual</button>
      </div>

      <details className="plot-more gen-schedule">
        <summary>Floor schedule ({floors.length} floors · {whole.format(gfa)} m²)</summary>
        <table>
          <thead>
            <tr><th scope="col">Level</th><th scope="col">Use</th><th scope="col">Elevation</th><th scope="col">Area</th></tr>
          </thead>
          <tbody>
            {schedule.map(floor => (
              <tr key={floor.level}>
                <th scope="row">F{floor.level}</th>
                <td>
                  <i className="gen-dot" style={{ background: floor.color }} aria-hidden="true" />
                  {roleLabels.get(floor.role) ?? floor.role}
                </td>
                <td>{oneDecimal.format(floor.base)}–{oneDecimal.format(floor.top)} m</td>
                <td>{whole.format(floor.area)} m²</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={3}>Total</th><td>{whole.format(scheduleTotal)} m²</td></tr>
          </tfoot>
        </table>
      </details>
    </article>
  );
}

export function GenerativeDesigns({
  designs,
  selectedId,
  onSelect,
  goal,
  onGoalChange,
  variation,
  onNextVariation,
  onView3d,
  onApplyManual,
}: {
  designs: GeneratedDesign[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  goal: GenerativeGoal;
  onGoalChange: (goal: GenerativeGoal) => void;
  variation: number;
  onNextVariation: () => void;
  onView3d: () => void;
  onApplyManual: (design: GeneratedDesign) => void;
}) {
  const selected = designs.find(design => design.id === selectedId) ?? null;

  return (
    <div className="gen-root">
      <div className="gen-toolbar">
        <div className="gen-goals" role="group" aria-label="Design optimization goal">
          {GOALS.map(({ id, label }) => (
            <button key={id} type="button" className="guide-chip" aria-pressed={goal === id} onClick={() => onGoalChange(id)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="gen-var-btn" title="Explore alternative tower positions and layouts" onClick={onNextVariation}>
          {variation > 0 ? `Var #${variation}` : 'Variations'}
        </button>
      </div>

      {designs.length === 0 ? (
        <div className="gen-empty" role="status">
          <strong>No design fits this plot</strong>
          <p className="plot-note">
            After the legal setbacks, the plot is too small for a generated massing.
            Try <em>Combine plots</em> to merge neighbours, or <em>Edit corners</em> to adjust the outline in step 1.
          </p>
        </div>
      ) : (
        <div className="gen-list" role="group" aria-label="Generated building designs">
          {designs.map(design => (
            <DesignCard key={design.id} design={design} selected={design.id === selected?.id}
              onSelect={() => onSelect(design.id)} />
          ))}
        </div>
      )}

      {selected && <Detail design={selected} onView3d={onView3d} onApplyManual={onApplyManual} />}

      {designs.length > 1 && (
        <details className="plot-more gen-compare">
          <summary>Compare all schemes ({designs.length})</summary>
          <table>
            <thead>
              <tr>
                <th scope="col">Scheme</th>
                <th scope="col">GFA</th>
                <th scope="col">Floors</th>
                <th scope="col">Open</th>
                <th scope="col">Check</th>
              </tr>
            </thead>
            <tbody>
              {designs.map(design => {
                const badge = STATUS_BADGE[design.compliance.status];
                const isSelected = design.id === selected?.id;
                return (
                  <tr key={design.id} className={isSelected ? 'gen-compare-active' : ''}
                    onClick={() => onSelect(design.id)}>
                    <th scope="row">{design.name}</th>
                    <td>{whole.format(design.metrics.gfaM2)} m²</td>
                    <td>{design.metrics.floors}F</td>
                    <td>{pct(design.metrics.openGroundPct)}</td>
                    <td><span className={`plot-badge ${badge.className}`}>{badge.label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

export default GenerativeDesigns;
