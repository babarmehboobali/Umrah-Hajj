/**
 * ISL fix r3 (review r3 disclosed limitation): the approvals register also refuses generic AI / assistant reviewer
 * names ("AI Reviewer", "Assistant", "OpenAI"); a person's name stays valid, including one with the syllable "Ai".
 */
import { validateApprovals, type ContentApproval } from '@/content/contentApprovals';
import { approval } from './helpers/approvals';

const ok = (reviewer: string): ContentApproval => approval('dua-arabic:talbiyah', 'ar', { reviewer });

it.each(['AI Reviewer', 'Assistant', 'OpenAI', 'AI assistant', 'AI-Agent', 'Anthropic', 'Review Bot', 'ChatBot', 'Llama 3', 'Mistral', 'DeepSeek', 'AI generated', 'Artificial Intelligence', 'Large Language Model'])(
  'refuses %s',
  (reviewer) => {
    expect(validateApprovals([ok(reviewer)]).length).toBeGreaterThan(0);
  },
);

it.each(['Ai Ling Tan', 'Mufti Ahmad Ali', 'Shaykh Example Reviewer', 'Dr. A. Rahman', 'Aisha Rahman', 'مفتی احمد علی'])('accepts %s', (reviewer) => {
  expect(validateApprovals([ok(reviewer)])).toEqual([]);
});
