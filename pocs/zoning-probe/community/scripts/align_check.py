"""Distance from zone-boundary vertices to OSM major road centrelines (metres, UTM 47N)."""
import sys,json,statistics as st
from shapely.geometry import shape,LineString,Point
from shapely.ops import unary_union
from shapely import STRtree
from pyproj import Transformer
sys.stdout.reconfigure(encoding="utf-8")
zfile,osmfile=sys.argv[1],sys.argv[2]
T=Transformer.from_crs(4326,32647,always_xy=True)
def proj(coords): return [T.transform(x,y) for x,y in coords]
osm=json.load(open(osmfile,encoding="utf-8"))
roads={}
for w in osm["elements"]:
    if w["type"]!="way": continue
    n=w["tags"].get("name:en") or w["tags"].get("name") or "?"
    ls=LineString(proj([(p["lon"],p["lat"]) for p in w["geometry"]]))
    roads.setdefault(n,[]).append((w["tags"].get("highway"),ls))
allr=[(n,h,l) for n,v in roads.items() for h,l in v]
tree=STRtree([l for _,_,l in allr])
fc=json.load(open(zfile,encoding="utf-8"))
verts=[]
for ft in fc["features"]:
    g=shape(ft["geometry"])
    polys=[g] if g.geom_type=="Polygon" else list(g.geoms)
    for p in polys:
        for ring in [p.exterior,*p.interiors]:
            pts=proj(list(ring.coords))
            for pt in pts: verts.append(pt)
print("zone vertices",len(verts))
near=[]
for x,y in verts:
    pt=Point(x,y)
    i=tree.nearest(pt)
    d=pt.distance(allr[i][2])
    near.append((d,allr[i][0],allr[i][1]))
for thr in (10,25,60):
    sel=[d for d,_,_ in near if d<=thr]
    print(f"vertices within {thr} m of an OSM trunk/primary/secondary/tertiary line: {len(sel)}")
sel=[(d,n) for d,n,_ in near if d<=60]
print("distance stats (<=60 m): median %.1f, mean %.1f, p25 %.1f, p75 %.1f"%(st.median(d for d,_ in sel),st.mean(d for d,_ in sel),*st.quantiles([d for d,_ in sel],n=4)[::2]))
import collections
by=collections.defaultdict(list)
for d,n in sel: by[n].append(d)
for n,v in sorted(by.items(),key=lambda kv:-len(kv[1]))[:8]:
    print(f"  {n}: n={len(v)} median={st.median(v):.1f} m min={min(v):.1f} max={max(v):.1f}")
# boundary-segment test: sample points along zone boundaries, distance to Rama IV / Sukhumvit
for key in ("Rama IV Road","Sukhumvit Road","Phetchaburi Road","Ratchadaphisek Road"):
    if key not in roads: continue
    rl=unary_union([l for _,l in roads[key]])
    ds=[]
    for ft in fc["features"]:
        g=shape(ft["geometry"])
        for p in ([g] if g.geom_type=="Polygon" else g.geoms):
            b=LineString(proj(list(p.exterior.coords)))
            for k in range(0,int(b.length),5):
                pt=b.interpolate(k)
                d=pt.distance(rl)
                if d<=40: ds.append(d)
    if ds: print(f"boundary samples (5 m step) within 40 m of {key}: n={len(ds)}, median {st.median(ds):.1f} m, p10 {st.quantiles(ds,n=10)[0]:.1f}, p90 {st.quantiles(ds,n=10)[-1]:.1f}")
