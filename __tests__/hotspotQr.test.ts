import {
  escapeWifiQrField,
  formatWifiQrPayload,
  parseWifiQrPayload,
  unescapeWifiQrField,
} from '../src/engines/HotspotQr';

describe('HotspotQr pure payload formatter and parser', () => {
  it('formats standard WPA Wi-Fi QR payload', () => {
    const payload = formatWifiQrPayload('UmrahGroup_42', 'Makkah2026');
    expect(payload).toBe('WIFI:T:WPA;S:UmrahGroup_42;P:Makkah2026;;');
  });

  it('throws when SSID is empty or whitespace-only', () => {
    expect(() => formatWifiQrPayload('', 'secret123')).toThrow();
    expect(() => formatWifiQrPayload('   ', 'secret123')).toThrow();
  });

  it('escapes and round-trips special characters (\\, ;, ,, :) in SSID and passphrase', () => {
    const trickySsid = 'Al-Haram;Gate:1\\North,VIP';
    const trickyPass = 'Pass;word:with,special\\chars!';

    const qr = formatWifiQrPayload(trickySsid, trickyPass);
    expect(qr).toBe(
      'WIFI:T:WPA;S:Al-Haram\\;Gate\\:1\\\\North\\,VIP;P:Pass\\;word\\:with\\,special\\\\chars!;;'
    );

    const parsed = parseWifiQrPayload(qr);
    expect(parsed).toEqual({
      ssid: trickySsid,
      passphrase: trickyPass,
    });
  });

  it('parses valid WIFI QR strings regardless of field ordering or lowercase prefix', () => {
    const parsed = parseWifiQrPayload(
      'wifi:P:s3cr3t\\;pass;S:Mina_Camp_7;T:WPA;H:false;;'
    );
    expect(parsed).toEqual({
      ssid: 'Mina_Camp_7',
      passphrase: 's3cr3t;pass',
    });
  });

  it('returns null for malformed or non-WIFI QR strings', () => {
    expect(parseWifiQrPayload('')).toBeNull();
    expect(parseWifiQrPayload('https://example.com')).toBeNull();
    expect(parseWifiQrPayload('WIFI:T:WPA;P:onlypass;;')).toBeNull();
    expect(parseWifiQrPayload('WIFI:T:WPA;S:;P:emptysid;;')).toBeNull();
  });

  it('unescapeWifiQrField cleanly handles trailing backslashes', () => {
    expect(escapeWifiQrField('a;b:c,d\\e')).toBe('a\\;b\\:c\\,d\\\\e');
    expect(unescapeWifiQrField('a\\;b\\:c\\,d\\\\e')).toBe('a;b:c,d\\e');
    expect(unescapeWifiQrField('trailing\\')).toBe('trailing\\');
  });
});
