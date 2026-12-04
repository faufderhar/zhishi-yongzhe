import { hashPin } from './playtime';
import { getKV, setKV, lsGet, lsSet, isObj } from '../dbCore';
import { isRestoring, isInactive } from '../runtimeFlags';
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), subtle = () => (typeof crypto !== 'undefined' && crypto.subtle) || null, r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
const [H0, K256] = (() => {
  const h: number[] = [], k: number[] = [];
  for (let n = 2, d: number; k.length < 64; n++) { for (d = 2; d * d <= n && n % d; d++); if (d * d > n) { if (h.length < 8) h.push(((Math.sqrt(n) % 1) * 2 ** 32) >>> 0); k.push(((Math.cbrt(n) % 1) * 2 ** 32) >>> 0); } }
  return [h, new Uint32Array(k)] as const; })();
export function sha256Hex(msg: string): string {
  const src = new TextEncoder().encode(msg), bitLen = src.length * 8, total = ((src.length + 72) >> 6) << 6, buf = new Uint8Array(total);
  buf.set(src); buf[src.length] = 0x80; const dv = new DataView(buf.buffer), w = new Uint32Array(64), hv = H0.slice();
  dv.setUint32(total - 8, Math.floor(bitLen / 2 ** 32), false); dv.setUint32(total - 4, bitLen >>> 0, false);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) w[i] = (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) >>> 0;
    let [a, b, c, d, e, f, g, h] = hv;
    for (let i = 0; i < 64; i++) { const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { hv[i] = (hv[i] + v) >>> 0; }); }
  return hv.map(x => x.toString(16).padStart(8, '0')).join(''); }
const sha = async (pin: string, salt: string) => { const s = subtle(); return s ? hex(await s.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin))) : sha256Hex(salt + ':' + pin); };
export const makePinHash = async (pin: string, salt = Math.random().toString(36).slice(2, 10)) => `s2:${salt}:${await sha(pin, salt)}`;
export async function verifyPin(pin: string, stored?: string): Promise<boolean> { if (!stored || typeof stored !== 'string') return false; const [k, salt, h] = stored.split(':'); return k === 's2' && h ? (await sha(pin, salt)) === h : k === 'f1' && h ? hashPin(pin, salt) === h : hashPin(pin) === stored; }
export const HINT_QUESTIONS = ['你初中班主任姓什么？', '你第一台手机的牌子？', '你小学最好的朋友叫什么？', '你第一份工作的公司名？', '你小时候住的街道名？'];
export const hintQText = (q: string) => String(q ?? '').trim().replace(/[?？]+$/, '？'), normAnswer = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export interface LockState { gapUsed?: number; fails: number; level: number; until: number; remain?: number; seenAt?: number; long?: boolean }
const LK = 'zy.pinLock', emptyLock = (now: number): LockState => ({ fails: 0, level: 0, until: 0, remain: 0, seenAt: now });
export const LK_PIN = LK, LK_HINT = 'zy.hintLock', LK_REC = 'zy.recLock', LK_CANCEL = 'zy.cancelLock', LK_IMPORT = 'zy.importLock', PIN_MARK = 'zy.pinEverSet';
export const LOCK_KEYS_ALL = [LK, LK_HINT, LK_REC, LK_CANCEL, LK_IMPORT], LONG_LOCK_MS = 24 * 3600e3, LOCK_GAP_CAP_MS = 8 * 3600e3, LOCK_GAP_TOTAL_MS = 12 * 3600e3, LOCK_STEPS = [60e3, 5 * 60e3, 15 * 60e3];
export const freshLocks = (now = Date.now()): Record<string, LockState> => Object.fromEntries(LOCK_KEYS_ALL.map(k => [k, emptyLock(now)]));
const stepLock = (s: LockState, ok: boolean, now: number, step: number, long?: boolean): LockState => ok ? emptyLock(now) : s.fails + 1 < 5 ? { ...s, fails: s.fails + 1, seenAt: s.seenAt ?? now } : { fails: 0, level: s.level + 1, until: now + step, remain: step, seenAt: now, ...(long && { long: true }) };
export const nextLock24 = (s: LockState, ok: boolean, now: number) => stepLock(s, ok, now, LONG_LOCK_MS, true), nextLock = (s: LockState, ok: boolean, now: number) => stepLock(s, ok, now, LOCK_STEPS[Math.min(s.level, LOCK_STEPS.length - 1)]);
export const resumeLong = (s: LockState, now: number): LockState => !s.long || !s.remain || !s.seenAt ? s : { ...s, gapUsed: s.gapUsed ?? 0, seenAt: Math.max(now, s.seenAt) };
export const lockLeft = (s: LockState, now = Date.now()) => s.remain != null ? Math.max(0, s.remain) : Math.max(0, s.until - now), lockMaxMs = (key: string, long?: boolean) => key === LK && !long ? LOCK_STEPS[LOCK_STEPS.length - 1] : LONG_LOCK_MS;
export const tickLock = (s: LockState, dt: number, now: number): LockState => { const rem = lockLeft(s, now); return !rem ? (s.remain === 0 ? s : { ...s, remain: 0, seenAt: now }) : { ...s, remain: Math.max(0, rem - Math.min(2000, Math.max(0, dt))), seenAt: Math.max(s.seenAt ?? 0, now) }; };
const fin = (v: unknown, lo: number, hi: number, d: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
export function clampLock(x: unknown, key = LK, now = Date.now()): LockState | null {
  if (!x || typeof x !== 'object') return null; const s = x as Record<string, unknown>; if (typeof s.until !== 'number' && typeof s.remain !== 'number') return null;
  const long = s.long === true, max = lockMaxMs(key, long), remain = s.remain === undefined ? undefined : fin(s.remain, 0, max, 0), until0 = fin(s.until, 0, now + max, 0), until = until0 > 0 ? Math.max(now, until0) : 0, left = remain ?? Math.max(0, until - now);
  return { fails: Math.round(fin(s.fails, 0, 4, 0)), level: Math.round(fin(s.level, 0, 99, 0)), until: left > 0 ? Math.min(until || now + left, now + max) : 0, remain: left, seenAt: fin(s.seenAt, 0, now, now), ...(long && { long: true }), ...(s.gapUsed !== undefined && { gapUsed: fin(s.gapUsed, 0, LOCK_GAP_TOTAL_MS, 0) }) }; }
const parse = (x: unknown, key = LK): LockState | null => clampLock(x, key);
export async function loadLock(key = LK): Promise<LockState> {
  const rawLs = lsGet<unknown>(key, null), a = parse(rawLs, key), b = parse(await getKV(key), key), now = Date.now(), all = [a, b].filter((x): x is LockState => !!x);
  if (!all.length) return emptyLock(now);
  const rawFuture = isObj(rawLs) && typeof rawLs.seenAt === 'number' && rawLs.seenAt > now, m = all.reduce((acc, x) => { const lx = lockLeft(x, now), la = lockLeft(acc, now); return lx > la || (lx === la && x.fails + x.level * 5 > acc.fails + acc.level * 5) ? x : acc; });
  if (!isRestoring() && !isInactive() && (all.length < 2 || JSON.stringify(a) !== JSON.stringify(b) || rawFuture)) { lsSet(key, m); void setKV(key, m); }
  return resumeLong({ ...m, remain: lockLeft(m, now) }, now); }
export async function tickActiveLocks(dt: number, now = Date.now()): Promise<void> {
  if (isRestoring() || dt <= 0) return;
  for (const key of LOCK_KEYS_ALL) { const a = parse(lsGet<unknown>(key, null), key); if (a && lockLeft(a, now) <= 0) continue; const cur = await loadLock(key); if (lockLeft(cur, now) > 0) await saveLock(tickLock(cur, dt, now), key); } }
export async function saveLock(s: LockState, key = LK) {
  if (isRestoring() || isInactive()) return;
  const rawObj = lsGet<unknown>(key, null), now = Date.now(), cur = isObj(rawObj) ? clampLock(rawObj, key, now) : null, rawSeen = isObj(rawObj) ? rawObj.seenAt : undefined;
  if (cur && typeof rawSeen === 'number' && Number.isFinite(rawSeen) && rawSeen <= now && (cur.seenAt ?? 0) > (s.seenAt ?? 0) && lockLeft(cur, now) <= lockLeft(s, now) && cur.fails <= s.fails && cur.level <= s.level) return;
  lsSet(key, s); await setKV(key, s); }
export const markPinSet = () => { try { localStorage.setItem(PIN_MARK, '1'); } catch { /* */ } void setKV(PIN_MARK, 1); };
export async function pinWasSet() { try { if (localStorage.getItem(PIN_MARK)) return true; } catch { /* */ } return !!(await getKV(PIN_MARK)); }
