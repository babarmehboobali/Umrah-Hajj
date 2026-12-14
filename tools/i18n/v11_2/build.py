import json, re
ns = {}
for f in ['a.py','b.py','c.py']:
    g = {}; exec(open(f, encoding='utf-8').read(), g)
    ns.update(g['T']); KEYS = g.get('KEYS', None) or KEYS
d = {}; exec(open('d.py', encoding='utf-8').read(), d)
out = {}
for lang, blob in ns.items():
    lines = blob.split('\n')
    assert len(lines) == len(KEYS), (lang, len(lines))
    for k, v in zip(KEYS, lines):
        out.setdefault(k, {})[lang] = v
for lang, vals in d['Z'].items():
    for k, v in zip(d['ZK'], vals):
        out.setdefault(k, {})[lang] = v
# placeholder parity
for k, v in out.items():
    ph = sorted(re.findall(r'\{\w+\}', v['en']))
    for l, s in v.items():
        assert sorted(re.findall(r'\{\w+\}', s)) == ph, (k, l, s)
    assert len(v) == 26, (k, len(v))
json.dump(out, open('keys.json','w',encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'keys ok')
