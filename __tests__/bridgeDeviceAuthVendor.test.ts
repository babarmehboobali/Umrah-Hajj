/** dk1 vendored files: byte-identical to SDK 69e2b53 (relay/client/deviceAuth.ts, relay/worker/deviceauth.js). */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const PINNED: Record<string, string> = {
  'src/mesh/bridgeDeviceAuth/deviceAuth.ts': '429b9570f13b86e3b8b2d0c212c0ebde7c7bae45902d4829d10542e479bfd8dc',
  'cloudflare/umrah-mesh-bridge/src/deviceauth.js': '478f3181b161512a3c668ff3423edfe21974509bbf16d49489fbf4969bd6f0a1',
};

describe('dk1 vendored from the SDK', () => {
  it.each(Object.entries(PINNED))('%s has the pinned SHA-256', (file, hash) => {
    const bytes = fs.readFileSync(path.join(root, file));
    expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(hash);
  });

  it('the VENDOR note names the SDK commit and both hashes', () => {
    const note = fs.readFileSync(path.join(root, 'src/mesh/bridgeDeviceAuth/VENDOR.md'), 'utf8');
    expect(note).toContain('69e2b53');
    for (const hash of Object.values(PINNED)) expect(note).toContain(hash);
  });
});
