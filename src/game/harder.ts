import { normStem } from './draw';
type HQ = { key: string; question: string; difficulty: number; subject: string; unit?: string; type: string; usage?: string };
export interface HarderOpts<T> { cur: number; lesson: T[]; prior: T[]; used: T[]; exclude?: string[]; subject?: string; unit?: string; skip?: (x: T) => boolean }
export function pickHarder<T extends HQ>(o: HarderOpts<T>): { q: T; from: 'lesson' | 'prior' } | undefined {
  if (o.cur >= 5) return undefined; const stems = new Set(o.used.map(normStem)), ex = new Set(o.exclude ?? []);
  const best = (xs: T[]) => { let p: T | undefined; for (const x of xs) if (x.difficulty > o.cur && !ex.has(x.key) && !stems.has(normStem(x)) && !o.skip?.(x) && (!o.subject || x.subject === o.subject) && (!o.unit || x.unit === o.unit) && (!p || x.difficulty < p.difficulty)) p = x; return p; };
  const a = best(o.lesson), b = a ? undefined : best(o.prior); return a ? { q: a, from: 'lesson' } : b ? { q: b, from: 'prior' } : undefined;
}
export function anyHarder<T extends HQ>(cands: T[], cur: number, o: { baseKey: string; subject?: string; exclude?: string[]; skip?: (x: T) => boolean; seen?: Set<string>; wrongRun?: Set<string>; wrongHist?: Set<string> }): T | undefined {
  const ex = new Set(o.exclude ?? []), ks = new Set<string>(); let bD = Infinity, bR = Infinity, bQ: T | undefined;
  for (const x of cands) {
    if (x.difficulty <= cur || x.key === o.baseKey || ex.has(x.key) || o.skip?.(x) || (o.subject && x.subject !== o.subject) || ks.has(x.key)) continue;
    ks.add(x.key); if (x.difficulty > bD) continue;
    const r = (o.wrongRun?.has(x.key) ? 0 : 4) + (!o.seen?.has(x.key) ? 0 : o.wrongHist?.has(x.key) ? 1 : 2);
    if (x.difficulty < bD || r < bR) { bD = x.difficulty; bR = r; bQ = x; }
  }
  return bQ;
}
