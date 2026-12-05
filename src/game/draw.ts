import { stemOf } from './adaptive';
import { pickByTier, isConsolidating, tierCost, tierCap, type Tier } from './consolidate';
const NORM_RE = /[\s$，。,.？?！!“”"]+/g, NORM_CACHE = new Map<string, string>();
const pickRnd = <T>(a: T[], r = Math.random) => a[Math.floor(r() * a.length) % a.length];
export const REPEAT_CAP = 2, normStem = (q: { question: string }): string => { const s = q.question; let v = NORM_CACHE.get(s); if (v === undefined) { if (NORM_CACHE.size > 4096) NORM_CACHE.clear(); NORM_CACHE.set(s, (v = s.replace(NORM_RE, ''))); } return v; };
export interface BossOpt { wrong: Set<string>; fresh3Left: number }
export interface DrawOpts<T> {
  pred: (x: T) => boolean; curated: Set<string>; seen?: Set<string>; tier: Tier; multi: (xs: T[], pick: (ys: T[]) => T | undefined) => T | undefined;
  force?: (x: T) => boolean; first?: boolean; rnd?: () => number; cap?: number; boss?: BossOpt; strictPred?: boolean; noRepeat?: boolean; }
type Q = { key: string; question: string; difficulty: number; usage?: string };
export function drawNext<T extends Q>(unused: T[], used: T[], o: DrawOpts<T>): { q: T | undefined; repeat: boolean; over?: boolean } {
  const { pred, curated, seen, tier, multi, force, first, rnd, strictPred, boss, noRepeat } = o, cap = o.cap ?? tierCap(tier.base);
  const usedStems = used.length ? new Set(used.map(normStem)) : null, fresh0: T[] = [], allowed: T[] = [];
  for (let i = 0; i < unused.length; i++) { const x = unused[i]; if (!usedStems || !usedStems.has(normStem(x))) { fresh0.push(x); if (pred(x)) allowed.push(x); } }
  const best = (ys: T[]): T | undefined => {
    if (!ys.length) return undefined; let minC = Infinity, minD = Infinity, g1: T | undefined, g2: T | undefined, g3: T | undefined;
    for (let i = 0; i < ys.length; i++) { const d = ys[i].difficulty, c = tierCost(d, tier); if (c < minC || (c === minC && d < minD)) { minC = c; minD = d; } }
    if (first) return pickRnd(ys.filter(x => x.difficulty === minD && tierCost(x.difficulty, tier) === minC), rnd);
    for (let i = 0; i < ys.length; i++) {
      const x = ys[i]; if (x.difficulty !== minD || tierCost(x.difficulty, tier) !== minC) continue;
      const un = !seen?.has(x.key), cu = curated.has(x.key); if (cu && un) return x;
      if (!g1 && un) g1 = x; if (!g2 && cu) g2 = x; if (!g3) g3 = x; }
    return g1 ?? g2 ?? g3; };
  const byG = (xs: T[]) => xs.length ? multi(xs, best) : undefined, hist = (xs: T[]) => { if (!seen?.size) return xs; const u = xs.filter(x => !seen.has(x.key)); return u.length ? u : xs; };
  const byH0 = (xs: T[]) => { const h = hist(xs); return (h !== xs ? byG(h) : undefined) ?? byG(xs); };
  const byH = (xs: T[]) => (force ? (f => f.length ? byH0(f) : undefined)(xs.filter(force)) : undefined) ?? byH0(xs);
  if (boss) {
    let over = false; const pk = (ys: T[]) => { const r = bossTiered(ys, { ...o, cap, boss }); if (r) over = r.over; return r?.q; };
    const by = (xs: T[]) => xs.length ? multi(xs, pk) : undefined, f = force ? allowed.filter(force) : null;
    const q = (f?.length ? by(f) : undefined) ?? by(allowed) ?? (strictPred ? undefined : by(fresh0)) ?? pk(allowed) ?? (strictPred ? undefined : pk(fresh0));
    if (q) return { q, repeat: false, over };
  } else {
    if (isConsolidating(tier)) { const low = allowed.filter(x => x.difficulty <= tier.tier), r = low.length ? byH(low) : undefined; if (r) return { q: r, repeat: false }; }
    const nlf = !!force && !allowed.some(y => force(y) && y.difficulty <= cap);
    let allC = !nlf; for (let i = 0; allC && i < allowed.length; i++) if (allowed[i].difficulty > cap) allC = false;
    const capped = allC ? allowed : allowed.filter(x => x.difficulty <= cap || (nlf && force!(x)));
    const r = (capped.length ? byH(capped) : undefined) ?? (capped !== allowed ? byH(allowed) : undefined) ?? (strictPred ? undefined : byH(fresh0)) ?? pickByTier(hist(allowed), tier, true) ?? (strictPred ? undefined : pickByTier(hist(fresh0), tier, true));
    if (r) return { q: r, repeat: false, over: r.difficulty > Math.max(cap, tier.tier) || (r.difficulty > tier.tier && !multi(capped.filter(x => x.difficulty <= tier.tier), ys => ys[0])) }; }
  if (noRepeat) return { q: undefined, repeat: false };
  const rep = used.filter(pred), pr = (ys: T[]) => pickByTier(ys, tier, true);
  return { q: strictPred ? (rep.length ? (multi(rep, pr) ?? pr(rep)) : undefined) : ((rep.length ? multi(rep, pr) : undefined) ?? multi(used, pr) ?? pr(rep.length ? rep : used)), repeat: true }; }
export function bossTiered<T extends Q>(xs: T[], o: Pick<DrawOpts<T>, 'seen' | 'curated' | 'tier' | 'first' | 'rnd' | 'cap'> & { boss: BossOpt }): { q: T; over: boolean } | undefined {
  if (!xs.length) return undefined; const { seen, curated, tier, first, rnd, boss } = o, cap = o.cap ?? tierCap(tier.base), want = Math.min(tier.tier, cap);
  const sel = (ys: T[]) => { if (!first) return ys.find(x => curated.has(x.key)) ?? ys[0]; const c = ys.filter(x => curated.has(x.key)); return pickRnd(c.length ? c : ys, rnd); };
  const split = (ys: T[]): [T[], T[], T[]] => { const un: T[] = [], wr: T[] = [], sn: T[] = []; for (let i = 0; i < ys.length; i++) (!seen?.has(ys[i].key) ? un : boss.wrong.has(ys[i].key) ? wr : sn).push(ys[i]); return [un, wr, sn]; };
  const bo: T[] = [], byD: T[][] = [[], [], [], [], [], []], above: T[] = [];
  for (let i = 0; i < xs.length; i++) { const x = xs[i]; if (x.usage === 'boss' && x.difficulty <= cap && (!seen?.has(x.key) || boss.wrong.has(x.key))) bo.push(x); if (x.difficulty <= want && x.difficulty >= 1) byD[x.difficulty].push(x); else if (x.difficulty > want) above.push(x); }
  if (bo.length) return { q: sel(bo), over: false };
  for (let d = want; d >= 1; d--) if (byD[d].length) { const [un, wr, sn] = split(byD[d]); for (const ly of (d < 3 || boss.fresh3Left > 0 ? [un, wr, sn] : [wr, sn, un])) if (ly.length) return { q: sel(ly), over: false }; }
  if (!above.length) return undefined; let lo = Infinity; for (let i = 0; i < above.length; i++) if (above[i].difficulty < lo) lo = above[i].difficulty;
  const at = above.filter(x => x.difficulty === lo), [un, wr] = split(at); return { q: sel(un.length ? un : wr.length ? wr : at), over: true }; }
export function unseen<T extends Q>(xs: T[], used: T[]): T[] {
  const ks = new Set<string>(), st = new Set<string>(), seen = new Set<string>(); for (let i = 0; i < used.length; i++) { ks.add(used[i].key); st.add(normStem(used[i])); }
  return xs.filter(x => { const t = normStem(x); return !ks.has(x.key) && !st.has(t) && !seen.has(t) && (seen.add(t), true); }); }
export function refill<T extends Q>(used: T[], reserve: T[], adj: T[][], wrong = new Set<string>(), noRepeat = new Set<string>(), reps = new Map<string, number>()): { pool: T[]; used: T[]; kind: 'reserve' | 'adj' | 'repeat' | 'none' } {
  const fresh = unseen(reserve, used); if (fresh.length) return { pool: fresh, used, kind: 'reserve' };
  for (let i = 0; i < adj.length; i++) { const g = unseen(adj[i], used); if (g.length) return { pool: g, used, kind: 'adj' }; }
  if (!used.length) return { pool: [], used, kind: 'none' };
  const last = used[used.length - 1], ls = stemOf(last), c0 = used.filter(x => !noRepeat.has(x.key) && (reps.get(x.key) ?? 0) < REPEAT_CAP - 1), c1 = c0.filter(x => x !== last && stemOf(x) !== ls);
  const pf = c1.length ? c1 : c0.length > 1 ? c0.filter(x => x !== last) : c0, rep = pf.find(x => wrong.has(x.key)) ?? pf[0];
  return rep ? (reps.set(rep.key, (reps.get(rep.key) ?? 0) + 1), { pool: [rep], used: used.filter(x => x !== rep), kind: 'repeat' }) : { pool: [], used, kind: 'none' }; }
