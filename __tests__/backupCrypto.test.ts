import { BackupError, BACKUP_PREFIX, openBackup, passwordIsStrongEnough, sealBackup } from '../src/mesh/BackupCrypto';
import { randomBytes } from 'crypto';

const rand = (n: number) => new Uint8Array(randomBytes(n));
const FAST = { N: 1 << 14, r: 8, p: 1 };
const payload = { v: 1, signer: { publicKeyHex: 'aa', privateKeyHex: 'bb'.repeat(32) }, groups: [{ groupId: 'g1', key: 'k' }] };

describe('BackupCrypto', () => {
  it('round-trips with the right password', async () => {
    const text = await sealBackup(payload, 'correct horse battery', rand, FAST);
    expect(text.startsWith(BACKUP_PREFIX)).toBe(true);
    expect(await openBackup(text, 'correct horse battery')).toEqual(payload);
  });
  it('never leaks the private key in the envelope', async () => {
    const text = await sealBackup(payload, 'correct horse battery', rand, FAST);
    expect(text).not.toContain('bbbbbbbb');
    const decoded = Buffer.from(text.slice(BACKUP_PREFIX.length), 'base64url').toString('utf8');
    expect(decoded).not.toContain('privateKeyHex');
    expect(decoded).not.toContain('signer');
  });
  it('rejects a wrong password and a tampered file the same way', async () => {
    const text = await sealBackup(payload, 'correct horse battery', rand, FAST);
    await expect(openBackup(text, 'wrong password here')).rejects.toMatchObject({ code: 'bad_password_or_corrupt' });
    const env = JSON.parse(Buffer.from(text.slice(BACKUP_PREFIX.length), 'base64url').toString('utf8'));
    const ct = Buffer.from(env.ct, 'base64url');
    ct[0] = ct[0]! ^ 1;
    env.ct = ct.toString('base64url');
    const bad = BACKUP_PREFIX + Buffer.from(JSON.stringify(env)).toString('base64url');
    await expect(openBackup(bad, 'correct horse battery')).rejects.toMatchObject({ code: 'bad_password_or_corrupt' });
  });
  it('enforces a minimum password length and a sane KDF cost', async () => {
    expect(passwordIsStrongEnough('short')).toBe(false);
    await expect(sealBackup(payload, 'short', rand, FAST)).rejects.toBeInstanceOf(BackupError);
    const text = await sealBackup(payload, 'correct horse battery', rand, FAST);
    const env = JSON.parse(Buffer.from(text.slice(BACKUP_PREFIX.length), 'base64url').toString('utf8'));
    env.N = 1 << 24; // hostile file asking for a memory bomb
    const bomb = BACKUP_PREFIX + Buffer.from(JSON.stringify(env)).toString('base64url');
    await expect(openBackup(bomb, 'correct horse battery')).rejects.toMatchObject({ code: 'bad_format' });
    await expect(openBackup('nonsense', 'x')).rejects.toMatchObject({ code: 'bad_format' });
  });
  it('uses a fresh salt and nonce each time', async () => {
    const a = await sealBackup(payload, 'correct horse battery', rand, FAST);
    const b = await sealBackup(payload, 'correct horse battery', rand, FAST);
    expect(a).not.toBe(b);
  });
});
