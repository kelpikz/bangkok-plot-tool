// Picks the 0.01 degree cells that overlap a boundary file (GeoJSON, lon/lat). Used by build-cells.mjs and build-cell-lots.mjs.
// Cells are sorted in rings outward from the inner box, closest first.
import { readFileSync } from 'node:fs';

const INNER = [10051, 1370, 10055, 1374]; // first and last inner cell: x 10051..10055, y 1370..1374

function polygonsOf(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}
function contains(polygon, [x, y]) {
  let hit = false;
  for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1];
    const [x1, y1] = ring[i];
    if ((y0 > y) !== (y1 > y) && x < x0 + (y - y0) / (y1 - y0) * (x1 - x0)) hit = !hit;
  }
  return hit;
}
// Does the segment a-b cross the segment c-d?
function cross(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}
function touches(polygon, [w, s, e, n]) {
  const corners = [[w, s], [e, s], [e, n], [w, n]];
  if (contains(polygon, corners[0])) return true; // box corner inside the polygon
  for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]];
    if (a[0] >= w && a[0] <= e && a[1] >= s && a[1] <= n) return true; // polygon vertex inside the box
    for (let k = 0; k < 4; k++) if (cross(a, b, corners[k], corners[(k + 1) % 4])) return true;
  }
  return false;
}

// Returns cells [{ key, cx, cy, ring }] that overlap the boundary, closest ring first.
export function maskCells(file) {
  const features = JSON.parse(readFileSync(file, 'utf8')).features;
  const polygons = features.flatMap(feature => polygonsOf(feature.geometry));
  const boxes = polygons.map(polygon => polygon[0].reduce(([w, s, e, n], [x, y]) =>
    [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity]));
  const west = Math.floor(Math.min(...boxes.map(b => b[0])) * 100), east = Math.ceil(Math.max(...boxes.map(b => b[2])) * 100);
  const south = Math.floor(Math.min(...boxes.map(b => b[1])) * 100), north = Math.ceil(Math.max(...boxes.map(b => b[3])) * 100);
  const cells = [];
  for (let cx = west; cx < east; cx++) for (let cy = south; cy < north; cy++) {
    const box = [cx, cy, cx + 1, cy + 1].map(v => v / 100);
    if (!polygons.some((polygon, i) => boxes[i][0] <= box[2] && boxes[i][2] >= box[0] && boxes[i][1] <= box[3] && boxes[i][3] >= box[1] && touches(polygon, box))) continue;
    const ring = Math.max(INNER[0] - cx, cx - INNER[2], INNER[1] - cy, cy - INNER[3], 0);
    const dist = Math.hypot(cx - (INNER[0] + INNER[2]) / 2, cy - (INNER[1] + INNER[3]) / 2);
    cells.push({ key: `${cx}_${cy}`, cx, cy, ring, dist });
  }
  return cells.sort((a, b) => a.ring - b.ring || a.dist - b.dist);
}
