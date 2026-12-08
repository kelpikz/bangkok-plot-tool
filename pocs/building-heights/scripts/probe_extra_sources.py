"""Quickly inspect candidate 6 extra sources: BKK_BHE, GISTDA, GHS-BUILT-H, and JRC OBAT landing page."""

import json
import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. lookmeebbear/BKK_BHE GitHub repo ===")
try:
    r = s.get("https://api.github.com/repos/lookmeebbear/BKK_BHE", timeout=20)
    print("Repo status:", r.status_code)
    if r.status_code == 200:
        d = r.json()
        print("Description:", d.get("description"), "| License:", d.get("license"), "| Updated:", d.get("updated_at"))
        branch = d.get("default_branch", "main")
        rt = s.get(f"https://api.github.com/repos/lookmeebbear/BKK_BHE/git/trees/{branch}?recursive=1", timeout=20)
        print("Tree:", [x["path"] for x in rt.json().get("tree", [])])
        rr = s.get(f"https://raw.githubusercontent.com/lookmeebbear/BKK_BHE/{branch}/README.md", timeout=20)
        print("README:\n", rr.text[:2500])
except Exception as e:
    print("BKK_BHE ERR:", e)

print("\n=== 2. GISTDA Open Data & 3D portal ===")
for u in [
    "https://opendata.gistda.or.th/api/3/action/package_show?id=gistda-3d-3d-tiles",
    "https://opendata.gistda.or.th/dataset/gistda-3d-3d-tiles",
    "https://3d.gistda.or.th",
]:
    try:
        r = s.get(u, timeout=20)
        print(u, "->", r.status_code, len(r.text))
        print(r.text[:1500])
    except Exception as e:
        print(u, "ERR:", e)

print("\n=== 3. JRC OBAT HTML landing page ===")
try:
    r = s.get("https://data.jrc.ec.europa.eu/dataset/f41a22f1-5741-4c41-86eb-6384654f6927", timeout=30)
    print("JRC landing status:", r.status_code)
    links = re.findall(r'href="(https?://[^"]+)"', r.text)
    for l in sorted(set(links)):
        if any(k in l.lower() for k in ["obat", "ghsl", "jeodpp", "download", "licence", "license", "doi", "copernicus"]):
            print("  LINK:", l)
except Exception as e:
    print("JRC landing ERR:", e)

print("\n=== 4. GHS-BUILT-H R2023A page ===")
try:
    r = s.get("https://human-settlement.emergency.copernicus.eu/ghs_buH2023.php", timeout=20)
    print("GHS-BUILT-H page:", r.status_code)
    for l in sorted(set(re.findall(r'href="([^"]+)"', r.text))):
        if any(k in l.lower() for k in ["built", "jeodpp", "download", "r2023", "r2025"]):
            print("  LINK:", l)
except Exception as e:
    print("GHS-BUILT-H ERR:", e)
