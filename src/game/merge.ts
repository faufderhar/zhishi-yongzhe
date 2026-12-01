import { MASTERED_MAX, XP_MAX } from './limits';
import { DESIGN } from './config';
/* r14 策划：合并导入规则（纯函数，便于测试）
   - 档案按 ID 匹配，备份里有、本机没有的加进来；本机已有的档案信息保持本机
   - 星星 / 经验 / 已掌握星取较高值（解锁进度由星星决定）；当天玩的次数保持本机
   - 错题本、答题记录取并集去重（同一错题保留更新时间较晚的一条）
   - 家长密码、时长设置、今天已用时长、锁、时钟等设备状态保持本机 */
type KV = [string, unknown][];
interface Prog { stars?: Record<string, number>; plays?: Record<string, unknown>; masteredStars?: number; xp?: number; termLit?: Record<string, number> }
interface Ans { profileId: string; questionId: string; at: number; correct?: boolean }
interface Wr { id: string; updatedAt?: number }
export interface MergeIn { kv: KV; answers: [unknown, Ans][]; wrong: Wr[]; bank: { key: string }[] }
export interface MergeSummary { profilesAdded: number; levelsUpdated: number; wrongAdded: number; answersAdded: number }
export const NUM_MAX = XP_MAX;   // r15 技术QA R141-5：数字字段夹到合理上限
const num = (x: unknown, max = NUM_MAX) => { const n = typeof x === 'number' ? x : NaN; return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0; };   // r14.1 技术QA R14-3："NaN" 等坏值按 0
export function mergeBackup(cur: MergeIn, bk: MergeIn, today: string): { out: MergeIn; summary: MergeSummary } {
  const cm = new Map(cur.kv), bm = new Map(bk.kv);
  const cp = (Array.isArray(cm.get('profiles')) ? cm.get('profiles') : []) as ({ id: string } & Record<string, unknown>)[];
  const bp = (Array.isArray(bm.get('profiles')) ? bm.get('profiles') : []) as ({ id: string } & Record<string, unknown>)[];
  const seenIds = new Set(cp.map(c => c?.id).filter(Boolean));
  const capAdd = Math.max(0, DESIGN.maxProfiles - cp.length);
  const added: ({ id: string } & Record<string, unknown>)[] = [];
  for (const p of bp) {
    if (added.length >= capAdd) break;
    if (!p || !p.id || seenIds.has(p.id)) continue;
    seenIds.add(p.id);
    const { pinVault: _pv, recHash: _rh, ...rest } = p; void _pv; void _rh;
    added.push(rest);
  }
  const out = new Map(cm); out.set('profiles', [...cp, ...added]);
  let levelsUpdated = 0;
  for (const p of [...cp, ...added]) {
    const k = 'progress:' + p.id; const a = cm.get(k) as Prog | undefined, b = bm.get(k) as Prog | undefined;
    if (!b) continue;
    if (!a) {
      const st = Object.fromEntries(Object.entries(b.stars ?? {}).map(([id, v]) => [id, Math.min(3, num(v))]));
      const tl: Record<string, number> = {};
      for (const [id, v] of Object.entries(b.termLit ?? {})) if (!num(st[id]) && num(v, 20) > 0) tl[id] = num(v, 20);
      const { termLit: _t, ...bRest } = b; void _t;
      out.set(k, { ...bRest, stars: st, xp: num(b.xp), masteredStars: num(b.masteredStars, MASTERED_MAX), ...(Object.keys(tl).length ? { termLit: tl } : {}) });
      levelsUpdated += Object.values(st).filter(v => v > 0).length;
      continue;
    }
    const stars = { ...(a.stars ?? {}) };
    for (const [id, v0] of Object.entries(b.stars ?? {})) { const v = Math.min(3, num(v0)); if (v > num(stars[id])) { stars[id] = v; levelsUpdated++; } }
    // r17：期末关已点亮的爱心——取多的；这关已经有星（完成过）就不再带回旧的半截进度
    const tl: Record<string, number> = {};
    for (const [id, v] of Object.entries(a.termLit ?? {})) if (!num(stars[id]) && num(v, 20) > 0) tl[id] = num(v, 20);
    for (const [id, v] of Object.entries(b.termLit ?? {})) if (!num(stars[id]) && num(v, 20) > num(tl[id], 20)) tl[id] = num(v, 20);
    out.set(k, { ...a, stars, xp: Math.max(num(a.xp), num(b.xp)), masteredStars: Math.max(num(a.masteredStars, MASTERED_MAX), num(b.masteredStars, MASTERED_MAX)), ...(a.termLit || b.termLit ? { termLit: tl } : {}) });
  }
  for (const p of added) for (const pre of ['skills:', 'usage:', 'rollup:']) {
    const k = pre + p.id; const v = bm.get(k); if (v === undefined || out.has(k)) continue;
    if (pre === 'usage:' && v && typeof v === 'object') { const u = { ...(v as Record<string, unknown>) }; delete u[today]; out.set(k, u); } else out.set(k, v);   // 今天的用时不从备份带过来
  }
  const sig = (x: Ans) => `${x.profileId}|${x.questionId}|${x.at}`;
  const curAns = cur.answers.filter(([, v]) => !!v);
  const have = new Set(curAns.map(([, v]) => sig(v)));
  const newAns = bk.answers.filter(([, v]) => { if (!v) return false; const s = sig(v); if (have.has(s)) return false; have.add(s); return true; });
  const wm = new Map(cur.wrong.map(w => [w.id, w])); let wrongAdded = 0;
  for (const w of bk.wrong) { const o = wm.get(w.id); if (!o) { wm.set(w.id, w); wrongAdded++; } else if ((w.updatedAt ?? 0) > (o.updatedAt ?? 0)) wm.set(w.id, w); }
  const bkKeys = new Set(cur.bank.map(q => q.key));
  const newBank = bk.bank.filter(q => { if (!q?.key || bkKeys.has(q.key)) return false; bkKeys.add(q.key); return true; });
  return { out: { kv: [...out.entries()], answers: [...curAns, ...newAns], wrong: [...wm.values()], bank: [...cur.bank, ...newBank] },
    summary: { profilesAdded: added.length, levelsUpdated, wrongAdded, answersAdded: newAns.length } };
}
