/* 战斗演出导演：WAAPI 位移/透明度 + Canvas 粒子 + 序列帧，读前写后避免布局抖动 */
import { ParticleLayer, type Preset } from './particles';
import { anim, center, ptOf, reducedMotion, sleep, type Pt } from './motion';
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
type FloatKind = 'dmg' | 'crit' | 'heal' | 'hurt' | 'miss' | 'soft';
type KF = [string, number?, number?];
interface ReactSpec { sfx?: SfxName; preset?: Preset; dy?: number; ring?: [string, number, number, number]; float?: [string, FloatKind]; frames: KF[]; dur: number; lunge?: [number, number, number, boolean?]; trail?: [Preset, number]; hitMon?: boolean; shake?: number; target?: HTMLElement; clear?: boolean }
const Z = 'translate(0,0)', kf = (xs: KF[]): Keyframe[] => xs.map(([t, o, op]) => ({ transform: t, ...(o != null ? { offset: o } : {}), ...(op != null ? { opacity: op } : {}) }));

export class Director {
  p: ParticleLayer; r: Rig; gentle: boolean; sheets: HeroSheets | null = null; monSheets?: MonSheets; dashK = 1;
  private fxCache = new Map<string, Sheet | null>(); private floatLanes = new WeakMap<HTMLElement, { at: number; lane: number }>();
  private dead = false; private ended = false; private fxStops = new Set<() => void>();
  constructor(r: Rig, gentle = false) { this.r = r; this.gentle = gentle; this.p = new ParticleLayer(r.canvas); }
  async preloadFx(names: string[]) { await Promise.all(names.map(async n => this.fxCache.set(n, await loadFx(n)))); }
  resize() { this.p.resize(); }
  private go(el: HTMLElement, xs: KF[], duration: number, ex?: Partial<KeyframeAnimationOptions>) { return anim(el, kf(xs), { ...ex, duration }); }
  private async seq(el: HTMLElement, steps: [KF[], number, Partial<KeyframeAnimationOptions>?][]) {
    for (const [xs, dur, ex] of steps) { await this.go(el, xs, dur, ex); if (this.dead) { this.cancelWaapi(); return false; } }
    return true;
  }
  private clearAnims(...els: (HTMLElement | undefined)[]) { for (const el of els) el?.getAnimations?.().forEach(a => a.cancel()); }
  private endAnim(el: HTMLElement) { if (!this.dead && !this.ended) this.clearAnims(el); }
  private cancelWaapi() { this.clearAnims(this.r.hero, this.r.monster, this.r.flash, this.r.shake); }
  private playSlot(who: 'hero' | 'mon', k: 'idle' | 'attack' | 'hit') {
    const s = who === 'hero' ? this.sheets : this.monSheets;
    if (!s || (k === 'idle' && (this.dead || this.ended))) return;
    const p = s.player.play(s.anims[k]); if (k !== 'idle') void p.then(ok => { if (ok) this.playSlot(who, 'idle'); });
  }
  private pts() { const sr = this.r.stage.getBoundingClientRect(), hc = ptOf(this.r.hero, sr), mc = ptOf(this.r.monster, sr); return { sr, hc, mc, dist: Math.max(0, mc.x - hc.x - (hc.w + mc.w) * 0.35) }; }
  private clampDx(dx: number, sr: DOMRect) {
    if (this.dashK >= 1) return dx;
    const mr = (this.monSheets?.player.box ?? this.r.monster).getBoundingClientRect();
    return Math.min(Math.max(dx, sr.left + 8 - mr.left), sr.right - 8 - mr.right);
  }
  private trackStop<T>(run: (onStop: (fn: () => void) => void) => Promise<T>) {
    let stopFn: (() => void) | undefined;
    return run(fn => { stopFn = fn; this.fxStops.add(fn); }).finally(() => { if (stopFn) this.fxStops.delete(stopFn); });
  }
  private sheetFx(name: string | undefined, x: number, y: number, scale = 0.8, opts?: { onFrame?: (i: number) => void; stretchX?: number }) {
    const s = !this.dead && name ? this.fxCache.get(name) : null;
    return !s || (reducedMotion() && !opts?.onFrame) ? null : this.trackStop(onStop => playFx(this.r.stage, s, x, y, scale, { ...opts, onStop }));
  }
  private hitCue(crit: boolean, hx: number, y: number) {
    sfx(crit ? 'crit' : 'hit');
    if (this.monSheets) this.playSlot('mon', 'hit'); else void anim(this.r.flash, [{ opacity: 0 }, { opacity: 0.95, offset: 0.15 }, { opacity: 0 }], { duration: 220, easing: 'linear' });
    if (crit) this.p.ring(hx, y, '#ffd54a', 18, 240, 0.35);
  }
  destroy() {
    this.dead = true; for (const f of [...this.fxStops]) f(); this.fxStops.clear(); this.cancelWaapi();
    this.sheets?.player.stop(); this.monSheets?.player.stop(); this.sheets = null; this.monSheets = undefined; this.p.destroy();
  }
  playSkill(k: SkillDef, o: Partial<PlaySkillOpts> = {}) {
    if (this.dead) return Promise.resolve();
    return this.trackStop(onStop => playSkillFx({ stage: this.r.stage, hero: this.r.hero, monster: this.r.monster, p: this.p }, k, { gentle: this.gentle || k.seg === 'K' || k.seg === 'P12', ...o, onStop: fn => { onStop(fn); o.onStop?.(fn); } }));
  }
  float(target: HTMLElement, text: string, kind: FloatKind, pt?: Pt) {
    if (this.dead) return;
    const now = performance.now(), prev = this.floatLanes.get(target), lane = prev && now - prev.at < 500 ? (prev.lane + 1) % 3 : 0;
    this.floatLanes.set(target, { at: now, lane });
    const c = pt ?? center(target, this.r.stage), el = document.createElement('span');
    el.className = `fnum fnum-${kind}`; el.textContent = text;
    el.style.left = `${c.x + (lane === 0 ? Math.random() * 26 - 13 : lane === 1 ? -18 : 18)}px`; el.style.top = `${c.y - c.h * 0.35 - lane * 34}px`;
    this.r.stage.appendChild(el);
    const a = el.animate(reducedMotion() ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
      : kf([['translate(-50%,0) scale(.6)', undefined, 0], ['translate(-50%,-6px) scale(1.25)', 1 / 9, 1], ['translate(-50%,-14px) scale(1)', 22 / 90, 1], ['translate(-50%,-40px) scale(1)', 2 / 3, 1], ['translate(-50%,-48px) scale(1)', undefined, 0]]), { duration: 900, easing: 'ease-out' });
    const stop = () => { try { a.cancel(); } catch { /* */ } el.remove(); this.fxStops.delete(stop); };
    this.fxStops.add(stop); a.finished.then(stop, stop);
  }
  shakeScreen(power = 1) {
    if (this.dead || this.gentle) return Promise.resolve();
    const d = power > 1 ? 20 : 11, fr = Array.from({ length: 7 }, (_, i) => { const k = 1 - i / 6; return { transform: `translate(${(i % 2 ? -1 : 1) * d * k}px,${(i % 3 - 1) * d * 0.4 * k}px)` }; });
    return anim(this.r.shake, [...fr, { transform: Z }], { duration: power > 1 ? 280 : 220, easing: 'linear' });
  }
  private async react(s: ReactSpec) {
    if (this.dead) return;
    const { hero, monster } = this.r, { hc, mc, dist } = this.pts();
    if (s.lunge) { const [m, dy, dur, sc] = s.lunge; await this.go(hero, [[Z], [`translate(${Math.min(m, dist * 0.45)}px,${dy}px)${sc ? ' scale(1.04)' : ''}`, 0.5], [Z]], dur); if (this.dead) return; }
    if (s.trail) this.p.trail(hc.x, hc.y, mc.x, mc.y, s.trail[0], s.trail[1]);
    if (s.sfx) sfx(s.sfx); if (s.preset) this.p.burst(mc.x, mc.y + (s.dy ?? 0), s.preset);
    if (s.ring) this.p.ring(mc.x, mc.y, ...s.ring); if (s.float) this.float(monster, s.float[0], s.float[1], mc);
    if (s.hitMon) this.playSlot('mon', 'hit'); if (s.shake) void this.shakeScreen(s.shake);
    await this.go(s.target ?? monster, s.frames, s.dur); if (s.clear) this.endAnim(monster);
  }
  async playerAttack(o: AttackOpts) {
    if (this.dead) return;
    const { hero } = this.r, signature = isSignature(o.subject, o.major), sig = PR.signatureOf(signature ? o.subject : '');
    if (o.dodge) { await this.dodge(); if (this.dead) return; }
    const sh = this.sheets, { hc, mc, dist } = this.pts();
    if (sh) this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6);
    if (signature || !sh) hero.style.setProperty('--glow', sig.glow);
    if (signature) { hero.classList.add('glowing'); sfx(SKILL_SFX[o.major] ?? 'swing'); }
    try {
      let back: [KF[], number] | null = null;
      if (sh) {
        const beam = sh.hs && signature && this.fxCache.get('hs_energy_beam'), reach = beam ? 0 : Math.max(0, dist - 64 * sh.player.scale);
        let impact: Promise<void> | null = null, beamP: Promise<void> | null = null;
        const doImpact = () => { if (!impact && !this.dead) { sh.player.freeze(reducedMotion() ? 0 : o.crit ? 120 : 80); impact = this.monsterHit(o.dealt, o.crit, sig.impact, o.onImpact, signature ? SUBJECT_FX[o.major] : undefined, mc); } };
        await sh.player.play(sh.anims.attack, f => {
          if (f === 3) { sfx('swing'); if (reach) void this.go(hero, [['translateX(0)'], [`translateX(${reach}px)`]], 120, { fill: 'forwards' });
            if (beam) { beamP = this.sheetFx('hs_energy_beam', mc.x, hc.y - hc.h * 0.05, 0.5, { stretchX: Math.max(60, mc.x - (hc.x + hc.w * 0.25)) / 245, onFrame: i => { if (i === 4) doImpact(); } }); if (!beamP) doImpact(); } }
          if (f === (sh.anims.attack.meta.hit_frame ?? 5) && !beam) doImpact();
        });
        if (this.dead) { this.cancelWaapi(); return; }
        if (beamP) await beamP; await impact;
        if (reach) back = [[[`translateX(${reach}px)`], ['translateX(0)']], 200];
      } else {
        if (!await this.seq(hero, [[[[`${Z} scale(1)`], ['translate(-14px,4px) scale(1.04,.96)']], 140, { fill: 'forwards' }]])) return;
        sfx('swing'); if (signature) this.p.trail(hc.x, hc.y, mc.x, mc.y, sig.trail, 260);
        if (!await this.seq(hero, [[[['translate(-14px,4px) scale(1.04,.96)'], [`translate(${dist * 0.9}px,-18px) scale(1.06)`, 0.7], [`translate(${dist}px,0) scale(1)`]], 240, { easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }],
          [[[`translate(${dist}px,0) rotate(0)`], [`translate(${dist + 16}px,-6px) rotate(-10deg)`], [`translate(${dist + 8}px,0) rotate(6deg)`]], 110, { fill: 'forwards' }]])) return;
        await this.monsterHit(o.dealt, o.crit, sig.impact, o.onImpact, undefined, mc);
        back = [[[`translate(${dist + 8}px,0) rotate(6deg)`], [`translate(${dist * 0.4}px,-24px) rotate(0)`, 0.5], [`${Z} rotate(0)`]], 320];
      }
      hero.classList.remove('glowing');
      if (this.dead || this.ended) { this.clearAnims(hero); return; }
      if (back) await this.go(hero, back[0], back[1], { easing: 'ease-in-out' });
      this.endAnim(hero); if (sh) this.playSlot('hero', 'idle');
      if (!this.dead && o.healed) this.healHero(o.healed);
      if (!this.dead && o.taken) await this.monsterAttack(o.taken, o.onCounter);
    } finally { hero.classList.remove('glowing'); }
  }
  healHero(amount: number) {
    if (this.dead) return;
    const hc = center(this.r.hero, this.r.stage);
    if (!this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6)) this.p.burst(hc.x, hc.y, PR.HEAL);
    this.float(this.r.hero, `+${amount}`, 'heal', hc); sfx('heal');
  }
  async heroSkillCast() {
    if (this.dead) return;
    if (this.sheets) { if (await this.sheets.player.play(this.sheets.anims.attack) && !this.dead) this.playSlot('hero', 'idle'); return; }
    await this.go(this.r.hero, [[`${Z} scale(1)`], ['translate(22px,-4px) scale(1.04)', 0.45], [`${Z} scale(1)`]], 340);
  }
  async skillMonsterHit(hits: number[], opts: { crit?: boolean; onStep?: (index: number) => void } = {}) {
    if (this.dead) return;
    const { monster, stage } = this.r, mc = center(monster, stage), hx = mc.x - mc.w * 0.15;
    const steps: [number, boolean, number, KF[], number][] = hits.length <= 1
      ? [[0, !!opts.crit, opts.crit ? 2 : 1, [[`${Z} scale(1)`], [`translate(${opts.crit ? 38 : 26}px,-4px) rotate(4deg)`, 0.35], [Z]], 320]]
      : [[0, false, 0, [[Z], ['translate(18px,-2px) rotate(3deg)', 0.45], [Z]], 150], [1, true, 1.5, [[Z], ['translate(34px,-4px) rotate(5deg)', 0.35], ['translate(-5px,0) rotate(-2deg)', 0.7], [Z]], 260]];
    for (const [idx, isCrit, sh, fr, dur] of steps) {
      if (idx > 0) { await sleep(reducedMotion() ? 40 : 180); if (this.dead || this.ended) return; }
      this.hitCue(isCrit, hx, mc.y); if (sh) void this.shakeScreen(sh); opts.onStep?.(idx); await this.go(monster, fr, dur);
    }
    this.endAnim(monster);
  }
  private async monsterHit(dealt: number, crit: boolean, impact = PR.signatureOf('').impact, onImpact?: () => void, subjectFx?: string, mc0?: Pt) {
    if (this.dead) return;
    const { monster, stage } = this.r, mc = mc0 ?? center(monster, stage), hx = mc.x - mc.w * 0.15;
    this.hitCue(crit, hx, mc.y);
    if (!this.sheetFx(subjectFx, mc.x, mc.y, 0.75)) this.p.burst(hx, mc.y, impact);
    if (!this.sheetFx(crit ? 'hit_spark_crit' : 'hit_spark_light', hx, mc.y, crit ? 0.8 : 0.9) && crit) this.p.burst(hx, mc.y, PR.CRIT);
    onImpact?.(); this.float(monster, crit ? `暴击 ${dealt}` : `-${dealt}`, crit ? 'crit' : 'dmg', mc);
    await this.go(monster, [[`${Z} scale(1)`], ['translate(10px,0) scale(.94,1.04)']], 40, { fill: 'forwards' });
    await sleep(reducedMotion() ? 0 : crit ? 120 : 80);
    if (this.dead || this.ended) { if (this.dead) this.clearAnims(monster); return; }
    void this.shakeScreen(crit ? 2 : 1);
    await this.go(monster, [['translate(10px,0) scale(.94,1.04)'], [`translate(${crit ? 46 : 30}px,-4px) rotate(4deg)`, 0.35], ['translate(-6px,0) rotate(-2deg)', 0.7], [Z]], 360);
    this.endAnim(monster);
  }
  private async heroSidestep(fast = false) {
    const { hero } = this.r, parent = !reducedMotion() ? hero.parentElement : null;
    if (parent) {
      const hb = hero.getBoundingClientRect(), pb = parent.getBoundingClientRect(), img = this.r.heroImg ?? hero;
      const css = { left: `${hb.left - pb.left}px`, top: `${hb.top - pb.top}px`, width: `${hb.width}px`, height: `${hb.height}px` };
      for (let i = 1; i <= (fast ? 2 : 3); i++) {
        const g = img.cloneNode(true) as HTMLElement; g.classList.add('afterimage'); g.removeAttribute('data-testid'); Object.assign(g.style, css); parent.appendChild(g);
        const a = g.animate(kf([[`translateX(${-i * 22}px)`, undefined, 0.55 - i * 0.12], [`translateX(${-i * 30}px)`, undefined, 0]]), { duration: fast ? 240 : 420, delay: i * (fast ? 24 : 40), easing: 'ease-out', fill: 'backwards' });
        const stop = () => { try { a.cancel(); } catch { /* */ } g.remove(); this.fxStops.delete(stop); };
        this.fxStops.add(stop); a.finished.then(stop, stop);
      }
    }
    await this.go(hero, [[Z], ['translate(-70px,-10px) skewX(8deg)', 0.4], ['translate(-70px,0)', 0.7], [Z]], fast ? 240 : 420);
  }
  async dodge() { if (!this.dead) { sfx('dodge'); await this.heroSidestep(false); if (!this.dead) this.float(this.r.hero, '闪避', 'miss'); } }
  async dodgeMonster(opts: { heavy?: boolean; perfect?: boolean; counter?: boolean; fast?: boolean } = {}) {
    if (this.dead) return;
    const { hero, monster } = this.r, fast = !!opts.fast, { sr, hc, dist: d0 } = this.pts(), dx = this.clampDx(-Math.min(d0 * 0.7 * this.dashK, 140), sr);
    sfx(opts.perfect ? 'perfect_dodge' : 'dodge');
    if (opts.perfect) { this.p.burst(hc.x, hc.y, PR.PERFECT_DODGE); this.p.ring(hc.x, hc.y, '#ffd54a', 16, 200, 0.35); this.float(hero, '⚡ 完美闪避！', 'crit', hc); }
    else this.float(hero, '闪避！', 'miss', hc);
    this.playSlot('mon', 'attack');
    await Promise.all([this.heroSidestep(fast), this.go(monster, [[Z], [`translate(${dx}px,${opts.heavy ? -10 : -4}px)`, 0.45], [Z]], fast ? 250 : opts.heavy ? 480 : 420, { easing: 'ease-in-out' })]);
    this.endAnim(monster);
  }
  breakCharge(fast = false) { return this.react({ lunge: [80, -6, fast ? 140 : 220, true], trail: [PR.CHARGE_BREAK, fast ? 120 : 200], sfx: 'charge_break', preset: PR.CHARGE_BREAK, ring: ['#ffd54a', 18, 220, 0.32], float: ['⚡ 打断蓄力！', 'crit'], hitMon: true, clear: true, frames: [[Z], ['translate(18px,-4px) rotate(4deg)', 0.4], [Z]], dur: fast ? 150 : 260 }); }
  breakShield(fast = false) { return this.react({ lunge: [80, -4, fast ? 140 : 220], sfx: 'shield_break', preset: PR.SHIELD_BREAK, ring: ['#7fd4ff', 18, 220, 0.32], float: ['🛡 破盾！', 'miss'], clear: true, frames: [[Z], ['translate(14px,0) scale(.95,1.03)', 0.4], [Z]], dur: fast ? 150 : 240 }); }
  monsterShieldUp(val: number) { return this.react({ sfx: 'shield_up', preset: PR.SHIELD_UP, ring: ['#6ec6ff', 14, 180, 0.35], float: [`🛡 护盾 +${val}`, 'miss'], frames: [['scale(1)'], ['scale(1.07,.95)', 0.4], ['scale(1)']], dur: 440 }); }
  monsterCharge() { return this.react({ sfx: 'charge_up', preset: PR.CHARGE_UP, float: ['⚡ 蓄力！', 'hurt'], frames: [['scale(1)'], ['translateY(6px) scale(1.08,.92)', 0.45], ['translateY(-4px) scale(1.04,1.05)', 0.75], ['scale(1)']], dur: 480 }); }
  monsterIdleSnooze() { return this.react({ float: ['💤 发呆中', 'soft'], frames: [['rotate(0)'], ['rotate(-4deg)', 0.35], ['rotate(4deg)', 0.7], ['rotate(0)']], dur: 380 }); }
  downgradeEffect() { return this.react({ sfx: 'downgrade', preset: PR.DOWNGRADE, dy: -20, float: ['⬇ 招式变弱', 'miss'], frames: [['translateY(0) scale(1)'], ['translateY(10px) scale(.96)', 0.45], ['translateY(0) scale(1)']], dur: 340 }); }
  bossPhaseBreak(rage: boolean) { return this.react({ sfx: 'phase_break', preset: PR.PHASE_BREAK, ring: ['#b07cff', 20, 260, 0.42], shake: rage ? 1.5 : 0, target: (this.r.monster.querySelector('.breathe') as HTMLElement | null) ?? this.r.monster, frames: [['scale(1)'], ['scale(1.12)', 0.4], ['scale(1)']], dur: 420 }); }
  async monsterAttack(taken: number, onImpact?: () => void, opts?: { heavy?: boolean; guarded?: boolean }) {
    if (this.dead) return;
    const { hero, monster } = this.r, { sr, hc, dist: d0 } = this.pts(), dx = this.clampDx(-d0 * this.dashK, sr), ms = this.monSheets; sfx('monster_attack');
    const atHit = ms ? new Promise<void>(r => { void ms.player.play(ms.anims.attack, f => { if (f >= ms.hitFrame) r(); }).then(ok => { r(); if (ok) this.playSlot('mon', 'idle'); }); }) : Promise.resolve();
    const wu = opts?.heavy ? 'translate(26px,8px) scale(1.12,.88)' : 'translate(22px,6px) scale(1.06,.92)';
    if (!await this.seq(monster, [[[[`${Z} scale(1)`], [wu]], 220, { fill: 'forwards' }], [[[wu], [`translate(${dx * 0.8}px,-20px) scale(1.05)`, 0.7], [`translate(${dx}px,0) scale(1)`]], 220, { easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }]])) return;
    await atHit; if (this.dead) { this.cancelWaapi(); return; }
    if (taken > 0) {
      sfx('player_hurt'); this.p.burst(hc.x + hc.w * 0.15, hc.y, PR.MONSTER_HIT);
      if (opts?.guarded) { sfx('guard_block'); this.p.burst(hc.x, hc.y, PR.GUARD_BLOCK); this.float(hero, '🛡 护体减伤', 'miss', hc); }
      onImpact?.(); this.float(hero, `-${taken}`, 'hurt', hc); hero.classList.add('hurt'); void this.shakeScreen(opts?.heavy ? 1.6 : 1); this.playSlot('hero', 'hit');
      await this.go(hero, [[Z], ['translate(-28px,0) rotate(-6deg)', 0.3], ['translate(6px,0) rotate(2deg)', 0.7], [Z]], 360); hero.classList.remove('hurt');
    } else { onImpact?.(); this.float(monster, '护盾', 'miss'); }
    if (this.dead || this.ended) { this.clearAnims(monster); return; }
    await this.go(monster, [[`translate(${dx}px,0)`], [Z]], 300, { easing: 'ease-in-out' }); this.endAnim(monster);
  }
  async victory() {
    if (this.dead) return;
    this.ended = true; sfx('victory'); const { hero, monster } = this.r, { hc, mc } = this.pts(), ms = this.monSheets; this.p.burst(mc.x, mc.y, PR.signatureOf('').impact);
    if (ms) { await ms.player.play(ms.anims.defeat); if (this.dead) return; ms.player.box.style.visibility = 'hidden'; monster.style.opacity = '0'; }
    else await this.go(monster, [[`${Z} rotate(0)`, undefined, 1], ['translate(30px,10px) rotate(12deg)', 0.3, 0.8], ['translate(60px,60px) rotate(30deg) scale(.6)', undefined, 0]], 700, { fill: 'forwards' });
    if (this.dead) return;
    this.p.burst(hc.x, hc.y - 60, PR.CONFETTI, -Math.PI / 2);
    await this.go(hero, [['translateY(0) scale(1)'], ['translateY(-50px) scale(1.08)', 0.4], ['translateY(0) scale(1)', 0.7], ['translateY(-14px)', 0.85], ['translateY(0)']], 800);
    if (!this.dead) await sleep(300);
  }
  async defeat() {
    if (this.dead) return;
    this.ended = true; sfx('defeat'); this.r.stage.classList.add('defeated');
    await this.go(this.r.hero, [['translateY(0) rotate(0)', undefined, 1], ['translateY(10px) rotate(-8deg)', 0.3, 0.9], ['translateY(28px) rotate(-14deg) scale(.92)', undefined, 0.55]], 750, { fill: 'forwards' });
  }
  recover() {
    if (this.dead) return;
    this.ended = false; this.r.stage.classList.remove('defeated'); this.clearAnims(this.r.hero, this.r.monster);
    this.r.hero.style.opacity = this.r.monster.style.opacity = ''; this.r.hero.classList.remove('hurt', 'glowing'); this.playSlot('hero', 'idle'); this.playSlot('mon', 'idle');
  }
  async kinderCorrect() {
    if (this.dead) return;
    const { hero, monster } = this.r, { hc, mc } = this.pts(); sfx('soft_pop'); this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.7); this.playSlot('hero', 'attack');
    await this.go(hero, [['translateY(0) scale(1)'], ['translateY(6px) scale(1.06,.94)', 0.25], ['translateY(-42px) scale(.97,1.04)', 0.6], ['translateY(0)']], 520);
    if (this.dead) return;
    this.p.trail(hc.x, hc.y - 40, mc.x, mc.y - 20, PR.SOFT_STARS, 420); await sleep(reducedMotion() ? 0 : 420); if (this.dead) return;
    this.p.burst(mc.x, mc.y - 20, this.sheetFx('heal_star', mc.x, mc.y + mc.h / 2, 0.7) ? { ...PR.SOFT_STARS, count: 8 } : PR.SOFT_STARS);
    this.p.ring(mc.x, mc.y - 20, '#ffe9a8', 14, 150, 0.35); this.float(monster, '⭐ +1', 'soft', mc);
    await this.go(monster, [['translateY(0) rotate(0) scale(1)'], ['translateY(-26px) rotate(-6deg) scale(1.05)', 0.4], ['translateY(0) rotate(4deg)', 0.75], ['rotate(0)']], 700);
  }
  kinderRetry() { return this.dead ? Promise.resolve() : this.go(this.r.hero, [['rotate(0)'], ['rotate(-7deg)', 0.3], ['rotate(5deg)', 0.65], ['rotate(0)']], 600); }
  async kinderFinale() {
    if (this.dead) return;
    const { hero, monster } = this.r, { sr, hc, mc } = this.pts(), dx = this.clampDx(-(mc.x - hc.x) * 0.45 * this.dashK, sr); sfx('soft_cheer');
    this.p.burst((hc.x + mc.x) / 2, Math.min(hc.y, mc.y) - 60, PR.SOFT_CONFETTI, -Math.PI / 2);
    await Promise.all([this.go(monster, [['translateX(0)'], [`translateX(${dx}px) translateY(-20px)`, 0.5], [`translateX(${dx}px)`]], 900, { fill: 'forwards' }),
      this.go(hero, [['translateY(0)'], ['translateY(-30px)', 0.3], ['translateY(0)', 0.6], ['translateY(-16px)', 0.8], ['translateY(0)']], 900)]);
    await sleep(500);
  }
}
