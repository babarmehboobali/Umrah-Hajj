"""v11.3.0 design pass: screen-level containers get 16 dp margins and 16 dp rhythm (was 10–14)."""
import re, glob
NAMES = r"(body|content|scroll|scrollContent|scrollBody|container|list|listContent|contentContainer|page|inner)"
files = []
def fixblock(m):
    b = m.group(0)
    b = re.sub(r"(\n\s+padding(?:Horizontal)?: )(PlatinumTheme\.space\[12\]|12|14)(,)", r"\g<1>PlatinumTheme.space[16]\3", b)
    b = re.sub(r"(\n\s+gap: )(PlatinumTheme\.space\[12\]|12|10)(,)", r"\g<1>PlatinumTheme.space[16]\3", b)
    return b
def fixline(m):
    l = m.group(0)
    l = re.sub(r"\b(padding(?:Horizontal)?): (PlatinumTheme\.space\[12\]|12|14)\b", r"\1: 16", l)
    l = re.sub(r"\bgap: (PlatinumTheme\.space\[12\]|12|10)\b", "gap: 16", l)
    return l
for f in glob.glob('app/**/*.tsx', recursive=True):
    s = open(f).read(); o = s
    s = re.sub(rf"\n  {NAMES}: \{{[^{{}}]*?\n  \}},", fixblock, s)
    s = re.sub(rf"\n  {NAMES}: \{{[^\n{{}}]*\}},", fixline, s)
    if s != o:
        open(f, 'w').write(s); files.append(f)
print(len(files)); print('\n'.join(files))
