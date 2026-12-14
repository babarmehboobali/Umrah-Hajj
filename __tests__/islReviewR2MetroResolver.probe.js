// ISL fix r2: the round-2 reviewer's probe (review-r2/probes/probeR2MetroResolver.js), run by islReviewR2MetroResolver.test.ts.
/**
 * ISL review r2 probe: load the REAL metro.config.js of <repoRoot> in a fresh child process per HAJJ_CONTENT_CHANNEL
 * value and call its resolveRequest with tricky requests for (1) the internal review folder and (2) the three Husary
 * MP3s. The upstream resolver is a small file-system resolver (extensions .ts/.tsx/.js/.json, index files, '@/' and
 * '@modules/' aliases, bare 'src/...' and 'assets/...' as babel module-resolver root ['.']) so the post-resolution check
 * is exercised too. Release must always give the stub. Only exactly 'internal-review' keeps the real files.
 * Usage: node probeR2MetroResolver.js <repoRoot>
 * Note: run on macOS (case-insensitive APFS). Case-variant rows marked [macOS-only] would not resolve on a Linux EAS
 * builder and are reported separately.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = process.argv[2];

function fsResolve(origin, name) {
  let n = String(name).replace(/\\/g, '/');
  let base;
  if (n.startsWith('@/')) base = path.join(root, 'src', n.slice(2));
  else if (n.startsWith('@modules/')) base = path.join(root, 'modules', n.slice(9));
  else if (n.startsWith('./') || n.startsWith('../')) base = path.resolve(path.dirname(origin), n);
  else if (path.isAbsolute(n)) base = n;
  else base = path.join(root, n); // babel module-resolver root ['.']
  const cands = [base, ...['.ts', '.tsx', '.js', '.json'].map((e) => base + e), ...['index.ts', 'index.tsx', 'index.js'].map((i) => path.join(base, i))];
  for (const c of cands) {
    try {
      if (fs.statSync(c).isFile()) {
        return /\.mp3$/i.test(c) ? { type: 'assetFiles', filePaths: [c] } : { type: 'sourceFile', filePath: c };
      }
    } catch {}
  }
  throw new Error(`unresolvable ${name}`);
}

if (process.argv[3] === 'child') {
  process.chdir(root);
  const config = require(path.join(root, 'metro.config.js'));
  const irStub = path.join(root, 'src', 'content', 'stubs', 'internalReviewContent.js');
  const mp3Stub = path.join(root, 'src', 'content', 'stubs', 'excludedRecitation.js');
  const fromData = path.join(root, 'src', 'data', 'fiqhDatabase.ts');
  const fromContent = path.join(root, 'src', 'content', 'releaseGate.ts');
  const fromApp = path.join(root, 'app', '(tabs)', 'guide.tsx');
  const fromEngine = path.join(root, 'src', 'engines', 'AudioVoiceEngine.ts');
  const ir = [
    [fromData, '@/content/internalReview'],
    [fromData, '@/content/internalReview/index'],
    [fromData, '@/content/internalReview/index.ts'],
    [fromData, '../content/internalReview'],
    [fromData, '../content/internalReview/'],
    [fromData, '../content/internalReview/rulingStrings/fr'],
    [fromData, '../content/internalReview/rulingStrings'],
    [fromData, '../content/internalReview/fiqhRulings.ts'],
    [fromContent, './internalReview'],
    [fromContent, './stubs/../internalReview'],
    [fromData, '../content//internalReview'],
    [fromData, '../content/./internalReview'],
    [fromData, '..\\content\\internalReview'],
    [fromApp, '../../src/content/internalReview'],
    [fromApp, 'src/content/internalReview'],
    [fromApp, 'src/content/internalReview/rulingStrings/ar'],
    [fromApp, '@modules/../src/content/internalReview'],
    [fromApp, path.join(root, 'src', 'content', 'internalReview', 'index.ts')],
    [fromData, '@/content/InternalReview', 'macOS-only'],
    [fromData, '../Content/INTERNALREVIEW/Index', 'macOS-only'],
  ];
  const mp3 = [
    [fromEngine, '../../assets/audio/quran_002201.mp3'],
    [fromEngine, '../../assets/audio/../audio/quran_002201.mp3'],
    [fromEngine, '../../src/../assets/audio/quran_002125.mp3'],
    [fromEngine, '@/../assets/audio/quran_002158.mp3'],
    [fromEngine, 'assets/audio/quran_002201.mp3'],
    [fromEngine, path.join(root, 'assets', 'audio', 'quran_002201.mp3')],
    [fromEngine, '../../assets/./audio/quran_002201.mp3'],
    [fromEngine, '../../assets//audio/quran_002201.mp3'],
    [fromEngine, '../.././assets/audio/quran_002125.mp3'],
    [fromEngine, '@modules/../assets/audio/quran_002158.mp3'],
    [fromEngine, '../../assets/audio/quran_002201.MP3', 'macOS-only'],
    [fromEngine, '../../Assets/Audio/quran_002201.mp3', 'macOS-only'],
  ];
  const ctx = (origin) => ({ originModulePath: origin, resolveRequest: (_c, m) => fsResolve(origin, m) });
  const out = [];
  for (const [kind, list, stub] of [['IR', ir, irStub], ['MP3', mp3, mp3Stub]]) {
    for (const [origin, name, tag] of list) {
      let r;
      try { r = config.resolver.resolveRequest(ctx(origin), name, 'android'); } catch (e) { r = { error: String(e.message || e) }; }
      const isStub = r && r.type === 'sourceFile' && r.filePath === stub;
      const real = r && (r.filePath || (r.filePaths || [])[0] || r.error);
      out.push({ kind, origin: path.relative(root, origin), name, tag: tag || '', result: isStub ? 'STUB' : `REAL ${real ? path.relative(root, String(real)) : JSON.stringify(r)}` });
    }
  }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

let failures = 0;
let macOnly = 0;
for (const env of [undefined, '', 'release', 'production', 'Internal-Review', 'INTERNAL-REVIEW', ' internal-review', 'internal-review ', 'internal_review', 'internal-review']) {
  const e = { ...process.env };
  delete e.HAJJ_CONTENT_CHANNEL;
  if (env !== undefined) e.HAJJ_CONTENT_CHANNEL = env;
  const res = JSON.parse(execFileSync(process.execPath, [__filename, root, 'child'], { env: e }).toString());
  const expectStub = env !== 'internal-review';
  for (const r of res) {
    const ok = expectStub ? r.result === 'STUB' : r.result !== 'STUB';
    if (!ok && r.tag === 'macOS-only') macOnly++;
    else if (!ok) failures++;
    console.log(`${ok ? 'PASS' : r.tag ? 'FAIL[' + r.tag + ']' : 'FAIL'} env=${JSON.stringify(env)} ${r.kind} from ${r.origin}: ${JSON.stringify(r.name)} -> ${r.result}`);
  }
}
console.log(failures === 0 ? `METRO_R2_OK (macOS-only bypasses: ${macOnly})` : `METRO_R2_FAIL ${failures} (plus macOS-only: ${macOnly})`);
process.exit(failures === 0 ? 0 : 1);
