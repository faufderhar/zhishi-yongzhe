/* 动画开关：系统 prefers-reduced-motion（事件缓存） + 应用内「减少动画」设置 */
const LS = 'zy.reduceMotion';
let appReduce = (() => { try { return localStorage.getItem(LS) === '1'; } catch { return false; } })();
const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let mqReduce = !!mq?.matches;
const syncDoc = () => { if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduce-motion', appReduce || mqReduce); };
mq?.addEventListener?.('change', e => { mqReduce = e.matches; syncDoc(); });
export const appReduceMotion = () => appReduce;
export const reducedMotion = () => appReduce || mqReduce;
export const setAppReduceMotion = (b: boolean) => { appReduce = b; try { localStorage.setItem(LS, b ? '1' : '0'); } catch { /* */ } syncDoc(); };
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export type Pt = { x: number; y: number; w: number; h: number };
export const ptOf = (el: HTMLElement, sr: DOMRect): Pt => { const r = el.getBoundingClientRect(); return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2, w: r.width, h: r.height }; };
export const center = (el: HTMLElement, rel: HTMLElement): Pt => ptOf(el, rel.getBoundingClientRect());
export function anim(el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions & { duration: number }): Promise<void> {
  if (!el || !(el as HTMLElement).animate) return Promise.resolve();
  if (reducedMotion()) { const last = opts.fill === 'forwards' ? frames[frames.length - 1] : undefined; if (last && 'opacity' in last && last.opacity != null) (el as HTMLElement).style.opacity = String(last.opacity); return Promise.resolve(); }
  return (el as HTMLElement).animate(frames, { easing: 'ease-out', ...opts }).finished.then(() => undefined, () => undefined);
}
syncDoc();
