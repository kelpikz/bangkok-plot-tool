// Browser-side lookup logic, tested in Node. Run: node lookup_probe.mjs (needs: npm i @turf/turf flatbush)
import * as turf from '@turf/turf';
import Flatbush from 'flatbush';

// Fake zoning: a 12k-polygon grid over Bangkok to time the index. Two real-looking neighbours near Siam.
const W = 100.30, S = 13.50, E = 100.95, N = 14.00;
const feats = [];
const nx = 120, ny = 100;               // 12,000 cells
const dx = (E - W) / nx, dy = (N - S) / ny;
const codes = ['ย.5', 'ย.8', 'พ.3', 'อ.2', 'ก.1', 'ส'];
for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
  const x0 = W + i * dx, y0 = S + j * dy;
  feats.push(turf.polygon([[[x0, y0], [x0 + dx, y0], [x0 + dx, y0 + dy], [x0, y0 + dy], [x0, y0]]],
    { zone: codes[(i * 7 + j * 3) % codes.length], id: i * ny + j }));
}
// index
let t0 = performance.now();
const idx = new Flatbush(feats.length);
for (const f of feats) { const [a, b, c, d] = turf.bbox(f); idx.add(a, b, c, d); }
idx.finish();
console.log('build index', feats.length, 'polys', (performance.now() - t0).toFixed(1), 'ms');

// A plot (~40 m x 60 m) placed on a cell boundary so it straddles two zones
const bx = W + 50 * dx, by = S + 50 * dy;       // a cell corner
const m = 1 / 111320;                            // ~1 m in degrees lat
const plot = turf.polygon([[[bx - 20 * m * 1.03, by - 30 * m], [bx + 20 * m * 1.03, by - 30 * m],
  [bx + 20 * m * 1.03, by + 30 * m], [bx - 20 * m * 1.03, by + 30 * m], [bx - 20 * m * 1.03, by - 30 * m]]]);
t0 = performance.now();
const [a, b, c, d] = turf.bbox(plot);
const hits = idx.search(a, b, c, d).map(i => feats[i]).filter(f => turf.booleanIntersects(f, plot));
const parts = hits.map(f => {
  const ix = turf.intersect(turf.featureCollection([f, plot]));
  return ix && { zone: f.properties.zone, area: turf.area(ix) };
}).filter(Boolean);
console.log('lookup', (performance.now() - t0).toFixed(2), 'ms');
const tot = turf.area(plot);
for (const p of parts) console.log(' ', p.zone, p.area.toFixed(1), 'm2', (100 * p.area / tot).toFixed(1) + '%');
console.log('plot area', tot.toFixed(1), 'sum parts', parts.reduce((s, p) => s + p.area, 0).toFixed(1));

// Sliver filter: ignore parts < 1% of plot (digitising noise)
console.log('after 1% sliver filter:', parts.filter(p => p.area / tot > 0.01).map(p => p.zone).join(', '));

// 500 m station radius: turf.buffer (geodesic) vs. flat distance
const station = turf.point([100.5347, 13.7456]);
const buf = turf.buffer(station, 0.5, { units: 'kilometers', steps: 32 });
const centroid = turf.centroid(plot);
console.log('plot inside 500m buffer?', turf.booleanPointInPolygon(centroid, buf),
  '| dist', (turf.distance(station, centroid) * 1000).toFixed(0), 'm');
// Rule choice: centroid vs. any-part vs. nearest-edge distance
const edgeDist = turf.pointToPolygonDistance ? turf.pointToPolygonDistance(station, plot, { units: 'kilometers' }) : null;
console.log('edge dist', edgeDist !== null ? (edgeDist * 1000).toFixed(0) + ' m' : 'n/a');

// Nearest road: lines + flatbush neighbors, then pointToLineDistance
const roads = [
  turf.lineString([[bx - 0.002, by - 0.001], [bx + 0.002, by - 0.001]], { name: 'soi A', width: 6 }),
  turf.lineString([[bx - 0.001, by + 0.003], [bx + 0.003, by + 0.003]], { name: 'main', width: 30 }),
];
const near = roads.map(r => ({ r, d: turf.pointToLineDistance(centroid, r, { units: 'meters' }) })).sort((p, q) => p.d - q.d);
console.log('nearest road', near[0].r.properties.name, near[0].d.toFixed(0), 'm; 2nd', near[1].r.properties.name, near[1].d.toFixed(0), 'm');
