"""Fetch OpenStreetMap building and building:part data via Overpass for Silom, Bang Na, and external refs."""

import json
import sys
import time
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\osm")
OUT_DIR.mkdir(parents=True, exist_ok=True)

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://ovp.dresel.systems/api-as/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]

BOXES = {
    "silom": (13.718, 100.525, 13.728, 100.540),
    "bangna": (13.660, 100.600, 13.675, 100.615),
    "ref_state_tower": (13.720, 100.515, 13.7235, 100.519),
    "ref_baiyoke_ii": (13.7525, 100.5385, 13.7565, 100.5425),
    "ref_66_tower": (13.6805, 100.608, 13.6845, 100.612),
    "ref_jewelry_tc": (13.7215, 100.5185, 13.7245, 100.5215),
}


def query_overpass(label, s, w, n, e):
    out_file = OUT_DIR / f"{label}.json"
    if out_file.exists() and out_file.stat().st_size > 100:
        print(f"{label}: already cached ({out_file.stat().st_size} bytes)")
        return
    q = f"""[out:json][timeout:60];
(
  nwr["building"]({s},{w},{n},{e});
  nwr["building:part"]({s},{w},{n},{e});
);
out body geom;
"""
    for ep in ENDPOINTS:
        try:
            print(f"{label}: querying {ep} ...", flush=True)
            r = requests.post(
                ep,
                data={"data": q},
                headers={"User-Agent": "bangkok-building-heights-probe/1.0"},
                timeout=70,
            )
            if r.status_code == 200 and r.text.strip().startswith("{"):
                data = r.json()
                if "elements" in data:
                    out_file.write_bytes(r.content)
                    print(f"  OK: {len(data['elements'])} elements, {len(r.content)} bytes")
                    return
            print(f"  status={r.status_code}, len={len(r.text)}: {r.text[:200]}")
        except Exception as exc:
            print(f"  ERR {ep}: {exc}")
        time.sleep(1.5)
    raise RuntimeError(f"All Overpass endpoints failed for {label}")


if __name__ == "__main__":
    for label, (s, w, n, e) in BOXES.items():
        query_overpass(label, s, w, n, e)
        time.sleep(1.0)
