"""Count Overture BMA road segments with width_rules. Run with data-probe venv python."""
import json, sys
from pathlib import Path
import duckdb
OUT = Path(sys.argv[1])
U = ('https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/'
     'theme=transportation/type=segment/part-00108-88382720-030e-5feb-a6b2-5191a05471bf-c000.zstd.parquet')
W, S, E, N = 100.3279, 13.4939, 100.9385, 13.9551
con = duckdb.connect()
con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;")
con.execute(f"""CREATE TABLE seg AS SELECT id, subtype, class, names.primary AS name, width_rules, road_surface,
  sources, ST_Length(ST_Transform(geometry,'EPSG:4326','EPSG:32647',true)) AS len_m, geometry
  FROM read_parquet('{U}') WHERE subtype='road' AND bbox.xmax>={W} AND bbox.ymax>={S} AND bbox.xmin<={E} AND bbox.ymin<={N}""")
rows = con.execute("""SELECT class, count(*) n, sum(len_m)/1000 km,
  count(*) FILTER (WHERE width_rules IS NOT NULL AND len(width_rules)>0) n_w,
  sum(len_m) FILTER (WHERE width_rules IS NOT NULL AND len(width_rules)>0)/1000 km_w
  FROM seg GROUP BY ROLLUP(class) ORDER BY n DESC""").fetchall()
res = [dict(zip(['class','segments','km','with_width','km_with_width'], r)) for r in rows]
# source datasets for width property
src = con.execute("""SELECT s.dataset, count(*) FROM (SELECT unnest(sources) s FROM seg) GROUP BY 1 ORDER BY 2 DESC""").fetchall()
vals = con.execute("""SELECT r.value v, count(*) FROM (SELECT unnest(width_rules) r FROM seg) GROUP BY 1 ORDER BY 2 DESC LIMIT 15""").fetchall()
out = {'by_class': res, 'source_datasets': src, 'top_width_values': vals}
OUT.write_text(json.dumps(out, indent=1, default=str))
# small sample of segments with width
con.execute(f"""COPY (SELECT id,class,name,width_rules[1].value AS width_m, ST_AsGeoJSON(geometry) g FROM seg WHERE len(width_rules)>0 LIMIT 200) TO '{OUT.with_suffix('.sample.csv').as_posix()}' (HEADER)""")
print(json.dumps(out, indent=1, default=str))
