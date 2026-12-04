/* 角色技能特效：优先美术序列帧，失败时程序化；护眼硬规只改 transform/opacity，生产零布局回流 */
import type { SkillDef } from '../game/skills';
import { SKILL } from '../game/balance';
import { ptOf, reducedMotion, sleep, type Pt } from './motion';
import { loadSkillSheet, playFx, type Sheet } from './sheets';
import type { ParticleLayer, Preset } from './particles';
import { sfx, SKILL_SFX } from './assets';
export const skillIconUrl = (id: string) => `${import.meta.env.BASE_URL}fx/skills/icons/icon_${id}.webp`;
export interface FxLogEntry { id: string; t0: number; t1: number; mode: 'sheet' | 'proc' | 'reduced'; anims: { el: string; frames: Keyframe[]; duration: number; delay: number; area: number }[]; particles: number; shake: boolean; blend: string }
export interface SkillRig { stage: HTMLElement; hero: HTMLElement; monster: HTMLElement; p: ParticleLayer }
export interface PlaySkillOpts { gentle: boolean; kinder?: boolean; onImpact?: () => void; maxMs?: number; tag?: string; onStop?: (stop: () => void) => void }
type W = { __fxLog?: FxLogEntry[]; __fxFps?: number[]; __zyTest?: boolean; __zyNoArt?: boolean };
const W_ = () => window as unknown as W;
let lowFps = false;
export const fxLowFps = () => lowFps;
export const preloadSkillArt = (skills: SkillDef[]) => { for (const k of skills) void loadSkillSheet(k.id); };
const tf = (t: string, opacity: number, offset?: number): Keyframe => ({ transform: t, opacity, ...(offset != null ? { offset } : {}) });
const ctf = (s: string, opacity: number, offset?: number) => tf(`translate(-50%,-50%) ${s}`, opacity, offset);
const all = (n: number, fn: (i: number) => Promise<unknown>) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

function sampleFps(ms: number) {
  let n = 0, activeMs = 0, prev = performance.now(), raf = 0; const t0 = prev;
  const f = () => {
    const now = performance.now(), dt = now - prev; prev = now;
    if (dt > 0 && dt < 100) { n++; activeMs += dt; }
    if (now - t0 < ms) raf = requestAnimationFrame(f);
    else if (n >= 10 && activeMs >= 300) { const fps = n / (activeMs / 1000); if (fps < SKILL.lowFps) lowFps = true; if (__TEST_HOOKS__) W_().__fxFps?.push(Math.round(fps)); }
  };
  raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
}

export async function playSkill(r: SkillRig, k: SkillDef, o: PlaySkillOpts): Promise<void> {
  const log: FxLogEntry | null = __TEST_HOOKS__ && W_().__zyTest ? { id: k.id, t0: performance.now(), t1: 0, mode: 'proc', anims: [], particles: 0, shake: false, blend: 'normal' } : null;
  const total = Math.min(k.durMs, o.maxMs ?? k.durMs), sr = r.stage.getBoundingClientRect(), hc = ptOf(r.hero, sr), mc = ptOf(r.monster, sr);
  const stageH = sr.height || 360, stageArea = log ? (r.stage.clientWidth * r.stage.clientHeight || 1) : 1, self = k.type === 'guard' || k.type === 'heal', tgt = self ? hc : mc, cleanup: HTMLElement[] = [];
  const fa = (el: HTMLElement, frames: Keyframe[], duration: number, delay = 0, name = el.className) => {
    if (log) log.anims.push({ el: name, frames, duration, delay, area: (el.offsetWidth * el.offsetHeight) / stageArea });
    return el.animate(frames, { duration, delay, easing: 'ease-in-out', fill: 'both' }).finished.catch(() => undefined);
  };
  const mk = (cls: string, text = '', css: Partial<CSSStyleDeclaration> = {}, track = true) => {
    const e = document.createElement('div'); e.className = cls; if (text) e.textContent = text;
    Object.assign(e.style, css); r.stage.appendChild(e); if (track) cleanup.push(e); return e;
  };
  const pop = (cls: string, text: string, x: number, y: number, frames: Keyframe[], dur: number, delay = 0, css: Partial<CSSStyleDeclaration> = {}) =>
    fa(mk(cls, text, { left: `${x}px`, top: `${y}px`, ...css }), frames, dur, delay, cls.split(' ')[0]);

  sfx(k.id, { kinder: !!o.kinder, fallback: SKILL_SFX[k.major] ?? 'skill_math' });
  if (o.kinder) r.stage.querySelectorAll('.skill-banner.kinder').forEach(e => e.remove());
  const ban = mk('skill-banner', '', {}, !o.kinder), ico = document.createElement('img'), nameB = document.createElement('b');
  ico.className = 'skill-ico'; ico.src = skillIconUrl(k.id); ico.alt = '';
  ico.addEventListener('error', () => { const fb = document.createElement('span'); fb.className = 'skill-ico'; fb.textContent = k.icon; ico.replaceWith(fb); }, { once: true });
  nameB.textContent = k.char; ban.append(ico, nameB, document.createTextNode(` · ${k.name}`));
  if (o.tag) { const tagEl = document.createElement('small'); tagEl.className = 'skill-tag'; tagEl.textContent = o.tag; ban.appendChild(tagEl); }
  ban.setAttribute('data-testid', 'skill-banner'); ban.dataset.skill = k.id;
  const rm = reducedMotion(), banP = fa(ban, [tf(`translate(-50%,${rm ? '0' : '-8px'})`, 0), tf('translate(-50%,0)', 1, 0.25), tf('translate(-50%,0)', 1, 0.75), tf(`translate(-50%,${rm ? '0' : '-4px'})`, 0)], rm ? 900 : 600, 0, 'skill-banner');
  let banTimer = 0, stopFx: (() => void) | undefined, aborted = false;
  if (o.kinder) {
    ban.classList.add('kinder'); ban.style.pointerEvents = 'auto'; banP.catch(() => {}); ban.getAnimations().forEach(a => a.cancel()); ban.style.opacity = '1';
    const gone = () => { clearTimeout(banTimer); ban.remove(); }; ban.addEventListener('pointerdown', gone); banTimer = window.setTimeout(gone, 4500);
  }
  const stopFps = sampleFps(total);
  o.onStop?.(() => { aborted = true; clearTimeout(banTimer); stopFx?.(); stopFps(); for (const e of [ban, ...cleanup]) { e.getAnimations?.().forEach(a => a.cancel()); e.remove(); } });
  try {
    if (rm) {
      if (log) log.mode = 'reduced';
      await Promise.all([banP, pop('skill-fx-icon', k.icon, tgt.x, tgt.y - tgt.h * 0.3, [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], Math.max(800, Math.min(total, 1000)))]);
      if (!aborted) o.onImpact?.(); return;
    }
    const sheet = (__TEST_HOOKS__ && W_().__zyNoArt) ? null : await Promise.race([loadSkillSheet(k.id), sleep(250).then(() => null)]) as Sheet | null;
    if (aborted) return;
    if (sheet) {
      const fit = sheet.meta.frame_count / sheet.meta.fps * 1000 > total ? { ...sheet, meta: { ...sheet.meta, fps: sheet.meta.frame_count / (total / 1000) } } : sheet;
      const m = fit.meta, blend = o.gentle ? 'normal' : m.blend === 'additive' ? 'plus-lighter' : m.blend === 'screen' ? 'screen' : 'normal';
      const x = self ? hc.x : (hc.x + mc.x) / 2, y = self ? hc.y : (hc.y + mc.y) / 2, scale = Math.min(1, (stageH * 0.75) / m.frame_height), peak = m.peak_frame ?? Math.floor(m.frame_count / 2);
      let hitDone = false;
      if (log) { log.mode = 'sheet'; log.blend = blend; log.anims.push({ el: 'fx-sprite', frames: [], duration: m.frame_count / m.fps * 1000, delay: 0, area: (m.frame_width * m.frame_height * scale * scale) / stageArea }); }
      await Promise.all([banP, Promise.race([playFx(r.stage, fit, x, y, scale, { blend, onStop: f => { stopFx = f; }, onFrame: i => { if (!aborted && !hitDone && i >= peak) { hitDone = true; o.onImpact?.(); } } }), sleep(total)])]);
      stopFx?.(); if (!aborted && !hitDone) o.onImpact?.(); return;
    }
    const budget = Math.max(4, Math.min(k.particles, SKILL.particleCap[k.seg] / (fxLowFps() ? 2 : 1))), body = Math.max(400, total - 250);
    const col = k.colors.length ? k.colors : ['#90CAF9'], gl = k.glyphs.length ? k.glyphs : [k.icon];
    const shapes: Preset['shapes'] = k.recipe === 'heal' ? ['dot', 'star'] : k.recipe === 'rain' ? ['petal', 'dot'] : ['dot', 'star', 'glyph'];
    let used = 0;
    const burst = (x: number, y: number, n: number, extra: Partial<Preset> = {}) => {
      if (aborted) return; const c = Math.min(n, budget - used); if (c <= 0) return;
      used += c; r.p.burst(x, y, { colors: col, shapes, glyphs: gl, count: c, speed: [40, 140], size: [6, 14], life: [0.4, 0.8], ...extra });
    };
    const fly = (n: number, from: Pt, to: Pt, dur: number, stagger: number, arc = 60) => all(n, i => {
      const dx = to.x - from.x, dy = (to.y - to.h * 0.2) - (from.y - from.h * 0.2);
      const fr = Array.from({ length: 11 }, (_, j) => { const t = j / 10; return tf(`translate(${dx * t}px,${dy * t - Math.sin(t * Math.PI) * (arc + i * 12)}px) translate(-50%,-50%) scale(${0.7 + 0.3 * Math.sin(t * Math.PI)})`, j === 0 || j === 10 ? 0 : 1); });
      return pop('skill-fx-glyph', i === 0 ? k.icon : gl[i % gl.length], from.x, from.y - from.h * 0.2, fr, dur, i * stagger, { color: col[i % col.length] }).then(() => burst(to.x, to.y - to.h * 0.2, Math.ceil(budget / Math.max(2, n))));
    });
    await sleep(150); if (aborted) return;
    if (k.recipe === 'projectile') await fly(Math.min(3, Math.max(1, gl.length)), hc, mc, Math.min(520, body * 0.6), Math.min(160, body * 0.15));
    else if (k.recipe === 'rise') await fly(Math.min(3, gl.length), hc, k.type === 'visual' ? mc : { ...hc, y: hc.y - hc.h * 0.6 }, body * 0.7, 140, 30);
    else if (k.recipe === 'rain') {
      const n = Math.min(5, Math.max(3, Math.floor(budget / 4)));
      await all(n, i => pop('skill-fx-glyph', i % 2 ? gl[i % gl.length] : k.icon, tgt.x + (i - n / 2) * 26, tgt.y - tgt.h * 0.9, [tf('translate(-50%,-60px)', 0), tf('translate(-50%,0)', 1, 0.4), tf(`translate(-50%,${tgt.h * 0.55}px) rotate(${i % 2 ? 20 : -20}deg)`, 1, 0.85), tf(`translate(-50%,${tgt.h * 0.6}px)`, 0)], body * 0.8, i * 90, { color: col[i % col.length] }));
      burst(tgt.x, tgt.y, budget, { gravity: 120, speed: [20, 80] });
    } else if (k.recipe === 'slash') for (let i = 0, n = k.effect === 'A2H' ? 2 : 1; i < n && !aborted; i++) {
      const rot = `rotate(${i ? 35 : -35}deg)`;
      await pop('skill-fx-slash', '', mc.x, mc.y - mc.h * 0.15, [ctf(`${rot} scaleX(0)`, 0), ctf(`${rot} scaleX(1)`, 0.9, 0.5), ctf(`${rot} scaleX(1.1)`, 0)], Math.min(420, body / 2), 0, { background: `linear-gradient(90deg,transparent,${col[0]},transparent)` });
      burst(mc.x, mc.y - mc.h * 0.15, Math.ceil(budget / n), { shapes: ['spark', 'dot'] });
    } else if (k.recipe === 'ring') {
      await all(2, i => pop('skill-fx-ring', '', hc.x, hc.y - hc.h * 0.2, [ctf('scale(.2)', 0.9), tf(`translate(calc(-50% + ${mc.x - hc.x}px),calc(-50% + ${(mc.y - hc.y) * 0.8}px)) scale(1.4)`, 0)], Math.min(600, body * 0.7), i * 220, { borderColor: col[i % col.length] }));
      burst(mc.x, mc.y - mc.h * 0.2, budget);
    } else if (k.recipe === 'shield') {
      const el = mk('skill-fx-shield', '', { left: `${hc.x}px`, top: `${hc.y}px`, borderColor: col[0], color: col[0] }), sp = document.createElement('span');
      sp.textContent = gl.slice(0, 3).join(' '); el.appendChild(sp);
      await fa(el, [ctf('scale(.8)', 0), ctf('scale(1)', 0.85, 0.45), ctf('scale(1)', 0.85, 0.7), ctf('scale(1.02)', 0)], Math.max(800, body), 0, 'skill-fx-shield');
    } else if (k.recipe === 'heal') {
      const n = Math.min(8, budget), R = Math.max(hc.w, 80) * 0.8;
      await all(n, i => { const a = (i / n) * Math.PI * 2; return pop('skill-fx-dot', '', hc.x, hc.y, [tf(`translate(${Math.cos(a) * R}px,${Math.sin(a) * R}px) translate(-50%,-50%)`, 0), tf(`translate(${Math.cos(a) * R * 0.6}px,${Math.sin(a) * R * 0.6}px) translate(-50%,-50%)`, 0.9, 0.45), ctf('scale(.4)', 0)], Math.max(700, body * 0.85), i * 30, { background: col[i % col.length] }); });
    } else if (k.recipe === 'control') await pop('skill-fx-sign', gl[0] && gl[0].length <= 6 ? gl[0] : k.icon, mc.x, mc.y - mc.h * 0.6, [ctf('scale(.3)', 0), ctf('scale(1.15)', 1, 0.35), ctf('scale(1)', 1, 0.75), tf('translate(-50%,-60%) scale(1)', 0)], Math.max(700, body * 0.85));
    else { await pop('skill-fx-glyph big', k.icon, tgt.x, tgt.y - tgt.h * 0.25, [ctf('scale(.4)', 0), ctf('scale(1.1)', 1, 0.5), tf('translate(-50%,-55%) scale(1)', 0)], Math.max(600, body * 0.8)); burst(tgt.x, tgt.y - tgt.h * 0.25, budget); }
    if (log) log.particles = used; if (!aborted) o.onImpact?.(); await banP;
  } finally {
    stopFx?.(); stopFps(); cleanup.forEach(e => e.remove());
    if (log) { log.t1 = performance.now(); (W_().__fxLog ??= []).push(log); }
  }
}
