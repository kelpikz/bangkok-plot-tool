"""Build unified reference_buildings.geojson with exact Overture polygons and verified ground-truth heights."""

import json
import sys
from pathlib import Path
from shapely.geometry import Point, shape

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
OVT_DIR = DATA / "overture"

# Load Overture buildings + parts from all relevant extracts
b_by_id = {}
for p in [
    SILOM_OVT,
    OVT_DIR / "bangna_buildings.geojson",
    OVT_DIR / "ref_state_tower_buildings.geojson",
    OVT_DIR / "ref_baiyoke_ii_buildings.geojson",
    OVT_DIR / "ref_66_tower_buildings.geojson",
    OVT_DIR / "ref_jewelry_tc_buildings.geojson",
]:
    for feat in json.loads(p.read_text(encoding="utf-8"))["features"]:
        b_by_id[feat["properties"]["id"]] = feat

parts_by_bid = {}
for p in [
    OVT_DIR / "silom_building_parts.geojson",
    OVT_DIR / "bangna_building_parts.geojson",
    OVT_DIR / "ref_state_tower_building_parts.geojson",
    OVT_DIR / "ref_baiyoke_ii_building_parts.geojson",
    OVT_DIR / "ref_66_tower_building_parts.geojson",
    OVT_DIR / "ref_jewelry_tc_building_parts.geojson",
]:
    for feat in json.loads(p.read_text(encoding="utf-8"))["features"]:
        bid = feat["properties"].get("building_id")
        if bid:
            parts_by_bid.setdefault(bid, []).append(feat)

# Verified reference list:
# 4 from prompt (skipping Ritz-Carlton Residences inside MahaNakhon) + 6+ from Wikipedia List_of_tallest_buildings_in_Bangkok
SPECS = [
    # (name, ref_height_m, year, area_label, ovt_id, source_note)
    ("King Power MahaNakhon", 314.0, 2016, "Silom CBD (in box)", "46b17d23-e79d-4dbb-9b96-d5ad1cb552c5", "Prompt & Wikipedia"),
    ("Baiyoke Tower II", 304.0, 1997, "Ratchathewi (external)", "dffab451-93fa-44c3-94b9-5e58ee7714df", "Prompt & Wikipedia"),
    ("State Tower", 247.2, 2001, "Bang Rak (near Silom)", "da1e7fe7-b6da-4abf-95a0-15aea66c854a", "Prompt (247 m) & Wikipedia (247.2 m)"),
    ("The Met", 230.6, 2009, "Silom CBD (in box)", "a1fad461-a6d8-4f76-abd7-616231945b3b", "Wikipedia (230.6 m)"),
    ("Empire Tower", 226.8, 1999, "Silom CBD (in box)", "bfd1f20e-466d-4ef6-914e-2e6dcb5c2683", "Prompt (227 m) & Wikipedia (226.8 m)"),
    ("Jewelry Trade Center", 220.7, 1996, "Bang Rak (near Silom)", "d8ff02fd-6e29-4249-b6d4-439972e47972", "Wikipedia (220.7 m)"),
    ("Supalai Icon Sathorn", 213.9, 2024, "Silom CBD (in box)", "03bbcee4-b186-4e2d-9bfb-e3a51a45baf7", "Wikipedia (213.9 m, completed 2024)"),
    ("Park Silom", 204.0, 2023, "Silom CBD (in box)", "1a775142-0c1a-4d52-acf9-5a3cab12236e", "Wikipedia (204 m, completed 2023)"),
    ("M Silom", 198.0, 2015, "Silom CBD (in box)", "866757f8-9bb8-4d40-9e9c-0c4856baa597", "Wikipedia (198 m)"),
    ("Thai Wah Tower II (Banyan Tree)", 194.0, 1996, "Silom CBD (in box)", "ca89bc1c-9ae6-47c2-b0ce-9b12550d6171", "Wikipedia (194 m)"),
    ("United Center", 187.0, 1995, "Silom CBD (in box)", "85690aaf-0c8d-446c-a20f-e32f9c6df3c0", "Wikipedia (187 m)"),
    ("Sathorn Square", 181.4, 2011, "Silom CBD (in box)", "44384a2e-c53e-4049-9aad-6bb8e50b90b8", "Wikipedia (181.4 m)"),
    ("Bangkok Bank HQ Silom", 134.0, 1981, "Silom CBD (in box)", "8093b5bb-3583-4a7c-90d2-43b5871507f7", "Prompt (~134 m) & Wikipedia (134 m)"),
]

# Find exact Jewelry Trade Center full UUID if prefix matched
jtc_matches = [k for k in b_by_id if k.startswith("d8ff02fd")]
print("JTC id matches:", jtc_matches)
# Update JTC full id
features = []
for name, ref_h, year, area_label, oid, src_note in SPECS:
    if oid.startswith("d8ff02fd") and jtc_matches:
        oid = jtc_matches[0]
    feat = b_by_id.get(oid)
    assert feat is not None, f"Missing {name} ({oid})"
    g = shape(feat["geometry"])
    c = g.centroid
    parts = parts_by_bid.get(oid, [])
    part_hs = [pt["properties"]["height"] for pt in parts if pt["properties"].get("height") is not None]
    part_fls = [pt["properties"]["num_floors"] for pt in parts if pt["properties"].get("num_floors") is not None]
    props = {
        "name": name,
        "ref_height_m": ref_h,
        "year": year,
        "area_label": area_label,
        "overture_id": oid,
        "centroid_lon": round(c.x, 6),
        "centroid_lat": round(c.y, 6),
        "overture_height": feat["properties"].get("height"),
        "overture_num_floors": feat["properties"].get("num_floors"),
        "overture_max_part_height": max(part_hs) if part_hs else None,
        "overture_max_part_floors": max(part_fls) if part_fls else None,
        "source_note": src_note,
    }
    features.append({"type": "Feature", "geometry": feat["geometry"], "properties": props})
    print(f"  OK: {name:32s} ref={ref_h:5.1f}m yr={year} ({c.x:.5f},{c.y:.5f}) ovt_h={props['overture_height']} part_max_h={props['overture_max_part_height']} fl={props['overture_num_floors']}")

out_path = DATA / "reference_buildings.geojson"
out_path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"Saved {len(features)} reference buildings to {out_path}")
