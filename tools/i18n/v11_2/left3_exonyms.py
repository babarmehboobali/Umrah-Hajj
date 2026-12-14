"""v11.2.0 left3: local exonyms + local-script prayer/ritual names in string VALUES only.
Keeps Nusuk, BLE, Wi-Fi untouched. Case-sensitive, whole-word, so Hausa 'sai' (a common word) is never touched."""
import re, sys, pathlib
MAPS = {
  'id': {'Makkah': 'Mekah', 'Dhuhr': 'Dzuhur', 'Fajr': 'Subuh', 'Isha': 'Isya'},
  'ms': {'Dhuhr': 'Zohor', 'Fajr': 'Subuh', 'Isha': 'Isyak', 'Sa\'i': 'Saie'},
  'fr': {'Makkah': 'La Mecque', 'Madinah': 'Médine'},
  'de': {'Makkah': 'Mekka'},
  'es': {'Makkah': 'La Meca'},
  'ha': {'Makkah': 'Makka', 'Madinah': 'Madina', 'Fajr': 'Asuba', 'Dhuhr': 'Azahar', 'Zuhr': 'Azahar', 'Asr': 'La\'asar',
         'Maghrib': 'Magariba', 'Isha': 'Lisha', 'Tawaf': 'Dawafi', 'Sa\'i': 'Sa\'ayi', 'Kaaba': 'Ka\'aba'},
  'sw': {'Makkah': 'Makka', 'Madinah': 'Madina', 'Fajr': 'Alfajiri', 'Dhuhr': 'Adhuhuri', 'Asr': 'Alasiri',
         'Maghrib': 'Magharibi', 'Tawaf': 'Tawafu', 'Sa\'i': 'Sai'},
  'so': {'Makkah': 'Maka', 'Madinah': 'Madiina', 'Fajr': 'Subax', 'Dhuhr': 'Duhur', 'Asr': 'Casar', 'Maghrib': 'Maqrib',
         'Isha': 'Cishe', 'Tawaf': 'Dawaaf', 'Sa\'i': 'Saci'},
}
VAL = re.compile(r'^(\s*"[^"]+":\s*")(.*)(",?\s*)$')
total = 0
for lang, m in MAPS.items():
    p = pathlib.Path(f'src/i18n/locales/{lang}.ts')
    out, n = [], 0
    for line in p.read_text(encoding='utf-8').split('\n'):
        mm = VAL.match(line)
        if mm:
            v = mm.group(2)
            for a, b in m.items():
                v, k = re.subn(r"(?<![\w'’])" + re.escape(a) + r"(?![\w'’])", b, v)
                n += k
            line = mm.group(1) + v + mm.group(3)
        out.append(line)
    p.write_text('\n'.join(out), encoding='utf-8')
    print(lang, n); total += n
print('total', total)
