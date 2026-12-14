#!/usr/bin/env python3
"""Play Store feature graphic (1024x500) + 512 hi-res icon, both from the SAME V2 source as the launcher.
Honest: no device mockups, no fabricated features, no 'best/#1'. Emerald+gold Islamic style."""
import cairosvg, math, io, os
from PIL import Image, ImageDraw, ImageFont
EMER1="#124633"; EMER2="#0C3527"; EMER0="#0A2A20"; GOLD="#D9B463"; GOLD_L="#E7CD9A"; CREAM="#F4EFE4"
ROOT="/workspace/umrah-offline/interop"; A=os.path.join(ROOT,'assets'); OUT=os.path.join(ROOT,'store-capture','store-assets')
os.makedirs(OUT, exist_ok=True)
DEJAVU_B="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
DEJAVU="/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
AMIRI=os.path.join(A,'fonts','Amiri-Bold.ttf')

def starpts(cx,cy,r,inner=0.7654):
    p=[]
    for i in range(16):
        a=math.pi/8*i-math.pi/2; rr=r if i%2==0 else r*inner
        p.append(f"{cx+rr*math.cos(a):.1f},{cy+rr*math.sin(a):.1f}")
    return " ".join(p)

def girih_svg(w,h,color,op,cell=74):
    stars=""
    rows=int(h/cell)+2; cols=int(w/cell)+2
    for ry in range(rows):
        for cx in range(cols):
            x=cx*cell+(0 if ry%2==0 else cell/2); y=ry*cell
            stars+=f'<polygon points="{starpts(x,y,cell*0.46)}" fill="none" stroke="{color}" stroke-width="1"/>'
    return f'<g opacity="{op}">{stars}</g>'

def icon_png(size, badge=True):
    """Render the launcher composite (same source) to a PIL image with rounded corners."""
    # reuse the committed hi-res source svg
    src=open(os.path.join(A,'icon-src','icon_full.svg')).read() if badge else open(os.path.join(A,'icon-src','preview','..'),'r') if False else None
    svg=open(os.path.join(A,'icon-src','icon_full.svg')).read()
    png=cairosvg.svg2png(bytestring=svg.encode(), output_width=size, output_height=size)
    img=Image.open(io.BytesIO(png)).convert("RGBA")
    # rounded corners (squircle-ish)
    mask=Image.new("L",(size,size),0); d=ImageDraw.Draw(mask)
    d.rounded_rectangle([0,0,size-1,size-1], radius=int(size*0.22), fill=255)
    img.putalpha(mask)
    return img

# ---- 512 hi-res icon (square, NO rounding — Play applies its own mask; identical to launcher) ----
svg=open(os.path.join(A,'icon-src','icon_full.svg')).read()
cairosvg.svg2png(bytestring=svg.encode(), write_to=os.path.join(OUT,'play-icon-512.png'), output_width=512, output_height=512)

# ---- 1024x500 feature graphic ----
W,H=1024,500
bg_svg=(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}">'
        f'<defs><radialGradient id="g" cx="28%" cy="40%" r="90%">'
        f'<stop offset="0%" stop-color="{EMER1}"/><stop offset="70%" stop-color="{EMER2}"/><stop offset="100%" stop-color="{EMER0}"/></radialGradient></defs>'
        f'<rect width="{W}" height="{H}" fill="url(#g)"/>'
        f'{girih_svg(W,H,GOLD_L,0.05)}'
        f'<rect x="0" y="{H-6}" width="{W}" height="6" fill="{GOLD}"/>'
        f'</svg>')
base=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=bg_svg.encode(), output_width=W, output_height=H))).convert("RGBA")

# icon on the left
isz=280
icon=icon_png(isz, badge=True)
iy=(H-isz)//2
# subtle gold ring behind icon
ring=Image.new("RGBA",(W,H),(0,0,0,0)); rd=ImageDraw.Draw(ring)
cx0=70+isz//2; cy0=iy+isz//2
rd.ellipse([cx0-isz//2-14,cy0-isz//2-14,cx0+isz//2+14,cy0+isz//2+14], outline=(217,180,99,120), width=3)
base=Image.alpha_composite(base, ring)
base.alpha_composite(icon,(70,iy))

d=ImageDraw.Draw(base)
tx=70+isz+48
title_f=ImageFont.truetype(DEJAVU_B,56)
sub_f=ImageFont.truetype(DEJAVU,25)
tag_f=ImageFont.truetype(DEJAVU,27)
ar_f=ImageFont.truetype(AMIRI,40)

# App name (two lines to fit), white
d.text((tx,122),"Hajj & Umrah", font=title_f, fill=CREAM)
d.text((tx,184),"Offline Chat", font=title_f, fill=CREAM)
# gold divider
d.line([(tx,262),(tx+420,262)], fill=GOLD, width=3)
# honest tagline
d.text((tx,284),"Chat with your group without internet", font=tag_f, fill=GOLD_L)
# small honest sub-line
d.text((tx,330),"Bluetooth mesh  •  SOS alerts  •  no SIM needed", font=sub_f, fill=(206,224,214,255))
# Arabic greeting bottom-right (Amiri), decorative
ar="الحج والعمرة"
abox=d.textbbox((0,0),ar,font=ar_f)
d.text((W-70-(abox[2]-abox[0]), H-70-(abox[3]-abox[1])), ar, font=ar_f, fill=(217,180,99,150))

base.convert("RGB").save(os.path.join(OUT,'feature-graphic-1024x500.png'),"PNG")
print("wrote", os.listdir(OUT))
