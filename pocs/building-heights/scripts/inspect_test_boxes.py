"""Inspect Overture bma_buildings.parquet in Silom, Bang Na, and around Bangkok reference landmarks."""

import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BMA_PARQUET = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\bma_buildings.parquet")
EXT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\extensions")

con = duckdb.connect(config={"extension_directory": str(EXT_DIR)})
con.execute("LOAD spatial")

boxes = [
    ("Silom/Sathorn CBD", 100.525, 13.718, 100.540, 13.728),
    ("Bang Na test box", 100.600, 13.660, 100.615, 13.675),
]

for label, w, s, e, n in boxes:
    print(f"=== {label} ({w}, {s}, {e}, {n}) ===")
    row = con.execute(f"""
        WITH sub AS (
            SELECT id, height, num_floors,
                   ST_Area(ST_Transform(geometry, 'OGC:CRS84', 'EPSG:32647', always_xy := true)) AS area_m2
            FROM read_parquet('{BMA_PARQUET.as_posix()}')
            WHERE ST_Intersects(geometry, ST_MakeEnvelope({w}, {s}, {e}, {n}))
        )
        SELECT count(*) AS total,
               count(height) AS with_h,
               count(num_floors) AS with_fl,
               count(*) FILTER (WHERE height IS NOT NULL OR num_floors IS NOT NULL) AS with_either,
               min(area_m2), quantile_cont(area_m2, 0.25), median(area_m2),
               quantile_cont(area_m2, 0.75), quantile_cont(area_m2, 0.90), max(area_m2)
        FROM sub
    """).fetchone()
    print("  stats:", row)
    rows = con.execute(f"""
        SELECT id, height, num_floors,
               round(ST_Area(ST_Transform(geometry, 'OGC:CRS84', 'EPSG:32647', always_xy := true)), 1) AS area_m2,
               round(ST_X(ST_Centroid(geometry)), 5) AS lon,
               round(ST_Y(ST_Centroid(geometry)), 5) AS lat
        FROM read_parquet('{BMA_PARQUET.as_posix()}')
        WHERE ST_Intersects(geometry, ST_MakeEnvelope({w}, {s}, {e}, {n}))
          AND (height IS NOT NULL OR num_floors >= 10)
        ORDER BY coalesce(height, num_floors * 3.2) DESC
        LIMIT 25
    """).fetchall()
    print("  top height/floors buildings:")
    for r in rows:
        print("   ", r)

print("\n=== Reference coordinates in BMA parquet (nearest within 0.002 deg) ===")
refs = [
    ("MahaNakhon (314m)", 100.5283, 13.7234),
    ("State Tower (247m)", 100.5165, 13.7215),
    ("Baiyoke Tower II (304m)", 100.5401, 13.7543),
    ("Empire Tower prompt (227m)", 100.5287, 13.7187),
    ("Empire Tower real (227m)", 100.53017, 13.72052),
    ("Bangkok Bank HQ (134m)", 100.5306, 13.7268),
    ("The Met (228m)", 100.5387, 13.7235),
    ("Sathorn Square (191m)", 100.5295, 13.7222),
    ("United Center (187m)", 100.5313, 13.7269),
    ("Supalai Icon Sathorn (214m)", 100.5378, 13.7232),
    ("66 Tower Bang Na (169m)", 100.6095, 13.6826),
]
for name, x, y in refs:
    rows = con.execute(f"""
        SELECT id, height, num_floors,
               round(ST_Area(ST_Transform(geometry, 'OGC:CRS84', 'EPSG:32647', always_xy := true)), 1) AS area_m2,
               round(ST_X(ST_Centroid(geometry)), 5) AS cx,
               round(ST_Y(ST_Centroid(geometry)), 5) AS cy,
               round(ST_Distance(ST_Transform(geometry, 'OGC:CRS84', 'EPSG:32647', always_xy := true),
                                 ST_Transform(ST_Point({x}, {y}), 'OGC:CRS84', 'EPSG:32647', always_xy := true)), 1) AS dist_m
        FROM read_parquet('{BMA_PARQUET.as_posix()}')
        WHERE ST_Intersects(geometry, ST_MakeEnvelope({x-0.0015}, {y-0.0015}, {x+0.0015}, {y+0.0015}))
        ORDER BY dist_m ASC, area_m2 DESC
        LIMIT 4
    """).fetchall()
    print(f"  {name}:")
    for r in rows:
        print("   ", r)
