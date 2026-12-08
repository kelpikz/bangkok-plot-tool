"""Compare 40 BMA road segments against matched OSM highway width and lanes tags.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I compare_osm_40.py
"""
from __future__ import annotations

import json
import math
import pathlib
import re
import sys

import numpy as np
import pyproj
import shapely
from shapely.geometry import LineString, Point, shape

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
to_utm_tr = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)


def to_utm(geom):
    return shapely.transform(
        geom, lambda xy: np.column_stack(to_utm_tr.transform(xy[:, 0], xy[:, 1])), interleaved=True
    )


def parse_width_m(val: str | None) -> float | None:
    if not val:
        return None
    s = str(val).strip().lower().replace(",", ".")
    m = re.match(r"^(\d+(?:\.\d+)?)\s*(?:m|meter|meters|metre|metres)?$", s)
    if m:
        return float(m.group(1))
    return None


def parse_lanes(val: str | None) -> float | None:
    if not val:
        return None
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*$", str(val))
    return float(m.group(1)) if m else None


def local_tangent(ls: LineString, pt: Point) -> tuple[float, float]:
    d = ls.project(pt)
    pa = ls.interpolate(max(0.0, d - 2.5))
    pb = ls.interpolate(min(ls.length, d + 2.5))
    dx, dy = pb.x - pa.x, pb.y - pa.y
    n = math.hypot(dx, dy)
    return (dx / n, dy / n) if n > 0 else (1.0, 0.0)


def angle_deg(t1: tuple[float, float], t2: tuple[float, float]) -> float:
    dot = min(1.0, abs(t1[0] * t2[0] + t1[1] * t2[1]))
    return math.degrees(math.acos(dot))


def norm_thai(name: str) -> str:
    s = name or ""
    for prefix in ("ถนน", "ซอย", "ตรอก"):
        s = s.replace(prefix, "")
    return re.sub(r"\s+", "", s)


def main() -> None:
    bench = json.loads((DATA_DIR / "road_40_benchmark.json").read_text(encoding="utf-8"))
    osm_raw = json.loads((DATA_DIR / "osm_40_raw.json").read_text(encoding="utf-8"))["segments"]
    r0 = {f["properties"]["OBJECTID"]: f for f in json.loads((DATA_DIR / "road_bma_0.geojson").read_text(encoding="utf-8"))["features"]}
    r1 = {f["properties"]["OBJECTID"]: f for f in json.loads((DATA_DIR / "road_bma_1.geojson").read_text(encoding="utf-8"))["features"]}

    rows = []
    n_matched = 0
    n_with_width = 0
    n_with_lanes = 0
    n_lanes_agree_bma = 0
    width_diffs = []

    for seg in bench["segments"]:
        key = f"{seg['layer']}:{seg['objectid']}"
        osm_entry = osm_raw.get(key, {})
        ways = osm_entry.get("ways", [])

        f = (r0 if seg["layer"] == 0 else r1)[seg["objectid"]]
        g4 = shape(f["geometry"])
        ls4 = max(g4.geoms, key=lambda x: x.length) if g4.geom_type == "MultiLineString" else g4
        ls_u = to_utm(ls4)

        t50 = next((t for t in seg["transects"] if t["frac"] == 0.5), None)
        pt4 = Point(t50["lon"], t50["lat"]) if t50 else ls4.interpolate(0.5 * ls4.length)
        pt_u = to_utm(pt4)
        bma_tan = local_tangent(ls_u, pt_u)
        bma_core = norm_thai(seg["road_name_th"])

        candidates = []
        for w in ways:
            tags = w.get("tags", {})
            hw = tags.get("highway", "")
            if hw in ("footway", "path", "steps", "cycleway", "pedestrian", "construction", "proposed"):
                continue
            w_ls = to_utm(LineString(w["coords"]))
            dist = w_ls.distance(pt_u)
            if dist > 45.0:
                continue
            w_tan = local_tangent(w_ls, pt_u)
            ang = angle_deg(bma_tan, w_tan)
            if ang > 35.0:
                continue
            osm_name = tags.get("name") or ""
            name_hit = bool(bma_core and osm_name and (bma_core[:4] in norm_thai(osm_name) or norm_thai(osm_name)[:4] in bma_core))
            score = dist + 0.5 * ang - (15.0 if name_hit else 0.0)
            candidates.append({
                "id": w["id"],
                "tags": tags,
                "dist": round(dist, 2),
                "ang": round(ang, 1),
                "name_hit": name_hit,
                "score": score,
                "oneway": tags.get("oneway") == "yes",
                "width_m": parse_width_m(tags.get("width")),
                "lanes": parse_lanes(tags.get("lanes")),
            })

        candidates.sort(key=lambda c: c["score"])

        # Collect parallel dual-carriageway ways sharing the same name/orientation within 40m if best is oneway
        best = candidates[0] if candidates else None
        osm_total_lanes = None
        osm_width_m = None
        osm_highway = None
        osm_name = None
        osm_oneway = None

        if best:
            n_matched += 1
            osm_highway = best["tags"].get("highway")
            osm_name = best["tags"].get("name") or best["tags"].get("name:en")
            osm_oneway = best["oneway"]
            osm_width_m = best["width_m"]

            # Check if dual carriageway (two parallel one-way roads with same name or highway class)
            if best["oneway"] and best["lanes"] is not None:
                peers = [
                    c for c in candidates
                    if c["oneway"]
                    and c["lanes"] is not None
                    and c["tags"].get("highway") == osm_highway
                    and (not osm_name or (c["tags"].get("name") or "") == (best["tags"].get("name") or ""))
                    and c["dist"] <= 40.0
                ]
                if len(peers) >= 2:
                    # Sum top 2 parallel carriageways (opposite directions)
                    osm_total_lanes = sum(c["lanes"] for c in peers[:2])
                else:
                    osm_total_lanes = best["lanes"]
            else:
                osm_total_lanes = best["lanes"]

            if osm_width_m is not None:
                n_with_width += 1
                width_diffs.append(round(osm_width_m - seg["road_width"], 2))
            if osm_total_lanes is not None:
                n_with_lanes += 1
                if seg["road_lane"] is not None and abs(osm_total_lanes - float(seg["road_lane"])) <= 0.1:
                    n_lanes_agree_bma += 1

        rows.append({
            "label": seg["label"],
            "road_width": seg["road_width"],
            "pbw_width_m": seg["pbw_width_m"],
            "bma_surface_w": seg["surface_width"],
            "bma_lanes": seg["road_lane"],
            "osm_matched": best is not None,
            "osm_way_id": best["id"] if best else None,
            "osm_highway": osm_highway,
            "osm_name": osm_name,
            "osm_oneway": osm_oneway,
            "osm_width_raw": best["tags"].get("width") if best else None,
            "osm_width_m": osm_width_m,
            "osm_lanes_raw": best["tags"].get("lanes") if best else None,
            "osm_total_lanes": osm_total_lanes,
            "osm_dist_m": best["dist"] if best else None,
        })

    summary = {
        "total_segments": len(rows),
        "osm_matched": n_matched,
        "osm_with_width": n_with_width,
        "osm_with_width_pct": round(100.0 * n_with_width / len(rows), 1),
        "osm_with_lanes": n_with_lanes,
        "osm_with_lanes_pct": round(100.0 * n_with_lanes / len(rows), 1),
        "osm_lanes_equal_bma_lanes": n_lanes_agree_bma,
        "osm_width_diffs_vs_road_width": width_diffs,
    }
    out = {"summary": summary, "segments": rows}
    (DATA_DIR / "road_40_with_osm.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("OSM SUMMARY:", json.dumps(summary, indent=2))
    print("\n--- OSM Details ---")
    for i, r in enumerate(rows, 1):
        print(
            f"{i:2d}. {r['label']:38s} | BMA rw={r['road_width']:5.1f} surf={str(r['bma_surface_w']):>5s} lanes={str(r['bma_lanes']):>4s} "
            f"| OSM hw={str(r['osm_highway']):>11s} w={str(r['osm_width_m']):>5s} lanes={str(r['osm_total_lanes']):>4s} (raw={r['osm_lanes_raw']}) name={r['osm_name']}"
        )


if __name__ == "__main__":
    main()
