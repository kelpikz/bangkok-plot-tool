import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { FeatureCollection } from 'geojson';
import type { MapController } from '../map/MapController';
import { combinePlots, pointInPlot, samePlot } from './combine.ts';
import { loadManifest, loadPlotData } from './data.ts';
import { inBuiltCell } from './extent.ts';
import type { Bounds, Manifest, XY } from './extent.ts';
import { bounds, polygonArea, toMetres, validPlot } from './geometry.ts';
import type { Polygon } from './geometry.ts';
import { highwayMessage, plotOverlapsHighway, pointOnHighway, segmentCrossesHighway } from './highways.ts';

export type SelectionKind = 'block' | 'lot' | 'parcel' | 'combined' | 'edited' | 'drawn';
export type Selection = { id: number; polygon: Polygon; clicked?: XY; kind: SelectionKind; sourceCount?: number };
export type CombineItem = { id: number; polygon: Polygon; kind: SelectionKind; area: number };

const outside = 'Outside the study area. Choose a point inside the dashed outline.';
const invalid = 'The outline must stay inside the study area and enclose at least 1 m² without crossing itself.';
const loadError = 'Could not load plot data. Try selecting the plot again.';

const metricArea = (polygon: Polygon) => polygonArea(polygon.map(ring => ring.map(toMetres)));

function unionBounds(polygons: Polygon[]): Bounds | undefined {
  if (!polygons.length) return undefined;
  let [x0, y0, x1, y1] = bounds(polygons[0]);
  for (const poly of polygons.slice(1)) {
    const [bx0, by0, bx1, by1] = bounds(poly);
    x0 = Math.min(x0, bx0);
    y0 = Math.min(y0, by0);
    x1 = Math.max(x1, bx1);
    y1 = Math.max(y1, by1);
  }
  return [x0, y0, x1, y1];
}

export function usePlot(controller: RefObject<MapController | null>) {
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadPlotData>>>();
  const [selection, setSelection] = useState<Selection>();
  const [draft, setDraft] = useState<XY[]>();
  const [combining, setCombining] = useState<CombineItem[]>();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [manifest, setManifest] = useState<Manifest>();
  const revision = useRef(0);
  const reloads = useRef(0);

  const combinePreview = useMemo(
    () => (combining ? combinePlots(combining.map(item => item.polygon)) : undefined),
    [combining],
  );

  useEffect(() => { loadManifest().then(setManifest, () => {}); }, []);

  useEffect(() => {
    const overlay = controller.current?.plot;
    if (!overlay) return;
    overlay.onClick = async (point, modifiers) => {
      if ((draft || combining) && busy) return;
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

      // In combine mode, clicking an already-selected plot removes it from the list.
      if (combining) {
        const hitItem = combining.find(item => pointInPlot(point, item.polygon));
        if (hitItem) {
          setCombining(current => current?.filter(item => item.id !== hitItem.id));
          return;
        }
      }

      setBusy(true);
      try {
        const nearby = await loadPlotData(point);
        const { estimatePlot } = await import('./inspect.ts');
        if (request !== revision.current) return;
        const clickHighways = overlay.getHighways([point[0], point[1], point[0], point[1]]);
        const clickHit = pointOnHighway(point, nearby.data, clickHighways, { includeMajor: false });
        if (clickHit) {
          setLoaded(nearby);
          if (!combining) setSelection(undefined);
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
            if (!combining) setSelection(undefined);
            setMessage(highwayMessage(overlapHit, 'select'));
            return;
          }
        }
        setLoaded(result);
        if (!estimate) {
          if (!combining) setSelection(undefined);
          setMessage('This point is on a public way or between estimated blocks. Pick another point or draw a plot.');
          return;
        }

        const pickedItem: CombineItem = {
          id: request,
          polygon: estimate.ring,
          kind: estimate.kind,
          area: metricArea(estimate.ring),
        };

        if (combining) {
          if (combining.some(item => samePlot(item.polygon, estimate.ring))) {
            setMessage('This plot is already selected for combining.');
            return;
          }
          setCombining(current => current ? [...current, pickedItem] : [pickedItem]);
          return;
        }

        // Developer shortcut: Shift-clicking another plot while one is selected opens Combine mode with both.
        if (modifiers?.shift && selection) {
          if (samePlot(selection.polygon, estimate.ring)) {
            setMessage('Shift-click a different adjacent plot to combine.');
            return;
          }
          setCombining([
            { id: selection.id, polygon: selection.polygon, kind: selection.kind, area: metricArea(selection.polygon) },
            pickedItem,
          ]);
          return;
        }

        setSelection({ id: request, polygon: estimate.ring, clicked: point, kind: estimate.kind });
      } catch {
        if (request === revision.current) setMessage(loadError);
      } finally {
        if (request === revision.current) setBusy(false);
      }
    };
    return () => { overlay.onClick = undefined; };
  }, [controller, draft, combining, editing, busy, manifest, loaded, selection]);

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
    setSelection({
      id: selection.id,
      polygon,
      kind: selection.kind === 'drawn' ? 'drawn' : selection.kind === 'combined' ? 'combined' : 'edited',
      sourceCount: selection.sourceCount,
    });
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
    if (!overlay) return;
    overlay.setDrawing(!!draft);
    if (combining) {
      overlay.setCombineSources(combining.map(item => item.polygon));
      overlay.setOutline(combinePreview?.ok ? combinePreview.polygon : undefined, [], undefined);
      return;
    }
    overlay.setCombineSources([]);
    overlay.setOutline(draft ? undefined : selection?.polygon, draft ?? [], editing ? moveCorner : undefined);
  }, [controller, selection, draft, combining, combinePreview, editing, moveCorner]);

  const showBuilding = useCallback((building?: FeatureCollection, plot?: Polygon, openGround?: FeatureCollection) =>
    controller.current?.plot.setBuilding(building, plot, openGround), [controller]);

  function startDrawing() {
    revision.current++;
    setBusy(false);
    setEditing(false);
    setCombining(undefined);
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

  function startCombining() {
    revision.current++;
    setBusy(false);
    setEditing(false);
    setDraft(undefined);
    setMessage('');
    setCombining(selection
      ? [{ id: selection.id, polygon: selection.polygon, kind: selection.kind, area: metricArea(selection.polygon) }]
      : []);
  }

  function removeCombineItem(id: number) {
    setMessage('');
    setCombining(current => current?.filter(item => item.id !== id));
  }

  function undoCombineItem() {
    setMessage('');
    setCombining(current => current && current.length ? current.slice(0, -1) : current);
  }

  function cancelCombining() {
    revision.current++;
    setBusy(false);
    setMessage('');
    setCombining(undefined);
  }

  async function finishCombining() {
    if (!combining || !combinePreview?.ok) return;
    const merged = combinePreview.polygon;
    const request = ++revision.current;
    setBusy(true);
    setMessage('');
    try {
      const result = await loadPlotData(bounds(merged));
      if (request !== revision.current) return;
      const highways = controller.current?.plot.getHighways(bounds(merged)) ?? [];
      const hit = plotOverlapsHighway(merged, result.data, highways, 'drawn');
      if (hit) {
        setLoaded(result);
        setMessage(highwayMessage(hit, 'draw'));
        return;
      }
      setLoaded(result);
      setSelection({ id: request, polygon: merged, kind: 'combined', sourceCount: combining.length });
      setCombining(undefined);
      setMessage('');
    } catch {
      if (request === revision.current) setMessage(loadError);
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }

  function focus() {
    if (combining?.length) {
      controller.current?.plot.focus(unionBounds(combining.map(item => item.polygon)));
      return;
    }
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
    setCombining(undefined);
    setEditing(false);
    setMessage('');
  }

  return {
    loaded, selection, draft, combining, combinePreview, editing, message, busy,
    showBuilding, startDrawing, cancelDrawing, finishDrawing,
    startCombining, removeCombineItem, undoCombineItem, cancelCombining, finishCombining,
    focus, toggleEditing, clear,
  };
}
