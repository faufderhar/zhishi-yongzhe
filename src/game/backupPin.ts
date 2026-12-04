import { REC_KV, cleanHint, type PinVault, type PendingReset } from './pinVault';

type S = { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string; pinReset?: PendingReset; pinResetDoneAt?: number; [k: string]: unknown };
const okV = (x: any): x is PinVault => !!x && typeof x.pinHash === 'string' && x.pinHash.length > 0;
const str = (v: unknown) => typeof v === 'string' && v ? v : undefined;
const normV = (v: PinVault, extraRec?: string): PinVault => { const h = cleanHint(v.pinHint), r = str(v.recHash) ?? extraRec; return { pinHash: v.pinHash, ...(h ? { pinHint: h } : {}), ...(r ? { recHash: r } : {}) }; };
export function backupVault(data: any, kv: [string, unknown][]): PinVault | null {
  const m = new Map(kv), ps = m.get('profiles'), extraRec = str(m.get(REC_KV)) ?? (Array.isArray(ps) ? ps.map((p: any) => str(p?.recHash)).find(Boolean) : undefined) ?? str(data?.rec);
  const s = m.get('settings') as S | undefined;
  const src = okV(data?.pin) ? data.pin : s && str(s.pinHash) ? { pinHash: s.pinHash!, pinHint: s.pinHint, recHash: s.pinRec } : Array.isArray(ps) ? ps.map((p: any) => p?.pinVault).find(okV) : undefined;
  return src ? normV(src, extraRec) : null;
}
export interface CurrentPin { vault: PinVault | null; pinReset?: PendingReset; pinResetDoneAt?: number }
export function mergePin(kv: [string, unknown][], cur: CurrentPin, fromBackup: PinVault | null): { kv: [string, unknown][]; vault: PinVault | null } {
  const vault = cur.vault ?? fromBackup, m = new Map<string, unknown>(kv);
  if (vault?.recHash) m.set(REC_KV, vault.recHash); else m.delete(REC_KV);
  const rawS = m.get('settings');
  if (m.has('settings') || vault || cur.pinReset) {
    const { pinHash: _a, pinHint: _b, pinRec: _c, pinReset: _d, ...rest } = (rawS && typeof rawS === 'object' && !Array.isArray(rawS) ? rawS : {}) as S; void _a; void _b; void _c; void _d;
    const s: S = { ...rest, ...(vault ? { pinHash: vault.pinHash, ...(vault.pinHint ? { pinHint: vault.pinHint } : {}), ...(vault.recHash ? { pinRec: vault.recHash } : {}) } : {}), ...(cur.pinReset ? { pinReset: cur.pinReset } : {}) };
    if (cur.vault) { if (cur.pinResetDoneAt) s.pinResetDoneAt = cur.pinResetDoneAt; else delete s.pinResetDoneAt; }
    m.set('settings', s);
  }
  const ps = m.get('profiles');
  if (Array.isArray(ps)) m.set('profiles', ps.map((p: any) => {
    if (!p || typeof p !== 'object') return p;
    const { pinVault: _o, recHash: _r, ...r } = p; void _o; void _r;
    return vault ? { ...r, pinVault: vault, ...(vault.recHash ? { recHash: vault.recHash } : {}) } : r;
  }));
  return { kv: [...m.entries()], vault };
}
