"""Parse downloaded Google 2.5D manifests, 3D-GloBFP world grid, and MS height coverage."""

import json
import sys
import zipfile
from pathlib import Path
import duckdb
from shapely.geometry import box, shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CAT = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\_catalogs")
EXT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\extensions")

BKK_BOX = box(100.510, 13.655, 100.620, 13.760)
SILOM_BOX = box(100.525, 13.718, 100.540, 13.728)
BANGNA_BOX = box(100.600, 13.660, 100.615, 13.675)

print("=== 1. Google Open Buildings 2.5D Temporal manifests ===")
for name in ["31_EPSG_32647_2023_06_30.json", "37_EPSG_32647_2023_06_30.json"]:
    p = CAT / name
    d = json.loads(p.read_text(encoding="utf-8"))
    print(f"{name}: type={type(d).__name__}, keys={list(d.keys())[:10] if isinstance(d, dict) else len(d)}")
    if isinstance(d, dict) and "features" in d:
        feats = d["features"]
        print(f"  features count: {len(feats)}, sample props: {feats[0].get('properties')}")
        hits = []
        for f in feats:
            g = shape(f["geometry"])
            if g.intersects(BKK_BOX):
                hits.append((f.get("properties"), g.bounds))
        print(f"  Bangkok hits: {len(hits)}")
        for props, b in hits:
            print("   ", props, "bounds=", tuple(round(x, 4) for x in b))

print("\n=== 2. Microsoft Global ML height coverage GeoJSON ===")
cov_path = CAT / "ms_height_coverage.geojson"
if cov_path.exists():
    cov = json.loads(cov_path.read_text(encoding="utf-8"))
    feats = cov.get("features", [])
    print(f"  total features: {len(feats)}")
    bkk_hits = []
    th_hits = []
    th_box = box(97.0, 5.5, 106.0, 21.0)
    for f in feats:
        g = shape(f["geometry"])
        if g.intersects(BKK_BOX):
            bkk_hits.append(f.get("properties"))
        if g.intersects(th_box):
            th_hits.append(f.get("properties"))
    print(f"  Intersecting Bangkok box: {len(bkk_hits)} -> {bkk_hits[:5]}")
    print(f"  Intersecting Thailand box: {len(th_hits)} -> {th_hits[:5]}")

print("\n=== 3. 3D-GloBFP world_grid.zip ===")
wg_zip = CAT / "3d_globfp_world_grid.zip"
with zipfile.ZipFile(wg_zip) as zf:
    print("  zip contents:", zf.namelist())
    wg_dir = CAT / "world_grid"
    wg_dir.mkdir(exist_ok=True)
    zf.extractall(wg_dir)

shp_files = list((CAT / "world_grid").glob("*.shp"))
if shp_files:
    con = duckdb.connect(config={"extension_directory": str(EXT_DIR)})
    con.execute("LOAD spatial")
    shp = shp_files[0].as_posix()
    print("  schema:", con.execute(f"DESCRIBE SELECT * FROM ST_Read('{shp}')").fetchall())
    rows = con.execute(f"""
        SELECT * EXCLUDE (geom), ST_AsText(ST_Envelope(geom))
        FROM ST_Read('{shp}')
        WHERE ST_Intersects(geom, ST_MakeEnvelope(100.51, 13.655, 100.62, 13.76))
    """).fetchall()
    print("  Bangkok grids in 3D-GloBFP:")
    for r in rows:
        print("   ", r)
