import { MASTERED_MAX, XP_MAX } from './limits';
import { DESIGN } from './config';
type KV = [string, unknown][];
interface Prog { stars?: Record<string, number>; plays?: Record<string, unknown>; masteredStars?: number; xp?: number; termLit?: Record<string, number> }
interface Ans { profileId: string; questionId: string; at: number; correct?: boolean }
interface Wr { id: string; updatedAt?: number }
export interface MergeIn { kv: KV; answers: [unknown, Ans][]; wrong: Wr[]; bank: { key: string }[] }
export interface MergeSummary { profilesAdded: number; levelsUpdated: number; wrongAdded: number; answersAdded: number }
export const NUM_MAX = XP_MAX;
const num = (x: unknown, max = NUM_MAX) => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? (x > max ? max : x) : 0;
function ansSeen(byProf: Map<string, Map<number, string | Set<string>>>, v: Ans): boolean {
  const pm = byProf.get(v.profileId); if (!pm) { byProf.set(v.profileId, new Map([[v.at, v.questionId]])); return false; }
  const cur = pm.get(v.at); if (cur === undefined) { pm.set(v.at, v.questionId); return false; }
  return typeof cur === 'string' ? (cur === v.questionId || (pm.set(v.at, new Set([cur, v.questionId])), false)) : cur.has(v.questionId) || (cur.add(v.questionId), false); }
export function mergeBackup(cur: MergeIn, bk: MergeIn, today: string): { out: MergeIn; summary: MergeSummary } {
  const cm = new Map(cur.kv), bm = new Map(bk.kv), list = (v: unknown) => (Array.isArray(v) ? v : []) as ({ id: string } & Record<string, unknown>)[];
  const cp = list(cm.get('profiles')), bp = list(bm.get('profiles')), seenIds = new Set(cp.map(c => c?.id).filter(Boolean)), capAdd = Math.max(0, DESIGN.maxProfiles - cp.length), added: ({ id: string } & Record<string, unknown>)[] = [];
  for (const p of bp) { if (added.length >= capAdd) break; if (!p?.id || seenIds.has(p.id)) continue; seenIds.add(p.id); const r = { ...p }; delete r.pinVault; delete r.recHash; added.push(r); }
  const out = new Map(cm), allProfiles = [...cp, ...added]; out.set('profiles', allProfiles); let levelsUpdated = 0, answersAdded = 0, wrongAdded = 0;
  for (const p of allProfiles) {
    const k = 'progress:' + p.id, a = cm.get(k) as Prog | undefined, b = bm.get(k) as Prog | undefined; if (!b) continue;
    const stars: Record<string, number> = a ? { ...(a.stars ?? {}) } : {}, bs = b.stars, tl: Record<string, number> = {};
    if (bs) for (const id in bs) { const v = num(bs[id], 3); if (!a ? (stars[id] = v, v > 0) : v > num(stars[id], 3)) { stars[id] = v; levelsUpdated++; } }
    for (const src of a ? [a.termLit, b.termLit] : [b.termLit]) if (src) for (const id in src) if (!num(stars[id])) { const v = num(src[id], 20); if (v > (tl[id] ?? 0)) tl[id] = v; }
    const base: Prog = a ? { ...a } : { ...b }; if (!a) delete base.termLit;
    out.set(k, { ...base, stars, xp: Math.max(a ? num(a.xp) : 0, num(b.xp)), masteredStars: Math.max(a ? num(a.masteredStars, MASTERED_MAX) : 0, num(b.masteredStars, MASTERED_MAX)), ...((a ? (a.termLit || b.termLit) : Object.keys(tl).length) ? { termLit: tl } : {}) }); }
  for (const p of added) for (const pre of ['skills:', 'usage:', 'rollup:']) { const k = pre + p.id, v = bm.get(k); if (v === undefined || out.has(k)) continue; if (pre === 'usage:' && v && typeof v === 'object') { const u = { ...(v as Record<string, unknown>) }; delete u[today]; out.set(k, u); } else out.set(k, v); }
  const answers: [unknown, Ans][] = [], byProf = new Map<string, Map<number, string | Set<string>>>(), wm = new Map<string, Wr>(), bkKeys = new Set<string>(), bank: { key: string }[] = [];
  for (let i = 0; i < cur.answers.length; i++) { const row = cur.answers[i], v = row[1]; if (v) { answers.push(row); ansSeen(byProf, v); } }
  for (let i = 0; i < bk.answers.length; i++) { const row = bk.answers[i], v = row[1]; if (v && !ansSeen(byProf, v)) { answers.push(row); answersAdded++; } }
  for (let i = 0; i < cur.wrong.length; i++) wm.set(cur.wrong[i].id, cur.wrong[i]);
  for (let i = 0; i < bk.wrong.length; i++) { const w = bk.wrong[i], o = wm.get(w.id); if (!o) { wm.set(w.id, w); wrongAdded++; } else if ((w.updatedAt ?? 0) > (o.updatedAt ?? 0)) wm.set(w.id, w); }
  for (let i = 0; i < cur.bank.length; i++) { bank.push(cur.bank[i]); bkKeys.add(cur.bank[i].key); }
  for (let i = 0; i < bk.bank.length; i++) { const q = bk.bank[i]; if (q?.key && !bkKeys.has(q.key)) { bkKeys.add(q.key); bank.push(q); } }
  return { out: { kv: [...out.entries()], answers, wrong: [...wm.values()], bank }, summary: { profilesAdded: added.length, levelsUpdated, wrongAdded, answersAdded } }; }
