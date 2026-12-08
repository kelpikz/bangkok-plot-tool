"""Compute exact summary statistics (coverage, reference errors, distribution) across all evaluated local sources."""

import json
import sys
import numpy as np
from pathlib import Path
from shapely.geometry import shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
RES = DATA / "results"
REFS_FILE = DATA / "reference_buildings.geojson"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"

refs = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]
g25_refs = {r["id"]: r for r in json.loads((RES / "google_25d_refs.json").read_text(encoding="utf-8"))}
gba_refs = {r["name"]: r for r in json.loads((RES / "gba_refs.json").read_text(encoding="utf-8"))}

# Load 3D-GloBFP clipped features via DuckDB
import duckdb
con = duckdb.connect(config={"extension_directory": str(DATA / "extensions"), "threads": 4})
con.execute("LOAD spatial")

def clip_gfp(shp_path, w, s, e, n):
    rows = con.execute(f"""
        SELECT Height::DOUBLE AS h, ST_AsGeoJSON(geom)
        FROM ST_Read('{shp_path.as_posix()}')
        WHERE ST_Intersects(geom, ST_MakeEnvelope({w}, {s}, {e}, {n}))
    """).fetchall()
    return [(h, shape(json.loads(gj))) for h, gj in rows]

gfp_items = (
    clip_gfp(DATA / "3d_globfp" / "2089_100.0_12.5_101.25_13.75_TH" / "2089_100.0_12.5_101.25_13.75_TH.shp", 100.514, 13.716, 100.543, 13.730)
    + clip_gfp(DATA / "3d_globfp" / "2087_100.0_13.75_101.25_15.0_TH" / "2087_100.0_13.75_101.25_15.0_TH.shp", 100.538, 13.752, 100.543, 13.757)
)
gfp_geoms = [g for _, g in gfp_items]
gfp_tree = STRtree(gfp_geoms)

# Load BKK_BHE
gpkg = (DATA / "bkk_bhe" / "mybuilding_height.gpkg").as_posix()
bhe_items = []
for w, s, e, n in [(100.514, 13.716, 100.543, 13.730), (100.538, 13.752, 100.543, 13.757)]:
    for hm, hmed, gj in con.execute(f"""
        SELECT Heightmean, Heightmedian, ST_AsGeoJSON(geom)
        FROM ST_Read('{gpkg}')
        WHERE ST_Intersects(geom, ST_MakeEnvelope({w}, {s}, {e}, {n}))
    """).fetchall():
        bhe_items.append((hmed if hmed else hm, shape(json.loads(gj))))
bhe_geoms = [g for _, g in bhe_items]
bhe_tree = STRtree(bhe_geoms)

# Load GHS-OBAT & WSF3D
ghs_refs = {r["name"]: r for r in json.loads((RES / "ghs_obat_refs.json").read_text(encoding="utf-8"))}

import math
import rasterio
from rasterio.features import geometry_mask

def sample_wsf3d_refs(feats):
    srcs = [rasterio.open(DATA / "wsf3d" / "wsf3d_silom.tif"), rasterio.open(DATA / "wsf3d" / "wsf3d_baiyoke.tif")]
    out = {}
    try:
        for f in feats:
            g = shape(f["geometry"])
            minx, miny, maxx, maxy = g.bounds
            vals = []
            for src in srcs:
                sb = src.bounds
                if maxx < sb.left or minx > sb.right or maxy < sb.bottom or miny > sb.top:
                    continue
                win = rasterio.windows.from_bounds(minx, miny, maxx, maxy, transform=src.transform)
                r0, c0 = max(0, int(math.floor(win.row_off))), max(0, int(math.floor(win.col_off)))
                r1, c1 = min(src.height, int(math.ceil(win.row_off + win.height))), min(src.width, int(math.ceil(win.col_off + win.width)))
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
            out[f["properties"]["name"]] = float(np.median(vals)) if vals else None
    finally:
        for s in srcs:
            s.close()
    return out

wsf_refs = sample_wsf3d_refs(refs)

# Print combined reference table + error stats
errs = {k: [] for k in ["ovt_b", "ovt_bp", "ghs_obat", "google_med", "gba", "gfp", "bhe", "wsf3d"]}
print(f"{'Building':32s} | {'Ref':>5s} | {'OvtBP':>5s} | {'GHS':>5s} | {'G2.5D':>5s} | {'GBA':>5s} | {'3DGFP':>5s} | {'BHE':>5s} | {'WSF3D':>5s}")
print("-" * 100)
for f in refs:
    p = f["properties"]
    nm = p["name"]
    oid = p["overture_id"]
    ref_h = p["ref_height_m"]
    og = shape(f["geometry"])

    ob = p.get("overture_height")
    obp = ob if ob is not None else p.get("overture_max_part_height")
    ghs = ghs_refs[nm]["pred"]
    gm = g25_refs[oid]["med_all"]
    gba = gba_refs[nm]["pred"]
    wsf = wsf_refs.get(nm)

    gfp_c = [(og.intersection(gfp_geoms[i]).area, gfp_items[i][0]) for i in gfp_tree.query(og, predicate="intersects") if og.intersection(gfp_geoms[i]).area > 0]
    gfp = max(gfp_c, key=lambda x: x[0])[1] if gfp_c else None

    bhe_c = [(og.intersection(bhe_geoms[i]).area, bhe_items[i][0]) for i in bhe_tree.query(og, predicate="intersects") if og.intersection(bhe_geoms[i]).area > 0]
    bhe = max(bhe_c, key=lambda x: x[0])[1] if bhe_c else None

    for key, val in [("ovt_b", ob), ("ovt_bp", obp), ("ghs_obat", ghs), ("google_med", gm), ("gba", gba), ("gfp", gfp), ("bhe", bhe), ("wsf3d", wsf)]:
        if val is not None and val > 0:
            errs[key].append(val - ref_h)

    def fmt(v):
        return f"{v:5.1f}" if v is not None else "    -"
    print(f"{nm:32s} | {ref_h:5.1f} | {fmt(obp)} | {fmt(ghs)} | {fmt(gm)} | {fmt(gba)} | {fmt(gfp)} | {fmt(bhe)} | {fmt(wsf)}")

print("\n=== Reference Error Summary (13 landmarks, pred - ref) ===")
for k, elist in errs.items():
    if not elist:
        print(f"  {k:12s}: n=0/13")
        continue
    a = np.array(elist)
    print(f"  {k:12s}: n={len(a):2d}/13 | bias={a.mean():+7.2f} | MAE={np.abs(a).mean():6.2f} | MedAE={np.median(np.abs(a)):6.2f} | RMSE={np.sqrt((a**2).mean()):6.2f}")

# Check Bang Na Google 2.5D on the 4 OSM 98m buildings & 10 floored buildings
bn_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
g_bn = {r["id"]: r for r in json.loads((RES / "google_25d_bangna.json").read_text(encoding="utf-8"))}
ghs_bn = json.loads((RES / "ghs_obat_bangna_join.json").read_text(encoding="utf-8"))
gba_bn = json.loads((RES / "gba_bangna_join.json").read_text(encoding="utf-8"))
gfp_bn = json.loads((RES / "3d_globfp_bangna_join.json").read_text(encoding="utf-8"))
bhe_bn = json.loads((RES / "bkk_bhe_bangna_join.json").read_text(encoding="utf-8"))
wsf_bn = json.loads((RES / "wsf3d_bangna_join.json").read_text(encoding="utf-8"))
print("\n=== Bang Na buildings with OSM height/floors ===")
for f in bn_feats:
    p = f["properties"]
    if p.get("height") or p.get("num_floors"):
        fid = p["id"]
        print(f"  {str(p['names'].get('primary')):30s} | h={str(p.get('height')):>5s} fl={str(p.get('num_floors')):>3s} | GHS={str(round(ghs_bn[fid],1) if fid in ghs_bn else None):>5s} | G2.5D={str(g_bn.get(fid,{}).get('med_all')):>5s} | GBA={str(round(gba_bn[fid],1) if fid in gba_bn else None):>5s} | 3DGFP={str(round(gfp_bn[fid],1) if fid in gfp_bn else None):>5s} | BHE={str(round(bhe_bn[fid],1) if fid in bhe_bn else None):>5s} | WSF={str(round(wsf_bn[fid],1) if fid in wsf_bn else None):>5s}")
