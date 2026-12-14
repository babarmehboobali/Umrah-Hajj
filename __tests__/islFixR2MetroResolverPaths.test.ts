/**
 * ISL fix r2 (R2-4 and the realpath observation): the release resolver compares canonical paths (normalised, real
 * path through symlinks, case-insensitive) on both sides, before and after resolution, for both gates.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const r = require(path.join(ROOT, 'scripts', 'releaseContentResolver.js'));
const MP3 = path.join(ROOT, 'assets', 'audio', 'quran_002201.mp3');
const FROM_ENGINE = path.join(ROOT, 'src', 'engines', 'AudioVoiceEngine.ts');

describe('MP3 gate: request forms (before resolution)', () => {
  const forms = [
    '../../assets/./audio/quran_002201.mp3',
    '../../assets//audio/quran_002201.mp3',
    '..\\..\\assets\\audio\\quran_002201.mp3',
    '../.././assets/audio/quran_002125.mp3',
    '../../assets/audio/quran_002201.MP3',
    '../../Assets/Audio/quran_002201.mp3',
    '@/../assets/audio/quran_002158.mp3',
    '@modules/../assets/audio/quran_002158.mp3',
    'assets/audio/quran_002201.mp3',
    MP3,
    MP3.toUpperCase(),
  ];
  for (const f of forms) {
    it(`release stubs ${JSON.stringify(f)}`, () => {
      expect(r.shouldStubForRelease(f, 'release', FROM_ENGINE)).toBe(true);
      expect(r.shouldStubForRelease(f, 'internal-review', FROM_ENGINE)).toBe(false);
    });
  }
  it('other audio and fonts are not stubbed', () => {
    expect(r.shouldStubForRelease('./ping.mp3', 'release', FROM_ENGINE)).toBe(false);
    expect(r.shouldStubForRelease('../../assets/fonts/Amiri-Regular.ttf', 'release', FROM_ENGINE)).toBe(false);
  });
});

describe('after resolution: the resolved file itself', () => {
  it('assetFiles and sourceFile results pointing to an excluded recording are caught in any letter case', () => {
    expect(r.resolvedFilePaths({ type: 'assetFiles', filePaths: [MP3] }).some(r.isExcludedRecitationPath)).toBe(true);
    expect(r.isExcludedRecitationPath(MP3.replace('assets', 'ASSETS'))).toBe(true);
    expect(r.isExcludedRecitationPath(path.join(ROOT, 'assets', 'audio', '.', 'quran_002125.mp3'))).toBe(true);
    expect(r.isExcludedRecitationPath(path.join(ROOT, 'assets', 'fonts', 'quran_002125.mp3'))).toBe(false);
  });
});

describe('symlinked project root (realpath on both sides)', () => {
  let tmp: string;
  let link: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r2link-'));
    link = path.join(tmp, 'repo');
    fs.symlinkSync(ROOT, link, 'dir');
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  it('internal review requests from a file under the symlink are stubbed', () => {
    const origin = path.join(link, 'src', 'data', 'fiqhDatabase.ts');
    expect(r.shouldStubInternalReview('../content/internalReview', origin, 'release')).toBe(true);
    expect(r.shouldStubInternalReview('../content//./internalReview/index', origin, 'release')).toBe(true);
    expect(r.isInternalReviewPath(path.join(link, 'src', 'content', 'internalReview', 'index.ts'))).toBe(true);
    expect(r.shouldStubInternalReview('../content/contentPolicy', origin, 'release')).toBe(false);
  });
  it('the recordings under the symlink are caught', () => {
    expect(r.isExcludedRecitationPath(path.join(link, 'assets', 'audio', 'quran_002201.mp3'))).toBe(true);
    expect(r.shouldStubForRelease('../../assets/audio/quran_002201.mp3', 'release', path.join(link, 'src', 'engines', 'x.ts'))).toBe(true);
  });
});

it('metro.config.js checks the resolved files for both gates', () => {
  const src = fs.readFileSync(path.join(ROOT, 'metro.config.js'), 'utf8');
  expect(src).toMatch(/shouldStubForRelease\(moduleName, channel, context\.originModulePath\)/);
  expect(src).toMatch(/files\.some\(\(f\) => releaseContent\.isExcludedRecitationPath\(f\)\)/);
  expect(src).toMatch(/files\.some\(\(f\) => releaseContent\.isInternalReviewPath\(f\)\)/);
});
