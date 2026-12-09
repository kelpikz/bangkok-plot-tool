import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { perfAttachMap, perfMark } from '../perf';
import type { SearchResult } from '../search/client';
import { labelText, loadBasemap, prepareLabels } from './basemaps';
import type { LabelLanguage } from './basemaps';
import { BUILDINGS_3D, PlotOverlay } from './PlotOverlay';

setWorkerUrl(workerUrl);

export class MapController {
  readonly plot: PlotOverlay;
  private readonly map: MapLibreMap;
  private readonly abort = new AbortController();
  private language: LabelLanguage = 'th';
  private labelIds: string[] = [];
  private labelsReady = false;
  private marker?: Marker;
  private view3d = false;

  constructor(container: HTMLElement, onError: (message: string) => void) {
    this.map = new MapLibreMap({
      container,
      center: [100.516, 13.746],
      zoom: 11.5,
      maxBounds: [[99.85, 13.40], [101.00, 14.35]],
      maxPitch: 0,
      attributionControl: { compact: false },
    });
    perfAttachMap(this.map);
    this.setInteraction3d(false);
    this.map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    this.plot = new PlotOverlay(this.map);
    this.map.on('style.load', () => {
      this.labelsReady = true;
      this.setLanguage(this.language);
      this.addBuildings();
    });

    const useOpenFreeMap = new URLSearchParams(location.search).get('basemap') === 'openfreemap';
    void loadBasemap(useOpenFreeMap, this.abort.signal)
      .then(style => {
        if (this.abort.signal.aborted) return;
        perfMark('style:fetched');
        this.labelIds = prepareLabels(style, this.language);
        this.map.setStyle(style, { diff: false });
      })
      .catch(() => {
        if (!this.abort.signal.aborted) onError('The Bangkok basemap could not load.');
      });
  }

  setLanguage(language: LabelLanguage) {
    this.language = language;
    if (!this.labelsReady) return;
    for (const id of this.labelIds) {
      this.map.setLayoutProperty(id, 'text-field', labelText[language]);
    }
  }

  // With a center, turn to look at that point from close by (the selected plot).
  setView3d(on: boolean, center?: [number, number]) {
    this.view3d = on;
    if (this.map.getLayer(BUILDINGS_3D)) {
      this.map.setLayoutProperty(BUILDINGS_3D, 'visibility', on ? 'visible' : 'none');
    }
    if (on) {
      this.setInteraction3d(true);
      const narrow = this.map.getContainer().clientWidth < 800;
      this.map.easeTo(center
        ? { center, pitch: 60, zoom: 17.6, duration: 700, offset: narrow ? [0, 0] : [-180, 0] } // keep it clear of the plot panel
        : { pitch: 60, zoom: Math.max(this.map.getZoom(), 15.5), duration: 700 });
    } else {
      this.map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
      this.map.once('moveend', () => { if (!this.view3d) this.setInteraction3d(false); });
    }
  }

  private setInteraction3d(on: boolean) {
    this.map.setMaxPitch(on ? 70 : 0);
    const handlers = [this.map.dragRotate, this.map.touchPitch];
    for (const handler of handlers) {
      if (on) handler.enable();
      else handler.disable();
    }
    if (on) {
      this.map.touchZoomRotate.enableRotation();
      this.map.keyboard.enableRotation();
    } else {
      this.map.touchZoomRotate.disableRotation();
      this.map.keyboard.disableRotation();
    }
  }

  // The basemaps draw flat footprints. This adds extruded buildings from the same
  // tiles, hidden in 2D. Plot and study-area fills go under them; the plot line stays on top.
  private addBuildings() {
    const style = this.map.getStyle();
    const flat = style.layers.find(layer => layer.type === 'fill' && 'source-layer' in layer
      && (layer['source-layer'] === 'building' || layer['source-layer'] === 'buildings'));
    if (!flat || !('source' in flat) || this.map.getLayer(BUILDINGS_3D)) return;
    // Extrusions go above roads and below the labels that follow the footprints.
    // The plot fill goes directly above the flat footprints, so buildings hide it in 3D.
    const flatIndex = style.layers.indexOf(flat);
    const afterFlat = style.layers[flatIndex + 1]?.id;
    const nextSymbol = style.layers.slice(flatIndex + 1).find(layer => layer.type === 'symbol')?.id;
    this.map.addLayer({
      id: BUILDINGS_3D,
      type: 'fill-extrusion',
      source: flat.source,
      'source-layer': flat['source-layer'],
      minzoom: 13,
      layout: { visibility: this.view3d ? 'visible' : 'none' },
      paint: {
        'fill-extrusion-color': '#d9d3c7',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
        'fill-extrusion-opacity': 0.85,
      },
    }, nextSymbol);
    for (const id of ['plot-study-outline', 'plot-fill']) {
      if (this.map.getLayer(id)) this.map.moveLayer(id, afterFlat === nextSymbol ? BUILDINGS_3D : afterFlat);
    }
  }

  showResult(result: SearchResult) {
    this.marker?.remove();
    this.marker = undefined;

    if (result.bbox) {
      this.map.fitBounds(result.bbox, { padding: 48, maxZoom: 17 });
      return;
    }

    const center: [number, number] = [result.lon, result.lat];
    this.marker = new Marker({ color: '#12624f' }).setLngLat(center).addTo(this.map);
    this.marker.getElement().title = result.name;
    this.marker.getElement().setAttribute('aria-label', result.name);
    this.map.flyTo({ center, zoom: 17 });
  }

  destroy() {
    this.abort.abort();
    this.marker?.remove();
    this.plot.clearMarkers();
    this.map.remove();
  }
}
