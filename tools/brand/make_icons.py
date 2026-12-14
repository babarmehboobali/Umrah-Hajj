"""Generates the v9 icon set (radar rings + stylised Kaaba) with Pillow. Run: python3 tools/brand/make_icons.py"""
import math, os
from PIL import Image, ImageDraw, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
A = os.path.join(ROOT, 'assets')
BG = (7, 19, 24); GOLD = (214, 175, 92); TEAL = (16, 185, 129); CYAN = (56, 189, 248)
def art(size, transparent=False, mono=False, scale=1.0):
    S = size * 4
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0) if transparent else BG + (255,))
    d = ImageDraw.Draw(img)
    c = S / 2; R = S * 0.40 * scale
    gold = (255, 255, 255, 255) if mono else GOLD + (255,)
    teal = (255, 255, 255, 255) if mono else TEAL + (255,)
    if not transparent:
        glow = Image.new('RGBA', (S, S), (0, 0, 0, 0)); g = ImageDraw.Draw(glow)
        g.ellipse([c - R * 1.1, c - R * 1.1, c + R * 1.1, c + R * 1.1], fill=(16, 60, 70, 255))
        img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(S * 0.06))); d = ImageDraw.Draw(img)
    w = max(4, int(S * 0.018 * scale))
    for i, f in enumerate((1.0, 0.72, 0.44)):
        r = R * f
        d.ellipse([c - r, c - r, c + r, c + r], outline=gold if i == 0 else teal, width=w)
    # sweep wedge
    if not mono:
        sweep = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sd = ImageDraw.Draw(sweep)
        sd.pieslice([c - R, c - R, c + R, c + R], start=-90, end=-35, fill=TEAL + (90,))
        img = Image.alpha_composite(img, sweep); d = ImageDraw.Draw(img)
    # Kaaba: dark cube with gold band
    k = R * 0.34
    body = (255, 255, 255, 255) if mono else (12, 12, 14, 255)
    d.rounded_rectangle([c - k, c - k * 0.9, c + k, c + k * 1.05], radius=int(k * 0.08), fill=body, outline=gold, width=max(2, w // 2))
    if not mono:
        d.rectangle([c - k, c - k * 0.45, c + k, c - k * 0.25], fill=gold)
        d.rectangle([c + k * 0.35, c - k * 0.05, c + k * 0.62, c + k * 1.05], fill=GOLD + (255,))
    # peer dots
    for ang, f, col in ((-60, 0.86, CYAN), (150, 0.58, TEAL), (35, 0.62, GOLD)):
        a = math.radians(ang); x = c + math.cos(a) * R * f; y = c + math.sin(a) * R * f; r = S * 0.028 * scale
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 255) if mono else col + (255,))
    return img.resize((size, size), Image.LANCZOS)
os.makedirs(A, exist_ok=True)
art(1024).convert('RGB').save(os.path.join(A, 'icon.png'))
art(1024, transparent=True, scale=0.62).save(os.path.join(A, 'adaptive-icon.png'))
art(1024, transparent=True, mono=True, scale=0.62).save(os.path.join(A, 'adaptive-icon-monochrome.png'))
art(512, transparent=True, scale=0.9).save(os.path.join(A, 'splash-icon.png'))
art(512).convert('RGB').save(os.path.join(ROOT, 'store', 'play-icon-512.png')) if os.path.isdir(os.path.join(ROOT, 'store')) else None
print('ok')
