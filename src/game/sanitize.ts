import { XP_MAX, MASTERED_MAX } from './limits';
import { clampLock, LOCK_KEYS_ALL, PIN_MARK } from './pin';
import { RESET_DELAY_MS, cleanHint } from './pinVault';
import { cleanElectives } from './electives';
export { cleanHint };

type R = Record<string, unknown>;
const isObj = (x: unknown): x is R => !!x && typeof x === 'object' && !Array.isArray(x), DAY_SEC = 86400, NET_SKEW_MS = 864e5;
export const SNOOZE_MAX_MS = 30 * 864e5, LIMIT_MIN = 5, LIMIT_MAX = 240;
export const num = (v: unknown, lo: number, hi: number, int = false): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? (int ? Math.round(v < lo ? lo : v > hi ? hi : v) : (v < lo ? lo : v > hi ? hi : v)) : undefined;
function mapObj<T>(x: unknown, fn: (v: unknown, k: string) => T | undefined): Record<string, T> | undefined {
  if (!isObj(x)) return undefined; const out: Record<string, T> = {};
  for (const k in x) { const r = fn(x[k], k); if (r !== undefined) out[k] = r; } return out;
}
function cleanInts(x: unknown, lo: number, hi: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(x)) for (const k in x) { const v = x[k]; if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v < lo ? lo : v > hi ? hi : v); }
  return out;
}
function clampFields(o: R, specs: readonly [string, number, boolean?][]) {
  for (const [k, hi, int = true] of specs) if (k in o) { const v = num(o[k], 0, hi, int); if (v === undefined) delete o[k]; else o[k] = v; }
}
export function cleanProgress(x: unknown) {
  if (!isObj(x)) return undefined;
  const plays = mapObj(x.plays, v => { if (!isObj(v) || typeof v.day !== 'string') return undefined; const c = num(v.count, 0, 999, true); return c === undefined ? undefined : { day: v.day, count: c }; }) ?? {};
  const { termLit: _t, ...rest } = x; void _t;
  return { ...rest, stars: cleanInts(x.stars, 0, 3), plays, xp: num(x.xp, 0, XP_MAX, true) ?? 0, masteredStars: num(x.masteredStars, 0, MASTERED_MAX, true) ?? 0, ...(isObj(x.termLit) ? { termLit: cleanInts(x.termLit, 0, 20) } : {}) };
}
export const cleanUsage = (x: unknown) => mapObj(x, v => {
  if (!isObj(v)) return undefined;
  const d = (k: string, hi = DAY_SEC) => num(v[k], 0, hi, true), used = d('used'); if (used === undefined) return undefined;
  const wrap = d('wrap'), wrapTail = d('wrapTail', 180), spent = d('spent'), capAt = d('capAt');
  return { used, bonus: d('bonus') ?? 0, ...(wrap !== undefined ? { wrap } : {}), ...(wrapTail ? { wrapTail } : {}), ...(spent ? { spent } : {}), ...(capAt !== undefined && spent ? { capAt } : {}), ...(v.cancelled === 1 ? { cancelled: 1 as const } : {}) };
});
export const cleanSkills = (x: unknown) => mapObj(x, v => {
  if (!isObj(v)) return undefined; const level = num(v.level, 1, 5, true);
  return level === undefined ? undefined : { level, right: num(v.right, 0, 1000, true) ?? 0, wrong: num(v.wrong, 0, 1000, true) ?? 0, ...(v.locked === true ? { locked: true } : {}) };
});
export const cleanFlags = (x: unknown) => mapObj(x, v => num(v, 0, 1e6, true));
export const cleanLimitMin = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? (v === 0 ? 0 : Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, Math.round(v)))) : undefined;
export const cleanProfiles = (x: unknown) => !Array.isArray(x) ? x : x.map(p => {
  if (!isObj(p)) return p;
  const { electives: el, limit: rl, pinHint: rph, pinVault: rpv, ...rest } = p, e = cleanElectives(el), ph = cleanHint(rph);
  const lim = isObj(rl) ? Object.fromEntries((['weekday', 'weekend'] as const).flatMap(k => { const n = cleanLimitMin(rl[k]); return n === undefined ? [] : [[k, n]]; })) : undefined;
  const pvh = isObj(rpv) ? cleanHint(rpv.pinHint) : undefined;
  const pv = isObj(rpv) && typeof rpv.pinHash === 'string' && rpv.pinHash ? { pinHash: rpv.pinHash, ...(pvh ? { pinHint: pvh } : {}), ...(typeof rpv.recHash === 'string' && rpv.recHash ? { recHash: rpv.recHash } : {}) } : undefined;
  return { ...rest, ...(lim ? { limit: lim } : {}), ...(e ? { electives: e } : {}), ...(ph ? { pinHint: ph } : {}), ...(pv ? { pinVault: pv } : {}) };
});
export function cleanPendingReset(x: unknown, now = Date.now()) {
  if (!isObj(x)) return undefined;
  const requestedAt = num(x.requestedAt, 0, now, true); if (requestedAt === undefined) return undefined;
  const o: R = { ...x, requestedAt, effectiveAt: num(x.effectiveAt, requestedAt, now + RESET_DELAY_MS, true) ?? requestedAt + RESET_DELAY_MS }, cap = RESET_DELAY_MS * 10;
  clampFields(o, [['netReq', now + NET_SKEW_MS], ['netLast', now + NET_SKEW_MS], ['lastWall', now], ['observed', cap], ['openTotal', cap], ['sessionOpen', cap], ['gapUsed', cap]]);
  if ('days' in o && !(Array.isArray(o.days) && o.days.every(d => typeof d === 'string'))) delete o.days;
  return o;
}
export function cleanSettings(x: unknown, now = Date.now()) {
  if (!isObj(x)) return undefined; const o: R = { ...x };
  clampFields(o, [['volume', 1, false], ['pinResetDoneAt', now]]);
  for (const [k, v] of [['pinReset', cleanPendingReset(o.pinReset, now)], ['pinHint', cleanHint(o.pinHint)]] as const) if (k in o) { if (v === undefined) delete o[k]; else o[k] = v; }
  for (const k of ['pinHash', 'pinRec']) if (k in o && (typeof o[k] !== 'string' || !o[k])) delete o[k];
  return o;
}
export function cleanClock(x: unknown, maxTs = Date.now()) {
  if (!isObj(x)) return undefined; const maxSeen = num(x.maxSeen, 0, maxTs, true); if (maxSeen === undefined) return undefined;
  const o: R = { maxSeen, locked: x.locked === true };
  for (const k of ['lockedAt', 'staleReset']) { const v = num(x[k], 0, maxTs, true); if (v !== undefined) o[k] = v; }
  return o;
}
export const cleanRollup = (x: unknown) => mapObj(x, (subs, m) => /^\d{4}-\d{2}$/.test(m) ? mapObj(subs, c => {
  if (!isObj(c)) return undefined; const n = num(c.n, 0, 1e6, true); return n === undefined ? undefined : { n, ok: Math.min(n, num(c.ok, 0, 1e6, true) ?? 0) };
}) : undefined);
const PRE_CLEAN: Record<string, (v: unknown) => unknown> = { progress: cleanProgress, usage: cleanUsage, skills: cleanSkills, rollup: cleanRollup };
const KEY_CLEAN: Record<string, (v: unknown, now: number) => unknown> = {
  flags: cleanFlags, profiles: cleanProfiles, settings: cleanSettings, clock: cleanClock,
  backupSnoozeUntil: (v, now) => num(v, 0, now + SNOOZE_MAX_MS, true), lastBackupAt: (v, now) => num(v, 0, now, true),
  [PIN_MARK]: v => (v === 1 || v === true || v === '1' ? 1 : undefined),
};
export function cleanKv(k: string, v: unknown, now = Date.now()): unknown {
  const ci = k.indexOf(':');
  if (ci > 0) { const fn = PRE_CLEAN[k.slice(0, ci)]; return fn ? fn(v) : (k === 'snapshot:last' || k.startsWith('corrupt:') ? undefined : v); }
  return KEY_CLEAN[k] ? KEY_CLEAN[k](v, now) : LOCK_KEYS_ALL.includes(k) ? (clampLock(v, k, now) ?? undefined) : v;
}
export const cleanAnswer = (v: unknown, now = Date.now()) => {
  if (!isObj(v)) return undefined; const at = num(v.at, 0, now, true); if (at === undefined) return undefined;
  return at === v.at && typeof v.correct === 'boolean' ? v : { ...v, at, correct: v.correct === true };
};
export const cleanWrong = (v: unknown, now = Date.now()) => {
  if (!isObj(v)) return undefined;
  const box = num(v.box, 1, 3, true) ?? 1, wrongCount = num(v.wrongCount, 0, 1e4, true) ?? 1, addedAt = num(v.addedAt, 0, now, true) ?? 0, updatedAt = num(v.updatedAt, 0, now, true) ?? 0;
  return box === v.box && wrongCount === v.wrongCount && addedAt === v.addedAt && updatedAt === v.updatedAt && typeof v.due === 'string' ? v : { ...v, box, wrongCount, addedAt, updatedAt, due: typeof v.due === 'string' ? v.due : '' };
};
export function sanitizeData<T extends { kv?: unknown; answers?: unknown; wrong?: unknown }>(c: T): T {
  const now = Date.now(), kv: [string, unknown][] = [], answers: [unknown, unknown][] = [], wrong: unknown[] = [];
  if (Array.isArray(c.kv)) for (let i = 0; i < c.kv.length; i++) { const r = c.kv[i] as [string, unknown], cv = cleanKv(r[0], r[1], now); if (cv !== undefined) kv.push(cv === r[1] ? r : [r[0], cv]); }
  if (Array.isArray(c.answers)) for (let i = 0; i < c.answers.length; i++) { const r = c.answers[i] as [unknown, unknown], cv = cleanAnswer(r[1], now); if (cv !== undefined) answers.push(cv === r[1] ? r : [r[0], cv]); }
  if (Array.isArray(c.wrong)) for (let i = 0; i < c.wrong.length; i++) { const cv = cleanWrong(c.wrong[i], now); if (cv !== undefined) wrong.push(cv); }
  return { ...c, kv, answers, wrong };
}
export const BACKUP_NUMERIC_FIELDS: [string, string][] = [
  ['progress:<档案>.stars/plays/xp/masteredStars / usage:<档案> / skills:<档案> / flags.* / profiles[].limit', `0–3/0–999/0–${XP_MAX}/0–${MASTERED_MAX}/0–86400/1–5/0–1e6/5–240`],
  ['zy.pinLock / zy.hintLock / zy.recLock / zy.cancelLock / zy.importLock / backupSnoozeUntil / lastBackupAt', '0–15分/24小时 / 0–现在+30天'],
  ['settings.volume / pinReset / clock / rollup / answers / wrong / snapshot:last / corrupt:* / zy.pinEverSet', '0–1 / ≤现在+72小时 / box 1–3'],
];
