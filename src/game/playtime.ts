export interface TimeLimit { weekday: number; weekend: number }
export interface DayUsage { used: number; bonus: number; wrap?: number; wrapTail?: number; spent?: number; capAt?: number; cancelled?: 1 }
export interface Usage { [day: string]: DayUsage }

export const GRACE_MS = 3 * 60e3, GRACE_SEC = GRACE_MS / 1000;
const hasLim = (lim: number) => lim > 0 && Number.isFinite(lim);
const spentOf = (r: DayUsage) => Math.min(r.bonus, Math.max(0, r.spent ?? 0));
const effSpent = (r: DayUsage, lim: number) => { const sp = spentOf(r); return !sp || !hasLim(lim) ? sp : r.capAt !== undefined ? Math.max(0, Math.min(sp, r.capAt - lim)) : Math.min(sp, Math.max(0, r.used - (r.wrap ?? 0) - lim)); };
export const effBonus = (r: DayUsage | undefined, limitSec: number) => { if (!r || !(r.bonus > 0)) return 0; const sp = spentOf(r); return !sp || !hasLim(limitSec) ? r.bonus : r.bonus - sp + effSpent(r, limitSec); };
export const bonusAllSpent = (r: { bonus: number; spent?: number } | undefined) => !!r && r.bonus > 0 && (r.spent ?? 0) >= r.bonus;
export const bonusCancelledShown = (r: DayUsage | undefined) => !!r && (bonusAllSpent(r) || (r.cancelled === 1 && r.bonus <= (r.spent ?? 0)));
export const bonusToday = (u: Usage | undefined, day: string) => u?.[day]?.bonus ?? 0;
export const bonusShown = (u: Usage | undefined, day: string) => bonusAllSpent(u?.[day]) ? 0 : bonusToday(u, day);
export const SPENT_LINE = (sec: number) => `今天加时已用 ${fmtMS(sec)}（剩余部分已取消）`;
export const cancelLeftLine = (r: DayUsage | undefined, limitSec: number, left: number): string | null => !r || !bonusAllSpent(r) || !hasLim(limitSec) || !Number.isFinite(left) ? null
  : `今天一共已玩 ${fmtDur(r.used)}（含已用掉的加时 ${fmtDur(Math.min(r.bonus, r.spent ?? r.bonus))}），今天的上限是 ${fmtDur(limitSec + effBonus(r, limitSec))}，还剩 ${fmtDur(Math.max(0, left))}`;

export const isWeekend = (d = new Date()) => d.getDay() === 0 || d.getDay() === 6;
export const limitMinutes = (l: TimeLimit, d = new Date()) => isWeekend(d) ? l.weekend : l.weekday;
export const remainingSec = (l: TimeLimit, u: Usage, day: string, d = new Date()): number => {
  const m = limitMinutes(l, d); if (!m) return Infinity;
  const r = u[day] ?? { used: 0, bonus: 0 }; return Math.max(0, m * 60 + effBonus(r, m * 60) - r.used);
};
export function addUsage(u: Usage, day: string, sec: number, base = Infinity): Usage {
  const r = u[day] ?? { used: 0, bonus: 0 }, wInc = Number.isFinite(base) ? Math.max(0, Math.max(0, r.used + sec - base) - Math.max(0, r.used - base)) : 0;
  const keys = Object.keys(u), out: Usage = keys.length <= 30 ? { ...u } : Object.fromEntries(keys.sort().slice(-30).map(k => [k, u[k]]));
  const tail = wInc > 0 ? Math.min(GRACE_SEC, (r.wrapTail ?? 0) + wInc) : sec > 0 ? 0 : (r.wrapTail ?? 0), { wrapTail: _t, ...r0 } = r; void _t;
  out[day] = { ...r0, used: r.used + sec, ...(wInc > 0 ? { wrap: (r.wrap ?? 0) + wInc } : {}), ...(tail > 0 ? { wrapTail: tail } : {}) };
  return out;
}
export const addBonus = (u: Usage, day: string, sec: number): Usage => { const r = u[day] ?? { used: 0, bonus: 0 }; return { ...u, [day]: { ...r, bonus: r.bonus + sec } }; };
export function hashPin(pin: string, salt = 'zsyz') { let h = 0x811c9dc5; for (const ch of salt + pin) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); }
export const validPin = (p: string) => /^\d{4,6}$/.test(p);

export function bonusUsedSec(r: DayUsage | undefined, limitSec: number): number {
  if (!r || !(r.bonus > 0)) return 0;
  const sp = spentOf(r); if (!hasLim(limitSec)) return sp;
  const effSp = effSpent(r, limitSec), ex = Math.max(0, r.used - (limitSec + r.bonus - sp + effSp));
  const curWrap = Math.max(Math.min(GRACE_SEC, ex, r.wrap ?? ex), Math.min(GRACE_SEC, r.wrapTail ?? 0));
  return sp + Math.min(Math.max(0, r.bonus - sp), Math.max(0, r.used - curWrap - (limitSec + effSp)));
}
const cancelCalc = (r: DayUsage, lim: number) => { const sp = spentOf(r), bu = bonusUsedSec(r, lim); return { bu, newUsed: Math.max(0, bu - sp), effSp: hasLim(lim) ? effSpent(r, lim) : 0 }; };
export function cancelPreview(r: DayUsage | undefined, limitSec: number): { cancel: number; leftAfter: number } {
  if (!r) return { cancel: 0, leftAfter: limitSec > 0 ? limitSec : Infinity };
  const { bu, newUsed, effSp } = cancelCalc(r, limitSec);
  return { cancel: Math.max(0, r.bonus - bu), leftAfter: hasLim(limitSec) ? Math.max(0, limitSec + effSp + newUsed - r.used) : Infinity };
}
export function cancelBonus(u: Usage, day: string, limitSec = 0): Usage {
  const r = u[day]; if (!r) return u;
  const { bu, newUsed, effSp } = cancelCalc(r, limitSec), { spent: _s, capAt: oldCap, ...r0 } = r; void _s;
  const capAt = bu > 0 ? (hasLim(limitSec) ? (newUsed > 0 || oldCap === undefined ? limitSec + effSp + newUsed : oldCap) : oldCap) : undefined;
  return { ...u, [day]: { ...r0, bonus: bu, ...(bu > 0 ? { spent: bu } : {}), ...(capAt !== undefined ? { capAt } : {}), ...(r.bonus > bu ? { cancelled: 1 as const } : {}) } };
}

export const tickGrace = (left: number, dp: number, paused: boolean) => { if (paused) return { left, fire: false }; const n = Math.max(0, left - Math.min(Math.max(dp, 0), 2000)); return { left: n, fire: n <= 0 }; };
export const clampUsageAdd = (used: number, add: number, base: number, inGrace: boolean) => !(add > 0) ? 0 : !Number.isFinite(base) ? add : Math.max(0, Math.min(add, (inGrace ? base + GRACE_SEC : base) - used));
export const splitUsed = (used: number, base: number, wrapRec?: number) => { if (!Number.isFinite(base)) return { play: used, wrap: 0, over: 0 }; const ex = Math.max(0, used - base), wrap = Math.min(GRACE_SEC, ex, wrapRec ?? ex); return { play: used - wrap, wrap, over: ex - wrap }; };
export const graceBudgetMs = (used: number, base: number, G = GRACE_MS) => Number.isFinite(base) ? Math.max(0, Math.min(G, (base + G / 1000 - used) * 1000)) : G;
export const fmtDur = (s: number) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60; return h ? (m ? `${h} 小时 ${m} 分` : `${h} 小时`) : m ? (sec ? `${m} 分 ${sec} 秒` : `${m} 分钟`) : `${sec} 秒`; };
export const fmtMS = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const GRACE_VOICE = '时间到啦，打完这关就休息哦', ROTATE_K_TEXT = '请把手机横过来，就能接着玩啦';
export const SLEEPY_TEXT = '今天玩够啦，明天再来', SLEEPY_RESET = '明天 0:00 重新计时', SLEEPY_VOICE = '今天玩够啦，明天再来哦。明天零点重新计时';
export const TIMEUP_K_TEXT = '今天玩够啦，明天见', K_NOSTAR_TEXT = '今天玩得真棒，明天再来吧', K_AGAIN_TEXT = '真棒！再玩一关吧';
export const K_NOSTAR_WHY = '这一关今天玩了三次啦，星星明天再来拿哦', K_FIRST_LINE = (n: number) => `自己答对${n === 2 ? '两' : n}题`;
