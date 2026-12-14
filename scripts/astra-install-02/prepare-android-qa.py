from pathlib import Path
import sys

root = Path(sys.argv[1])
package, scheme, label = sys.argv[2:]
def change(path, replacements):
    file = root / path
    source = file.read_text()
    for original, replacement in replacements:
        assert source.count(original) == 1, (path, original)
        source = source.replace(original, replacement, 1)
    file.write_text(source)

gradle = root / 'android/app/build.gradle'
version_code = next(line for line in gradle.read_text().splitlines() if line.strip().startswith('versionCode '))
version_name = next(line for line in gradle.read_text().splitlines() if line.strip().startswith('versionName '))
change('android/app/build.gradle', [
    ('def projectRoot =', '''def friendsQa = findProperty('smartpathFriendsQa') == 'true'
def friendsQaVersion = friendsQa ? Integer.parseInt(findProperty('smartpathFriendsQaVersion') ?: '1') : 0
def friendsQaSigningDir = friendsQa ? System.getenv('SMARTPATH_FRIENDS_QA_SIGNING_DIR') : null
if (friendsQa && (System.getenv('SMARTPATH_FRIENDS_QA') != '1' || !friendsQaSigningDir || friendsQaVersion < 1 || friendsQaVersion > 2100000000)) {
    throw new GradleException('Friends QA requires its Expo environment, persistent signing directory and valid version code')
}

def projectRoot ='''),
    (f"        applicationId '{package}'", f"""        applicationId(friendsQa ? '{package}.qa' : '{package}')
        manifestPlaceholders.smartpathAppLabel = friendsQa ? '{label} QA' : '@string/app_name'
        manifestPlaceholders.smartpathScheme = friendsQa ? '{scheme}-qa' : '{scheme}'"""),
    ("        manifestPlaceholders.smartpathScheme =", "        manifestPlaceholders.smartpathFriendsShare = friendsQa && System.getenv('EXPO_PUBLIC_SMARTPATH_FRIENDS_SHARE') == '1' ? 'true' : 'false'\n        manifestPlaceholders.smartpathScheme ="),
    (version_code, version_code.replace('versionCode ', 'versionCode(friendsQa ? friendsQaVersion : ') + ')'),
    (version_name, version_name.replace('versionName ', 'versionName(') + " + (friendsQa ? '-friends-qa' : ''))"),
    ('    signingConfigs {', '''    signingConfigs {
        if (friendsQa) {
            friendsQaKey {
                storeFile file("${friendsQaSigningDir}/friends-qa.p12")
                storePassword file("${friendsQaSigningDir}/friends-qa.pass").getText('UTF-8').trim()
                keyAlias 'smartpath-friends-qa'
                keyPassword storePassword
                storeType 'PKCS12'
            }
        }'''),
    ("            signingConfig project.hasProperty(", "            signingConfig friendsQa ? signingConfigs.friendsQaKey : project.hasProperty("),
])
change('android/app/src/main/AndroidManifest.xml', [
    ('android:label="@string/app_name"', 'android:label="${smartpathAppLabel}"'),
    ('    <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID"', '    <meta-data android:name="com.smartpathapps.friends.SHARE_OFFLINE" android:value="${smartpathFriendsShare}" />\n    <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID"'),
    (f'android:scheme="{scheme}"', 'android:scheme="${smartpathScheme}"'),
])
change('app.config.ts', [
    (f"    scheme: '{scheme}',", f"    scheme: process.env.SMARTPATH_FRIENDS_QA === '1' ? '{scheme}-qa' : '{scheme}',"),
    (f"      package: '{package}',", f"      package: process.env.SMARTPATH_FRIENDS_QA === '1' ? '{package}.qa' : '{package}',"),
])
