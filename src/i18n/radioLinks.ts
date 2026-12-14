const linkLabels: Record<string, string> = {
  en: 'Radio links', ar: 'روابط الراديو', ur: 'ریڈیو لنکس', fa: 'پیوندهای رادیویی',
  ps: 'راډیويي اړیکې', sd: 'ريڊيو رابطا', id: 'Koneksi radio', ms: 'Pautan radio',
  bn: 'রেডিও সংযোগ', tr: 'Radyo bağlantıları', fr: 'Liaisons radio', de: 'Funkverbindungen',
  es: 'Enlaces de radio', ru: 'Радиосоединения', uz: 'Radio ulanishlar', ha: 'Haɗin rediyo',
  sw: 'Miunganisho ya redio', zh: '无线电连接', hi: 'रेडियो कनेक्शन', ta: 'வானொலி இணைப்புகள்',
  ml: 'റേഡിയോ കണക്ഷനുകൾ', az: 'Radio bağlantıları', kk: 'Радиобайланыстар',
  sq: 'Lidhje radio', bs: 'Radio veze', so: 'Xiriirrada raadiyaha',
};
export function radioLinkLabel(language: string, count: number): string {
  return (linkLabels[language] ?? 'Radio links') + ' · ' + (Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0);
}
