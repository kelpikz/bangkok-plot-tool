"""Download MS Global ML quadkeys, 3D-GloBFP zips, and clip Google 2.5D & WSF3D COGs via /vsicurl/."""

import os
import sys
from pathlib import Path
import certifi
import requests
import rasterio
from rasterio.windows import from_bounds
from pyproj import Transformer

os.environ["CURL_CA_BUNDLE"] = certifi.where()
os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["GDAL_HTTP_TIMEOUT"] = "30"
os.environ["GDAL_HTTP_CONNECTTIMEOUT"] = "15"

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")

# 1. Google Open Buildings 2.5D Temporal COG clips (EPSG:32647)
g_dir = DATA / "google_25d"
g_dir.mkdir(parents=True, exist_ok=True)

tf = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)

def to_utm_box(w, s, e, n, pad_m=150):
    x0, y0 = tf.transform(w, s)
    x1, y1 = tf.transform(e, n)
    return (x0 - pad_m, y0 - pad_m, x1 + pad_m, y1 + pad_m)

G_TASKS = [
    (
        "silom_2023.tif",
        "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif",
        to_utm_box(100.515, 13.716, 100.542, 13.730, pad_m=100),
    ),
    (
        "baiyoke_2023.tif",
        "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif",
        to_utm_box(100.538, 13.752, 100.543, 13.757, pad_m=100),
    ),
    (
        "bangna_2023_tileA.tif",
        "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif",
        to_utm_box(100.598, 13.658, 100.617, 13.686, pad_m=100),
    ),
    (
        "bangna_2023_tileB.tif",
        "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/311d4_2023_06_30/tile_DCVo88P8a5Q.tif",
        to_utm_box(100.598, 13.658, 100.617, 13.686, pad_m=100),
    ),
]

print("=== 1. Google 2.5D Temporal COG window reads ===")
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
    for out_name, url, (xmin, ymin, xmax, ymax) in G_TASKS:
        out_path = g_dir / out_name
        if out_path.exists() and out_path.stat().st_size > 1000:
            print(f"  {out_name}: cached ({out_path.stat().st_size} bytes)")
            continue
        vsi = f"/vsicurl/{url}"
        print(f"  Reading {out_name} from {url.split('/')[-1]} ...", flush=True)
        with rasterio.open(vsi) as src:
            print(f"    src crs={src.crs}, shape={src.shape}, count={src.count}, dtype={src.dtypes}, nodata={src.nodata}, descriptions={src.descriptions}")
            win = from_bounds(xmin, ymin, xmax, ymax, transform=src.transform).round_offsets().round_lengths()
            # Clip window to src bounds
            win = win.intersection(rasterio.windows.Window(0, 0, src.width, src.height))
            data = src.read(window=win)
            transform = src.window_transform(win)
            profile = src.profile.copy()
            profile.update({
                "driver": "GTiff",
                "height": int(win.height),
                "width": int(win.width),
                "transform": transform,
                "compress": "deflate",
                "tiled": True,
            })
            with rasterio.open(out_path, "w", **profile) as dst:
                dst.write(data)
                if src.descriptions:
                    for idx, desc in enumerate(src.descriptions, 1):
                        if desc:
                            dst.set_band_description(idx, desc)
            print(f"    Saved {out_name}: {data.shape}, {out_path.stat().st_size / 1e6:.2f} MB")


def download_file(url, dst_path):
    if dst_path.exists() and dst_path.stat().st_size > 10000:
        print(f"  {dst_path.name}: cached ({dst_path.stat().st_size / 1e6:.2f} MB)")
        return
    print(f"  Downloading {dst_path.name} from {url} ...", flush=True)
    with requests.get(url, stream=True, timeout=(20, 120), headers={"User-Agent": "bangkok-building-heights-probe/1.0"}) as r:
        r.raise_for_status()
        tmp = dst_path.with_suffix(dst_path.suffix + ".part")
        with tmp.open("wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
        tmp.replace(dst_path)
    print(f"    Saved {dst_path.name}: {dst_path.stat().st_size / 1e6:.2f} MB")


print("\n=== 2. Microsoft Global ML Building Footprints (2 Bangkok quadkeys) ===")
ms_dir = DATA / "microsoft_ml"
ms_dir.mkdir(parents=True, exist_ok=True)
for name, url in [
    ("thailand_qk_132203310.csv.gz", "https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203310/part-00000-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz"),
    ("thailand_qk_132203311.csv.gz", "https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203311/part-00138-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz"),
]:
    download_file(url, ms_dir / name)

print("\n=== 3. 3D-GloBFP (Bangkok grids 2089 and 2087) ===")
gfp_dir = DATA / "3d_globfp"
gfp_dir.mkdir(parents=True, exist_ok=True)
for name, url in [
    ("2089_100.0_12.5_101.25_13.75_TH.zip", "https://ndownloader.figshare.com/files/54098081"),
    ("2087_100.0_13.75_101.25_15.0_TH.zip", "https://ndownloader.figshare.com/files/54098096"),
]:
    download_file(url, gfp_dir / name)
