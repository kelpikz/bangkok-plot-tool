// Check five deed parcels, cell-boundary deduplication, holes and block fallback.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCell } from '../src/plot/data.ts';
import { bounds, contains, polygonArea, toLngLat, toMetres } from '../src/plot/geometry.ts';
import { estimatePlot } from '../src/plot/inspect.ts';
import { openCells } from './plot-cells.mjs';

const cells = await openCells();
const spots = [
  { point: [100.49520243, 13.79494187], area: 105.74 },
  { point: [100.50303375, 13.79782970], area: 125.88 },
  { point: [100.52361909, 13.80840123], area: 101.77 },
  { point: [100.53603242, 13.81146395], area: 190.79 },
  { point: [100.53821018, 13.81082990], area: 323.34 },
];
for (const { point, area } of spots) {
  const { estimate, data } = await cells.plotAt(point);
  assert.equal(estimate?.kind, 'parcel', `${point} selects a deed parcel`);
  const measured = polygonArea(estimate.ring.map(ring => ring.map(toMetres)));
  assert.ok(Math.abs(measured - area) < 2, `${point}: ${measured} m² instead of ${area} m²`);
  // Parcel selection also works where no block contains the click.
  assert.equal(estimatePlot(point, { ...data, blocks: [] })?.kind, 'parcel');
  console.log(`${point.join(', ')}: ${estimate.kind}, ${measured.toFixed(2)} m²`);
}

// Both files contain complete copies of parcels crossing the cell boundary.
const readCore = async key => decodeCell(await readFile(new URL(`../public/plot/cells/${key}.bin`, import.meta.url)), key)[0];
const left = await readCore('10049_1379');
const right = await readCore('10050_1379');
const rightIds = new Set(right.parcels.map(parcel => parcel[0]));
const shared = new Set(left.parcels.map(parcel => parcel[0]).filter(id => rightIds.has(id)));
assert.ok(shared.size, 'adjacent cells share parcels');
const seam = await cells.load([100.5, 13.795]);
assert.equal(seam.files.parcels.filter(([id]) => shared.has(id)).length, shared.size, 'merge keeps one copy per parcel id');
const edge = toMetres([100.5, 13.795])[0];
let seamChecked = false;
for (const parcel of seam.data.parcels.filter(row => shared.has(row.id) && row.box[0] < edge - 0.1 && row.box[2] > edge + 0.1)) {
  for (let i = 1; i < 20; i++) {
    const y = parcel.box[1] + (parcel.box[3] - parcel.box[1]) * i / 20;
    if (!contains([edge - 0.1, y], parcel.shape) || !contains([edge + 0.1, y], parcel.shape)) continue;
    const hits = [edge - 0.1, edge + 0.1].map(x => estimatePlot(toLngLat([x, y]), seam.data));
    if (hits.every(hit => hit?.kind === 'parcel') && JSON.stringify(hits[0].ring) === JSON.stringify(hits[1].ring)) {
      seamChecked = true;
      break;
    }
  }
  if (seamChecked) break;
}
assert.ok(seamChecked, 'both sides of a cell boundary select the same complete parcel');

// A click in a parcel hole or outside parcels falls back to the block.
const base = (await cells.load(spots[0].point)).data;
const centre = toMetres(spots[0].point);
const square = radius => [[-radius, -radius], [radius, -radius], [radius, radius], [-radius, radius], [-radius, -radius]]
  .map(([x, y]) => [centre[0] + x, centre[1] + y]);
const blockShape = [square(100)];
const shape = [square(50), square(10)];
const synthetic = {
  ...base,
  blocks: [{ id: 1, shape: blockShape, ring: blockShape.map(ring => ring.map(toLngLat)), box: bounds(blockShape) }],
  lots: new Map(), sites: [], parcels: [{ id: 1, shape, box: bounds(shape) }],
};
assert.equal(estimatePlot(toLngLat([centre[0] + 25, centre[1]]), synthetic)?.kind, 'parcel');
assert.equal(estimatePlot(toLngLat(centre), synthetic)?.kind, 'block');
assert.equal(estimatePlot(toLngLat([centre[0] + 75, centre[1]]), synthetic)?.kind, 'block');
assert.equal(estimatePlot(toLngLat([centre[0] + 125, centre[1]]), synthetic), undefined);
assert.equal((await readCore('10052_1372')).parcels.length, 0, 'older cells without a parcel layer still decode');
console.log(`Boundary, deduplication, holes, fallback and legacy cells passed (${shared.size} shared parcels).`);
