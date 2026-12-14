/**
 * B3.4 owner decision 2026-12-03 (relay consent policy, CORRECTED): truthful copy and UI.
 * AT-RC8: the consent copy (en / ar / ur) never says offline group forwarding is compulsory; each of the four controls
 * is described; declining Offline group relay is explained honestly (this phone does not pass other members' messages
 * along; group delivery can be slower where phones are sparse). The first-time screen and the Settings card show the
 * four independent controls; the card's status line names the controls that are on.
 */
import * as fs from 'fs';
import * as path from 'path';
import { connectivityStrings, controlsOnLine, type ConsentToggleKey } from '@/i18n/connectivityStrings';
import { step3Strings } from '@/i18n/step3Strings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const LANGS = ['en', 'ar', 'ur'] as const;
const FOUR: ConsentToggleKey[] = ['groupRelay', 'community', 'helpGroups', 'emergency'];

/** Every user-facing text of the consent screen and the volunteer card in one language. */
function consentCopy(lang: string): string {
  const s = connectivityStrings(lang);
  const parts: string[] = [s.consentTitle, s.consentIntro, ...s.consentDisclosures, s.consentSectionHelp, s.consentNotNow];
  parts.push(...Object.values(s.toggleLabel), ...Object.values(s.toggleDesc));
  parts.push(s.volTitle, s.volActive, s.volAllOff, s.volControlsOn, s.volControlsTitle, s.volStopAllConfirm, s.volStopped, s.volNoConsent, s.volWithdrawConfirm, s.volHelpGroups, s.volHelpGroupsDesc, s.volPersonalNote, s.rangeRelayOn, s.rangeRelayOff);
  const s3 = step3Strings(lang as never);
  parts.push(...Object.values(s3).filter((v): v is string => typeof v === 'string'));
  return parts.join('\n');
}

const COMPULSORY: Record<(typeof LANGS)[number], RegExp> = {
  en: /\b(compulsory|mandatory|obligatory|required|not optional|always on|must (stay|be|remain) on|cannot be (turned|switched) off|can't be (turned|switched) off|no way to (turn|switch) (it )?off)\b/i,
  ar: /إلزامي|إجباري|مطلوب|لا يمكن إيقاف|لا يمكنك إيقاف|يجب أن يبقى|مفعّل دائمًا|دائمًا مفعّل/,
  ur: /لازمی|ضروری|لازم|بند نہیں کیا جا سکتا|بند نہیں کر سکتے|ہمیشہ آن/,
};

describe('AT-RC8: no compulsory claim about offline group forwarding, in en / ar / ur', () => {
  it.each(LANGS)('%s: the consent and Settings copy contains no compulsory statement', (lang) => {
    const copy = consentCopy(lang);
    const hit = copy.split('\n').filter((line) => COMPULSORY[lang].test(line));
    expect(hit).toEqual([]);
  });

  it.each(LANGS)('%s: the four controls are named and described (translated, not English placeholders)', (lang) => {
    const s = connectivityStrings(lang);
    const en = connectivityStrings('en');
    for (const k of FOUR) {
      expect(s.toggleLabel[k].length).toBeGreaterThan(3);
      expect(s.toggleDesc[k].length).toBeGreaterThan(40);
      if (lang !== 'en') {
        expect([k, s.toggleLabel[k] !== en.toggleLabel[k]]).toEqual([k, true]);
        expect([k, s.toggleDesc[k] !== en.toggleDesc[k]]).toEqual([k, true]);
      }
    }
  });

  it('declining Offline group relay is explained honestly in each language', () => {
    expect(connectivityStrings('en').toggleDesc.groupRelay).toMatch(/does not pass other members' messages along/);
    expect(connectivityStrings('en').toggleDesc.groupRelay).toMatch(/slower where phones are sparse/);
    expect(connectivityStrings('en').toggleDesc.groupRelay).toMatch(/your own group messages still send and arrive/);
    expect(connectivityStrings('ar').toggleDesc.groupRelay).toMatch(/فلن يمرّر هذا الهاتف رسائل الأعضاء الآخرين/);
    expect(connectivityStrings('ar').toggleDesc.groupRelay).toMatch(/أبطأ/);
    expect(connectivityStrings('ur').toggleDesc.groupRelay).toMatch(/دوسرے ارکان کے پیغامات آگے نہیں بڑھائے گا/);
    expect(connectivityStrings('ur').toggleDesc.groupRelay).toMatch(/دیر سے/);
  });

  it.each(LANGS)('%s: every helping switch is presented as the user\'s choice, and offline relaying as free of the data limit', (lang) => {
    const d = connectivityStrings(lang).consentDisclosures.join(' ');
    const choice = { en: /each one is your choice/, ar: /وكل منها اختيارك/, ur: /ہر ایک آپ کی مرضی ہے/ }[lang];
    const free = { en: /uses no mobile data and never counts toward this limit/, ar: /لا يستخدم بيانات الجوال ولا يُحتسب أبدًا من هذا الحد/, ur: /موبائل ڈیٹا استعمال نہیں کرتا اور کبھی اس حد میں شمار نہیں ہوتا/ }[lang];
    expect(d).toMatch(choice);
    expect(d).toMatch(free);
  });

  it('Emergency relay is described as needing consent, Stop All and the battery minimum like the others (no bypass)', () => {
    expect(connectivityStrings('en').toggleDesc.emergency).toMatch(/pauses with Stop All and below the battery minimum/);
    expect(connectivityStrings('ar').toggleDesc.emergency).toMatch(/يتوقف مع «إيقاف الكل» وتحت الحد الأدنى للبطارية/);
    expect(connectivityStrings('ur').toggleDesc.emergency).toMatch(/«سب روکیں» پر اور کم از کم بیٹری سے نیچے رک جاتا ہے/);
  });
});

describe('status line names the controls that are on', () => {
  it.each(LANGS)('%s', (lang) => {
    const s = connectivityStrings(lang);
    expect(controlsOnLine(s, { groupRelay: false, community: false, helpGroups: false, emergency: false })).toBe(s.volAllOff);
    const line = controlsOnLine(s, { groupRelay: true, community: false, helpGroups: false, emergency: true });
    expect(line).toContain(s.toggleLabel.groupRelay);
    expect(line).toContain(s.toggleLabel.emergency);
    expect(line).not.toContain(s.toggleLabel.community);
    expect(line).not.toContain(s.toggleLabel.helpGroups);
  });
});

describe('the first-time screen and the Settings card show the four independent controls', () => {
  it('the consent screen lists the four controls in the helping section, sub-options follow their control', () => {
    const sheet = read('src/components/mesh/RelayConsentSheet.tsx');
    expect(sheet).toMatch(/keys: \['groupRelay', 'mailbox', 'community', 'courier', 'station', 'helpGroups', 'bitchatTunnel', 'emergency'\]/);
    expect(sheet).toMatch(/SUB_OPTION_PARENT/);
    expect(sheet).toMatch(/mailbox: \(c\) => c\.groupRelay/);
    expect(sheet).toMatch(/bitchatTunnel: \(c\) => c\.bitchat && c\.helpGroups/);
  });

  it('Settings has a switch for each of the four controls (relay section) and the truthful status line (card)', () => {
    // B3.4 RC: the switches moved to the one relay section, each with its status; the card keeps the status line.
    const card = read('src/components/mesh/VolunteerRelayCard.tsx');
    const sec = read('src/components/mesh/RelayControlsSection.tsx');
    for (const k of FOUR) expect(sec).toContain(`k: '${k}'`);
    expect(sec).toMatch(/testID=\{`relay-switch-\$\{c\}`\}/);
    expect(card).toMatch(/controlsOnLine\(s, /);
    expect(sec).toMatch(/setGroupRelayEnabled\(v\)/);
    expect(sec).toMatch(/setEmergencyRelayEnabled\(v\)/);
    expect(sec).toMatch(/setCommunityRelayFromSettings\(v\)/);
    expect(sec).toMatch(/setHelpMyGroupsEnabled\(v\)/);
  });
});
