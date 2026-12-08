"""Inspect all 147 polygons and 59 ordinance groups in GI_Platform/BMAGI_Planing layer 2.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I analyze_ordinance_polygons.py
"""
from __future__ import annotations

import json
import pathlib
import sys
from collections import defaultdict

import pyproj
import shapely
from shapely.geometry import shape

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
to_utm = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)


def main() -> None:
    gj = json.loads((DATA_DIR / "bmagi_ordinance_zones.geojson").read_text(encoding="utf-8"))
    feats = gj["features"]
    print(f"Total ordinance polygons: {len(feats)}")

    by_type = defaultdict(list)
    by_code = defaultdict(list)

    for f in feats:
        p = f["properties"]
        g = shape(f["geometry"])
        gu = shapely.transform(g, lambda xy: list(zip(*to_utm.transform(xy[:, 0], xy[:, 1]))), interleaved=True)
        area_km2 = gu.area / 1e6
        entry = {
            "oid": p.get("OBJECTID"),
            "bdctl_id": p.get("BDCTL_ID"),
            "code": p.get("BD_CODE"),
            "type": p.get("BD_TYPE"),
            "site": p.get("BD_SITE"),
            "short": (p.get("BD_SHORTNAME") or "").strip(),
            "full": (p.get("BD_FULLNAME") or "").strip(),
            "detail": (p.get("BD_DETAIL") or "").strip(),
            "url1": (p.get("BD_URL1") or "").strip(),
            "url2": (p.get("BD_URL2") or "").strip(),
            "url3": (p.get("BD_URL3") or "").strip(),
            "update_year": p.get("UPDATE_YEAR"),
            "area_km2": round(area_km2, 3),
        }
        by_type[entry["type"]].append(entry)
        by_code[entry["code"]].append(entry)

    print("\n--- Breakdown by BD_TYPE ---")
    for t, items in sorted(by_type.items(), key=lambda x: str(x[0])):
        codes = sorted(set(i["code"] for i in items))
        tot_km2 = sum(i["area_km2"] for i in items)
        print(f"  BD_TYPE={t}: {len(items)} polygons, {len(codes)} groups, sum_area={tot_km2:.2f} km2, codes={codes}")

    print("\n--- Detailed Groups Summary ---")
    for c in sorted(by_code, key=lambda x: [int(p) if p.isdigit() else 999 for p in str(x).split(".")]):
        items = by_code[c]
        sites = [i["site"] for i in items]
        tot_km2 = sum(i["area_km2"] for i in items)
        print(f"  [{c}] type={items[0]['type']} polys={len(items)} area={tot_km2:.2f}km2 | {items[0]['short']}")
        print(f"      sites={sites[:8]}{'...' if len(sites) > 8 else ''}")
        print(f"      url1={items[0]['url1']}" + (f" | url2={items[0]['url2']}" if items[0]['url2'] else ""))


if __name__ == "__main__":
    main()
