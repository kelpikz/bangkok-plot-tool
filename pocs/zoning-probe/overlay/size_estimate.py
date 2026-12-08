"""Synthetic size estimate: N zone polygons, V vertices each, GeoJSON raw vs gzip. Run: python -I size_estimate.py"""
import json, gzip, math, random
random.seed(1)
def poly(cx, cy, v, r=0.003):
    pts = []
    for k in range(v):
        a = 2 * math.pi * k / v
        rr = r * (1 + 0.15 * random.random())
        pts.append([cx + rr * math.cos(a), cy + rr * math.sin(a) * 0.98])
    pts.append(pts[0]); return pts
def fc(n, v, dec):
    feats = []
    for i in range(n):
        ring = [[round(x, dec), round(y, dec)] for x, y in poly(100.3 + random.random() * 0.65, 13.5 + random.random() * 0.5, v)]
        feats.append({"type": "Feature", "properties": {"zone": "ย.5", "code": i}, "geometry": {"type": "Polygon", "coordinates": [ring]}})
    return json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")).encode()
print("N      verts dec  raw_MB  gzip_MB")
for n, v, dec in [(3000, 60, 6), (10000, 60, 6), (10000, 60, 5), (10000, 150, 6), (30000, 60, 6)]:
    b = fc(n, v, dec); g = gzip.compress(b, 6)
    print(f"{n:<6} {v:<5} {dec}   {len(b)/1e6:6.1f}  {len(g)/1e6:6.1f}")
