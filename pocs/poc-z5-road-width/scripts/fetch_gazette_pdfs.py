"""Fetch selected Royal Gazette PDFs linked from BMA BMAGI_Planing layer 2.

Run: python -I fetch_gazette_pdfs.py
"""
from __future__ import annotations

import json
import pathlib
import ssl
import sys
import time
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PDF_DIR = DATA_DIR / "gazette"

# Groups covering inner Rattanakosin (1.1), outer Rattanakosin (1.2),
# Thonburi opposite Rattanakosin (1.3 + amendment), and central Bangkok (1.5, 2.1, 2.2, 2.6, 2.8)
TARGET_CODES = ["1.1", "1.2", "1.3", "1.5", "2.1", "2.2", "2.6", "2.8"]

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
}


def download(url: str, dest: pathlib.Path) -> dict:
    url = url.strip()
    if dest.exists() and dest.stat().st_size > 1000:
        with dest.open("rb") as f:
            if f.read(4) == b"%PDF":
                return {"url": url, "file": dest.name, "bytes": dest.stat().st_size, "cached": True}

    ctx = ssl.create_default_context()
    last_err = None
    for try_url in [url, url.replace("http://", "https://")]:
        try:
            req = urllib.request.Request(try_url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=60, context=ctx) as resp:
                data = resp.read()
                if data[:4] != b"%PDF":
                    raise RuntimeError(f"Non-PDF header {data[:40]!r} from {resp.geturl()}")
                dest.write_bytes(data)
                return {
                    "url": try_url,
                    "final_url": resp.geturl(),
                    "file": dest.name,
                    "bytes": len(data),
                    "cached": False,
                }
        except Exception as exc:
            last_err = exc
            time.sleep(0.5)
    return {"url": url, "file": dest.name, "error": str(last_err)}


def main() -> None:
    PDF_DIR.mkdir(parents=True, exist_ok=True)
    gj = json.loads((DATA_DIR / "bmagi_ordinance_zones.geojson").read_text(encoding="utf-8"))
    by_code: dict[str, dict] = {}
    for feat in gj["features"]:
        p = feat["properties"]
        c = p.get("BD_CODE")
        if c in TARGET_CODES and c not in by_code:
            by_code[c] = p

    manifest = []
    for c in TARGET_CODES:
        p = by_code.get(c)
        if not p:
            continue
        for k in ("BD_URL1", "BD_URL2", "BD_URL3"):
            u = (p.get(k) or "").strip()
            if not u:
                continue
            slug = f"{c.replace('.', '_')}_{k.lower()}.pdf"
            res = download(u, PDF_DIR / slug)
            res["code"] = c
            res["field"] = k
            res["shortname"] = p.get("BD_SHORTNAME")
            manifest.append(res)
            print(res, flush=True)
            time.sleep(0.4)

    (PDF_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
