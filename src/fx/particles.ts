/* 轻量 Canvas 粒子层：定长复用对象池（零帧内分配）、最多 160 粒子、空闲自动停 rAF、DPR 上限 2 */
import { reducedMotion } from './motion';
type Shape = 'dot' | 'star' | 'square' | 'glyph' | 'petal' | 'ring' | 'bubble' | 'spark' | 'heart' | 'ink' | 'shard' | 'bolt';
const SID: Record<Shape, number> = { dot: 0, ring: 1, bubble: 2, square: 3, spark: 4, petal: 5, ink: 6, star: 7, heart: 8, shard: 9, bolt: 10, glyph: 11 };
export interface Preset { colors: string[]; shapes: Shape[]; glyphs?: string[]; count: number; speed: [number, number]; size: [number, number]; life: [number, number]; gravity?: number; spread?: number; grow?: number; glow?: string }
class P { x = 0; y = 0; vx = 0; vy = 0; life = 0; inv = 1; size = 0; rot = 0; vr = 0; g = 0; grow = 0; sid = 0; col = ''; txt = '✦'; }
const MAX = 160, TWO_PI = 6.283185307179586, FONTS = Array.from({ length: 64 }, (_, i) => `bold ${i}px system-ui, sans-serif`);
const FREE: P[][] = [], PR_SID = new WeakMap<Preset, Uint8Array>();
const sidsOf = (pr: Preset) => { let a = PR_SID.get(pr); if (!a) { a = Uint8Array.from(pr.shapes, s => SID[s]); PR_SID.set(pr, a); } return a; };

function drawExtra(c: CanvasRenderingContext2D, sh: number, s: number, col: string) {
  if (sh === 10) { c.strokeStyle = col; c.lineWidth = s * 0.25 > 2 ? s * 0.25 : 2; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(-s * 0.35, -s * 0.6); c.lineTo(s * 0.15, -s * 0.1); c.lineTo(-s * 0.15, s * 0.1); c.lineTo(s * 0.35, s * 0.6); c.stroke(); c.lineCap = 'butt'; return; }
  c.fillStyle = col; const r = s * 0.5;
  if (sh === 5) { c.beginPath(); c.ellipse(0, 0, r, s * 0.2, 0, 0, TWO_PI); c.fill(); }
  else if (sh === 6) { c.beginPath(); c.ellipse(0, 0, r, s / 3, 0, 0, TWO_PI); c.fill(); c.beginPath(); c.arc(r, s * 0.25, s / 6, 0, TWO_PI); c.fill(); }
  else { c.beginPath(); c.moveTo(0, r * 0.6); c.bezierCurveTo(-r * 1.2, -r * 0.2, -r * 0.5, -r * 1.1, 0, -r * 0.4); c.bezierCurveTo(r * 0.5, -r * 1.1, r * 1.2, -r * 0.2, 0, r * 0.6); c.fill(); }
}

export class ParticleLayer {
  private ctx: CanvasRenderingContext2D | null; private canvas: HTMLCanvasElement;
  private ps: P[] = FREE.pop() ?? []; private n = 0; private trails: { at: number; x: number; y: number; pr: Preset }[] = [];
  private destroyed = false; private raf = 0; private last = 0; private dpr = 1;
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.resize(); }
  resize() {
    const r = this.canvas.getBoundingClientRect(); this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * this.dpr)), h = Math.max(1, Math.round(r.height * this.dpr));
    if (this.canvas.width !== w) this.canvas.width = w; if (this.canvas.height !== h) this.canvas.height = h;
  }
  private slot() { const i = this.n++; return i < this.ps.length ? this.ps[i] : (this.ps[i] = new P()); }
  burst(x: number, y: number, pr: Preset, dir?: number) {
    if (!this.ctx || this.destroyed) return;
    const end = Math.min(MAX, this.n + (reducedMotion() ? Math.min(6, pr.count) : pr.count));
    if (this.n >= end) return;
    const sids = sidsOf(pr), sl = sids.length, cols = pr.colors, cl = cols.length, gl = pr.glyphs ?? ['✦'];
    const [sp0, sp1] = pr.speed, [sz0, sz1] = pr.size, [l0, l1] = pr.life, spread = pr.spread ?? 0.6, g = pr.gravity ?? 0, grow = pr.grow ?? 0;
    while (this.n < end) {
      const a = dir === undefined ? Math.random() * TWO_PI : dir + (Math.random() * 2 - 1) * spread;
      const sp = sp0 + Math.random() * (sp1 - sp0), life = l0 + Math.random() * (l1 - l0), sh = sl === 1 ? sids[0] : sids[(Math.random() * sl) | 0], p = this.slot();
      p.x = x; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.life = life; p.inv = 1 / life;
      p.size = sz0 + Math.random() * (sz1 - sz0); p.rot = Math.random() * 6.28; p.vr = Math.random() * 12 - 6;
      p.g = g; p.grow = grow; p.sid = sh; p.col = cl === 1 ? cols[0] : cols[(Math.random() * cl) | 0];
      if (sh === 11) p.txt = gl[(Math.random() * gl.length) | 0];
    }
    this.start();
  }
  ring(x: number, y: number, color: string, size0 = 16, grow = 220, life = 0.35) {
    if (!this.ctx || this.destroyed || reducedMotion() || this.n >= MAX) return;
    const p = this.slot(); p.x = x; p.y = y; p.vx = p.vy = p.rot = p.vr = p.g = 0; p.life = life; p.inv = 1 / life; p.size = size0; p.grow = grow; p.sid = 1; p.col = color; this.start();
  }
  trail(ax: number, ay: number, bx: number, by: number, pr: Preset, ms = 320) {
    if (this.destroyed) return ms;
    const steps = reducedMotion() ? 1 : 8, t0 = performance.now(), tpr: Preset = { ...pr, count: Math.ceil(pr.count / 5), speed: [10, 60], life: [0.25, 0.45] };
    for (let i = 0; i < steps; i++) { const k = i / steps; this.trails.push({ at: t0 + (ms / steps) * i, x: ax + (bx - ax) * k, y: ay + (by - ay) * k - Math.sin(k * Math.PI) * 40, pr: tpr }); }
    this.start(); return ms;
  }
  clear() { this.trails.length = 0; this.n = 0; }
  private start() { if (!this.raf && !this.destroyed) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private tick = (t: number) => {
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000)); this.last = t;
    if (this.trails.length) { let tw = 0; for (let i = 0; i < this.trails.length; i++) { const tr = this.trails[i]; if (t >= tr.at) this.burst(tr.x, tr.y, tr.pr); else this.trails[tw++] = tr; } this.trails.length = tw; }
    const drag = Math.pow(0.985, dt * 60), c = this.ctx!, d = this.dpr, ps = this.ps;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height); c.setTransform(d, 0, 0, d, 0, 0);
    let n = this.n, lf = '', ls = '', lfont = '', lw = -1, la = 1, dirty = false, gReady = false;
    for (let i = n - 1; i >= 0; i--) {
      const p = ps[i], li = p.life - dt;
      if (li <= 0) { const last = --n; if (i < last) { ps[i] = ps[last]; ps[last] = p; } continue; }
      p.life = li; const vy = p.vy + p.g * dt, px = (p.x += p.vx * dt), py = (p.y += vy * dt);
      p.vx *= drag; p.vy = vy * drag; const rot = (p.rot += p.vr * dt), s = (p.size += p.grow * dt);
      const a0 = li * p.inv * 1.6, al = a0 < 1 ? a0 : 1, sh = p.sid, col = p.col;
      if (al !== la) { c.globalAlpha = al; la = al; }
      if (sh <= 2) {
        if (dirty) { c.setTransform(d, 0, 0, d, 0, 0); dirty = false; }
        if (sh === 0) { if (col !== lf) { c.fillStyle = col; lf = col; } c.translate(px, py); c.beginPath(); c.arc(0, 0, s * 0.5, 0, TWO_PI); c.fill(); c.translate(-px, -py); }
        else if (sh === 1) { if (col !== ls) { c.strokeStyle = col; ls = col; } if (lw !== 3) { c.lineWidth = 3; lw = 3; } c.beginPath(); c.arc(px, py, s, 0, TWO_PI); c.stroke(); }
        else { if (col !== ls) { c.strokeStyle = col; ls = col; } if (col !== lf) { c.fillStyle = col; lf = col; } if (lw !== 2) { c.lineWidth = 2; lw = 2; } c.globalAlpha = al * 0.9; c.beginPath(); c.arc(px, py, s * 0.5, 0, TWO_PI); c.stroke(); c.globalAlpha = al * 0.36; c.fill(); la = al * 0.36; }
      } else {
        c.setTransform(d, 0, 0, d, px * d, py * d); c.rotate(sh === 11 ? rot * 0.2 : rot); dirty = true;
        if (sh === 4) { if (col !== ls) { c.strokeStyle = col; ls = col; } const w = s * 0.2 > 1.5 ? s * 0.2 : 1.5; if (w !== lw) { c.lineWidth = w; lw = w; } c.beginPath(); c.moveTo(-s, 0); c.lineTo(s, 0); c.stroke(); }
        else if (sh === 3 || sh === 7 || sh === 9 || sh === 11) {
          if (col !== lf) { c.fillStyle = col; lf = col; }
          if (sh === 3) c.fillRect(-s * 0.5, -s * 0.5, s, s);
          else if (sh === 7) { const r = s * 0.5; c.beginPath(); c.moveTo(0, -r); c.lineTo(0.2645 * r, -0.3641 * r); c.lineTo(0.9511 * r, -0.309 * r); c.lineTo(0.428 * r, 0.1391 * r); c.lineTo(0.5878 * r, 0.809 * r); c.lineTo(0, 0.45 * r); c.lineTo(-0.5878 * r, 0.809 * r); c.lineTo(-0.428 * r, 0.1391 * r); c.lineTo(-0.9511 * r, -0.309 * r); c.lineTo(-0.2645 * r, -0.3641 * r); c.closePath(); c.fill(); }
          else if (sh === 9) { c.beginPath(); c.moveTo(0, -s * 0.7); c.lineTo(s * 0.38, 0); c.lineTo(0, s * 0.7); c.lineTo(-s * 0.38, 0); c.closePath(); c.fill(); }
          else { if (!gReady) { c.textAlign = 'center'; c.textBaseline = 'middle'; gReady = true; } const fk = (s + 0.5) | 0, fnt = fk < 64 ? FONTS[fk] : `bold ${fk}px system-ui, sans-serif`; if (fnt !== lfont) { c.font = fnt; lfont = fnt; } c.fillText(p.txt, 0, 0); }
        } else { drawExtra(c, sh, s, col); lf = ls = ''; lw = -1; }
      }
    }
    this.n = n; c.globalAlpha = 1;
    if (n || this.trails.length) this.raf = requestAnimationFrame(this.tick);
    else { this.raf = 0; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height); }
  };
  destroy() {
    this.destroyed = true; this.clear(); cancelAnimationFrame(this.raf); this.raf = 0;
    if (FREE.length < 4 && this.ps.length) { FREE.push(this.ps); this.ps = []; }
    if (this.ctx) { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); }
  }
}
