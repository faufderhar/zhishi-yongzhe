import { REC_KV, cleanVault, str, type PinVault, type PendingReset } from './pinVault';
import { isObj } from '../dbCore';
type S = { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string; pinReset?: PendingReset; pinResetDoneAt?: number; [k: string]: unknown };
export function backupVault(data: any, kv: [string, unknown][]): PinVault | null {
  const m = new Map(kv), ps = m.get('profiles'), s = m.get('settings') as S | undefined;
  const extraRec = str(m.get(REC_KV)) ?? (Array.isArray(ps) ? ps.map((p: any) => str(p?.recHash)).find(Boolean) : undefined) ?? str(data?.rec);
  const src = cleanVault(data?.pin) ?? (s && str(s.pinHash) ? { pinHash: s.pinHash!, pinHint: s.pinHint, recHash: s.pinRec } : Array.isArray(ps) ? ps.map((p: any) => p?.pinVault).find(v => cleanVault(v)) : undefined);
  return cleanVault(src, extraRec) ?? null; }
export interface CurrentPin { vault: PinVault | null; pinReset?: PendingReset; pinResetDoneAt?: number }
export function mergePin(kv: [string, unknown][], cur: CurrentPin, fromBackup: PinVault | null): { kv: [string, unknown][]; vault: PinVault | null } {
  const vault = cur.vault ?? fromBackup, m = new Map<string, unknown>(kv), ps = m.get('profiles');
  if (vault?.recHash) m.set(REC_KV, vault.recHash); else m.delete(REC_KV);
  if (m.has('settings') || vault || cur.pinReset) {
    const rawS = m.get('settings'), s: S = isObj(rawS) ? { ...rawS } : {}; for (const k of ['pinHash', 'pinHint', 'pinRec', 'pinReset']) delete s[k];
    if (vault) Object.assign(s, { pinHash: vault.pinHash, ...(vault.pinHint && { pinHint: vault.pinHint }), ...(vault.recHash && { pinRec: vault.recHash }) });
    if (cur.pinReset) s.pinReset = cur.pinReset; if (cur.vault) { if (cur.pinResetDoneAt) s.pinResetDoneAt = cur.pinResetDoneAt; else delete s.pinResetDoneAt; }
    m.set('settings', s); }
  if (Array.isArray(ps)) m.set('profiles', ps.map((p: any) => { if (!isObj(p)) return p; const r = { ...p }; delete r.pinVault; delete r.recHash; return vault ? { ...r, pinVault: vault, ...(vault.recHash && { recHash: vault.recHash }) } : r; }));
  return { kv: [...m.entries()], vault }; }
