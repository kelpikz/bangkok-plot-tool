"""OSM counts/samples for stations, waterways, boundaries in BMA (relation 92277). Uses lz4 Overpass."""
import csv, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import ovp
DATA = Path(__file__).resolve().parents[1] / "data"
H = '[out:json][timeout:240];area(id:3600092277)->.a;'
out = {}
def counts(name, q, labels):
    try:
        j, m = ovp.run(H + q)
        c = [int(e["tags"].get("total", e["tags"].get("ways", 0))) for e in j["elements"] if e["type"] == "count"]
        out[name] = dict(zip(labels, c)); out[name]["snapshot"] = j["osm3s"]["timestamp_osm_base"]
    except Exception as e:
        out[name] = {"error": str(e)[:200]}
    print(name, out[name], flush=True)

# stations
j, m = ovp.run(H + 'nwr(area.a)[railway~"^(station|halt|stop)$"];out center tags;')
rows = []
for e in j["elements"]:
    t = e["tags"]; c = e.get("center") or e
    rows.append([e["type"], e["id"], c.get("lat"), c.get("lon"), t.get("name"), t.get("name:en"), t.get("railway"), t.get("station"), t.get("network"), t.get("operator"), t.get("line"), t.get("ref")])
with open(DATA / "osm_stations_bma.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["type","id","lat","lon","name","name_en","railway","station","network","operator","line","ref"]); w.writerows(rows)
print("stations", len(rows), flush=True)
# construction / proposed
for lab, sel in [("construction_station", '[railway=construction]["construction"~"station"]'), ("construction_railway_ways", '[railway=construction]'),
                 ("proposed_railway", '[railway=proposed]'), ("construction_railway_key_station", '["construction:railway"~"station|halt"]'),
                 ("proposed_station", '["proposed:railway"~"station|halt"]'), ("platform", '[railway=platform]'), ("public_transport_platform_rail", '[public_transport=platform][train=yes]')]:
    counts(lab, f'nwr(area.a){sel}->.x;.x out count;', ["total"])
# waterways
for cls in ["river","canal","stream","drain","ditch"]:
    counts("waterway_"+cls, f'way(area.a)[waterway={cls}]->.w;.w out count;way.w[width];out count;way.w[name];out count;way.w["name:en"];out count;', ["total","width","name","name_en"])
counts("water_polygons", 'wr(area.a)[natural=water]->.w;.w out count;wr.w[water=canal];out count;wr.w[water=river];out count;', ["total","canal","river"])
# boundaries
for lvl in [6,7,8,9,10]:
    counts(f"admin_{lvl}", f'rel(area.a)[boundary=administrative][admin_level={lvl}];out count;', ["total"])
Path(DATA / "osm_other_layers_counts.json").write_text(json.dumps(out, indent=1))
