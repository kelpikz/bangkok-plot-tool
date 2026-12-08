"""Check exact download sizes and find GHS-OBAT Thailand filename quickly."""

import json
import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. Google 2.5D Temporal COG HEAD sizes ===")
g_tiles = [
    "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif",
    "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif",
    "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/311d4_2023_06_30/tile_DCVo88P8a5Q.tif",
]
for u in g_tiles:
    r = s.head(u, timeout=15)
    sz = int(r.headers.get("Content-Length", 0))
    print(f"  {u.split('/')[-1]} -> {r.status_code}, {sz/1e6:.2f} MB")

print("\n=== 2. 3D-GloBFP Figshare article 28904453 (grid 2000-2299) ===")
r = s.get("https://api.figshare.com/v2/articles/28904453", timeout=30)
print("  Figshare status:", r.status_code)
if r.status_code == 200:
    files = r.json().get("files", [])
    print("  Total files:", len(files))
    for f in files:
        if any(k in f["name"] for k in ["2087", "2089", "TH", "THA"]):
            print(f"   MATCH: {f['name']} | {f['size']/1e6:.2f} MB | {f['download_url']}")

print("\n=== 3. GlobalBuildingAtlas e100_n15 exact paths and HEAD sizes ===")
for repo in ["zhu-xlab/GBA.ODbLPolygon", "zhu-xlab/GBA.LoD1"]:
    d = s.get(f"https://huggingface.co/api/datasets/{repo}", timeout=30).json()
    matches = [x["rfilename"] for x in d.get("siblings", []) if "e100_n15" in x["rfilename"]]
    print(f"  {repo}: {matches}")
    for m in matches:
        u = f"https://huggingface.co/datasets/{repo}/resolve/main/{m}"
        rh = s.head(u, timeout=20, allow_redirects=True)
        sz = int(rh.headers.get("Content-Length", 0))
        print(f"    {m} -> {rh.status_code}, {sz/1e6:.2f} MB")

print("\n=== 4. WSF3D READMEs and Bangkok tile sizes ===")
for sub in ["READMEs/", "global/", "tiles/"]:
    r = s.get(f"https://download.geoservice.dlr.de/WSF3D/files/{sub}", timeout=20)
    links = [x for x in re.findall(r'href="([^"]+)"', r.text) if not x.startswith("?") and not x.startswith("http") and x != "../"]
    print(f"  {sub}: {len(links)} items")
    for l in links:
        if sub != "tiles/" or any(k in l for k in ["e100", "E100", "n12", "N12", "n14", "N14", "n10", "N10", "100_12", "100_14"]):
            print("   ", l)

print("\n=== 5. GHS-OBAT Thailand filename clues (GEE community catalog / cidportal curl test) ===")
for u in [
    "https://raw.githubusercontent.com/samapriya/awesome-gee-community-datasets/master/projects/ghs_obat.json",
    "https://gee-community-catalog.org/projects/ghs_obat/",
    "https://cidportal.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/",
]:
    try:
        r = s.get(u, timeout=25)
        print(f"  {u} -> {r.status_code}, len={len(r.text)}")
        if "ghs_obat" in u:
            print(r.text[:1500])
        else:
            tha = re.findall(r'href="([^"]*THA[^"]*)"', r.text, re.I)
            print("   THA:", tha)
    except Exception as e:
        print(f"  {u} ERR:", e)
