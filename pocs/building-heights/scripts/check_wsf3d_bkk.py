"""Quickly check WSF3D global COG overviews/windows for Silom & Bang Na via /vsicurl/."""

import os
import sys
from pathlib import Path
import certifi
import numpy as np

os.environ["CURL_CA_BUNDLE"] = certifi.where()
os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["GDAL_HTTP_TIMEOUT"] = "25"
os.environ["GDAL_HTTP_CONNECTTIMEOUT"] = "15"
os.environ["GDAL_HTTP_MAX_RETRY"] = "3"
os.environ["GDAL_HTTP_SSL_VERIFYSTATUS"] = "NO"

import rasterio
from rasterio.windows import from_bounds

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

u = "https://download.geoservice.dlr.de/WSF3D/files/global/WSF3D_V02_BuildingHeight.tif"
out_dir = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\wsf3d")
out_dir.mkdir(parents=True, exist_ok=True)

with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
    with rasterio.open(f"/vsicurl/{u}") as src:
        print("WSF3D opened:", src.crs, src.res, src.shape, "nodata=", src.nodata, "tiled=", src.is_tiled, "block_shapes=", src.block_shapes)
        for name, (w, s, e, n) in [
            ("silom", (100.515, 13.717, 100.541, 13.729)),
            ("bangna", (100.600, 13.660, 100.615, 13.675)),
            ("baiyoke", (100.538, 13.752, 100.543, 13.757)),
        ]:
            win = from_bounds(w, s, e, n, transform=src.transform).round_offsets().round_lengths()
            arr = src.read(1, window=win)
            valid = arr[(arr != src.nodata) & np.isfinite(arr) & (arr > 0)] if src.nodata is not None else arr[np.isfinite(arr) & (arr > 0)]
            print(f"  {name}: shape={arr.shape}, valid={len(valid)}/{arr.size}, min/med/max={(float(valid.min()), float(np.median(valid)), float(valid.max())) if len(valid) else None}")
            prof = src.profile.copy()
            prof.update(driver="GTiff", height=int(win.height), width=int(win.width), transform=src.window_transform(win), compress="deflate")
            with rasterio.open(out_dir / f"wsf3d_{name}.tif", "w", **prof) as dst:
                dst.write(arr, 1)
