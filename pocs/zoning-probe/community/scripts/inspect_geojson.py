import sys,json,collections
sys.stdout.reconfigure(encoding="utf-8")
for f in sys.argv[1:]:
    d=json.load(open(f,encoding="utf-8"))
    fs=d.get("features",[])
    print("##",f,"features",len(fs),"crs",d.get("crs"),"top keys",[k for k in d if k!="features"])
    xs=[];ys=[]
    def walk(c):
        if isinstance(c[0],(int,float)): xs.append(c[0]);ys.append(c[1])
        else:
            for i in c: walk(i)
    for ft in fs:
        if ft.get("geometry"): walk(ft["geometry"]["coordinates"])
    print("bbox",min(xs),min(ys),max(xs),max(ys), "geom types",collections.Counter(ft["geometry"]["type"] for ft in fs if ft.get("geometry")))
    if fs:
        print("fields",list(fs[0]["properties"].keys()))
        for k in fs[0]["properties"]:
            vals=collections.Counter(str(ft["properties"].get(k)) for ft in fs)
            if len(vals)<=25: print("  ",k,dict(vals))
            else: print("  ",k,"n_unique",len(vals),"e.g.",list(vals)[:4])
