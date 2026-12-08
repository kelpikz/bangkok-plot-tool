"""Inspect BKK_BHE mybuilding_height.gpkg schema, SRS, counts, and sample rows."""

import sys
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

con = duckdb.connect(config={"extension_directory": r"E:\Projects\generalistMachines\pocs\building-heights\data\extensions"})
con.execute("LOAD spatial")
p = r"E:\Projects\generalistMachines\pocs\building-heights\data\bkk_bhe\mybuilding_height.gpkg"

print("Meta:", con.execute(f"SELECT * FROM st_read_meta('{p}')").fetchall())
print("Schema:", con.execute(f"DESCRIBE SELECT * FROM ST_Read('{p}')").fetchall())
print("Count:", con.execute(f"SELECT COUNT(*) FROM ST_Read('{p}')").fetchall())
print("Sample rows:", con.execute(f"SELECT * EXCLUDE (geom), ST_AsText(ST_Centroid(geom)) FROM ST_Read('{p}') LIMIT 5").fetchall())
