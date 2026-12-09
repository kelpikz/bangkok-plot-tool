import { Marker } from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { loadManifest } from '../plot/data.ts';
import { boxOf, cellOutline, inBounds } from '../plot/extent.ts';
import type { Bounds, XY } from '../plot/extent.ts';
import { bounds, contains, overlaps, toMetres } from '../plot/geometry.ts';
import type { Polygon } from '../plot/geometry.ts';
import { basemapRoadName, classifyBasemapRoad } from '../plot/highways.ts';
import type { HighwayLine } from '../plot/highways.ts';

// The extruded basemap buildings (MapController).
export const BUILDINGS_3D = 'buildings-3d';

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

export class PlotOverlay {
  onClick?: (point: XY, modifiers?: { shift: boolean }) => void;
  private outline: FeatureCollection = empty;
  private combine: FeatureCollection = empty;
  // The dashed outline of the built plot cells, and the box around them. They come from the cell manifest.
  private area: FeatureCollection = empty;
  private areaBounds?: Bounds;
  private building: FeatureCollection = empty;
  private openGround: FeatureCollection = empty;
  private buildingPlot?: Polygon;
  private hidden = '';
  private markers: Marker[] = [];
  private drawing = false;
  private restoreDoubleClick = false;

  constructor(private readonly map: MapLibreMap) {
    map.on('style.load', () => {
      map.addSource('plot-study', { type: 'geojson', data: this.area });
      map.addLayer({
        id: 'plot-study-outline', type: 'line', source: 'plot-study',
        paint: { 'line-color': '#167761', 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.85 },
      });
      map.addSource('plot-combine', { type: 'geojson', data: this.combine });
      map.addLayer({ id: 'plot-combine-fill', type: 'fill', source: 'plot-combine', paint: { 'fill-color': '#0e8c73', 'fill-opacity': 0.16 } });
      map.addLayer({
        id: 'plot-combine-line', type: 'line', source: 'plot-combine',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0c6b58', 'line-width': 2, 'line-dasharray': [3, 2] },
      });
      map.addSource('plot-outline', { type: 'geojson', data: this.outline });
      map.addLayer({ id: 'plot-fill', type: 'fill', source: 'plot-outline', paint: { 'fill-color': '#12a082', 'fill-opacity': 0.28 } });
      // Landscaped open ground / courtyards shown beneath generative designs.
      map.addSource('plot-landscape', { type: 'geojson', data: this.openGround });
      map.addLayer({ id: 'plot-landscape', type: 'fill', source: 'plot-landscape', paint: { 'fill-color': '#4da66d', 'fill-opacity': 0.36 } });
      map.addLayer({
        id: 'plot-line', type: 'line', source: 'plot-outline',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#006b52', 'line-width': 3 },
      });
      map.addLayer({
        id: 'plot-points', type: 'circle', source: 'plot-outline', filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': '#fff', 'circle-stroke-color': '#006b52', 'circle-stroke-width': 2, 'circle-radius': 4 },
      });
      // The allowed building or generative massing: one slab per floor.
      map.addSource('plot-building', { type: 'geojson', data: this.building });
      map.addLayer({
        id: 'plot-building', type: 'fill-extrusion', source: 'plot-building',
        paint: {
          'fill-extrusion-color': ['coalesce', ['get', 'color'], '#12a082'],
          'fill-extrusion-opacity': 0.88,
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'top'],
        },
      });
    });
    loadManifest().then(manifest => {
      this.area = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: cellOutline(manifest) }, properties: {} }] };
      this.areaBounds = boxOf(Object.keys(manifest.cells));
      this.map.getSource<GeoJSONSource>('plot-study')?.setData(this.area);
    }, () => {});
    map.on('idle', () => this.hideOldBuildings());
    map.on('click', event => {
      if (event.originalEvent.target instanceof Element && event.originalEvent.target.closest('.plot-corner')) return;
      this.onClick?.([event.lngLat.lng, event.lngLat.lat], { shift: event.originalEvent.shiftKey });
    });
  }

  private display(shape: Polygon | undefined, draft: XY[]) {
    this.outline = shape
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: shape }, properties: {} }] }
      : draft.length ? { type: 'FeatureCollection', features: [
        { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: draft }, properties: {} },
        ...(draft.length > 1 ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: draft }, properties: {} }] : []),
      ] } : empty;
    this.map.getSource<GeoJSONSource>('plot-outline')?.setData(this.outline);
  }

  setOutline(shape: Polygon | undefined, draft: XY[], moveCorner?: (shape: Polygon) => boolean) {
    this.clearMarkers();
    this.display(shape, draft);
    if (!shape || !moveCorner) return;
    for (const [ringIndex, ring] of shape.entries()) {
      for (const [index, point] of ring.slice(0, -1).entries()) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'plot-corner';
        const label = ringIndex ? `Interior ring ${ringIndex}, corner ${index + 1}` : `Plot corner ${index + 1}`;
        element.setAttribute('aria-label', label);
        const marker = new Marker({ element, draggable: true }).setLngLat(point).addTo(this.map);
        const candidate = (next: XY) => shape.map((line, i) => i !== ringIndex ? line : line.map(
          (position, j) => j === index || (index === 0 && j === line.length - 1) ? next : position,
        ));
        const lngLat = (): XY => [marker.getLngLat().lng, marker.getLngLat().lat];
        marker.on('drag', () => this.display(candidate(lngLat()), []));
        marker.on('dragend', () => {
          if (moveCorner(candidate(lngLat()))) return;
          marker.setLngLat(point);
          this.display(shape, []);
        });
        element.addEventListener('keydown', event => {
          const shifts: Record<string, XY> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
          const shift = shifts[event.key];
          if (!shift) return;
          event.preventDefault();
          event.stopPropagation();
          const pixel = this.map.project(lngLat());
          const next = this.map.unproject([pixel.x + shift[0] * 5, pixel.y + shift[1] * 5]);
          if (moveCorner(candidate([next.lng, next.lat]))) {
            requestAnimationFrame(() => this.markers.find(item => item.getElement().getAttribute('aria-label') === label)?.getElement().focus());
          }
        });
        this.markers.push(marker);
      }
    }
  }

  setCombineSources(sources: Polygon[]) {
    this.combine = sources.length
      ? {
        type: 'FeatureCollection',
        features: sources.map(coordinates => ({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates },
          properties: {},
        })),
      }
      : empty;
    this.map.getSource<GeoJSONSource>('plot-combine')?.setData(this.combine);
  }

  // `plot` is in longitude and latitude. Basemap buildings on it are hidden while the floors show.
  setBuilding(building: FeatureCollection | undefined, plot?: Polygon, openGround?: FeatureCollection) {
    this.building = building ?? empty;
    this.openGround = building ? (openGround ?? empty) : empty;
    this.buildingPlot = building ? plot : undefined;
    this.map.getSource<GeoJSONSource>('plot-building')?.setData(this.building);
    this.map.getSource<GeoJSONSource>('plot-landscape')?.setData(this.openGround);
    this.hideOldBuildings();
  }

  // A basemap building is on the plot when the middle of its outline is inside the plot.
  private hideOldBuildings() {
    const layer = this.map.getLayer(BUILDINGS_3D);
    if (!layer?.source) return;
    const ids = new Set<string | number>();
    const plot = this.buildingPlot;
    if (plot) {
      const box = bounds(plot);
      for (const feature of this.map.querySourceFeatures(layer.source, { sourceLayer: layer.sourceLayer })) {
        const { geometry } = feature;
        if (feature.id == null || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue;
        const ring = (geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0][0]).slice(0, -1);
        const middle: XY = [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length];
        if (inBounds(middle, box) && contains(middle, plot)) ids.add(feature.id);
      }
    }
    const key = [...ids].sort().join(',');
    if (key === this.hidden) return;
    this.hidden = key;
    this.map.setFilter(BUILDINGS_3D, ids.size ? ['!', ['in', ['id'], ['literal', [...ids]]]] : null);
  }

  // Reads highway and major-road centrelines from the loaded basemap vector tiles (Protomaps or OpenFreeMap).
  getHighways(area?: Bounds): HighwayLine[] {
    const style = this.map.getStyle();
    if (!style?.layers) return [];
    const layer = style.layers.find(
      item => item.type === 'line' && 'source' in item && 'source-layer' in item
        && (item['source-layer'] === 'roads' || item['source-layer'] === 'transportation'),
    );
    if (!layer || !('source' in layer) || !('source-layer' in layer) || !layer['source-layer']) return [];
    const metricArea = area ? bounds([[toMetres([area[0], area[1]]), toMetres([area[2], area[3]])]]) : undefined;
    const result: HighwayLine[] = [];
    for (const feature of this.map.querySourceFeatures(layer.source, { sourceLayer: layer['source-layer'] })) {
      const tier = classifyBasemapRoad(feature.properties as Record<string, unknown> | undefined);
      if (!tier) continue;
      const { geometry } = feature;
      const lines = geometry.type === 'LineString' ? [geometry.coordinates]
        : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
      if (!lines.length) continue;
      const name = basemapRoadName(feature.properties as Record<string, unknown> | undefined);
      for (const raw of lines) {
        if (raw.length < 2) continue;
        const line = raw.map(point => toMetres(point as XY));
        const box = bounds([line]);
        if (metricArea && !overlaps(box, metricArea, 30)) continue;
        result.push({ tier, name, line, box });
      }
    }
    return result;
  }

  setDrawing(drawing: boolean) {
    if (drawing === this.drawing) return;
    this.drawing = drawing;
    this.map.getCanvas().style.cursor = drawing ? 'crosshair' : '';
    if (drawing) {
      this.restoreDoubleClick = this.map.doubleClickZoom.isEnabled();
      this.map.doubleClickZoom.disable();
    } else if (this.restoreDoubleClick) this.map.doubleClickZoom.enable();
  }

  focus(box = this.areaBounds) {
    if (!box) return;
    const narrow = this.map.getContainer().clientWidth < 800;
    const padding = narrow ? { top: 130, left: 30, right: 30, bottom: 130 }
      : { top: 70, left: 60, right: 395, bottom: 70 };
    this.map.fitBounds(box, { padding, duration: 450, maxZoom: 18 });
  }

  clearMarkers() {
    for (const marker of this.markers) marker.remove();
    this.markers = [];
  }
}
