"""Evaluate candidate height-fill waterfall rules for Silom CBD and Bang Na."""

import json
import sys
from pathlib import Path
from shapely.geometry import shape
from shapely.ops import transform as shp_transform
from pyproj import Transformer

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"

tf_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True).transform


def compute_areas(feats):
    out = {}
    for f in feats:
        g = shp_transform(tf_to_utm, shape(f["geometry"]))
        out[f["properties"]["id"]] = g.area
    return out


def footprint_default_height(area_m2):
    """Fallback height by footprint area when no direct/raster height or floor count exists."""
    if area_m2 < 80:
        return 4.5, "default_small(<80m2->4.5m)"
    if area_m2 < 250:
        return 7.5, "default_medium(80-250m2->7.5m)"
    if area_m2 < 800:
        return 12.0, "default_large(250-800m2->12m)"
    return 20.0, "default_xlarge(>=800m2->20m)"


def main():
    silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
    bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
    res_dir = DATA / "results"
    if not (res_dir / "google_25d_silom.json").exists():
        print("Waiting for source results before running waterfall.")
        return

    g_silom = {r["id"]: r for r in json.loads((res_dir / "google_25d_silom.json").read_text(encoding="utf-8"))}
    g_bangna = {r["id"]: r for r in json.loads((res_dir / "google_25d_bangna.json").read_text(encoding="utf-8"))}

    # Load parts
    silom_parts = {}
    for pf in json.loads((DATA / "overture" / "silom_building_parts.geojson").read_text(encoding="utf-8"))["features"]:
        bid = pf["properties"].get("building_id")
        if bid:
            silom_parts.setdefault(bid, []).append(pf["properties"])
    bangna_parts = {}
    for pf in json.loads((DATA / "overture" / "bangna_building_parts.geojson").read_text(encoding="utf-8"))["features"]:
        bid = pf["properties"].get("building_id")
        if bid:
            bangna_parts.setdefault(bid, []).append(pf["properties"])

    # Load GBA / GHS-OBAT / 3D-GloBFP results if saved
    ghs_by_id = {}
    if (res_dir / "ghs_obat_silom_join.json").exists():
        ghs_by_id.update(json.loads((res_dir / "ghs_obat_silom_join.json").read_text(encoding="utf-8")))
    if (res_dir / "ghs_obat_bangna_join.json").exists():
        ghs_by_id.update(json.loads((res_dir / "ghs_obat_bangna_join.json").read_text(encoding="utf-8")))

    gba_by_id = {}
    if (res_dir / "gba_silom_join.json").exists():
        gba_by_id.update(json.loads((res_dir / "gba_silom_join.json").read_text(encoding="utf-8")))
    if (res_dir / "gba_bangna_join.json").exists():
        gba_by_id.update(json.loads((res_dir / "gba_bangna_join.json").read_text(encoding="utf-8")))

    for rule_name, order in [
        ("Recommended Open-Commercial (OvtH -> OvtFl*3.2 -> Google2.5D_med -> GHS-OBAT -> AreaDefault)", ["h", "fl", "g25_med", "ghs", "def"]),
        ("Recommended Google-pos Fallback (OvtH -> OvtFl*3.2 -> Google2.5D_pos -> GHS-OBAT -> AreaDefault)", ["h", "fl", "g25_pos", "ghs", "def"]),
        ("Non-Commercial w/ GBA (OvtH -> OvtFl*3.2 -> Google2.5D_med -> GBA_LoD1 -> GHS-OBAT -> AreaDefault)", ["h", "fl", "g25_med", "gba", "ghs", "def"]),
    ]:
        print(f"\n================ {rule_name} ================")
        for label, feats, g_map, parts_map in [
            ("Silom CBD", silom_feats, g_silom, silom_parts),
            ("Bang Na", bangna_feats, g_bangna, bangna_parts),
        ]:
            areas = compute_areas(feats)
            counts = {}
            filled_heights = []
            for f in feats:
                p = f["properties"]
                fid = p["id"]
                parts = parts_map.get(fid, [])
                part_h = max([pt["height"] for pt in parts if pt.get("height") is not None], default=None)
                part_fl = max([pt["num_floors"] for pt in parts if pt.get("num_floors") is not None], default=None)
                h_ovt = p.get("height") if p.get("height") is not None else part_h
                fl_ovt = p.get("num_floors") if p.get("num_floors") is not None else part_fl
                gr = g_map.get(fid, {})
                g_med = gr.get("med_all")
                g_pos = gr.get("med_pos")
                ghs_h = ghs_by_id.get(fid)
                gba_h = gba_by_id.get(fid)

                chosen_h = None
                step = None
                for k in order:
                    if k == "h" and h_ovt is not None and h_ovt > 0:
                        step, chosen_h = "1_ovt_osm_height", float(h_ovt)
                        break
                    elif k == "fl" and fl_ovt is not None and fl_ovt > 0:
                        step, chosen_h = "2_ovt_osm_floors_x_3.2m", float(fl_ovt) * 3.2
                        break
                    elif k == "g25_med" and g_med is not None and g_med > 0:
                        step, chosen_h = "3_google_25d_med>0", float(g_med)
                        break
                    elif k == "g25_pos" and g_pos is not None and g_pos > 0:
                        step, chosen_h = "3_google_25d_pos>0", float(g_pos)
                        break
                    elif k == "gba" and gba_h is not None and gba_h > 0:
                        step, chosen_h = "4_gba_lod1_ccbync", float(gba_h)
                        break
                    elif k == "ghs" and ghs_h is not None and ghs_h > 0:
                        step, chosen_h = "4_ghs_obat_r2024a", float(ghs_h)
                        break
                    elif k == "def":
                        chosen_h, dstep = footprint_default_height(areas[fid])
                        step = f"5_{dstep}"
                        break
                counts[step] = counts.get(step, 0) + 1
                filled_heights.append(chosen_h)
            print(f"  -- {label} (n={len(feats)}, 100% filled) --")
            for k, v in sorted(counts.items()):
                print(f"    {k:34s}: {v:5d} ({100*v/len(feats):5.2f}%)")
            def_total = sum(v for k, v in counts.items() if k.startswith("5_default"))
            print(f"    {'TOTAL defaults':34s}: {def_total:5d} ({100*def_total/len(feats):5.2f}%)")
            filled_heights.sort()
            print(f"    final median / p90 / max: {filled_heights[len(filled_heights)//2]:.2f} / {filled_heights[int(0.9*len(filled_heights))]:.2f} / {filled_heights[-1]:.2f} m")


if __name__ == "__main__":
    main()
