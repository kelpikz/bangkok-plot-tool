"""Check GHS-OBAT CSV THA ZIP Central Directory (1 small range request) and GHS-BUILT-H R7/R8 C28/C29 sizes."""

import struct
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"

def curl_range(url, start, end):
    return subprocess.check_output(
        ["curl.exe", "-fsSL", "--http1.1", "-A", UA, "--max-time", "25", "-r", f"{start}-{end}", url]
    )

def curl_head_size(url):
    out = subprocess.check_output(
        ["curl.exe", "-fsSIL", "--http1.1", "-A", UA, "--max-time", "20", url]
    ).decode("latin1")
    for line in reversed(out.splitlines()):
        if line.lower().startswith("content-length:"):
            return int(line.split(":", 1)[1].strip())
    return None

url = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"
sz = curl_head_size(url)
print("GHS-OBAT CSV THA size:", sz)
tail = curl_range(url, max(0, sz - 65536), sz - 1)
idx = tail.rfind(b"PK\x05\x06")
if idx >= 0:
    cd_sz, cd_off = struct.unpack("<II", tail[idx + 12 : idx + 20])
    print(f"EOCD: cd_off={cd_off}, cd_sz={cd_sz}")
    if cd_off == 0xFFFFFFFF or cd_sz == 0xFFFFFFFF:
        idx64 = tail.rfind(b"PK\x06\x06")
        print("Zip64 EOCD idx:", idx64)
        if idx64 >= 0:
            cd_sz, cd_off = struct.unpack("<QQ", tail[idx64 + 40 : idx64 + 56])
            print(f"Zip64 cd_off={cd_off}, cd_sz={cd_sz}")
    cd = curl_range(url, cd_off, cd_off + min(cd_sz, 200000) - 1)
    pos = 0
    while pos + 46 <= len(cd):
        if cd[pos:pos+4] != b"PK\x01\x02":
            break
        method = struct.unpack("<H", cd[pos+10:pos+12])[0]
        csz, usz = struct.unpack("<II", cd[pos+20:pos+28])
        fnl, exl, cml = struct.unpack("<HHH", cd[pos+28:pos+34])
        fn = cd[pos+46:pos+46+fnl].decode("utf-8", errors="replace")
        print(f"  {fn} | comp={csz/1e6:.2f} MB | uncomp={usz/1e6:.2f} MB | method={method}")
        pos += 46 + fnl + exl + cml

print("\n=== GHS-BUILT-H AGBH tiles ===")
for tile in ["R7_C28", "R7_C29", "R8_C28", "R8_C29"]:
    tu = f"https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_4326_3ss/V1-0/tiles/GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_4326_3ss_V1_0_{tile}.zip"
    try:
        print(" ", tile, curl_head_size(tu))
    except Exception as e:
        print(" ", tile, "ERR:", e)
