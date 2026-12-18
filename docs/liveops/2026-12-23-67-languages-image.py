"""RiddleVerse LiveOps image 1920x1080, no text. Usage: python3 this.py out.png"""
import sys
from PIL import Image, ImageDraw, ImageFilter
import random, math
W,H=1920,1080; random.seed(67)
bg=Image.new("RGB",(W,H))
px=bg.load()
c1=(92,52,196); c2=(160,118,245)
for y in range(H):
    for x in range(0,W):
        t=(x/W*0.6+y/H*0.4)
        px[x,y]=tuple(int(c1[i]+(c2[i]-c1[i])*t) for i in range(3))
# soft glow
glow=Image.new("L",(W,H),0); g=ImageDraw.Draw(glow)
g.ellipse((W*0.55,H*0.05,W*1.05,H*0.95),fill=120); glow=glow.filter(ImageFilter.GaussianBlur(160))
bg=Image.composite(Image.new("RGB",(W,H),(255,214,120)),bg,glow.point(lambda v:int(v*0.5)))
layer=Image.new("RGBA",(W,H),(0,0,0,0)); d=ImageDraw.Draw(layer)
palette=[(255,255,255),(255,214,102),(56,161,105),(255,107,107),(230,255,250),(255,176,32)]
size=110; gap=18; ox,oy=150,120
for r in range(7):
    for c in range(14):
        x=ox+c*(size+gap)-r*20; y=oy+r*(size+gap)
        dist=math.hypot(c-9,r-3)
        if random.random()<0.18 or dist>8.5: continue
        col=random.choice(palette) if random.random()<0.45 else (255,255,255)
        a=int(max(40,235-dist*22))
        d.rounded_rectangle((x,y,x+size,y+size),radius=22,fill=col+(a,))
        if random.random()<0.25:
            m=size//2; d.ellipse((x+m-14,y+m-14,x+m+14,y+m+14),fill=(92,52,196,a))
# scattered floating tiles
for i in range(14):
    s=random.randint(30,70); x=random.randint(0,W); y=random.randint(0,H)
    d.rounded_rectangle((x,y,x+s,y+s),radius=s//5,fill=(255,255,255,random.randint(40,110)))
shadow=layer.split()[3].filter(ImageFilter.GaussianBlur(14)).point(lambda v:int(v*0.35))
bg.paste((40,20,100),(12,16),shadow)
bg.paste(layer,(0,0),layer)
bg.save(sys.argv[1])
