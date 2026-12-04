import { DESIGN } from './game/config';
import { cleanVault, str, type PinVault, type PendingReset } from './game/pinVault';
import { migrateVolumes } from './game/volumeMigrate';
import { getKV, setKV as rawSetKV, isObj } from './dbCore';
import { cleanUsage, cleanSettings, cleanProgress, cleanSkills, cleanFlags, cleanClock } from './game/sanitize';
import { isInactive, isRestoring } from './runtimeFlags';
import type { GradeKey } from './game/questions';
import { bandConfig } from './game/grades';
import { cleanElectives, needsElectives, ALL_SUBJECTS, type Electives } from './game/electives';
import type { TimeLimit, Usage } from './game/playtime';
import type { Skills } from './game/adaptive';
export const restoring = isRestoring, MIN_LIMIT = 5, STALE_AHEAD_MS = 24 * 3600e3;
const saveKV = (k: string, v: unknown) => restoring() || isInactive() ? Promise.resolve() : rawSetKV(k, v);
export interface Settings {
  pinHash?: string; includePending: boolean; g1NoLimit: boolean; hsWager?: boolean; lenientTime?: boolean; pinHint?: { q: string; a: string }; sfx?: boolean; tts?: boolean; volume?: number; kinderDemoReward?: boolean;
  tutorialReplay?: Record<string, boolean>; pinNudged?: boolean; recConfirmed?: boolean; recPrompted?: boolean; restoredSeen?: boolean; restoredFromAt?: string; switchNoPin?: boolean; pinRec?: string; pinReset?: PendingReset; pinResetDoneAt?: number;
}
export interface Profile {
  id: string; name: string; avatar: string; grade: GradeKey; volumes: string[] | null; limit: TimeLimit; electives?: Electives; volsKnown?: string[]; volNotice?: string[]; charId?: string;
  tutorialDone?: boolean; tutorialV036?: boolean; lastGrade?: GradeKey; charIds?: Record<string, string>; tips?: Record<string, boolean>; electNote?: boolean; kinderGuide?: boolean; unlimited?: { weekday?: boolean; weekend?: boolean }; pinVault?: PinVault; recHash?: string;
}
export interface Progress { stars: Record<string, number>; plays: Record<string, { day: string; count: number }>; masteredStars: number; xp: number; termLit?: Record<string, number> }
export interface ClockState { maxSeen: number; locked: boolean; lockedAt?: number; staleReset?: number }
export const effLimit = (p: Pick<Profile, 'limit' | 'unlimited'>): TimeLimit => ({ weekday: p.unlimited?.weekday ? 0 : Math.max(MIN_LIMIT, p.limit.weekday), weekend: p.unlimited?.weekend ? 0 : Math.max(MIN_LIMIT, p.limit.weekend) });
export const DEFAULT_SETTINGS: Settings = { includePending: false, g1NoLimit: false }, AVATARS = ['🧒', '👧', '👦', '🧑‍🎓', '🧑‍🔬', '🐱', '🐶', '🐰', '🦊', '🐼', '🦁', '🐯'];
export const newProfile = (name: string, grade: GradeKey, avatar = '🧒'): Profile => ({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, avatar, grade, volumes: null, limit: { ...bandConfig(grade).dailyMinutes }, ...(needsElectives(grade) && { electives: { ...ALL_SUBJECTS } }) });
export const DEFAULT_PROFILES = (): Profile[] => [{ ...newProfile('小班宝贝', 'K1', '🐰'), id: 'kid-k' }, { ...newProfile('小学同学', '1', '🧒'), id: 'kid-p' }, { ...newProfile('初一同学', '7', '🧑‍🎓'), id: 'kid-7' }, { ...newProfile('高一同学', '10', '🧑‍🔬'), id: 'kid-10' }];
export const emptyProgress = (): Progress => ({ stars: {}, plays: {}, masteredStars: 0, xp: 0 }), corruptLog: string[] = [];
const strArr = (x: unknown) => Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : null, GRADES = new Set(['K1', 'K2', 'K3', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
const pickObj = <T,>(x: unknown, ok: (v: unknown) => v is T) => isObj(x) ? Object.fromEntries(Object.entries(x).filter(([, v]) => ok(v))) as Record<string, T> : undefined;
const quarantine = async (key: string, raw: unknown) => { corruptLog.push(key); try { await rawSetKV(`corrupt:${key}:${Date.now()}`, raw); } catch { /* */ } };
async function guarded<T>(key: string, check: (x: unknown) => T | null, fallback: () => T, writeBack = false): Promise<T> {
  const raw = await getKV<unknown>(key); if (raw === undefined) return fallback();
  let v: T | null = null; try { v = check(raw); } catch { v = null; } if (v !== null) return v;
  await quarantine(key, raw); const f = fallback(); if (writeBack) await rawSetKV(key, f); return f; }
export function repairProfile(x: unknown): Profile | null {
  const id = isObj(x) ? str(x.id) : undefined; if (!id || !GRADES.has(String((x as any).grade ?? ''))) return null;
  const r = x as Record<string, unknown>, g = String(r.grade) as GradeKey, def = bandConfig(g).dailyMinutes, lim = isObj(r.limit) ? r.limit : {}, un = isObj(r.unlimited) ? r.unlimited : {};
  const one = (k: 'weekday' | 'weekend') => { const n = lim[k], v = typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(240, n) : def[k]; return n === 0 ? { v: Math.max(MIN_LIMIT, def[k] || MIN_LIMIT), off: true } : { v: Math.max(MIN_LIMIT, v), off: un[k] === true }; };
  const a = one('weekday'), b = one('weekend'), vols = strArr(r.volumes), known = strArr(r.volsKnown), notice = strArr(r.volNotice);
  const el = cleanElectives(r.electives), pv = cleanVault(r.pinVault), recHash = str(r.recHash), charIds = pickObj(r.charIds, (v): v is string => typeof v === 'string'), tips = pickObj(r.tips, (v): v is boolean => v === true);
  return { id, name: str(r.name)?.slice(0, 16) ?? '小勇者', avatar: str(r.avatar) ?? '🧒', grade: g, volumes: vols ? migrateVolumes(g, vols) : null, limit: { weekday: a.v, weekend: b.v }, charId: typeof r.charId === 'string' ? r.charId : undefined,
    ...(vols && known && { volsKnown: known }), ...(notice?.length ? { volNotice: notice.slice(0, 40) } : {}), ...(a.off || b.off ? { unlimited: { weekday: a.off, weekend: b.off } } : {}), ...(el && { electives: el }),
    ...(r.tutorialDone === true && { tutorialDone: true }), ...(r.tutorialV036 === true && { tutorialV036: true }), ...(r.electNote === true && { electNote: true }),
    ...(typeof r.lastGrade === 'string' && GRADES.has(r.lastGrade) && { lastGrade: r.lastGrade as GradeKey }), ...(charIds && { charIds }), ...(tips && { tips }), ...((isObj(r.kinderGuide) || r.kinderGuide === true) && { kinderGuide: true }), ...(pv && { pinVault: pv }), ...(recHash && { recHash }) }; }
export async function loadProfiles(): Promise<Profile[]> {
  const raw = await getKV<unknown>('profiles');
  if (!Array.isArray(raw)) { if (raw !== undefined) await quarantine('profiles', raw); const d = DEFAULT_PROFILES(); await rawSetKV('profiles', d); await saveKV('migrated:kid-p', 1); return d; }
  const ids = new Set<string>(), uniq = raw.map(repairProfile).filter((p): p is Profile => !!p && !ids.has(p.id) && (ids.add(p.id), true)); let list = uniq;
  if (uniq.length !== raw.length) { await quarantine('profiles', raw); list = uniq.length ? uniq : DEFAULT_PROFILES(); await rawSetKV('profiles', list); } else if (JSON.stringify(uniq) !== JSON.stringify(raw)) await rawSetKV('profiles', uniq);
  if (!(await getKV<number>('migrated:kid-p'))) {
    const has = (id: string) => list.some(p => p.id === id);
    if (has('kid-p') || list.some(p => !p.grade.startsWith('K') && +p.grade >= 1 && +p.grade <= 6)) { if (has('kid-p')) await saveKV('migrated:kid-p', 1); }
    else if (has('kid-k') && has('kid-7') && list.length < DESIGN.maxProfiles) { const k = list.findIndex(p => p.id === 'kid-k'); list = [...list.slice(0, k + 1), { ...newProfile('小学同学', '1', '🧒'), id: 'kid-p' }, ...list.slice(k + 1)]; await saveKV('profiles', list); await saveKV('migrated:kid-p', 1); } }
  return list.length ? list : DEFAULT_PROFILES(); }
const gLoad = <T,>(k: string, fn: (x: unknown) => unknown, fb: () => T) => guarded<T>(k, x => (fn(x) as T | undefined) ?? null, fb);
export const loadSettings = async () => ({ ...DEFAULT_SETTINGS, ...(await gLoad<Partial<Settings>>('settings', cleanSettings, () => ({}))) }), loadFlags = () => gLoad<Record<string, number>>('flags', cleanFlags, () => ({}));
export const saveSettings = (s: Settings) => saveKV('settings', s), saveProfiles = (p: Profile[]) => saveKV('profiles', p), saveFlags = (f: Record<string, number>) => saveKV('flags', f), saveClock = (c: ClockState) => saveKV('clock', c);
export const saveProgress = (pid: string, p: Progress) => saveKV('progress:' + pid, p), saveSkills = (pid: string, s: Skills) => saveKV('skills:' + pid, s), saveUsage = (pid: string, u: Usage) => saveKV('usage:' + pid, u);
export const loadProgress = (pid: string) => gLoad<Progress>('progress:' + pid, x => { const p = cleanProgress(x); return p ? { stars: p.stars, plays: p.plays, masteredStars: p.masteredStars, xp: p.xp, ...(p.termLit && { termLit: p.termLit }) } : undefined; }, emptyProgress);
export const loadSkills = (pid: string) => gLoad<Skills>('skills:' + pid, cleanSkills, () => ({})), loadClock = () => gLoad<ClockState>('clock', x => cleanClock(x, Infinity), () => ({ maxSeen: 0, locked: false }));
export const loadUsage = (pid: string) => gLoad<Usage>('usage:' + pid, x => cleanUsage(x), () => ({}));
export function checkClock(c: ClockState, now: number): ClockState {
  if (c.maxSeen && now < c.maxSeen - 5 * 60e3) return { ...c, locked: true, lockedAt: c.locked ? c.lockedAt ?? now : now };
  if (c.locked) console.warn('[zy] 旧的时间锁定没有真实的时钟回拨支撑，解除'); return { maxSeen: Math.max(c.maxSeen || 0, now), locked: false }; }
export const profileKeys = (pid: string) => ['progress:' + pid, 'skills:' + pid, 'usage:' + pid, 'rollup:' + pid];
