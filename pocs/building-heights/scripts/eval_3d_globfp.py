"""Evaluate 3D-GloBFP (grids 2089 and 2087) against Silom, Bang Na, and Reference buildings."""

import json
import sys
import zipfile
from pathlib import Path
import duckdb
from shapely.geometry import shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
GFP_DIR = DATA / "3d_globfp"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"

con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD spatial")

# Extract zip(s) into subfolder if not extracted
shps = []
for zpath in sorted(GFP_DIR.glob("*.zip")):
    sub = GFP_DIR / zpath.stem
    if not sub.exists():
        print(f"Extracting {zpath.name} ...", flush=True)
        with zipfile.ZipFile(zpath) as zf:
            zf.extractall(sub)
    shps.extend(sub.glob("*.shp"))

print("Shapefiles:", [s.name for s in shps])
for s in shps:
    print("Schema:", s.name, con.execute(f"DESCRIBE SELECT * FROM ST_Read('{s.as_posix()}')").fetchall())

# Clip Bangkok boxes from 2089 and Baiyoke from 2087
shp_2089 = [s for s in shps if "2089" in s.name][0]
shp_2087 = [s for s in shps if "2087" in s.name]

# Save clipped geojsons to results for fast spatial matching
out_dir = DATA / "results"
out_dir.mkdir(exist_ok=True)

def clip_shp(shp_path, w, s, e, n):
    cols = [r[0] for r in con.execute(f"DESCRIBE SELECT * FROM ST_Read('{shp_path.as_posix()}')").fetchall()]
    hcol = [c for c in cols if "height" in c.lower() or c.lower() in ("h", "bh", "bld_h", "pred_h")][0]
    rows = con.execute(f"""
        SELECT "{hcol}"::DOUBLE AS h, ST_AsGeoJSON(geom) AS geom_json
        FROM ST_Read('{shp_path.as_posix()}')
        WHERE ST_Intersects(geom, ST_MakeEnvelope({w}, {s}, {e}, {n}))
    """).fetchall()
    return [(h, shape(json.loads(gj))) for h, gj in rows]

silom_gfp = clip_shp(shp_2089, 100.514, 13.716, 100.543, 13.730)
bangna_gfp = clip_shp(shp_2089, 100.598, 13.658, 100.617, 13.686)
baiyoke_gfp = clip_shp(shp_2087[0], 100.538, 13.752, 100.543, 13.757) if shp_2087 else []

print(f"3D-GloBFP clipped features: silom_area={len(silom_gfp)}, bangna_area={len(bangna_gfp)}, baiyoke_area={len(baiyoke_gfp)}")


def eval_against_ovt(label, ovt_feats, gfp_items, save_name):
    g_geoms = [g for _, g in gfp_items]
    g_hs = [h for h, _ in gfp_items]
    tree = STRtree(g_geoms)
    matched = 0
    with_h = 0
    hs = []
    join_map = {}
    for f in ovt_feats:
        oid = f["properties"]["id"]
        og = shape(f["geometry"])
        idxs = tree.query(og, predicate="intersects")
        cand = []
        for idx in idxs:
            inter = og.intersection(g_geoms[idx]).area
            if inter > 0:
                cand.append((inter, g_hs[idx]))
        if cand:
            matched += 1
            best_h = max(cand, key=lambda x: x[0])[1]
            if best_h is not None and best_h > 0:
                with_h += 1
                hs.append(float(best_h))
                join_map[oid] = float(best_h)
    (out_dir / save_name).write_text(json.dumps(join_map), encoding="utf-8")
    hs.sort()
    n = len(ovt_feats)
    print(f"=== 3D-GloBFP vs {label} (n={n}) ===")
    print(f"  matched footprints: {matched} ({100*matched/n:.2f}%), with height>0: {with_h} ({100*with_h/n:.2f}%)")
    if hs:
        print(f"  height min/median/p90/max: {hs[0]:.2f} / {hs[len(hs)//2]:.2f} / {hs[int(0.9*len(hs))]:.2f} / {hs[-1]:.2f}")


silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

eval_against_ovt("Silom CBD", silom_feats, silom_gfp, "3d_globfp_silom_join.json")
eval_against_ovt("Bang Na", bangna_feats, bangna_gfp, "3d_globfp_bangna_join.json")

all_gfp = silom_gfp + bangna_gfp + baiyoke_gfp
all_geoms = [g for _, g in all_gfp]
all_hs = [h for h, _ in all_gfp]
all_tree = STRtree(all_geoms)

print("\n=== 3D-GloBFP Reference Buildings ===")
for f in ref_feats:
    p = f["properties"]
    og = shape(f["geometry"])
    idxs = all_tree.query(og, predicate="intersects")
    cand = [(og.intersection(all_geoms[idx]).area, all_hs[idx]) for idx in idxs if og.intersection(all_geoms[idx]).area > 0]
    if cand:
        best_h = max(cand, key=lambda x: x[0])[1]
        max_overlap_h = max(h for _, h in cand if h is not None)
        err = best_h - p["ref_height_m"]
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | best={best_h:6.1f} | max_ovlp={max_overlap_h:6.1f} | err={err:+6.1f} (n={len(cand)})")
    else:
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | NONE")
