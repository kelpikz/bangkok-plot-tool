"""Verify exact Overpass OSM direct heights (building vs building:part) on the 13 reference footprints."""

import json
import math
import sys
from pathlib import Path
from shapely.geometry import LineString, Polygon, shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
OSM_DIR = DATA / "osm"
refs = json.loads((DATA / "reference_buildings.geojson").read_text(encoding="utf-8"))["features"]


def parse_h(v):
    if v is None:
        return None
    s = str(v).strip().lower().rstrip("m").strip()
    try:
        x = float(s)
        return x if math.isfinite(x) and x > 0 else None
    except ValueError:
        return None


def parse_lv(v):
    try:
        x = float(str(v).strip())
        return x if math.isfinite(x) and x > 0 else None
    except (TypeError, ValueError):
        return None


elements = []
seen = set()
for fn in ["silom.json", "ref_state_tower.json", "ref_baiyoke_ii.json", "ref_jewelry_tc.json"]:
    d = json.loads((OSM_DIR / fn).read_text(encoding="utf-8"))
    for el in d["elements"]:
        k = (el["type"], el["id"])
        if k not in seen and "geometry" in el:
            seen.add(k)
            coords = [(pt["lon"], pt["lat"]) for pt in el["geometry"]]
            if len(coords) >= 3:
                g = Polygon(coords) if coords[0] == coords[-1] and len(coords) >= 4 else LineString(coords).buffer(1e-6)
                if not g.is_valid:
                    g = g.buffer(0)
                elements.append((k, el.get("tags", {}), g))

print(f"Loaded {len(elements)} unique OSM way geometries")
for f in refs:
    p = f["properties"]
    og = shape(f["geometry"])
    b_hs, b_lvs, p_hs, p_lvs = [], [], [], []
    for k, t, g in elements:
        if not og.intersects(g):
            continue
        inter = og.intersection(g).area
        if inter < 0.2 * min(og.area, g.area) and g.centroid.within(og) is False:
            continue
        hv = parse_h(t.get("height"))
        lv = parse_lv(t.get("building:levels"))
        if "building" in t:
            if hv: b_hs.append(hv)
            if lv: b_lvs.append(lv)
        if "building:part" in t:
            if hv: p_hs.append(hv)
            if lv: p_lvs.append(lv)
    print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | osm_b_h={b_hs} b_lv={b_lvs} | osm_part_max_h={max(p_hs) if p_hs else None} part_lvs={sorted(set(p_lvs)) if p_lvs else []}")
