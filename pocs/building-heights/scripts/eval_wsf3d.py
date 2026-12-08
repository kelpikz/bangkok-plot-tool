"""Evaluate WSF3D V02 BuildingHeight (~90m grid, scale=0.1m) against Silom, Bang Na, and Reference buildings."""

import json
import math
import sys
from pathlib import Path
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from shapely.geometry import shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"
WSF_DIR = DATA / "wsf3d"


def sample_wsf3d(features, tif_paths):
    srcs = [rasterio.open(p) for p in tif_paths]
    out = {}
    try:
        for f in features:
            fid = f["properties"].get("id") or f["properties"].get("overture_id")
            g = shape(f["geometry"])
            minx, miny, maxx, maxy = g.bounds
            vals = []
            for src in srcs:
                sb = src.bounds
                if maxx < sb.left or minx > sb.right or maxy < sb.bottom or miny > sb.top:
                    continue
                win = rasterio.windows.from_bounds(minx, miny, maxx, maxy, transform=src.transform)
                r0 = max(0, int(math.floor(win.row_off)))
                c0 = max(0, int(math.floor(win.col_off)))
                r1 = min(src.height, int(math.ceil(win.row_off + win.height)))
                c1 = min(src.width, int(math.ceil(win.col_off + win.width)))
                if r1 <= r0 or c1 <= c0:
                    continue
                w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
                arr = src.read(1, window=w)
                mask = ~geometry_mask([g], out_shape=arr.shape, transform=src.window_transform(w), invert=False, all_touched=True)
                if not mask.any():
                    continue
                v = arr[mask]
                ok = (v != -32767) & np.isfinite(v) & (v > 0)
                if ok.any():
                    vals.extend((v[ok] * 0.1).tolist())
                break
            out[fid] = float(np.median(vals)) if vals else None
    finally:
        for s in srcs:
            s.close()
    return out


silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

res_dir = DATA / "results"
res_dir.mkdir(exist_ok=True)

for label, feats, tifs, sname in [
    ("Silom CBD", silom_feats, [WSF_DIR / "wsf3d_silom.tif"], "wsf3d_silom_join.json"),
    ("Bang Na", bangna_feats, [WSF_DIR / "wsf3d_bangna.tif"], "wsf3d_bangna_join.json"),
]:
    m = sample_wsf3d(feats, tifs)
    (res_dir / sname).write_text(json.dumps({k: v for k, v in m.items() if v is not None}), encoding="utf-8")
    vals = sorted([v for v in m.values() if v is not None and v > 0])
    n = len(feats)
    print(f"=== WSF3D (~90m grid) vs {label} (n={n}) ===")
    print(f"  >0m coverage: {len(vals)} ({100*len(vals)/n:.2f}%)")
    if vals:
        print(f"  min/median/p90/max: {vals[0]:.2f} / {np.median(vals):.2f} / {np.percentile(vals, 90):.2f} / {vals[-1]:.2f}")

ref_m = sample_wsf3d(ref_feats, [WSF_DIR / "wsf3d_silom.tif", WSF_DIR / "wsf3d_baiyoke.tif"])
print("\n=== WSF3D Reference Buildings ===")
errs = []
for f in ref_feats:
    p = f["properties"]
    oid = p["overture_id"]
    v = ref_m.get(oid)
    err = (v - p["ref_height_m"]) if v is not None else None
    if err is not None:
        errs.append(err)
    print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | wsf3d={f'{v:6.1f}' if v is not None else '  None'} | err={f'{err:+6.1f}' if err is not None else '  None'}")
a = np.array(errs)
print(f"WSF3D Ref summary (n={len(a)}): bias={a.mean():+.2f}, MAE={np.abs(a).mean():.2f}, MedAE={np.median(np.abs(a)):.2f}, RMSE={np.sqrt((a**2).mean()):.2f}")
