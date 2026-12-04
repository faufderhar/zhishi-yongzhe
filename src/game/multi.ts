export const MULTI_MAX = 2;
export const multiBand = (band: string) => band === 'J' || band === 'H';
export const isMultiSel = (q: { type: string }) => q.type === '多选';
export interface MultiCtx { band: string; side: 'P' | 'M'; turn: number; used: number; poolHas: boolean }
export function multiRule(c: MultiCtx): { allow: boolean; force: boolean } {
  const allow = multiBand(c.band) && c.poolHas && c.side === 'P' && c.turn > 1 && c.used < MULTI_MAX;
  return { allow, force: allow && c.used === 0 };
}
export function pickWithMulti<T extends { type: string }>(cands: T[], c: MultiCtx, pick: (xs: T[]) => T | undefined): T | undefined {
  const r = multiRule(c);
  if (r.force) { const m = cands.filter(isMultiSel); if (m.length) return pick(m) ?? m[0]; }
  const ok = r.allow ? cands : cands.filter(x => !isMultiSel(x));
  return pick(ok) ?? ok[0];
}
