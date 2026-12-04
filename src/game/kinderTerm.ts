import { isUnlocked, starOf, type Chapter, type Level } from './levels';
import { shuffle, type Question } from './questions';
export { parseTerm } from './questions';

export type TermNo = 1 | 2;
export const TERM_CHAPTER = '期末庆祝', TERM_GRADE = 'K1', TERM_SFX = 'sfx_k_term_celebrate.mp3', TERM_BANNED = /打败|胜利/;
export const termLevelId = (t: TermNo) => `K1:term${t}`;
export const TERM_TEXT = {
  intro: { 1: '哎呀，大乌云有点不开心，我们一起答题逗它笑吧！', 2: '彩虹云来找你玩啦，答对题目它就会变出彩虹哦！' },
  end: { 1: '大乌云被你逗笑啦！', 2: '彩虹云笑得好开心，变出了一道大彩虹！' },
  medal: { 1: '你得到了上学期小勇士奖章！真棒！', 2: '你得到了下学期彩虹奖章！你长大啦！' },
  heart: '点亮一颗爱心！', retry: '没关系，我们再想一想～',
  sleep: { 1: '大乌云要睡觉啦，下次再来玩～', 2: '彩虹云要睡觉啦，下次再来玩～' },
} as const;
export const TERM_KEYS = { intro: { 1: 'p:k_term1_intro', 2: 'p:k_term2_intro' }, end: { 1: 'p:k_term1_end', 2: 'p:k_term2_end' }, medal: { 1: 'p:k_term1_medal', 2: 'p:k_term2_medal' }, heart: 'p:k_term_heart', retry: 'p:k_term_retry', sleep: { 1: 'p:k_term1_sleep', 2: 'p:k_term2_sleep' } } as const;
export const TERM_PENDING_KEYS: readonly string[] = [];
export const TERM_NAME: Record<TermNo, string> = { 1: '上学期 · 逗笑大乌云', 2: '下学期 · 彩虹云来玩' };
export const TERM_MEDAL_NAME: Record<TermNo, string> = { 1: '上学期小勇士奖章', 2: '下学期彩虹奖章' };
export const TERM_MON_NAME: Record<TermNo, string> = { 1: '大乌云', 2: '彩虹云' };
const K1B = 'images/k1_boss/';
export const TERM_IMG = {
  intro2: K1B + 'mon_k1_rainbow_cloud_boss_intro.webp', end2: K1B + 'mon_k1_rainbow_cloud_boss_end.webp',
  overlay1: K1B + 'fx_rainbow_overlay.webp', heartEmpty: K1B + 'ui_heart_empty.webp', heartLit: K1B + 'ui_heart_lit.webp',
  medal: { 1: K1B + 'medal_term1_sun_cloud.webp', 2: K1B + 'medal_term2_rainbow.webp' } as Record<TermNo, string>,
};
export const termStrings = () => [...Object.values(TERM_TEXT.intro), ...Object.values(TERM_TEXT.end), ...Object.values(TERM_TEXT.medal), ...Object.values(TERM_TEXT.sleep), TERM_TEXT.heart, TERM_TEXT.retry, ...Object.values(TERM_NAME), ...Object.values(TERM_MEDAL_NAME), ...Object.values(TERM_MON_NAME), TERM_CHAPTER];

const unitOf = (l: Level) => `${l.volume}|${l.unit}`;
export const withSemesters = (chapters: Chapter[], termOfKey: (k: string) => TermNo | undefined): Chapter[] =>
  chapters.map(ch => ({ ...ch, levels: ch.levels.map(l => {
    let c1 = 0, c2 = 0; for (const k of l.pool) { const t = termOfKey(k); if (t === 1) c1++; else if (t === 2) c2++; }
    return c1 + c2 ? { ...l, sem: (c1 >= c2 ? 1 : 2) as TermNo } : l;
  }) }));
export function termOfChapter(ch: Chapter): Map<string, TermNo> {
  const uIdx = new Map<string, number>(), sem = new Map<string, [number, number]>();
  for (const l of ch.levels) {
    const u = unitOf(l); if (!uIdx.has(u)) uIdx.set(u, uIdx.size);
    if (l.sem) (sem.get(u) ?? sem.set(u, [0, 0]).get(u)!)[l.sem - 1]++;
  }
  const cut = Math.ceil(uIdx.size / 2), out = new Map<string, TermNo>();
  for (const l of ch.levels) { const u = unitOf(l), c = sem.get(u); out.set(l.id, c ? (c[0] >= c[1] ? 1 : 2) : uIdx.get(u)! < cut ? 1 : 2); }
  return out;
}
export function termSlots(ch: Chapter): { after1: number } {
  const m = termOfChapter(ch); let after1 = -1;
  for (let i = 0; i < ch.levels.length; i++) if (m.get(ch.levels[i].id) === 1) after1 = i;
  return { after1 };
}
export const termResume = (saved: number | undefined, hearts: number) => { const n = Math.floor(Number(saved) || 0); return n > 0 && n < hearts ? n : 0; };
export const withTermLit = <P extends { termLit?: Record<string, number> }>(p: P, t: TermNo, lit: number): P => ({ ...p, termLit: { ...p.termLit, [termLevelId(t)]: lit } });
export const clearTermLit = <P extends { termLit?: Record<string, number> }>(p: P, t: TermNo): P => { const { [termLevelId(t)]: _, ...rest } = p.termLit ?? {}; void _; return { ...p, termLit: rest }; };
export const termHintKey = (pid: string, t: TermNo) => `zy.termHint.${pid}.${t}`;
export function termMembers(chapters: Chapter[], t: TermNo): { ch: Chapter; l: Level; i: number }[] {
  const out: { ch: Chapter; l: Level; i: number }[] = [];
  for (const ch of chapters) if (ch.subject !== TERM_CHAPTER) {
    const m = termOfChapter(ch);
    for (let i = 0; i < ch.levels.length; i++) if (m.get(ch.levels[i].id) === t && !ch.levels[i].redirect) out.push({ ch, l: ch.levels[i], i });
  }
  return out;
}
export function termChapter(chapters: Chapter[]): Chapter | null {
  const subj = chapters.filter(c => c.subject !== TERM_CHAPTER); if (!subj.length) return null;
  const levels = ([1, 2] as TermNo[]).map((t): Level => ({
    id: termLevelId(t), chapter: TERM_CHAPTER, index: t - 1, kind: 'normal', name: TERM_NAME[t], volume: '小班', unit: t === 1 ? '上学期' : '下学期',
    pool: [...new Set(termMembers(subj, t).flatMap(x => x.l.pool))], term: t,
  })).filter(l => l.pool.length);
  return levels.length ? { subject: TERM_CHAPTER, name: TERM_CHAPTER, icon: '🌈', levels, volumes: ['小班'], count: new Set(levels.flatMap(l => l.pool)).size } : null;
}
export const termLevels = (chapters: Chapter[], grade: string): Level[] => grade === TERM_GRADE ? termChapter(chapters)?.levels ?? [] : [];
function termUnits(chapters: Chapter[], t: TermNo) {
  const m = new Map<string, Level[]>();
  for (const x of termMembers(chapters, t)) { const k = x.ch.subject + '|' + unitOf(x.l); (m.get(k) ?? m.set(k, []).get(k)!).push(x.l); }
  return m;
}
export const termOpen = (chapters: Chapter[], t: TermNo, stars: Record<string, number>) => { const us = [...termUnits(chapters, t).values()]; return us.length > 0 && us.every(ls => ls.some(l => starOf(l, stars) > 0)); };
export const termBlocker = (chapters: Chapter[], t: TermNo, stars: Record<string, number>) => [...termUnits(chapters, t).values()].find(ls => !ls.some(l => starOf(l, stars) > 0))?.[0];
export function termQuestions(chapters: Chapter[], t: TermNo, stars: Record<string, number>, byKey: Map<string, Question>, ok: (q: Question) => boolean, n: number, rnd = Math.random): Question[] {
  const bySubj = new Map<string, Question[]>(), seen = new Set<string>(), doneKeys = new Set<string>();
  const ms = termMembers(chapters, t), done = ms.filter(x => starOf(x.l, stars) > 0);
  for (const x of done) for (const k of x.l.pool) { const q = byKey.get(k); if (q && ok(q)) doneKeys.add(k); }
  for (const x of doneKeys.size >= n ? done : ms.filter(x => isUnlocked(x.ch.levels, x.i, stars))) {
    for (const k of x.l.pool) { const q = byKey.get(k); if (!q || seen.has(k) || !ok(q)) continue; seen.add(k); (bySubj.get(x.ch.subject) ?? bySubj.set(x.ch.subject, []).get(x.ch.subject)!).push(q); }
  }
  const lists = shuffle([...bySubj.values()].map(a => shuffle(a, rnd)), rnd), out: Question[] = [];
  for (let r = 0; out.length < n && lists.some(a => a.length > r); r++) for (const a of lists) { if (out.length >= n) break; if (a[r]) out.push(a[r]); }
  return out.map((q, i) => ({ q, i })).sort((a, b) => (a.q.difficulty ?? 1) - (b.q.difficulty ?? 1) || a.i - b.i).map(x => x.q);
}
