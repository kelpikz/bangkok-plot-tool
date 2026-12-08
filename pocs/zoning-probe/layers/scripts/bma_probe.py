"""Query selected BMA ArcGIS layers: counts, field stats, small GeoJSON samples. Also checks CORS header."""
import json, sys
from pathlib import Path
import requests
B = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/"
D = Path(__file__).resolve().parents[1] / "data"
S = requests.Session(); S.headers.update({"User-Agent": "zoning-probe/0.1", "Origin": "https://example.com"})
def q(svc, lid, **p):
    p.setdefault("f", "json"); p.setdefault("where", "1=1")
    r = S.get(f"{B}{svc}/MapServer/{lid}/query", params=p, timeout=90)
    return r.json(), r.headers.get("access-control-allow-origin")
def count(svc, lid, where="1=1"):
    j, cors = q(svc, lid, where=where, returnCountOnly="true"); return j.get("count", j), cors
def group(svc, lid, field, where="1=1", top=15):
    j, _ = q(svc, lid, where=where, groupByFieldsForStatistics=field, outStatistics=json.dumps([{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"}]), resultRecordCount=top)
    if "features" not in j: return j
    return [(f["attributes"].get(field), {k.lower(): v for k, v in f["attributes"].items()}.get("n")) for f in j["features"]]
def sample(svc, lid, name, n=200, where="1=1", fields="*"):
    j, _ = q(svc, lid, where=where, outFields=fields, outSR=4326, f="geojson", resultRecordCount=n)
    (D / name).write_text(json.dumps(j, ensure_ascii=False), encoding="utf-8"); return len(j.get("features", []))
out = {}
for lid in (0, 1, 2):
    s = "ROAD/ROAD_BMA"; e = {}
    e["total"], e["cors"] = count(s, lid)
    e["width_notnull"], _ = count(s, lid, "ROAD_WIDTH IS NOT NULL")
    e["width_gt0"], _ = count(s, lid, "ROAD_WIDTH > 0")
    e["surface_gt0"], _ = count(s, lid, "SURFACE_WIDTH > 0")
    e["lane_gt0"], _ = count(s, lid, "ROAD_LANE > 0")
    e["width_top_values"] = group(s, lid, "ROAD_WIDTH", top=25)
    e["sample"] = sample(s, lid, f"bma_road_{lid}_sample.geojson", 300, "ROAD_WIDTH > 0")
    out[f"ROAD_BMA/{lid}"] = e; print(lid, e, flush=True)
def simple(key, svc, lid, grp=None, samp=None, n=300, where="1=1"):
    e = {}
    try:
        e["total"], e["cors"] = count(svc, lid, where)
        if grp: e["group_" + grp] = group(svc, lid, grp)
        if samp: e["sample"] = sample(svc, lid, samp, n, where)
    except Exception as ex: e["error"] = str(ex)[:200]
    out[key] = e; print(key, e, flush=True)
P = "EXTERNAL/Basemap_2564_Public"
simple("stations", P, 1, "STATUS", "bma_stations.geojson", 1000)
simple("stations_by_route", P, 1, "ROUTE")
simple("stations_by_owner", P, 1, "OWNER")
simple("rail_lines", P, 4, "STATUS", "bma_rail_lines_sample.geojson", 50)
simple("rail_stations_srt", P, 3, None, "bma_srt_stations.geojson", 500)
simple("road_centerline", P, 12, "RC_LTYPE")
simple("road_area", P, 15, "RDE_USE")
simple("water_area", P, 18, "WB_TYPE", "bma_water_area_sample.geojson", 50)
simple("water_edge", P, 17, "STR_TYPE")
simple("admin_area", P, 19, "CHANGWAT_NAME_T", "bma_admin_area.geojson", 400, "1=1")
simple("canals_dds", "Thematic/Drainage", 6, "TYPE", "bma_canals_dds_sample.geojson", 500)
simple("canals_width", "Thematic/Drainage", 6, None, None, 0, "WIDTH_M > 0")
simple("flood_wall", "Thematic/Drainage", 10, None, "bma_flood_wall_sample.geojson", 50)
simple("bma_parcels", "BMA_Property/BMA_Property2566", 0, None, "bma_owned_parcels_sample.geojson", 20)
simple("public_way_boundary_dol_sheets", "BMA_Property/BMA_Property2566", 7, "PBW_TYPE", "bma_public_way_sample.geojson", 20)
simple("dol_public_land", "BMA_Property/BMA_Property2566", 4, None, None)
(D / "bma_probe_results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
