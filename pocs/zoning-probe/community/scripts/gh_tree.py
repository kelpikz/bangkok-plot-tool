import sys,json,subprocess,re
sys.stdout.reconfigure(encoding="utf-8")
for repo in sys.argv[1:]:
    p=subprocess.run(["gh","api",f"repos/{repo}/git/trees/HEAD?recursive=1"],capture_output=True,text=True,encoding="utf-8")
    try: d=json.loads(p.stdout)
    except: print(repo,"ERR",p.stderr[:150]); continue
    geo=[(t["path"],t.get("size")) for t in d.get("tree",[]) if re.search(r"\.(geojson|json|shp|gpkg|pmtiles|mbtiles|kml|zip|csv|topojson|fgb|parquet)$",t["path"],re.I) and not re.search(r"package|tsconfig|node_modules|lock",t["path"])]
    print("##",repo,"files:",len(d.get("tree",[])),"truncated:",d.get("truncated"))
    for g in geo[:40]: print("   ",g)
