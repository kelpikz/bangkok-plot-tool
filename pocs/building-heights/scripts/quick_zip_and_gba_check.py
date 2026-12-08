"""Quickly inspect GHS-OBAT ZIP central directory via curl.exe and check GHS-BUILT-H & GBA Parquet metadata."""

import struct
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

def curl_range(url, start, end):
    return subprocess.check_output(
        ["curl.exe", "-fsSL", "--max-time", "20", "-r", f"{start}-{end}", url]
    )

def curl_head_size(url):
    out = subprocess.check_output(["curl.exe", "-fsSIL", "--max-time", "15", url]).decode("latin1")
    for line in reversed(out.splitlines()):
        if line.lower().startswith("content-length:"):
            return int(line.split(":", 1)[1].strip())
    return None

for label, url in [
    ("GHS-OBAT CSV THA", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"),
    ("GHS-OBAT GPKG THA", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/V1-0/GHS_OBAT_GPKG_THA_E2020_R2024A_V1_0.zip"),
]:
    print(f"=== {label} ===")
    try:
        sz = curl_head_size(url)
        print("  size:", sz)
        tail = curl_range(url, max(0, sz - 65536), sz - 1)
        idx = tail.rfind(b"PK\x05\x06")
        if idx >= 0:
            cd_sz, cd_off = struct.unpack("<II", tail[idx + 12 : idx + 20])
            print(f"  CD offset={cd_off}, size={cd_sz}")
            if cd_sz < 500_000 and cd_off != 0xFFFFFFFF:
                cd = curl_range(url, cd_off, cd_off + cd_sz - 1)
                pos = 0
                while pos + 46 <= len(cd):
                    if cd[pos:pos+4] != b"PK\x01\x02":
                        break
                    method = struct.unpack("<H", cd[pos+10:pos+12])[0]
                    csz, usz = struct.unpack("<II", cd[pos+20:pos+28])
                    fnl, exl, cml = struct.unpack("<HHH", cd[pos+28:pos+34])
                    off = struct.unpack("<I", cd[pos+42:pos+46])[0]
                    fn = cd[pos+46:pos+46+fnl].decode("utf-8", errors="replace")
                    print(f"   {fn} | comp={csz/1e6:.2f} MB | uncomp={usz/1e6:.2f} MB | method={method} | off={off}")
                    pos += 46 + fnl + exl + cml
            else:
                print("  Zip64 or huge CD")
    except Exception as e:
        print("  ERR:", e)

print("\n=== GBA Parquet HEAD & tail ===")
for u in [
    "https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet",
    "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet",
]:
    try:
        sz = curl_head_size(u)
        print(" ", u, "size=", sz)
        tail = curl_range(u, sz - 8, sz - 1)
        flen = struct.unpack("<I", tail[:4])[0]
        print("  Parquet magic:", tail[4:], "footer_len:", flen)
        break
    except Exception as e:
        print(" ", u, "ERR:", e)
