/* 角色技能：随机释放判定。F1 解除负面状态当前没有负面状态来源，只留着不改逻辑。 */
import { SKILL_DATA, type SkillDef, type SkillSeg } from './skills.data';
import { SKILL, ENERGY_CAP, WAGER } from './balance';
import type { Band } from './grades';
export type { SkillDef, SkillSeg } from './skills.data';

const BY_ID = new Map<string, SkillDef>(), BY_SEG_MAJOR = new Map<string, SkillDef[]>();
for (const k of SKILL_DATA) { BY_ID.set(k.id, k); const key = `${k.seg}|${k.major}`; (BY_SEG_MAJOR.get(key) ?? BY_SEG_MAJOR.set(key, []).get(key)!).push(k); }
export const segOf = (band: Band): SkillSeg => band === 'K' ? 'K' : band === 'G1' ? 'P12' : band === 'G2' || band === 'G3' ? 'P36' : band === 'J' ? 'J' : 'H';
export const isVisualSeg = (seg: SkillSeg) => seg === 'K' || seg === 'P12';
export const skillsFor = (seg: SkillSeg, major: string): SkillDef[] => BY_SEG_MAJOR.get(`${seg}|${major}`) ?? [];
export const skillById = (id: string) => BY_ID.get(id);

export interface SkillRoll { dry: number; last: Record<string, string | undefined>; cd: Record<string, number> }
export const newRoll = (): SkillRoll => ({ dry: 0, last: {}, cd: {} });
export function tickCd(r: SkillRoll): SkillRoll {
  let any = false; for (const k in r.cd) { void k; any = true; break; }
  if (!any) return r;
  const cd: Record<string, number> = {}; for (const k in r.cd) if (r.cd[k] > 1) cd[k] = r.cd[k] - 1;
  return { ...r, cd };
}
const readyPool = (r0: SkillRoll, seg: SkillSeg, major: string, side: 'P' | 'M') => {
  const vis = isVisualSeg(seg);
  return skillsFor(seg, major).filter(k => (vis || (side === 'P' ? k.type === 'atk' : k.type !== 'atk')) && !(r0.cd[k.id] > 0));
};
export function triggerWhy(r0: SkillRoll, seg: SkillSeg, energy?: number): 'energy' | 'pity' | 'luck' {
  const vis = isVisualSeg(seg);
  return !vis && (energy ?? 0) >= ENERGY_CAP ? 'energy' : r0.dry >= SKILL.pity[vis ? 'visual' : 'battle'] ? 'pity' : 'luck';
}
export const RING_TAG = { must: '答对必放', cap: '满5必放' } as const;
export function ringTag(r0: SkillRoll, seg: SkillSeg, major: string, side: 'P' | 'M', energy: number, opts?: { combo?: number; wager?: boolean }): keyof typeof RING_TAG {
  const gain = 1 + ((opts?.combo ?? -1) === 2 ? 1 : 0) + (side === 'P' && opts?.wager ? WAGER.energy : 0);
  return readyPool(r0, seg, major, side).length && triggerWhy(r0, seg, Math.min(ENERGY_CAP, energy + gain)) !== 'luck' ? 'must' : 'cap';
}
export const SKILL_TRIGGER_TEXT = '技能只在答对时放。每次答对有 20% 机会；答对后能量到 5 点，这道题一定放；连续 4 次答对没放，第 5 次一定放。放完能量清零。同一边的两个技能轮流出。答错、超时、漏选不会放。';
export const SKILL_COOLDOWN_TEXT = '冷却：放过的技能，接下来 3 个回合（控制、恢复、清心类 4 个回合；双方回合都算）不会再出；这一边的技能都在冷却时，「一定放」顺延到下一次答对。';
export const TRIGGER_TAG = { energy: '能量满', pity: '保底触发', luck: '幸运触发' } as const;
export const SKILL_BLOCK_HEAD = '技能（答对时自动放，不用按）';
const BLOCK_CACHE = new Map<string, { mine: SkillDef[]; theirs: SkillDef[] } | null>();
export function skillBlock(seg: SkillSeg, major: string): { mine: SkillDef[]; theirs: SkillDef[] } | null {
  if (isVisualSeg(seg)) return null;
  const key = `${seg}|${major}`; if (BLOCK_CACHE.has(key)) return BLOCK_CACHE.get(key)!;
  const all = skillsFor(seg, major);
  const res = all.length ? {
    mine: all.filter(k => k.type === 'atk'),
    theirs: all.filter(k => k.type !== 'atk').map((k, i) => [k, i] as const).sort((a, b) => SKILL.weight[b[0].type] - SKILL.weight[a[0].type] || a[1] - b[1]).map(x => x[0]),
  } : null;
  BLOCK_CACHE.set(key, res); return res;
}
export const skillLine = (k: SkillDef) => `${k.name}：${k.effectText}`;
export function roll(r0: SkillRoll, o: { seg: SkillSeg; major: string; side: 'P' | 'M'; correct: boolean; energy?: number; silenced?: boolean; rng: () => number }): [SkillRoll, SkillDef | null] {
  if (!o.correct || o.silenced) return [r0, null];
  const vis = isVisualSeg(o.seg), poolKey = vis ? 'v' : o.side === 'P' ? 'atk' : 'guard', pool = readyPool(r0, o.seg, o.major, o.side);
  if (!pool.length || !(triggerWhy(r0, o.seg, o.energy) !== 'luck' || o.rng() < SKILL.rate[vis ? 'visual' : 'battle'])) return [{ ...r0, dry: r0.dry + 1 }, null];
  const cands = pool.length > 1 ? pool.filter(k => k.id !== r0.last[poolKey]) : pool;
  let x = o.rng() * cands.reduce((a, k) => a + SKILL.weight[k.type], 0), k = cands[cands.length - 1];
  for (const c of cands) { x -= SKILL.weight[c.type]; if (x < 0) { k = c; break; } }
  return [{ dry: 0, last: { ...r0.last, [poolKey]: k.id }, cd: k.cd ? { ...r0.cd, [k.id]: k.cd } : r0.cd }, k];
}
