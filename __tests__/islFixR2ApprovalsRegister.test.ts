/**
 * ISL fix r2 (reviewer observation): the approvals register refuses a review date in the future and placeholder
 * reviewer names (TBD, AI, Claude, test, n/a and similar). A refused entry never opens the gate.
 */
import { validateApprovals, validApprovalsByItem, type ContentApproval } from '@/content/contentApprovals';
import { isItemShown } from '@/content/releaseGate';
import { approval } from './helpers/approvals';

const ok = (extra: Partial<ContentApproval> = {}): ContentApproval => approval('dua-arabic:talbiyah', 'ar', extra);
const tomorrow = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);

describe('future dates', () => {
  for (const date of ['2099-01-01', tomorrow]) {
    it(`refuses ${date}`, () => {
      const list = [ok({ reviewedOn: date })];
      expect(validateApprovals(list)).toEqual([`dua-arabic:talbiyah (ar): reviewedOn ${date} is in the future`]);
      expect(validApprovalsByItem(list).size).toBe(0);
      expect(isItemShown('dua-arabic:talbiyah', 'release', list)).toBe(false);
    });
  }
  it('accepts today and a past date', () => {
    expect(validateApprovals([ok({ reviewedOn: today })])).toEqual([]);
    expect(validateApprovals([ok({ reviewedOn: '2026-01-05' })])).toEqual([]);
  });
});

describe('placeholder reviewer names', () => {
  const bad = ['TBD', 'tbd', 'T.B.D.', 'AI', 'A.I.', 'Claude', 'claude opus', 'ChatGPT', 'Codex agent', 'GPT-4', 'test', 'Test', 'tester',
    'n/a', 'N/A', 'NA', 'none', 'unknown', 'Reviewer', 'xx', 'XXX', 'placeholder', 'TODO: name', '12345', '--'];
  for (const reviewer of bad) {
    it(`refuses ${JSON.stringify(reviewer)}`, () => {
      const list = [ok({ reviewer })];
      expect(validateApprovals(list)).toHaveLength(1);
      expect(isItemShown('dua-arabic:talbiyah', 'release', list)).toBe(false);
    });
  }
  it('accepts real names in any script', () => {
    for (const reviewer of ['Shaykh Example Reviewer', 'Mufti Ahmad Ali', 'مفتی احمد علی', 'Dr. A. Rahman', 'Ai Ling Tan']) {
      expect(validateApprovals([ok({ reviewer })])).toEqual([]);
    }
  });
});
