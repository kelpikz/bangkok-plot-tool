"""Run the small keyless benchmarks and preserve the HTTP responses."""

import json
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "data"
BMA = "100.3279,13.4939,100.9385,13.9551"
OSM_BBOX = "13.4939,100.3279,13.9551,100.9385"
AGENT = "bkk-map-research/0.1"
QUERIES = ("Siam Paragon", "สยามพารากอน", "Wat Arun", "วัดอรุณ", "Silom Road", "MahaNakhon")

OVERPASS = f"""[out:json][timeout:120][bbox:{OSM_BBOX}];
nwr[building]->.buildings;
.buildings out count;
nwr.buildings[height]; out count;
nwr.buildings["building:levels"]; out count;
nw[name][~"^(amenity|shop|tourism|office)$"~".*"]->.pois;
.pois out count;
nw.pois["name:en"]; out count;
"""

OVERPASS_INDEXED = f"""[out:json][timeout:120][bbox:{OSM_BBOX}];
nwr[building]; out count;
nwr[building][height]; out count;
nwr[building]["building:levels"]; out count;
(
  nwr[amenity][name];
  nwr[shop][name];
  nwr[tourism][name];
  nwr[office][name];
)->.pois;
.pois out count;
nwr.pois["name:en"]; out count;
"""

OVERPASS_POIS = f"""[out:json][timeout:120];
(
  nwr[amenity]({OSM_BBOX});
  nwr[shop]({OSM_BBOX});
  nwr[tourism]({OSM_BBOX});
  nwr[office]({OSM_BBOX});
)->.pois;
nwr.pois[name]->.named;
.named out count;
nwr.named["name:en"]; out count;
"""


def fetch(label, url, *, params=None, post=None, method=None, timeout=25):
    folder = DATA / label
    folder.mkdir(parents=True, exist_ok=True)
    if params:
        url = f"{url}?{urlencode(params)}"
    request = Request(url, post, {"User-Agent": AGENT}, method=method)
    start = time.monotonic()
    result = {"url": url, "method": request.get_method()}
    if post:
        result["post"] = post.decode()
    try:
        try:
            response = urlopen(request, timeout=timeout)
        except HTTPError as error:
            response = error
        with response:
            body = response.read(1_000_000)
            result.update(status=response.status, response_url=response.url,
                          headers=dict(response.headers.items()), bytes=len(body))
            if body:
                (folder / "response.txt").write_bytes(body)
    except (URLError, OSError) as error:
        result["error"] = str(error)
    result["seconds"] = round(time.monotonic() - start, 3)
    (folder / "request.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(label, result.get("status", result.get("error")), result["seconds"], flush=True)


def geocode(service):
    for index, query in enumerate(QUERIES, 1):
        if service == "photon":
            url = "https://photon.komoot.io/api"
            params = dict(q=query, bbox=BMA, limit=1)
        else:
            url = "https://nominatim.openstreetmap.org/search"
            west, south, east, north = BMA.split(",")
            params = dict(q=query, viewbox=f"{west},{north},{east},{south}", bounded=1,
                          format="jsonv2", limit=1, **{"accept-language": "en"})
        fetch(f"geocoders/{service}/{index:02}", url, params=params)
        time.sleep(1.1)


def curl_overpass(url, variant):
    folder = DATA / "overpass" / Request(url).host
    queries = {None: OVERPASS, "--indexed": OVERPASS_INDEXED, "--pois": OVERPASS_POIS}
    if variant:
        folder /= variant.removeprefix("--")
    folder.mkdir(parents=True, exist_ok=True)
    source = folder / "query.overpassql"
    source.write_text(queries[variant], encoding="utf-8")
    command = ["curl.exe", "--silent", "--show-error", "--max-time", "140",
               "--user-agent", AGENT, "--get", "--data-urlencode", f"data@{source}",
               "--output", str(folder / "response.txt"), "--write-out", "%{json}", url]
    result = subprocess.run(command, capture_output=True, encoding="utf-8")
    details = dict(command=command, exit_code=result.returncode, stderr=result.stderr)
    if result.stdout:
        details.update(json.loads(result.stdout))
    (folder / "curl.json").write_text(json.dumps(details, indent=2), encoding="utf-8")
    print(details.get("response_code"), details.get("time_total"), result.stderr, flush=True)


if __name__ == "__main__":
    task = sys.argv[1]
    if task in ("photon", "nominatim"):
        geocode(task)
    elif task == "geofabrik":
        fetch("geofabrik/thailand-head", "https://download.geofabrik.de/asia/thailand/thailand-latest.osm.pbf",
              method="HEAD")
    elif task == "overpass":
        url = sys.argv[2] if len(sys.argv) > 2 else "https://overpass-api.de/api/interpreter"
        curl_overpass(url, sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        raise SystemExit(f"Unknown task: {task}")
