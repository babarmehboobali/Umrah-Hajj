#!/usr/bin/env python3
"""Wire the APPROVED V2 icon (user t275u 'with gold border') into all Android launcher layers from ONE source,
so the Play 512 is pixel-identical to the launcher. Emits: legacy icon (1024), adaptive foreground/background/
monochrome (432), Play 512 preview, and the splash mark."""
import cairosvg, math, os
EMER1="#124633"; EMER2="#0C3527"; CREAM="#F4EFE4"; CREAM2="#FBF8F1"
GOLD1="#E7CD9A"; GOLD2="#C79A4F"; KAABA="#111111"; KAABA2="#20201E"
ROOT="/workspace/umrah-offline/interop"

def defs():
    return (f'<defs>'
            f'<radialGradient id="bg" cx="50%" cy="38%" r="75%"><stop offset="0%" stop-color="{EMER1}"/><stop offset="100%" stop-color="{EMER2}"/></radialGradient>'
            f'<linearGradient id="cream" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="{CREAM2}"/><stop offset="100%" stop-color="{CREAM}"/></linearGradient>'
            f'<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="{GOLD1}"/><stop offset="100%" stop-color="{GOLD2}"/></linearGradient>'
            f'<linearGradient id="kis" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="{KAABA2}"/><stop offset="100%" stop-color="{KAABA}"/></linearGradient>'
            f'</defs>')

def star_pts(cx, cy, r, inner=0.74):
    p=[]
    for i in range(16):
        a=math.pi/8*i - math.pi/2; rr=r if i%2==0 else r*inner
        p.append(f"{cx+rr*math.cos(a):.2f},{cy+rr*math.sin(a):.2f}")
    return " ".join(p)

def crescent(cx, cy, r, fill, cut, grow=0.82, off=0.52):
    return (f'<g><circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}"/>'
            f'<circle cx="{cx+r*off}" cy="{cy-r*0.08}" r="{r*grow}" fill="{cut}"/></g>')

BUBBLE_PATH=('M 150 108 L 362 108 Q 420 108 420 166 L 420 320 Q 420 378 362 378 '
             'L 214 378 L 150 430 L 170 378 Q 150 376 136 360 Q 116 338 116 300 '
             'L 116 166 Q 116 108 150 108 Z')

def kaaba(cx, cy, w, mono=None):
    h=w; x=cx-w/2; y=cy-h/2
    body=mono or 'url(#kis)'; acc=mono or 'url(#gold)'
    r=f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="5" fill="{body}"/>'
    r+=f'<rect x="{x:.1f}" y="{y+h*0.24:.1f}" width="{w:.1f}" height="{h*0.12:.1f}" fill="{acc}"/>'
    r+=f'<rect x="{cx-w*0.09:.1f}" y="{y+h*0.52:.1f}" width="{w*0.18:.1f}" height="{h*0.48:.1f}" rx="2" fill="{acc}" opacity="0.92"/>'
    return r

def offline_badge(cx, cy, r, mono=None):
    disc=mono or 'url(#gold)'; ink=EMER2 if not mono else '#FFFFFF'
    bars=''
    for i,(bw,bh) in enumerate([(7,10),(7,16),(7,22)]):
        bx=cx-16+i*11; by=cy+11-bh
        bars+=f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="1.5" fill="{ink if not mono else EMER2}"/>'
    slash=f'<line x1="{cx-19}" y1="{cy+15}" x2="{cx+19}" y2="{cy-15}" stroke="{ink if not mono else EMER2}" stroke-width="6" stroke-linecap="round"/>'
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{disc}" stroke="{EMER2 if not mono else disc}" stroke-width="4"/>{bars}{slash}'

def motif(badge=True, mono=None):
    """V2 bubble + crescent/star/Kaaba/badge (gold rim). mono=color draws a single-colour silhouette."""
    bub_fill = (mono or 'url(#cream)'); rim = (GOLD2 if not mono else mono)
    s=f'<path d="{BUBBLE_PATH}" fill="{bub_fill}" stroke="{rim}" stroke-width="7"/>'
    if mono:
        # silhouette: punch motifs as the bg colour would be invisible; keep a simple bubble + solid Kaaba + crescent
        s+=crescent(246,186,48, mono, mono, grow=0.0)  # solid crescent disc area
        s=f'<path d="{BUBBLE_PATH}" fill="{mono}"/>'
        s+=f'<circle cx="246" cy="186" r="46" fill="#00000055"/>'  # ignored; mono handled below
        return f'<path d="{BUBBLE_PATH}" fill="{mono}"/>'
    s+=crescent(246,186,48,'url(#gold)','url(#cream)',grow=0.82,off=0.52)
    s+=f'<polygon points="{star_pts(316,168,22)}" fill="url(#gold)"/>'
    s+=f'<polygon points="{star_pts(316,168,22*0.58)}" fill="none" stroke="{CREAM}" stroke-width="2.4"/>'
    s+=kaaba(262,300,104)
    if badge: s+=offline_badge(380,332,28)
    return s

def svg(inner, w=512): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{w}" viewBox="0 0 512 512">{defs()}{inner}</svg>'

def composite(badge=True): return svg(f'<rect width="512" height="512" fill="url(#bg)"/>'+motif(badge=badge))
def foreground(badge=True):
    # scale the motif to ~74% and centre so adaptive masks never clip the tail/badge
    return svg(f'<g transform="translate(256,268) scale(0.76) translate(-256,-256)">{motif(badge=badge)}</g>')
def background(): return svg('<rect width="512" height="512" fill="url(#bg)"/>')
def monochrome():
    body=f'<g transform="translate(256,268) scale(0.76) translate(-256,-256)"><path d="{BUBBLE_PATH}" fill="#000000"/></g>'
    return svg(body)
def splashmark():
    # centred motif (no badge) on emerald for the native splash
    return svg('<rect width="512" height="512" fill="url(#bg)"/>'+f'<g transform="translate(256,256) scale(0.9) translate(-256,-268)">{motif(badge=False)}</g>')

def render(s, path, size, bg=None):
    cairosvg.svg2png(bytestring=s.encode(), write_to=path, output_width=size, output_height=size, background_color=bg)

A=os.path.join(ROOT,'assets')
os.makedirs(os.path.join(A,'icon-src','preview'), exist_ok=True)
render(composite(True), f'{A}/icon.png', 1024)
render(foreground(True), f'{A}/adaptive-icon.png', 432)
render(background(), f'{A}/adaptive-icon-background.png', 432)
render(monochrome(), f'{A}/adaptive-icon-monochrome.png', 432)
render(splashmark(), f'{A}/splash-icon.png', 1024)
render(splashmark(), f'{A}/splash-icon-dark.png', 1024)
# Play hi-res 512 = EXACT same composite as the launcher
render(composite(True), f'{A}/icon-src/preview/play-hi-res-512.png', 512)
render(composite(False), f'{A}/icon-src/preview/play-hi-res-512-nobadge.png', 512)
render(foreground(True), f'{A}/icon-src/preview/adaptive-foreground-432.png', 432)
render(monochrome(), f'{A}/icon-src/preview/monochrome-432.png', 432, bg=EMER1)
# save sources
for n,fn in [(composite(True),'icon_full'),(foreground(True),'icon_foreground'),(background(),'icon_background'),(monochrome(),'icon_monochrome'),(splashmark(),'splash_mark')]:
    open(f'{A}/icon-src/{fn}.svg','w').write(n)
print("wired V2 icon layers")
