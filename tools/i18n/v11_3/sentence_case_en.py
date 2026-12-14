"""v11.3.0 design pass: English UI labels (titles, buttons, headings) in sentence case.
Proper nouns, place names, acronyms and data lists (gates, clinics, signs, sources) are left alone."""
import re, json, sys
P = 'src/i18n/locales/en.ts'
s = open(P, encoding='utf-8').read()
PROPER = set("""Hajj Umrah Tawaf Sa’i Sa'i Safa Marwa Marwah Makkah Madinah Mina Arafat Arafah Muzdalifah Haram Al-Haram Kaaba Ihram Zamzam
Quran Qur'an Allah Ziyarah Du’as Du'as Nabawi Masjid Jamarat Miqat Eid Rawdah Quba Uhud Islamic Arabic English Urdu Prophet Mutawwif
Hanafi Shafi'i Maliki Hanbali Mubarak Talbiyah Saudi Nusuk Qibla Mataf Wuquf Tashreeq Dhul Hijjah Halq Taqsir Mahram Mas’a Hateem
Haramain Ajyad Ibrahim Maqam Yawm al-Nahr Nahr Badal al-Badal Hijr Ismail Jibril Baqi Tan’eem Aisha Shabikah Mafqoodat Wudu Fiqh I Android iOS Wi-Fi Bluetooth Nearby""".split())
KEY_OK = re.compile(r"(Title|Btn|Button|Heading|Header|Label|Action|Section|Prompt|Pill|_pill|_heading|Enable|Item)$")
KEY_SKIP = re.compile(r"^(sign_|haramLandmark|clinic_|sz_|atmArea|lfOffice|duaSource|duaTitle|hajjAccess|ziyarahPreset|appTitle|appName|settingsSupport|sosSms|medCard(Notes|Ice|Banner)|hajjDay\d+(Location|HijriLabel)|fiqh_)")
def fix(v):
    toks = re.split(r"(\s+)", v); first = True; out = []
    for t in toks:
        if t.isspace() or not t: out.append(t); continue
        core = t.strip("()[]/,.:;—–-•·&?!")
        if first:
            if not any(c.isalpha() for c in core):
                out.append(t); continue
            first = False
            ps = core.split('-')
            if len(ps) > 1 and core not in PROPER and all(x[:1].isupper() and x[1:] == x[1:].lower() for x in ps if x):
                t = t.replace(core, '-'.join([ps[0]] + [x.lower() for x in ps[1:]]), 1)
            out.append(t); continue
        parts = core.split('-')
        if '-' in core and all(x[:1].isupper() and x[1:] == x[1:].lower() for x in parts if x) and core not in PROPER:
            out.append(t.replace(core, '-'.join([parts[0][:1].lower() + parts[0][1:]] + [x.lower() for x in parts[1:]]), 1))
        elif (core in PROPER or any(c.isdigit() for c in core) or core.startswith('{') or
                (len(core) > 1 and core[1:] != core[1:].lower()) or len(core) <= 1):
            out.append(t)
        else:
            out.append(t.replace(core, core[:1].lower() + core[1:], 1))
    return ''.join(out)
changed = []
def rep(m):
    k, v = m.group(1), m.group(2)
    if not KEY_OK.search(k) or KEY_SKIP.search(k) or v.endswith('.') or v.isupper(): return m.group(0)
    words = v.split()
    if len(words) < 2: return m.group(0)
    nv = fix(v)
    if nv != v: changed.append((k, v, nv))
    return f'  "{k}": {json.dumps(nv, ensure_ascii=False)}'
s = re.sub(r'^  "(\w+)": "([^"\\]+)"(?=,?$)', rep, s, flags=re.M)
open(P, 'w', encoding='utf-8').write(s)
print(len(changed))
for c in changed: print(f"{c[0]}: {c[1]}  →  {c[2]}")
