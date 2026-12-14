"""v11.3.0 design pass, part 2: single-line card-like styles (same rules as design_pass_cards.py),
and card radii 12/14 → 16 so every surface shares one corner."""
import re, sys, pathlib
from design_pass_cards_rules import SURF, NEUTRAL, SKIP
n = 0; rep = []
for path in sys.argv[1:]:
    p = pathlib.Path(path); s = p.read_text(); out = []
    for line in s.split('\n'):
        m = re.match(r"^(\s+)(\w+): \{(.*)\},?\s*$", line)
        if m and SURF.search(line) and NEUTRAL.search(line) and not SKIP.search(m.group(2)) and 'borderWidth: 1,' in line:
            line = line.replace('borderWidth: 1,', 'borderWidth: PlatinumTheme.shape.cardBorder,')
            line = re.sub(r"borderRadius: 1[24]\b", "borderRadius: 16", line)
            n += 1; rep.append(f"{path}:{m.group(2)}")
        out.append(line)
    new = '\n'.join(out)
    if new != s: p.write_text(new)
print(n); print('\n'.join(rep))
