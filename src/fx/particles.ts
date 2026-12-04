/* 轻量 Canvas 粒子层：预分配定长池（零帧内分配）+ 同态路径合批（零逐粒子 setTransform/rotate）、上限 160 */
import { reducedMotion } from './motion';
type Shape = 'dot' | 'star' | 'square' | 'glyph' | 'petal' | 'ring' | 'bubble' | 'spark' | 'heart' | 'ink' | 'shard' | 'bolt';
const SID: Record<Shape, number> = { dot: 0, ring: 1, bubble: 2, square: 3, spark: 4, petal: 5, ink: 6, star: 7, heart: 8, shard: 9, bolt: 10, glyph: 11 };
export interface Preset { colors: string[]; shapes: Shape[]; glyphs?: string[]; count: number; speed: [number, number]; size: [number, number]; life: [number, number]; gravity?: number; spread?: number; grow?: number; glow?: string }
class P { x = 0; y = 0; vx = 0; vy = 0; li = 0; inv = 1; sz = 0; rot = 0; vr = 0; g = 0; gr = 0; sid = 0; col = ''; txt = '✦'; }
const MAX = 160, TWO_PI = 6.283185307179586, FREE: P[][] = [], PR_SID = new WeakMap<Preset, Uint8Array>(), sidsOf = (pr: Preset) => PR_SID.get(pr) ?? PR_SID.set(pr, Uint8Array.from(pr.shapes, s => SID[s])).get(pr)!;
function drawExtra(c: CanvasRenderingContext2D, d: number, sh: number, px: number, py: number, s: number, rot: number, col: string) {
  c.setTransform(d, 0, 0, d, px * d, py * d); c.rotate(rot);
  if (sh === 10) { c.strokeStyle = col; c.lineWidth = s * 0.25 > 2 ? s * 0.25 : 2; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(-s * 0.35, -s * 0.6); c.lineTo(s * 0.15, -s * 0.1); c.lineTo(-s * 0.15, s * 0.1); c.lineTo(s * 0.35, s * 0.6); c.stroke(); c.lineCap = 'butt'; }
  else { c.fillStyle = col; const r = s * 0.5; c.beginPath(); if (sh === 5) c.ellipse(0, 0, r, s * 0.2, 0, 0, TWO_PI); else if (sh === 6) { c.ellipse(0, 0, r, s / 3, 0, 0, TWO_PI); c.fill(); c.beginPath(); c.arc(r, s * 0.25, s / 6, 0, TWO_PI); } else { c.moveTo(0, r * 0.6); c.bezierCurveTo(-r * 1.2, -r * 0.2, -r * 0.5, -r * 1.1, 0, -r * 0.4); c.bezierCurveTo(r * 0.5, -r * 1.1, r * 1.2, -r * 0.2, 0, r * 0.6); } c.fill(); }
  c.setTransform(d, 0, 0, d, 0, 0);
}
export class ParticleLayer {
  private ctx: CanvasRenderingContext2D | null; private canvas: HTMLCanvasElement; private ps: P[] = FREE.pop() ?? Array.from({ length: MAX }, () => new P());
  private n = 0; private trails: { at: number; x: number; y: number; pr: Preset }[] = []; private destroyed = false; private raf = 0; private last = 0; private dpr = 1; private cw = 1; private ch = 1;
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.resize(); }
  resize() { const r = this.canvas.getBoundingClientRect(); this.dpr = Math.min(2, window.devicePixelRatio || 1); const w = Math.max(1, Math.round(r.width * this.dpr)), h = Math.max(1, Math.round(r.height * this.dpr)); if (this.canvas.width !== w) this.canvas.width = w; if (this.canvas.height !== h) this.canvas.height = h; this.cw = w / this.dpr; this.ch = h / this.dpr; }
  burst(x: number, y: number, pr: Preset, dir?: number) {
    if (!this.ctx || this.destroyed) return;
    const start = this.n, end = Math.min(MAX, start + (reducedMotion() ? Math.min(6, pr.count) : pr.count)), total = end - start; if (total <= 0) return;
    const sids = sidsOf(pr), sl = sids.length, cols = pr.colors, cl = cols.length, gl = pr.glyphs ?? ['✦'], ps = this.ps, [sp0, sp1] = pr.speed, [sz0, sz1] = pr.size, [l0, l1] = pr.life, spread = pr.spread ?? 0.6, gv = pr.gravity ?? 0, gr = pr.grow ?? 0;
    for (let k = 0; k < total; k++) {
      const p = ps[start + k], a = dir === undefined ? Math.random() * TWO_PI : dir + (Math.random() * 2 - 1) * spread, ca = Math.cos(a), sa = Math.sin(a), sp = sp0 + Math.random() * (sp1 - sp0), life = l0 + Math.random() * (l1 - l0), sh = sl === 1 ? sids[0] : sids[((k * sl) / total) | 0], ex = sh === 5 || sh === 6 || sh === 8 || sh === 10;
      p.x = x; p.y = y; p.vx = ca * sp; p.vy = sa * sp; p.li = life; p.inv = 1.6 / life; p.sz = sz0 + Math.random() * (sz1 - sz0);
      p.rot = sh === 3 ? 0.4 + 0.6 * Math.abs(ca) : ex ? a : ca; p.vr = ex ? Math.random() * 12 - 6 : sa; p.g = gv; p.gr = gr; p.sid = sh; p.col = cl === 1 ? cols[0] : cols[(((k * sl * cl) / total) | 0) % cl]; if (sh === 11) p.txt = gl[(Math.random() * gl.length) | 0];
    }
    this.n = end; this.start();
  }
  ring(x: number, y: number, color: string, size0 = 16, grow = 220, life = 0.35) { if (this.ctx && !this.destroyed && !reducedMotion() && this.n < MAX) { const p = this.ps[this.n++]; p.x = x; p.y = y; p.vx = p.vy = p.rot = p.vr = p.g = 0; p.li = life; p.inv = 1.6 / life; p.sz = size0; p.gr = grow; p.sid = 1; p.col = color; this.start(); } }
  trail(ax: number, ay: number, bx: number, by: number, pr: Preset, ms = 320) {
    if (this.destroyed) return ms;
    const steps = reducedMotion() ? 1 : 8, t0 = performance.now(), tpr: Preset = { ...pr, count: Math.ceil(pr.count / 5), speed: [10, 60], life: [0.25, 0.45] };
    for (let i = 0; i < steps; i++) { const k = i / steps; this.trails.push({ at: t0 + (ms / steps) * i, x: ax + (bx - ax) * k, y: ay + (by - ay) * k - Math.sin(k * Math.PI) * 40, pr: tpr }); }
    this.start(); return ms;
  }
  clear() { this.trails.length = 0; this.n = 0; }
  private start() { if (!this.raf && !this.destroyed) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private tick = (t: number) => {
    const raw = (t - this.last) * 0.001, dt = raw <= 0 ? 0 : raw > 0.05 ? 0.05 : raw; this.last = t;
    if (this.trails.length) { let tw = 0; for (let i = 0; i < this.trails.length; i++) { const tr = this.trails[i]; if (t >= tr.at) this.burst(tr.x, tr.y, tr.pr); else this.trails[tw++] = tr; } this.trails.length = tw; }
    const drag = Math.pow(0.985, dt * 60), c = this.ctx!, d = this.dpr, ps = this.ps; c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, this.cw, this.ch);
    let n = this.n, lf = '', ls = '', lw = -1, la = 1, gReady = false, mode = 0;
    for (let i = n - 1; i >= 0; i--) {
      const p = ps[i], rem = p.li - dt; if (rem <= 0) { const j = --n; if (i < j) { ps[i] = ps[j]; ps[j] = p; } continue; }
      p.li = rem; const vyi = p.g ? p.vy + p.g * dt : p.vy, px = (p.x += p.vx * dt), py = (p.y += vyi * dt); p.vx *= drag; p.vy = vyi * drag;
      const s = p.gr ? (p.sz += p.gr * dt) : p.sz, a0 = rem * p.inv, al = a0 < 1 ? a0 : 1, sh = p.sid, cl = p.col;
      if (sh === 7 || sh === 9) {
        if (mode !== 1 || cl !== lf || al !== la) { if (mode === 1) c.fill(); else if (mode) c.stroke(); if (al !== la) { c.globalAlpha = al; la = al; } if (cl !== lf) { c.fillStyle = cl; lf = cl; } c.beginPath(); mode = 1; }
        const nc = p.rot, ns = p.vr;
        if (sh === 7) { const r = s * 0.5, cx = nc * r, sx = ns * r; c.moveTo(px + sx, py - cx); c.lineTo(px + 0.5878 * cx - 0.809 * sx, py + 0.5878 * sx + 0.809 * cx); c.lineTo(px - 0.9511 * cx + 0.309 * sx, py - 0.9511 * sx - 0.309 * cx); c.lineTo(px + 0.9511 * cx + 0.309 * sx, py + 0.9511 * sx - 0.309 * cx); c.lineTo(px - 0.5878 * cx - 0.809 * sx, py - 0.5878 * sx + 0.809 * cx); c.closePath(); }
        else { const h = s * 0.7, w = s * 0.38, hx = -ns * h, hy = nc * h, wx = nc * w, wy = ns * w; c.moveTo(px - hx, py - hy); c.lineTo(px + wx, py + wy); c.lineTo(px + hx, py + hy); c.lineTo(px - wx, py - wy); c.closePath(); }
      } else if (sh === 4) {
        if (mode !== 2 || cl !== ls || al !== la) { if (mode === 1) c.fill(); else if (mode) c.stroke(); if (al !== la) { c.globalAlpha = al; la = al; } if (cl !== ls) { c.strokeStyle = cl; ls = cl; } if (lw !== 2) { c.lineWidth = 2; lw = 2; } c.beginPath(); mode = 2; }
        const dx = p.rot * s, dy = p.vr * s; c.moveTo(px - dx, py - dy); c.lineTo(px + dx, py + dy);
      } else {
        if (mode) { if (mode === 1) c.fill(); else c.stroke(); mode = 0; } if (al !== la) { c.globalAlpha = al; la = al; }
        if (sh === 3) { if (cl !== lf) { c.fillStyle = cl; lf = cl; } const r = s * 0.5, hr = r * p.rot; c.fillRect(px - r, py - hr, s, hr * 2); }
        else if (sh === 11) { if (cl !== lf) { c.fillStyle = cl; lf = cl; } if (!gReady) { c.font = 'bold 16px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; gReady = true; } c.fillText(p.txt, px, py); }
        else if (sh === 0) { if (cl !== lf) { c.fillStyle = cl; lf = cl; } c.translate(px, py); c.beginPath(); c.arc(0, 0, s * 0.5, 0, TWO_PI); c.fill(); c.translate(-px, -py); }
        else if (sh === 1) { if (cl !== ls) { c.strokeStyle = cl; ls = cl; } if (lw !== 3) { c.lineWidth = 3; lw = 3; } c.beginPath(); c.arc(px, py, s, 0, TWO_PI); c.stroke(); }
        else if (sh === 2) { if (cl !== ls) { c.strokeStyle = cl; ls = cl; } if (cl !== lf) { c.fillStyle = cl; lf = cl; } if (lw !== 2) { c.lineWidth = 2; lw = 2; } c.globalAlpha = al * 0.9; c.beginPath(); c.arc(px, py, s * 0.5, 0, TWO_PI); c.stroke(); c.globalAlpha = al * 0.36; c.fill(); la = al * 0.36; }
        else { drawExtra(c, d, sh, px, py, s, (p.rot += p.vr * dt), cl); lf = ls = ''; lw = -1; }
      }
    }
    if (mode === 1) c.fill(); else if (mode) c.stroke();
    this.n = n; c.globalAlpha = 1; this.raf = n || this.trails.length ? requestAnimationFrame(this.tick) : 0;
  };
  destroy() { if (this.destroyed) return; this.destroyed = true; this.clear(); cancelAnimationFrame(this.raf); this.raf = 0; if (FREE.length < 4) FREE.push(this.ps); if (this.ctx) { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); } }
}
