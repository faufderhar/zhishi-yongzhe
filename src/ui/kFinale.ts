/* 幼儿园闯关成功结算动画（B1 进场 → B2 变朋友 → B3 抱抱 → B4 飞星 → B5 彩带）；护眼无白闪，点任意处跳过 */
import { ptOf, reducedMotion } from '../fx/motion';
export const KFIN = { b2: 300, b3: 600, b4: 1200, b5: 2200, b4Wait: 4500, b5Wait: 3500, starMs: 520, starGap: 160, confetti: 18, total: 3000 };
export const CONFETTI_COLORS = ['#f4d9a6', '#f2c6cf', '#c9ddf0', '#cfe5c4', '#dcd2ee', '#f6cbb5'];
const EO = 'cubic-bezier(.22,1,.36,1)', EIO = 'cubic-bezier(.45,0,.55,1)', BACK = 'cubic-bezier(.34,1.56,.64,1)';
export function kFinaleClock(o: { voice: boolean; fire: (b: 'b4' | 'b5') => void; now?: () => number; setT?: (f: () => void, ms: number) => unknown; clearT?: (h: unknown) => void }) {
  const now = o.now ?? (() => performance.now()), setT = o.setT ?? ((f, ms) => setTimeout(f, ms)), clearT = o.clearT ?? (h => clearTimeout(h as number)), t0 = now(), done = { b4: false, b5: false }, timers: unknown[] = [];
  const at = (b: 'b4' | 'b5', ms: number) => { timers.push(setT(() => go(b), Math.max(0, ms - (now() - t0)))); };
  const go = (b: 'b4' | 'b5') => { if (done[b]) return; if (b === 'b5' && !done.b4) go('b4'); done[b] = true; o.fire(b); if (b === 'b4' && !done.b5) at('b5', Math.max(KFIN.b5, now() - t0 + (o.voice ? KFIN.b5Wait : KFIN.b5 - KFIN.b4))); };
  at('b4', o.voice ? KFIN.b4Wait : KFIN.b4);
  return { seg(i: number) { const t = now() - t0; if (i === 0 && !done.b4) at('b4', Math.max(KFIN.b4, t)); else if (i >= 1 && !done.b5) { if (!done.b4) go('b4'); at('b5', Math.max(KFIN.b5, t)); } }, finish() { go('b4'); go('b5'); }, stop() { timers.forEach(clearT); }, state: () => ({ ...done }) };
}
export function runKFinale(root: HTMLElement, voice: boolean) {
  const rm = reducedMotion(), list: Animation[] = [], q = (s: string) => root.querySelector<HTMLElement>(`[data-kfin=${s}]`), tx = (n: number, s = '') => `translateX(${n}px)${s}`, mk = (t: string, c: string, p?: Record<string, string>) => Object.assign(document.createElement(t), { className: c, ...p });
  const run = (el: Element | null | undefined, kf: Keyframe[], o: KeyframeAnimationOptions) => { if (!el || typeof (el as HTMLElement).animate !== 'function') return null; const a = (el as HTMLElement).animate(kf, { fill: 'both', ...o }); list.push(a); return a; };
  const fade = (el: Element | null | undefined, a: number, b: number, duration: number, delay = 0) => run(el, [{ opacity: a }, { opacity: b }], { duration, delay }), done = (a: Animation | null, fn: () => void) => { if (a) a.finished.then(fn, fn); else fn(); };
  const pup = q('pup'), mon = q('mon'), heart = q('heart'), layer = q('layer'), on = [...(q('stars')?.querySelectorAll<HTMLElement>('.on') ?? [])], def = mon?.querySelector<HTMLElement>('.kfin-def'), happy = mon?.querySelector<HTMLElement>('.kfin-happy'), pr = pup?.getBoundingClientRect(), mr = mon?.getBoundingClientRect(), dx = pr && mr ? -Math.max(0, Math.min(mr.left - pr.right + mr.width * 0.18, mr.width * 1.2)) : 0;
  root.dataset.beat = 'b1'; on.forEach(s => { s.style.opacity = '0'; });
  if (rm) { if (mon) mon.style.transform = tx(dx); fade(def, 1, 0, 600, KFIN.b2); fade(happy, 0, 1, 600, KFIN.b2); fade(heart, 0, 1, 300, KFIN.b3 + 300); }
  else {
    run(pup, [{ transform: tx(-24), opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EO });
    run(mon, ([[tx(24), 0, 0, EO], [tx(0), 0.25, 1], [tx(0, ' scale(1.06)'), 0.45], [tx(0, ' scale(1)'), 0.5, undefined, EIO], [tx(dx * 0.5, ' translateY(-28px)'), 0.675, undefined, EIO], [tx(dx), 0.85], [tx(dx, ' scale(1.04,.96)'), 0.925], [tx(dx), 1]] as [string, number, number?, string?][]).map(([transform, offset, opacity, easing]) => ({ transform, offset, ...(opacity != null ? { opacity } : {}), ...(easing ? { easing } : {}) })), { duration: KFIN.b4, easing: 'linear' });
    fade(def, 1, 0, 240, KFIN.b2); fade(happy, 0, 1, 240, KFIN.b2);
    run(mon?.querySelector('.kfin-up'), [{ transform: 'translateY(0)', opacity: 0 }, { transform: 'translateY(-22px)', opacity: 1, offset: 0.4 }, { transform: 'translateY(-44px)', opacity: 0 }], { duration: 600, delay: KFIN.b2, easing: EO });
    run(pup, [{ rotate: '0deg' }, { rotate: '6deg', offset: 0.5 }, { rotate: '3deg' }], { duration: 300, delay: 900, easing: EIO });
    run(heart, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 240, delay: 1020, easing: BACK });
  }
  const b4 = () => {
    root.dataset.beat = 'b4'; if (rm || !layer) { on.forEach(s => { s.style.opacity = ''; fade(s, 0, 1, 300); }); return; }
    const L = layer.getBoundingClientRect(), src = heart ?? mon, sp = src ? ptOf(src, L) : { x: L.width / 3, y: L.height / 2 }, tr = (x: number, y: number, sc: number) => `translate(${x}px,${y}px) translate(-50%,-50%) scale(${sc})`;
    on.map(s => ({ s, p: ptOf(s, L), fs: getComputedStyle(s).fontSize })).forEach(({ s, p, fs }, k) => {
      const f = mk('span', 'kfin-fly', { textContent: '★' }); f.style.fontSize = fs; layer.appendChild(f);
      done(run(f, [{ transform: tr(sp.x, sp.y, 0.5), opacity: 0 }, { transform: tr(sp.x + (p.x - sp.x) * 0.45, Math.min(sp.y, p.y) - 60, 0.9), opacity: 1, offset: 0.45 }, { transform: tr(p.x, p.y, 1.2), opacity: 1, offset: 0.8 }, { transform: tr(p.x, p.y, 1), opacity: 1 }], { duration: KFIN.starMs, delay: k * KFIN.starGap, easing: 'cubic-bezier(.33,0,.2,1)' }), () => { s.style.opacity = ''; f.remove(); });
    });
  };
  const b5 = () => {
    root.dataset.beat = 'b5'; if (!layer) return;
    if (rm) { const g = mk('div', 'kfin-garland', { innerHTML: [...CONFETTI_COLORS, ...CONFETTI_COLORS].map(c => `<i style="border-top-color:${c}"></i>`).join('') }); g.setAttribute('aria-hidden', 'true'); layer.appendChild(g); fade(g, 0, 1, 300); return; }
    const L = layer.getBoundingClientRect(), ground = Math.min(L.height - 8, (pup?.getBoundingClientRect().bottom ?? L.bottom) - L.top);
    for (let i = 0; i < KFIN.confetti; i++) {
      const p = mk('i', `kfin-conf k${i % 4}`), x = L.width * (0.06 + 0.88 * ((i * 37) % KFIN.confetti) / KFIN.confetti), rot = 90 + (i * 53) % 120, cf = (y: number, r: number, offset: number, extra?: Keyframe): Keyframe => ({ transform: `translate(${x}px,${y}px) rotate(${r}deg)`, offset, ...extra });
      p.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length]; layer.appendChild(p);
      done(run(p, [cf(-30, 0, 0, { opacity: 1, easing: 'cubic-bezier(.55,0,1,.45)' }), cf(ground, rot, 0.44), cf(ground - 16, rot, 0.56), cf(ground, rot, 0.6, { opacity: 1 }), cf(ground, rot, 1, { opacity: 0 })], { duration: 1000, delay: (i * 29) % 120 }), () => p.remove());
    }
    run(root.querySelector('[data-testid=next-level]'), [{ transform: 'none' }, { transform: 'translateY(-6px)', offset: 0.5 }, { transform: 'none' }], { duration: 300, delay: 400, easing: EIO, fill: 'none' });
  };
  const clock = kFinaleClock({ voice, fire: b => (b === 'b4' ? b4 : b5)() }), finishAll = () => list.forEach(a => { try { a.finish(); } catch { /* */ } }), skip = () => { clock.finish(); finishAll(); root.dataset.beat = 'done'; };
  root.addEventListener('pointerdown', skip, { once: true, capture: true });
  return { seg: clock.seg, skip, stop: () => { clock.stop(); root.removeEventListener('pointerdown', skip, { capture: true }); finishAll(); if (mon) mon.style.transform = ''; on.forEach(s => { s.style.opacity = ''; }); layer?.querySelectorAll('.kfin-garland,.kfin-fly,.kfin-conf').forEach(el => el.remove()); } };
}
