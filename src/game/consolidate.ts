export interface Tier { base: number; tier: number; right: number; wrong: number }
export const tierCap = (base: number) => Math.min(base + 1, 3);
export const newTier = (base: number): Tier => { const b = Math.min(base, tierCap(base)); return { base: b, tier: b, right: 0, wrong: 0 }; };
export function nextTier(t: Tier, correct: boolean, down = 2, max = tierCap(t.base)): Tier {
  if (correct) { const r = t.right + 1; return r >= 2 ? { ...t, tier: Math.min(max, t.tier + 1), right: 0, wrong: 0 } : { ...t, right: r, wrong: 0 }; }
  const w = t.wrong + 1;
  return w >= down ? { ...t, tier: Math.max(1, t.tier - 1), right: 0, wrong: 0 } : { ...t, wrong: w, right: 0 };
}
export const isConsolidating = (t: Tier) => t.tier < Math.min(t.base, tierCap(t.base));
export const tierCost = (d: number, t: Tier) => (isConsolidating(t) && d < t.tier ? 10 : 0) + Math.abs(d - t.tier);
export function pickByTier<T extends { difficulty: number }>(cands: T[], t: Tier, lowTie = false): T | undefined {
  if (!cands.length) return undefined;
  let best = cands[0], bestC = tierCost(best.difficulty, t);
  for (let i = 1; i < cands.length; i++) {
    const q = cands[i], c = tierCost(q.difficulty, t);
    if (c < bestC || (lowTie && c === bestC && q.difficulty < best.difficulty)) { best = q; bestC = c; }
  }
  return best;
}
export const showConsolidateTag = (band: string) => band === 'J' || band === 'H';
