import { dayStr } from './wrongbook';
import { lsGet, lsSet } from '../dbCore';

export interface PinVault { pinHash: string; pinHint?: { q: string; a: string }; recHash?: string; at?: number }
export interface PendingReset { netOffline?: boolean; netReq?: number; netLast?: number; openTotal?: number; sessionOpen?: number; days?: string[]; gapUsed?: number; observed?: number; lastWall?: number; requestedAt: number; effectiveAt: number; ready?: boolean }
export const RESET_DELAY_MS = 72 * 3600e3, REC_KV = 'zy.recHash', PEND_DAYS = 3;
export const GAP_CAP_MS = 8 * 3600e3, JUMP_MS = 10 * 60e3, GAP_TOTAL_MS = 24 * 3600e3, PEND_GAP_CAP_MS = 12 * 3600e3, NET_SKEW_MS = 10 * 60e3, MIN_SESSION_MS = 5 * 60e3, MIN_OPEN_MS = 30 * 60e3;

const LS = 'zy.pinBackup', RLS = 'zy.recBackup', CACHE = 'zy-pin', CKEY = './__zy_pin__', RCKEY = './__zy_rec__', ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const ok = (x: unknown): x is PinVault => isRec(x) && typeof x.pinHash === 'string' && x.pinHash.length > 0;
export const cleanHint = (x: unknown): { q: string; a: string } | undefined => isRec(x) && typeof x.q === 'string' && x.q.trim() && typeof x.a === 'string' && x.a ? { q: x.q, a: x.a } : undefined;
const normVault = (pinHash: string, rawHint: unknown, rawRec: unknown, rawAt?: unknown): PinVault => {
  const pinHint = cleanHint(rawHint), recHash = typeof rawRec === 'string' && rawRec ? rawRec : undefined, at = typeof rawAt === 'number' && Number.isFinite(rawAt) ? rawAt : undefined;
  return { pinHash, ...(pinHint ? { pinHint } : {}), ...(recHash ? { recHash } : {}), ...(at !== undefined ? { at } : {}) };
};
async function cacheOp(key: string, write?: string | null, json = false): Promise<unknown> {
  try {
    if (typeof caches === 'undefined') return null;
    const c = await caches.open(CACHE);
    if (write !== undefined) { if (write) await c.put(key, new Response(write, json ? { headers: { 'content-type': 'application/json' } } : undefined)); else await c.delete(key); return null; }
    const r = await c.match(key); return r ? (json ? await r.json() : await r.text()) : null;
  } catch { return null; }
}
export const vaultOf = (s: { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string }): PinVault | null => s.pinHash ? { pinHash: s.pinHash, pinHint: s.pinHint, recHash: s.pinRec } : null;
export const writeLocal = (v: PinVault | null) => lsSet(LS, v ? { hash: v.pinHash, hint: v.pinHint, rec: v.recHash } : undefined);
export const readLocal = (): PinVault | null => { const x = lsGet<unknown>(LS, null); return isRec(x) && typeof x.hash === 'string' && x.hash ? normVault(x.hash, x.hint, x.rec) : null; };
export const writeCache = async (v: PinVault | null) => { await cacheOp(CKEY, v ? JSON.stringify(v) : null, true); };
export const readCache = async (): Promise<PinVault | null> => { const v = await cacheOp(CKEY, undefined, true); return ok(v) ? normVault(v.pinHash, v.pinHint, v.recHash, v.at) : null; };
export const findVault = async (settings: { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string } | undefined, profiles: { pinVault?: PinVault }[]): Promise<PinVault | null> =>
  (settings ? vaultOf(settings) : null) ?? readLocal() ?? profiles.map(p => p.pinVault).find(ok) ?? await readCache();
export const lostMode = (hasProfiles: boolean): 'fresh' | 'lost' => (hasProfiles ? 'lost' : 'fresh');
export const makeRecoveryCode = (rnd: () => number = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; }) =>
  Array.from({ length: 8 }, () => ALPHA[Math.floor(rnd() * ALPHA.length)]).join('');
export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const newPending = (now: number): PendingReset => ({ requestedAt: now, effectiveAt: now + RESET_DELAY_MS });
export const resetDue = (p: PendingReset | undefined, now: number, clockLocked: boolean) => !!p && !clockLocked && now >= p.effectiveAt && now >= p.requestedAt;
export const fmtDay = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}月${d.getDate()}日`; };
export const fmtWhen = (t: number) => `${fmtDay(t)}${new Date(t).getHours()}点`;
export const hintCandidates = (...vs: ({ pinHint?: { q: string; a: string } } | { a?: string } | null | undefined)[]): string[] =>
  [...new Set(vs.map(v => (v as any)?.pinHint?.a ?? (v as any)?.a).filter((a): a is string => typeof a === 'string' && !!a))];
export const answerVariants = (s: string) => { const a = s.replace(/\s+/g, ''), b = a.normalize('NFKC'); return [...new Set([a.toLowerCase(), b.toLowerCase(), a, b, b.replace(/[。.，,！!？?]+$/u, '').toLowerCase()])]; };
export async function writeRec(h: string | null | undefined, setKV?: (k: string, v: unknown) => unknown) {
  try { if (h) localStorage.setItem(RLS, h); else localStorage.removeItem(RLS); } catch { /* */ }
  try { await setKV?.(REC_KV, h || undefined); } catch { /* */ }
  await cacheOp(RCKEY, h || null);
}
export async function findRec(settings: { pinRec?: string } | undefined, profiles: { recHash?: string; pinVault?: PinVault }[], getKV?: (k: string) => Promise<unknown>): Promise<string | null> {
  const fromLs = (() => { try { return localStorage.getItem(RLS); } catch { return null; } })();
  const fromKv = await getKV?.(REC_KV).catch(() => null);
  const hit = settings?.pinRec || fromLs || (typeof fromKv === 'string' && fromKv) || profiles.map(p => p.recHash ?? p.pinVault?.recHash).find(x => typeof x === 'string' && x);
  if (hit) return hit;
  const t = await cacheOp(RCKEY); return typeof t === 'string' && t ? t : null;
}

const dayOf = (t: number) => dayStr(new Date(t));
const withDay = (p: PendingReset, t: number): PendingReset => ({ ...p, days: [...new Set([...(p.days ?? [dayOf(p.requestedAt)]), dayOf(t)])].sort().slice(-10) });
export function tickPending(p: PendingReset, dtPerf: number, dtWall: number, wallNow: number): PendingReset | 'cancel' {
  if (dtWall < dtPerf - JUMP_MS) return 'cancel';
  const open = Math.max(0, Math.min(dtPerf, 60e3)), add = dtWall > dtPerf + JUMP_MS ? Math.min(dtWall, PEND_GAP_CAP_MS) : open;
  return withDay({ ...p, observed: (p.observed ?? 0) + add, openTotal: (p.openTotal ?? 0) + open, sessionOpen: (p.sessionOpen ?? 0) + open, lastWall: wallNow }, wallNow);
}
export function resumePending(p: PendingReset, wallNow: number): PendingReset | 'cancel' {
  const last = p.lastWall ?? p.requestedAt; if (wallNow < last - 5 * 60e3) return 'cancel';
  const gap = (p.sessionOpen ?? 0) >= MIN_SESSION_MS ? Math.min(Math.max(0, wallNow - last), PEND_GAP_CAP_MS) : 0;
  return withDay({ ...p, observed: (p.observed ?? 0) + gap, gapUsed: (p.gapUsed ?? 0) + gap, sessionOpen: 0, lastWall: Math.max(wallNow, last) }, wallNow);
}
export function netCheck(p: PendingReset, net: number, wallNow: number): PendingReset | 'cancel' {
  if (Math.abs(net - wallNow) > NET_SKEW_MS) return 'cancel';
  const atReq = Math.abs(net - p.requestedAt) < NET_SKEW_MS + 60e3, base = p.netReq ?? p.requestedAt;
  if (p.netReq === undefined && !atReq) {
    if (net < p.requestedAt - NET_SKEW_MS || (p.observed ?? 0) > net - p.requestedAt + NET_SKEW_MS) return 'cancel';
    return { ...p, netReq: p.requestedAt, netOffline: true, netLast: Math.max(p.netLast ?? 0, net) };
  }
  if (p.netOffline && (p.observed ?? 0) > net - base + NET_SKEW_MS) return 'cancel';
  return { ...p, netReq: p.netReq ?? (atReq ? net - (wallNow - p.requestedAt) : undefined), netLast: Math.max(p.netLast ?? 0, net) };
}
export const pendingWaitedMs = (p: PendingReset) => p.netReq && p.netLast ? (p.netOffline ? Math.min(p.observed ?? 0, Math.max(0, p.netLast - p.netReq)) : Math.max(0, p.netLast - p.netReq)) : (p.observed ?? 0);
export const pendingDays = (p: PendingReset) => new Set(p.days ?? [dayOf(p.requestedAt)]).size;
export const pendingDue = (p: PendingReset | undefined) => !!p && !!p.netLast && pendingWaitedMs(p) >= RESET_DELAY_MS && pendingDays(p) >= PEND_DAYS && (p.openTotal ?? 0) >= MIN_OPEN_MS;
export const pendingLeftMs = (p: PendingReset) => Math.max(0, RESET_DELAY_MS - pendingWaitedMs(p));
