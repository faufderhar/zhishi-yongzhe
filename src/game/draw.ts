import { stemOf } from './adaptive';
import { pickByTier, isConsolidating, tierCost, tierCap, type Tier } from './consolidate';

const NORM_RE = /[\s$，。,.？?！!“”"]+/g, NORM_CACHE = new Map<string, string>();
export function normStem(q: { question: string }): string {
  const s = q.question; let v = NORM_CACHE.get(s);
  if (v === undefined) { if (NORM_CACHE.size > 4096) NORM_CACHE.clear(); NORM_CACHE.set(s, (v = s.replace(NORM_RE, ''))); }
  return v;
}
export interface BossOpt { wrong: Set<string>; fresh3Left: number }
export interface DrawOpts<T> {
  pred: (x: T) => boolean; curated: Set<string>; seen?: Set<string>; tier: Tier;
  multi: (xs: T[], pick: (ys: T[]) => T | undefined) => T | undefined;
  force?: (x: T) => boolean; first?: boolean; rnd?: () => number; cap?: number;
  boss?: BossOpt; strictPred?: boolean; noRepeat?: boolean;
}
type Q = { key: string; question: string; difficulty: number; usage?: string };

export function drawNext<T extends Q>(unused: T[], used: T[], o: DrawOpts<T>): { q: T | undefined; repeat: boolean; over?: boolean } {
  const usedStems = used.length ? new Set(used.map(normStem)) : null, fresh0: T[] = [], allowed: T[] = [];
  for (let i = 0; i < unused.length; i++) {
    const x = unused[i];
    if (!usedStems || !usedStems.has(normStem(x))) { fresh0.push(x); if (o.pred(x)) allowed.push(x); }
  }
  const best = (ys: T[]): T | undefined => {
    if (!ys.length) return undefined;
    let minC = Infinity, minD = Infinity;
    for (let i = 0; i < ys.length; i++) { const d = ys[i].difficulty, c = tierCost(d, o.tier); if (c < minC || (c === minC && d < minD)) { minC = c; minD = d; } }
    if (o.first) { const n = ys.filter(x => x.difficulty === minD && tierCost(x.difficulty, o.tier) === minC); return n[Math.floor((o.rnd ?? Math.random)() * n.length) % n.length]; }
    let g1: T | undefined, g2: T | undefined, g3: T | undefined;
    for (let i = 0; i < ys.length; i++) {
      const x = ys[i]; if (x.difficulty !== minD || tierCost(x.difficulty, o.tier) !== minC) continue;
      const un = !o.seen?.has(x.key), cu = o.curated.has(x.key);
      if (cu && un) return x;
      if (!g1 && un) g1 = x; if (!g2 && cu) g2 = x; if (!g3) g3 = x;
    }
    return g1 ?? g2 ?? g3;
  };
  const byGroups = (xs: T[]) => xs.length ? o.multi(xs, best) : undefined;
  const hist = (xs: T[]) => { if (!o.seen?.size) return xs; const u = xs.filter(x => !o.seen!.has(x.key)); return u.length ? u : xs; };
  const byHist0 = (xs: T[]) => { const h = hist(xs); return (h !== xs ? byGroups(h) : undefined) ?? byGroups(xs); };
  const byHist = (xs: T[]) => { if (o.force) { const f = xs.filter(o.force); if (f.length) { const r = byHist0(f); if (r) return r; } } return byHist0(xs); };
  const cap = o.cap ?? tierCap(o.tier.base);
  if (o.boss) {
    let over = false;
    const pk = (ys: T[]) => { const r = bossTiered(ys, { ...o, cap, boss: o.boss! }); if (r) over = r.over; return r?.q; };
    const by = (xs: T[]) => xs.length ? o.multi(xs, pk) : undefined, f = o.force ? allowed.filter(o.force) : null;
    const q = (f?.length ? by(f) : undefined) ?? by(allowed) ?? (o.strictPred ? undefined : by(fresh0)) ?? pk(allowed) ?? (o.strictPred ? undefined : pk(fresh0));
    if (q) return { q, repeat: false, over };
  } else {
    if (isConsolidating(o.tier)) { const low = allowed.filter(x => x.difficulty <= o.tier.tier); const r = low.length ? byHist(low) : undefined; if (r) return { q: r, repeat: false }; }
    const noLowForce = !!o.force && !allowed.some(y => o.force!(y) && y.difficulty <= cap);
    let allCap = !noLowForce; for (let i = 0; allCap && i < allowed.length; i++) if (allowed[i].difficulty > cap) allCap = false;
    const capped = allCap ? allowed : allowed.filter(x => x.difficulty <= cap || (noLowForce && o.force!(x)));
    const r = (capped.length ? byHist(capped) : undefined) ?? (capped !== allowed ? byHist(allowed) : undefined) ?? (o.strictPred ? undefined : byHist(fresh0)) ?? pickByTier(hist(allowed), o.tier, true) ?? (o.strictPred ? undefined : pickByTier(hist(fresh0), o.tier, true));
    if (r) return { q: r, repeat: false, over: r.difficulty > Math.max(cap, o.tier.tier) || (r.difficulty > o.tier.tier && !o.multi(capped.filter(x => x.difficulty <= o.tier.tier), ys => ys[0])) };
  }
  if (o.noRepeat) return { q: undefined, repeat: false };
  const rep = used.filter(o.pred), pickRep = (ys: T[]) => pickByTier(ys, o.tier, true);
  if (o.strictPred) return { q: rep.length ? (o.multi(rep, pickRep) ?? pickRep(rep)) : undefined, repeat: true };
  return { q: (rep.length ? o.multi(rep, pickRep) : undefined) ?? o.multi(used, pickRep) ?? pickRep(rep.length ? rep : used), repeat: true };
}

export function bossTiered<T extends Q>(xs: T[], o: Pick<DrawOpts<T>, 'seen' | 'curated' | 'tier' | 'first' | 'rnd' | 'cap'> & { boss: BossOpt }): { q: T; over: boolean } | undefined {
  if (!xs.length) return undefined;
  const cap = o.cap ?? tierCap(o.tier.base), want = Math.min(o.tier.tier, cap);
  const sel = (ys: T[]) => {
    if (!o.first) { for (let i = 0; i < ys.length; i++) if (o.curated.has(ys[i].key)) return ys[i]; return ys[0]; }
    const c = ys.filter(x => o.curated.has(x.key)), g = c.length ? c : ys;
    return g[Math.floor((o.rnd ?? Math.random)() * g.length) % g.length];
  };
  const split = (ys: T[]): [T[], T[], T[]] => {
    const un: T[] = [], wr: T[] = [], sn: T[] = [];
    for (let i = 0; i < ys.length; i++) (!o.seen?.has(ys[i].key) ? un : o.boss.wrong.has(ys[i].key) ? wr : sn).push(ys[i]);
    return [un, wr, sn];
  };
  const bo: T[] = [], byD: T[][] = [[], [], [], [], [], []], above: T[] = [];
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (x.usage === 'boss' && x.difficulty <= cap && (!o.seen?.has(x.key) || o.boss.wrong.has(x.key))) bo.push(x);
    if (x.difficulty <= want && x.difficulty >= 1) byD[x.difficulty].push(x); else if (x.difficulty > want) above.push(x);
  }
  if (bo.length) return { q: sel(bo), over: false };
  for (let d = want; d >= 1; d--) if (byD[d].length) {
    const [un, wr, sn] = split(byD[d]);
    for (const layer of (d < 3 || o.boss.fresh3Left > 0 ? [un, wr, sn] : [wr, sn, un])) if (layer.length) return { q: sel(layer), over: false };
  }
  if (!above.length) return undefined;
  let lo = Infinity; for (let i = 0; i < above.length; i++) if (above[i].difficulty < lo) lo = above[i].difficulty;
  const at = above.filter(x => x.difficulty === lo), [un, wr] = split(at);
  return { q: sel(un.length ? un : wr.length ? wr : at), over: true };
}

export function unseen<T extends Q>(xs: T[], used: T[]): T[] {
  const ks = new Set<string>(), st = new Set<string>(), seen = new Set<string>();
  for (let i = 0; i < used.length; i++) { ks.add(used[i].key); st.add(normStem(used[i])); }
  return xs.filter(x => { const t = normStem(x); if (ks.has(x.key) || st.has(t) || seen.has(t)) return false; seen.add(t); return true; });
}

export const REPEAT_CAP = 2;
export function refill<T extends Q>(used: T[], reserve: T[], adj: T[][], wrong: Set<string> = new Set(), noRepeat: Set<string> = new Set(), reps: Map<string, number> = new Map()): { pool: T[]; used: T[]; kind: 'reserve' | 'adj' | 'repeat' | 'none' } {
  const fresh = unseen(reserve, used); if (fresh.length) return { pool: fresh, used, kind: 'reserve' };
  for (let i = 0; i < adj.length; i++) { const g = unseen(adj[i], used); if (g.length) return { pool: g, used, kind: 'adj' }; }
  if (!used.length) return { pool: [], used, kind: 'none' };
  const last = used[used.length - 1], lastStem = stemOf(last);
  const cand0 = used.filter(x => !noRepeat.has(x.key) && (reps.get(x.key) ?? 0) < REPEAT_CAP - 1);
  const cand1 = cand0.filter(x => x !== last && stemOf(x) !== lastStem);
  const rep = (cand1.length ? cand1 : cand0.length > 1 ? cand0.filter(x => x !== last) : cand0).find(x => wrong.has(x.key)) ?? (cand1[0] ?? (cand0.length > 1 ? cand0.find(x => x !== last) : cand0[0]));
  if (!rep) return { pool: [], used, kind: 'none' };
  reps.set(rep.key, (reps.get(rep.key) ?? 0) + 1);
  return { pool: [rep], used: used.filter(x => x !== rep), kind: 'repeat' };
}
