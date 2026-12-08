"""Indian 1975 (EPSG:24047, UTM47N) vs WGS84 at Bangkok. Run: python -I datum_shift.py"""
import math
from pyproj import CRS, Transformer
from pyproj.transformer import TransformerGroup

# Bangkok landmarks (WGS84 lon, lat)
PTS = {"Siam Sq": (100.5347, 13.7456), "Don Mueang": (100.6070, 13.9126), "Bang Na": (100.6050, 13.6680)}
WGS_UTM = CRS.from_epsg(32647)
IND_UTM = CRS.from_epsg(24047)

print("PROJ operations EPSG:24047 -> EPSG:32647 (ranked):")
g = TransformerGroup(IND_UTM, WGS_UTM, always_xy=True)
for t in g.transformers:
    print("  -", t.description, "| accuracy:", t.accuracy)
print("unavailable:", [t.description for t in g.unavailable_operations])

# Same easting/northing numbers read as Indian 1975 vs as WGS84 UTM: the error if you mislabel the CRS
w2u = Transformer.from_crs(4326, WGS_UTM, always_xy=True)
for name, (lon, lat) in PTS.items():
    e, n = w2u.transform(lon, lat)
    print(f"\n{name}: WGS84 UTM47N E={e:.1f} N={n:.1f}")
    # treat these same numbers as Indian 1975 UTM 47N -> what WGS84 location do they really denote
    for t in g.transformers:
        tr = Transformer.from_pipeline(t.to_wkt()) if False else t
        try:
            x, y = tr.transform(e, n)
        except Exception as ex:
            print("   err", ex); continue
        d = math.hypot(x - e, y - n)
        dE, dN = x - e, y - n
        print(f"   [{t.description[:60]}] dE={dE:+.1f} dN={dN:+.1f} |d|={d:.1f} m")

# Explicit parameter sets via proj strings (geographic-level comparison)
print("\nExplicit towgs84 sets, point Siam Sq, shift of geographic coords in metres:")
lon, lat = PTS["Siam Sq"]
sets = {
 "EPSG:1304 (210,814,289) geocentric": "+towgs84=210,814,289",
 "EPSG:1812 (293,836,318,rot,scale) posvec": "+towgs84=293,836,318,0.5,1.6,-2.8,2.1",
 "EPSG:1537 Total-Fina/Bongkot (204.5,837.9,294.8)": "+towgs84=204.5,837.9,294.8",
 "NIMA 'Indian 1975 Thailand' (209,818,290)": "+towgs84=209,818,290",
}
base = "+proj=utm +zone=47 +a=6377276.345 +rf=300.8017 +units=m +no_defs "
w84 = "+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs"
# Treat Indian 1975 lon/lat = WGS84 lon/lat numerically, then go to WGS84 by each shift
for k, v in sets.items():
    src = base + v
    tr = Transformer.from_crs(CRS.from_proj4(src), CRS.from_proj4(w84), always_xy=True)
    e0, n0 = Transformer.from_crs(CRS.from_proj4(base), CRS.from_proj4(w84), always_xy=True).transform(*Transformer.from_crs(4326, CRS.from_proj4(base), always_xy=True).transform(lon, lat))
    # simpler: point with Indian-UTM coords equal to WGS84 UTM coords of the landmark
    E, N = w2u.transform(lon, lat)
    x, y = tr.transform(E, N)
    print(f"  {k:55s} dE={x-E:+7.1f} dN={y-N:+7.1f} |d|={math.hypot(x-E,y-N):6.1f} m")
