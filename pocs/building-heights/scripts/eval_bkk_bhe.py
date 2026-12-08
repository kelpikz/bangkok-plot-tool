"""Evaluate BKK_BHE (Srinoi et al. 2024, mybuilding_height.gpkg) against Silom, Bang Na, and Reference buildings."""

import json
import sys
from pathlib import Path
import duckdb
import numpy as np
from shapely.geometry import shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
GPKG = DATA / "bkk_bhe" / "mybuilding_height.gpkg"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"

con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD spatial")

# Check extent and extract Silom, Bang Na, and Baiyoke areas
bbox_stats = con.execute(f"""
    SELECT
        MIN(ST_XMin(geom)), MIN(ST_YMin(geom)), MAX(ST_XMax(geom)), MAX(ST_YMax(geom)),
        COUNT(*)
    FROM ST_Read('{GPKG.as_posix()}')
""").fetchall()
print("BKK_BHE full extent (w, s, e, n, count):", bbox_stats)

def clip_gpkg(w, s, e, n):
    rows = con.execute(f"""
        SELECT fid_2, Heightmean, Heightmedian, ST_AsGeoJSON(geom)
        FROM ST_Read('{GPKG.as_posix()}')
        WHERE ST_Intersects(geom, ST_MakeEnvelope({w}, {s}, {e}, {n}))
    """).fetchall()
    return [(fid2, hm, hmed, shape(json.loads(gj))) for fid2, hm, hmed, gj in rows]

silom_bhe = clip_gpkg(100.514, 13.716, 100.543, 13.730)
bangna_bhe = clip_gpkg(100.598, 13.658, 100.617, 13.686)
baiyoke_bhe = clip_gpkg(100.538, 13.752, 100.543, 13.757)
print(f"BKK_BHE clipped: silom_area={len(silom_bhe)}, bangna_area={len(bangna_bhe)}, baiyoke_area={len(baiyoke_bhe)}")

out_dir = DATA / "results"
out_dir.mkdir(exist_ok=True)


def eval_area(label, ovt_feats, bhe_items, save_name):
    geoms = [g for _, _, _, g in bhe_items]
    tree = STRtree(geoms)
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
            inter = og.intersection(geoms[idx]).area
            if inter > 0:
                cand.append((inter, bhe_items[idx]))
        if cand:
            matched += 1
            best = max(cand, key=lambda x: x[0])[1]
            hv = best[2] if (best[2] is not None and best[2] > 0) else best[1]
            if hv is not None and hv > 0:
                with_h += 1
                hs.append(float(hv))
                join_map[oid] = float(hv)
    (out_dir / save_name).write_text(json.dumps(join_map), encoding="utf-8")
    n = len(ovt_feats)
    print(f"=== BKK_BHE vs {label} (n={n}) ===")
    print(f"  matched footprints: {matched} ({100*matched/n:.2f}%), with height>0: {with_h} ({100*with_h/n:.2f}%)")
    if hs:
        print(f"  Heightmedian min/median/p90/max: {np.min(hs):.2f} / {np.median(hs):.2f} / {np.percentile(hs, 90):.2f} / {np.max(hs):.2f}")


silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

eval_area("Silom CBD", silom_feats, silom_bhe, "bkk_bhe_silom_join.json")
eval_area("Bang Na", bangna_feats, bangna_bhe, "bkk_bhe_bangna_join.json")

all_bhe = silom_bhe + bangna_bhe + baiyoke_bhe
all_geoms = [g for _, _, _, g in all_bhe]
all_tree = STRtree(all_geoms)

print("\n=== BKK_BHE Reference Buildings ===")
for f in ref_feats:
    p = f["properties"]
    og = shape(f["geometry"])
    idxs = all_tree.query(og, predicate="intersects")
    cand = [(og.intersection(all_geoms[idx]).area, all_bhe[idx]) for idx in idxs if og.intersection(all_geoms[idx]).area > 0]
    if cand:
        best = max(cand, key=lambda x: x[0])[1]
        max_h = max((x[1][2] for x in cand if x[1][2] is not None), default=None)
        hv = best[2] if best[2] is not None else best[1]
        err = hv - p["ref_height_m"]
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | med={hv:6.1f} | mean={best[1]:6.1f} | max_ovlp={max_h:6.1f} | err={err:+6.1f} (n={len(cand)})")
    else:
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | NONE")
