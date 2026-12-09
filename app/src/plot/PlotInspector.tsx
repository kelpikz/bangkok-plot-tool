import { Component, lazy, Suspense, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { SelectionKind, usePlot } from './usePlot';

const PlotResults = lazy(() => import('./PlotResults'));

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const itemKindLabel: Record<SelectionKind, string> = {
  block: 'Estimated block',
  lot: 'Estimated lot',
  parcel: 'BMA outline',
  combined: 'Combined plot',
  edited: 'Edited outline',
  drawn: 'Custom outline',
};

// Keeps the map and panel on screen when one plot calculation fails.
class PlotErrorBoundary extends Component<{ children: ReactNode; resetKey: unknown }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Plot calculation failed', error); }
  componentDidUpdate(previous: { resetKey: unknown }) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: undefined });
  }
  render() {
    return this.state.error
      ? <p className="plot-notice" role="status">Could not calculate this plot ({this.state.error.message}). Pick another point or draw the plot.</p>
      : this.props.children;
  }
}

export function PlotInspector({ plot, onView3d }: { plot: ReturnType<typeof usePlot>; onView3d: (center: [number, number]) => void }) {
  const active = plot.draft || plot.combining ? undefined : plot.selection;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [active?.id]);

  if (plot.combining !== undefined) {
    const items = plot.combining;
    const preview = plot.combinePreview;
    const rawTotalArea = items.reduce((sum, item) => sum + item.area, 0);
    const canFinish = !!preview?.ok && !plot.busy;

    return (
      <aside className="plot-panel" aria-labelledby="combine-title">
        <header className="plot-header">
          <div>
            <h2 id="combine-title">Combine plots</h2>
            <p>Click adjacent plots to merge them into one development site.</p>
          </div>
          <button type="button" className="plot-close" aria-label="Cancel combining" onClick={plot.cancelCombining}>×</button>
        </header>
        <div className="plot-actions">
          <button type="button" className="plot-filled" onClick={() => void plot.finishCombining()} disabled={!canFinish}>
            Combine into 1 plot
          </button>
          <button type="button" onClick={plot.undoCombineItem} disabled={items.length === 0 || plot.busy}>Undo</button>
          {items.length > 0 && <button type="button" onClick={plot.focus}>Zoom</button>}
          <button type="button" onClick={plot.cancelCombining}>Cancel</button>
        </div>
        <div ref={body} className="plot-body" aria-busy={plot.busy}>
          {plot.message && <p className="plot-notice" role="status">{plot.message}</p>}
          {plot.busy && <p className="plot-hint" role="status">Loading plot data…</p>}

          {items.length === 0 && (
            <p className="guide-combine-status guide-combine-empty" role="status">
              Click your first plot on the map inside the dashed outline.
            </p>
          )}
          {items.length === 1 && (
            <p className="guide-combine-status guide-combine-empty" role="status">
              1 plot selected ({whole.format(rawTotalArea)} m²). Click an adjacent plot to merge with it.
            </p>
          )}
          {items.length >= 2 && preview?.ok && (
            <p className="guide-combine-status guide-combine-ready" role="status">
              <strong>Ready to combine</strong> · {items.length} plots · {whole.format(preview.area)} m² combined
            </p>
          )}
          {items.length >= 2 && preview && !preview.ok && (
            <p className="guide-combine-status guide-combine-warn" role="status">
              <strong>{preview.groups} separate groups</strong> · Pick a connecting plot between them, or remove an isolated plot.
            </p>
          )}

          {items.length > 0 && (
            <>
              <ul className="guide-combine-list" aria-label="Selected plots to combine">
                {items.map((item, index) => (
                  <li key={item.id}>
                    <div>
                      <strong>Plot {index + 1} · {whole.format(item.area)} m²</strong>
                      <span className="plot-note">{itemKindLabel[item.kind]}</span>
                    </div>
                    <button type="button" className="guide-combine-remove" aria-label={`Remove plot ${index + 1}`}
                      onClick={() => plot.removeCombineItem(item.id)}>×</button>
                  </li>
                ))}
              </ul>
              <p className="plot-note">Click an already-selected plot on the map to deselect it.</p>
            </>
          )}
        </div>
      </aside>
    );
  }

  if (active && plot.loaded) {
    return (
      <aside className={`plot-panel plot-panel-active${plot.editing ? ' plot-panel-editing' : ''}`} aria-label="Plot inspector">
        <PlotErrorBoundary resetKey={active}>
          <Suspense fallback={<div className="plot-body"><p className="plot-hint">Calculating plot…</p></div>}>
            <PlotResults
              key={active.id}
              selection={active}
              {...plot.loaded}
              editing={plot.editing}
              busy={plot.busy}
              message={plot.message}
              onFocus={plot.focus}
              onStartDrawing={plot.startDrawing}
              onStartCombining={plot.startCombining}
              onToggleEditing={plot.toggleEditing}
              onClear={plot.clear}
              onBuilding={plot.showBuilding}
              onView3d={onView3d}
            />
          </Suspense>
        </PlotErrorBoundary>
      </aside>
    );
  }

  return (
    <aside className="plot-panel" aria-labelledby="plot-title">
      <header className="plot-header">
        <div>
          <h2 id="plot-title">Plot inspector</h2>
          <p>Inner Bangkok: Bang Rak, Sathon, Pathum Wan</p>
        </div>
      </header>
      <div className="plot-actions">
        <button type="button" onClick={plot.focus}>Zoom to study area</button>
        {plot.draft ? <>
          <button type="button" className="plot-filled" onClick={() => void plot.finishDrawing()}
            disabled={plot.draft.length < 3 || plot.busy}>Finish plot</button>
          <button type="button" onClick={plot.cancelDrawing}>Cancel</button>
        </> : <>
          <button type="button" onClick={plot.startDrawing}>Draw a plot</button>
          <button type="button" onClick={plot.startCombining}>Combine plots</button>
        </>}
      </div>
      <div ref={body} className="plot-body" aria-busy={plot.busy}>
        {plot.message && <p className="plot-notice" role="status">{plot.message}</p>}
        {plot.busy && <p className="plot-hint" role="status">Loading plot data…</p>}
        {plot.draft && <p className="plot-hint" role="status">Click at least three corners. {plot.draft.length} added.</p>}
        {!plot.draft && !plot.busy && !plot.message && <p className="plot-hint">Click inside the dashed map outline to inspect a plot, or choose Combine plots to assemble multiple parcels.</p>}
      </div>
    </aside>
  );
}
