"""Extract Silom, Bang Na, and Reference rows from GHS-OBAT R2024A Thailand CSV archive and evaluate."""

import csv
import io
import json
import math
import sys
import zipfile
from pathlib import Path
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
ZIP_PATH = DATA / "ghs_obat" / "GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"

silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

silom_ids = {f["properties"]["id"] for f in silom_feats}
bangna_ids = {f["properties"]["id"] for f in bangna_feats}
ref_ids = {f["properties"]["overture_id"] for f in ref_feats}
all_target_ids = silom_ids | bangna_ids | ref_ids


def in_any_box(lon, lat):
    if 100.514 <= lon <= 100.543 and 13.716 <= lat <= 13.730:
        return True
    if 100.538 <= lon <= 100.543 and 13.752 <= lat <= 13.757:
        return True
    if 100.598 <= lon <= 100.617 and 13.658 <= lat <= 13.686:
        return True
    return False


def parse_pos_float(val):
    if val in (None, "", "NA", "null", "NaN", "nan"):
        return None
    try:
        v = float(val)
        return v if math.isfinite(v) and v > 0 else None
    except ValueError:
        return None


total_th = 0
th_with_h = 0
bkk_adm1_count = 0
bkk_adm1_h = 0
bkk_rows = []
columns = None

with zipfile.ZipFile(ZIP_PATH) as zf:
    print("ZIP contents:", zf.namelist(), flush=True)
    # Extract online docs PDF cleanly alongside zip
    for pname in zf.namelist():
        if pname.lower().endswith(".pdf"):
            pdf_out = DATA / "ghs_obat" / Path(pname).name
            if not pdf_out.exists():
                pdf_out.write_bytes(zf.read(pname))
                print(f"Extracted {pdf_out.name} ({pdf_out.stat().st_size/1e6:.2f} MB)", flush=True)

    csv_names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
    for cname in csv_names:
        with zf.open(cname) as raw:
            reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8", errors="replace"))
            columns = next(reader)
            print("CSV columns:", columns, flush=True)
            idx_id = columns.index("id")
            idx_lon = columns.index("lon")
            idx_lat = columns.index("lat")
            idx_adm1 = columns.index("adm1")
            idx_h = columns.index("height")
            for row in reader:
                total_th += 1
                hv = parse_pos_float(row[idx_h])
                if hv is not None:
                    th_with_h += 1
                if row[idx_adm1] == "Bangkok":
                    bkk_adm1_count += 1
                    if hv is not None:
                        bkk_adm1_h += 1
                try:
                    lon = float(row[idx_lon])
                    lat = float(row[idx_lat])
                except ValueError:
                    continue
                rid = row[idx_id]
                if in_any_box(lon, lat) or rid in all_target_ids:
                    bkk_rows.append(dict(zip(columns, row)))

print(f"Total Thailand rows in GHS-OBAT: {total_th:,}, valid height>0: {th_with_h:,} ({100*th_with_h/total_th:.2f}%)")
print(f"Bangkok adm1 rows: {bkk_adm1_count:,}, valid height>0: {bkk_adm1_h:,} ({100*bkk_adm1_h/max(1,bkk_adm1_count):.2f}%)")
print(f"Extracted test/ref box rows: {len(bkk_rows):,}", flush=True)

out_dir = DATA / "results"
out_dir.mkdir(exist_ok=True)
(out_dir / "ghs_obat_bkk_rows.json").write_text(json.dumps(bkk_rows), encoding="utf-8")

by_id = {r["id"]: r for r in bkk_rows if r.get("id")}
pt_geoms = [Point(float(r["lon"]), float(r["lat"])) for r in bkk_rows]
pt_tree = STRtree(pt_geoms)


def eval_set(label, feats, save_name, id_key="id"):
    n = len(feats)
    id_matched = 0
    id_with_h = 0
    spatial_matched = 0
    spatial_with_h = 0
    heights = []
    join_map = {}
    for f in feats:
        oid = f["properties"][id_key]
        r = by_id.get(oid)
        if r is not None:
            id_matched += 1
            hv = parse_pos_float(r.get("height"))
            if hv is not None:
                id_with_h += 1
                heights.append(hv)
                join_map[oid] = hv
        else:
            g = shape(f["geometry"])
            idxs = pt_tree.query(g, predicate="intersects")
            cand = [bkk_rows[i] for i in idxs if g.covers(pt_geoms[i])]
            if cand:
                spatial_matched += 1
                hs = [parse_pos_float(cr.get("height")) for cr in cand]
                hs = [h for h in hs if h is not None]
                if hs:
                    spatial_with_h += 1
                    mh = max(hs)
                    heights.append(mh)
                    join_map[oid] = mh
    (out_dir / save_name).write_text(json.dumps(join_map), encoding="utf-8")
    print(f"=== GHS-OBAT: {label} (n={n}) ===")
    print(f"  Exact GERS ID match: {id_matched} ({100*id_matched/n:.2f}%), with height>0: {id_with_h} ({100*id_with_h/n:.2f}%)")
    print(f"  ID + point-in-polygon fallback: {id_matched+spatial_matched} ({100*(id_matched+spatial_matched)/n:.2f}%), with height>0: {id_with_h+spatial_with_h} ({100*(id_with_h+spatial_with_h)/n:.2f}%)")
    if heights:
        heights.sort()
        print(f"  height min/median/p90/max: {heights[0]:.2f} / {heights[len(heights)//2]:.2f} / {heights[int(0.9*len(heights))]:.2f} / {heights[-1]:.2f}")


eval_set("Silom CBD", silom_feats, "ghs_obat_silom_join.json")
eval_set("Bang Na", bangna_feats, "ghs_obat_bangna_join.json")

print("\n=== GHS-OBAT Reference Buildings ===")
ref_res = []
for f in ref_feats:
    p = f["properties"]
    oid = p["overture_id"]
    r = by_id.get(oid)
    method = "id"
    if r is None:
        g = shape(f["geometry"])
        idxs = pt_tree.query(g, predicate="intersects")
        cand = [bkk_rows[i] for i in idxs if g.covers(pt_geoms[i])]
        if cand:
            r = max(cand, key=lambda x: parse_pos_float(x.get("height")) or 0.0)
            method = f"spatial({len(cand)})"
        else:
            method = "none"
    hv = parse_pos_float(r.get("height")) if r else None
    err = (hv - p["ref_height_m"]) if hv is not None else None
    ref_res.append({"name": p["name"], "ref": p["ref_height_m"], "pred": hv, "err": err, "via": method})
    print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | ghs_h={f'{hv:6.2f}' if hv is not None else '  None'} | err={f'{err:+6.1f}' if err is not None else '  None'} | via={method}")

(out_dir / "ghs_obat_refs.json").write_text(json.dumps(ref_res, indent=2), encoding="utf-8")
