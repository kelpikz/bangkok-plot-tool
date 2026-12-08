"""Inspect exact tile URLs and file sizes for Google 2.5D, MS ML, JRC OBAT, GBA, 3D-GloBFP, and WSF3D."""

import csv
import gzip
import io
import json
import math
import re
import sys
import zipfile
from pathlib import Path
import requests
from shapely.geometry import box, shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\_catalogs")
OUT.mkdir(parents=True, exist_ok=True)

s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

BKK_BOX = box(100.510, 13.655, 100.620, 13.760)
SILOM_PT = (100.5325, 13.723)
BANGNA_PT = (100.6075, 13.6675)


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


print("=== 1. Google Open Buildings 2.5D Temporal manifests for EPSG:32647 ===")
for mname in ["31_EPSG_32647_2023_06_30.json", "37_EPSG_32647_2023_06_30.json"]:
    url = f"https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/{mname}"
    r = s.get(url, timeout=30)
    print(mname, "status=", r.status_code, "len=", len(r.content))
    mpath = OUT / mname
    mpath.write_bytes(r.content)
    data = r.json()
    print("  type:", type(data), "keys/len:", list(data.keys())[:10] if isinstance(data, dict) else len(data))
    if isinstance(data, dict):
        print("  sample:", json.dumps(data)[:600])
        if "tiles" in data:
            items = data["tiles"]
        elif "features" in data:
            items = data["features"]
        else:
            items = []
    else:
        items = data
    if items:
        print("  first item:", items[0])

print("\n=== 2. Microsoft Global ML Building Footprints Bangkok quadkeys ===")
for name, (lon, lat) in [("Silom", SILOM_PT), ("BangNa", BANGNA_PT), ("Baiyoke", (100.5401, 13.7543)), ("StateTower", (100.5165, 13.7215))]:
    print(f"  {name} quadkey L9:", latlon_to_quadkey(lat, lon, 9))

with (OUT / "ms_dataset_links.csv").open(encoding="utf-8") as f:
    th_rows = [row for row in csv.DictReader(f) if row["Location"] == "Thailand"]

qk_map = {r["QuadKey"]: r for r in th_rows}
for qk in sorted({latlon_to_quadkey(13.723, 100.5325, 9), latlon_to_quadkey(13.6675, 100.6075, 9)}):
    print("  Bangkok L9 quadkey in MS CSV:", qk, "->", qk_map.get(qk))

print("  Checking MS buildings-with-height-coverage.geojson ...")
rh = s.get("https://minedbuildings.z5.web.core.windows.net/global-buildings/buildings-with-height-coverage.geojson", timeout=60)
(OUT / "ms_height_coverage.geojson").write_bytes(rh.content)
cov = rh.json()
bkk_hits = []
for feat in cov.get("features", []):
    g = shape(feat["geometry"])
    if g.intersects(BKK_BOX):
        bkk_hits.append(feat.get("properties"))
print("  MS height coverage intersecting Bangkok bbox:", len(bkk_hits), bkk_hits[:5])

print("\n=== 3. GlobalBuildingAtlas file sizes for e100_n15_e105_n10 ===")
for repo, fname in [
    ("zhu-xlab/GBA.ODbLPolygon", "asiawest/e100_n15_e105_n10.geojson"),
    ("zhu-xlab/GBA.ODbLPolygon", "asiaeast/e100_n15_e105_n10.geojson"),
    ("zhu-xlab/GBA.LoD1", "LoD1/asiawest/e100_n15_e105_n10.json"),
    ("zhu-xlab/GBA.LoD1", "Polygon/asiawest/e100_n15_e105_n10.geojson"),
]:
    url = f"https://huggingface.co/datasets/{repo}/resolve/main/{fname}"
    r = s.head(url, timeout=20, allow_redirects=True)
    print(f"  {repo}/{fname} -> {r.status_code}, size={r.headers.get('Content-Length')}")

# Also list matching asia files in GBA.ODbLPolygon and GBA.LoD1
for repo in ["zhu-xlab/GBA.ODbLPolygon", "zhu-xlab/GBA.LoD1"]:
    d = s.get(f"https://huggingface.co/api/datasets/{repo}", timeout=30).json()
    matches = [x["rfilename"] for x in d.get("siblings", []) if "e100_n15" in x["rfilename"]]
    print(f"  {repo} e100_n15 files:", matches)

print("\n=== 4. WSF3D /WSF3D/files/tiles/ and READMEs/ ===")
for sub in ["READMEs/", "tiles/", "global/"]:
    r = s.get(f"https://download.geoservice.dlr.de/WSF3D/files/{sub}", timeout=30)
    links = [x for x in re.findall(r'href="([^"]+)"', r.text) if not x.startswith("?") and not x.startswith("http") and x != "../"]
    print(f"  /WSF3D/files/{sub} ({len(links)} items):", [x for x in links if "readme" in x.lower() or "100" in x or "14" in x or "12" in x or "e" in x.lower()][:25])

print("\n=== 5. 3D-GloBFP world_grid.zip ===")
rg = s.get("https://zenodo.org/api/records/15487006/files/world_grid.zip/content", timeout=30)
(OUT / "3d_globfp_world_grid.zip").write_bytes(rg.content)
print("  Saved world_grid.zip:", len(rg.content), "bytes")

print("\n=== 6. JRC GHS-OBAT GPKG directory (cidportal & jeodpp) ===")
# Test common patterns first before slow directory index
patterns = [
    "GHS_OBAT_GPKG_GLOBE_R2024A/GHS_OBAT_GPKG_THA_R2024A.zip",
    "GHS_OBAT_GPKG_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A_THA.zip",
    "GHS_OBAT_GPKG_GLOBE_R2024A/THA.zip",
    "GHS_OBAT_GPKG_GLOBE_R2024A/THA.gpkg",
    "GHS_OBAT_GPKG_GLOBE_R2024A/GHS_OBAT_R2024A_THA.gpkg",
    "GHS_OBAT_CSV_GLOBE_R2024A/THA.zip",
]
for host in ["https://cidportal.jrc.ec.europa.eu", "https://jeodpp.jrc.ec.europa.eu"]:
    base = host + "/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/"
    print("  Testing host:", host)
    try:
        r = s.get(base + "GHS_OBAT_GPKG_GLOBE_R2024A/", timeout=90)
        print("  GPKG dir status:", r.status_code, "len:", len(r.text))
        (OUT / "ghs_obat_gpkg_dir.html").write_text(r.text, encoding="utf-8")
        tha_links = re.findall(r'href="([^"]*THA[^"]*)"', r.text, re.I)
        print("  THA links:", tha_links)
        if not tha_links:
            print("  Sample hrefs:", re.findall(r'href="([^"]+)"', r.text)[:20])
        break
    except Exception as e:
        print("  GPKG dir ERR:", e)
    for p in patterns[:3]:
        try:
            r = s.head(base + p, timeout=15, allow_redirects=True)
            print("  HEAD", p, "->", r.status_code, r.headers.get("Content-Length"))
        except Exception as e:
            print("  HEAD", p, "ERR:", e)

print("\n=== 7. BKK_BHE raw README and repo page ===")
for u in [
    "https://raw.githubusercontent.com/lookmeebbear/BKK_BHE/main/README.md",
    "https://raw.githubusercontent.com/lookmeebbear/BKK_BHE/master/README.md",
    "https://github.com/lookmeebbear/BKK_BHE",
]:
    try:
        r = s.get(u, timeout=20)
        print(u, "->", r.status_code, len(r.text))
        if r.status_code == 200:
            if "github.com/" in u:
                files = re.findall(r'href="/lookmeebbear/BKK_BHE/blob/[^"]+"', r.text)
                print("  Files:", sorted(set(files)))
            else:
                print(r.text[:2500])
    except Exception as e:
        print(u, "ERR:", e)
