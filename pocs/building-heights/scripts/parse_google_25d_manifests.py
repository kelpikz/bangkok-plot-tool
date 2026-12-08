"""Inspect Google 2.5D Temporal COG manifest structure and MS Thailand quadkeys."""

import csv
import json
import math
import sys
from pathlib import Path
from pyproj import Transformer

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CAT = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\_catalogs")

# Silom: 100.525..100.540, 13.718..13.728
# Bang Na: 100.600..100.615, 13.660..13.675
# Baiyoke II: 100.54036, 13.75459
# State Tower: 100.51716, 13.72175
# 66 Tower: 100.61001, 13.68202
tf = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)
pts = [
    ("Silom SW", 100.525, 13.718),
    ("Silom NE", 100.540, 13.728),
    ("BangNa SW", 100.600, 13.660),
    ("BangNa NE", 100.615, 13.675),
    ("Baiyoke II", 100.54036, 13.75459),
    ("State Tower", 100.51716, 13.72175),
    ("66 Tower", 100.61001, 13.68202),
]
utm_pts = {}
for name, lon, lat in pts:
    x, y = tf.transform(lon, lat)
    utm_pts[name] = (x, y)
    print(f"  {name}: ({lon}, {lat}) -> EPSG:32647 ({x:.1f}, {y:.1f})")

bkk_xmin = min(x for x, _ in utm_pts.values()) - 500
bkk_xmax = max(x for x, _ in utm_pts.values()) + 500
bkk_ymin = min(y for _, y in utm_pts.values()) - 500
bkk_ymax = max(y for _, y in utm_pts.values()) + 500
print(f"Bangkok UTM envelope: ({bkk_xmin:.0f}, {bkk_ymin:.0f}) to ({bkk_xmax:.0f}, {bkk_ymax:.0f})")

print("\n=== Google 2.5D Temporal Manifests ===")
for mname in ["31_EPSG_32647_2023_06_30.json", "37_EPSG_32647_2023_06_30.json"]:
    d = json.loads((CAT / mname).read_text(encoding="utf-8"))
    print(f"\nManifest: {mname}")
    print("  uriPrefix:", d.get("uriPrefix"))
    print("  bands:", d.get("bands"))
    print("  properties:", d.get("properties"))
    print("  tilesets count:", len(d.get("tilesets", [])))
    if d.get("tilesets"):
        ts0 = d["tilesets"][0]
        print("  tileset[0] keys:", list(ts0.keys()), "sources len:", len(ts0.get("sources", [])))
        if ts0.get("sources"):
            print("  source[0]:", ts0["sources"][0])
        for ts in d["tilesets"]:
            for src in ts.get("sources", []):
                # Inspect uris / crs / affine if present
                pass
    # Search inside raw text or structured fields for Bangkok-covering tiles
    matches = []
    for ts in d.get("tilesets", []):
        for src in ts.get("sources", []):
            # Check if source has affineTransform or uris
            uris = src.get("uris", [])
            gt = src.get("affineTransform")
            dims = src.get("dimensions")
            matches.append((uris, gt, dims))
    print(f"  total source entries: {len(matches)}")
    if matches:
        print("  sample source entry:", matches[0])
        # Compute bounds if affineTransform is present
        for uris, gt, dims in matches:
            if gt and dims:
                # gt might be dict with scaleX, shearX, translateX, shearY, scaleY, translateY
                tx = gt.get("translateX", 0)
                ty = gt.get("translateY", 0)
                sx = gt.get("scaleX", 0.5)
                sy = gt.get("scaleY", -0.5)
                w, h = dims.get("width", 0), dims.get("height", 0)
                x0, x1 = min(tx, tx + sx * w), max(tx, tx + sx * w)
                y0, y1 = min(ty, ty + sy * h), max(ty, ty + sy * h)
                if x1 >= bkk_xmin and x0 <= bkk_xmax and y1 >= bkk_ymin and y0 <= bkk_ymax:
                    print("  BANGKOK HIT:", uris, f"x=[{x0:.0f},{x1:.0f}], y=[{y0:.0f},{y1:.0f}]")

print("\n=== Microsoft Quadkeys covering Bangkok ===")
def latlon_to_quadkey(lat, lon, level=9):
    sin_lat = math.sin(lat * math.pi / 180.0)
    x = (lon + 180.0) / 360.0
    y = 0.5 - math.log((1.0 + sin_lat) / (1.0 - sin_lat)) / (4.0 * math.pi)
    map_size = 256 << level
    px = min(max(int(x * map_size), 0), map_size - 1)
    py = min(max(int(y * map_size), 0), map_size - 1)
    tx, ty = px >> 8, py >> 8
    qk = []
    for i in range(level, 0, -1):
        digit = 0
        mask = 1 << (i - 1)
        if tx & mask:
            digit += 1
        if ty & mask:
            digit += 2
        qk.append(str(digit))
    return "".join(qk)

with (CAT / "ms_dataset_links.csv").open(encoding="utf-8") as f:
    th = {r["QuadKey"]: r for r in csv.DictReader(f) if r["Location"] == "Thailand"}

for name, lon, lat in pts:
    qk = latlon_to_quadkey(lat, lon, 9)
    print(f"  {name}: qk={qk} -> {th.get(qk)}")
