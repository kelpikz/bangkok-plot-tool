import type { FeatureCollection, Geometry, LineString, MultiLineString, MultiPoint, MultiPolygon as GeoMultiPolygon, Polygon as GeoPolygon, Point } from 'geojson';
import type { XY } from './extent.ts';
import { bounds, toMetres } from './geometry.ts';
import type { MultiPolygon, Polygon } from './geometry.ts';
import type { Rules } from './rules.ts';

export const plans = ['2556', '2568-draft'] as const;
export type Plan = typeof plans[number];
type PolygonGeometry = GeoPolygon | GeoMultiPolygon;
type LineGeometry = LineString | MultiLineString;

export type RoadProperties = {
  id: string;
  layer: number | null;
  name: string;
  en: string;
  width: number | null;
  surfaceWidth: number | null;
};
export type PublicWayProperties = { id: number; kind: number; name: string };
export type ZoneProperties = { code: string; subzone: string | null; layerFar: number | null; layerOsr: number | null };
export type HeightProperties = { code: string; type: number; name: string; site: string; gazette: string; urls: string[] };
type StationProperties = { name: string; lines: string[]; kind: 'platform' | 'station point' };

export type PlotFiles = {
  blocks: FeatureCollection<GeoPolygon, { id: number }>;
  roads: FeatureCollection<LineGeometry, RoadProperties>;
  fallback: FeatureCollection<LineGeometry, RoadProperties>;
  publicWays: FeatureCollection<PolygonGeometry, PublicWayProperties>;
  zones2556: FeatureCollection<PolygonGeometry, ZoneProperties>;
  zonesDraft: FeatureCollection<PolygonGeometry, ZoneProperties>;
  height: FeatureCollection<PolygonGeometry, HeightProperties>;
  stations: FeatureCollection<Point | LineGeometry | PolygonGeometry, StationProperties>;
  sites: FeatureCollection<MultiPoint>;
  lots: { lots: [number, number[][][], 1?][] };
};

export const plotFiles = {
  sites: 'building-sites.geojson', lots: 'lots.json', blocks: 'blocks.geojson', roads: 'roads.geojson', fallback: 'fallback-roads.geojson', publicWays: 'public-ways.geojson',
  zones2556: 'zones-2556.geojson', zonesDraft: 'zones-2568-draft.geojson', height: 'height-control.geojson', stations: 'stations.geojson',
} as const;

const metricRing = (ring: number[][]) => ring.map(point => toMetres(point as XY));
function polygons(geometry: PolygonGeometry): MultiPolygon {
  const source = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return source.map(polygon => polygon.map(metricRing));
}

// Lot rings are flat lists of decimetre steps in the local metre plane (scripts/build-lots.mjs).
// A third entry of 1 marks a lot that is a BMA land-ownership outline.
function decodeRing(flat: number[]): XY[] {
  const ring: XY[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    ring.push([x / 10, y / 10]);
  }
  return [...ring, ring[0]];
}

function lotsByBlock(file: PlotFiles['lots']) {
  const byBlock = new Map<number, { shape: Polygon; box: ReturnType<typeof bounds>; parcel: boolean }[]>();
  for (const [block, pieces, parcel] of file.lots) {
    const list = byBlock.get(block) ?? [];
    for (const piece of pieces) {
      const shape = piece.map(decodeRing);
      list.push({ shape, box: bounds(shape), parcel: parcel === 1 });
    }
    byBlock.set(block, list);
  }
  return byBlock;
}

function lines(geometry: LineGeometry) {
  return (geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates).map(metricRing);
}

function areas<P>(collection: FeatureCollection<PolygonGeometry, P>) {
  return collection.features.map(({ geometry, properties }) => {
    const shape = polygons(geometry);
    return { shape, properties, box: bounds(shape.flat()), boxes: shape.map(polygon => bounds(polygon)) };
  });
}

function roadLines(collection: PlotFiles['roads'], englishNames: Map<string, string>) {
  return collection.features.flatMap(({ geometry, properties }) => lines(geometry).map(line => ({
    line, properties: { ...properties, en: englishNames.get(properties.name) ?? properties.en }, box: bounds([line]),
  })));
}

export function makePlotData(files: PlotFiles) {
  const englishNames = new Map(files.roads.features.flatMap(({ properties: { name, en } }) => name && en ? [[name, en]] : []));
  return {
    blocks: files.blocks.features.map(({ geometry, properties }) => {
      const ring = geometry.coordinates as Polygon;
      const shape = ring.map(metricRing);
      return { ring, shape, id: properties.id, box: bounds(shape) };
    }),
    lots: lotsByBlock(files.lots),
    sites: files.sites.features.flatMap(({ geometry }) => geometry.coordinates.map(point => toMetres(point as XY))),
    roads: roadLines(files.roads, englishNames),
    fallback: roadLines(files.fallback, englishNames),
    publicWays: areas(files.publicWays).filter(row => row.properties.kind === 1).flatMap(row =>
      row.shape.map(polygon => ({ polygon, box: bounds(polygon), properties: row.properties }))),
    zones: { '2556': areas(files.zones2556), '2568-draft': areas(files.zonesDraft) },
    height: areas(files.height),
    stations: files.stations.features.map(({ geometry, properties }) => {
      const shape = geometry.type === 'Point' ? { point: toMetres(geometry.coordinates as XY) }
        : geometry.type === 'LineString' || geometry.type === 'MultiLineString' ? { lines: lines(geometry) }
        : { polygons: polygons(geometry) };
      return { shape, properties };
    }),
  };
}

export type PlotData = ReturnType<typeof makePlotData>;
export type RoadLine = PlotData['roads'][number];

async function getJson<T>(name: string): Promise<T> {
  const response = await fetch(`${import.meta.env.BASE_URL}plot/${name}`);
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
  return response.json();
}

async function getRules() {
  try {
    const rules = await getJson<Rules>('rules-silom.json');
    if (!rules.meta || !rules.buildingTypes?.length || !rules.zones || !rules.overlays || !Array.isArray(rules.buildingControl)) {
      throw new Error('Invalid plot rules');
    }
    return { rules, stub: false };
  } catch {
    return { rules: await getJson<Rules>('rules-silom.stub.json'), stub: true };
  }
}

let loaded: Promise<{ data: PlotData; rules: Rules; stub: boolean }> | undefined;
export function loadPlotData() {
  if (!loaded) {
    loaded = Promise.all([
      Promise.all(Object.entries(plotFiles).map(async ([key, name]) => [key, await getJson<FeatureCollection<Geometry>>(name)])),
      getRules(),
    ]).then(([files, rules]) => ({ data: makePlotData(Object.fromEntries(files) as PlotFiles), ...rules }))
      .catch(error => { loaded = undefined; throw error; });
  }
  return loaded;
}
