import { isInactive } from './runtimeFlags';
import { lsGet, lsSet, lsPush } from './dbCore';
declare const __BUILD__: string;

export const UPDATE_READY = 'zy-update-ready', RELOAD_LOG = 'zy.reloadLog', UPDATE_POLL_MS = 5 * 60e3, NUDGE_MIN_GAP_MS = 60e3;
const BEAT = 'zy.beat', BYE = 'zy.bye';
export const logReload = (reason: string, screen?: string) => lsPush(RELOAD_LOG, { reason, screen, at: Date.now() }, 20);
export const markAlive = () => { try { sessionStorage.setItem('zy-alive', '1'); } catch { /* */ } };
export function launchCause(): { kind: 'sw' | 'discarded' | 'reload' | 'crash' | 'restore' | 'tab' | 'navigate'; detail?: string } {
  try {
    if ((document as any).wasDiscarded) return { kind: 'discarded' };
    const last = lsGet<{ reason: string; at: number }[]>(RELOAD_LOG, []).filter(x => !String(x.reason).startsWith('blocked:')).pop();
    if (last && Date.now() - last.at < 15e3) { const r = String(last.reason); return { kind: /^(import-|undo-)/.test(r) ? 'restore' : r === 'tab-takeover' ? 'tab' : 'sw', detail: r }; }
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const alive = (() => { try { return sessionStorage.getItem('zy-alive') === '1'; } catch { return false; } })();
    if (!(nav?.type === 'reload' || (nav?.type !== 'navigate' && nav?.type !== 'back_forward' && alive))) return { kind: 'navigate' };
    const bye = Number(localStorage.getItem(BYE) ?? 0), bt = lsGet<{ screen: string; at: number } | null>(BEAT, null);
    return bt && bye < bt.at ? { kind: 'crash', detail: bt.screen } : { kind: 'reload' };
  } catch { return { kind: 'navigate' }; }
}

let safeNow = false, ctlGen = 0, healWaiting = false, pending = false, readyFn: ((sc?: string) => void) | null = null;
export const setSafeScreen = (v: boolean) => { safeNow = v; }, beat = (screen: string) => { if (!isInactive()) lsSet(BEAT, { screen, at: Date.now() }); };
export const safeReload = (reason: string, screen?: string) => { if (!safeNow || isInactive()) { logReload('blocked:' + reason, screen); return false; } logReload(reason, screen); location.reload(); return true; };
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { try { localStorage.setItem(BYE, String(Date.now())); } catch { /* */ } });
export const controllerGen = () => ctlGen, updatePending = () => pending, getPendingUpdate = () => readyFn;

type SWC = Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'>;
export function waitForController(sinceGen: number, ms = 8000, sw: SWC | undefined = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined): Promise<boolean> {
  if (ctlGen !== sinceGen || !sw) return Promise.resolve(ctlGen !== sinceGen);
  return new Promise(res => { const done = (v: boolean) => { clearTimeout(t); sw.removeEventListener('controllerchange', on); res(v); }; const on = () => done(true), t = setTimeout(() => done(false), ms); sw.addEventListener('controllerchange', on); });
}
export function makeUpdateTrigger(run: (why: string) => void, minGap = NUDGE_MIN_GAP_MS, now: () => number = Date.now) {
  let last = -Infinity; const kick = (why: string) => { last = now(); run(why); };
  return { kick, nudge: (why: string) => (now() - last < minGap ? false : (kick(why), true)) };
}
let swStarted = false;
export function setupSW() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  if (swStarted) return;
  swStarted = true;
  let had = !!navigator.serviceWorker.controller, reg: ServiceWorkerRegistration | undefined, hiddenAt = 0;
  const check = () => { void reg?.update().catch(() => {}); }, skip = (r = reg) => r?.waiting?.postMessage({ type: 'SKIP_WAITING' });
  const emit = (fn: (sc?: string) => void) => { pending = true; readyFn = fn; window.dispatchEvent(new CustomEvent(UPDATE_READY, { detail: fn })); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { ctlGen++; if (!had) { had = true; return; } if (!had || healWaiting) return; emit(sc => { safeReload('controllerchange', sc); }); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(r => {
      reg = r; check(); skip(r);
      r.addEventListener('updatefound', () => { const n = r.installing; n?.addEventListener('statechange', () => { if (n.state === 'installed') skip(r); }); });
    }).catch(() => {});
  });
  const heal = async () => {
    try {
      const v = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json() as { build?: string };
      if (!v.build || v.build === __BUILD__) return;
      check(); const k = 'zy-heal-' + v.build; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1');
      const gen = ctlGen;
      emit(async sc => { if (healWaiting) return false; healWaiting = true; try { check(); skip(); const got = await waitForController(gen); return safeReload('version.json:' + v.build + (got ? '' : ':no-sw'), sc); } finally { healWaiting = false; } });
    } catch { /* */ }
  };
  const trig = makeUpdateTrigger(() => { check(); void heal(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; } if (Date.now() - hiddenAt < 60e3) return; trig.kick('visible'); });
  const testPoll = __TEST_HOOKS__ ? Number((window as unknown as { __zyUpdatePollMs?: number }).__zyUpdatePollMs) || 0 : 0;
  setInterval(() => { if (document.visibilityState === 'visible') trig.kick('poll'); }, testPoll > 0 ? testPoll : UPDATE_POLL_MS);
  for (const ev of ['focus', 'online', 'pageshow'] as const) window.addEventListener(ev, () => { trig.nudge(ev); });
  window.addEventListener('load', () => { trig.kick('load'); });
}
