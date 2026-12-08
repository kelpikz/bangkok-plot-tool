import sys,json,urllib.request,urllib.parse
sys.stdout.reconfigure(encoding="utf-8")
base=sys.argv[1]
for q in sys.argv[2:]:
    url=base+"/api/3/action/package_search?"+urllib.parse.urlencode({"q":q,"rows":15})
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"zoning-research-probe/0.1"})
        d=json.load(urllib.request.urlopen(req,timeout=40))["result"]
        print("==",base,q,"count",d["count"])
        for p in d["results"]: print("  ",p["name"],"|",p["title"][:80],"|",p.get("organization",{}) and p["organization"].get("title"),"|",p.get("license_title"),"|",(p.get("metadata_modified") or "")[:10])
    except Exception as e: print("==",base,q,"ERR",e)
