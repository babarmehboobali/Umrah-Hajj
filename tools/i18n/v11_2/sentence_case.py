"""v11.2.0 human-made look: ALL-CAPS UI labels -> sentence case in every cased locale.
Protects SOS/QR/BLE/GPS/SIM/ID/Wi-Fi, restores proper nouns seen Title-cased in that locale, handles Turkish/Azerbaijani
dotted/dotless i, and uses hand-written German (nouns stay capitalised). Medical-card labels stay uppercase on purpose."""
import re, json, pathlib
KEYS = ['elderlyTitle','exitFullApp','holdToTalk','speaking','followArrow','tawafRound','saiRound','meshActiveLabel',
        'meshStandbyLabel','quietModeBadge','profileYourIdLabel','walkieSpeakingGroup','tawafModeSai','tawafModeTawaf',
        'tripPassBestValue','haramMapTapToPin']
EN = {'elderlyTitle':'Easy mode','exitFullApp':'Back to the full app','holdToTalk':'Hold to talk','speaking':'Talking to your group…',
      'followArrow':'Follow the arrow to your group','tawafRound':'Tawaf round','saiRound':'Sa’i round','meshActiveLabel':'Offline radar on',
      'meshStandbyLabel':'Offline radar off','quietModeBadge':'Salah quiet','profileYourIdLabel':'Your offline pilgrim ID',
      'walkieSpeakingGroup':'Talking to your group…','tawafModeSai':'Sa’i · Safa ↔ Marwa','tawafModeTawaf':'Tawaf · counter-clockwise',
      'tripPassBestValue':'Best value','haramMapTapToPin':'Tap to pin'}
DE = {'elderlyTitle':'Einfacher Seniorenmodus','exitFullApp':'Zur vollen App','holdToTalk':'Zum Sprechen halten','speaking':'Spricht zur Gruppe…',
      'followArrow':'Dem Pfeil zur Gruppe folgen','tawafRound':'Tawaf-Runde','saiRound':'Sa’i-Runde','meshActiveLabel':'Offline-Radar an',
      'meshStandbyLabel':'Offline-Radar aus','quietModeBadge':'Gebet: stumm','profileYourIdLabel':'Deine Offline-Pilger-ID',
      'walkieSpeakingGroup':'Spreche zur Gruppe…','tawafModeSai':'Sa’i · Safa ↔ Marwa','tawafModeTawaf':'Tawaf · gegen den Uhrzeigersinn',
      'tripPassBestValue':'Bestes Angebot','haramMapTapToPin':'Zum Anpinnen tippen'}
PROTECT = {'SOS','QR','BLE','GPS','SIM','ID','WI-FI','WIFI','OK'}
LINE = re.compile(r'^(\s*"([^"]+)":\s*")((?:[^"\\]|\\.)*)(",?)$')

def lower(s, lang):
    if lang in ('tr','az'):
        s = s.replace('I','ı').replace('İ','i')
    return s.lower()

def upper1(c, lang):
    if lang in ('tr','az') and c == 'i': return 'İ'
    return c.upper()

def convert(v, lang, proper):
    if not any(ch.isupper() for ch in v): return v
    toks = re.split(r'(\W+)', v)
    out = []
    for t in toks:
        if t.upper() in PROTECT and t.isupper(): out.append(t); continue
        lt = lower(t, lang)
        out.append(proper.get(lt, lt))
    s = ''.join(out)
    for i,ch in enumerate(s):
        if ch.isalpha():
            s = s[:i] + upper1(ch, lang) + s[i+1:]; break
    return s.replace(' • ', ' · ')

for p in sorted(pathlib.Path('src/i18n/locales').glob('*.ts')):
    lang = p.stem
    text = p.read_text(encoding='utf-8')
    # proper nouns: words Title-cased >=3 times and never lower-case mid-text in this locale
    words = re.findall(r"[^\W\d_][\w’']*", text)
    from collections import Counter
    c = Counter(words)
    proper = {}
    for w, n in c.items():
        if len(w) > 2 and w[0].isupper() and w[1:].islower() and n >= 3:
            lw = lower(w, lang)
            if c.get(lw, 0) == 0: proper[lw] = w
    lines = text.split('\n'); changed = 0
    for i, line in enumerate(lines):
        m = LINE.match(line)
        if not m or m.group(2) not in KEYS: continue
        k, v = m.group(2), m.group(3)
        if lang == 'en': nv = EN[k]
        elif lang == 'de': nv = DE[k]
        else: nv = convert(v, lang, proper)
        if nv != v:
            lines[i] = m.group(1) + nv + m.group(4); changed += 1
    p.write_text('\n'.join(lines), encoding='utf-8')
    print(lang, changed)
