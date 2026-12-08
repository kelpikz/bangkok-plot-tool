"""Check Overture coverage in Silom and Bang Na from data-probe outputs."""

import json
import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SILOM_GEOJSON = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BMA_PARQUET = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\bma_buildings.parquet")

with SILOM_GEOJSON.open(encoding="utf-8") as f:
    feats = json.load(f)["features"]

print("All 13 Silom features with height != None:")
for x in feats:
    p = x["properties"]
    if p["height"] is not None:
        print(f"  {p['id']} | {p['names']['primary']} | class={p['class']} | h={p['height']} | fl={p['num_floors']} | src={p['source_datasets']}")

print("\nFeatures near MahaNakhon (100.5283, 13.7234), Empire Tower (100.5287, 13.7187), Bangkok Bank HQ (100.5306, 13.7268):")
targets = [
    ("MahaNakhon", 100.5283, 13.7234),
    ("Empire Tower", 100.5287, 13.7187),
    ("Bangkok Bank HQ", 100.5306, 13.7268),
    ("United Center", 100.5313, 13.7269),
    ("Sathorn Square", 100.5295, 13.7222),
    ("The Met", 100.5387, 13.7235),
]

def centroid_approx(geom):
    coords = geom["coordinates"][0] if geom["type"] == "Polygon" else geom["coordinates"][0][0]
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return sum(xs)/len(xs), sum(ys)/len(ys)

for tname, tx, ty in targets:
    near = []
    for x in feats:
        cx, cy = centroid_approx(x["geometry"])
        d = ((cx - tx)**2 + (cy - ty)**2) ** 0.5
        if d < 0.002:
            near.append((d, cx, cy, x["properties"]))
    near.sort(key=lambda item: item[0])
    print(f"  Near {tname} ({tx}, {ty}):")
    for d, cx, cy, p in near[:5]:
        print(f"    d={d:.5f} ({cx:.5f},{cy:.5f}) id={p['id']} name={p['names']['primary']} h={p['height']} fl={p['num_floors']} src={p['source_datasets']}")

con = duckdb.connect(config={"extension_directory": r"E:\Projects\generalistMachines\pocs\building-heights\data\extensions"})
con.execute("LOAD spatial")
print("\nBang Na (100.600, 13.660, 100.615, 13.675) in bma_buildings.parquet (centroid or bbox intersect):")
print(con.execute(f"""
    SELECT count(*) AS total,
           count(height) AS with_height,
           count(num_floors) AS with_floors,
           count(*) FILTER (WHERE height IS NOT NULL OR num_floors IS NOT NULL) AS with_either,
           median(height) AS median_h,
           max(height) AS max_h,
           max(num_floors) AS max_fl
    FROM read_parquet('{BMA_PARQUET.as_posix()}')
    WHERE ST_Intersects(geometry, ST_MakeEnvelope(100.600, 13.660, 100.615, 13.675))
""").fetchall())
