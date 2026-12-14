"""v11.3.0: replace hard-coded palette hexes with PlatinumTheme.colors tokens so themes apply app-wide."""
import re, pathlib, sys
MAP = {'0F1A16':'bg','16241F':'surface','1D2E28':'surfaceElevated','2A3D36':'border','2E423A':'border','D9C3A0':'gold',
       '8FB8B0':'cyan','5FB58A':'emerald','F2EEE6':'textPrimary','E6E1D6':'textPrimary','CFC8BA':'textSecondary',
       'A39E92':'textMuted','8A877D':'textMuted','D9A55B':'amber','C93C3C':'danger','A8916B':'goldDim','0F172A':'surface','131A24':'surface','0B1320':'bg','050A0E':'bg','0B131B':'bg','0B1410':'bg',
       '263244':'border','374151':'border','9CA3AF':'textMuted','F3F4F6':'textPrimary','F9FAFB':'textPrimary','1E293B':'surfaceElevated'}
SKIP = ('src/theme/', 'ElderlyModeOverlay.tsx', 'HydrationGate.tsx', 'i18n/')
attr = re.compile(r'(\b[a-zA-Z]+)="#([0-9A-Fa-f]{6})"')
prop = re.compile(r"(\b[a-zA-Z]+)\s*:\s*'#([0-9A-Fa-f]{6})'")
total = 0; files = 0
for p in list(pathlib.Path('app').rglob('*.tsx')) + list(pathlib.Path('src').rglob('*.tsx')) + list(pathlib.Path('src').rglob('*.ts')):
    sp = str(p)
    if any(s in sp for s in SKIP): continue
    s = p.read_text(encoding='utf-8'); o = s; n = 0
    def tok(key, hx):
        hx = hx.upper()
        if hx not in MAP: return None
        t = MAP[hx]
        if hx == '0F1A16' and key in ('color', 'tintColor', 'placeholderTextColor', 'thumbColor', 'iconColor'): t = 'inkOnGold'
        return f'PlatinumTheme.colors.{t}'
    def ra(m):
        global n
        t = tok(m.group(1), m.group(2)); 
        return m.group(0) if not t else f'{m.group(1)}={{{t}}}'
    def rp(m):
        t = tok(m.group(1), m.group(2))
        return m.group(0) if not t else f'{m.group(1)}: {t}'
    s = attr.sub(ra, s); s = prop.sub(rp, s)
    if s != o:
        n = len(re.findall('PlatinumTheme.colors', s)) - len(re.findall('PlatinumTheme.colors', o)); total += n; files += 1
        if not re.search(r"import\s*\{[^}]*\bPlatinumTheme\b[^}]*\}\s*from", s):
            # add import after the last import line
            lines = s.split('\n'); last = max(i for i, l in enumerate(lines) if l.startswith('import ') or l.startswith("} from '"))
            lines.insert(last + 1, "import { PlatinumTheme } from '@/theme/platinumTheme';"); s = '\n'.join(lines)
        p.write_text(s, encoding='utf-8')
print('files', files, 'replacements', total)
