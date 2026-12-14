/**
 * B3.2: the shared volunteer relay ledger is vendored byte-identically from the SDK (relay/accounting/relayAccounting.ts
 * at 87cde5e) and is the ONLY accounting engine in the app.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const FILE = 'src/mesh/relayAccounting/relayAccounting.ts';
const HASH = '826e9307e53a5469db011fbf49393ac1faf2152d3e260c2a715b6cf67bea0131';

describe('volunteer relay ledger vendored from the SDK', () => {
  it('has the pinned SHA-256', () => {
    const bytes = fs.readFileSync(path.join(root, FILE));
    expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(HASH);
  });
  it('the VENDOR note names the SDK commit and the hash', () => {
    const note = fs.readFileSync(path.join(root, 'src/mesh/relayAccounting/VENDOR.md'), 'utf8');
    expect(note).toContain('87cde5e');
    expect(note).toContain(HASH);
  });
  it('no second accounting engine: only the vendored file constructs RelayAccounting', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        const p = `${d}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && /class RelayAccounting\b/.test(fs.readFileSync(path.join(root, p), 'utf8'))) hits.push(p);
      }
    };
    walk('src');
    walk('app');
    expect(hits).toEqual([FILE]);
  });
});
