"""Compare all height sources against OSM/Overture direct heights & floor*3.2m across height bands."""

import json
import sys
import numpy as np
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
RES = DATA / "results"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"


def load_parts(path):
    m = {}
    for pf in json.loads(path.read_text(encoding="utf-8"))["features"]:
        bid = pf["properties"].get("building_id")
        if bid:
            m.setdefault(bid, []).append(pf["properties"])
    return m


def metrics(pairs, label):
    if not pairs:
        print(f"    {label:28s}: n=0")
        return
    refs = np.array([a for a, _ in pairs], dtype=float)
    preds = np.array([b for _, b in pairs], dtype=float)
    err = preds - refs
    abs_err = np.abs(err)
    print(
        f"    {label:28s}: n={len(pairs):4d} | bias={err.mean():+6.2f} | MAE={abs_err.mean():6.2f} | MedAE={np.median(abs_err):6.2f} | RMSE={np.sqrt((err**2).mean()):6.2f}"
    )


def analyze_area(name, feats_path, parts_path, sources):
    feats = json.loads(feats_path.read_text(encoding="utf-8"))["features"]
    parts = load_parts(parts_path)

    print(f"=== {name} ===")
    for sname, smap in sources:
        direct_pairs = []
        fl_all = []
        bins = {"<=15m (1-4F)": [], "15-40m (5-12F)": [], ">40m (>12F)": []}
        for f in feats:
            p = f["properties"]
            fid = p["id"]
            pts = parts.get(fid, [])
            ph = max([x["height"] for x in pts if x.get("height") is not None], default=None)
            pfl = max([x["num_floors"] for x in pts if x.get("num_floors") is not None], default=None)
            h = p.get("height") if p.get("height") is not None else ph
            fl = p.get("num_floors") if p.get("num_floors") is not None else pfl
            pv = smap.get(fid)
            if pv is None or pv <= 0:
                continue
            if h is not None and h > 0:
                direct_pairs.append((h, pv))
            if fl is not None and 0 < fl <= 150:
                est = fl * 3.2
                bkey = "<=15m (1-4F)" if est <= 15 else ("15-40m (5-12F)" if est <= 40 else ">40m (>12F)")
                fl_all.append((est, pv))
                bins[bkey].append((est, pv))
        print(f"  [{sname}]")
        metrics(direct_pairs, "vs Direct OSM height")
        metrics(fl_all, "vs floors*3.2m (all)")
        for bkey in ["<=15m (1-4F)", "15-40m (5-12F)", ">40m (>12F)"]:
            metrics(bins[bkey], bkey)


def load_g25(path, field="med_all"):
    return {r["id"]: r[field] for r in json.loads(path.read_text(encoding="utf-8")) if r.get(field) and r[field] > 0}


def load_join(name):
    p = RES / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


for label, fpath, ppath, tag in [
    ("Silom CBD", SILOM_OVT, DATA / "overture" / "silom_building_parts.geojson", "silom"),
    ("Bang Na", BANGNA_OVT, DATA / "overture" / "bangna_building_parts.geojson", "bangna"),
]:
    srcs = [
        ("Google 2.5D (med>0)", load_g25(RES / f"google_25d_{tag}.json", "med_all")),
        ("Google 2.5D (pos_med)", load_g25(RES / f"google_25d_{tag}.json", "med_pos")),
        ("GlobalBuildingAtlas", load_join(f"gba_{tag}_join.json")),
        ("3D-GloBFP", load_join(f"3d_globfp_{tag}_join.json")),
        ("BKK_BHE", load_join(f"bkk_bhe_{tag}_join.json")),
        ("WSF3D (~90m)", load_join(f"wsf3d_{tag}_join.json")),
    ]
    if (RES / f"ghs_obat_{tag}_join.json").exists():
        srcs.append(("GHS-OBAT", load_join(f"ghs_obat_{tag}_join.json")))
    analyze_area(label, fpath, ppath, srcs)
