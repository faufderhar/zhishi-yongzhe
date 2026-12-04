import { setInactive } from './runtimeFlags';
import { lsSet } from './dbCore';
const KEY = 'zy.activeTab', ls: ((active: boolean) => void)[] = [];
export const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
let active = true;
const bc: BroadcastChannel | null = (() => { try { return typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('zy-tab') : null; } catch { return null; } })();
const set = (v: boolean) => { if (v === active) return; active = v; setInactive(!v); ls.forEach(f => f(v)); };
export const isActiveTab = () => active;
export const claimTab = () => { lsSet(KEY, { id: TAB_ID, at: Date.now() }); bc?.postMessage({ t: 'claim', id: TAB_ID }); set(true); };
export const onTabActive = (f: (active: boolean) => void) => { ls.push(f); return () => { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); }; };
if (typeof window !== 'undefined') {
  bc?.addEventListener('message', e => { const d = e.data as { t: string; id: string }; if (d?.t === 'claim' && d.id !== TAB_ID) set(false); });
  window.addEventListener('storage', e => { if (e.key !== KEY || !e.newValue) return; try { if (JSON.parse(e.newValue).id !== TAB_ID) set(false); } catch { /* */ } });
  claimTab();
}
