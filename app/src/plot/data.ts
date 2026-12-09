import type { FeatureCollection, LineString, MultiLineString, MultiPoint, MultiPolygon as GeoMultiPolygon, Polygon as GeoPolygon, Point } from 'geojson';
import { boxOf, cellsFor } from './extent.ts';
import type { Bounds, Manifest, XY } from './extent.ts';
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
};
export type PublicWayProperties = { id: number; kind: number; name: string };
export type ZoneProperties = { code: string; subzone: string | null; layerFar: number | null; layerOsr: number | null };
export type HeightProperties = { code: string; type: number; name: string; site: string; urls: string[] };
type StationProperties = { name: string; kind: 'platform' | 'station point' };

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
  parcels: [number, number[][][]][];
};

// One cell file (scripts/pack-cells.mjs, read by decodeCell): the layers cut to the cell, without the FeatureCollection wrapper.
type CellLayer = 'blocks' | 'roads' | 'fallback' | 'publicWays' | 'zones2556' | 'zonesDraft' | 'height' | 'stations';
type Pieces<K extends CellLayer> = Omit<PlotFiles[K]['features'][number], 'type'>[];
export type CellCore = { [K in CellLayer]: Pieces<K> } & { sites: XY[]; parcels: PlotFiles['parcels'] };
export type CellLots = PlotFiles['lots'];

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

// `area` is the box of the cells the files come from. Plots on its edge are cut by the end of the data.
export function makePlotData(files: PlotFiles, area: Bounds) {
  const englishNames = new Map(files.roads.features.flatMap(({ properties: { name, en } }) => name && en ? [[name, en]] : []));
  return {
    area,
    blocks: files.blocks.features.map(({ geometry, properties }) => {
      const ring = geometry.coordinates as Polygon;
      const shape = ring.map(metricRing);
      return { ring, shape, id: properties.id, box: bounds(shape) };
    }),
    lots: lotsByBlock(files.lots),
    parcels: files.parcels.flatMap(([id, pieces]) => pieces.map(piece => {
      const shape = piece.map(decodeRing);
      return { id, shape, box: bounds(shape) };
    })),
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

// Cells are cut at their edges. Pieces with the same key join into one feature (as scripts/merge-cells.mjs does).
type Piece = { geometry: { type: string; coordinates: unknown[] }; properties: unknown };
function join(pieces: Piece[], keyOf: (piece: Piece) => string, type: 'MultiLineString' | 'MultiPolygon') {
  const byKey = new Map<string, Piece>();
  for (const { geometry, properties } of pieces) {
    const parts = geometry.type === type ? geometry.coordinates : [geometry.coordinates];
    const key = keyOf({ geometry, properties });
    const old = byKey.get(key);
    if (old) for (const part of parts) old.geometry.coordinates.push(part);
    else byKey.set(key, { geometry: { type, coordinates: [...parts] }, properties });
  }
  return [...byKey.values()];
}
const collection = <F>(features: unknown[]) => ({ type: 'FeatureCollection', features }) as F;
// OSM ids repeat across cells (one id can be two roads), so the name is part of the road key.
const roadKey = ({ properties }: Piece) => `${(properties as RoadProperties).id}|${(properties as RoadProperties).name}`;

export function mergeCells(cells: CellCore[], lots: CellLots[]): PlotFiles {
  const all = <K extends CellLayer>(layer: K) => cells.flatMap(cell => cell[layer] as unknown as Piece[]);
  const blocks = new Map(cells.flatMap(cell => cell.blocks).map(block => [block.properties.id, block]));
  return {
    blocks: collection([...blocks.values()]),
    roads: collection(join(all('roads'), roadKey, 'MultiLineString')),
    fallback: collection(join(all('fallback'), roadKey, 'MultiLineString')),
    publicWays: collection(join(all('publicWays'), ({ properties }) => String((properties as PublicWayProperties).id), 'MultiPolygon')),
    zones2556: collection(all('zones2556')),
    zonesDraft: collection(all('zonesDraft')),
    height: collection(join(all('height'), ({ properties }) => JSON.stringify(properties), 'MultiPolygon')),
    stations: collection([...new Map(all('stations').map(station => [JSON.stringify(station), station])).values()]),
    sites: collection([{ type: 'Feature', geometry: { type: 'MultiPoint', coordinates: cells.flatMap(cell => cell.sites) }, properties: {} }]),
    lots: { lots: lots.flatMap(file => file.lots) },
    // Parcel geometry is complete in every cell it touches, so keep one copy per id.
    parcels: [...new Map(cells.flatMap(cell => cell.parcels).map(parcel => [parcel[0], parcel])).values()],
  };
}

// Cell files are binary (scripts/pack-cells.mjs describes the format). Coordinates are whole steps on a fixed grid
// of longitude and latitude. Grid 0 has GRID_X steps in 0.01° of longitude and GRID_Y in 0.01° of latitude (about 10 cm each).
// Grid 1 has 100000 steps in 0.01° (1e-7°, about 1 cm).
export const GRID_X = 10816;
export const GRID_Y = 11064;

class Reader {
  at = 0;
  bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  uint() {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  }
  int() {
    const value = this.uint();
    return value % 2 ? -(value + 1) / 2 : value / 2;
  }
  // Numbers with up to two decimals. 0 means no number.
  number() {
    const value = this.uint();
    return value ? (value - 1) / 100 : null;
  }
  text(length: number) {
    const text = new TextDecoder().decode(this.bytes.subarray(this.at, this.at + length));
    this.at += length;
    return text;
  }
}

/** Reads one cell file. `key` is the cell key, for example "10051_1370". Lots keep their decimetre steps (see decodeRing). */
export function decodeCell(buffer: ArrayBuffer | Uint8Array, key: string): [CellCore, CellLots] {
  const [cx, cy] = key.split('_').map(Number);
  const reader = new Reader(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer));
  const strings = Array.from({ length: reader.uint() }, () => reader.text(reader.uint()));
  const string = () => strings[reader.uint()];
  const optionalString = () => { const at = reader.uint(); return at ? strings[at - 1] : null; };
  const repeat = <T>(read: () => T) => Array.from({ length: reader.uint() }, read);

  // Steps count from the cell corner. A ring starts from the first point of the last ring read in the layer.
  // Longitude and latitude come from the whole step count, so one point read from two cells gives the same number.
  let scaleX = 1;
  let scaleY = 1;
  let cursor: XY = [0, 0];
  const ring = (closed: boolean): XY[] => {
    const out: XY[] = [];
    let [x, y] = cursor;
    for (let i = reader.uint(); i > 0; i--) {
      x += reader.int();
      y += reader.int();
      out.push([(cx * scaleX + x) / (scaleX * 100), (cy * scaleY + y) / (scaleY * 100)]);
      if (out.length === 1) cursor = [x, y];
    }
    if (closed) out.push(out[0]);
    return out;
  };
  const rings = () => repeat(() => ring(true));
  const polygons = () => repeat(rings);
  const lines = () => repeat(() => ring(false));
  const setGrid = () => {
    const fine = reader.uint() === 1;
    scaleX = fine ? 100000 : GRID_X;
    scaleY = fine ? 100000 : GRID_Y;
    cursor = [0, 0];
  };
  const layer = <T>(read: () => T) => {
    setGrid();
    return repeat(read);
  };

  let lastId = 0;
  const blocks = layer(() => {
    lastId += reader.int();
    return { geometry: { type: 'Polygon' as const, coordinates: rings() }, properties: { id: lastId } };
  });
  const road = () => {
    const properties: RoadProperties = { id: string(), layer: reader.number(), name: string(), en: string(), width: reader.number() };
    return { geometry: { type: 'MultiLineString' as const, coordinates: lines() }, properties };
  };
  const roads = layer(road);
  // A fallback road that is the same as a road points to it.
  const fallback = layer(() => {
    const same = reader.uint();
    return same ? roads[same - 1] : road();
  });
  const publicWays = layer(() => {
    const properties: PublicWayProperties = { id: reader.uint(), kind: 1, name: string() };
    return { geometry: { type: 'MultiPolygon' as const, coordinates: polygons() }, properties };
  });
  const zones = () => layer(() => {
    const properties: ZoneProperties = { code: string(), subzone: optionalString(), layerFar: reader.number(), layerOsr: reader.number() };
    return { geometry: { type: 'MultiPolygon' as const, coordinates: polygons() }, properties };
  });
  const zones2556 = zones();
  const zonesDraft = zones();
  const height = layer(() => {
    const properties: HeightProperties = {
      code: string(), type: reader.uint(), name: string(), site: string(), urls: repeat(string),
    };
    return { geometry: { type: 'MultiPolygon' as const, coordinates: polygons() }, properties };
  });
  const stations = layer(() => {
    const properties: StationProperties = { name: string(), kind: reader.uint() ? 'station point' : 'platform' };
    const shape = reader.uint();
    const geometry = shape === 0 ? { type: 'Point' as const, coordinates: ring(false)[0] }
      : shape === 1 ? { type: 'Polygon' as const, coordinates: rings() } : { type: 'MultiPolygon' as const, coordinates: polygons() };
    return { geometry, properties };
  });
  // Building sites: one list of points.
  setGrid();
  const sites: XY[] = [];
  let [x, y] = [0, 0];
  for (let i = reader.uint(); i > 0; i--) {
    x += reader.int();
    y += reader.int();
    sites.push([(cx * scaleX + x) / (scaleX * 100), (cy * scaleY + y) / (scaleY * 100)]);
  }
  // Lots: block id, then 2 × pieces + parcel flag. A ring is the point count and then its steps, in the layout decodeRing reads.
  let blockId = 0;
  let [lx, ly] = [0, 0];
  const readPieces = (count: number) => Array.from({ length: count }, () => repeat(() => {
    const flat: number[] = [];
    for (let i = reader.uint(); i > 0; i--) {
      if (flat.length) flat.push(reader.int(), reader.int());
      else {
        const [dx, dy] = [reader.int(), reader.int()];
        flat.push(lx + dx, ly + dy);
        [lx, ly] = [lx + dx, ly + dy];
      }
    }
    return flat;
  }));
  const lots = repeat(() => {
    blockId += reader.int();
    const header = reader.uint();
    const pieces = readPieces(Math.floor(header / 2));
    return (header % 2 ? [blockId, pieces, 1] : [blockId, pieces]) as CellLots['lots'][number];
  });
  // Older cells end after the lots layer. New cells append complete deed parcels.
  let parcelId = 0;
  [lx, ly] = [0, 0];
  const parcels: PlotFiles['parcels'] = reader.at < reader.bytes.length ? repeat(() => {
    parcelId += reader.int();
    return [parcelId, readPieces(reader.uint())];
  }) : [];
  return [{ blocks, roads, fallback, publicWays, zones2556, zonesDraft, height, stations, sites, parcels } as unknown as CellCore, { lots }];
}

async function getResponse(name: string) {
  const response = await fetch(`${import.meta.env.BASE_URL}plot/${name}`);
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
  return response;
}
const getJson = async <T>(name: string): Promise<T> => (await getResponse(name)).json();
const getCell = async (key: string) => decodeCell(await (await getResponse(`cells/${key}.bin`)).arrayBuffer(), key);

async function getRules() {
  const rules = await getJson<Rules>('rules-silom.json');
  if (!rules.meta || !rules.buildingTypes?.length || !rules.zones || !rules.overlays || !Array.isArray(rules.buildingControl)) {
    throw new Error('Invalid plot rules');
  }
  return { rules, stub: false };
}

const once = <T>(load: () => Promise<T>) => {
  let promise: Promise<T> | undefined;
  return () => promise ??= load().catch(error => { promise = undefined; throw error; });
};
export const loadManifest = once(() => getJson<Manifest>('cells/index.json'));
const loadRules = once(getRules);

// Cells already fetched stay in memory (the least recently used go first), and so do the last few merged areas.
const MAX_CELLS = 60;
const MAX_AREAS = 3;
const cellCache = new Map<string, Promise<[CellCore, CellLots]>>();
function loadCell(key: string) {
  let cell = cellCache.get(key);
  cellCache.delete(key);
  if (!cell) {
    const failed = () => { if (cellCache.get(key) === cell) cellCache.delete(key); };
    cell = getCell(key);
    cell.catch(failed);
  }
  cellCache.set(key, cell);
  for (const old of cellCache.keys()) {
    if (cellCache.size <= MAX_CELLS) break;
    cellCache.delete(old);
  }
  return cell;
}

type Loaded = { data: PlotData; rules: Rules; stub: boolean };
const areaCache = new Map<string, Promise<Loaded>>();

/**
 * Plot data for a plot at `area` (a point, or a box in longitude and latitude): the cells around it,
 * merged. The same cells give the same object back.
 */
export async function loadPlotData(area: XY | Bounds): Promise<Loaded> {
  const box: Bounds = area.length === 2 ? [area[0], area[1], area[0], area[1]] : area;
  const keys = cellsFor(box, await loadManifest());
  if (!keys.length) throw new Error('No plot data here');
  const id = keys.join(',');
  let loaded = areaCache.get(id);
  areaCache.delete(id);
  if (!loaded) {
    loaded = Promise.all([loadRules(), ...keys.map(loadCell)]).then(([rules, ...cells]) => ({
      data: makePlotData(mergeCells(cells.map(cell => cell[0]), cells.map(cell => cell[1])), boxOf(keys)), ...rules,
    }));
    loaded.catch(() => { if (areaCache.get(id) === loaded) areaCache.delete(id); });
  }
  areaCache.set(id, loaded);
  for (const old of areaCache.keys()) {
    if (areaCache.size <= MAX_AREAS) break;
    areaCache.delete(old);
  }
  return loaded;
}
