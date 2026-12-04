import { MASTERED_MAX, XP_MAX } from './limits';
import { DESIGN } from './config';

type KV = [string, unknown][];
interface Prog { stars?: Record<string, number>; plays?: Record<string, unknown>; masteredStars?: number; xp?: number; termLit?: Record<string, number> }
interface Ans { profileId: string; questionId: string; at: number; correct?: boolean }
interface Wr { id: string; updatedAt?: number }
export interface MergeIn { kv: KV; answers: [unknown, Ans][]; wrong: Wr[]; bank: { key: string }[] }
export interface MergeSummary { profilesAdded: number; levelsUpdated: number; wrongAdded: number; answersAdded: number }
export const NUM_MAX = XP_MAX;
const num = (x: unknown, max = NUM_MAX) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? (x > max ? max : x) : 0);

function ansSeen(byProf: Map<string, Map<number, string | Set<string>>>, v: Ans): boolean {
  let pm = byProf.get(v.profileId);
  if (!pm) { pm = new Map([[v.at, v.questionId]]); byProf.set(v.profileId, pm); return false; }
  const cur = pm.get(v.at);
  if (cur === undefined) { pm.set(v.at, v.questionId); return false; }
  if (typeof cur === 'string') { if (cur === v.questionId) return true; pm.set(v.at, new Set([cur, v.questionId])); return false; }
  if (cur.has(v.questionId)) return true;
  cur.add(v.questionId); return false;
}
export function mergeBackup(cur: MergeIn, bk: MergeIn, today: string): { out: MergeIn; summary: MergeSummary } {
  const cm = new Map(cur.kv), bm = new Map(bk.kv);
  const cp = (Array.isArray(cm.get('profiles')) ? cm.get('profiles') : []) as ({ id: string } & Record<string, unknown>)[];
  const bp = (Array.isArray(bm.get('profiles')) ? bm.get('profiles') : []) as ({ id: string } & Record<string, unknown>)[];
  const seenIds = new Set<string>(); for (const c of cp) if (c?.id) seenIds.add(c.id);
  const capAdd = Math.max(0, DESIGN.maxProfiles - cp.length), added: ({ id: string } & Record<string, unknown>)[] = [];
  for (const p of bp) {
    if (added.length >= capAdd) break;
    if (!p?.id || seenIds.has(p.id)) continue;
    seenIds.add(p.id); const { pinVault: _pv, recHash: _rh, ...rest } = p; void _pv; void _rh; added.push(rest);
  }
  const out = new Map(cm), allProfiles = [...cp, ...added]; out.set('profiles', allProfiles);
  let levelsUpdated = 0, answersAdded = 0, wrongAdded = 0;
  for (const p of allProfiles) {
    const k = 'progress:' + p.id, a = cm.get(k) as Prog | undefined, b = bm.get(k) as Prog | undefined;
    if (!b) continue;
    const stars: Record<string, number> = a ? { ...(a.stars ?? {}) } : {}, bs = b.stars;
    if (bs) for (const id in bs) { const v = num(bs[id], 3); if (!a ? (stars[id] = v, v > 0) : v > num(stars[id], 3)) { stars[id] = v; levelsUpdated++; } }
    const tl: Record<string, number> = {};
    for (const src of a ? [a.termLit, b.termLit] : [b.termLit]) if (src) for (const id in src) if (!num(stars[id])) { const v = num(src[id], 20); if (v > (tl[id] ?? 0)) tl[id] = v; }
    if (!a) { const { termLit: _t, ...bRest } = b; void _t; out.set(k, { ...bRest, stars, xp: num(b.xp), masteredStars: num(b.masteredStars, MASTERED_MAX), ...(Object.keys(tl).length ? { termLit: tl } : {}) }); }
    else out.set(k, { ...a, stars, xp: Math.max(num(a.xp), num(b.xp)), masteredStars: Math.max(num(a.masteredStars, MASTERED_MAX), num(b.masteredStars, MASTERED_MAX)), ...(a.termLit || b.termLit ? { termLit: tl } : {}) });
  }
  for (const p of added) for (const pre of ['skills:', 'usage:', 'rollup:']) {
    const k = pre + p.id, v = bm.get(k); if (v === undefined || out.has(k)) continue;
    if (pre === 'usage:' && v && typeof v === 'object') { const u = { ...(v as Record<string, unknown>) }; delete u[today]; out.set(k, u); } else out.set(k, v);
  }
  const answers: [unknown, Ans][] = [], byProf = new Map<string, Map<number, string | Set<string>>>();
  for (let i = 0; i < cur.answers.length; i++) { const row = cur.answers[i], v = row[1]; if (v) { answers.push(row); ansSeen(byProf, v); } }
  for (let i = 0; i < bk.answers.length; i++) { const row = bk.answers[i], v = row[1]; if (v && !ansSeen(byProf, v)) { answers.push(row); answersAdded++; } }
  const wm = new Map<string, Wr>();
  for (let i = 0; i < cur.wrong.length; i++) wm.set(cur.wrong[i].id, cur.wrong[i]);
  for (let i = 0; i < bk.wrong.length; i++) { const w = bk.wrong[i], o = wm.get(w.id); if (!o) { wm.set(w.id, w); wrongAdded++; } else if ((w.updatedAt ?? 0) > (o.updatedAt ?? 0)) wm.set(w.id, w); }
  const bkKeys = new Set<string>(), bank: { key: string }[] = [];
  for (let i = 0; i < cur.bank.length; i++) { bank.push(cur.bank[i]); bkKeys.add(cur.bank[i].key); }
  for (let i = 0; i < bk.bank.length; i++) { const q = bk.bank[i]; if (q?.key && !bkKeys.has(q.key)) { bkKeys.add(q.key); bank.push(q); } }
  return { out: { kv: [...out.entries()], answers, wrong: [...wm.values()], bank }, summary: { profilesAdded: added.length, levelsUpdated, wrongAdded, answersAdded } };
}
