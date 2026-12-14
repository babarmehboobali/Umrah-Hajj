/**
 * B3.3 item 12 (device F3, Hajj): with connectivity consent withdrawn, the Linked networks master switch and the
 * BitChat switch turned ON with no consent screen. They now open the consent screen; OFF always applies.
 */
import * as fs from 'fs';
import * as path from 'path';
import { linkedSwitchAction } from '@/features/connectivity/linkedConsent';

const NONE = { bitchat: false, nostr: false };

describe('B3.3 item 12: Linked networks switches and consent', () => {
  it('turning ON without consent opens the consent screen with that network proposed ON', () => {
    expect(linkedSwitchAction('bitchat', true, null, NONE)).toEqual({ kind: 'consent', request: 'bitchat' });
    expect(linkedSwitchAction('nostr', true, null, NONE)).toEqual({ kind: 'consent', request: 'nostr' });
    expect(linkedSwitchAction('master', true, null, NONE)).toEqual({ kind: 'consent', request: 'bitchat' });
    expect(linkedSwitchAction('master', true, null, { bitchat: false, nostr: true })).toEqual({ kind: 'consent', request: 'nostr' });
    expect(linkedSwitchAction('telegram', true, null, NONE)).toEqual({ kind: 'consent', request: undefined });
  });

  it('turning OFF, or turning ON with consent, applies at once', () => {
    expect(linkedSwitchAction('bitchat', false, null, NONE)).toEqual({ kind: 'apply' });
    expect(linkedSwitchAction('master', false, null, NONE)).toEqual({ kind: 'apply' });
    expect(linkedSwitchAction('bitchat', true, 1_780_000_000_000, NONE)).toEqual({ kind: 'apply' });
  });

  it('the screen routes its switches through the rule and renders the consent sheet', () => {
    const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/linked-networks.tsx'), 'utf8');
    expect(src).toMatch(/const action = linkedSwitchAction\(target, v, consentAt/);
    expect(src).toMatch(/onSwitch\('master', v, \(\) => setMaster\(v\)\)/);
    expect(src).toMatch(/onSwitch\(n, v, \(\) => setNetwork\(n, v\)\)/);
    expect(src).toMatch(/<RelayConsentSheet /);
    expect(src).not.toMatch(/onValueChange=\{setMaster\}/);
  });
});
