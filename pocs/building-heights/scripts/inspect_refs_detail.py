"""Verify exact polygon and OSM/Overture IDs for all reference buildings."""

import json
import sys
from pathlib import Path
from shapely.geometry import Point, shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OSM_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\osm")
OVT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\overture")
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")

print("=== 1. Bang Na tall buildings in OSM ===")
d = json.loads((OSM_DIR / "bangna.json").read_text(encoding="utf-8"))
for e in d["elements"]:
    t = e.get("tags", {})
    if any(k in t for k in ("height", "building:levels", "name", "name:en")) and (
        t.get("height") or (t.get("building:levels") and float(str(t["building:levels"]).split(";")[0]) >= 10)
        or any(w in (t.get("name", "") + t.get("name:en", "")).lower() for w in ["bhiraj", "bitec", "coast", "ideo", "lumpini", "tower"])
    ):
        g = e.get("geometry", [])
        pt = (g[0]["lon"], g[0]["lat"]) if g else None
        print(f"  osm {e['type']}/{e['id']}: name={t.get('name')} en={t.get('name:en')} h={t.get('height')} lv={t.get('building:levels')} pt={pt}")

print("\n=== 2. 66 Tower area in OSM & Overture ===")
d66 = json.loads((OSM_DIR / "ref_66_tower.json").read_text(encoding="utf-8"))
for e in d66["elements"]:
    t = e.get("tags", {})
    g = e.get("geometry", [])
    pt = (g[0]["lon"], g[0]["lat"]) if g else None
    print(f"  osm {e['type']}/{e['id']}: tags={t} pt={pt}")

ovt66 = json.loads((OVT_DIR / "ref_66_tower_buildings.geojson").read_text(encoding="utf-8"))["features"]
for f in ovt66:
    g = shape(f["geometry"])
    d = g.distance(Point(100.61001, 13.68202)) * 111000
    if d < 120:
        p = f["properties"]
        c = g.centroid
        print(f"  ovt d={d:.1f}m area~{g.area*(111000**2):.0f}m2 id={p['id']} name={p['names']['primary']} h={p['height']} fl={p['num_floors']} src={p['source_datasets']} c=({c.x:.5f},{c.y:.5f})")

print("\n=== 3. Silom OSM buildings matching reference names or heights >= 100m ===")
ds = json.loads((OSM_DIR / "silom.json").read_text(encoding="utf-8"))
for e in ds["elements"]:
    t = e.get("tags", {})
    nm = (t.get("name", "") + " " + t.get("name:en", "")).lower()
    h = t.get("height")
    if any(w in nm for w in ["mahanakhon", "empire", "met", "sathorn square", "united", "bangkok bank", "supalai", "thai wah", "banyan", "abdulrahim", "park silom", "kronos", "m silom", "กรุงเทพ"]) or (h and any(c.isdigit() for c in str(h)) and float("".join(ch for ch in str(h).split()[0] if ch.isdigit() or ch == ".") or 0) >= 100):
        g = e.get("geometry", [])
        pt = (g[0]["lon"], g[0]["lat"]) if g else None
        print(f"  osm {e['type']}/{e['id']}: building={t.get('building')} part={t.get('building:part')} name={t.get('name')} en={t.get('name:en')} h={t.get('height')} lv={t.get('building:levels')} pt={pt}")
