/**
 * ISL fix r6: fixtures for the independent release verifier tests (release-verifier/). A throwaway git repository is
 * made from this worktree (tracked and new files, as they are on disk), its trusted-config lock is regenerated for that
 * commit, and a separate "trusted checkout" of release-verifier/ is copied out of it, as the release procedure does.
 * Synthetic artifacts (APK, AAB, IPA, iOS .app, expo export) are written with Node's zlib only.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import * as crypto from 'crypto';
import { spawnSync, SpawnSyncReturns } from 'child_process';

export const ROOT = path.resolve(__dirname, '..', '..');
export type Env = Record<string, string | undefined>;

const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'rv-test', GIT_AUTHOR_EMAIL: 'rv-test@example.invalid', GIT_COMMITTER_NAME: 'rv-test', GIT_COMMITTER_EMAIL: 'rv-test@example.invalid' };

export function sh(cmd: string, args: string[], opts: { cwd?: string; env?: Env; input?: string } = {}): SpawnSyncReturns<string> {
  return spawnSync(cmd, args, { cwd: opts.cwd, env: (opts.env ?? cleanEnv()) as NodeJS.ProcessEnv, input: opts.input, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
}

/** An environment like a release operator's shell: no npm_* variables (jest may run under npm / npx). */
export function cleanEnv(extra: Env = {}): Env {
  return { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: os.tmpdir(), ...GIT_ENV, ...extra };
}

export function git(repo: string, args: string[]): string {
  const r = sh('git', ['-C', repo, ...args]);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

export function commitAll(repo: string, msg: string): string {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '--allow-empty', '-m', msg]);
  return git(repo, ['rev-parse', 'HEAD']);
}

export interface Fixture {
  tmp: string;
  repo: string;
  base: string;
  trusted: string; // trusted checkout directory that holds release-verifier/
  rvPath: string;
  tree: string; // release source tree of `base` (rv make-source)
  neutralized: string[]; // locale values replaced by the content-fix stand-in (see neutralizeQuarantinedLocaleText)
}

export const FIXTURE_PLACEHOLDER = '[rv fixture: quarantined legacy value removed]';

/**
 * ISL fix r8: the verifier quarantines the exact legacy locale values review r7 found ungated (lock
 * quarantinedLocaleText, by SHA-256). Until the app itself moves that wording to review-only content, a copy of this
 * worktree can never PASS, so the fixture stands in for the content fix: in its copy only, each quarantined value is
 * replaced by FIXTURE_PLACEHOLDER. islFixR8ReleaseVerifier.test.ts checks that the unmodified locale files FAIL.
 * Once the app is fixed this finds nothing to replace.
 */
export function neutralizeQuarantinedLocaleText(repo: string): string[] {
  const lock = JSON.parse(fs.readFileSync(path.join(repo, 'release-verifier', 'trusted-config.lock.json'), 'utf8'));
  const want = new Set<string>(lock.quarantinedLocaleText?.sha256 ?? []);
  const done: string[] = [];
  const dir = path.join(repo, 'src', 'i18n', 'locales');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const p = path.join(dir, f);
    const src = fs.readFileSync(p, 'utf8');
    const next = src.replace(/("[A-Za-z0-9_]+"\s*:\s*)("(?:\\.|[^"\\])*")/g, (m, head: string, lit: string) => {
      const v = JSON.parse(lit) as string;
      if (!want.has(crypto.createHash('sha256').update(v, 'utf8').digest('hex'))) return m;
      done.push(`${f}:${head.slice(1, head.indexOf('"', 1))}`);
      return `${head}${JSON.stringify(FIXTURE_PLACEHOLDER)}`;
    });
    if (next !== src) fs.writeFileSync(p, next);
  }
  return done;
}

export function rv(fx: { rvPath: string }, args: string[], env: Env = cleanEnv()): SpawnSyncReturns<string> {
  return sh(fx.rvPath, args, { env });
}

/** Copies this worktree (tracked + untracked-not-ignored files, as on disk) into a new repository and commits it. */
export function makeFixture(): Fixture {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rv-fixture-'));
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  git(repo, ['init', '-q', '-b', 'main']);
  const list = sh('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout.split('\0').filter(Boolean);
  for (const rel of list) {
    const src = path.join(ROOT, rel);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(src);
    } catch {
      continue; // deleted in the worktree
    }
    if (!st.isFile()) continue;
    const dest = path.join(repo, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    fs.chmodSync(dest, st.mode & 0o777);
  }
  const neutralized = neutralizeQuarantinedLocaleText(repo);
  commitAll(repo, 'fixture: worktree copy');
  // Trusted checkout = a copy of the committed release-verifier/; regenerate its lock for this commit, then commit it.
  const trusted = path.join(tmp, 'trusted');
  const copyVerifier = () => {
    fs.rmSync(trusted, { recursive: true, force: true });
    fs.cpSync(path.join(repo, 'release-verifier'), path.join(trusted, 'release-verifier'), { recursive: true });
  };
  copyVerifier();
  const rvPath = path.join(trusted, 'release-verifier', 'rv');
  const first = git(repo, ['rev-parse', 'HEAD']);
  const lock = rv({ rvPath }, ['print-lock', '--repo', repo, '--commit', first]);
  if (lock.status !== 0) throw new Error(`print-lock failed: ${lock.stderr}${lock.stdout}`);
  fs.writeFileSync(path.join(repo, 'release-verifier', 'trusted-config.lock.json'), lock.stdout);
  const base = commitAll(repo, 'fixture: lock for this commit');
  copyVerifier();
  const tree = path.join(tmp, 'tree-base');
  const ms = rv({ rvPath }, ['make-source', '--repo', repo, '--commit', base, '--out', tree]);
  if (ms.status !== 0) throw new Error(`make-source failed: ${ms.stderr}${ms.stdout}`);
  return { tmp, repo, base, trusted, rvPath, tree, neutralized };
}

/** Makes a commit on top of `from` with `change` applied, returns its SHA, and moves the repo back to `from`. */
export function variant(fx: Fixture, msg: string, change: (repo: string) => void, from = fx.base): string {
  git(fx.repo, ['checkout', '-q', '--detach', from]);
  change(fx.repo);
  const sha = commitAll(fx.repo, msg);
  git(fx.repo, ['checkout', '-q', '--detach', from]);
  return sha;
}

// ---------------------------------------------------------------------------------------------------------------------
// Synthetic artifacts

let crcTable: Int32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ (buf[i] ?? 0)) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

export function makeZip(entries: { name: string; data: Buffer; store?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const comp = e.store ? e.data : zlib.deflateRawSync(e.data);
    const method = e.store ? 0 : 8;
    const crc = crc32(e.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export function png(width = 1, height = 1): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]);
export const SAFE_JS = Buffer.from('var __r=[];__r.push("Prayer times, Qibla");__r.push("Offline map of the Haram");\n', 'utf8');

export const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

/** One approved asset (from release-verifier/approved-assets.json) with its bytes. */
export function approvedAsset(repo: string, kind?: string): { path: string; data: Buffer } {
  const list = JSON.parse(fs.readFileSync(path.join(repo, 'release-verifier', 'approved-assets.json'), 'utf8')).assets as { path: string; kind: string; sha256: string }[];
  const a = list.find((x) => (!kind || x.kind === kind) && fs.existsSync(path.join(repo, x.path)));
  if (!a) throw new Error(`no approved asset of kind ${kind}`);
  return { path: a.path, data: fs.readFileSync(path.join(repo, a.path)) };
}

export function apkEntries(repo: string, bundle: Buffer = SAFE_JS): { name: string; data: Buffer; store?: boolean }[] {
  const map = approvedAsset(repo, 'map');
  return [
    { name: 'AndroidManifest.xml', data: Buffer.concat([Buffer.from([0x03, 0x00, 0x08, 0x00]), Buffer.alloc(64, 1)]) },
    { name: 'resources.arsc', data: Buffer.alloc(128, 2), store: true },
    { name: 'classes.dex', data: Buffer.concat([Buffer.from('dex\n035\0', 'latin1'), Buffer.alloc(256, 3)]) },
    { name: 'lib/arm64-v8a/libhermes.so', data: Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(256, 4)]) },
    { name: 'META-INF/MANIFEST.MF', data: Buffer.from('Manifest-Version: 1.0\n') },
    { name: 'assets/index.android.bundle', data: bundle },
    { name: `res/raw/${map.path.replace(/[/-]/g, '_').toLowerCase()}`, data: map.data, store: true },
    { name: 'res/drawable-mdpi-v4/assets_brand_mark.png', data: png(2, 2) },
    { name: 'res/layout/activity_main.xml', data: Buffer.concat([Buffer.from([0x03, 0x00, 0x08, 0x00]), Buffer.alloc(32, 5)]) },
  ];
}

export function writeApk(dir: string, name: string, entries: { name: string; data: Buffer; store?: boolean }[]): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, makeZip(entries));
  return p;
}

/** A minimal WAVE file (unapproved audio that is not one of the excluded recordings). */
export function wav(): Buffer {
  const data = Buffer.alloc(8000, 0x80);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(8000, 24);
  h.writeUInt32LE(8000, 28);
  h.writeUInt16LE(1, 32);
  h.writeUInt16LE(8, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

export function excludedMp3(): Buffer {
  return fs.readFileSync(path.join(ROOT, 'assets', 'audio', 'quran_002201.mp3'));
}

/** Review-only strings as the verifier sees them (exact literals from src/content/internalReview). */
export function someFixtureStrings(n = 3): string[] {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { extractStringLiterals } = require(path.join(ROOT, 'release-verifier', 'lib', 'strings.js'));
  const src = fs.readFileSync(path.join(ROOT, 'src', 'content', 'internalReview', 'fiqhRulings.ts'), 'utf8');
  return (extractStringLiterals(src).values as string[]).filter((s) => s.length > 30 && /\s/.test(s)).slice(0, n);
}

export function lastLine(r: SpawnSyncReturns<string>): string {
  return `${r.stdout}\n${r.stderr}`;
}

/** Add a verifier test entry without discarding any approved source quotations. */
export function insertFixtureContent(source: string, additions: Record<string, unknown>): string {
  const marker = 'export const APPROVED_CONTENT: Readonly<Record<string, ApprovedContentEntry>> = ';
  const [header, body, ...extra] = source.split(marker);
  if (extra.length || !body?.endsWith(';\n')) throw new Error('Unexpected generated content declaration');
  const existing = JSON.parse(body.slice(0, -2));
  if (!Object.keys(additions).length || Object.keys(additions).some(key => key in existing)) {
    throw new Error('Expected distinct additional fixture records');
  }
  return header + marker + JSON.stringify({ ...existing, ...additions }, null, 2) + ';\n';
}
