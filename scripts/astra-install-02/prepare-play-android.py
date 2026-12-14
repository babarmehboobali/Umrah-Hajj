"""Apply the verified native baseline and select ordinary Play build metadata."""
from pathlib import Path
import json
import re
import sys

app=Path(sys.argv[1])
version=sys.argv[2]
code=int(sys.argv[3])
previous_code=int(sys.argv[4])

def replace(path, pattern, value):
    file=app/path
    source=file.read_text()
    after,n=re.subn(pattern,lambda match:value,source,flags=re.MULTILINE)
    assert n==1, (path,pattern,n)
    file.write_text(after)

ad_config=json.loads((app/'admob.production.json').read_text())['android']
assert ad_config and ad_config.get('appId')
for name,value in ad_config.items():
    grammar=r'ca-app-pub-\d{16}~\d{10}' if name=='appId' else r'ca-app-pub-\d{16}/\d{10}'
    assert re.fullmatch(grammar,value) and not value.startswith('ca-app-pub-3940256099942544'), name

replace('app.config.ts',r"^const VERSION = '[^']+';$",f"const VERSION = '{version}';")
replace('app.config.ts',rf'^const BUILD = {previous_code};$',f'const BUILD = {code};')
replace('android/app/build.gradle',rf'^        versionCode\(friendsQa \? friendsQaVersion : {previous_code}\)$',
        f'        versionCode(friendsQa ? friendsQaVersion : {code})')
replace('android/app/build.gradle',r'^        versionName\("[^"]+" \+ \(friendsQa \? \'-friends-qa\' : \'\'\)\)$',
        f'        versionName("{version}" + (friendsQa ? \'-friends-qa\' : \'\'))')
replace('android/app/src/main/AndroidManifest.xml',
        r'android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID" android:value="[^"]+"',
        f'android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="{ad_config["appId"]}"')
