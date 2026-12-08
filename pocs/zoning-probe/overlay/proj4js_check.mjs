// Node proj4: what happens with the stock EPSG:24047 string (no towgs84) vs explicit shifts.
// Run: node proj4js_check.mjs   (needs: npm i proj4)
import proj4 from 'proj4';

const WGS_UTM = '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs';
const defs = {
  // spatialreference.org proj4 for EPSG:24047: NO towgs84
  'IND75_stock': '+proj=utm +zone=47 +ellps=evrst30 +units=m +no_defs',
  'IND75_1304': '+proj=utm +zone=47 +a=6377276.345 +rf=300.8017 +towgs84=210,814,289,0,0,0,0 +units=m +no_defs',
  'IND75_1812': '+proj=utm +zone=47 +a=6377276.345 +rf=300.8017 +towgs84=293,836,318,0.5,1.6,-2.8,2.1 +units=m +no_defs',
};
// A Siam Square point in WGS84 UTM47N, treated as an Indian 1975 coordinate pair
const E = 665931.9, N = 1520119.4;
for (const [k, d] of Object.entries(defs)) {
  const [x, y] = proj4(d, WGS_UTM, [E, N]);
  console.log(k.padEnd(12), 'dE', (x - E).toFixed(1), 'dN', (y - N).toFixed(1), '|d|', Math.hypot(x - E, y - N).toFixed(1), 'm');
}
// lon/lat result for the 1304 set
console.log('lon/lat (1304):', proj4(defs.IND75_1304, 'EPSG:4326', [E, N]).map(v => v.toFixed(6)).join(', '));
console.log('lon/lat (stock, i.e. silent no-shift):', proj4(defs.IND75_stock, 'EPSG:4326', [E, N]).map(v => v.toFixed(6)).join(', '));
