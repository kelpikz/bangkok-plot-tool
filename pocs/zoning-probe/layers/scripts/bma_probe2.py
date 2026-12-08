"""Second BMA probe: road width length distribution (attributes only), canal width, draft plan ROW layer, update dates."""
import json, sys, time
from pathlib import Path
import requests
B = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/"
D = Path(__file__).resolve().parents[1] / "data"
S = requests.Session(); S.headers.update({"User-Agent": "zoning-probe/0.1"})
def page_all(svc, lid, fields, where="1=1", geom=False, srs=4326):
    rows, off = [], 0
    while True:
        r = S.get(f"{B}{svc}/MapServer/{lid}/query", params=dict(f="json", where=where, outFields=fields, returnGeometry=str(geom).lower(), outSR=srs, resultOffset=off, resultRecordCount=1000, orderByFields="OBJECTID"), timeout=120).json()
        fs = r.get("features", [])
        rows += [f["attributes"] for f in fs]
        if not r.get("exceededTransferLimit") or not fs: break
        off += len(fs)
    return rows
out = {}
# road width distribution weighted by length (attribute length field; layer 1 stores length in ROAD_LENGTH too)
tot = {}
for lid in (0, 1, 2):
    rows = page_all("ROAD/ROAD_BMA", lid, "ROAD_WIDTH,ROAD_LENGTH,SURFACE_WIDTH,ROAD_LANE,ROAD_NAME")
    b = {"null_or_le0": 0, "0-6": 0, "6-8": 0, "8-10": 0, "10-12": 0, "12-18": 0, "18-30": 0, "30+": 0}; n = {k: 0 for k in b}
    for r in rows:
        w = r.get("ROAD_WIDTH"); L = r.get("ROAD_LENGTH") or 0
        if w is None or w <= 0: k = "null_or_le0"
        elif w < 6: k = "0-6"
        elif w < 8: k = "6-8"
        elif w < 10: k = "8-10"
        elif w < 12: k = "10-12"
        elif w < 18: k = "12-18"
        elif w < 30: k = "18-30"
        else: k = "30+"
        b[k] += L / 1000; n[k] += 1
    odd = [r for r in rows if (r.get("ROAD_WIDTH") or 0) < 0 or (r.get("ROAD_WIDTH") or 0) > 100]
    out[f"layer{lid}"] = {"rows": len(rows), "km_by_width_bucket": {k: round(v, 1) for k, v in b.items()}, "n_by_bucket": n, "odd_width_rows(neg or >100)": len(odd), "odd_examples": [(r["ROAD_NAME"], r["ROAD_WIDTH"]) for r in odd[:8]],
                          "named": sum(1 for r in rows if r.get("ROAD_NAME"))}
    print(lid, out[f"layer{lid}"], flush=True)
# full geometry download timing for layer 0
t = time.time(); rows = []
r = S.get(f"{B}ROAD/ROAD_BMA/MapServer/0/query", params=dict(f="geojson", where="1=1", outFields="ROAD_NAME,ROAD_WIDTH,SURFACE_WIDTH,ROAD_LANE,DISTRICT_NAME", outSR=4326, resultRecordCount=1000), timeout=120)
out["layer0_geojson_first1000_bytes"] = len(r.content); out["layer0_geojson_first1000_s"] = round(time.time() - t, 2)
# canals
d = S.get(f"{B}Thematic/Drainage/MapServer/6", params={"f": "json"}).json()
out["canal_fields"] = [(f["name"], f.get("alias"), f["type"][13:]) for f in d["fields"]]
rows = page_all("Thematic/Drainage", 6, "KHONG_NAME,WIDTH_M,LENGTH_M,TYPE,DEEP_M")
w = [r for r in rows if r.get("WIDTH_M") not in (None, "", 0)]
out["canals"] = {"rows": len(rows), "with_width": len(w), "sample_vals": [(r["KHONG_NAME"], r["WIDTH_M"], r["TYPE"]) for r in rows[:10]], "named": sum(1 for r in rows if r.get("KHONG_NAME"))}
print(out["canals"], flush=True)
# draft plan ROW-size layer
base = "Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818"
for lid in (23, 24, 6):
    d = S.get(f"{B}{base}/MapServer/{lid}", params={"f": "json"}).json()
    c = S.get(f"{B}{base}/MapServer/{lid}/query", params={"f": "json", "where": "1=1", "returnCountOnly": "true"}).json()
    out[f"draftplan_{lid}"] = {"name": d.get("name"), "geom": d.get("geometryType"), "count": c.get("count"), "fields": [(f["name"], f.get("alias")) for f in d.get("fields", [])][:20]}
    print(lid, out[f"draftplan_{lid}"], flush=True)
    sm = S.get(f"{B}{base}/MapServer/{lid}/query", params={"f": "json", "where": "1=1", "outFields": "*", "returnGeometry": "false", "resultRecordCount": 5}).json()
    out[f"draftplan_{lid}_attrs"] = [f["attributes"] for f in sm.get("features", [])]
    print(out[f"draftplan_{lid}_attrs"][:3], flush=True)
(D / "bma_probe2_results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
