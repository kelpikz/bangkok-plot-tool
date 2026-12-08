"""Enumerate the BMA public ArcGIS Server (cpudgiapp.bangkok.go.th): folders, services, layers, geometry type, fields."""
import json, sys
from pathlib import Path
import requests
from concurrent.futures import ThreadPoolExecutor
BASE = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services"
OUT = Path(__file__).resolve().parents[1] / "data" / "bma_arcgis_catalog.json"
S = requests.Session(); S.headers["User-Agent"] = "zoning-probe/0.1"
def g(url, **p):
    p["f"] = "json"
    try: return S.get(url, params=p, timeout=40).json()
    except Exception as e: return {"error": str(e)[:100]}
root = g(BASE)
services = [(s["name"], s["type"]) for s in root.get("services", [])]
for f in root["folders"]:
    j = g(f"{BASE}/{f}")
    services += [(s["name"], s["type"]) for s in j.get("services", [])]
    for sub in j.get("folders", []): services.append((f"{f}/{sub}", "FOLDER"))
print(len(services), "services", flush=True)
def svc(item):
    name, typ = item
    if typ not in ("MapServer", "FeatureServer"): return {"name": name, "type": typ}
    j = g(f"{BASE}/{name}/{typ}")
    layers = []
    for l in j.get("layers", []) + j.get("tables", []):
        if l.get("subLayerIds"): layers.append({"id": l["id"], "name": l["name"], "group": True}); continue
        d = g(f"{BASE}/{name}/{typ}/{l['id']}")
        layers.append({"id": l["id"], "name": l["name"], "geom": d.get("geometryType"), "fields": [f["name"] for f in (d.get("fields") or [])][:60],
                       "maxRecordCount": d.get("maxRecordCount"), "capabilities": d.get("capabilities"), "extent_wkid": (d.get("extent") or {}).get("spatialReference", {}).get("wkid")})
    return {"name": name, "type": typ, "mapName": j.get("mapName"), "desc": j.get("serviceDescription"), "layers": layers}
with ThreadPoolExecutor(6) as ex: res = list(ex.map(svc, services))
OUT.write_text(json.dumps(res, ensure_ascii=False, indent=0), encoding="utf-8")
print("done", len(res))
