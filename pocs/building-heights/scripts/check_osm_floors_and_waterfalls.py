"""Analyze OSM direct height vs building:levels ratio, anomalies, and preliminary waterfall counts."""

import json
import sys
import numpy as np
from pathlib import Path
from shapely.geometry import shape
from pyproj import Transformer
from shapely.ops import transform as shp_transform

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
OSM_DIR = DATA / "osm"
OVT_DIR = DATA / "overture"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = OVT_DIR / "bangna_buildings.geojson"

# Check OSM direct elements that have BOTH height and building:levels
for label, fname in [("Silom OSM", "silom.json"), ("Bang Na OSM", "bangna.json"), ("66 Tower OSM", "ref_66_tower.json")]:
    els = json.loads((OSM_DIR / fname).read_text(encoding="utf-8"))["elements"]
    ratios = []
    anomalies = []
    for e in els:
        t = e.get("tags", {})
        if "building" not in t and "building:part" not in t:
            continue
        h_raw, fl_raw = t.get("height"), t.get("building:levels")
        try:
            h = float(str(h_raw).strip().rstrip("m").strip()) if h_raw else None
        except ValueError:
            h = None
        try:
            fl = float(str(fl_raw).strip()) if fl_raw else None
        except ValueError:
            fl = None
        if h and fl and fl > 0:
            r = h / fl
            ratios.append((r, h, fl, e["type"], e["id"], t.get("name"), "building:part" in t))
            if r > 10 or r < 1.5:
                anomalies.append((e["type"], e["id"], t.get("name"), h, fl, round(r, 2)))
    rs = [x[0] for x in ratios if 1.8 <= x[0] <= 8.0]
    print(f"=== {label}: items with both height & levels = {len(ratios)} ===")
    if rs:
        print(f"  plausible (1.8-8.0 m/floor) n={len(rs)}: min={min(rs):.2f}, median={np.median(rs):.2f}, mean={np.mean(rs):.2f}, max={max(rs):.2f}")
    if anomalies:
        print("  anomalies (m/floor <1.5 or >10):", anomalies)

# Check Overture height vs floors + parts on references & check Bang Na all-parts
refs = json.loads((DATA / "reference_buildings.geojson").read_text(encoding="utf-8"))["features"]
print("\n=== Reference buildings floor estimates (3.2m/floor) ===")
for f in refs:
    p = f["properties"]
    fl = p.get("overture_num_floors") or p.get("overture_max_part_floors")
    est = fl * 3.2 if fl else None
    err = (est - p["ref_height_m"]) if est else None
    print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | fl={str(fl):>4s} | fl*3.2={f'{est:6.1f}' if est else '  None'} | err={f'{err:+6.1f}' if err else '  None'}")
