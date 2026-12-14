"""Hajj & Umrah Offline Chat — brand assets generator (v11.2.0).
Writes SVG sources here, then renders PNGs with resvg (node, @resvg/resvg-js) and composes text with Pillow.
Run:  RESVG_DIR=/path/with/node_modules/@resvg python3 assets/brand-src/brand.py
Palette: deep green + sand, one accent, no glow, no text inside the icon."""
import math, os, subprocess, json, pathlib
from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT_ASSETS = ROOT / 'assets'
OUT_STORE = ROOT / 'store' / 'graphics'
OUT_STORE.mkdir(parents=True, exist_ok=True)
RESVG_DIR = os.environ.get('RESVG_DIR', '/workspace/tmpw/brandtools')

GREEN = '#1D4A3A'      # icon field
GREEN_DEEP = '#0F1A16' # app dark bg
SAND = '#E8D6B0'       # single accent
OFFWHITE = '#F4EFE6'   # light splash bg

def star_points(cx, cy, R, rot=0.0):
    """8-point star {8/2} (Rub el Hizb outline) as 16 points."""
    r = R * math.cos(math.radians(45)) / math.cos(math.radians(22.5))
    pts = []
    for k in range(16):
        a = math.radians(rot - 90 + k * 22.5)
        rad = R if k % 2 == 0 else r
        pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    return ' '.join(f'{x:.2f},{y:.2f}' for x, y in pts)

# ---- Foreground mark (1024 canvas, content inside the 66% adaptive safe zone) -------------------------
# Speech bubble (offline chat) carrying a small 8-point star inside two radar rings (find your group).
BUBBLE = ('M 372 262 H 652 A 128 128 0 0 1 780 390 V 562 A 128 128 0 0 1 652 690 H 470 '
          'L 356 776 Q 340 788 344 768 L 362 690 '
          'A 128 128 0 0 1 244 562 V 390 A 128 128 0 0 1 372 262 Z')
CX, CY = 512, 476
def mark_cutouts(color):
    return (f'<polygon points="{star_points(CX, CY, 46)}" fill="{color}"/>'
            f'<circle cx="{CX}" cy="{CY}" r="98" fill="none" stroke="{color}" stroke-width="26"/>'
            f'<path d="{arc(CX, CY, 160, -30, 250)}" fill="none" stroke="{color}" stroke-width="26" stroke-linecap="round"/>')

def arc(cx, cy, r, a0, a1):
    p0 = (cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0)))
    p1 = (cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1)))
    large = 1 if (a1 - a0) % 360 > 180 else 0
    return f'M {p0[0]:.2f} {p0[1]:.2f} A {r} {r} 0 {large} 1 {p1[0]:.2f} {p1[1]:.2f}'

def fg_svg(fill, size=1024):
    """Bubble in `fill` with the radar/star cut out (transparent), so it works as adaptive fg AND monochrome."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 1024 1024">'
            f'<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">'
            f'<rect width="1024" height="1024" fill="#000"/><path d="{BUBBLE}" fill="#fff"/>{mark_cutouts("#000")}</mask></defs>'
            f'<rect width="1024" height="1024" fill="{fill}" mask="url(#m)"/></svg>')

def bg_svg(size=1024):
    """Solid deep green with ONE faint 8-point star outline behind the bubble (the motif, used sparingly)."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 1024 1024">'
            f'<rect width="1024" height="1024" fill="{GREEN}"/>'
            f'<polygon points="{star_points(512, 512, 430, 22.5)}" fill="none" stroke="{SAND}" stroke-opacity="0.09" stroke-width="8" stroke-linejoin="round"/>'
            f'</svg>')

def full_icon_svg(size=1024):
    inner_bg = bg_svg()[bg_svg().index('>') + 1:-6]
    inner_fg = fg_svg(SAND)[fg_svg(SAND).index('>') + 1:-6]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 1024 1024">'
            f'{inner_bg}{inner_fg}</svg>')

# SmartPath Apps mark (from /workspace/smartpath-brand/logo-mark.svg), flattened to one calm colour, no glow.
SP_PATH = ('M108 396 C170 404 240 392 238 330 C236 266 132 276 130 205 C128 150 176 134 232 136 L322 136 '
           'A70 70 0 0 1 322 276 L292 276 L292 400')
def sp_mark_svg(color, size=256):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="60 90 400 360">'
            f'<path d="{SP_PATH}" fill="none" stroke="{color}" stroke-width="56" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path transform="translate(292,400)" d="M0 -40 C4 -8 8 -4 40 0 C8 4 4 8 0 40 C-4 8 -8 4 -40 0 C-8 -4 -4 -8 0 -40Z" fill="{color}"/>'
            f'</svg>')

def render(svg_path, png_path, width):
    js = ("const {Resvg}=require('@resvg/resvg-js');const fs=require('fs');"
          f"const r=new Resvg(fs.readFileSync({json.dumps(str(svg_path))}),{{fitTo:{{mode:'width',value:{width}}},background:'rgba(0,0,0,0)'}});"
          f"fs.writeFileSync({json.dumps(str(png_path))},r.render().asPng());")
    subprocess.run(['node', '-e', js], check=True, cwd=RESVG_DIR)

def write(name, svg):
    p = HERE / name
    p.write_text(svg, encoding='utf-8')
    return p

def font(path_glob, size, variation=None):
    import glob
    f = ImageFont.truetype(glob.glob(path_glob)[0], size)
    if variation:
        try: f.set_variation_by_axes(variation)
        except Exception: pass
    return f

INTER = '/usr/share/fonts/truetype/sand-box/google/Inter/Inter-VariableFont*.ttf'
FRAUNCES = '/usr/share/fonts/truetype/sand-box/google/Fraunces/Fraunces-VariableFont*.ttf'

def main():
    s_fg = write('icon-foreground.svg', fg_svg(SAND))
    s_mono = write('icon-monochrome.svg', fg_svg('#FFFFFF'))
    s_bg = write('icon-background.svg', bg_svg())
    s_full = write('icon-full.svg', full_icon_svg())
    s_splash_dark = write('splash-mark-dark.svg', fg_svg(SAND))
    s_splash_light = write('splash-mark-light.svg', fg_svg(GREEN))
    s_sp_dark = write('smartpath-mark-sand.svg', sp_mark_svg(SAND))
    s_sp_light = write('smartpath-mark-green.svg', sp_mark_svg(GREEN))

    render(s_fg, OUT_ASSETS / 'adaptive-icon.png', 1024)
    render(s_mono, OUT_ASSETS / 'adaptive-icon-monochrome.png', 1024)
    render(s_bg, OUT_ASSETS / 'adaptive-icon-background.png', 1024)
    render(s_full, OUT_ASSETS / 'icon.png', 1024)
    render(s_splash_dark, OUT_ASSETS / 'splash-icon-dark.png', 1024)
    render(s_splash_light, OUT_ASSETS / 'splash-icon.png', 1024)
    (OUT_ASSETS / 'brand').mkdir(exist_ok=True)
    render(s_sp_dark, OUT_ASSETS / 'brand' / 'smartpath-mark-sand.png', 96)
    render(s_sp_light, OUT_ASSETS / 'brand' / 'smartpath-mark-green.png', 96)

    # iOS + launcher icon must be opaque (no alpha): flatten.
    icon = Image.open(OUT_ASSETS / 'icon.png').convert('RGB'); icon.save(OUT_ASSETS / 'icon.png')
    # Play hi-res icon = the SAME artwork as the launcher (avoids "icon mismatch" rejection).
    icon.resize((512, 512), Image.LANCZOS).save(OUT_STORE / 'play-icon-512.png')
    # Small-size legibility proofs (48/32 px) for review.
    proof = Image.new('RGB', (48 + 32 + 24, 56), OFFWHITE)
    proof.paste(icon.resize((48, 48), Image.LANCZOS), (4, 4)); proof.paste(icon.resize((32, 32), Image.LANCZOS), (64, 12))
    proof.save(HERE / 'proof-small-sizes.png')

    # Feature graphic 1024x500
    W, H = 1024, 500
    fgimg = Image.new('RGB', (W, H), GREEN_DEEP)
    deco_svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
                f'<rect width="{W}" height="{H}" fill="{GREEN_DEEP}"/>'
                f'<polygon points="{star_points(210, 250, 300, 22.5)}" fill="none" stroke="{SAND}" stroke-opacity="0.08" stroke-width="6"/>'
                f'</svg>')
    s_deco = write('feature-graphic-bg.svg', deco_svg)
    render(s_deco, HERE / '_fg_bg.png', W)
    fgimg = Image.open(HERE / '_fg_bg.png').convert('RGB'); (HERE / '_fg_bg.png').unlink()
    ic = icon.resize((280, 280), Image.LANCZOS)
    m = Image.new('L', (280, 280), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, 279, 279), radius=64, fill=255)
    fgimg.paste(ic, (70, 110), m)
    d = ImageDraw.Draw(fgimg)
    t1 = font(FRAUNCES, 58, [600, 144, 0, 0]) if False else font(FRAUNCES, 58)
    try: t1.set_variation_by_name('SemiBold')
    except Exception: pass
    t2 = font(INTER, 30)
    try: t2.set_variation_by_name('Regular')
    except Exception: pass
    t3 = font(INTER, 20)
    try: t3.set_variation_by_name('Medium')
    except Exception: pass
    x = 400
    d.text((x, 150), 'Hajj & Umrah', font=t1, fill=OFFWHITE)
    d.text((x, 218), 'Offline Chat', font=t1, fill=OFFWHITE)
    d.line((x, 306, x + 64, 306), fill=SAND, width=3)
    d.text((x, 326), 'Group radar, find family, no internet', font=t2, fill=SAND)
    sp = Image.open(OUT_ASSETS / 'brand' / 'smartpath-mark-sand.png').convert('RGBA').resize((28, 28), Image.LANCZOS)
    fgimg.paste(sp, (x, 432), sp)
    d.text((x + 38, 434), 'SmartPath Apps', font=t3, fill='#CFC8BA')
    fgimg.save(OUT_STORE / 'feature-graphic-1024x500.png')
    print('ok')

if __name__ == '__main__':
    main()
