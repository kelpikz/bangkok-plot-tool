import sys,json,urllib.request
sys.stdout.reconfigure(encoding="utf-8")
for i in sys.argv[1:]:
    print("#####",i)
    for suffix in ("", "/data"):
        try:
            raw=urllib.request.urlopen(f"https://www.arcgis.com/sharing/rest/content/items/{i}{suffix}?f=json",timeout=40).read().decode("utf-8")
            d=json.loads(raw)
            if suffix=="":
                for k in ("title","owner","type","created","modified","description","snippet","licenseInfo","accessInformation","tags","extent","spatialReference","url","size","numViews","culture"):
                    v=d.get(k)
                    if v: print(k,":",str(v)[:700])
            else:
                print("DATA:",json.dumps(d,ensure_ascii=False)[:2500])
        except Exception as e: print(suffix,"ERR",e)
