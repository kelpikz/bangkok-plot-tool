import sys; sys.stdout.reconfigure(encoding="utf-8")
import sys,json,urllib.parse,urllib.request
qs=sys.argv[1:]
seen=set()
for q in qs:
    url="https://www.arcgis.com/sharing/rest/search?"+urllib.parse.urlencode({"q":q,"f":"json","num":30})
    d=json.load(urllib.request.urlopen(url,timeout=40))
    print("==",q,d.get("total"))
    for r in d.get("results",[]):
        if r["id"] in seen: continue
        seen.add(r["id"])
        print(r["id"],r["type"],r["owner"],"|",r["title"],"|",r.get("url"),"|",r.get("licenseInfo") and r["licenseInfo"][:60],"|",r.get("modified"))
