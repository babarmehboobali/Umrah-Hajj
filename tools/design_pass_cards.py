"""v11.3.0 design pass: card-like style blocks lose their 1 px outline (contrast theme keeps it).
A block is card-like when it sets backgroundColor to a surface token AND a neutral border, and its name
is not an input/selection/state style."""
import re, sys, pathlib
SURF = re.compile(r"backgroundColor: (PlatinumTheme\.colors|C)\.(surface|surfaceElevated)\b")
NEUTRAL = re.compile(r"borderColor: (PlatinumTheme\.colors|C)\.border\b")
SKIP = re.compile(r"input|field|search|chip|pill|toggle|seg|option|choice|swatch|select|active|on\b|On\b|danger|warn|error|focus|tab|key|btn|button|Btn|Button|check|radio|dot|avatar|ring", re.I)
changed = 0
report = []
for path in sys.argv[1:]:
    p = pathlib.Path(path); src = p.read_text()
    lines = src.split('\n'); out = []; i = 0
    while i < len(lines):
        m = re.match(r"^(\s+)(\w+): \{\s*$", lines[i])
        if m:
            ind = m.group(1); j = i + 1
            while j < len(lines) and not re.match(rf"^{ind}\}},?\s*$", lines[j]): j += 1
            block = lines[i:j+1]; body = '\n'.join(block)
            if (j < len(lines) and SURF.search(body) and NEUTRAL.search(body) and not SKIP.search(m.group(2))
                    and re.search(r"borderWidth: 1,", body)):
                tok = 'C.shape' if 'C.border' in body and 'PlatinumTheme' not in body else 'PlatinumTheme.shape'
                block = [re.sub(r"borderWidth: 1,", "borderWidth: PlatinumTheme.shape.cardBorder,", l) for l in block]
                changed += 1; report.append(f"{path}:{m.group(2)}")
            out.extend(block); i = j + 1; continue
        out.append(lines[i]); i += 1
    new = '\n'.join(out)
    if new != src: p.write_text(new)
print(changed); print('\n'.join(report))
