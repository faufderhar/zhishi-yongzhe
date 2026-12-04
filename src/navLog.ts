import { lsPush } from './dbCore';
const benignErr = (msg: string) => /ResizeObserver loop (completed with undelivered notifications|limit exceeded)/i.test(msg);
export function logNav(from: string, to: string, reason: string) {
  if (from === to && to !== 'profiles') return;
  const e = { from, to, reason, stack: (new Error().stack ?? '').split('\n').slice(3, 9).map(x => x.trim()).join(' | '), t: Date.now(), at: new Date().toISOString() };
  lsPush('zy.navLog', e, 80); if ((from === 'battle' || from === 'review') && !['result', 'review-done', 'battle'].includes(to)) console.warn('[zy] 战斗中离开', e); }
export const logErr = (kind: string, msg: string, stk?: string) => { if (!benignErr(String(msg))) lsPush('zy.errLog', { kind, msg: String(msg).slice(0, 500), stack: (stk ?? '').slice(0, 1500), t: Date.now(), at: new Date().toISOString() }, 40); };
export const installErrLog = () => {
  window.addEventListener('error', e => { if (benignErr(e.message)) { e.stopImmediatePropagation(); return; } logErr('error', e.message, e.error?.stack); });
  window.addEventListener('unhandledrejection', e => logErr('rejection', String((e.reason as Error)?.message ?? e.reason), (e.reason as Error)?.stack)); };
