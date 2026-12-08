"""Check exact GHS-BUILT-H Bangkok tile size/URL and BKK_BHE mybuilding_height.gpkg size (HEAD/HTML only)."""

import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 bangkok-probe/1.0"

print("=== GHS-BUILT-H R2023A 4326_3ss tiles ===")
for prod in ["GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_4326_3ss", "GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss"]:
    turl = f"https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/{prod}/V1-0/tiles/"
    r = s.get(turl, timeout=25)
    print(prod, "->", r.status_code)
    if r.status_code == 200:
        # JRC 3ss tiles follow R2_C29 etc or R7_C29? Parse lat/lon or list matching R7/R8 C29/R8
        links = re.findall(r'href="([^"]+\.zip)"', r.text)
        print(f"  total tile zips: {len(links)}, first 5: {links[:5]}")
        # Also check R8 / R7 C29 / C28 etc
        cand = [x for x in links if any(k in x for k in ["R7_C29", "R8_C29", "R8_C28", "R7_C28", "N10_E100", "N20_E100", "E100"])]
        print(f"  SE Asia candidates: {cand}")
        # Also get HTML row sizes
        rows = re.findall(r'href="([^"]+\.zip)"[^>]*>[^<]+</a>\s+\S+\s+\S+\s+(\S+)', r.text)
        for nm, sz in rows:
            if nm in cand:
                print(f"    {nm}: {sz}")

print("\n=== BKK_BHE Google Drive confirm download headers ===")
u = "https://drive.usercontent.google.com/download?id=1HRTZ9KrcMgaasNsJiVqbTN0swLkGyyt4&export=download&confirm=t&uuid=4b4c9771-6b62-47b9-b71c-ae187478c97f"
r = s.get(u, stream=True, timeout=25)
print("Status:", r.status_code, "Content-Type:", r.headers.get("Content-Type"), "Content-Length:", r.headers.get("Content-Length"), "CD:", r.headers.get("Content-Disposition"))
r.close()
