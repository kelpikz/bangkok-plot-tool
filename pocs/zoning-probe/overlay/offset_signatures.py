"""Offset signatures at Bangkok: how a wrong CRS/transform shows up (plotted minus true, metres, E/N).
Compare with the offset you measure between zoning edges and OSM roads. Run: python -I offset_signatures.py"""
from pyproj import CRS, Transformer
W = CRS.from_epsg(32647)
def ind(towgs):  # Indian 1975 UTM47N with an explicit TOWGS84
    return CRS.from_proj4(f"+proj=utm +zone=47 +a=6377276.345 +rf=300.8017 +towgs84={towgs} +units=m +no_defs")
S1304, S1812 = "210,814,289,0,0,0,0", "293,836,318,0.5,1.6,-2.8,2.1"
stock = CRS.from_proj4("+proj=utm +zone=47 +ellps=evrst30 +units=m +no_defs")   # spatialreference.org string, no towgs84
E, N = 665931.9, 1520119.4   # Siam Square, WGS84 UTM47N
def to_w(src, e, n): return Transformer.from_crs(src, W, always_xy=True).transform(e, n)
# Dataset really in Indian 1975. Numbers (e,n) are what is stored in the file. Truth = proper transform.
# Build file numbers by inverting 1304 truth:
fe, fn = Transformer.from_crs(W, ind(S1304), always_xy=True).transform(E, N)
truth = (E, N)
rows = {
 "A. correct (1304)":                           to_w(ind(S1304), fe, fn),
 "B. file Indian75, treated as WGS84 UTM":      (fe, fn),
 "C. file Indian75, stock proj4 (no towgs84)":  to_w(stock, fe, fn),
 "D. file Indian75, EPSG:1812 transform":       to_w(ind(S1812), fe, fn),
 "E. file is WGS84, wrongly shifted as Ind75":  to_w(ind(S1304), E, N),
}
print(f"{'case':46s}{'dE m':>8s}{'dN m':>8s}")
for k, (x, y) in rows.items():
    print(f"{k:46s}{x-truth[0]:8.1f}{y-truth[1]:8.1f}")
