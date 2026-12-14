#!/usr/bin/env python3
"""v11.4.1 (t261u/t260u): original, calm Islamic app icon rendered from ONE SVG source so the Play 512px
hi-res icon is pixel-for-pixel the same artwork as the launcher (the mismatch that got Tamweel rejected).
Motif: a minimal gold Kaaba cube under an 8-point star (rub el hizb), with three faint signal/mesh arcs —
the 'offline mesh' idea — on a deep emerald field. Two colours only: deep emerald + gold. No copyrighted art."""
import cairosvg, os

EMERALD = "#0F2E22"   # deep calm emerald field
EMERALD2 = "#113A2B"  # subtle radial lift
GOLD = "#D9B673"
GOLD_SOFT = "#E7CD9A"

def star_points(cx, cy, r, inner=0.7654):
    import math
    pts = []
    for i in range(16):
        a = math.pi/8*i - math.pi/2
        rr = r if i % 2 == 0 else r*inner
        pts.append(f"{cx+rr*math.cos(a):.2f},{cy+rr*math.sin(a):.2f}")
    return " ".join(pts)

def art(stroke, fill_cube, star_fill, arc, scale=1.0, cx=54, cy=58):
    """Foreground artwork centred at (cx,cy) in a 108 canvas, inside the adaptive safe zone."""
    s = star_points(cx, cy-20, 15)
    s2 = star_points(cx, cy-20, 9.3)
    # Kaaba cube (simple geometric, with kiswah band)
    cube = f'''
      <g stroke="{stroke}" stroke-width="2.6" stroke-linejoin="round" fill="{fill_cube}">
        <rect x="{cx-17}" y="{cy-2}" width="34" height="34" rx="2.5"/>
      </g>
      <line x1="{cx-17}" y1="{cy+8}" x2="{cx+17}" y2="{cy+8}" stroke="{stroke}" stroke-width="2.4"/>
      <line x1="{cx-5}" y1="{cy-2}" x2="{cx-5}" y2="{cy+32}" stroke="{arc}" stroke-width="1.4" opacity="0.7"/>
    '''
    # three faint signal arcs rising from the cube
    arcs = ""
    for i,(r,op) in enumerate([(26,0.55),(33,0.38),(40,0.24)]):
        arcs += f'<path d="M {cx-r*0.72:.1f} {cy+10-r*0.0:.1f} A {r} {r} 0 0 1 {cx+r*0.72:.1f} {cy+10:.1f}" fill="none" stroke="{arc}" stroke-width="2" opacity="{op}" stroke-linecap="round"/>'
    star = f'<polygon points="{s}" fill="{star_fill}" stroke="{stroke}" stroke-width="1.6"/><polygon points="{s2}" fill="none" stroke="{stroke}" stroke-width="1.2" opacity="0.8"/>'
    return f'<g transform="translate({cx},{cy}) scale({scale}) translate({-cx},{-cy})">{arcs}{cube}{star}</g>'

def svg_full(bg=True):
    defs = f'''<defs>
      <radialGradient id="bg" cx="50%" cy="38%" r="75%">
        <stop offset="0%" stop-color="{EMERALD2}"/><stop offset="100%" stop-color="{EMERALD}"/>
      </radialGradient>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="{GOLD_SOFT}"/><stop offset="100%" stop-color="{GOLD}"/>
      </linearGradient>
    </defs>'''
    bgrect = f'<rect width="108" height="108" fill="url(#bg)"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">{defs}{bgrect}{art("url(#g)", "none", "url(#g)", GOLD_SOFT)}</svg>'

def svg_foreground():
    # transparent bg, art fills center safe zone (slightly larger)
    defs = f'''<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{GOLD_SOFT}"/><stop offset="100%" stop-color="{GOLD}"/></linearGradient></defs>'''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">{defs}{art("url(#g)","none","url(#g)",GOLD_SOFT,scale=1.0)}</svg>'

def svg_background():
    defs = f'''<defs><radialGradient id="bg" cx="50%" cy="38%" r="75%">
      <stop offset="0%" stop-color="{EMERALD2}"/><stop offset="100%" stop-color="{EMERALD}"/></radialGradient></defs>'''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">{defs}<rect width="108" height="108" fill="url(#bg)"/></svg>'

def svg_monochrome():
    # single-colour silhouette on transparent (Android themed icon tints this)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">{art("#000000","none","#000000","#000000")}</svg>'

OUT="assets/icon-src"
os.makedirs(OUT, exist_ok=True)
srcs={"icon_full":svg_full(True),"icon_foreground":svg_foreground(),"icon_background":svg_background(),"icon_monochrome":svg_monochrome()}
for name,svg in srcs.items():
    open(f"{OUT}/{name}.svg","w").write(svg)

def render(svg_name, png_path, size, bg=None):
    cairosvg.svg2png(url=f"{OUT}/{svg_name}.svg", write_to=png_path, output_width=size, output_height=size, background_color=bg)

# Expo asset targets (single source -> every size)
render("icon_full","assets/icon.png",1024)
render("icon_foreground","assets/adaptive-icon.png",432)
render("icon_background","assets/adaptive-icon-background.png",432)
render("icon_monochrome","assets/adaptive-icon-monochrome.png",432)
# Play hi-res 512 = EXACT same full artwork
os.makedirs("assets/icon-src/preview",exist_ok=True)
render("icon_full","assets/icon-src/preview/play-hi-res-512.png",512)
render("icon_full","assets/icon-src/preview/launcher-192.png",192)
render("icon_foreground","assets/icon-src/preview/adaptive-foreground-432.png",432)
render("icon_monochrome","assets/icon-src/preview/monochrome-432.png",432,bg="#0F2E22")
print("rendered")
