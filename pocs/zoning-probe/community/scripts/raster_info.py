import sys,math
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
from pyproj import Transformer
# coefficients from newkns media layer d89e41cd... (a,b,c,d,e,f): x = a*px + b*py + c ; y = d*px + e*py + f (web mercator)
a,b,c=16.278373475464523,2.0467006825821435e-08,11164490.105845721
d,e,f=-2.83728331384925e-10,-16.165230730191862,1576881.350917527
T=Transformer.from_crs(3857,4326,always_xy=True)
for name,(px,py) in {"top-left":(0,0),"top-right":(5617,0),"bottom-left":(0,3973),"bottom-right":(5617,3973)}.items():
    x=a*px+b*py+c; y=d*px+e*py+f
    print(name,T.transform(x,y))
lat=13.75
print("web-mercator px size m:",a,-e,"-> ground m/px at lat",lat,":",a*math.cos(math.radians(lat)),-e*math.cos(math.radians(lat)))
im=Image.open(sys.argv[1]); print(im.size,im.mode)
im.thumbnail((1400,1000)); im.save(sys.argv[2])
