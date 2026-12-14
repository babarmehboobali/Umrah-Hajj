/**
 * ISL fix r1, D3: the fiqh ruling text and the fiqh_* / mistake_* ruling strings are no longer compiled into a
 * release bundle. They live in src/content/internalReview/, which the REAL metro.config.js resolves to an empty stub
 * unless HAJJ_CONTENT_CHANNEL is exactly internal-review (the same mechanism as the three Husary MP3s). The original
 * text is kept in the repository.
 */
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';

const root = path.join(__dirname, '..');
const IR_DIR = path.join(root, 'src', 'content', 'internalReview');
const STUB = path.join(root, 'src', 'content', 'stubs', 'internalReviewContent.js');

/** Loads the real metro.config.js in a fresh Node process with the given channel and asks its resolveRequest. */
function resolveWithRealMetro(channel: string | undefined): Record<string, string> {
  const script = `
    const path = require('path');
    const root = ${JSON.stringify(root)};
    process.chdir(root);
    const config = require(path.join(root, 'metro.config.js'));
    const irDir = ${JSON.stringify(IR_DIR)};
    const fs = require('fs');
    // Upstream resolver stand-in: resolves relative/absolute requests like Metro would (file, .ts, or dir/index.ts).
    const upstream = (ctx, name) => {
      if (name === 'virtual-alias-into-internal-review') return { type: 'sourceFile', filePath: path.join(irDir, 'index.ts') };
      let p = name.replace(/\\\\/g, '/');
      if (p.startsWith('@/')) p = path.join(root, 'src', p.slice(2));
      else if (!path.isAbsolute(p)) p = path.resolve(path.dirname(ctx.originModulePath), p);
      for (const c of [p, p + '.ts', p + '.tsx', p + '.js', path.join(p, 'index.ts')]) {
        if (fs.existsSync(c) && fs.statSync(c).isFile()) return { type: 'sourceFile', filePath: c };
      }
      return { type: 'empty' };
    };
    const reqs = [
      ['src/data/fiqhDatabase.ts', '../content/internalReview'],
      ['src/data/fiqhDatabase.ts', '../content/internalReview/index'],
      ['src/data/fiqhDatabase.ts', '../content/internalReview/index.ts'],
      ['src/data/commonMistakes.ts', '../content/./internalReview'],
      ['src/data/commonMistakes.ts', '..\\\\content\\\\internalReview'],
      ['src/data/commonMistakes.ts', '@/content/internalReview'],
      ['src/data/commonMistakes.ts', path.join(irDir, 'fiqhRulings.ts')],
      ['app/(tabs)/guide.tsx', '../../src/content/internalReview/rulingStrings/fr'],
      ['app/(tabs)/guide.tsx', 'virtual-alias-into-internal-review'],
      ['src/data/fiqhDatabase.ts', '../content/contentPolicy'],
      ['src/engines/AudioVoiceEngine.ts', '../../assets/audio/quran_002201.mp3'],
    ];
    const out = {};
    for (const [origin, name] of reqs) {
      const ctx = { originModulePath: path.join(root, origin), resolveRequest: upstream };
      const r = config.resolver.resolveRequest ? config.resolver.resolveRequest(ctx, name, 'android') : upstream(ctx, name);
      const f = r && r.filePath ? r.filePath : '';
      out[origin + ' -> ' + name] = f === ${JSON.stringify(STUB)} ? 'IR_STUB' : /excludedRecitation/.test(f) ? 'MP3_STUB' : 'REAL';
    }
    process.stdout.write(JSON.stringify(out));
  `;
  const env = { ...process.env };
  delete env.HAJJ_CONTENT_CHANNEL;
  if (channel !== undefined) env.HAJJ_CONTENT_CHANNEL = channel;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { env, encoding: 'utf8', cwd: root }));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('D3 ruling text is excluded from release bundles at build level', () => {
  for (const channel of [undefined, '', 'release', 'production', 'Internal-Review']) {
    it(`real metro.config.js with HAJJ_CONTENT_CHANNEL=${JSON.stringify(channel)} stubs every internal-review module request`, () => {
      const res = resolveWithRealMetro(channel);
      for (const [req, got] of Object.entries(res)) {
        if (req.endsWith('contentPolicy')) expect([req, got]).toEqual([req, 'REAL']);
        else if (req.endsWith('.mp3')) expect([req, got]).toEqual([req, 'MP3_STUB']);
        else expect([req, got]).toEqual([req, 'IR_STUB']);
      }
    }, 60_000);
  }

  it('real metro.config.js with HAJJ_CONTENT_CHANNEL=internal-review keeps the real modules', () => {
    const res = resolveWithRealMetro('internal-review');
    for (const [req, got] of Object.entries(res)) expect([req, got]).toEqual([req, 'REAL']);
  }, 60_000);

  it('the stub has the same export names as the real module, with empty values', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const stub = require(STUB);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const real = require('@/content/internalReview');
    expect(Object.keys(stub).sort()).toEqual(Object.keys(real).filter((k) => k !== '__esModule').sort());
    for (const v of Object.values(stub)) expect(Array.isArray(v) ? v.length : Object.keys(v as object).length).toBe(0);
  });

  it('the original data is kept in the repository (15 rulings in 4 schools; 145 ruling strings in all 26 locales)', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const real = require('@/content/internalReview');
    expect(real.FIQH_RULINGS_DATA).toHaveLength(15);
    // The manifest lists rulings by id (it must still list them in a release build, where the data is a stub).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    expect(real.FIQH_RULINGS_DATA.map((r: { id: string }) => r.id)).toEqual([...require('@/content/reviewItemIds').FIQH_RULING_IDS]);
    for (const r of real.FIQH_RULINGS_DATA) for (const m of ['hanafi', 'shafii', 'maliki', 'hanbali']) expect(r.rulings[m].length).toBeGreaterThan(20);
    expect(Object.keys(real.REVIEW_RULING_STRINGS)).toHaveLength(26);
    for (const table of Object.values(real.REVIEW_RULING_STRINGS) as Record<string, string>[]) {
      const keys = Object.keys(table);
      expect(keys.filter((k) => k.startsWith('fiqh_'))).toHaveLength(105);
      expect(keys.filter((k) => k.startsWith('mistake_'))).toHaveLength(40);
    }
  });

  it('no source file outside src/content/internalReview carries ruling text or ruling strings', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const real = require('@/content/internalReview');
    const needles: string[] = [];
    for (const r of real.FIQH_RULINGS_DATA) for (const m of ['hanafi', 'shafii', 'maliki', 'hanbali']) needles.push(String(r.rulings[m]).slice(0, 40));
    for (const [k, v] of Object.entries(real.REVIEW_RULING_STRINGS.en as Record<string, string>)) if (/^mistake_/.test(k)) needles.push(v.slice(0, 40));
    const files = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))].filter((f) => !f.startsWith(IR_DIR + path.sep));
    const offenders: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      if (/"(fiqh|mistake)_[a-z0-9_]+":\s*"/.test(src)) offenders.push(`${path.relative(root, f)} (ruling string key)`);
      for (const n of needles) if (src.includes(n)) { offenders.push(`${path.relative(root, f)}: ${n}`); break; }
    }
    expect(offenders).toEqual([]);
  });
});
