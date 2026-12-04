declare const __TEST_HOOKS__: boolean;
const st = { paused: false, rotate: false, restoring: false, inactive: false };
let restoreTimer: ReturnType<typeof setTimeout> | undefined;
export const setBattlePaused = (v: boolean) => { st.paused = v; }, battlePaused = () => st.paused;
export const setRotateLock = (v: boolean) => { st.rotate = v; }, rotateLock = () => st.rotate;
export const isRestoring = () => st.restoring;
export const beginRestoring = (ms = 15e3) => { st.restoring = true; clearTimeout(restoreTimer); restoreTimer = setTimeout(() => { st.restoring = false; }, ms); };
export const setRestoring = (v: boolean) => { clearTimeout(restoreTimer); st.restoring = v; };
export const setInactive = (v: boolean) => { st.inactive = v; }, isInactive = () => st.inactive;
if (__TEST_HOOKS__ && typeof window !== 'undefined') { try { Object.defineProperty(window, '__zyTestFlags', { configurable: true, get: () => ({ ...st }) }); } catch { /* */ } }
