import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { FeatureCollection } from 'geojson';
import type { MapController } from '../map/MapController';
import { loadManifest, loadPlotData } from './data.ts';
import { inBuiltCell } from './extent.ts';
import type { Manifest, XY } from './extent.ts';
import { bounds, toMetres, validPlot } from './geometry.ts';
import type { Polygon } from './geometry.ts';
import { highwayMessage, plotOverlapsHighway, pointOnHighway, segmentCrossesHighway } from './highways.ts';

type Selection = { id: number; polygon: Polygon; clicked?: XY; kind: 'block' | 'lot' | 'parcel' | 'edited' | 'drawn' };
const outside = 'Outside the study area. Choose a point inside the dashed outline.';
const invalid = 'The outline must stay inside the study area and enclose at least 1 m² without crossing itself.';
const loadError = 'Could not load plot data. Try selecting the plot again.';

export function usePlot(controller: RefObject<MapController | null>) {
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadPlotData>>>();
  const [selection, setSelection] = useState<Selection>();
  const [draft, setDraft] = useState<XY[]>();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [manifest, setManifest] = useState<Manifest>();
  const revision = useRef(0);
  const reloads = useRef(0);

  useEffect(() => { loadManifest().then(setManifest, () => {}); }, []);

  useEffect(() => {
    const overlay = controller.current?.plot;
    if (!overlay) return;
    overlay.onClick = async point => {
      if (draft && busy) return;
      const request = ++revision.current;
      setMessage('');
      const cells = manifest ?? await loadManifest().catch(() => undefined);
      if (request !== revision.current) return;
      if (!cells || !inBuiltCell(point, cells)) { setBusy(false); setMessage(cells ? outside : loadError); return; }
      if (draft) {
        const highways = overlay.getHighways([point[0], point[1], point[0], point[1]]);
        const pointHit = pointOnHighway(point, loaded?.data, highways, { includeMajor: true });
        if (pointHit) { setMessage(highwayMessage(pointHit, 'draw')); return; }
        if (draft.length > 0) {
          const prev = draft[draft.length - 1];
          const segHighways = overlay.getHighways(bounds([[prev, point]]));
          const segHit = segmentCrossesHighway(prev, point, loaded?.data, segHighways);
          if (segHit) { setMessage(highwayMessage(segHit, 'draw')); return; }
        }
        setDraft(current => current && [...current, point]);
        return;
      }
      if (editing) return;
      setBusy(true);
      try {
        const nearby = await loadPlotData(point);
        const { estimatePlot } = await import('./inspect.ts');
        if (request !== revision.current) return;
        const clickHighways = overlay.getHighways([point[0], point[1], point[0], point[1]]);
        const clickHit = pointOnHighway(point, nearby.data, clickHighways, { includeMajor: false });
        if (clickHit) {
          setLoaded(nearby);
          setSelection(undefined);
          setMessage(highwayMessage(clickHit, 'select'));
          return;
        }
        const estimate = estimatePlot(point, nearby.data);
        // A large plot can reach past the cells around the click. Load the cells around the whole plot.
        const result = estimate ? await loadPlotData(bounds(estimate.ring)) : nearby;
        if (request !== revision.current) return;
        if (estimate) {
          const plotHighways = overlay.getHighways(bounds(estimate.ring));
          const overlapHit = plotOverlapsHighway(estimate.ring, result.data, plotHighways, 'estimate');
          if (overlapHit) {
            setLoaded(result);
            setSelection(undefined);
            setMessage(highwayMessage(overlapHit, 'select'));
            return;
          }
        }
        setLoaded(result);
        setSelection(estimate ? { id: request, polygon: estimate.ring, clicked: point, kind: estimate.kind } : undefined);
        if (!estimate) setMessage('This point is on a public way or between estimated blocks. Pick another point or draw a plot.');
      } catch {
        if (request === revision.current) setMessage(loadError);
      } finally {
        if (request === revision.current) setBusy(false);
      }
    };
    return () => { overlay.onClick = undefined; };
  }, [controller, draft, editing, busy, manifest, loaded]);

  const moveCorner = useCallback((polygon: Polygon) => {
    if (!selection || !manifest || !polygon.every(ring => ring.every(point => inBuiltCell(point, manifest))) ||
      !validPlot(polygon.map(ring => ring.map(toMetres)))) {
      setMessage(invalid);
      return false;
    }
    const highways = controller.current?.plot.getHighways(bounds(polygon)) ?? [];
    const hit = plotOverlapsHighway(polygon, loaded?.data, highways, 'drawn');
    if (hit) {
      setMessage(highwayMessage(hit, 'edit'));
      return false;
    }
    const previous = selection;
    setMessage('');
    setSelection({ id: selection.id, polygon, kind: selection.kind === 'drawn' ? 'drawn' : 'edited' });
    // The new outline can reach past the loaded cells. Load the cells around it and re-check highway corridors.
    const reload = ++reloads.current;
    loadPlotData(bounds(polygon)).then(result => {
      if (reload !== reloads.current) return;
      const reloadHighways = controller.current?.plot.getHighways(bounds(polygon)) ?? [];
      const reloadHit = plotOverlapsHighway(polygon, result.data, reloadHighways, 'drawn');
      if (reloadHit) {
        setSelection(previous);
        setMessage(highwayMessage(reloadHit, 'edit'));
        return;
      }
      setLoaded(result);
    }, () => setMessage(loadError));
    return true;
  }, [controller, selection, manifest, loaded]);

  useEffect(() => {
    const overlay = controller.current?.plot;
    overlay?.setDrawing(!!draft);
    overlay?.setOutline(draft ? undefined : selection?.polygon, draft ?? [], editing ? moveCorner : undefined);
  }, [controller, selection, draft, editing, moveCorner]);

  const showBuilding = useCallback((building?: FeatureCollection, plot?: Polygon) =>
    controller.current?.plot.setBuilding(building, plot), [controller]);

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
      const result = await loadPlotData(bounds(polygon));
      if (request !== revision.current) return;
      const highways = controller.current?.plot.getHighways(bounds(polygon)) ?? [];
      const hit = plotOverlapsHighway(polygon, result.data, highways, 'drawn');
      if (hit) {
        setLoaded(result);
        setMessage(highwayMessage(hit, 'draw'));
        return;
      }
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

  return { loaded, selection, draft, editing, message, busy, showBuilding, startDrawing, cancelDrawing, finishDrawing, focus, toggleEditing, clear };
}
