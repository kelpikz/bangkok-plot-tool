"""Fetch Wikipedia List of tallest buildings in Bangkok and filter near Silom and Bang Na."""

import json
import re
import sys
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\_catalogs\wiki_tallest_bangkok.json")
OUT.parent.mkdir(parents=True, exist_ok=True)

url = "https://en.wikipedia.org/w/api.php"
params = {
    "action": "parse",
    "page": "List_of_tallest_buildings_in_Bangkok",
    "prop": "text",
    "format": "json",
}
r = requests.get(url, params=params, headers={"User-Agent": "bangkok-building-heights-probe/1.0"}, timeout=30)
print("Wikipedia API status:", r.status_code)
html = r.json()["parse"]["text"]["*"]

# Extract rows from wikitable
tables = re.findall(r'<table[^>]*class="[^"]*wikitable[^"]*"[^>]*>(.*?)</table>', html, re.S)
print(f"Found {len(tables)} wikitables")

records = []
for ti, tbl in enumerate(tables):
    rows = re.findall(r'<tr[^>]*>(.*?)</tr>', tbl, re.S)
    headers = [re.sub(r'<[^>]+>', '', h).strip() for h in re.findall(r'<th[^>]*>(.*?)</th>', rows[0], re.S)] if rows else []
    if not any("height" in h.lower() or "name" in h.lower() or "building" in h.lower() for h in headers):
        continue
    print(f"Table {ti} headers:", headers)
    for row in rows[1:]:
        cells = re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)
        clean = [re.sub(r'\[[^\]]*\]', '', re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', c))).strip() for c in cells]
        links = re.findall(r'href="/wiki/([^"#]+)"', row)
        if clean:
            records.append({"table": ti, "cells": clean, "links": links})

OUT.write_text(json.dumps(records, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"Saved {len(records)} rows")
for rec in records[:60]:
    txt = " | ".join(rec["cells"])
    if any(k in txt.lower() for k in [
        "silom", "sathorn", "sathon", "bang na", "bangna", "naradhiwas", "mahanakhon",
        "empire", "state tower", "baiyoke", "bangkok bank", "jewelry", "met",
        "united center", "supalai", "66 tower", "whizdom", "banyan", "q.house", "lumpini"
    ]):
        print("  MATCH:", txt)
