import { useEffect, useRef, useState } from 'react';
import { verifyPin, loadLock, saveLock, nextLock, nextLock24, tickLock, lockLeft, LK_CANCEL, type LockState } from '../game/pin';
import { findRec, normCode, readLocal } from '../game/pinVault';
import { currentPin, getKV, validateBackup } from '../db';
import { isRestoring } from '../runtimeFlags';
import { isActiveTab } from '../tabGuard';
import type { Settings } from '../state';

export const RESET_WHY = ['从申请算起要满 72 小时。', '这期间要在 3 个不同的日子打开游戏，每次开满 5 分钟，关着的时间才算数；累计要开满 30 分钟。', '关着的时间每段最多算 12 小时。', '到期前请联一次网，用来核对时间；网络时间和平板时间相差超过 10 分钟，这次申请会取消。', '如果平板的时间被往回调过，这次申请会取消，需要重新申请。', '等待期间，每次打开都会提醒「有人申请重设家长密码」；不是你申请的，输入家长密码就能取消。'];
export const CANCEL_BTN = '不是我申请的？输入家长密码取消', EMPTY_LOCK: LockState = { fails: 0, level: 0, until: 0, remain: 0 };
export const fmtLock = (sec: number) => sec >= 3600 ? `${Math.floor(sec / 3600)} 小时 ${Math.floor(sec % 3600 / 60)} 分` : `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`;
export const lockFailMsg = (lock: LockState, prefix: string) => lockLeft(lock) > 0 ? undefined : `${prefix}不对，还可以试 ${5 - lock.fails} 次`;
export const ResetWhy = ({ open, testid = 'reset-why' }: { open?: boolean; testid?: string }) => <details className="reset-why" data-testid={testid} open={open}><summary>为什么要等 3 天？</summary><ul>{RESET_WHY.map(t => <li key={t}>{t}</li>)}</ul></details>;

export function useLockState(key: string) {
  const [lk, setLk0] = useState<LockState>(EMPTY_LOCK), ref = useRef(lk), set = (n: LockState) => { ref.current = n; setLk0(n); };
  useEffect(() => {
    void loadLock(key).then(set); let last = performance.now();
    const t = setInterval(() => { const p = performance.now(), dt = p - last; last = p; if (isRestoring() || !isActiveTab() || document.visibilityState !== 'visible' || !lockLeft(ref.current)) return; const n = tickLock(ref.current, dt, Date.now()); set(n); void saveLock(n, key); }, 1000);
    return () => clearInterval(t);
  }, [key]);
  return { lk, set, left: lockLeft(lk) };
}
export async function verifyWithLock(key: string, long24: boolean, set: (n: LockState) => void, check: () => Promise<boolean>) {
  const cur = await loadLock(key); if (lockLeft(cur) > 0) return set(cur), { locked: true as const, ok: false as const, lock: cur };
  const ok = await check(), n = (long24 ? nextLock24 : nextLock)(cur, ok, Date.now()); set(n); await saveLock(n, key);
  return { locked: false as const, ok, lock: n };
}
const verifyEither = async (v: string, a: string | undefined, fb: () => Promise<string | null | undefined>) =>
  (!!a && await verifyPin(v, a)) || await fb().then(h => !!h && h !== a && verifyPin(v, h));
export const verifyCurrentPin = (pin: string, cached?: string) => verifyEither(pin, cached, async () => (await currentPin()).vault?.pinHash);
export const verifyRecCode = async (input: string, cached?: string) => { const c = normCode(input); return c.length === 8 && verifyEither(c, cached, async () => findRec(await getKV<any>('settings'), (await getKV<any[]>('profiles')) ?? [], getKV)); };
export async function readBackupFile(file: File | undefined, onOk: (data: any) => void, onErr: (msg: string) => void) {
  if (!file) return; if (file.size > 32 * 1024 * 1024) return onErr('备份文件太大，不能超过 32 MB');
  try { const d = JSON.parse(await file.text()); validateBackup(d); onOk(d); } catch (er) { onErr(er instanceof SyntaxError ? '文件无法读取（不是 JSON）' : (er as Error).message); }
}
export async function cancelSecretOk(s: Pick<Settings, 'pinHash' | 'pinRec'>, input: string) {
  const t = input.trim(); return (/^\d{4,6}$/.test(t) && await verifyEither(t, s.pinHash, async () => readLocal()?.pinHash)) || verifyRecCode(t, s.pinRec);
}
export function ResetCancelBox({ settings, onCancelled, onBack }: { settings: Settings; onCancelled: () => void; onBack: () => void }) {
  const [v, setV] = useState(''), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const { set, left: leftMs } = useLockState(LK_CANCEL), left = Math.ceil(leftMs / 1000), locked = left > 0;
  const go = async () => {
    if (busy || locked || !v.trim()) return; setBusy(true);
    try {
      const cur = await loadLock(LK_CANCEL); if (lockLeft(cur) > 0) return set(cur);
      const ok = await cancelSecretOk(settings, v), n = nextLock24(cur, ok, Date.now()); set(n); await saveLock(n, LK_CANCEL);
      if (ok) return onCancelled(); setV(''); setErr(lockFailMsg(n, ''));
    } finally { setBusy(false); }
  };
  return <div className="modal-back z-critical-top" data-testid="reset-cancel-box" role="dialog"><div className="modal">
    <h2>取消重设家长密码的申请</h2><p>输入家长密码或 8 位恢复码。</p>
    <input className="name-input" data-testid="reset-cancel-input" type="password" autoComplete="off" value={v} disabled={locked} maxLength={12} onChange={e => { setV(e.target.value); setErr(undefined); }} onKeyDown={e => { if (e.key === 'Enter') void go(); }} autoFocus />
    {(locked || err) && <p className="warn" data-testid="reset-cancel-msg">{locked ? `这个取消框连续输错 5 次，已锁定，请 ${fmtLock(left)}后再试（不影响用恢复码重设）` : err}</p>}
    <div className="row gap16"><button className="btn ghost" data-testid="reset-cancel-back" onClick={onBack}>返回</button><button className="btn danger" data-testid="reset-cancel-ok" disabled={locked || busy || !v.trim()} onClick={() => void go()}>取消申请</button></div>
    <p className="hint">这个框单独计数：连错 5 次只锁这个框 24 小时，不影响用恢复码重设。</p></div></div>;
}
