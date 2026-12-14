#!/usr/bin/env python3
"""Adds/updates i18n keys from a JSON file {key: {en: ..., ar: ..., ...}} across translations.ts and all locales.
Every key MUST have all 26 locales. Idempotent (existing keys are updated in place)."""
import json, re, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LOC = os.path.join(ROOT, 'src/i18n/locales')
TR = os.path.join(ROOT, 'src/i18n/translations.ts')
langs = sorted(f[:-3] for f in os.listdir(LOC) if f.endswith('.ts'))
data = json.load(open(sys.argv[1], encoding='utf-8'))
missing = [(k, l) for k, v in data.items() for l in langs if not v.get(l, '').strip()]
if missing:
    sys.exit(f'missing translations: {missing[:20]} ... ({len(missing)})')
tr = open(TR, encoding='utf-8').read()
end = tr.index('\n}\n', tr.index('export interface TranslationStrings'))
add = ''.join(f'  {k}: string;\n' for k in data if not re.search(rf'^\s+{k}: string;', tr, re.M))
tr = tr[:end + 1] + add + tr[end + 1:]
open(TR, 'w', encoding='utf-8').write(tr)
for l in langs:
    p = os.path.join(LOC, l + '.ts'); s = open(p, encoding='utf-8').read()
    for k, v in data.items():
        val = json.dumps(v[l], ensure_ascii=False)
        pat = re.compile(rf'^(\s*"{re.escape(k)}": ).*?(,?)$', re.M)
        if pat.search(s):
            s = pat.sub(lambda m: f'{m.group(1)}{val}{m.group(2)}', s, count=1)
        else:
            i = s.rstrip().rindex('};')
            body = s[:i].rstrip()
            if not body.endswith(',') and not body.endswith('{'):
                body += ','
            s = body + f'\n  "{k}": {val}\n' + s[i:]
    open(p, 'w', encoding='utf-8').write(s)
print(f'{len(data)} keys x {len(langs)} locales')
