/* r12（策划）：备份里带家长密码哈希 + 恢复码哈希。
   导入：当前没有密码 → 一起恢复备份里的两份；当前有密码 → 先验证当前密码，导入后保留当前密码（不被备份覆盖）。
   导入不会取消正在进行的 24 小时重设：pinReset 一律沿用导入前的状态（只有输入恢复码或点〔取消〕才结束）。 */
import { REC_KV, type PinVault, type PendingReset } from './pinVault';
import { cleanHint } from './sanitize';
type S = { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string; pinReset?: PendingReset; pinResetDoneAt?: number; [k: string]: unknown };
const okV = (x: any): x is PinVault => !!x && typeof x.pinHash === 'string' && x.pinHash.length > 0;
const normV = (v: PinVault, extraRec?: string): PinVault => {
  const hint = cleanHint(v.pinHint);
  const rec = typeof v.recHash === 'string' && v.recHash ? v.recHash : extraRec;
  return { pinHash: v.pinHash, ...(hint ? { pinHint: hint } : {}), ...(rec ? { recHash: rec } : {}) };
};
/** 备份文件里的密码：优先顶层 pin，其次备份设置里的 pinHash，再次档案副本；恢复码同时兼容顶层 rec / kv[zy.recHash] / profiles[].recHash */
export function backupVault(data: any, kv: [string, unknown][]): PinVault | null {
  const kvRec = (() => { const v = kv.find(r => r[0] === REC_KV)?.[1]; return typeof v === 'string' && v ? v : undefined; })();
  const ps = kv.find(r => r[0] === 'profiles')?.[1];
  const pRec = Array.isArray(ps) ? ps.map((p: any) => p?.recHash).find((x: unknown): x is string => typeof x === 'string' && !!x) : undefined;
  const dRec = typeof data?.rec === 'string' && data.rec ? data.rec : undefined;
  const extraRec = kvRec ?? pRec ?? dRec;
  if (okV(data?.pin)) return normV(data.pin, extraRec);
  const s = kv.find(r => r[0] === 'settings')?.[1] as S | undefined;
  if (s && typeof s.pinHash === 'string' && s.pinHash) return normV({ pinHash: s.pinHash, pinHint: s.pinHint, recHash: s.pinRec }, extraRec);
  const pv = Array.isArray(ps) ? ps.map((p: any) => p?.pinVault).find(okV) : undefined;
  return pv ? normV(pv, extraRec) : null;
}
export interface CurrentPin { vault: PinVault | null; pinReset?: PendingReset; pinResetDoneAt?: number }
/** 改写待导入的 kv：settings 的密码字段 + 每个档案的副本；返回最终生效的密码（写回 localStorage / Cache 用） */
export function mergePin(kv: [string, unknown][], cur: CurrentPin, fromBackup: PinVault | null): { kv: [string, unknown][]; vault: PinVault | null } {
  const vault = cur.vault ?? fromBackup;
  const out: [string, unknown][] = [];
  for (const [k, v] of kv) {
    if (k === REC_KV) {
      if (vault?.recHash) out.push([k, vault.recHash]);
      continue;
    }
    if (k === 'settings') {
      const base = v && typeof v === 'object' && !Array.isArray(v) ? (v as S) : {};
      const { pinHash: _a, pinHint: _b, pinRec: _c, pinReset: _d, ...rest } = base;
      void _a; void _b; void _c; void _d;
      const s: S = { ...rest };
      if (vault) { s.pinHash = vault.pinHash; if (vault.pinHint) s.pinHint = vault.pinHint; if (vault.recHash) s.pinRec = vault.recHash; }
      if (cur.pinReset) s.pinReset = cur.pinReset;
      if (cur.vault) { if (cur.pinResetDoneAt) s.pinResetDoneAt = cur.pinResetDoneAt; else delete s.pinResetDoneAt; }
      out.push([k, s]); continue;
    }
    if (k === 'profiles' && Array.isArray(v)) {
      out.push([k, v.map((p: any) => {
        if (!p || typeof p !== 'object') return p;
        const { pinVault: _o, recHash: _r, ...r } = p; void _o; void _r;
        return vault ? { ...r, pinVault: vault, ...(vault.recHash ? { recHash: vault.recHash } : {}) } : r;
      })]);
      continue;
    }
    out.push([k, v]);
  }
  if (!out.some(r => r[0] === 'settings') && (vault || cur.pinReset)) out.push(['settings', { ...(vault ? { pinHash: vault.pinHash, pinHint: vault.pinHint, pinRec: vault.recHash } : {}), ...(cur.pinReset ? { pinReset: cur.pinReset } : {}) }]);
  if (vault?.recHash && !out.some(r => r[0] === REC_KV)) out.push([REC_KV, vault.recHash]);
  return { kv: out, vault };
}
