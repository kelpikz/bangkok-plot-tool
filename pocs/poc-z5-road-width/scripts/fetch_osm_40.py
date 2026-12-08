"""Politely fetch OSM highway ways near each of the 40 benchmark segments via OSM API v0.6 map.json.

Run: python -I fetch_osm_40.py
"""
from __future__ import annotations

import json
import pathlib
import ssl
import sys
import time
import urllib.request

import certifi

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SSL_CTX = ssl.create_default_context(cafile=certifi.where())
HEADERS = {"User-Agent": "poc-z5-road-width/0.1 (research)"}


def fetch_bbox(w: float, s: float, e: float, n: float) -> dict:
    url = f"https://api.openstreetmap.org/api/0.6/map.json?bbox={w:.6f},{s:.6f},{e:.6f},{n:.6f}"
    last_err = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30, context=SSL_CTX) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed {url}: {last_err}")


def main() -> None:
    out_path = DATA_DIR / "osm_40_raw.json"
    bench = json.loads((DATA_DIR / "road_40_benchmark.json").read_text(encoding="utf-8"))
    segs = bench["segments"]

    if out_path.exists():
        existing = json.loads(out_path.read_text(encoding="utf-8"))
        if len(existing.get("segments", {})) == len(segs):
            print(f"Reusing cached {out_path} ({len(segs)} segments)")
            return

    per_seg = {}
    t0 = time.time()
    for idx, s in enumerate(segs, 1):
        t50 = next((t for t in s["transects"] if t["frac"] == 0.5), None)
        lat = t50["lat"] if t50 else s["mid_lat"]
        lon = t50["lon"] if t50 else s["mid_lon"]
        d = 0.00055  # ~60m half-box
        raw = fetch_bbox(lon - d, lat - d, lon + d, lat + d)
        els = raw.get("elements", [])
        nodes = {el["id"]: (el["lon"], el["lat"]) for el in els if el.get("type") == "node"}
        ways = []
        for el in els:
            if el.get("type") == "way" and "highway" in (el.get("tags") or {}):
                coords = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
                if len(coords) >= 2:
                    ways.append({
                        "id": el["id"],
                        "tags": el["tags"],
                        "coords": coords,
                    })
        key = f"{s['layer']}:{s['objectid']}"
        per_seg[key] = {
            "label": s["label"],
            "lat": lat,
            "lon": lon,
            "ways": ways,
        }
        if idx % 10 == 0 or idx == len(segs):
            print(f"Fetched {idx}/{len(segs)} ({time.time() - t0:.1f}s), last={s['label']} ways={len(ways)}", flush=True)
        time.sleep(0.25)

    out_path.write_text(json.dumps({"segments": per_seg}, ensure_ascii=False), encoding="utf-8")
    print(f"Saved OSM ways for {len(per_seg)} segments in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
