"""Check /vsicurl/ with CURL_CA_BUNDLE, Source Coop GBA, WSF3D, GHS-OBAT GEE md & code.europa.eu."""

import os
import re
import sys
import certifi
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. Test /vsicurl/ on Google 2.5D COG with CURL_CA_BUNDLE and CPL_DEBUG ===")
import rasterio
from rasterio.windows import from_bounds
from pyproj import Transformer

os.environ["CURL_CA_BUNDLE"] = certifi.where()
os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["GDAL_HTTP_TIMEOUT"] = "20"
os.environ["GDAL_HTTP_CONNECTTIMEOUT"] = "10"
os.environ["CPL_DEBUG"] = "ON"

u = "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif"
try:
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(f"/vsicurl/{u}") as src:
            print("OPENED! crs=", src.crs, "shape=", src.shape, "block_shapes=", src.block_shapes, "overviews=", src.overviews(1))
            tf = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)
            x0, y0 = tf.transform(100.525, 13.718)
            x1, y1 = tf.transform(100.540, 13.728)
            win = from_bounds(x0, y0, x1, y1, transform=src.transform).round_offsets().round_lengths()
            arr = src.read(2, window=win)
            print("Read window:", arr.shape, "min/max:", arr.min(), arr.max())
except Exception as e:
    print("VSICURL ERR:", type(e).__name__, e)

print("\n=== 2. GEE Community Catalog GHS-OBAT full index.md ===")
r = s.get("https://gee-community-catalog.org/projects/ghs_obat/index.md", timeout=20)
print(r.text[2000:])

print("\n=== 3. code.europa.eu/jrc-ghsl/building-data-integrator script ===")
for fname in ["building-data-integrator.py", "README.md", "config.py", "run.py", "main.py"]:
    u2 = f"https://code.europa.eu/jrc-ghsl/building-data-integrator/-/raw/main/{fname}"
    r2 = s.get(u2, timeout=15)
    print(f"  {fname}: {r2.status_code}, len={len(r2.text)}")
    if r2.status_code == 200 and fname.endswith(".py"):
        print(r2.text[:2500])

print("\n=== 4. Source Cooperative GlobalBuildingAtlas LoD1 listing ===")
for u3 in [
    "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/?prefix=tge-labs/globalbuildingatlas-lod1/&max-keys=50",
    "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/?prefix=tge-labs/globalbuildingatlas-lod1/e100&max-keys=50",
    "https://us-west-2.opendata.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet",
]:
    try:
        r3 = s.head(u3, timeout=15) if u3.endswith(".parquet") else s.get(u3, timeout=15)
        print(" ", u3, "->", r3.status_code, r3.headers.get("Content-Length"))
        if not u3.endswith(".parquet"):
            print("  ", r3.text[:1500])
    except Exception as e:
        print(" ", u3, "ERR:", e)

print("\n=== 5. WSF3D README & Bangkok coverage ===")
r4 = s.get("https://download.geoservice.dlr.de/WSF3D/files/READMEs/README_BuildingHeight.txt", timeout=15)
print(r4.text[:1500])
r5 = s.head("https://download.geoservice.dlr.de/WSF3D/files/global/WSF3D_V02_BuildingHeight.tif", timeout=15)
print("WSF3D global tif HEAD:", r5.status_code, r5.headers.get("Content-Length"), r5.headers.get("Accept-Ranges"))
rt = s.get("https://download.geoservice.dlr.de/WSF3D/files/tiles/", timeout=15)
tiles = [x for x in re.findall(r'href="([^"]+)"', rt.text) if not x.startswith("?") and not x.startswith("http") and x != "../"]
print("WSF3D matching tiles (e100/e099/n13/n14):", [t for t in tiles if any(k in t for k in ["e100", "e099", "n13", "n14"])])
