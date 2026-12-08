import { Marker } from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { loadManifest } from '../plot/data.ts';
import { boxOf, cellOutline } from '../plot/extent.ts';
import type { Bounds, XY } from '../plot/extent.ts';
import type { Polygon } from '../plot/geometry.ts';

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

export class PlotOverlay {
  onClick?: (point: XY) => void;
  private outline: FeatureCollection = empty;
  // The dashed outline of the built plot cells, and the box around them. They come from the cell manifest.
  private area: FeatureCollection = empty;
  private areaBounds?: Bounds;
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
      map.addSource('plot-outline', { type: 'geojson', data: this.outline });
      map.addLayer({ id: 'plot-fill', type: 'fill', source: 'plot-outline', paint: { 'fill-color': '#12a082', 'fill-opacity': 0.28 } });
      map.addLayer({
        id: 'plot-line', type: 'line', source: 'plot-outline',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#006b52', 'line-width': 3 },
      });
      map.addLayer({
        id: 'plot-points', type: 'circle', source: 'plot-outline', filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': '#fff', 'circle-stroke-color': '#006b52', 'circle-stroke-width': 2, 'circle-radius': 4 },
      });
    });
    loadManifest().then(manifest => {
      this.area = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: cellOutline(manifest) }, properties: {} }] };
      this.areaBounds = boxOf(Object.keys(manifest.cells));
      this.map.getSource<GeoJSONSource>('plot-study')?.setData(this.area);
    }, () => {});
    map.on('click', event => {
      if (event.originalEvent.target instanceof Element && event.originalEvent.target.closest('.plot-corner')) return;
      this.onClick?.([event.lngLat.lng, event.lngLat.lat]);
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
