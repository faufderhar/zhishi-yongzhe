import { shuffle, type Question } from './questions';
import type { BandConfig, LevelKind } from './grades';
export interface SubjectSkill { level: number; right: number; wrong: number; locked?: boolean }
export type Skills = Record<string, SubjectSkill>;
export const newSkill = (cfg: BandConfig): SubjectSkill => ({ level: Math.min(cfg.adaptive.max, 2), right: 0, wrong: 0 }), reviewAllowed = (shown: number, lastRev: number) => shown >= 2 && (lastRev < 0 || shown - lastRev >= 4);
export function updateSkill(s: SubjectSkill | undefined, correct: boolean, cfg: BandConfig): SubjectSkill {
  const cur = s ?? newSkill(cfg), { up, down, min, max } = cfg.adaptive; if (cur.locked) return cur;
  if (correct) { const r = cur.right + 1; return r >= up && cur.level < max ? { level: cur.level + 1, right: 0, wrong: 0 } : { ...cur, right: r, wrong: 0 }; }
  const w = cur.wrong + 1; return w >= down && cur.level > min ? { level: cur.level - 1, right: 0, wrong: 0 } : { ...cur, right: 0, wrong: w }; }
export function selectQuestions(opts: { pool: Question[]; fallback: Question[]; n: number; rank?: (q: Question) => number; target: number; kind: LevelKind; due?: Question[]; recentCorrect?: Set<string>; rnd?: () => number; maxDifficulty?: number }): Question[] {
  const { pool, fallback, n, kind, due = [], recentCorrect = new Set(), rnd = Math.random, rank } = opts, maxD = opts.maxDifficulty ?? 5, out: Question[] = [], used = new Set<string>(), nRev = Math.min(due.length, Math.round(n * 0.2));
  if (nRev > 0) for (const q of shuffle(due.filter(q => q.difficulty <= maxD), rnd)) { if (out.length >= nRev) break; if (!used.has(q.key)) { out.push(q); used.add(q.key); } }
  const base = opts.target + (kind === 'elite' ? 1 : 0), rankOf = rank ? new Map<string, number>() : null, getR = (q: Question) => rankOf!.get(q.key) ?? (rankOf!.set(q.key, rank!(q)), rankOf!.get(q.key)!);
  const mk = (src: Question[]) => {
    let shuf: Question[] | null = null; const byT = new Map<number, { arr: Question[]; idx: number }>();
    return (t: number) => {
      let s = byT.get(t);
      if (!s) {
        shuf ??= shuffle(src.filter(q => q.difficulty <= maxD), rnd); let arr: Question[];
        if (!rankOf) {
          const bk: Question[][] = [[], [], [], [], [], [], [], [], [], [], [], []];
          for (let i = 0; i < shuf.length; i++) { const q = shuf[i], d = Math.abs(q.difficulty - t); bk[(d < 6 ? d : 5) * 2 + (recentCorrect.has(q.key) ? 1 : 0)].push(q); }
          arr = []; for (let i = 0; i < 12; i++) for (let j = 0; j < bk[i].length; j++) arr.push(bk[i][j]);
        } else arr = shuf.slice().sort((a, b) => (getR(a) - getR(b)) || Math.abs(a.difficulty - t) - Math.abs(b.difficulty - t) || (+recentCorrect.has(a.key)) - (+recentCorrect.has(b.key)));
        byT.set(t, (s = { arr, idx: 0 })); }
      while (s.idx < s.arr.length) { const q = s.arr[s.idx++]; if (!used.has(q.key)) return q; } return undefined; }; };
  const fp = mk(pool), ff = mk(fallback);
  while (out.length < n) { const t = kind === 'boss' && (out.length + 1) % 3 === 0 ? base + 1 : base, q = fp(t) ?? ff(t); if (!q) break; out.push(q); used.add(q.key); }
  return out; }
export function spreadTemplates<T extends { key: string; tags: string[]; template?: string }>(qs: T[], candidates: T[] = []): T[] {
  const tk = (q: T) => q.template || q.tags[0] || q.key, all: T[] = [], seen = new Set<string>(); let keep: T[] = [];
  for (const list of [qs, candidates]) for (const q of list) if (!seen.has(q.key)) { seen.add(q.key); all.push(q); }
  for (const cap of [2, 3, Infinity]) { const cnt = new Map<string, number>(); keep = []; for (const q of all) { if (keep.length >= qs.length) break; const k = tk(q), n = cnt.get(k) ?? 0; if (n < cap) { keep.push(q); cnt.set(k, n + 1); } } if (keep.length >= qs.length) break; }
  const out: T[] = [], rest = keep.map(q => ({ q, k: tk(q) }));
  for (let lk = ''; rest.length;) { const f = out.length ? rest.findIndex(x => x.k !== lk) : 0, [p] = rest.splice(f >= 0 ? f : 0, 1); out.push(p.q); lk = p.k; }
  return out; }
export function spaceReviews<T>(list: T[], isRev: (x: T) => boolean): T[] {
  const non: T[] = [], rev: T[] = [], out: T[] = []; for (let i = 0; i < list.length; i++) (isRev(list[i]) ? rev : non).push(list[i]);
  for (let ni = 0, ri = 0, nx = 2; ni < non.length || ri < rev.length;) { if (ri < rev.length && out.length >= nx) { out.push(rev[ri++]); nx = out.length + 3; } else if (ni < non.length) out.push(non[ni++]); else { if (non.length < 2) while (ri < rev.length) out.push(rev[ri++]); break; } }
  return out; }
export const reviewGate = <T>(cands: T[], isRev: (x: T) => boolean, revOk: boolean, more: T[] = []): { list: T[]; borrowed?: T } => { if (revOk) return { list: cands }; const nr = cands.filter(x => !isRev(x)); if (nr.length) return { list: nr }; const b = more.find(x => !isRev(x)); return b ? { list: [b], borrowed: b } : { list: cands }; };
const STEM_RE = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\p{N}\s\p{P}\p{S}]/gu, STEM_C = new Map<string, string>();
export const stemOf = (x: { key: string; question?: string }): string => { const q = x.question; if (!q) return x.key; let s = STEM_C.get(q); if (s === undefined) { if (STEM_C.size > 4096) STEM_C.clear(); STEM_C.set(q, (s = q.replace(STEM_RE, ''))); } return s || x.key; };
export function noAdjacent<T extends { key: string; question?: string }>(list: T[], prev?: T): T[] {
  if (list.length <= 1) return list.slice();
  const rest = list.map(x => ({ x, s: stemOf(x) })), cnt = new Map<string, number>(), out: T[] = [];
  for (let i = 0; i < rest.length; i++) cnt.set(rest[i].s, (cnt.get(rest[i].s) ?? 0) + 1);
  for (let last = prev ? stemOf(prev) : undefined; rest.length;) {
    const half = rest.length / 2; let must: string | undefined, idx = 0;
    for (const [k, c] of cnt) if (k !== last && c > half) { must = k; break; }
    for (let i = 0; i < rest.length; i++) if (must ? rest[i].s === must : rest[i].s !== last) { idx = i; break; }
    const [p] = rest.splice(idx, 1), rem = cnt.get(p.s)! - 1; if (rem > 0) cnt.set(p.s, rem); else cnt.delete(p.s); out.push(p.x); last = p.s; }
  return out; }
