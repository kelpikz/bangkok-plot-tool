"""Share of BMA OSM highway ways carrying width / lanes tags. Counts via out count."""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import ovp
DATA = Path(__file__).resolve().parents[1] / "data"
AREA = '[out:json][timeout:240];area(id:3600092277)->.a;'
classes = ["motorway","trunk","primary","secondary","tertiary","unclassified","residential","service","living_street","pedestrian","footway","track","path"]
res = {}
for c in classes:
    q = AREA + f'way(area.a)["highway"="{c}"]->.w;.w out count;way.w["width"];out count;way.w["lanes"];out count;way.w["maxwidth"];out count;way.w["width"]["lanes"];out count;way.w["name"];out count;'
    try:
        j, m = ovp.run(q)
    except Exception as e:
        res[c] = {"error": str(e)}; print(c, "ERR", e, flush=True); continue
    counts = [int(e["tags"]["ways"]) for e in j["elements"] if e["type"] == "count"]
    res[c] = dict(zip(["total","width","lanes","maxwidth","width_and_lanes","named"], counts)); res[c]["mirror"] = m
    res[c]["snapshot"] = j.get("osm3s", {}).get("timestamp_osm_base")
    print(c, res[c], flush=True)
(DATA / "osm_road_width_counts.json").write_text(json.dumps(res, indent=1))
