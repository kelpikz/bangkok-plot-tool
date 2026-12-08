// Draws one square of the plot data to a PNG, to check the lots by eye.
// Grey: buildings. Black: block outlines. Blue: estimated lots. Orange: road centre lines. Red dot: centre.
// Usage: node scripts/draw-lots.mjs <lng> <lat> <halfSizeM> <out.png>
// PLOT_CELLS=<dir> reads the plot cells from another folder (default: app/public/plot/cells), for example a folder made by pack-cells.mjs.
import { open } from 'node:fs/promises';
const [lng, lat, half, out] = process.argv.slice(2);
const app = new URL('../', import.meta.url).href;
const { VectorTile } = await import(new URL('node_modules/@mapbox/vector-tile/index.js', app));
const { PbfReader } = await import(new URL('node_modules/pbf/index.js', app));
const { PMTiles } = await import(new URL('node_modules/pmtiles/dist/esm/index.js', app));
const { chromium } = await import(new URL('node_modules/playwright-core/index.mjs', app));
const { toMetres } = await import(new URL('src/plot/geometry.ts', app));
const { openCells } = await import(new URL('scripts/plot-cells.mjs', app));
const c = toMetres([+lng, +lat]); const H = +half;
const reach = H / 111000 * 1.2;
const { files, data } = await (await openCells()).load([+lng - reach, +lat - reach, +lng + reach, +lat + reach]);
const sx = p => ((p[0] - c[0] + H) / (2 * H) * 900).toFixed(1), sy = p => ((c[1] + H - p[1]) / (2 * H) * 900).toFixed(1);
const path = rings => rings.map(r => 'M' + r.map(p => sx(p) + ',' + sy(p)).join('L') + 'Z').join('');
let svg = '';
// buildings
const archive = await open(new URL('public/tiles/bma.pmtiles', app));
const tiles = new PMTiles({ getKey: () => 'k', getBytes: async (o, s) => { const b = new Uint8Array(s); const { bytesRead } = await archive.read(b, 0, s, o); return { data: b.slice(0, bytesRead).buffer }; } });
const z = 15, n = 2 ** z;
const tx = x => Math.floor((x + 180) / 360 * n), ty = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * n);
const d = H / 111000 * 1.2;
for (let x = tx(+lng - d); x <= tx(+lng + d); x++) for (let y = ty(+lat + d); y <= ty(+lat - d); y++) {
  const t = await tiles.getZxy(z, x, y); const l = t && new VectorTile(new PbfReader(t.data)).layers.buildings; if (!l) continue;
  for (let i = 0; i < l.length; i++) { const g = l.feature(i).toGeoJSON(x, y, z).geometry; const ps = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const p of ps) svg += `<path d="${path(p.map(r => r.map(toMetres)))}" fill="#ccc" stroke="#888" stroke-width="0.5"/>`; }
}
await archive.close();
const blocksFile = files.blocks;
for (const f of blocksFile.features) { const r = f.geometry.coordinates.map(r => r.map(toMetres)); if (r[0].some(p => Math.abs(p[0] - c[0]) < H && Math.abs(p[1] - c[1]) < H)) svg += `<path d="${path(r)}" fill="none" stroke="#000" stroke-width="2"/>`; }
for (const [, lots] of data.lots) for (const lot of lots) if (lot.shape[0].some(p => Math.abs(p[0] - c[0]) < H && Math.abs(p[1] - c[1]) < H)) svg += `<path d="${path(lot.shape)}" fill="rgba(30,100,255,0.12)" stroke="#1e64ff" stroke-width="1.2"/>`;
for (const f of files.roads.features) {
  const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const line of lines) { const m = line.map(toMetres); if (m.some(p => Math.abs(p[0] - c[0]) < H && Math.abs(p[1] - c[1]) < H)) svg += `<path d="M${m.map(p => sx(p) + ',' + sy(p)).join('L')}" fill="none" stroke="#f08000" stroke-width="1" stroke-dasharray="4 3"/>`; }
}
svg += `<circle cx="450" cy="450" r="5" fill="red"/>`;
const html = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" style="background:#fff">${svg}</svg>`;
const browser = await chromium.launch({ executablePath: (await import(new URL('bench/lib/session.mjs', app))).EDGE }); const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
await page.setContent(html); await page.screenshot({ path: out }); await browser.close();
console.log('saved', out);
