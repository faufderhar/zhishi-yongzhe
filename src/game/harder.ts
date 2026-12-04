import { normStem } from './draw';

type HQ = { key: string; question: string; difficulty: number; subject: string; unit?: string; type: string; usage?: string };
export interface HarderOpts<T> { cur: number; lesson: T[]; prior: T[]; used: T[]; exclude?: string[]; subject?: string; unit?: string; skip?: (x: T) => boolean }
export function pickHarder<T extends HQ>(o: HarderOpts<T>): { q: T; from: 'lesson' | 'prior' } | undefined {
  if (o.cur >= 5) return undefined;
  const stems = new Set(o.used.map(normStem)), ex = new Set(o.exclude ?? []);
  const best = (xs: T[]) => {
    let pick: T | undefined;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      if (x.difficulty <= o.cur || ex.has(x.key) || stems.has(normStem(x)) || o.skip?.(x) || (o.subject && x.subject !== o.subject) || (o.unit && x.unit !== o.unit)) continue;
      if (!pick || x.difficulty < pick.difficulty) pick = x;
    }
    return pick;
  };
  const a = best(o.lesson); if (a) return { q: a, from: 'lesson' };
  const b = best(o.prior); return b ? { q: b, from: 'prior' } : undefined;
}
export function anyHarder<T extends HQ>(cands: T[], cur: number, o: { baseKey: string; subject?: string; exclude?: string[]; skip?: (x: T) => boolean; seen?: Set<string>; wrongRun?: Set<string>; wrongHist?: Set<string> }): T | undefined {
  const ex = new Set(o.exclude ?? []), ks = new Set<string>();
  let bestD = Infinity, bestR = Infinity, bestQ: T | undefined;
  for (let i = 0; i < cands.length; i++) {
    const x = cands[i];
    if (x.difficulty <= cur || x.key === o.baseKey || ex.has(x.key) || o.skip?.(x) || (o.subject && x.subject !== o.subject) || ks.has(x.key)) continue;
    ks.add(x.key);
    if (x.difficulty > bestD) continue;
    const r = (o.wrongRun?.has(x.key) ? 0 : 4) + (!o.seen?.has(x.key) ? 0 : o.wrongHist?.has(x.key) ? 1 : 2);
    if (x.difficulty < bestD || r < bestR) { bestD = x.difficulty; bestR = r; bestQ = x; }
  }
  return bestQ;
}
