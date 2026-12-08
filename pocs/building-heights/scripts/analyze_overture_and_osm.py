"""Analyze Overture (buildings + building_part) and OSM (Overpass) for Silom, Bang Na, and reference landmarks."""

import json
import math
import sys
from pathlib import Path
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SILOM_OVT_FILE = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
OVT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\overture")
OSM_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\osm")

# Reference buildings: (name, ref_height_m, approx_lon, approx_lat, area_tag)
REFS = [
    ("King Power MahaNakhon", 314.0, 100.52840, 13.72340, "Silom"),
    ("State Tower", 247.2, 100.51716, 13.72175, "Near Silom"),
    ("Baiyoke Tower II", 304.0, 100.54036, 13.75459, "Ratchathewi"),
    ("Empire Tower", 226.8, 100.53046, 13.72005, "Silom"),
    ("Bangkok Bank HQ Silom", 134.0, 100.53041, 13.72655, "Silom"),
    ("The Met", 230.6, 100.53423, 13.72208, "Silom"),  # verify exact location!
    ("Jewelry Trade Center", 220.7, 100.52004, 13.72297, "Near Silom"),
    ("Supalai Icon Sathorn", 213.9, 100.53803, 13.72323, "Silom"),
    ("United Center", 187.0, 100.53160, 13.72711, "Silom"),
    ("Sathorn Square", 181.4, 100.52930, 13.72235, "Silom"),
    ("66 Tower", 169.0, 100.61001, 13.68202, "Near Bang Na"),
]


def parse_height(val):
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) and val > 0 else None
    s = str(val).strip().lower()
    if s.endswith("m"):
        s = s[:-1].strip()
    try:
        v = float(s)
        return v if math.isfinite(v) and v > 0 else None
    except ValueError:
        return None


def parse_levels(val):
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) and val > 0 else None
    try:
        v = float(str(val).strip())
        return v if math.isfinite(v) and v > 0 else None
    except ValueError:
        return None


def load_overture_pair(b_path, p_path):
    b_feats = json.loads(b_path.read_text(encoding="utf-8"))["features"]
    p_feats = json.loads(p_path.read_text(encoding="utf-8"))["features"]
    parts_by_bid = {}
    for pf in p_feats:
        bid = pf["properties"].get("building_id")
        if bid:
            parts_by_bid.setdefault(bid, []).append(pf)
    return b_feats, p_feats, parts_by_bid


silom_b, silom_p, silom_p_map = load_overture_pair(SILOM_OVT_FILE, OVT_DIR / "silom_building_parts.geojson")
bangna_b, bangna_p, bangna_p_map = load_overture_pair(OVT_DIR / "bangna_buildings.geojson", OVT_DIR / "bangna_building_parts.geojson")

for label, b_feats, p_feats, p_map in [
    ("Silom Overture", silom_b, silom_p, silom_p_map),
    ("Bang Na Overture", bangna_b, bangna_p, bangna_p_map),
]:
    total = len(b_feats)
    has_h = sum(1 for x in b_feats if parse_height(x["properties"].get("height")) is not None)
    has_fl = sum(1 for x in b_feats if parse_levels(x["properties"].get("num_floors")) is not None)
    has_either = sum(1 for x in b_feats if parse_height(x["properties"].get("height")) is not None or parse_levels(x["properties"].get("num_floors")) is not None)
    # Also including max height/floors from building_parts linked by building_id
    has_h_or_part = 0
    has_fl_or_part = 0
    has_any_or_part = 0
    src_counts = {}
    osm_total = osm_h = osm_fl = 0
    for x in b_feats:
        pr = x["properties"]
        srcs = pr.get("source_datasets") or []
        for sname in srcs:
            src_counts[sname] = src_counts.get(sname, 0) + 1
        h = parse_height(pr.get("height"))
        fl = parse_levels(pr.get("num_floors"))
        parts = p_map.get(pr["id"], [])
        ph = max([parse_height(pt["properties"].get("height")) for pt in parts if parse_height(pt["properties"].get("height")) is not None], default=None)
        pfl = max([parse_levels(pt["properties"].get("num_floors")) for pt in parts if parse_levels(pt["properties"].get("num_floors")) is not None], default=None)
        eff_h = h if h is not None else ph
        eff_fl = fl if fl is not None else pfl
        if eff_h is not None:
            has_h_or_part += 1
        if eff_fl is not None:
            has_fl_or_part += 1
        if eff_h is not None or eff_fl is not None:
            has_any_or_part += 1
        if "OpenStreetMap" in srcs:
            osm_total += 1
            if eff_h is not None:
                osm_h += 1
            if eff_fl is not None:
                osm_fl += 1
    print(f"=== {label} ===")
    print(f"  Total footprints: {total}, building_parts: {len(p_feats)}")
    print(f"  building only: height={has_h} ({100*has_h/total:.2f}%), floors={has_fl} ({100*has_fl/total:.2f}%), either={has_either} ({100*has_either/total:.2f}%)")
    print(f"  with parts:    height={has_h_or_part} ({100*has_h_or_part/total:.2f}%), floors={has_fl_or_part} ({100*has_fl_or_part/total:.2f}%), either={has_any_or_part} ({100*has_any_or_part/total:.2f}%)")
    print(f"  source_datasets: {src_counts}")
    print(f"  OSM-sourced Overture rows: {osm_total}, with eff_h={osm_h}, with eff_fl={osm_fl}")

print("\n=== Direct Overpass OSM analysis ===")
for label, fname, bbox in [
    ("Silom Overpass", "silom.json", (100.525, 13.718, 100.540, 13.728)),
    ("Bang Na Overpass", "bangna.json", (100.600, 13.660, 100.615, 13.675)),
]:
    d = json.loads((OSM_DIR / fname).read_text(encoding="utf-8"))
    els = d["elements"]
    bldgs = [e for e in els if "building" in e.get("tags", {})]
    parts = [e for e in els if "building:part" in e.get("tags", {})]
    bh = sum(1 for e in bldgs if parse_height(e["tags"].get("height")) is not None)
    bfl = sum(1 for e in bldgs if parse_levels(e["tags"].get("building:levels")) is not None)
    beither = sum(1 for e in bldgs if parse_height(e["tags"].get("height")) is not None or parse_levels(e["tags"].get("building:levels")) is not None)
    ph = sum(1 for e in parts if parse_height(e["tags"].get("height")) is not None)
    pfl = sum(1 for e in parts if parse_levels(e["tags"].get("building:levels")) is not None)
    print(f"  {label}: buildings={len(bldgs)} (height={bh} [{100*bh/len(bldgs):.2f}%], levels={bfl} [{100*bfl/len(bldgs):.2f}%], either={beither} [{100*beither/len(bldgs):.2f}%]) | parts={len(parts)} (h={ph}, lv={pfl})")

print("\n=== Reference Buildings in Overture (with parts) & Overpass ===")
ovt_sources = [
    (SILOM_OVT_FILE, OVT_DIR / "silom_building_parts.geojson"),
    (OVT_DIR / "bangna_buildings.geojson", OVT_DIR / "bangna_building_parts.geojson"),
    (OVT_DIR / "ref_state_tower_buildings.geojson", OVT_DIR / "ref_state_tower_building_parts.geojson"),
    (OVT_DIR / "ref_baiyoke_ii_buildings.geojson", OVT_DIR / "ref_baiyoke_ii_building_parts.geojson"),
    (OVT_DIR / "ref_66_tower_buildings.geojson", OVT_DIR / "ref_66_tower_building_parts.geojson"),
    (OVT_DIR / "ref_jewelry_tc_buildings.geojson", OVT_DIR / "ref_jewelry_tc_building_parts.geojson"),
]
all_ovt_b = []
all_ovt_p_map = {}
seen_b = set()
for bp, pp in ovt_sources:
    bf, pf, pm = load_overture_pair(bp, pp)
    for b in bf:
        if b["id"] not in seen_b:
            seen_b.add(b["id"])
            all_ovt_b.append(b)
    for bid, plist in pm.items():
        all_ovt_p_map.setdefault(bid, []).extend(plist)

ovt_geoms = [shape(b["geometry"]) for b in all_ovt_b]
for rname, rheight, rlon, rlat, rarea in REFS:
    pt = Point(rlon, rlat)
    hits = []
    for b, g in zip(all_ovt_b, ovt_geoms):
        d = g.distance(pt) * 111000
        if d < 120:
            pr = b["properties"]
            parts = all_ovt_p_map.get(pr["id"], [])
            part_hs = [parse_height(x["properties"].get("height")) for x in parts if parse_height(x["properties"].get("height")) is not None]
            part_fls = [parse_levels(x["properties"].get("num_floors")) for x in parts if parse_levels(x["properties"].get("num_floors")) is not None]
            hits.append((d, g.area * (111000**2), pr["id"], pr["names"]["primary"], pr["height"], pr["num_floors"], part_hs, part_fls, pr["source_datasets"]))
    hits.sort(key=lambda x: (x[0] > 20, -x[1]))
    print(f"\n  REF {rname} (true={rheight}m @ {rlon},{rlat}):")
    for hrow in hits[:4]:
        print(f"    d={hrow[0]:.1f}m area~{hrow[1]:.0f}m2 id={hrow[2][:8]} name={hrow[3]} h={hrow[4]} fl={hrow[5]} part_h={hrow[6]} part_fl={hrow[7]} src={hrow[8]}")
