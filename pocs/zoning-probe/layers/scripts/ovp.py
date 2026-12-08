"""Tiny Overpass helper: retries across mirrors, saves raw response."""
import json, sys, time
from pathlib import Path
import requests
MIRRORS = ["https://lz4.overpass-api.de/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
def run(q, save=None, timeout=300):
    last = None
    for attempt in range(2):
        for m in MIRRORS:
            try:
                r = requests.post(m, data={"data": q}, timeout=timeout, headers={"User-Agent": "zoning-probe/0.1"})
                if r.status_code == 200 and r.text.lstrip().startswith("{"):
                    if save: Path(save).write_text(r.text, encoding="utf-8")
                    return r.json(), m
                last = (m, r.status_code, r.text[:120])
            except Exception as e:
                last = (m, repr(e)[:150])
            time.sleep(2)
    raise RuntimeError(last)
