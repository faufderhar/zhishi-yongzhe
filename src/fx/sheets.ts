/* 美术序列帧：按战斗懒加载；预计算帧位移 + 跳帧节流，播完自然停止 rAF */
import { reducedMotion } from './motion';
export interface SheetMeta { image: string; blend?: string; duration_s?: number; skill_id?: string; name?: string; frame_width: number; frame_height: number; frame_count: number; columns: number; rows: number; fps: number; loop: boolean; anchor: { x: number; y: number }; hit_frame?: number; peak_frame?: number }
export interface Sheet { meta: SheetMeta; url: string }
const B = () => import.meta.env.BASE_URL, cache = new Map<string, Promise<Sheet | null>>();
function load(dir: string, name: string): Promise<Sheet | null> {
  const k = dir + '/' + name;
  return cache.get(k) ?? cache.set(k, (async () => {
    try {
      const r = await fetch(`${B()}${dir}/${name}.json`); if (!r.ok) { cache.delete(k); return null; }
      const meta = await r.json() as SheetMeta, url = `${B()}${dir}/${meta.image}`;
      await new Promise<void>((ok, bad) => { const i = new Image(); i.onload = () => ok(); i.onerror = bad; i.src = url; });
      return { meta, url };
    } catch { cache.delete(k); return null; }
  })()).get(k)!;
}
async function loadSet<K extends string>(dir: string, names: Record<K, string>): Promise<Record<K, Sheet> | null> {
  const ks = Object.keys(names) as K[], rs = await Promise.all(ks.map(k => load(dir, names[k])));
  return rs.every(Boolean) ? Object.fromEntries(ks.map((k, i) => [k, rs[i]!])) as Record<K, Sheet> : null;
}
export const ANIM_DIR: Record<string, string> = {
  suansuan: 'pup_math_suansuan', momo: 'pup_chinese_momo', abei: 'pup_english_abei', shishi: 'pup_poetry_shishi', beibei: 'pup_chem_beibei',
  asuan: 'hs_math_asuan', xiaomo: 'hs_chinese_xiaomo', lexi: 'hs_english_lexi', xiaobai: 'hs_poetry_xiaobai', bola: 'hs_alchemist_bola',
};
export const SUBJECT_FX: Record<string, string> = { 数学: 'math_number_storm', 语文: 'chinese_ink_stroke', 英语: 'english_letter_missile', 诗词: 'poetry_moon_scroll', 化学: 'chem_alchemy_blast' };
export const FX_NAMES = [...Object.values(SUBJECT_FX), 'hs_energy_beam', 'hit_spark_light', 'hit_spark_crit', 'heal_star'];
export type CharAnims = Record<'idle' | 'attack' | 'hit', Sheet>;
export type MonAnims = Record<'idle' | 'attack' | 'hit' | 'defeat', Sheet>;
export const loadCharAnims = (id: string) => ANIM_DIR[id] ? loadSet('anim/' + ANIM_DIR[id], { idle: 'idle', attack: 'attack', hit: 'hit' }) : Promise.resolve(null);
export const loadMonsterAnims = (dir: string, names: Record<keyof MonAnims, string>) => loadSet(dir, names);
export const loadFx = (name: string) => load('fx/' + name, name);
export const loadSkillSheet = (id: string) => load('fx/skills', id);
export async function prefetchAll(onP?: (d: number, t: number) => void, kinds: ('pup' | 'hs')[] = ['pup', 'hs']) {
  const jobs = [...Object.keys(ANIM_DIR).filter(id => kinds.some(k => ANIM_DIR[id].startsWith(k + '_'))).map(id => () => loadCharAnims(id)), ...FX_NAMES.map(n => () => loadFx(n))];
  let d = 0; for (const j of jobs) { await j(); onP?.(++d, jobs.length); }
}

export class SheetPlayer {
  box = document.createElement('div'); img = document.createElement('img'); scale: number;
  private cur: Sheet | null = null; private curUrl = ''; private frames: string[] = []; private flipped: boolean;
  private f = 0; private t0 = 0; private nextAt = 0; private stepMs = 100; private raf = 0; private hold = 0; private holdStart = 0; private playId = 0; private boxW = -1; private boxH = -1;
  private onFrame?: (i: number) => void; private resolve?: (ok: boolean) => void;
  get running() { return this.raf !== 0; }
  constructor(scale: number, flip = false) { this.scale = scale; this.flipped = flip; this.box.className = 'sheet-box'; this.img.alt = ''; this.img.draggable = false; this.box.appendChild(this.img); }
  private done(ok: boolean) { const r = this.resolve; this.resolve = undefined; r?.(ok); }
  play(s: Sheet, onFrame?: (i: number) => void): Promise<boolean> {
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    const id = ++this.playId; this.done(false); this.cur = s; this.f = -1; this.onFrame = onFrame; this.t0 = performance.now(); this.hold = 0;
    const m = s.meta, bw = m.frame_width * this.scale, bh = m.frame_height * this.scale;
    this.stepMs = 1000 / Math.max(1, m.fps); this.nextAt = this.t0 + this.stepMs;
    this.frames = Array.from({ length: m.frame_count }, (_, i) => `translate3d(${-(i % m.columns) * bw}px,${-Math.floor(i / m.columns) * bh}px,0)`);
    if (this.curUrl !== s.url) { this.curUrl = s.url; this.img.src = s.url; }
    if (bw !== this.boxW || bh !== this.boxH) {
      this.boxW = bw; this.boxH = bh;
      Object.assign(this.box.style, { width: `${bw}px`, height: `${bh}px`, transform: this.flipped ? 'scaleX(-1)' : '' });
      Object.assign(this.img.style, { width: `${m.columns * bw}px`, height: `${m.rows * bh}px` });
    }
    const p = new Promise<boolean>(r => { this.resolve = r; }); this.draw(0, id);
    if (this.playId === id && !(m.loop && reducedMotion())) this.raf = requestAnimationFrame(this.tick);
    return p;
  }
  freeze(ms: number) { this.hold = ms; this.holdStart = performance.now(); }
  private draw(i: number, id = this.playId) { if (this.cur && i !== this.f && id === this.playId) { this.f = i; this.img.style.transform = this.frames[i] ?? ''; this.onFrame?.(i); } }
  private tick = (t: number) => {
    this.raf = 0; const s = this.cur; if (!s) return;
    const id = this.playId;
    if (this.hold) { if (t - this.holdStart < this.hold) { this.raf = requestAnimationFrame(this.tick); return; } this.t0 += this.hold; this.nextAt += this.hold; this.hold = 0; }
    if (t < this.nextAt) { this.raf = requestAnimationFrame(this.tick); return; }
    const m = s.meta; let i = Math.max(0, Math.floor((t - this.t0) / this.stepMs)); this.nextAt = this.t0 + (i + 1) * this.stepMs;
    if (m.loop) { if (reducedMotion()) { this.draw(0, id); return; } i %= m.frame_count; }
    else {
      for (let j = this.f + 1, cap = Math.min(i, m.frame_count); j < cap; j++) { this.draw(j, id); if (this.playId !== id) return; }
      if (i >= m.frame_count) { this.done(true); return; }
    }
    this.draw(i, id); if (this.playId === id) this.raf = requestAnimationFrame(this.tick);
  };
  stop() { this.playId++; cancelAnimationFrame(this.raf); this.raf = 0; this.done(false); this.cur = null; }
}

export function playFx(layer: HTMLElement, s: Sheet, x: number, y: number, scale = 1, opts: { onFrame?: (i: number) => void; stretchX?: number; blend?: string; onStop?: (stop: () => void) => void } = {}) {
  const p = new SheetPlayer(scale), m = s.meta; p.box.classList.add('fx-sprite');
  if (opts.blend) p.box.style.mixBlendMode = opts.blend;
  Object.assign(p.box.style, { left: `${x - m.anchor.x * scale}px`, top: `${y - m.anchor.y * scale}px`, transformOrigin: `${m.anchor.x * scale}px ${m.anchor.y * scale}px` });
  layer.appendChild(p.box);
  const stop = () => { p.stop(); p.box.remove(); }; opts.onStop?.(stop);
  const done = p.play(s, opts.onFrame); if (opts.stretchX) p.box.style.transform = `scaleX(${opts.stretchX})`;
  return done.then(stop);
}
