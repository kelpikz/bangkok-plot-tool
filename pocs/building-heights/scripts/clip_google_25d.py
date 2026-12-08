"""Clip Google 2.5D Temporal COGs in small resilient chunks (Band 2 height & Band 3 presence)."""

import math
import os
import sys
import time
from pathlib import Path
import certifi
import numpy as np
import rasterio
from rasterio.windows import Window, from_bounds
from pyproj import Transformer

os.environ["CURL_CA_BUNDLE"] = certifi.where()
os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["GDAL_HTTP_TIMEOUT"] = "30"
os.environ["GDAL_HTTP_CONNECTTIMEOUT"] = "15"
os.environ["GDAL_HTTP_MAX_RETRY"] = "5"
os.environ["GDAL_HTTP_RETRY_DELAY"] = "2"

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

g_dir = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\google_25d")
g_dir.mkdir(parents=True, exist_ok=True)
tf = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)


def to_utm_box(w, s, e, n, pad_m=30):
    x0, y0 = tf.transform(w, s)
    x1, y1 = tf.transform(e, n)
    return (x0 - pad_m, y0 - pad_m, x1 + pad_m, y1 + pad_m)


# Split Bang Na & 66 Tower cleanly so we don't fetch unused gap pixels
G_TASKS = [
    ("silom_2023.tif", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif", to_utm_box(100.515, 13.717, 100.541, 13.729)),
    ("baiyoke_2023.tif", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif", to_utm_box(100.539, 13.753, 100.542, 13.756)),
    ("bangna_2023_tileA.tif", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif", to_utm_box(100.599, 13.659, 100.616, 13.676)),
    ("tower66_2023_tileA.tif", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif", to_utm_box(100.608, 13.681, 100.612, 13.684)),
    ("bangna_2023_tileB.tif", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/311d4_2023_06_30/tile_DCVo88P8a5Q.tif", to_utm_box(100.599, 13.659, 100.616, 13.676)),
]


def read_chunked(url, xmin, ymin, xmax, ymax, out_path):
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(f"/vsicurl/{url}") as src:
            win = from_bounds(xmin, ymin, xmax, ymax, transform=src.transform).round_offsets().round_lengths()
            win = win.intersection(Window(0, 0, src.width, src.height))
            H, W = int(win.height), int(win.width)
            print(f"  {out_path.name}: total window {W}x{H}", flush=True)
            out_arr = np.empty((2, H, W), dtype=src.dtypes[1])
            step = 1024
            for r0 in range(0, H, step):
                rh = min(step, H - r0)
                for c0 in range(0, W, step):
                    cw = min(step, W - c0)
                    sub = Window(win.col_off + c0, win.row_off + r0, cw, rh)
                    for attempt in range(4):
                        try:
                            out_arr[:, r0:r0+rh, c0:c0+cw] = src.read([2, 3], window=sub)
                            break
                        except Exception as exc:
                            print(f"    retry {attempt+1} at ({r0},{c0}): {exc}", flush=True)
                            time.sleep(2)
                    else:
                        raise RuntimeError(f"Failed chunk ({r0},{c0}) for {out_path.name}")
                print(f"    row {r0+rh}/{H} done", flush=True)
            prof = src.profile.copy()
            prof.update(driver="GTiff", count=2, height=H, width=W, transform=src.window_transform(win), compress="deflate", tiled=True)
            with rasterio.open(out_path, "w", **prof) as dst:
                dst.write(out_arr)
                descs = src.descriptions or []
                if len(descs) >= 2 and descs[1]:
                    dst.set_band_description(1, descs[1])
                if len(descs) >= 3 and descs[2]:
                    dst.set_band_description(2, descs[2])
            print(f"  Saved {out_path.name}: {out_path.stat().st_size/1e6:.2f} MB", flush=True)


for out_name, url, (xmin, ymin, xmax, ymax) in G_TASKS:
    out_path = g_dir / out_name
    if out_path.exists() and out_path.stat().st_size > 1000:
        print(f"Cached: {out_name}", flush=True)
        continue
    read_chunked(url, xmin, ymin, xmax, ymax, out_path)
