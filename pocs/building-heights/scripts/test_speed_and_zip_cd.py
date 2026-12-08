"""Test actual download speed with requests vs range read and inspect GHS-OBAT ZIP directory via HTTP Range."""

import struct
import sys
import time
import zipfile
import io
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

URLS = [
    ("MS quadkey 132203310", "https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203310/part-00000-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz"),
    ("GHS-OBAT THA CSV zip", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"),
    ("3D-GloBFP 2089 zip", "https://ndownloader.figshare.com/files/54098081"),
    ("Google 2.5D Silom COG", "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif"),
]

s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 bangkok-probe/1.0"

for name, u in URLS:
    t0 = time.perf_counter()
    try:
        r = s.get(u, headers={"Range": "bytes=0-1048575"}, timeout=15, allow_redirects=True)
        dt = time.perf_counter() - t0
        print(f"{name:24s}: status={r.status_code}, bytes={len(r.content):7d}, time={dt:.2f}s ({len(r.content)/1024/dt:.0f} KB/s), Content-Range={r.headers.get('Content-Range')}")
    except Exception as e:
        print(f"{name:24s}: ERR {e}")

# Try reading End of Central Directory of GHS-OBAT CSV zip via Range request!
obat_url = URLS[1][1]
rh = s.head(obat_url, timeout=15)
sz = int(rh.headers["Content-Length"])
print(f"\nGHS-OBAT zip size={sz}, Accept-Ranges={rh.headers.get('Accept-Ranges')}")
tail = s.get(obat_url, headers={"Range": f"bytes={sz-65536}-{sz-1}"}, timeout=20).content
eocd_idx = tail.rfind(b"PK\x05\x06")
if eocd_idx >= 0:
    cd_size, cd_offset = struct.unpack("<II", tail[eocd_idx + 12 : eocd_idx + 20])
    print(f"ZIP CD offset={cd_offset}, size={cd_size}")
    cd_bytes = s.get(obat_url, headers={"Range": f"bytes={cd_offset}-{cd_offset+cd_size-1}"}, timeout=20).content
    # Parse CD entries
    pos = 0
    while pos < len(cd_bytes):
        if cd_bytes[pos:pos+4] != b"PK\x01\x02":
            break
        comp_method, _, _, _, _, comp_sz, uncomp_sz, fn_len, ex_len, cm_len = struct.unpack("<HHHHHHHHHH", cd_bytes[pos+10:pos+30])
        # Wait: comp_sz and uncomp_sz are 4 bytes each! Fix struct unpack:
        comp_method = struct.unpack("<H", cd_bytes[pos+10:pos+12])[0]
        comp_sz, uncomp_sz = struct.unpack("<II", cd_bytes[pos+20:pos+28])
        fn_len, ex_len, cm_len = struct.unpack("<HHH", cd_bytes[pos+28:pos+34])
        local_off = struct.unpack("<I", cd_bytes[pos+42:pos+46])[0]
        fname = cd_bytes[pos+46:pos+46+fn_len].decode("utf-8", errors="replace")
        print(f"  Entry: {fname} | comp={comp_sz/1e6:.2f} MB | uncomp={uncomp_sz/1e6:.2f} MB | method={comp_method} | offset={local_off}")
        pos += 46 + fn_len + ex_len + cm_len
