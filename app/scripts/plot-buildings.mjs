import { open } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { intersection, union } from 'polyclip-ts';
import { inBounds } from '../src/plot/extent.ts';
import { BOX } from './plot-env.mjs';
import { bounds, overlaps, polygonArea, signedArea, toLngLat, toMetres } from '../src/plot/geometry.ts';

export const MIN_AREA_M2 = 20;
const area = shape => shape.reduce((sum, polygon) => sum + polygonArea(polygon), 0);

function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : ring[0];
}

function footprint(shape) {
  const rings = shape.map(([outer]) => outer);
  const largest = rings.reduce((best, ring) => Math.abs(signedArea(ring)) > Math.abs(signedArea(best)) ? ring : best);
  return { shape, rings, point: centroid(largest), box: bounds(rings), area: area(shape) };
}

function mergeOverlapping(buildings) {
  const groups = buildings.map((_, i) => i);
  const owner = i => {
    while (groups[i] !== i) i = groups[i];
    return i;
  };
  buildings.sort((a, b) => a.box[0] - b.box[0]);
  for (const [i, a] of buildings.entries()) {
    for (let j = i + 1; j < buildings.length && buildings[j].box[0] <= a.box[2]; j++) {
      const b = buildings[j];
      if (!overlaps(a.box, b.box) || owner(i) === owner(j)) continue;
      // Shared walls and small digitising overlaps still belong to separate buildings.
      if (area(intersection(a.shape, b.shape)) >= Math.max(2, Math.min(a.area, b.area) * 0.2)) {
        groups[owner(j)] = owner(i);
      }
    }
  }
  const parts = new Map();
  buildings.forEach(({ shape }, i) => {
    const id = owner(i);
    if (!parts.has(id)) parts.set(id, []);
    parts.get(id).push(shape);
  });
  return [...parts.values()].map(shapes => footprint(shapes.length === 1 ? shapes[0] : union(...shapes)));
}

export async function openBuildingsArchive() {
  const archive = await open(new URL('../../pocs/data-probe/data/tiles/bma/bma.pmtiles', import.meta.url));
  const tiles = new PMTiles({
    getKey: () => 'local-bma',
    getBytes: async (offset, size) => {
      const bytes = new Uint8Array(size);
      const { bytesRead } = await archive.read(bytes, 0, size, offset);
      return { data: bytes.slice(0, bytesRead).buffer };
    },
  });
  const z = (await tiles.getHeader()).maxZoom;
  return { tiles, z, close: () => archive.close() };
}

export async function readBuildings(box = BOX, sharedArchive = null) {
  const handle = sharedArchive ?? await openBuildingsArchive();
  try {
    const { tiles, z } = handle;
    const size = 2 ** z;
    const tileX = x => Math.floor((x + 180) / 360 * size);
    const tileY = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * size);
    const [w, s, e, n] = box;
    const byId = new Map();
    let roofParts = 0;
    for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) {
      const tile = await tiles.getZxy(z, x, y);
      const layer = tile && new VectorTile(new PbfReader(tile.data)).layers.buildings;
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const row = layer.feature(i);
        if (row.properties.kind === 'building_part') { roofParts++; continue; }
        const geometry = row.toGeoJSON(x, y, z).geometry;
        const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        if (!parts.length) continue;
        const id = row.id ?? `${x}/${y}/${i}`;
        if (!byId.has(id)) byId.set(id, []);
        for (const [outer] of parts) byId.get(id).push([outer.map(toMetres)]);
      }
    }
    // Tile-edge pieces share an id. Join them before measuring footprint area.
    const buildings = [...byId.values()].flatMap(parts => {
      const shape = union(...parts);
      return shape.length && overlaps(bounds(shape.map(([ring]) => ring)), [...toMetres([w, s]), ...toMetres([e, n])])
        ? [footprint(shape)] : [];
    });
    const merged = mergeOverlapping(buildings);
    console.log({ roofParts, mergedFootprints: buildings.length - merged.length });
    return merged.filter(building => inBounds(toLngLat(building.point), box));
  } finally {
    if (!sharedArchive) await handle.close();
  }
}
