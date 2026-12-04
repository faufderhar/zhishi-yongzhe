import { normNumText, normSciBody, parseNum, type Question } from './questions';

export type FillKind = 'num' | 'letters' | 'ime';
export const isPureNumber = (a: string): boolean => parseNum(a) !== null;
export function numTypeable(a: string, sci: boolean) {
  if (!isPureNumber(a)) return false;
  const u = normSciBody(normNumText(a));
  if (/^-?\d+(?:\.\d+)?\/-?\d+(?:\.\d+)?$/.test(u)) return true;
  return (sci ? /^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/i : /^-?(?:\d+\.?\d*|\.\d+)$/).test(u);
}
export const lettersTypeable = (a: string) => /^[a-z '\-]+$/.test(a.normalize('NFKC').toLowerCase().replace(/[’‘ʼ′`]/g, "'").replace(/[‐‑‒–—−]/g, '-').trim().replace(/\s+/g, ' '));
export function fillKind(q: Pick<Question, 'subject' | 'answer'> & { input_type?: 'numeric' | 'text' }, sci = false): FillKind {
  if (q.input_type === 'numeric') return 'num';
  const ans = q.answer.filter(a => a.trim() !== '');
  if (q.input_type !== 'text' && ans.length && ans.every(isPureNumber) && ans.some(a => numTypeable(a, sci))) return 'num';
  if (ans.length && ans.every(lettersTypeable) && (q.subject === '英语' || ans.some(a => /[a-z]/i.test(a)))) return 'letters';
  return 'ime';
}
export function kindProblems(q: Pick<Question, 'subject' | 'answer'>, kind: FillKind, sci = false): string[] {
  const ans = q.answer.filter(a => a.trim() !== ''), p: string[] = [];
  if (!ans.length) p.push('没有答案');
  if (kind === 'num') {
    const bad = ans.filter(a => !isPureNumber(a));
    if (bad.length) p.push(`数字键盘但答案不是纯数：${bad.join(' / ')}`);
    if (!ans.some(a => numTypeable(a, sci))) p.push('数字键盘打不出任何一个答案');
  }
  if (kind === 'letters' && !ans.some(lettersTypeable)) p.push('字母键盘打不出任何一个答案');
  return p;
}
export const sciOf = (grade: string | undefined) => grade === '10' || grade === '11' || grade === '12';
