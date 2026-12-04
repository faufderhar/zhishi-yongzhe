/* 战斗演出导演：WAAPI 位移/透明度 + Canvas 粒子 + 序列帧 + 舞台几何缓存，零回合内布局回流 */
import { ParticleLayer, type Preset } from './particles';
import { anim, center, reducedMotion, sleep, type Pt } from './motion';
import * as PR from './presets';
import { sfx, SKILL_SFX, type SfxName } from './assets';
import { isSignature } from '../game/characters';
import { playSkill as playSkillFx, type PlaySkillOpts } from './skillFx';
import type { SkillDef } from '../game/skills';
import { loadFx, playFx, SUBJECT_FX, type SheetPlayer, type CharAnims, type Sheet, type MonAnims } from './sheets';
export interface MonSheets { player: SheetPlayer; anims: MonAnims; hitFrame: number }
export interface HeroSheets { player: SheetPlayer; anims: CharAnims; hs: boolean }
export interface Rig { stage: HTMLElement; shake: HTMLElement; hero: HTMLElement; monster: HTMLElement; flash: HTMLElement; canvas: HTMLCanvasElement; heroImg?: HTMLElement }
export interface AttackOpts { subject: string; major: string; dealt: number; crit: boolean; dodge: boolean; healed?: number; taken?: number; onImpact?: () => void; onCounter?: () => void }
type FloatKind = 'dmg' | 'crit' | 'heal' | 'hurt' | 'miss' | 'soft'; type KF = [string, number?, number?];
interface StageGeom { sr: DOMRect; hc: Pt; mc: Pt; dist: number; mL: number; mR: number; hL: number; hT: number; hW: number; hH: number; hp: HTMLElement | null; sh: HeroSheets | null; ms: MonSheets | undefined }
interface ReactSpec { sfx?: SfxName; preset?: Preset; dy?: number; ring?: [string, number, number, number]; float?: [string, FloatKind]; frames: KF[]; dur: number; lunge?: [number, number, number, boolean?]; trail?: [Preset, number]; hitMon?: boolean; shake?: number; target?: HTMLElement; clear?: boolean }
const Z = 'translate(0,0)', Z1 = `${Z} scale(1)`, S1 = 'scale(1)', FWD: Partial<KeyframeAnimationOptions> = { fill: 'forwards' }, EIO: Partial<KeyframeAnimationOptions> = { easing: 'ease-in-out' }, DASH: Partial<KeyframeAnimationOptions> = { easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' };
const T = (x: number, y = 0, s = '') => `translate(${x}px,${y}px)${s}`, TY = (y: number, s = '') => `translateY(${y}px)${s}`, TX = (x: number) => `translateX(${x}px)`, R = (d: number) => `rotate(${d}deg)`, kf = (xs: KF[]): Keyframe[] => xs.map(([t, o, op]) => ({ transform: t, ...(o != null ? { offset: o } : {}), ...(op != null ? { opacity: op } : {}) }));
export class Director {
  p: ParticleLayer; r: Rig; gentle: boolean; sheets: HeroSheets | null = null; monSheets?: MonSheets; dashK = 1;
  private fxCache = new Map<string, Sheet | null>(); private floatLanes = new WeakMap<HTMLElement, { at: number; lane: number }>(); private dead = false; private ended = false; private fxStops = new Set<() => void>(); private geom: StageGeom | null = null; private glow = '';
  constructor(r: Rig, gentle = false) { this.r = r; this.gentle = gentle; this.p = new ParticleLayer(r.canvas); }
  async preloadFx(names: string[]) { await Promise.all(names.map(async n => this.fxCache.set(n, await loadFx(n)))); }
  resize() { this.geom = null; this.p.resize(); }
  private go(el: HTMLElement, xs: KF[], duration: number, ex?: Partial<KeyframeAnimationOptions>) { return anim(el, kf(xs), { ...ex, duration }); }
  private async seq(el: HTMLElement, steps: [KF[], number, Partial<KeyframeAnimationOptions>?][]) { for (const [xs, dur, ex] of steps) { await this.go(el, xs, dur, ex); if (this.dead) { this.cancelWaapi(); return false; } } return true; }
  private clearAnims(...els: (HTMLElement | undefined)[]) { for (const el of els) el?.getAnimations?.().forEach(a => a.cancel()); }
  private endAnim(el: HTMLElement) { if (!this.dead && !this.ended) this.clearAnims(el); }
  private cancelWaapi() { this.clearAnims(this.r.hero, this.r.monster, this.r.flash, this.r.shake); }
  private playSlot(who: 'hero' | 'mon', k: 'idle' | 'attack' | 'hit') { const s = who === 'hero' ? this.sheets : this.monSheets; if (!s || (k === 'idle' && (this.dead || this.ended))) return; const p = s.player.play(s.anims[k]); if (k !== 'idle') void p.then(ok => { if (ok) this.playSlot(who, 'idle'); }); }
  private pts(): StageGeom {
    const g = this.geom, { stage, hero, monster } = this.r, hp = hero.parentElement; if (g && g.sh === this.sheets && g.ms === this.monSheets && g.hp === hp) return g;
    const sr = stage.getBoundingClientRect(), hr = hero.getBoundingClientRect(), mr = monster.getBoundingClientRect(), toP = (r: DOMRect): Pt => ({ x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2, w: r.width, h: r.height }), hc = toP(hr), mc = toP(mr), mb = this.monSheets ? this.monSheets.player.box.getBoundingClientRect() : mr, pb = hp?.getBoundingClientRect() ?? sr;
    const out: StageGeom = { sr, hc, mc, dist: Math.max(0, mc.x - hc.x - (hc.w + mc.w) * 0.35), mL: mb.left - sr.left, mR: mb.right - sr.left, hL: hr.left - pb.left, hT: hr.top - pb.top, hW: hr.width, hH: hr.height, hp, sh: this.sheets, ms: this.monSheets };
    if (sr.width > 0 && hr.width > 0 && mr.width > 0) this.geom = out; return out;
  }
  private clampDx(dx: number, g: StageGeom) { return this.dashK >= 1 ? dx : Math.min(Math.max(dx, 8 - g.mL), g.sr.width - 8 - g.mR); }
  private trackStop<T>(run: (onStop: (fn: () => void) => void) => Promise<T>) { let fn: (() => void) | undefined; return run(f => { fn = f; this.fxStops.add(f); }).finally(() => { if (fn) this.fxStops.delete(fn); }); }
  private sheetFx(name: string | undefined, x: number, y: number, scale = 0.8, opts?: { onFrame?: (i: number) => void; stretchX?: number }) { const s = !this.dead && name ? this.fxCache.get(name) : null; return !s || (reducedMotion() && !opts?.onFrame) ? null : this.trackStop(onStop => playFx(this.r.stage, s, x, y, scale, { ...opts, onStop })); }
  private hitCue(crit: boolean, hx: number, y: number) { sfx(crit ? 'crit' : 'hit'); if (this.monSheets) this.playSlot('mon', 'hit'); else void anim(this.r.flash, [{ opacity: 0 }, { opacity: 0.95, offset: 0.15 }, { opacity: 0 }], { duration: 220, easing: 'linear' }); if (crit) this.p.ring(hx, y, '#ffd54a', 18, 240, 0.35); }
  destroy() { this.dead = true; this.geom = null; for (const f of [...this.fxStops]) f(); this.fxStops.clear(); this.cancelWaapi(); this.sheets?.player.stop(); this.monSheets?.player.stop(); this.sheets = null; this.monSheets = undefined; this.p.destroy(); }
  playSkill(k: SkillDef, o: Partial<PlaySkillOpts> = {}) { return this.dead ? Promise.resolve() : this.trackStop(onStop => playSkillFx({ stage: this.r.stage, hero: this.r.hero, monster: this.r.monster, p: this.p }, k, { gentle: this.gentle || k.seg === 'K' || k.seg === 'P12', geom: this.pts(), ...o, onStop: fn => { onStop(fn); o.onStop?.(fn); } })); }
  float(target: HTMLElement, text: string, kind: FloatKind, pt?: Pt) {
    if (this.dead) return;
    const now = performance.now(), prev = this.floatLanes.get(target), lane = prev && now - prev.at < 500 ? (prev.lane + 1) % 3 : 0; this.floatLanes.set(target, { at: now, lane });
    const c = pt ?? (target === this.r.hero ? this.pts().hc : target === this.r.monster ? this.pts().mc : center(target, this.r.stage)), el = Object.assign(document.createElement('span'), { className: `fnum fnum-${kind}`, textContent: text });
    Object.assign(el.style, { left: `${c.x + (lane === 0 ? Math.random() * 26 - 13 : lane === 1 ? -18 : 18)}px`, top: `${c.y - c.h * 0.35 - lane * 34}px` }); this.r.stage.appendChild(el);
    const a = el.animate(reducedMotion() ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }] : kf([['translate(-50%,0) scale(.6)', undefined, 0], ['translate(-50%,-6px) scale(1.25)', 1 / 9, 1], ['translate(-50%,-14px) scale(1)', 22 / 90, 1], ['translate(-50%,-40px) scale(1)', 2 / 3, 1], ['translate(-50%,-48px) scale(1)', undefined, 0]]), { duration: 900, easing: 'ease-out' });
    const stop = () => { try { a.cancel(); } catch { /* */ } el.remove(); this.fxStops.delete(stop); }; this.fxStops.add(stop); a.finished.then(stop, stop);
  }
  shakeScreen(power = 1) { return this.dead || this.gentle ? Promise.resolve() : anim(this.r.shake, [...Array.from({ length: 7 }, (_, i) => { const d = power > 1 ? 20 : 11, k = 1 - i / 6; return { transform: T((i % 2 ? -1 : 1) * d * k, (i % 3 - 1) * d * 0.4 * k) }; }), { transform: Z }], { duration: power > 1 ? 280 : 220, easing: 'linear' }); }
  private async react(s: ReactSpec) {
    if (this.dead) return;
    const { hero, monster } = this.r, { hc, mc, dist } = this.pts();
    if (s.lunge) { const [m, dy, dur, sc] = s.lunge; await this.go(hero, [[Z], [T(Math.min(m, dist * 0.45), dy, sc ? ' scale(1.04)' : ''), 0.5], [Z]], dur); if (this.dead) return; }
    if (s.trail) this.p.trail(hc.x, hc.y, mc.x, mc.y, s.trail[0], s.trail[1]); if (s.sfx) sfx(s.sfx); if (s.preset) this.p.burst(mc.x, mc.y + (s.dy ?? 0), s.preset);
    if (s.ring) this.p.ring(mc.x, mc.y, ...s.ring); if (s.float) this.float(monster, s.float[0], s.float[1], mc); if (s.hitMon) this.playSlot('mon', 'hit'); if (s.shake) void this.shakeScreen(s.shake);
    await this.go(s.target ?? monster, s.frames, s.dur); if (s.clear) this.endAnim(monster);
  }
  async playerAttack(o: AttackOpts) {
    if (this.dead) return;
    const { hero } = this.r, signature = isSignature(o.subject, o.major), sig = PR.signatureOf(signature ? o.subject : '');
    if (o.dodge) { await this.dodge(); if (this.dead) return; }
    const sh = this.sheets, { hc, mc, dist } = this.pts();
    if (sh) this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6); if ((signature || !sh) && this.glow !== sig.glow) { this.glow = sig.glow; hero.style.setProperty('--glow', sig.glow); } if (signature) { hero.classList.add('glowing'); sfx(SKILL_SFX[o.major] ?? 'swing'); }
    try {
      let back: [KF[], number] | null = null;
      if (sh) {
        const beam = sh.hs && signature && this.fxCache.get('hs_energy_beam'), reach = beam ? 0 : Math.max(0, dist - 64 * sh.player.scale);
        let impact: Promise<void> | null = null, beamP: Promise<void> | null = null;
        const doImpact = () => { if (!impact && !this.dead) { sh.player.freeze(reducedMotion() ? 0 : o.crit ? 120 : 80); impact = this.monsterHit(o.dealt, o.crit, sig.impact, o.onImpact, signature ? SUBJECT_FX[o.major] : undefined, mc); } };
        await sh.player.play(sh.anims.attack, f => {
          if (f === 3) { sfx('swing'); if (reach) void this.go(hero, [[TX(0)], [TX(reach)]], 120, FWD); if (beam) { beamP = this.sheetFx('hs_energy_beam', mc.x, hc.y - hc.h * 0.05, 0.5, { stretchX: Math.max(60, mc.x - (hc.x + hc.w * 0.25)) / 245, onFrame: i => { if (i === 4) doImpact(); } }); if (!beamP) doImpact(); } }
          if (f === (sh.anims.attack.meta.hit_frame ?? 5) && !beam) doImpact();
        });
        if (this.dead) { this.cancelWaapi(); return; } if (beamP) await beamP; await impact; if (reach) back = [[[TX(reach)], [TX(0)]], 200];
      } else {
        const wu = T(-14, 4, ' scale(1.04,.96)'); if (!await this.seq(hero, [[[[Z1], [wu]], 140, FWD]])) return;
        sfx('swing'); if (signature) this.p.trail(hc.x, hc.y, mc.x, mc.y, sig.trail, 260);
        if (!await this.seq(hero, [[[[wu], [T(dist * 0.9, -18, ' scale(1.06)'), 0.7], [T(dist, 0, ' ' + S1)]], 240, DASH], [[[T(dist, 0, ' rotate(0)')], [T(dist + 16, -6, ' ' + R(-10))], [T(dist + 8, 0, ' ' + R(6))]], 110, FWD]])) return;
        await this.monsterHit(o.dealt, o.crit, sig.impact, o.onImpact, undefined, mc); back = [[[T(dist + 8, 0, ' ' + R(6))], [T(dist * 0.4, -24, ' rotate(0)'), 0.5], [`${Z} rotate(0)`]], 320];
      }
      hero.classList.remove('glowing'); if (this.dead || this.ended) { this.clearAnims(hero); return; }
      if (back) await this.go(hero, back[0], back[1], EIO); this.endAnim(hero); if (sh) this.playSlot('hero', 'idle');
      if (!this.dead && o.healed) this.healHero(o.healed); if (!this.dead && o.taken) await this.monsterAttack(o.taken, o.onCounter);
    } finally { hero.classList.remove('glowing'); }
  }
  healHero(amount: number) { if (!this.dead) { const { hc } = this.pts(); if (!this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6)) this.p.burst(hc.x, hc.y, PR.HEAL); this.float(this.r.hero, `+${amount}`, 'heal', hc); sfx('heal'); } }
  async heroSkillCast() { if (!this.dead) { if (this.sheets) { if (await this.sheets.player.play(this.sheets.anims.attack) && !this.dead) this.playSlot('hero', 'idle'); } else await this.go(this.r.hero, [[Z1], [T(22, -4, ' scale(1.04)'), 0.45], [Z1]], 340); } }
  async skillMonsterHit(hits: number[], opts: { crit?: boolean; onStep?: (index: number) => void } = {}) {
    if (this.dead) return;
    const { monster } = this.r, { mc } = this.pts(), hx = mc.x - mc.w * 0.15, steps: [number, boolean, number, KF[], number][] = hits.length <= 1 ? [[0, !!opts.crit, opts.crit ? 2 : 1, [[Z1], [T(opts.crit ? 38 : 26, -4, ' ' + R(4)), 0.35], [Z]], 320]] : [[0, false, 0, [[Z], [T(18, -2, ' ' + R(3)), 0.45], [Z]], 150], [1, true, 1.5, [[Z], [T(34, -4, ' ' + R(5)), 0.35], [T(-5, 0, ' ' + R(-2)), 0.7], [Z]], 260]];
    for (const [idx, isCrit, sh, fr, dur] of steps) { if (idx > 0) { await sleep(reducedMotion() ? 40 : 180); if (this.dead || this.ended) return; } this.hitCue(isCrit, hx, mc.y); if (sh) void this.shakeScreen(sh); opts.onStep?.(idx); await this.go(monster, fr, dur); }
    this.endAnim(monster);
  }
  private async monsterHit(dealt: number, crit: boolean, impact = PR.signatureOf('').impact, onImpact?: () => void, subjectFx?: string, mc0?: Pt) {
    if (this.dead) return;
    const { monster } = this.r, mc = mc0 ?? this.pts().mc, hx = mc.x - mc.w * 0.15; this.hitCue(crit, hx, mc.y);
    if (!this.sheetFx(subjectFx, mc.x, mc.y, 0.75)) this.p.burst(hx, mc.y, impact);
    if (!this.sheetFx(crit ? 'hit_spark_crit' : 'hit_spark_light', hx, mc.y, crit ? 0.8 : 0.9) && crit) this.p.burst(hx, mc.y, PR.CRIT);
    onImpact?.(); this.float(monster, crit ? `暴击 ${dealt}` : `-${dealt}`, crit ? 'crit' : 'dmg', mc);
    await this.go(monster, [[Z1], [T(10, 0, ' scale(.94,1.04)')]], 40, FWD);
    await sleep(reducedMotion() ? 0 : crit ? 120 : 80); if (this.dead || this.ended) { if (this.dead) this.clearAnims(monster); return; }
    void this.shakeScreen(crit ? 2 : 1); await this.go(monster, [[T(10, 0, ' scale(.94,1.04)')], [T(crit ? 46 : 30, -4, ' ' + R(4)), 0.35], [T(-6, 0, ' ' + R(-2)), 0.7], [Z]], 360); this.endAnim(monster);
  }
  private async heroSidestep(fast = false) {
    const { hero } = this.r, parent = !reducedMotion() ? hero.parentElement : null;
    if (parent) {
      const g = this.pts(), img = this.r.heroImg ?? hero, css = { left: `${g.hL}px`, top: `${g.hT}px`, width: `${g.hW}px`, height: `${g.hH}px` };
      for (let i = 1; i <= (fast ? 2 : 3); i++) {
        const clone = img.cloneNode(true) as HTMLElement; clone.classList.add('afterimage'); clone.removeAttribute('data-testid'); Object.assign(clone.style, css); parent.appendChild(clone);
        const a = clone.animate(kf([[TX(-i * 22), undefined, 0.55 - i * 0.12], [TX(-i * 30), undefined, 0]]), { duration: fast ? 240 : 420, delay: i * (fast ? 24 : 40), easing: 'ease-out', fill: 'backwards' });
        const stop = () => { try { a.cancel(); } catch { /* */ } clone.remove(); this.fxStops.delete(stop); }; this.fxStops.add(stop); a.finished.then(stop, stop);
      }
    }
    await this.go(hero, [[Z], [T(-70, -10, ' skewX(8deg)'), 0.4], [T(-70), 0.7], [Z]], fast ? 240 : 420);
  }
  async dodge() { if (!this.dead) { sfx('dodge'); await this.heroSidestep(false); if (!this.dead) this.float(this.r.hero, '闪避', 'miss'); } }
  async dodgeMonster(opts: { heavy?: boolean; perfect?: boolean; counter?: boolean; fast?: boolean } = {}) {
    if (this.dead) return;
    const { hero, monster } = this.r, fast = !!opts.fast, g = this.pts(), dx = this.clampDx(-Math.min(g.dist * 0.7 * this.dashK, 140), g); sfx(opts.perfect ? 'perfect_dodge' : 'dodge');
    if (opts.perfect) { this.p.burst(g.hc.x, g.hc.y, PR.PERFECT_DODGE); this.p.ring(g.hc.x, g.hc.y, '#ffd54a', 16, 200, 0.35); this.float(hero, '⚡ 完美闪避！', 'crit', g.hc); } else this.float(hero, '闪避！', 'miss', g.hc);
    this.playSlot('mon', 'attack'); await Promise.all([this.heroSidestep(fast), this.go(monster, [[Z], [T(dx, opts.heavy ? -10 : -4), 0.45], [Z]], fast ? 250 : opts.heavy ? 480 : 420, EIO)]); this.endAnim(monster);
  }
  breakCharge(fast = false) { return this.react({ lunge: [80, -6, fast ? 140 : 220, true], trail: [PR.CHARGE_BREAK, fast ? 120 : 200], sfx: 'charge_break', preset: PR.CHARGE_BREAK, ring: ['#ffd54a', 18, 220, 0.32], float: ['⚡ 打断蓄力！', 'crit'], hitMon: true, clear: true, frames: [[Z], [T(18, -4, ' ' + R(4)), 0.4], [Z]], dur: fast ? 150 : 260 }); }
  breakShield(fast = false) { return this.react({ lunge: [80, -4, fast ? 140 : 220], sfx: 'shield_break', preset: PR.SHIELD_BREAK, ring: ['#7fd4ff', 18, 220, 0.32], float: ['🛡 破盾！', 'miss'], clear: true, frames: [[Z], [T(14, 0, ' scale(.95,1.03)'), 0.4], [Z]], dur: fast ? 150 : 240 }); }
  monsterShieldUp(val: number) { return this.react({ sfx: 'shield_up', preset: PR.SHIELD_UP, ring: ['#6ec6ff', 14, 180, 0.35], float: [`🛡 护盾 +${val}`, 'miss'], frames: [[S1], ['scale(1.07,.95)', 0.4], [S1]], dur: 440 }); }
  monsterCharge() { return this.react({ sfx: 'charge_up', preset: PR.CHARGE_UP, float: ['⚡ 蓄力！', 'hurt'], frames: [[S1], [TY(6, ' scale(1.08,.92)'), 0.45], [TY(-4, ' scale(1.04,1.05)'), 0.75], [S1]], dur: 480 }); }
  monsterIdleSnooze() { return this.react({ float: ['💤 发呆中', 'soft'], frames: [['rotate(0)'], [R(-4), 0.35], [R(4), 0.7], ['rotate(0)']], dur: 380 }); }
  downgradeEffect() { return this.react({ sfx: 'downgrade', preset: PR.DOWNGRADE, dy: -20, float: ['⬇ 招式变弱', 'miss'], frames: [[TY(0, ' ' + S1)], [TY(10, ' scale(.96)'), 0.45], [TY(0, ' ' + S1)]], dur: 340 }); }
  bossPhaseBreak(rage: boolean) { return this.react({ sfx: 'phase_break', preset: PR.PHASE_BREAK, ring: ['#b07cff', 20, 260, 0.42], shake: rage ? 1.5 : 0, target: (this.r.monster.querySelector('.breathe') as HTMLElement | null) ?? this.r.monster, frames: [[S1], ['scale(1.12)', 0.4], [S1]], dur: 420 }); }
  async monsterAttack(taken: number, onImpact?: () => void, opts?: { heavy?: boolean; guarded?: boolean }) {
    if (this.dead) return;
    const { hero, monster } = this.r, g = this.pts(), dx = this.clampDx(-g.dist * this.dashK, g), ms = this.monSheets, wu = opts?.heavy ? T(26, 8, ' scale(1.12,.88)') : T(22, 6, ' scale(1.06,.92)'); sfx('monster_attack');
    const atHit = ms ? new Promise<void>(r => { void ms.player.play(ms.anims.attack, f => { if (f >= ms.hitFrame) r(); }).then(ok => { r(); if (ok) this.playSlot('mon', 'idle'); }); }) : Promise.resolve();
    if (!await this.seq(monster, [[[[Z1], [wu]], 220, FWD], [[[wu], [T(dx * 0.8, -20, ' scale(1.05)'), 0.7], [T(dx, 0, ' ' + S1)]], 220, DASH]])) return;
    await atHit; if (this.dead) { this.cancelWaapi(); return; }
    if (taken > 0) {
      sfx('player_hurt'); this.p.burst(g.hc.x + g.hc.w * 0.15, g.hc.y, PR.MONSTER_HIT);
      if (opts?.guarded) { sfx('guard_block'); this.p.burst(g.hc.x, g.hc.y, PR.GUARD_BLOCK); this.float(hero, '🛡 护体减伤', 'miss', g.hc); }
      onImpact?.(); this.float(hero, `-${taken}`, 'hurt', g.hc); hero.classList.add('hurt'); void this.shakeScreen(opts?.heavy ? 1.6 : 1); this.playSlot('hero', 'hit');
      await this.go(hero, [[Z], [T(-28, 0, ' ' + R(-6)), 0.3], [T(6, 0, ' ' + R(2)), 0.7], [Z]], 360); hero.classList.remove('hurt');
    } else { onImpact?.(); this.float(monster, '护盾', 'miss', g.mc); }
    if (this.dead || this.ended) { this.clearAnims(monster); return; } await this.go(monster, [[T(dx)], [Z]], 300, EIO); this.endAnim(monster);
  }
  async victory() {
    if (this.dead) return;
    this.ended = true; sfx('victory'); const { hero, monster } = this.r, { hc, mc } = this.pts(), ms = this.monSheets; this.p.burst(mc.x, mc.y, PR.signatureOf('').impact);
    if (ms) { await ms.player.play(ms.anims.defeat); if (this.dead) return; ms.player.box.style.visibility = 'hidden'; monster.style.opacity = '0'; }
    else await this.go(monster, [[`${Z} rotate(0)`, undefined, 1], [T(30, 10, ' ' + R(12)), 0.3, 0.8], [T(60, 60, ' rotate(30deg) scale(.6)'), undefined, 0]], 700, FWD);
    if (this.dead) return; this.p.burst(hc.x, hc.y - 60, PR.CONFETTI, -Math.PI / 2);
    await this.go(hero, [[TY(0, ' ' + S1)], [TY(-50, ' scale(1.08)'), 0.4], [TY(0, ' ' + S1), 0.7], [TY(-14), 0.85], [TY(0)]], 800); if (!this.dead) await sleep(300);
  }
  async defeat() { if (!this.dead) { this.ended = true; sfx('defeat'); this.r.stage.classList.add('defeated'); await this.go(this.r.hero, [[TY(0, ' rotate(0)'), undefined, 1], [TY(10, ' ' + R(-8)), 0.3, 0.9], [TY(28, ' rotate(-14deg) scale(.92)'), undefined, 0.55]], 750, FWD); } }
  recover() { if (!this.dead) { this.ended = false; this.r.stage.classList.remove('defeated'); this.clearAnims(this.r.hero, this.r.monster); this.r.hero.style.opacity = this.r.monster.style.opacity = ''; this.r.hero.classList.remove('hurt', 'glowing'); this.playSlot('hero', 'idle'); this.playSlot('mon', 'idle'); } }
  async kinderCorrect() {
    if (this.dead) return;
    const { hero, monster } = this.r, { hc, mc } = this.pts(); sfx('soft_pop'); this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.7); this.playSlot('hero', 'attack');
    await this.go(hero, [[TY(0, ' ' + S1)], [TY(6, ' scale(1.06,.94)'), 0.25], [TY(-42, ' scale(.97,1.04)'), 0.6], [TY(0)]], 520); if (this.dead) return;
    this.p.trail(hc.x, hc.y - 40, mc.x, mc.y - 20, PR.SOFT_STARS, 420); await sleep(reducedMotion() ? 0 : 420); if (this.dead) return;
    this.p.burst(mc.x, mc.y - 20, this.sheetFx('heal_star', mc.x, mc.y + mc.h / 2, 0.7) ? { ...PR.SOFT_STARS, count: 8 } : PR.SOFT_STARS);
    this.p.ring(mc.x, mc.y - 20, '#ffe9a8', 14, 150, 0.35); this.float(monster, '⭐ +1', 'soft', mc);
    await this.go(monster, [[TY(0, ' rotate(0) ' + S1)], [TY(-26, ' rotate(-6deg) scale(1.05)'), 0.4], [TY(0, ' ' + R(4)), 0.75], ['rotate(0)']], 700);
  }
  kinderRetry() { return this.dead ? Promise.resolve() : this.go(this.r.hero, [['rotate(0)'], [R(-7), 0.3], [R(5), 0.65], ['rotate(0)']], 600); }
  async kinderFinale() {
    if (this.dead) return;
    const { hero, monster } = this.r, g = this.pts(), dx = this.clampDx(-(g.mc.x - g.hc.x) * 0.45 * this.dashK, g); sfx('soft_cheer');
    this.p.burst((g.hc.x + g.mc.x) / 2, Math.min(g.hc.y, g.mc.y) - 60, PR.SOFT_CONFETTI, -Math.PI / 2);
    await Promise.all([this.go(monster, [[TX(0)], [T(dx, -20), 0.5], [TX(dx)]], 900, FWD), this.go(hero, [[TY(0)], [TY(-30), 0.3], [TY(0), 0.6], [TY(-16), 0.8], [TY(0)]], 900)]); await sleep(500);
  }
}
