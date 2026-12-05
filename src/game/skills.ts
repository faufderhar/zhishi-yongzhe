/* 角色技能：随机释放判定。F1 解除负面状态当前没有负面状态来源，只留着不改逻辑。 */
import { SKILL_DATA, type SkillDef, type SkillSeg } from './skills.data';
import { SKILL, ENERGY_CAP, WAGER } from './balance';
import type { Band } from './grades';
export type { SkillDef, SkillSeg } from './skills.data';
const BY_ID = new Map<string, SkillDef>(), BY_SM = new Map<string, SkillDef[]>(), BLK = new Map<string, { mine: SkillDef[]; theirs: SkillDef[] } | null>();
for (const k of SKILL_DATA) { BY_ID.set(k.id, k); const key = `${k.seg}|${k.major}`; (BY_SM.get(key) ?? BY_SM.set(key, []).get(key)!).push(k); }
export interface SkillRoll { dry: number; last: Record<string, string | undefined>; cd: Record<string, number> }
export const segOf = (b: Band): SkillSeg => b === 'K' ? 'K' : b === 'G1' ? 'P12' : b === 'G2' || b === 'G3' ? 'P36' : b === 'J' ? 'J' : 'H', isVisualSeg = (s: SkillSeg) => s === 'K' || s === 'P12';
export const skillsFor = (s: SkillSeg, m: string): SkillDef[] => BY_SM.get(`${s}|${m}`) ?? [], skillById = (id: string) => BY_ID.get(id), newRoll = (): SkillRoll => ({ dry: 0, last: {}, cd: {} }), skillLine = (k: SkillDef) => `${k.name}：${k.effectText}`;
export const RING_TAG = { must: '答对必放', cap: '满5必放' } as const, TRIGGER_TAG = { energy: '能量满', pity: '保底触发', luck: '幸运触发' } as const, SKILL_BLOCK_HEAD = '技能（答对时自动放，不用按）';
export const SKILL_TRIGGER_TEXT = '技能只在答对时放。每次答对有 20% 机会；答对后能量到 5 点，这道题一定放；连续 4 次答对没放，第 5 次一定放。放完能量清零。同一边的两个技能轮流出。答错、超时、漏选不会放。';
export const SKILL_COOLDOWN_TEXT = '冷却：放过的技能，接下来 3 个回合（控制、恢复、清心类 4 个回合；双方回合都算）不会再出；这一边的技能都在冷却时，「一定放」顺延到下一次答对。';
export function tickCd(r: SkillRoll): SkillRoll {
  let any = false; for (const k in r.cd) { void k; any = true; break; } if (!any) return r;
  const cd: Record<string, number> = {}; for (const k in r.cd) if (r.cd[k] > 1) cd[k] = r.cd[k] - 1; return { ...r, cd };
}
const readyPool = (r0: SkillRoll, seg: SkillSeg, major: string, side: 'P' | 'M') => { const v = isVisualSeg(seg); return skillsFor(seg, major).filter(k => (v || (side === 'P' ? k.type === 'atk' : k.type !== 'atk')) && !(r0.cd[k.id] > 0)); };
export const triggerWhy = (r0: SkillRoll, seg: SkillSeg, energy?: number): 'energy' | 'pity' | 'luck' => { const v = isVisualSeg(seg); return !v && (energy ?? 0) >= ENERGY_CAP ? 'energy' : r0.dry >= SKILL.pity[v ? 'visual' : 'battle'] ? 'pity' : 'luck'; };
export const ringTag = (r0: SkillRoll, seg: SkillSeg, major: string, side: 'P' | 'M', energy: number, opts?: { combo?: number; wager?: boolean }): keyof typeof RING_TAG =>
  readyPool(r0, seg, major, side).length && triggerWhy(r0, seg, Math.min(ENERGY_CAP, energy + 1 + ((opts?.combo ?? -1) === 2 ? 1 : 0) + (side === 'P' && opts?.wager ? WAGER.energy : 0))) !== 'luck' ? 'must' : 'cap';
export function skillBlock(seg: SkillSeg, major: string): { mine: SkillDef[]; theirs: SkillDef[] } | null {
  if (isVisualSeg(seg)) return null; const key = `${seg}|${major}`; if (BLK.has(key)) return BLK.get(key)!;
  const all = skillsFor(seg, major), res = all.length ? { mine: all.filter(k => k.type === 'atk'), theirs: all.filter(k => k.type !== 'atk').map((k, i) => [k, i] as const).sort((a, b) => SKILL.weight[b[0].type] - SKILL.weight[a[0].type] || a[1] - b[1]).map(x => x[0]) } : null;
  return BLK.set(key, res), res;
}
export function roll(r0: SkillRoll, o: { seg: SkillSeg; major: string; side: 'P' | 'M'; correct: boolean; energy?: number; silenced?: boolean; rng: () => number }): [SkillRoll, SkillDef | null] {
  if (!o.correct || o.silenced) return [r0, null];
  const v = isVisualSeg(o.seg), pk = v ? 'v' : o.side === 'P' ? 'atk' : 'guard', pool = readyPool(r0, o.seg, o.major, o.side);
  if (!pool.length || !(triggerWhy(r0, o.seg, o.energy) !== 'luck' || o.rng() < SKILL.rate[v ? 'visual' : 'battle'])) return [{ ...r0, dry: r0.dry + 1 }, null];
  const cs = pool.length > 1 ? pool.filter(k => k.id !== r0.last[pk]) : pool; let x = o.rng() * cs.reduce((a, k) => a + SKILL.weight[k.type], 0), k = cs[cs.length - 1];
  for (const c of cs) { x -= SKILL.weight[c.type]; if (x < 0) { k = c; break; } }
  return [{ dry: 0, last: { ...r0.last, [pk]: k.id }, cd: k.cd ? { ...r0.cd, [k.id]: k.cd } : r0.cd }, k];
}
