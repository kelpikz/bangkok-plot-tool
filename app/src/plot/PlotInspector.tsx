import { Component, lazy, Suspense, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { usePlot } from './usePlot';

const PlotResults = lazy(() => import('./PlotResults'));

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
  const active = plot.draft ? undefined : plot.selection;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [active?.id]);
  return (
    <aside className={`plot-panel${active ? ' plot-panel-active' : ''}${plot.editing ? ' plot-panel-editing' : ''}`} aria-labelledby="plot-title">
      <header className="plot-header">
        <div>
          <h2 id="plot-title">Plot inspector</h2>
          <p>Inner Bangkok: Bang Rak, Sathon, Pathum Wan</p>
        </div>
        {active && <button type="button" className="plot-close" aria-label="Clear selected plot" onClick={plot.clear}>×</button>}
      </header>
      <div className="plot-actions">
        <button type="button" onClick={plot.focus}>{active ? 'Zoom to plot' : 'Zoom to study area'}</button>
        {plot.draft ? <>
          <button type="button" className="plot-filled" onClick={() => void plot.finishDrawing()}
            disabled={plot.draft.length < 3 || plot.busy}>Finish plot</button>
          <button type="button" onClick={plot.cancelDrawing}>Cancel</button>
        </> : <>
          <button type="button" onClick={plot.startDrawing}>Draw a plot</button>
          {active && <button type="button" className={plot.editing ? 'plot-filled' : ''}
            aria-pressed={plot.editing} onClick={plot.toggleEditing}>{plot.editing ? 'Done editing' : 'Edit corners'}</button>}
        </>}
      </div>
      <div ref={body} className="plot-body" aria-busy={plot.busy}>
        {plot.message && <p className="plot-notice" role="status">{plot.message}</p>}
        {plot.busy && <p className="plot-hint" role="status">Loading plot data…</p>}
        {plot.draft && <p className="plot-hint" role="status">Click at least three corners. {plot.draft.length} added.</p>}
        {!active && !plot.draft && !plot.busy && !plot.message && <p className="plot-hint">Click inside the dashed map outline to inspect an estimated plot.</p>}
        {plot.editing && <p className="plot-hint">Drag a corner or focus it and use the arrow keys.</p>}
        {active && plot.loaded && <PlotErrorBoundary resetKey={active}>
          <Suspense fallback={<p className="plot-hint">Calculating plot…</p>}>
            <PlotResults key={active.id} selection={active} {...plot.loaded} onBuilding={plot.showBuilding} onView3d={onView3d} />
          </Suspense>
        </PlotErrorBoundary>}
      </div>
    </aside>
  );
}
