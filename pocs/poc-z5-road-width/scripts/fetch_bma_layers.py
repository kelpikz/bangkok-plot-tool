"""Politely fetch BMA ArcGIS layers (GeoJSON in EPSG:4326) with caching and retries.

Run: python -I fetch_bma_layers.py
"""
from __future__ import annotations

import json
import pathlib
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
BASE = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services"
HEADERS = {"User-Agent": "poc-z5-road-width/0.1 (research)"}


def get_json(url: str, timeout: int = 120) -> dict:
    last_err: Exception | None = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed GET {url}: {last_err}")


def fetch_layer(
    service: str,
    layer_id: int,
    out_name: str,
    chunk_size: int = 500,
    sleep_s: float = 0.25,
) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = DATA_DIR / out_name
    meta_path = DATA_DIR / out_name.replace(".geojson", "_meta.json")

    layer_url = f"{BASE}/{service}/MapServer/{layer_id}"
    meta = get_json(f"{layer_url}?f=json")
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    oid_field = meta.get("objectIdField")
    if not oid_field:
        for f in meta.get("fields", []):
            if f.get("type") == "esriFieldTypeOID":
                oid_field = f["name"]
                break
    oid_field = oid_field or "OBJECTID"
    max_rec = int(meta.get("maxRecordCount") or 1000)
    eff_chunk = min(chunk_size, max_rec)

    ids_resp = get_json(
        f"{layer_url}/query?where=1%3D1&returnIdsOnly=true&f=json"
    )
    oids = sorted(ids_resp.get("objectIds") or [])
    print(f"[{out_name}] oid_field={oid_field}, total_ids={len(oids)}, maxRecordCount={max_rec}", flush=True)

    if out_path.exists() and out_path.stat().st_size > 100:
        existing = json.loads(out_path.read_text(encoding="utf-8"))
        if len(existing.get("features", [])) == len(oids):
            print(f"[{out_name}] Reusing complete cached file ({len(oids)} features)", flush=True)
            return {"file": str(out_path), "count": len(oids), "cached": True}

    features: list[dict] = []
    seen_ids: set = set()
    t0 = time.time()

    for i in range(0, len(oids), eff_chunk):
        batch = oids[i : i + eff_chunk]
        lo, hi = batch[0], batch[-1]
        where = urllib.parse.quote(f"{oid_field} >= {lo} AND {oid_field} <= {hi}")
        q_url = (
            f"{layer_url}/query?where={where}"
            f"&outFields=*&outSR=4326&f=geojson"
        )
        page = get_json(q_url, timeout=180)
        if "error" in page:
            raise RuntimeError(f"ArcGIS error on {out_name} [{lo}..{hi}]: {page['error']}")
        if page.get("exceededTransferLimit"):
            raise RuntimeError(
                f"exceededTransferLimit on {out_name} [{lo}..{hi}] with batch={len(batch)}"
            )
        page_feats = page.get("features") or []
        for feat in page_feats:
            fid = feat.get("id")
            if fid is None:
                fid = (feat.get("properties") or {}).get(oid_field)
            if fid is not None and fid in seen_ids:
                continue
            if fid is not None:
                seen_ids.add(fid)
            features.append(feat)

        if (i // eff_chunk) % 5 == 0 or i + eff_chunk >= len(oids):
            print(
                f"  [{out_name}] {min(i + eff_chunk, len(oids))}/{len(oids)} ids queried -> {len(features)} features ({time.time() - t0:.1f}s)",
                flush=True,
            )
        time.sleep(sleep_s)

    fc = {
        "type": "FeatureCollection",
        "name": meta.get("name", out_name),
        "features": features,
    }
    out_path.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    elapsed = round(time.time() - t0, 2)
    print(f"[{out_name}] Saved {len(features)} features in {elapsed}s ({out_path.stat().st_size / 1e6:.2f} MB)", flush=True)
    return {
        "file": str(out_path),
        "expected_ids": len(oids),
        "fetched": len(features),
        "elapsed_s": elapsed,
        "bytes": out_path.stat().st_size,
    }


def main() -> None:
    targets = [
        ("ROAD/ROAD_BMA", 0, "road_bma_0.geojson", 500, 0.25),
        ("ROAD/ROAD_BMA", 1, "road_bma_1.geojson", 500, 0.25),
        ("GI_Platform/BMAGI_Planing", 2, "bmagi_ordinance_zones.geojson", 500, 0.25),
        ("BMA_Property/BMA_Property2566", 7, "bma_public_way_layer7.geojson", 500, 0.25),
    ]
    summary = {}
    for svc, lid, fname, chunk, delay in targets:
        summary[fname] = fetch_layer(svc, lid, fname, chunk_size=chunk, sleep_s=delay)
    (DATA_DIR / "fetch_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("ALL DONE:", json.dumps(summary, indent=2), flush=True)


if __name__ == "__main__":
    main()
