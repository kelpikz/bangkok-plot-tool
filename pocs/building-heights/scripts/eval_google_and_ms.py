"""Evaluate Google Open Buildings 2.5D Temporal (2023) and Microsoft Global ML Building Footprints."""

import gzip
import json
import math
import sys
from pathlib import Path
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform as shp_transform

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"

tf_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True).transform


def sample_google_25d(features, tif_paths):
    """Sample median height per footprint from one or more EPSG:32647 Google 2.5D GeoTIFFs."""
    srcs = [rasterio.open(p) for p in tif_paths]
    results = []
    try:
        for feat in features:
            g4326 = shape(feat["geometry"])
            g_utm = shp_transform(tf_to_utm, g4326)
            minx, miny, maxx, maxy = g_utm.bounds
            h_vals_all = []
            h_vals_pos = []
            pres_vals = []
            for src in srcs:
                sb = src.bounds
                if maxx < sb.left or minx > sb.right or maxy < sb.bottom or miny > sb.top:
                    continue
                win = rasterio.windows.from_bounds(minx, miny, maxx, maxy, transform=src.transform)
                # Expand slightly to include intersecting pixel centers
                row_off = max(0, int(math.floor(win.row_off)))
                col_off = max(0, int(math.floor(win.col_off)))
                row_end = min(src.height, int(math.ceil(win.row_off + win.height)))
                col_end = min(src.width, int(math.ceil(win.col_off + win.width)))
                if row_end <= row_off or col_end <= col_off:
                    continue
                w = rasterio.windows.Window(col_off, row_off, col_end - col_off, row_end - row_off)
                w_tf = src.window_transform(w)
                arr_h = src.read(1, window=w)
                arr_p = src.read(2, window=w)
                # Try all_touched=True if small footprint doesn't hit a pixel center
                mask = ~geometry_mask([g_utm], out_shape=arr_h.shape, transform=w_tf, invert=False, all_touched=False)
                if not mask.any():
                    mask = ~geometry_mask([g_utm], out_shape=arr_h.shape, transform=w_tf, invert=False, all_touched=True)
                if not mask.any():
                    continue
                hv = arr_h[mask]
                pv = arr_p[mask]
                valid = (hv != -99.0) & np.isfinite(hv)
                if valid.any():
                    h_vals_all.extend(hv[valid].tolist())
                    pres_vals.extend(pv[valid].tolist())
                    pos = valid & (hv > 0)
                    if pos.any():
                        h_vals_pos.extend(hv[pos].tolist())
                break  # prefer first matching tile (tileA before tileB)
            med_all = float(np.median(h_vals_all)) if h_vals_all else None
            med_pos = float(np.median(h_vals_pos)) if h_vals_pos else None
            max_h = float(np.max(h_vals_all)) if h_vals_all else None
            med_p = float(np.median(pres_vals)) if pres_vals else None
            results.append({
                "id": feat["properties"].get("id") or feat["properties"].get("overture_id"),
                "n_px": len(h_vals_all),
                "med_all": med_all,
                "med_pos": med_pos,
                "max_h": max_h,
                "med_pres": med_p,
            })
    finally:
        for src in srcs:
            src.close()
    return results


def summarize_area(label, features, tif_paths):
    res = sample_google_25d(features, tif_paths)
    total = len(res)
    with_valid = [r for r in res if r["med_all"] is not None]
    with_gt0 = [r for r in res if r["med_all"] is not None and r["med_all"] > 0]
    with_pos_px = [r for r in res if r["med_pos"] is not None]
    vals_all = [r["med_all"] for r in with_valid]
    vals_gt0 = [r["med_all"] for r in with_gt0]
    print(f"=== Google 2.5D Temporal: {label} ===")
    print(f"  total footprints: {total}")
    print(f"  valid non-nodata median: {len(with_valid)} ({100*len(with_valid)/total:.2f}%)")
    print(f"  median > 0 m:            {len(with_gt0)} ({100*len(with_gt0)/total:.2f}%)")
    print(f"  any pixel > 0 m:         {len(with_pos_px)} ({100*len(with_pos_px)/total:.2f}%)")
    if vals_all:
        print(f"  all-valid median/p90/max: {np.median(vals_all):.2f} / {np.percentile(vals_all, 90):.2f} / {np.max(vals_all):.2f}")
    if vals_gt0:
        print(f"  >0m median/p90/max:       {np.median(vals_gt0):.2f} / {np.percentile(vals_gt0, 90):.2f} / {np.max(vals_gt0):.2f}")
    return res


silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

g_dir = DATA / "google_25d"
silom_g = summarize_area("Silom CBD", silom_feats, [g_dir / "silom_2023.tif"])
bangna_g = summarize_area("Bang Na", bangna_feats, [g_dir / "bangna_2023_tileA.tif", g_dir / "bangna_2023_tileB.tif"])
ref_g = sample_google_25d(ref_feats, [g_dir / "silom_2023.tif", g_dir / "baiyoke_2023.tif", g_dir / "bangna_2023_tileA.tif"])

print("\n=== Google 2.5D Reference Buildings ===")
for feat, r in zip(ref_feats, ref_g):
    p = feat["properties"]
    ref_h = p["ref_height_m"]
    pred = r["med_all"]
    err = (pred - ref_h) if pred is not None else None
    print(f"  {p['name']:32s} ref={ref_h:6.1f} | med={str(round(pred,1)) if pred is not None else 'None':>6s} | pos_med={str(round(r['med_pos'],1)) if r['med_pos'] is not None else 'None':>6s} | max={str(round(r['max_h'],1)) if r['max_h'] is not None else 'None':>6s} | pres={str(round(r['med_pres'],2)) if r['med_pres'] is not None else 'None':>5s} | err={str(round(err,1)) if err is not None else 'None':>6s}")

# Save per-building results
out_dir = DATA / "results"
out_dir.mkdir(exist_ok=True)
(out_dir / "google_25d_silom.json").write_text(json.dumps(silom_g), encoding="utf-8")
(out_dir / "google_25d_bangna.json").write_text(json.dumps(bangna_g), encoding="utf-8")
(out_dir / "google_25d_refs.json").write_text(json.dumps(ref_g), encoding="utf-8")

# Check Microsoft Global ML Building Footprints actual rows in Bangkok quadkeys
print("\n=== Microsoft Global ML Building Footprints check ===")
ms_dir = DATA / "microsoft_ml"
for qk_name, box in [
    ("thailand_qk_132203310.csv.gz", (100.515, 13.716, 100.543, 13.757)),
    ("thailand_qk_132203311.csv.gz", (100.600, 13.660, 100.615, 13.685)),
]:
    fpath = ms_dir / qk_name
    if not fpath.exists():
        print(f"  Missing {qk_name}")
        continue
    total_rows = 0
    in_box = 0
    non_null_h_total = 0
    non_null_h_box = 0
    sample_props = None
    w, s_lat, e, n_lat = box
    with gzip.open(fpath, "rt", encoding="utf-8") as gf:
        for line in gf:
            total_rows += 1
            obj = json.loads(line)
            props = obj.get("properties", {})
            if sample_props is None:
                sample_props = props
            h = props.get("height")
            if h is not None and h != -1:
                non_null_h_total += 1
            coords = obj["geometry"]["coordinates"][0]
            if isinstance(coords[0][0], (list, tuple)):
                coords = coords[0]
            lon, lat = coords[0][0], coords[0][1]
            if w <= lon <= e and s_lat <= lat <= n_lat:
                in_box += 1
                if h is not None and h != -1:
                    non_null_h_box += 1
    print(f"  {qk_name}: total={total_rows:,}, non_null_height_in_qk={non_null_h_total}, in_test_box={in_box:,}, non_null_height_in_box={non_null_h_box}, sample_props={sample_props}")
