/* 美术序列帧：按战斗懒加载；无帧回调时走合成器 WAAPI steps(1,end) 零主线程重算 */
import { reducedMotion } from './motion';
export interface SheetMeta { image: string; blend?: string; duration_s?: number; skill_id?: string; name?: string; frame_width: number; frame_height: number; frame_count: number; columns: number; rows: number; fps: number; loop: boolean; anchor: { x: number; y: number }; hit_frame?: number; peak_frame?: number }
export interface Sheet { meta: SheetMeta; url: string }
export type CharAnims = Record<'idle' | 'attack' | 'hit', Sheet>; export type MonAnims = Record<'idle' | 'attack' | 'hit' | 'defeat', Sheet>;
const B = () => import.meta.env.BASE_URL, cache = new Map<string, Promise<Sheet | null>>(), fc = new WeakMap<Sheet, Map<string, { f: string[]; kf: Keyframe[] }>>();
function framesOf(s: Sheet, bw: number, bh: number) {
  let by = fc.get(s); if (!by) fc.set(s, (by = new Map()));
  const k = `${bw}:${bh}`, hit = by.get(k); if (hit) return hit;
  const m = s.meta, f = Array.from({ length: m.frame_count }, (_, i) => `translate3d(${-(i % m.columns) * bw}px,${-Math.floor(i / m.columns) * bh}px,0)`);
  return by.set(k, { f, kf: [...f.map(transform => ({ transform })), { transform: f[m.loop ? 0 : f.length - 1] ?? '' }] }).get(k)!;
}
function load(dir: string, name: string): Promise<Sheet | null> {
  const k = `${dir}/${name}`;
  return cache.get(k) ?? cache.set(k, fetch(`${B()}${k}.json`).then(async r => { if (!r.ok) { cache.delete(k); return null; } const meta = await r.json() as SheetMeta, url = `${B()}${dir}/${meta.image}`; await new Promise<void>((ok, bad) => Object.assign(new Image(), { onload: () => ok(), onerror: bad, src: url })); return { meta, url }; }).catch(() => { cache.delete(k); return null; })).get(k)!;
}
const loadSet = async <K extends string>(dir: string, names: Record<K, string>) => { const ks = Object.keys(names) as K[], rs = await Promise.all(ks.map(k => load(dir, names[k]))); return rs.every(Boolean) ? Object.fromEntries(ks.map((k, i) => [k, rs[i]!])) as Record<K, Sheet> : null; };
export const ANIM_DIR: Record<string, string> = { suansuan: 'pup_math_suansuan', momo: 'pup_chinese_momo', abei: 'pup_english_abei', shishi: 'pup_poetry_shishi', beibei: 'pup_chem_beibei', asuan: 'hs_math_asuan', xiaomo: 'hs_chinese_xiaomo', lexi: 'hs_english_lexi', xiaobai: 'hs_poetry_xiaobai', bola: 'hs_alchemist_bola' };
export const SUBJECT_FX: Record<string, string> = { 数学: 'math_number_storm', 语文: 'chinese_ink_stroke', 英语: 'english_letter_missile', 诗词: 'poetry_moon_scroll', 化学: 'chem_alchemy_blast' };
export const FX_NAMES = [...Object.values(SUBJECT_FX), 'hs_energy_beam', 'hit_spark_light', 'hit_spark_crit', 'heal_star'];
export const loadCharAnims = (id: string) => ANIM_DIR[id] ? loadSet('anim/' + ANIM_DIR[id], { idle: 'idle', attack: 'attack', hit: 'hit' }) : Promise.resolve(null), loadMonsterAnims = (dir: string, names: Record<keyof MonAnims, string>) => loadSet(dir, names), loadFx = (n: string) => load('fx/' + n, n), loadSkillSheet = (id: string) => load('fx/skills', id);
export async function prefetchAll(onP?: (d: number, t: number) => void, kinds: ('pup' | 'hs')[] = ['pup', 'hs']) {
  const jobs = [...Object.keys(ANIM_DIR).filter(id => kinds.some(k => ANIM_DIR[id].startsWith(k + '_'))).map(id => () => loadCharAnims(id)), ...FX_NAMES.map(n => () => loadFx(n))];
  let d = 0; for (const j of jobs) { await j(); onP?.(++d, jobs.length); }
}
export class SheetPlayer {
  box = Object.assign(document.createElement('div'), { className: 'sheet-box' }); img = Object.assign(document.createElement('img'), { alt: '', draggable: false }); scale: number;
  private cur: Sheet | null = null; private curUrl = ''; private frames: string[] = []; private flipped: boolean; private sk = ''; private f = 0; private t0 = 0; private nextAt = 0; private stepMs = 100; private raf = 0; private wa: Animation | null = null; private hold = 0; private holdStart = 0; private playId = 0; private onFrame?: (i: number) => void; private resolve?: (ok: boolean) => void;
  get running() { return this.raf !== 0 || this.wa !== null; }
  constructor(scale: number, flip = false) { this.scale = scale; this.flipped = flip; this.box.appendChild(this.img); }
  private done(ok: boolean) { const r = this.resolve; this.resolve = undefined; r?.(ok); }
  private stopActive() { if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; } if (this.wa) { try { this.wa.cancel(); } catch { /* */ } this.wa = null; } }
  play(s: Sheet, onFrame?: (i: number) => void): Promise<boolean> {
    this.stopActive(); const id = ++this.playId; this.done(false); this.cur = s; this.f = -1; this.onFrame = onFrame; this.t0 = performance.now(); this.hold = 0;
    const m = s.meta, bw = m.frame_width * this.scale, bh = m.frame_height * this.scale, iw = m.columns * bw, ih = m.rows * bh, { f, kf } = framesOf(s, bw, bh), sk = `${bw}:${bh}:${iw}:${ih}`;
    this.stepMs = 1000 / Math.max(1, m.fps); this.nextAt = this.t0 + this.stepMs; this.frames = f;
    if (this.curUrl !== s.url) { this.curUrl = s.url; this.img.src = s.url; }
    if (sk !== this.sk) { this.sk = sk; Object.assign(this.box.style, { width: `${bw}px`, height: `${bh}px`, ...(this.flipped ? { transform: 'scaleX(-1)' } : {}) }); Object.assign(this.img.style, { width: `${iw}px`, height: `${ih}px` }); }
    const p = new Promise<boolean>(r => { this.resolve = r; }), rm = m.loop && reducedMotion();
    if (!onFrame && !rm && m.frame_count > 1 && typeof this.img.animate === 'function') {
      this.wa = this.img.animate(kf, { duration: m.frame_count * this.stepMs, easing: 'steps(1, end)', iterations: m.loop ? Infinity : 1, fill: 'forwards' });
      if (!m.loop) void this.wa.finished.then(() => { if (this.playId === id) { this.wa = null; this.done(true); } }, () => {}); return p;
    }
    this.draw(0, id); if (this.playId === id && !rm) this.raf = requestAnimationFrame(this.tick); return p;
  }
  freeze(ms: number) { this.hold = ms; this.holdStart = performance.now(); }
  private draw(i: number, id = this.playId) { if (this.cur && i !== this.f && id === this.playId) { this.f = i; this.img.style.transform = this.frames[i] ?? ''; this.onFrame?.(i); } }
  private tick = (t: number) => {
    this.raf = 0; const s = this.cur; if (!s) return; const id = this.playId;
    if (this.hold) { if (t - this.holdStart < this.hold) { this.raf = requestAnimationFrame(this.tick); return; } this.t0 += this.hold; this.nextAt += this.hold; this.hold = 0; }
    if (t < this.nextAt) { this.raf = requestAnimationFrame(this.tick); return; }
    const m = s.meta; let i = Math.max(0, Math.floor((t - this.t0) / this.stepMs)); this.nextAt = this.t0 + (i + 1) * this.stepMs;
    if (m.loop) { if (reducedMotion()) { this.draw(0, id); return; } i %= m.frame_count; }
    else { for (let j = this.f + 1, cap = Math.min(i, m.frame_count); j < cap; j++) { this.draw(j, id); if (this.playId !== id) return; } if (i >= m.frame_count) { this.done(true); return; } }
    this.draw(i, id); if (this.playId === id) this.raf = requestAnimationFrame(this.tick);
  };
  stop() { this.playId++; this.stopActive(); this.done(false); this.cur = null; }
}
export function playFx(layer: HTMLElement, s: Sheet, x: number, y: number, scale = 1, opts: { onFrame?: (i: number) => void; stretchX?: number; blend?: string; onStop?: (stop: () => void) => void } = {}) {
  const p = new SheetPlayer(scale), m = s.meta, ax = m.anchor.x * scale, ay = m.anchor.y * scale; p.box.classList.add('fx-sprite');
  Object.assign(p.box.style, { left: `${x - ax}px`, top: `${y - ay}px`, transformOrigin: `${ax}px ${ay}px`, ...(opts.blend ? { mixBlendMode: opts.blend } : {}), ...(opts.stretchX ? { transform: `scaleX(${opts.stretchX})` } : {}) });
  let stopped = false; const stop = () => { stopped = true; p.stop(); p.box.remove(); }; opts.onStop?.(stop); const done = p.play(s, opts.onFrame); if (!stopped) layer.appendChild(p.box); return done.then(stop);
}
