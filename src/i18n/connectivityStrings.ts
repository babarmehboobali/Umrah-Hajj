/**
 * B3.2 (owner clarification 2026-12-02: connectivity consent and volunteer relay limits) and relay-audit H2/H3 text.
 * Small table, not the 26-locale tables: en complete, ar/ur human-written, every other language falls back to English
 * (same convention as step3Strings / qaPolish1201 / settingsTree140).
 */
import type { SupportedLanguage } from '@/types';

export interface ConnectivityStrings {
  /** H3: BitChat replies are public broadcasts; other networks cannot reply in this build. */
  foreignPublicConfirmTitle: string;
  foreignPublicConfirmBody: string;
  foreignPublicConfirmYes: string;
  foreignNotSent: string;
  foreignReplyUnavailable: string;
  foreignPublicBanner: string;
  foreignPostedPublic: string;
  /** B3.2: first-time connectivity consent screen. */
  consentTitle: string;
  consentIntro: string;
  consentDisclosures: string[];
  consentAgree: string;
  consentNotNow: string;
  consentSectionOwn: string;
  consentSectionHelp: string;
  consentSectionPublic: string;
  toggleLabel: Record<ConsentToggleKey, string>;
  toggleDesc: Record<ConsentToggleKey, string>;
  /** B3.2: Settings, volunteer relaying card. */
  volTitle: string;
  volToday: string;
  volMetered: string;
  volUnmetered: string;
  volSos: string;
  volUsedOf: string;
  volUsedNoLimit: string;
  volRemaining: string;
  volActive: string;
  /** B3.4 task A (device D3): status line when no helping switch is on. */
  volAllOff: string;
  /** B3.4 (owner decision 2026-12-03): which of the four relay controls are switched on ('{list}'), the list separator, the card's switch heading. */
  volControlsOn: string;
  volListSep: string;
  volControlsTitle: string;
  /** B3.4 task A (device D3): less of today's metered allowance is left than the next frame needs. */
  volTooLittleLeft: string;
  /** B3.4 review finding: a data-only pause while a radio control (no data) keeps helping ('{reason}': why). */
  volRadioOnly: string;
  volPaused: string;
  volReason: Record<VolunteerReasonKey, string>;
  volStopAll: string;
  volStopAllConfirm: string;
  volResume: string;
  volStopped: string;
  volLimits: string;
  volLimitMetered: string;
  volLimitUnmetered: string;
  volLimitBattery: string;
  volLimitSos: string;
  volUnlimited: string;
  volReset: string;
  volReview: string;
  volWithdraw: string;
  volWithdrawConfirm: string;
  volNoConsent: string;
  volGiveConsent: string;
  volHelpGroups: string;
  volHelpGroupsDesc: string;
  volTunnel: string;
  volTunnelDesc: string;
  volPersonalNote: string;
  /** B3.3 item 10: per-user switch for hotspots / MiFi that Android reports as unmetered. */
  volTreatWifiMetered: string;
  volTreatWifiMeteredDesc: string;
  /** B3.3 item 15: the internet-bridge switch in a build where the bridge cannot run (release, security hold). */
  bridgeNotInBuild: string;
  /** B3.4 UI3: after 'Internet gateway' in 'Switched on: …' while the release security hold keeps it from running. */
  volGatewayHeld: string;
  /** Step 3 round 2 review (RangeNoticeBanner.tsx:70): the range notice intro follows the real bridge and relay state. */
  rangeBridgeOn: string;
  rangeBridgeOff: string;
  rangeRelayOn: string;
  rangeRelayOff: string;
}

export type ConsentToggleKey = 'ownBridge' | 'mobileData' | 'groupRelay' | 'community' | 'helpGroups' | 'emergency' | 'courier' | 'mailbox' | 'station' | 'bitchat' | 'bitchatTunnel' | 'nostr';
export type VolunteerReasonKey =
  | 'ledger_not_ready' | 'storage_corrupt' | 'storage_write_failed' | 'no_consent' | 'consent_withdrawn' | 'consent_outdated'
  | 'stopped_by_user' | 'battery_unknown' | 'battery_low' | 'allowance_exhausted' | 'unmetered_cap_reached' | 'sos_cap_reached'
  | 'peer_rate_limited' | 'global_rate_limited' | 'invalid_request' | 'power_saver';

const en: ConnectivityStrings = {
  foreignPublicConfirmTitle: 'Post publicly?',
  foreignPublicConfirmBody: 'BitChat has no private messages. This reply is broadcast to everyone nearby who uses BitChat, not only to this person.',
  foreignPublicConfirmYes: 'Post publicly',
  foreignNotSent: 'Not sent. No BitChat phone is in range or BitChat is off. Your text is kept.',
  foreignReplyUnavailable: 'Replies to this network are not available in this version. Nothing you type here would be sent.',
  foreignPublicBanner: 'Public: everyone nearby on BitChat can read your replies.',
  foreignPostedPublic: 'Posted publicly on BitChat',
  consentTitle: 'Stay connected and help others',
  consentIntro: 'These features keep you in touch and let your phone help other pilgrims. They are proposed ON. Switch off anything you do not want, then tap Agree & Continue. You can change each one at any time in Settings.',
  consentDisclosures: [
    'Community forwarding: helping others has four separate switches below: Offline group relay, Offline community relay, Internet gateway and Emergency relay. Each one carries other people\'s encrypted messages, which you cannot read, and each one is your choice. With any or all of them off, your own messages, including your group messages, still send and arrive.',
    'Battery: helping others uses extra battery. It stops when the battery is below 40 %, also while charging. Stop All in Settings pauses every helping switch at once.',
    'Storage: messages carried for others are kept on this phone for a few hours, encrypted, then deleted.',
    'Mobile data: helping others uses at most 100 MB a day on mobile data or metered Wi-Fi, then pauses until tomorrow or until you are on unmetered Wi-Fi, which has no daily limit. Your operator may charge for mobile data. Other people\'s SOS and emergency location may then still use a separate 5 MB a day emergency reserve. A phone hotspot or pocket Wi-Fi router may be reported as unmetered Wi-Fi: switch on \'Treat Wi-Fi as metered\' in Settings so the daily limit applies there too. Offline relaying over Bluetooth, Nearby or local Wi-Fi uses no mobile data and never counts toward this limit.',
    'Your own messages, calls and SOS always come first and never count toward the volunteer limit.',
    'This app never turns Bluetooth or Wi-Fi on by itself and follows Android\'s permissions.',
    'Until you agree, nothing is carried for anyone. Your own messaging works either way.',
  ],
  consentAgree: 'Agree & Continue',
  consentNotNow: 'Not now',
  consentSectionOwn: 'Your own messages',
  consentSectionHelp: 'Helping others (volunteer)',
  consentSectionPublic: 'Public networks',
  toggleLabel: {
    ownBridge: 'Your messages over the internet',
    mobileData: 'Use mobile data',
    groupRelay: 'Offline group relay',
    helpGroups: 'Internet gateway',
    community: 'Offline community relay',
    emergency: 'Emergency relay',
    courier: 'Smart Courier',
    mailbox: 'Group mailbox',
    station: 'Charging relay station',
    bitchat: 'BitChat nearby (public)',
    bitchatTunnel: 'Carry BitChat for others',
    nostr: 'Nostr public posts (internet)',
  },
  toggleDesc: {
    ownBridge: 'When internet is available, your own messages can also travel through the SmartPath internet bridge.',
    mobileData: 'Lets internet features use mobile data when there is no Wi-Fi. Your operator may charge for it.',
    groupRelay: 'Pass your group members\' encrypted messages on to other members over Bluetooth, Nearby or local Wi-Fi, so they reach people out of each other\'s range. Uses no mobile data. If you switch it off, this phone does not pass other members\' messages along; your own group messages still send and arrive, but group delivery can be slower where phones are sparse.',
    helpGroups: 'When you have internet, carry other people\'s encrypted messages to and from the internet: your group members who have none, and other groups when Offline community relay is on. Counts toward the daily 100 MB limit on mobile data or metered Wi-Fi. Passing on BitChat for others also needs this switch.',
    community: 'Carry encrypted messages of other groups and strangers over Bluetooth, Nearby or local Wi-Fi. You cannot read them. Uses no mobile data.',
    emergency: 'Pass on other people\'s SOS, SOS cancel and emergency location before anything else, on every route, even with the other helping switches off. Over the internet it may use the separate 5 MB a day emergency reserve after the 100 MB. It pauses with Stop All and below the battery minimum, like every helping switch.',
    courier: 'Carry sealed messages for other people\'s friends until you meet someone who can deliver them. You cannot read them.',
    mailbox: 'While charging, keep your group\'s encrypted messages longer for members who are out of range. Uses some storage. Works only with Offline group relay on.',
    station: 'While charging, use the strongest radio setting so more phones are reached. Uses more power, only while plugged in.',
    bitchat: 'See and send BitChat messages over Bluetooth. Everything on BitChat is PUBLIC: anyone nearby can read it. Not private.',
    bitchatTunnel: 'Pass strangers\' public BitChat messages through our mesh so they reach further. Volunteer forwarding.',
    nostr: 'Connect to public Nostr relays on the internet for public posts you choose to send. Public, not private.',
  },
  volTitle: 'Volunteer relaying',
  volToday: 'Used today for others',
  volMetered: 'Mobile data and metered Wi-Fi',
  volUnmetered: 'Unmetered Wi-Fi',
  volSos: 'Emergency reserve (other people\'s SOS)',
  volUsedOf: '{used} of {limit}',
  volUsedNoLimit: '{used} (no daily limit)',
  volRemaining: '{left} left today',
  volActive: 'Helping others now',
  volAllOff: 'Every helping switch is off',
  volControlsOn: 'Switched on: {list}',
  volListSep: ', ',
  volControlsTitle: 'What this phone helps with',
  volTooLittleLeft: 'Not enough of today\'s mobile data limit is left for the next message. Resumes on unmetered Wi-Fi or tomorrow.',
  volRadioOnly: 'Helping nearby phones over Bluetooth, Nearby or local Wi-Fi (no mobile data). Helping over the internet is paused: {reason}',
  volPaused: 'Paused',
  volReason: {
    ledger_not_ready: 'Starting up',
    storage_corrupt: 'Settings could not be read. Agree again to resume.',
    storage_write_failed: 'Usage could not be saved. Paused to be safe.',
    no_consent: 'You have not agreed to help others',
    consent_withdrawn: 'You withdrew your consent',
    consent_outdated: 'Please review the updated terms',
    stopped_by_user: 'You stopped all volunteer relaying',
    battery_unknown: 'Battery level unknown',
    battery_low: 'Battery below your minimum',
    power_saver: 'Power Saver is on. Helping others resumes when you turn it off.',
    allowance_exhausted: 'Today\'s mobile data limit is used up. Resumes on unmetered Wi-Fi or tomorrow.',
    unmetered_cap_reached: 'Today\'s Wi-Fi limit is used up',
    sos_cap_reached: 'Emergency reserve used up for today',
    peer_rate_limited: 'Busy',
    global_rate_limited: 'Busy',
    invalid_request: 'Paused',
  },
  volStopAll: 'Stop All Volunteer Relaying',
  volStopAllConfirm: 'Stop carrying messages for anyone else, right now? Your own messages, calls and SOS keep working.',
  volResume: 'Resume volunteer relaying',
  volStopped: 'Stopped. Nothing is carried for anyone until you resume.',
  volLimits: 'Limits',
  volLimitMetered: 'Daily limit on mobile data and metered Wi-Fi',
  volLimitUnmetered: 'Daily limit on unmetered Wi-Fi',
  volLimitBattery: 'Minimum battery',
  volLimitSos: 'Daily emergency reserve for other people\'s SOS',
  volUnlimited: 'Unlimited',
  volReset: 'Reset limits to defaults',
  volReview: 'Review connectivity choices',
  volWithdraw: 'Withdraw consent',
  volWithdrawConfirm: 'Withdraw your consent to help others? Every helping feature switches off. Your own messaging keeps working.',
  volNoConsent: 'You have not agreed to help others. Nothing is carried for anyone.',
  volGiveConsent: 'Review and agree',
  volHelpGroups: 'Internet gateway',
  volHelpGroupsDesc: 'When you have internet, carry other people\'s encrypted messages to and from the internet for those who have none.',
  volTunnel: 'Carry BitChat for others',
  volTunnelDesc: 'Pass strangers\' public BitChat messages through our mesh.',
  volPersonalNote: 'Your own messages and calls are never counted here.',
  volTreatWifiMetered: 'Treat Wi-Fi as metered',
  volTreatWifiMeteredDesc: 'For a phone hotspot or pocket Wi-Fi router that runs on mobile data. Helping others on any Wi-Fi then counts toward the daily mobile data limit.',
  bridgeNotInBuild: 'Not running in this version: internet relaying is switched off until per-phone security keys are in service. Your choice is saved.',
  volGatewayHeld: ' (saved; not running in this version)',
  rangeBridgeOn: 'The internet bridge is on for your own messages.',
  rangeBridgeOff: 'The internet bridge is off.',
  rangeRelayOn: 'You agreed to help carry other people\'s encrypted messages; you cannot read them. You can turn it off below.',
  rangeRelayOff: 'Carrying other people\'s encrypted messages is off; turn it on below if you want to help.',
};

const ar: ConnectivityStrings = {
  foreignPublicConfirmTitle: 'النشر للعموم؟',
  foreignPublicConfirmBody: 'لا يدعم BitChat الرسائل الخاصة. سيُبث هذا الرد إلى كل من يستخدم BitChat بالقرب منك، وليس إلى هذا الشخص وحده.',
  foreignPublicConfirmYes: 'انشر للعموم',
  foreignNotSent: 'لم يُرسل. لا يوجد هاتف BitChat في النطاق أو أن BitChat متوقف. نصك محفوظ.',
  foreignReplyUnavailable: 'الرد على هذه الشبكة غير متاح في هذا الإصدار. لن يُرسل أي شيء تكتبه هنا.',
  foreignPublicBanner: 'عام: يستطيع كل من حولك على BitChat قراءة ردودك.',
  foreignPostedPublic: 'نُشر للعموم على BitChat',
  consentTitle: 'ابقَ على اتصال وساعد الآخرين',
  consentIntro: 'هذه الميزات تبقيك على تواصل وتتيح لهاتفك مساعدة الحجاج الآخرين. وهي مقترحة مفعّلة. أوقف ما لا تريده ثم اضغط «موافق ومتابعة». يمكنك تغيير كل منها في أي وقت من الإعدادات.',
  consentDisclosures: [
    'إعادة التوجيه المجتمعي: لمساعدة الآخرين أربعة مفاتيح منفصلة أدناه: ترحيل المجموعة دون إنترنت، والترحيل المجتمعي دون إنترنت، وبوابة الإنترنت، وترحيل الطوارئ. كل منها يحمل رسائل مشفّرة لأشخاص آخرين لا يمكنك قراءتها، وكل منها اختيارك. حتى مع إيقاف بعضها أو جميعها تظل رسائلك الخاصة، ومنها رسائل مجموعتك، تُرسل وتصل.',
    'البطارية: مساعدة الآخرين تستهلك بطارية إضافية، وتتوقف عندما تقل البطارية عن 40٪، حتى أثناء الشحن. يوقف زر «إيقاف كل الترحيل التطوعي» في الإعدادات كل مفاتيح المساعدة دفعة واحدة.',
    'التخزين: تُحفظ الرسائل المحمولة للآخرين على هذا الهاتف بضع ساعات مشفّرة ثم تُحذف.',
    'بيانات الجوال: تستخدم مساعدة الآخرين 100 ميغابايت يوميًا كحد أقصى على بيانات الجوال أو شبكات Wi-Fi المحدودة، ثم تتوقف حتى الغد أو حتى تتصل بشبكة Wi-Fi غير محدودة لا حد يوميًا لها. قد يفرض مشغّل الشبكة رسومًا على بيانات الجوال. بعد ذلك يمكن أن تستخدم نداءات الاستغاثة والمواقع الطارئة للآخرين احتياطي طوارئ منفصلًا قدره 5 ميغابايت يوميًا. قد تظهر نقطة اتصال الهاتف أو جهاز Wi-Fi الجيبي كشبكة Wi-Fi غير محدودة: فعّل «اعتبار Wi-Fi محدودًا» في الإعدادات ليُطبق الحد اليومي عليها أيضًا. الترحيل دون إنترنت عبر البلوتوث أو Nearby أو شبكة Wi-Fi المحلية لا يستخدم بيانات الجوال ولا يُحتسب أبدًا من هذا الحد.',
    'رسائلك ومكالماتك ونداء الاستغاثة الخاص بك لها الأولوية دائمًا ولا تُحتسب أبدًا من حد التطوع.',
    'لا يشغّل هذا التطبيق البلوتوث أو Wi-Fi من تلقاء نفسه، ويلتزم بأذونات أندرويد.',
    'لا يُحمل أي شيء لأحد قبل موافقتك. ورسائلك الخاصة تعمل في الحالتين.',
  ],
  consentAgree: 'موافق ومتابعة',
  consentNotNow: 'ليس الآن',
  consentSectionOwn: 'رسائلك الخاصة',
  consentSectionHelp: 'مساعدة الآخرين (تطوع)',
  consentSectionPublic: 'شبكات عامة',
  toggleLabel: {
    ownBridge: 'رسائلك عبر الإنترنت',
    mobileData: 'استخدام بيانات الجوال',
    groupRelay: 'ترحيل المجموعة دون إنترنت',
    helpGroups: 'بوابة الإنترنت',
    community: 'الترحيل المجتمعي دون إنترنت',
    emergency: 'ترحيل الطوارئ',
    courier: 'الساعي الذكي',
    mailbox: 'صندوق بريد المجموعة',
    station: 'محطة ترحيل أثناء الشحن',
    bitchat: 'BitChat القريب (عام)',
    bitchatTunnel: 'نقل BitChat للآخرين',
    nostr: 'منشورات Nostr العامة (إنترنت)',
  },
  toggleDesc: {
    ownBridge: 'عند توفر الإنترنت يمكن لرسائلك أن تمر أيضًا عبر جسر SmartPath على الإنترنت.',
    mobileData: 'يسمح لميزات الإنترنت باستخدام بيانات الجوال عند عدم توفر Wi-Fi. قد يفرض المشغّل رسومًا.',
    groupRelay: 'مرّر رسائل أعضاء مجموعتك المشفّرة إلى الأعضاء الآخرين عبر البلوتوث أو Nearby أو شبكة Wi-Fi المحلية، لتصل إلى من هم خارج نطاق بعضهم. لا يستخدم بيانات الجوال. إذا أوقفته فلن يمرّر هذا الهاتف رسائل الأعضاء الآخرين؛ تظل رسائل مجموعتك الخاصة تُرسل وتصل، لكن قد يصبح وصول رسائل المجموعة أبطأ حيث تقل الهواتف.',
    helpGroups: 'عندما يتوفر لديك إنترنت، احمل رسائل الآخرين المشفّرة من الإنترنت وإليه: أعضاء مجموعتك الذين لا يملكونه، والمجموعات الأخرى عند تفعيل الترحيل المجتمعي دون إنترنت. يُحتسب من الحد اليومي البالغ 100 ميغابايت على بيانات الجوال أو Wi-Fi المحدود. تمرير BitChat للآخرين يحتاج هذا المفتاح أيضًا.',
    community: 'احمل الرسائل المشفّرة لمجموعات أخرى ولغرباء عبر البلوتوث أو Nearby أو شبكة Wi-Fi المحلية. لا يمكنك قراءتها. لا يستخدم بيانات الجوال.',
    emergency: 'مرّر نداءات الاستغاثة للآخرين وإلغاءها ومواقعهم الطارئة قبل أي شيء آخر، عبر كل الطرق، حتى مع إيقاف مفاتيح المساعدة الأخرى. عبر الإنترنت يمكنه استخدام احتياطي الطوارئ المنفصل البالغ 5 ميغابايت يوميًا بعد استنفاد 100 ميغابايت. يتوقف مع «إيقاف الكل» وتحت الحد الأدنى للبطارية، مثل كل مفاتيح المساعدة.',
    courier: 'احمل رسائل مختومة لأصدقاء أشخاص آخرين حتى تلتقي بمن يستطيع إيصالها. لا يمكنك قراءتها.',
    mailbox: 'أثناء الشحن، احتفظ برسائل مجموعتك المشفّرة مدة أطول للأعضاء خارج النطاق. يستخدم بعض التخزين. يعمل فقط عند تفعيل ترحيل المجموعة دون إنترنت.',
    station: 'أثناء الشحن، استخدم أقوى إعداد للراديو للوصول إلى هواتف أكثر. يستهلك طاقة أكثر أثناء الشحن فقط.',
    bitchat: 'شاهد وأرسل رسائل BitChat عبر البلوتوث. كل ما في BitChat عام: يستطيع أي شخص قريب قراءته. ليس خاصًا.',
    bitchatTunnel: 'مرّر رسائل BitChat العامة للغرباء عبر شبكتنا لتصل أبعد. إعادة توجيه تطوعية.',
    nostr: 'اتصل بخوادم Nostr العامة على الإنترنت للمنشورات العامة التي تختار إرسالها. عامة وليست خاصة.',
  },
  volTitle: 'الترحيل التطوعي',
  volToday: 'المستخدم اليوم للآخرين',
  volMetered: 'بيانات الجوال وWi-Fi المحدود',
  volUnmetered: 'Wi-Fi غير المحدود',
  volSos: 'احتياطي الطوارئ (استغاثة الآخرين)',
  volUsedOf: '{used} من {limit}',
  volUsedNoLimit: '{used} (بلا حد يومي)',
  volRemaining: 'متبقٍ اليوم {left}',
  volActive: 'تساعد الآخرين الآن',
  volAllOff: 'جميع مفاتيح المساعدة مطفأة',
  volControlsOn: 'مفعّل: {list}',
  volListSep: '، ',
  volControlsTitle: 'ما يساعد به هذا الهاتف',
  volTooLittleLeft: 'ما تبقّى من حد بيانات الجوال لليوم لا يكفي للرسالة التالية. يُستأنف على Wi-Fi غير محدود أو غدًا.',
  volRadioOnly: 'تساعد الهواتف القريبة عبر البلوتوث أو Nearby أو شبكة Wi-Fi المحلية (دون بيانات الجوال). المساعدة عبر الإنترنت متوقفة مؤقتًا: {reason}',
  volPaused: 'متوقف مؤقتًا',
  volReason: {
    ledger_not_ready: 'جارٍ البدء',
    storage_corrupt: 'تعذرت قراءة الإعدادات. وافق مجددًا للاستئناف.',
    storage_write_failed: 'تعذر حفظ الاستخدام. أُوقف احتياطًا.',
    no_consent: 'لم توافق على مساعدة الآخرين',
    consent_withdrawn: 'سحبت موافقتك',
    consent_outdated: 'يرجى مراجعة الشروط المحدّثة',
    stopped_by_user: 'أوقفت كل الترحيل التطوعي',
    battery_unknown: 'مستوى البطارية غير معروف',
    battery_low: 'البطارية أقل من الحد الأدنى الذي حددته',
    power_saver: 'وضع توفير الطاقة مفعّل. تُستأنف مساعدة الآخرين عند إيقافه.',
    allowance_exhausted: 'استُنفد حد بيانات الجوال لليوم. يُستأنف على Wi-Fi غير محدود أو غدًا.',
    unmetered_cap_reached: 'استُنفد حد Wi-Fi لليوم',
    sos_cap_reached: 'استُنفد احتياطي الطوارئ لليوم',
    peer_rate_limited: 'مشغول',
    global_rate_limited: 'مشغول',
    invalid_request: 'متوقف مؤقتًا',
  },
  volStopAll: 'إيقاف كل الترحيل التطوعي',
  volStopAllConfirm: 'إيقاف حمل الرسائل لأي شخص آخر الآن؟ رسائلك ومكالماتك ونداء الاستغاثة تستمر في العمل.',
  volResume: 'استئناف الترحيل التطوعي',
  volStopped: 'متوقف. لا يُحمل أي شيء لأحد حتى تستأنف.',
  volLimits: 'الحدود',
  volLimitMetered: 'الحد اليومي على بيانات الجوال وWi-Fi المحدود',
  volLimitUnmetered: 'الحد اليومي على Wi-Fi غير المحدود',
  volLimitBattery: 'الحد الأدنى للبطارية',
  volLimitSos: 'احتياطي الطوارئ اليومي لاستغاثة الآخرين',
  volUnlimited: 'غير محدود',
  volReset: 'إعادة الحدود إلى الافتراضي',
  volReview: 'مراجعة خيارات الاتصال',
  volWithdraw: 'سحب الموافقة',
  volWithdrawConfirm: 'سحب موافقتك على مساعدة الآخرين؟ ستتوقف كل ميزات المساعدة، وتستمر رسائلك الخاصة في العمل.',
  volNoConsent: 'لم توافق على مساعدة الآخرين. لا يُحمل أي شيء لأحد.',
  volGiveConsent: 'مراجعة وموافقة',
  volHelpGroups: 'بوابة الإنترنت',
  volHelpGroupsDesc: 'عندما يتوفر لديك إنترنت، احمل رسائل الآخرين المشفّرة من الإنترنت وإليه لمن لا يملكه.',
  volTunnel: 'نقل BitChat للآخرين',
  volTunnelDesc: 'مرّر رسائل BitChat العامة للغرباء عبر شبكتنا.',
  volPersonalNote: 'رسائلك ومكالماتك لا تُحتسب هنا أبدًا.',
  volTreatWifiMetered: 'اعتبار Wi-Fi محدودًا',
  volTreatWifiMeteredDesc: 'لنقطة اتصال الهاتف أو جهاز Wi-Fi الجيبي الذي يعمل ببيانات الجوال. عندها تُحتسب مساعدة الآخرين على أي شبكة Wi-Fi من حد بيانات الجوال اليومي.',
  bridgeNotInBuild: 'لا يعمل في هذا الإصدار: الترحيل عبر الإنترنت متوقف حتى تبدأ العمل مفاتيح الأمان الخاصة بكل هاتف. اختيارك محفوظ.',
  volGatewayHeld: ' (محفوظ؛ لا يعمل في هذا الإصدار)',
  rangeBridgeOn: 'جسر الإنترنت مفعّل لرسائلك.',
  rangeBridgeOff: 'جسر الإنترنت متوقف.',
  rangeRelayOn: 'وافقت على المساعدة في نقل رسائل الآخرين المشفّرة، ولا يمكنك قراءتها. يمكنك إيقافه أدناه.',
  rangeRelayOff: 'نقل رسائل الآخرين المشفّرة متوقف؛ فعّله أدناه إن أردت المساعدة.',
};

const ur: ConnectivityStrings = {
  foreignPublicConfirmTitle: 'سب کے لیے پوسٹ کریں؟',
  foreignPublicConfirmBody: 'BitChat میں نجی پیغام نہیں ہوتے۔ یہ جواب آس پاس BitChat استعمال کرنے والے ہر شخص تک نشر ہوگا، صرف اس شخص تک نہیں۔',
  foreignPublicConfirmYes: 'سب کے لیے پوسٹ کریں',
  foreignNotSent: 'نہیں بھیجا گیا۔ کوئی BitChat فون رینج میں نہیں یا BitChat بند ہے۔ آپ کا متن محفوظ ہے۔',
  foreignReplyUnavailable: 'اس نیٹ ورک کو جواب دینا اس ورژن میں دستیاب نہیں۔ یہاں لکھا ہوا کچھ بھی نہیں بھیجا جائے گا۔',
  foreignPublicBanner: 'عوامی: آس پاس BitChat پر ہر کوئی آپ کے جواب پڑھ سکتا ہے۔',
  foreignPostedPublic: 'BitChat پر سب کے لیے پوسٹ کیا گیا',
  consentTitle: 'جڑے رہیں اور دوسروں کی مدد کریں',
  consentIntro: 'یہ فیچرز آپ کو رابطے میں رکھتے ہیں اور آپ کے فون کو دوسرے حاجیوں کی مدد کرنے دیتے ہیں۔ یہ آن کی تجویز کے ساتھ دکھائے گئے ہیں۔ جو نہیں چاہیے اسے بند کریں، پھر «متفق ہوں اور جاری رکھیں» دبائیں۔ ہر ایک کو کسی بھی وقت سیٹنگز میں بدل سکتے ہیں۔',
  consentDisclosures: [
    'کمیونٹی فارورڈنگ: دوسروں کی مدد کے لیے نیچے چار الگ سوئچ ہیں: آف لائن گروپ ریلے، آف لائن کمیونٹی ریلے، انٹرنیٹ گیٹ وے اور ایمرجنسی ریلے۔ ہر ایک دوسرے لوگوں کے انکرپٹڈ پیغامات لے جاتا ہے جنہیں آپ نہیں پڑھ سکتے، اور ہر ایک آپ کی مرضی ہے۔ ان میں سے کچھ یا سب بند ہوں تب بھی آپ کے اپنے پیغامات، بشمول آپ کے گروپ پیغامات، جاتے اور آتے رہتے ہیں۔',
    'بیٹری: دوسروں کی مدد میں اضافی بیٹری لگتی ہے۔ بیٹری 40٪ سے کم ہو تو یہ رک جاتی ہے، چارجنگ کے دوران بھی۔ سیٹنگز میں «تمام رضاکارانہ ریلے روکیں» مدد کے تمام سوئچ ایک ساتھ روک دیتا ہے۔',
    'اسٹوریج: دوسروں کے لیے لے جائے گئے پیغامات اس فون پر چند گھنٹے انکرپٹڈ رہتے ہیں، پھر حذف ہو جاتے ہیں۔',
    'موبائل ڈیٹا: دوسروں کی مدد موبائل ڈیٹا یا میٹرڈ Wi-Fi پر روزانہ زیادہ سے زیادہ 100 MB استعمال کرتی ہے، پھر کل تک یا اَن میٹرڈ Wi-Fi ملنے تک رک جاتی ہے، جس کی کوئی روزانہ حد نہیں۔ آپ کا آپریٹر موبائل ڈیٹا کے پیسے لے سکتا ہے۔ اس کے بعد بھی دوسروں کے SOS اور ہنگامی مقام روزانہ 5 MB کا الگ ایمرجنسی ریزرو استعمال کر سکتے ہیں۔ فون کا ہاٹ اسپاٹ یا جیبی Wi-Fi راؤٹر اَن میٹرڈ Wi-Fi کے طور پر دکھ سکتا ہے: سیٹنگز میں «Wi-Fi کو میٹرڈ سمجھیں» آن کریں تاکہ وہاں بھی روزانہ حد لاگو ہو۔ بلوٹوتھ، Nearby یا مقامی Wi-Fi پر آف لائن ریلے موبائل ڈیٹا استعمال نہیں کرتا اور کبھی اس حد میں شمار نہیں ہوتا۔',
    'آپ کے اپنے پیغامات، کالز اور SOS ہمیشہ پہلے آتے ہیں اور کبھی رضاکارانہ حد میں شمار نہیں ہوتے۔',
    'یہ ایپ خود کبھی بلوٹوتھ یا Wi-Fi آن نہیں کرتی اور اینڈرائیڈ کی اجازتوں کی پابندی کرتی ہے۔',
    'آپ کی رضامندی سے پہلے کسی کے لیے کچھ نہیں لے جایا جاتا۔ آپ کے اپنے پیغامات دونوں صورتوں میں چلتے ہیں۔',
  ],
  consentAgree: 'متفق ہوں اور جاری رکھیں',
  consentNotNow: 'ابھی نہیں',
  consentSectionOwn: 'آپ کے اپنے پیغامات',
  consentSectionHelp: 'دوسروں کی مدد (رضاکارانہ)',
  consentSectionPublic: 'عوامی نیٹ ورکس',
  toggleLabel: {
    ownBridge: 'انٹرنیٹ پر آپ کے پیغامات',
    mobileData: 'موبائل ڈیٹا استعمال کریں',
    groupRelay: 'آف لائن گروپ ریلے',
    helpGroups: 'انٹرنیٹ گیٹ وے',
    community: 'آف لائن کمیونٹی ریلے',
    emergency: 'ایمرجنسی ریلے',
    courier: 'اسمارٹ کورئیر',
    mailbox: 'گروپ میل باکس',
    station: 'چارجنگ ریلے اسٹیشن',
    bitchat: 'قریبی BitChat (عوامی)',
    bitchatTunnel: 'دوسروں کے لیے BitChat لے جائیں',
    nostr: 'Nostr عوامی پوسٹس (انٹرنیٹ)',
  },
  toggleDesc: {
    ownBridge: 'انٹرنیٹ دستیاب ہو تو آپ کے اپنے پیغامات SmartPath انٹرنیٹ برج سے بھی جا سکتے ہیں۔',
    mobileData: 'Wi-Fi نہ ہو تو انٹرنیٹ فیچرز کو موبائل ڈیٹا استعمال کرنے دیتا ہے۔ آپریٹر پیسے لے سکتا ہے۔',
    groupRelay: 'اپنے گروپ کے ارکان کے انکرپٹڈ پیغامات بلوٹوتھ، Nearby یا مقامی Wi-Fi پر دوسرے ارکان تک آگے بڑھائیں، تاکہ ایک دوسرے کی رینج سے باہر لوگوں تک پہنچیں۔ موبائل ڈیٹا استعمال نہیں ہوتا۔ اگر آپ اسے بند کریں تو یہ فون دوسرے ارکان کے پیغامات آگے نہیں بڑھائے گا؛ آپ کے اپنے گروپ پیغامات پھر بھی جاتے اور آتے رہیں گے، لیکن جہاں فون کم ہوں وہاں گروپ پیغامات دیر سے پہنچ سکتے ہیں۔',
    helpGroups: 'جب آپ کے پاس انٹرنیٹ ہو تو دوسروں کے انکرپٹڈ پیغامات انٹرنیٹ سے اور انٹرنیٹ تک لے جائیں: اپنے گروپ کے اُن ارکان کے جن کے پاس انٹرنیٹ نہیں، اور آف لائن کمیونٹی ریلے آن ہو تو دوسرے گروپس کے۔ موبائل ڈیٹا یا میٹرڈ Wi-Fi پر روزانہ 100 MB کی حد میں شمار ہوتا ہے۔ دوسروں کے لیے BitChat آگے بڑھانے کو بھی یہ سوئچ چاہیے۔',
    community: 'دوسرے گروپس اور اجنبیوں کے انکرپٹڈ پیغامات بلوٹوتھ، Nearby یا مقامی Wi-Fi پر لے جائیں۔ آپ انہیں نہیں پڑھ سکتے۔ موبائل ڈیٹا استعمال نہیں ہوتا۔',
    emergency: 'دوسروں کے SOS، SOS کی منسوخی اور ہنگامی مقام ہر چیز سے پہلے، ہر راستے سے آگے بڑھائیں، چاہے مدد کے باقی سوئچ بند ہوں۔ انٹرنیٹ پر 100 MB ختم ہونے کے بعد یہ روزانہ 5 MB کا الگ ایمرجنسی ریزرو استعمال کر سکتا ہے۔ مدد کے ہر سوئچ کی طرح یہ بھی «سب روکیں» پر اور کم از کم بیٹری سے نیچے رک جاتا ہے۔',
    courier: 'دوسرے لوگوں کے دوستوں کے لیے سیل شدہ پیغامات اُس وقت تک لے جائیں جب تک کوئی پہنچانے والا نہ ملے۔ آپ انہیں نہیں پڑھ سکتے۔',
    mailbox: 'چارجنگ کے دوران رینج سے باہر ارکان کے لیے اپنے گروپ کے انکرپٹڈ پیغامات زیادہ دیر رکھیں۔ کچھ اسٹوریج لگتی ہے۔ صرف آف لائن گروپ ریلے آن ہونے پر کام کرتا ہے۔',
    station: 'چارجنگ کے دوران سب سے طاقتور ریڈیو سیٹنگ استعمال کریں تاکہ زیادہ فونز تک پہنچا جا سکے۔ صرف چارجنگ کے دوران زیادہ بجلی۔',
    bitchat: 'بلوٹوتھ پر BitChat پیغامات دیکھیں اور بھیجیں۔ BitChat پر سب کچھ عوامی ہے: قریب کوئی بھی پڑھ سکتا ہے۔ نجی نہیں۔',
    bitchatTunnel: 'اجنبیوں کے عوامی BitChat پیغامات ہمارے میش سے گزاریں تاکہ دور تک پہنچیں۔ رضاکارانہ فارورڈنگ۔',
    nostr: 'آپ کی بھیجی ہوئی عوامی پوسٹس کے لیے انٹرنیٹ پر عوامی Nostr ریلے سے جڑیں۔ عوامی، نجی نہیں۔',
  },
  volTitle: 'رضاکارانہ ریلے',
  volToday: 'آج دوسروں کے لیے استعمال',
  volMetered: 'موبائل ڈیٹا اور میٹرڈ Wi-Fi',
  volUnmetered: 'اَن میٹرڈ Wi-Fi',
  volSos: 'ایمرجنسی ریزرو (دوسروں کا SOS)',
  volUsedOf: '{limit} میں سے {used}',
  volUsedNoLimit: '{used} (کوئی روزانہ حد نہیں)',
  volRemaining: 'آج {left} باقی',
  volActive: 'ابھی دوسروں کی مدد ہو رہی ہے',
  volAllOff: 'مدد کے تمام سوئچ بند ہیں',
  volControlsOn: 'آن: {list}',
  volListSep: '، ',
  volControlsTitle: 'یہ فون کس چیز میں مدد کرتا ہے',
  volTooLittleLeft: 'آج کی موبائل ڈیٹا حد میں اگلے پیغام کے لیے کافی ڈیٹا باقی نہیں۔ اَن میٹرڈ Wi-Fi پر یا کل دوبارہ شروع ہوگا۔',
  volRadioOnly: 'بلوٹوتھ، Nearby یا مقامی Wi-Fi پر قریبی فونز کی مدد ہو رہی ہے (موبائل ڈیٹا کے بغیر)۔ انٹرنیٹ پر مدد رکی ہوئی ہے: {reason}',
  volPaused: 'رکا ہوا',
  volReason: {
    ledger_not_ready: 'شروع ہو رہا ہے',
    storage_corrupt: 'سیٹنگز پڑھی نہیں جا سکیں۔ دوبارہ شروع کرنے کے لیے پھر سے متفق ہوں۔',
    storage_write_failed: 'استعمال محفوظ نہیں ہو سکا۔ احتیاطاً روک دیا گیا۔',
    no_consent: 'آپ نے دوسروں کی مدد پر رضامندی نہیں دی',
    consent_withdrawn: 'آپ نے رضامندی واپس لے لی',
    consent_outdated: 'براہ کرم نئی شرائط دیکھیں',
    stopped_by_user: 'آپ نے تمام رضاکارانہ ریلے روک دیا',
    battery_unknown: 'بیٹری لیول معلوم نہیں',
    battery_low: 'بیٹری آپ کی کم از کم حد سے کم ہے',
    power_saver: 'پاور سیور آن ہے۔ اسے بند کرنے پر دوسروں کی مدد دوبارہ شروع ہو جائے گی۔',
    allowance_exhausted: 'آج کی موبائل ڈیٹا حد ختم۔ اَن میٹرڈ Wi-Fi پر یا کل دوبارہ شروع ہوگا۔',
    unmetered_cap_reached: 'آج کی Wi-Fi حد ختم',
    sos_cap_reached: 'آج کا ایمرجنسی ریزرو ختم',
    peer_rate_limited: 'مصروف',
    global_rate_limited: 'مصروف',
    invalid_request: 'رکا ہوا',
  },
  volStopAll: 'تمام رضاکارانہ ریلے روکیں',
  volStopAllConfirm: 'کیا ابھی سے کسی اور کے پیغامات لے جانا بند کر دیں؟ آپ کے اپنے پیغامات، کالز اور SOS چلتے رہیں گے۔',
  volResume: 'رضاکارانہ ریلے دوبارہ شروع کریں',
  volStopped: 'رکا ہوا۔ دوبارہ شروع کرنے تک کسی کے لیے کچھ نہیں لے جایا جائے گا۔',
  volLimits: 'حدیں',
  volLimitMetered: 'موبائل ڈیٹا اور میٹرڈ Wi-Fi پر روزانہ حد',
  volLimitUnmetered: 'اَن میٹرڈ Wi-Fi پر روزانہ حد',
  volLimitBattery: 'کم از کم بیٹری',
  volLimitSos: 'دوسروں کے SOS کے لیے روزانہ ایمرجنسی ریزرو',
  volUnlimited: 'لامحدود',
  volReset: 'حدیں ڈیفالٹ پر واپس کریں',
  volReview: 'کنیکٹیویٹی کے انتخاب دیکھیں',
  volWithdraw: 'رضامندی واپس لیں',
  volWithdrawConfirm: 'دوسروں کی مدد کی رضامندی واپس لیں؟ مدد کے تمام فیچرز بند ہو جائیں گے۔ آپ کے اپنے پیغامات چلتے رہیں گے۔',
  volNoConsent: 'آپ نے دوسروں کی مدد پر رضامندی نہیں دی۔ کسی کے لیے کچھ نہیں لے جایا جاتا۔',
  volGiveConsent: 'دیکھیں اور متفق ہوں',
  volHelpGroups: 'انٹرنیٹ گیٹ وے',
  volHelpGroupsDesc: 'جب آپ کے پاس انٹرنیٹ ہو تو دوسروں کے انکرپٹڈ پیغامات انٹرنیٹ سے اور انٹرنیٹ تک اُن کے لیے لے جائیں جن کے پاس نہیں۔',
  volTunnel: 'دوسروں کے لیے BitChat لے جائیں',
  volTunnelDesc: 'اجنبیوں کے عوامی BitChat پیغامات ہمارے میش سے گزاریں۔',
  volPersonalNote: 'آپ کے اپنے پیغامات اور کالز یہاں کبھی شمار نہیں ہوتے۔',
  volTreatWifiMetered: 'Wi-Fi کو میٹرڈ سمجھیں',
  volTreatWifiMeteredDesc: 'اُس فون ہاٹ اسپاٹ یا جیبی Wi-Fi راؤٹر کے لیے جو موبائل ڈیٹا پر چلتا ہے۔ پھر کسی بھی Wi-Fi پر دوسروں کی مدد روزانہ موبائل ڈیٹا حد میں شمار ہوگی۔',
  bridgeNotInBuild: 'اس ورژن میں نہیں چل رہا: انٹرنیٹ ریلے اس وقت تک بند ہے جب تک ہر فون کی اپنی سیکیورٹی کیز فعال نہ ہو جائیں۔ آپ کا انتخاب محفوظ ہے۔',
  volGatewayHeld: ' (محفوظ؛ اس ورژن میں نہیں چل رہا)',
  rangeBridgeOn: 'انٹرنیٹ برج آپ کے اپنے پیغامات کے لیے آن ہے۔',
  rangeBridgeOff: 'انٹرنیٹ برج بند ہے۔',
  rangeRelayOn: 'آپ نے دوسروں کے انکرپٹڈ پیغامات پہنچانے میں مدد پر رضامندی دی ہے؛ آپ انہیں نہیں پڑھ سکتے۔ نیچے بند کر سکتے ہیں۔',
  rangeRelayOff: 'دوسروں کے انکرپٹڈ پیغامات پہنچانا بند ہے؛ مدد کرنا چاہیں تو نیچے آن کریں۔',
};

/**
 * B3.4: the Settings status line part that names the relay controls switched on (truthful: only the ones that are on;
 * 'Every helping switch is off' when none is). Keys are ConsentToggleKey names of the four controls.
 */
export function controlsOnLine(
  s: ConnectivityStrings,
  on: { groupRelay: boolean; community: boolean; helpGroups: boolean; emergency: boolean },
  opts: { gatewayHeld?: boolean } = {},
): string {
  // B3.4 UI3: under the release security hold the saved Internet gateway choice is marked as not running in this
  // version, so it does not read as active next to 'Internet bridge Off'.
  const names = (['groupRelay', 'community', 'helpGroups', 'emergency'] as const)
    .filter((k) => on[k])
    .map((k) => (k === 'helpGroups' && opts.gatewayHeld === true ? `${s.toggleLabel[k]}${s.volGatewayHeld}` : s.toggleLabel[k]));
  return names.length === 0 ? s.volAllOff : s.volControlsOn.replace('{list}', names.join(s.volListSep));
}

/**
 * B3.4: does this phone carry other people's messages under any of the four relay controls? (The range notice says
 * carrying is off only when all four are off.)
 */
export function anyRelayControlOn(on: { groupRelay: boolean; community: boolean; helpGroups: boolean; emergency: boolean }): boolean {
  return on.groupRelay || on.community || on.helpGroups || on.emergency;
}

/** The range notice intro for the real state (the step-3 text is used only when it is true: bridge on, relay off). */
export function rangeNoticeIntroFor(s: ConnectivityStrings, bridgeOn: boolean, relayOn: boolean): string {
  return `${bridgeOn ? s.rangeBridgeOn : s.rangeBridgeOff} ${relayOn ? s.rangeRelayOn : s.rangeRelayOff}`;
}

export function connectivityStrings(language: SupportedLanguage | string | null | undefined): ConnectivityStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}
