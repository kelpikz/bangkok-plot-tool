import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { MapController } from '../map/MapController';
import { loadPlotData } from './data.ts';
import { DATA_BOUNDS, inBounds } from './extent.ts';
import type { XY } from './extent.ts';
import { bounds, toMetres, validPlot } from './geometry.ts';
import type { Polygon } from './geometry.ts';

type Selection = { id: number; polygon: Polygon; clicked?: XY; kind: 'block' | 'lot' | 'parcel' | 'edited' | 'drawn' };
const outside = 'Outside the Silom / Sala Daeng study area. Choose a point inside the dashed outline.';
const invalid = 'The outline must stay inside the study area and enclose at least 1 m² without crossing itself.';
const loadError = 'Could not load plot data. Try selecting the plot again.';

export function usePlot(controller: RefObject<MapController | null>) {
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadPlotData>>>();
  const [selection, setSelection] = useState<Selection>();
  const [draft, setDraft] = useState<XY[]>();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    const overlay = controller.current?.plot;
    if (!overlay) return;
    overlay.onClick = async point => {
      if (draft && busy) return;
      const request = ++revision.current;
      setMessage('');
      if (!inBounds(point)) { setBusy(false); setMessage(outside); return; }
      if (draft) {
        setDraft(current => current && [...current, point]);
        return;
      }
      if (editing) return;
      setBusy(true);
      try {
        const result = await loadPlotData();
        const { estimatePlot } = await import('./inspect.ts');
        if (request !== revision.current) return;
        setLoaded(result);
        const estimate = estimatePlot(point, result.data);
        setSelection(estimate ? { id: request, polygon: estimate.ring, clicked: point, kind: estimate.kind } : undefined);
        if (!estimate) setMessage('This point is on a public way or between estimated blocks. Pick another point or draw a plot.');
      } catch {
        if (request === revision.current) setMessage(loadError);
      } finally {
        if (request === revision.current) setBusy(false);
      }
    };
    return () => { overlay.onClick = undefined; };
  }, [controller, draft, editing, busy]);

  const moveCorner = useCallback((polygon: Polygon) => {
    if (!selection || !polygon.every(ring => ring.every(point => inBounds(point, DATA_BOUNDS))) ||
      !validPlot(polygon.map(ring => ring.map(toMetres)))) {
      setMessage(invalid);
      return false;
    }
    setMessage('');
    setSelection({ id: selection.id, polygon, kind: selection.kind === 'drawn' ? 'drawn' : 'edited' });
    return true;
  }, [selection]);

  useEffect(() => {
    const overlay = controller.current?.plot;
    overlay?.setDrawing(!!draft);
    overlay?.setOutline(draft ? undefined : selection?.polygon, draft ?? [], editing ? moveCorner : undefined);
  }, [controller, selection, draft, editing, moveCorner]);

  function startDrawing() {
    revision.current++;
    setBusy(false);
    setEditing(false);
    setMessage('');
    setDraft([]);
  }

  function cancelDrawing() {
    revision.current++;
    setBusy(false);
    setMessage('');
    setDraft(undefined);
  }

  async function finishDrawing() {
    if (!draft || draft.length < 3) return;
    const polygon = [[...draft, draft[0]]];
    if (!validPlot(polygon.map(ring => ring.map(toMetres)))) { setMessage(invalid); return; }
    const request = ++revision.current;
    setBusy(true);
    try {
      const result = loaded ?? await loadPlotData();
      if (request !== revision.current) return;
      setLoaded(result);
      setSelection({ id: request, polygon, kind: 'drawn' });
      setDraft(undefined);
      setMessage('');
    } catch {
      if (request === revision.current) setMessage(loadError);
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }

  function focus() {
    controller.current?.plot.focus(selection && !draft ? bounds(selection.polygon) : undefined);
  }

  function toggleEditing() {
    setMessage('');
    setEditing(!editing);
  }

  function clear() {
    revision.current++;
    setBusy(false);
    setSelection(undefined);
    setEditing(false);
    setMessage('');
  }

  return { loaded, selection, draft, editing, message, busy, startDrawing, cancelDrawing, finishDrawing, focus, toggleEditing, clear };
}
