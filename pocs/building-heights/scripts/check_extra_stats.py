"""Compute Google 2.5D pos_med ref errors, Overpass ref errors, and full-waterfall ref errors."""

import json
import sys
import numpy as np
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
RES = DATA / "results"
refs = json.loads((DATA / "reference_buildings.geojson").read_text(encoding="utf-8"))["features"]
g25 = {r["id"]: r for r in json.loads((RES / "google_25d_refs.json").read_text(encoding="utf-8"))}
ghs = {r["name"]: r for r in json.loads((RES / "ghs_obat_refs.json").read_text(encoding="utf-8"))}

g_pos_errs = []
wf_errs = []
print("=== Recommended Open-Commercial Waterfall on 13 Reference Buildings ===")
for f in refs:
    p = f["properties"]
    nm = p["name"]
    oid = p["overture_id"]
    ref_h = p["ref_height_m"]
    g_pos = g25[oid]["med_pos"]
    if g_pos is not None:
        g_pos_errs.append(g_pos - ref_h)

    h_ovt = p.get("overture_height") or p.get("overture_max_part_height")
    fl_ovt = p.get("overture_num_floors") or p.get("overture_max_part_floors")
    ghs_h = ghs[nm]["pred"]
    if h_ovt is not None and h_ovt > 0:
        src, val = "1_ovt_osm_height+part", float(h_ovt)
    elif fl_ovt is not None and fl_ovt > 0:
        src, val = "2_ovt_osm_floors*3.2", float(fl_ovt) * 3.2
    elif g_pos is not None and g_pos > 0:
        src, val = "3_google_25d_pos_med", float(g_pos)
    elif ghs_h is not None and ghs_h > 0:
        src, val = "4_ghs_obat", float(ghs_h)
    else:
        src, val = "5_default", 20.0
    err = val - ref_h
    wf_errs.append(err)
    print(f"  {nm:32s} ref={ref_h:6.1f} | wf={val:6.1f} | err={err:+6.1f} | step={src}")

for label, arr in [("Google 2.5D pos_med", np.array(g_pos_errs)), ("Recommended Waterfall", np.array(wf_errs))]:
    print(f"  {label:22s}: n={len(arr)}/13 | bias={arr.mean():+.2f} | MAE={np.abs(arr).mean():.2f} | MedAE={np.median(np.abs(arr)):.2f} | RMSE={np.sqrt((arr**2).mean()):.2f}")
