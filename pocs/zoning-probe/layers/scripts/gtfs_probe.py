"""Inspect OTP Namtang GTFS: agencies, rail routes, stops in BMA bbox. Usage: gtfs_probe.py <zip> <outdir>"""
import csv, io, sys, zipfile, collections
sys.stdout.reconfigure(encoding="utf-8")
z = zipfile.ZipFile(sys.argv[1]); out = sys.argv[2]
def rd(n): return list(csv.DictReader(io.TextIOWrapper(z.open(n), encoding="utf-8-sig")))
print({i.filename: i.file_size for i in z.infolist()})
ag = rd("agency.txt"); print(len(ag), "agencies")
for a in ag[:80]: print(" ", a.get("agency_id"), a.get("agency_name"))
routes = rd("routes.txt"); print(len(routes), "routes", collections.Counter(r["route_type"] for r in routes))
rail = [r for r in routes if r["route_type"] in ("0", "1", "2", "12")]
print("rail routes", [(r["agency_id"], r["route_short_name"], r["route_long_name"], r["route_type"]) for r in rail][:60])
stops = rd("stops.txt"); print(len(stops), "stops", list(stops[0].keys()))
W, S, E, N = 100.3279, 13.4939, 100.9385, 13.9551
bk = [s for s in stops if s["stop_lat"] and W <= float(s["stop_lon"]) <= E and S <= float(s["stop_lat"]) <= N]
print("stops in BMA bbox", len(bk))
rail_ids = {r["route_id"] for r in rail}
trips = [t for t in rd("trips.txt") if t["route_id"] in rail_ids]; tids = {t["trip_id"] for t in trips}; t2r = {t["trip_id"]: t["route_id"] for t in trips}
sid = collections.defaultdict(set)
with z.open("stop_times.txt") as f:
    for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
        if row["trip_id"] in tids: sid[row["stop_id"]].add(t2r[row["trip_id"]])
rname = {r["route_id"]: (r["agency_id"], r["route_short_name"] or r["route_long_name"]) for r in rail}
sm = {s["stop_id"]: s for s in stops}
rows = []
for k, rs in sid.items():
    s = sm.get(k)
    if s and W <= float(s["stop_lon"]) <= E and S <= float(s["stop_lat"]) <= N:
        rows.append([k, s["stop_name"], s["stop_lat"], s["stop_lon"], ";".join(sorted({"%s:%s" % rname[r] for r in rs}))])
print("rail stops in BMA bbox", len(rows))
with open(out + "/namtang_rail_stops_bma.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["stop_id", "stop_name", "lat", "lon", "routes(agency:name)"]); w.writerows(rows)
print(collections.Counter(r[4].split(":")[0] for r in rows).most_common(10))
