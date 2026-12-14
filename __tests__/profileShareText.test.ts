/**
 * Stage 1 H2: the app's own "Share my QR" text ('HJ_Alpha ()' + newline + umrah://u/...) was rejected by its own
 * "paste a profile QR link" field ('Not an Umrah profile QR link'), and the id in the brackets was empty.
 *  - the paste field passed the whole text to verifyProfileQr, which needs the bare link;
 *  - the share text used profile.userId, which only the profile editor ever stores; the signed id is the one in the QR.
 */
import * as fs from 'fs';
import * as path from 'path';
import { buildSignedProfileQr, extractProfileQrLink, generateEd25519KeyPair, profileShareText, verifyProfileQr } from '@/engines/ProfileIdentity';
import type { PilgrimProfile } from '@/types';

const root = path.join(__dirname, '..');
const pair = generateEd25519KeyPair(new Uint8Array(32).fill(7));
const profile = { displayName: 'HJ_Alpha', role: 'pilgrim', memberId: 4242, userId: '' } as unknown as PilgrimProfile;
const link = buildSignedProfileQr(profile, pair.privateKey, {});

describe('Stage 1 H2: share text and paste field', () => {
  it('the share text names the signed id, never empty brackets', () => {
    const text = profileShareText('HJ_Alpha', pair.userId, link);
    expect(text).toBe(`HJ_Alpha (${pair.userId})\n${link}`);
    expect(profileShareText('HJ_Alpha', '', link)).toBe(`HJ_Alpha\n${link}`);
    expect(profileShareText('HJ_Alpha', '', link)).not.toContain('()');
  });

  it("the app's own share text verifies in the paste field (and so does RoamMesh's, and a bare link)", () => {
    for (const text of [
      profileShareText('HJ_Alpha', pair.userId, link),
      `HJ_Alpha ()\n${link}`, // what 11.9.x builds shared
      `QA_Alpha ()\n${link}\n`, // RoamMesh's share text has the same shape
      `  ${link}  `,
      `Add me: ${link}. Thanks`,
    ]) {
      const found = extractProfileQrLink(text);
      expect(found).toBe(link);
      expect(verifyProfileQr(found!).valid).toBe(true);
    }
    expect(verifyProfileQr(`HJ_Alpha ()\n${link}`).valid).toBe(false); // the strict verifier itself is unchanged
    expect(extractProfileQrLink('no link here')).toBeNull();
    expect(extractProfileQrLink('umrah://u/')).toBeNull();
  });

  it('the screens use them', () => {
    const scan = fs.readFileSync(path.join(root, 'app/(modals)/profile-qr-scan.tsx'), 'utf8');
    expect(scan).toMatch(/extractProfileQrLink\(raw\)/);
    expect(scan).toMatch(/profileIdentity\.userId\(\)/); // "cannot add yourself" also when profile.userId is empty
    const friends = fs.readFileSync(path.join(root, 'app/(modals)/friends.tsx'), 'utf8');
    expect(friends).toMatch(/profileShareText\(/);
    expect(friends).not.toContain("(${profile.userId ?? ''})");
  });
});
