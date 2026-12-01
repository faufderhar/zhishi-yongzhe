/* 战斗演出导演：回合制「冲刺→出招→收招」、受击白闪/击退/顿帧/震屏、飘字、残影、胜负演出。
   全部只改 transform / opacity（WAAPI），粒子走 Canvas 层。减少动画模式下跳过位移与震屏，只保留飘字与淡入淡出。 */
import { ParticleLayer } from './particles';
import { anim, reducedMotion, sleep } from './motion';
import { signatureOf, CRIT, HEAL, MONSTER_HIT, CONFETTI, SOFT_STARS, SOFT_CONFETTI, PERFECT_DODGE, SHIELD_UP, SHIELD_BREAK, CHARGE_UP, CHARGE_BREAK, GUARD_BLOCK, PHASE_BREAK, DOWNGRADE } from './presets';
import { sfx, SKILL_SFX } from './assets';
import { isSignature } from '../game/characters';
import { playSkill as playSkillFx, type PlaySkillOpts } from './skillFx';
import type { SkillDef } from '../game/skills';
import { loadFx, playFx, SUBJECT_FX, type SheetPlayer, type CharAnims, type Sheet, type MonAnims } from './sheets';
export interface MonSheets { player: SheetPlayer; anims: MonAnims; hitFrame: number }
export interface HeroSheets { player: SheetPlayer; anims: CharAnims; hs: boolean }

export interface Rig { stage: HTMLElement; shake: HTMLElement; hero: HTMLElement; monster: HTMLElement; flash: HTMLElement; canvas: HTMLCanvasElement; heroImg?: HTMLElement }
export interface AttackOpts { subject: string; major: string; dealt: number; crit: boolean; dodge: boolean; healed?: number; taken?: number; onImpact?: () => void; onCounter?: () => void }
const center = (el: HTMLElement, rel: HTMLElement) => { const a = el.getBoundingClientRect(), b = rel.getBoundingClientRect(); return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2, w: a.width, h: a.height }; };

export class Director {
  p: ParticleLayer;
  r: Rig; gentle: boolean; sheets: HeroSheets | null = null;
  private fxCache = new Map<string, Sheet | null>();
  private floatLanes = new WeakMap<HTMLElement, { at: number; lane: number }>();
  private dead = false; private ended = false;
  private fxStops = new Set<() => void>();
  /** 预取特效（命中时同步可用）；缺文件则记 null → 程序特效 */
  async preloadFx(names: string[]) { await Promise.all(names.map(async n => this.fxCache.set(n, await loadFx(n)))); }
  private sheetFx(name: string | undefined, x: number, y: number, scale = 0.8, opts?: { onFrame?: (i: number) => void; stretchX?: number }) {
    if (this.dead) return null;
    const s = name ? this.fxCache.get(name) : null; if (!s || reducedMotion() && !opts?.onFrame) return null;
    let stopFn: (() => void) | undefined;
    const p = playFx(this.r.stage, s, x, y, scale, { ...opts, onStop: fn => { stopFn = fn; this.fxStops.add(fn); } });
    return p.finally(() => { if (stopFn) this.fxStops.delete(stopFn); });
  }
  private cancelWaapi() {
    for (const el of [this.r.hero, this.r.monster, this.r.flash, this.r.shake]) el?.getAnimations?.().forEach(a => a.cancel());
  }
  private idle() { if (this.dead || this.ended) return; if (this.sheets) void this.sheets.player.play(this.sheets.anims.idle); }
  constructor(r: Rig, gentle = false) { this.r = r; this.gentle = gentle; this.p = new ParticleLayer(r.canvas); }
  destroy() {
    this.dead = true;
    for (const f of [...this.fxStops]) f();
    this.fxStops.clear();
    this.cancelWaapi();
    this.sheets?.player.stop(); this.monSheets?.player.stop();
    this.sheets = null; this.monSheets = undefined;
    this.p.destroy();
  }
  /** 角色技能释放（v0.3.7）：横幅 + 美术序列帧 / 程序化特效；小班、小学 1–2 强制温和 */
  playSkill(k: SkillDef, o: Partial<PlaySkillOpts> = {}) {
    if (this.dead) return Promise.resolve();
    const gentle = this.gentle || k.seg === 'K' || k.seg === 'P12';
    let stopFn: (() => void) | undefined;
    return playSkillFx({ stage: this.r.stage, hero: this.r.hero, monster: this.r.monster, p: this.p }, k, {
      gentle,
      ...o,
      onStop: fn => { stopFn = fn; this.fxStops.add(fn); o.onStop?.(fn); },
    }).finally(() => { if (stopFn) this.fxStops.delete(stopFn); });
  }
  resize() { this.p.resize(); }

  /** 飘字：同目标 500 ms 内连续飘字自动向上错开泳道，避免互相遮挡 */
  float(target: HTMLElement, text: string, kind: 'dmg' | 'crit' | 'heal' | 'hurt' | 'miss' | 'soft') {
    if (this.dead) return;
    const now = performance.now();
    const prev = this.floatLanes.get(target);
    const lane = prev && now - prev.at < 500 ? (prev.lane + 1) % 3 : 0;
    this.floatLanes.set(target, { at: now, lane });
    const c = center(target, this.r.stage);
    const el = document.createElement('span');
    el.className = `fnum fnum-${kind}`; el.textContent = text;
    const xOff = lane === 0 ? (Math.random() * 26 - 13) : (lane === 1 ? -18 : 18);
    el.style.left = `${c.x + xOff}px`; el.style.top = `${c.y - c.h * 0.35 - lane * 34}px`;
    this.r.stage.appendChild(el);
    const a = el.animate(reducedMotion()
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
      : [{ transform: 'translate(-50%,0) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-6px) scale(1.25)', opacity: 1, offset: 100 / 900 },
         { transform: 'translate(-50%,-14px) scale(1)', opacity: 1, offset: 220 / 900 }, { transform: 'translate(-50%,-40px) scale(1)', opacity: 1, offset: 600 / 900 }, { transform: 'translate(-50%,-48px) scale(1)', opacity: 0 }],
      { duration: 900, easing: 'ease-out' });
    const stop = () => { try { a.cancel(); } catch { /* */ } el.remove(); this.fxStops.delete(stop); };
    this.fxStops.add(stop);
    a.finished.then(stop, stop);
  }
  shakeScreen(power = 1) {
    if (this.dead || this.gentle) return Promise.resolve();
    // 衰减正弦：普通 6px / 暴击 12px，150ms
    const d = power > 1 ? 20 : 11; const fr: Keyframe[] = [];   // r14 小萌新：幅度加大（原 12 / 6）
    for (let i = 0; i <= 6; i++) { const k = 1 - i / 6; fr.push({ transform: `translate(${(i % 2 ? -1 : 1) * d * k}px,${(i % 3 - 1) * d * 0.4 * k}px)` }); }
    fr.push({ transform: 'translate(0,0)' });
    return anim(this.r.shake, fr, { duration: power > 1 ? 280 : 220, easing: 'linear' });
  }
  /** 学科怪物序列帧（有则用它的 idle/attack/hit/defeat；hit 自带柔和白闪，不再叠加白闪） */
  monSheets?: MonSheets;
  /** r16：幼儿园怪物走近主角的距离系数（宽 Boss < 1） */
  dashK = 1;
  private monIdle() { if (this.dead || this.ended) return; const m = this.monSheets; if (m) void m.player.play(m.anims.idle); }
  whiteFlash() {
    if (this.dead) return Promise.resolve();
    if (this.monSheets) { const m = this.monSheets; void m.player.play(m.anims.hit).then(ok => { if (ok) this.monIdle(); }); return Promise.resolve(); }
    return anim(this.r.flash, [{ opacity: 0 }, { opacity: 0.95, offset: 0.15 }, { opacity: 0 }], { duration: 220, easing: 'linear' });
  }
  private distance() { const h = center(this.r.hero, this.r.stage), m = center(this.r.monster, this.r.stage); return Math.max(0, m.x - h.x - (h.w + m.w) * 0.35); }

  /** 我方出招：冲刺 → 出招(招牌技能/普攻) → 命中 → 收招 */
  async playerAttack(o: AttackOpts) {
    if (this.dead) return;
    if (this.sheets) return this.sheetAttack(o);
    const { hero, monster, stage } = this.r;
    const signature = isSignature(o.subject, o.major);
    const sig = signature ? signatureOf(o.subject) : signatureOf('');
    const dist = this.distance();
    hero.style.setProperty('--glow', sig.glow);
    if (o.dodge) { await this.dodge(); if (this.dead) return; }
    // 1. 蓄力（招牌技能发光）
    if (signature) { hero.classList.add('glowing'); sfx(SKILL_SFX[o.major] ?? 'swing'); }
    await anim(hero, [{ transform: 'translate(0,0) scale(1)' }, { transform: 'translate(-14px,4px) scale(1.04,.96)' }], { duration: 140, fill: 'forwards' });
    if (this.dead) { hero.classList.remove('glowing'); this.cancelWaapi(); return; }
    // 2. 冲刺
    sfx('swing');
    const hc = center(hero, stage), mc = center(monster, stage);
    if (signature) this.p.trail(hc.x, hc.y, mc.x, mc.y, sig.trail, 260);
    await anim(hero, [{ transform: 'translate(-14px,4px) scale(1.04,.96)' }, { transform: `translate(${dist * 0.9}px,-18px) scale(1.06)`, offset: 0.7 }, { transform: `translate(${dist}px,0) scale(1)` }],
      { duration: 240, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' });
    if (this.dead) { hero.classList.remove('glowing'); this.cancelWaapi(); return; }
    // 3. 出招挥击
    await anim(hero, [{ transform: `translate(${dist}px,0) rotate(0)` }, { transform: `translate(${dist + 16}px,-6px) rotate(-10deg)` }, { transform: `translate(${dist + 8}px,0) rotate(6deg)` }],
      { duration: 110, fill: 'forwards' });
    if (this.dead) { hero.classList.remove('glowing'); this.cancelWaapi(); return; }
    // 4. 命中：白闪 + 顿帧 + 击退 + 震屏 + 粒子 + 飘字
    await this.monsterHit(o.dealt, o.crit, signature ? sig.impact : sig.impact, o.onImpact);
    // 5. 收招
    hero.classList.remove('glowing');
    if (this.dead || this.ended) { hero.getAnimations().forEach(a => a.cancel()); return; }
    await anim(hero, [{ transform: `translate(${dist + 8}px,0) rotate(6deg)` }, { transform: `translate(${dist * 0.4}px,-24px) rotate(0)`, offset: 0.5 }, { transform: 'translate(0,0) rotate(0)' }],
      { duration: 320, easing: 'ease-in-out' });
    if (!this.dead && !this.ended) hero.getAnimations().forEach(a => a.cancel());
    if (this.dead) return;
    if (o.healed) this.healHero(o.healed);
    if (o.taken) await this.monsterAttack(o.taken, o.onCounter);
  }
  /** 美术序列帧版出招（README 时序）：heal_star + 蓄力 0-2 → 3-5 冲刺(tween 补位) → 第 5 帧命中 → 6-9 回位 */
  private async sheetAttack(o: AttackOpts) {
    if (this.dead) return;
    const signature = isSignature(o.subject, o.major);
    if (o.dodge) await this.dodge();
    const sh = this.sheets;
    if (this.dead || !sh) return;
    const { hero, monster, stage } = this.r;
    const hc = center(hero, stage), mc = center(monster, stage);
    this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6);
    if (signature) { hero.style.setProperty('--glow', signatureOf(o.subject).glow); hero.classList.add('glowing'); sfx(SKILL_SFX[o.major] ?? 'swing'); }
    const beam = sh.hs && signature && this.fxCache.get('hs_energy_beam');
    const reach = beam ? 0 : Math.max(0, this.distance() - 64 * sh.player.scale);
    let impact: Promise<void> = Promise.resolve();
    let resolveHit!: () => void; const hitDone = new Promise<void>(r => { resolveHit = r; });
    let hitFired = false, beamStarted = false;
    const doImpact = () => {
      if (hitFired || this.dead) { resolveHit(); return; }
      hitFired = true;
      sh.player.freeze(reducedMotion() ? 0 : o.crit ? 120 : 80);
      impact = this.monsterHit(o.dealt, o.crit, signatureOf(signature ? o.subject : '').impact, o.onImpact, signature ? SUBJECT_FX[o.major] : undefined).then(resolveHit, resolveHit);
    };
    const hitFrame = sh.anims.attack.meta.hit_frame ?? 5;
    const attackDone = sh.player.play(sh.anims.attack, f => {
      if (f === 3) { sfx('swing'); if (reach) void anim(hero, [{ transform: 'translateX(0)' }, { transform: `translateX(${reach}px)` }], { duration: 120, easing: 'ease-out', fill: 'forwards' }); }
      if (f === 3 && beam) {   // 高一能量束：起点在手部，横向拉伸到敌人；第 4 帧命中
        const hand = { x: hc.x + hc.w * 0.25, y: hc.y - hc.h * 0.05 };
        const len = Math.max(60, mc.x - hand.x), k = 0.5;
        const p = this.sheetFx('hs_energy_beam', mc.x, hand.y, k, { stretchX: len / (490 * k), onFrame: i => { if (i === 4) doImpact(); } });
        if (!p) doImpact(); else { beamStarted = true; void p.then(() => { if (!hitFired) resolveHit(); }); }
      }
      if (f === hitFrame && !beam) doImpact();
    });
    const attackOk = await attackDone;
    if (this.dead) { hero.classList.remove('glowing'); this.cancelWaapi(); return; }
    if (!beam) await impact;
    else if (!attackOk || !beamStarted) resolveHit();
    else await hitDone;
    hero.classList.remove('glowing');
    if (this.dead || this.ended) { hero.getAnimations().forEach(a => a.cancel()); return; }
    if (reach) await anim(hero, [{ transform: `translateX(${reach}px)` }, { transform: 'translateX(0)' }], { duration: 200, easing: 'ease-in-out' });
    if (!this.dead && !this.ended) hero.getAnimations().forEach(a => a.cancel());
    this.idle();
    if (this.dead) return;
    if (o.healed) this.healHero(o.healed);
    if (o.taken) await this.monsterAttack(o.taken, o.onCounter);
  }
  /** 英雄回血演出（墨墨语文被动 / 回复技能通用） */
  healHero(amount: number) {
    if (this.dead) return;
    const { hero, stage } = this.r;
    const hc = center(hero, stage);
    if (!this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.6)) this.p.burst(hc.x, hc.y, HEAL);
    this.float(hero, `+${amount}`, 'heal');
    sfx('heal');
  }
  /** 释放自动技能时的角色起手动作（替代站桩不动） */
  async heroSkillCast() {
    if (this.dead) return;
    const { hero } = this.r;
    if (this.sheets) {
      const sh = this.sheets;
      const ok = await sh.player.play(sh.anims.attack);
      if (ok && !this.dead) this.idle();
      return;
    }
    await anim(hero, [{ transform: 'translate(0,0) scale(1)' }, { transform: 'translate(22px,-4px) scale(1.04)', offset: 0.45 }, { transform: 'translate(0,0) scale(1)' }], { duration: 340, easing: 'ease-out' });
  }
  /** 技能命中怪物受击与多段节奏（A2H 按 180 ms 分两拍） */
  async skillMonsterHit(hits: number[], opts: { crit?: boolean; onStep?: (index: number) => void } = {}) {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    if (hits.length <= 1) {
      sfx(opts.crit ? 'crit' : 'hit');
      this.whiteFlash();
      if (opts.crit) this.p.ring(mc.x - mc.w * 0.15, mc.y, '#ffd54a', 18, 240, 0.35);
      this.shakeScreen(opts.crit ? 2 : 1);
      opts.onStep?.(0);
      await anim(monster, [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${opts.crit ? 38 : 26}px,-4px) rotate(4deg)`, offset: 0.35 }, { transform: 'translate(0,0)' }], { duration: 320 });
      if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
      return;
    }
    // 第一段打击
    sfx('hit'); this.whiteFlash(); opts.onStep?.(0);
    await anim(monster, [{ transform: 'translate(0,0)' }, { transform: 'translate(18px,-2px) rotate(3deg)', offset: 0.45 }, { transform: 'translate(0,0)' }], { duration: 150 });
    await sleep(reducedMotion() ? 40 : 180);
    if (this.dead || this.ended) return;
    // 第二段收尾重击
    sfx('crit'); this.whiteFlash(); this.p.ring(mc.x - mc.w * 0.15, mc.y, '#ffd54a', 18, 240, 0.35); this.shakeScreen(1.5); opts.onStep?.(1);
    await anim(monster, [{ transform: 'translate(0,0)' }, { transform: 'translate(34px,-4px) rotate(5deg)', offset: 0.35 }, { transform: 'translate(-5px,0) rotate(-2deg)', offset: 0.7 }, { transform: 'translate(0,0)' }], { duration: 260 });
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  async monsterHit(dealt: number, crit: boolean, impact = signatureOf('').impact, onImpact?: () => void, subjectFx?: string) {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    sfx(crit ? 'crit' : 'hit');
    this.whiteFlash();
    const art = this.sheetFx(subjectFx, mc.x, mc.y, 0.75);
    const spark = this.sheetFx(crit ? 'hit_spark_crit' : 'hit_spark_light', mc.x - mc.w * 0.15, mc.y, crit ? 0.8 : 0.9);
    if (!art) this.p.burst(mc.x - mc.w * 0.15, mc.y, impact);
    if (!spark && crit) this.p.burst(mc.x - mc.w * 0.15, mc.y, CRIT);
    if (crit) this.p.ring(mc.x - mc.w * 0.15, mc.y, '#ffd54a', 18, 240, 0.35);
    onImpact?.();
    this.float(monster, crit ? `暴击 ${dealt}` : `-${dealt}`, crit ? 'crit' : 'dmg');
    // 顿帧：保持受击姿态短暂停住
    await anim(monster, [{ transform: 'translate(0,0) scale(1)' }, { transform: 'translate(10px,0) scale(.94,1.04)' }], { duration: 40, fill: 'forwards' });
    await sleep(reducedMotion() ? 0 : crit ? 120 : 80);   // 顿帧
    if (this.dead || this.ended) { if (this.dead) monster.getAnimations().forEach(a => a.cancel()); return; }
    this.shakeScreen(crit ? 2 : 1);
    await anim(monster, [{ transform: 'translate(10px,0) scale(.94,1.04)' }, { transform: `translate(${crit ? 46 : 30}px,-4px) rotate(4deg)`, offset: 0.35 },
      { transform: 'translate(-6px,0) rotate(-2deg)', offset: 0.7 }, { transform: 'translate(0,0)' }], { duration: 360 });
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  private async heroSidestep(fast = false) {
    const { hero } = this.r;
    if (!reducedMotion()) {
      const parent = hero.parentElement;
      if (parent) {
        const img = this.r.heroImg ?? hero;
        const n = fast ? 2 : 3, dur = fast ? 240 : 420;
        for (let i = 1; i <= n; i++) {
          const g = img.cloneNode(true) as HTMLElement; g.classList.add('afterimage'); g.removeAttribute('data-testid');
          parent.appendChild(g);
          const hb = hero.getBoundingClientRect(), pb = parent.getBoundingClientRect();
          Object.assign(g.style, { left: `${hb.left - pb.left}px`, top: `${hb.top - pb.top}px`, width: `${hb.width}px`, height: `${hb.height}px` });
          const a = g.animate([{ transform: `translateX(${-i * 22}px)`, opacity: 0.55 - i * 0.12 }, { transform: `translateX(${-i * 30}px)`, opacity: 0 }], { duration: dur, delay: i * (fast ? 24 : 40), easing: 'ease-out', fill: 'backwards' });
          const stop = () => { try { a.cancel(); } catch { /* */ } g.remove(); this.fxStops.delete(stop); };
          this.fxStops.add(stop);
          a.finished.then(stop, stop);
        }
      }
    }
    await anim(hero, [{ transform: 'translate(0,0)' }, { transform: 'translate(-70px,-10px) skewX(8deg)', offset: 0.4 }, { transform: 'translate(-70px,0)', offset: 0.7 }, { transform: 'translate(0,0)' }], { duration: fast ? 240 : 420 });
  }
  /** 闪避：快速后跳 + 3 道残影 */
  async dodge() {
    if (this.dead) return;
    sfx('dodge');
    await this.heroSidestep(false);
    if (this.dead) return;
    this.float(this.r.hero, '闪避', 'miss');
  }
  /** 对方攻击落空 / 我方幸运闪避反击 */
  async dodgeMonster(opts: { heavy?: boolean; perfect?: boolean; counter?: boolean; fast?: boolean } = {}) {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    const fast = !!opts.fast;
    const hc = center(hero, stage);
    let dist = Math.min(this.distance() * 0.7 * this.dashK, 140);
    if (this.dashK < 1) { const sr = stage.getBoundingClientRect(), mr = (this.monSheets?.player.box ?? monster).getBoundingClientRect(); dist = Math.max(0, Math.min(dist, mr.left - sr.left - 8)); }
    sfx(opts.perfect ? 'perfect_dodge' : 'dodge');
    if (opts.perfect) {
      this.p.burst(hc.x, hc.y, PERFECT_DODGE);
      this.p.ring(hc.x, hc.y, '#ffd54a', 16, 200, 0.35);
      this.float(hero, '⚡ 完美闪避！', 'crit');
    } else {
      this.float(hero, '闪避！', 'miss');
    }
    const ms = this.monSheets;
    if (ms) void ms.player.play(ms.anims.attack).then(ok => { if (ok) this.monIdle(); });
    const monDur = fast ? 250 : opts.heavy ? 480 : 420;
    await Promise.all([
      this.heroSidestep(fast),
      anim(monster, [{ transform: 'translate(0,0)' }, { transform: `translate(${-dist}px,${opts.heavy ? -10 : -4}px)`, offset: 0.45 }, { transform: 'translate(0,0)' }], { duration: monDur, easing: 'ease-in-out' }),
    ]);
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  /** 对方回合答对：打断怪物蓄力 */
  async breakCharge(fast = false) {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    const hc = center(hero, stage), mc = center(monster, stage);
    const lunge = Math.min(80, this.distance() * 0.45);
    await anim(hero, [{ transform: 'translate(0,0)' }, { transform: `translate(${lunge}px,-6px) scale(1.04)`, offset: 0.5 }, { transform: 'translate(0,0)' }], { duration: fast ? 140 : 220 });
    if (this.dead) return;
    this.p.trail(hc.x, hc.y, mc.x, mc.y, CHARGE_BREAK, fast ? 120 : 200);
    sfx('charge_break');
    this.p.burst(mc.x, mc.y, CHARGE_BREAK);
    this.p.ring(mc.x, mc.y, '#ffd54a', 18, 220, 0.32);
    this.float(monster, '⚡ 打断蓄力！', 'crit');
    if (this.monSheets) { const m = this.monSheets; void m.player.play(m.anims.hit).then(ok => { if (ok) this.monIdle(); }); }
    await anim(monster, [{ transform: 'translate(0,0)' }, { transform: 'translate(18px,-4px) rotate(4deg)', offset: 0.4 }, { transform: 'translate(0,0)' }], { duration: fast ? 150 : 260 });
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  /** 对方回合答对：破除怪物护盾企图 */
  async breakShield(fast = false) {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    const mc = center(monster, stage);
    const lunge = Math.min(80, this.distance() * 0.45);
    await anim(hero, [{ transform: 'translate(0,0)' }, { transform: `translate(${lunge}px,-4px)`, offset: 0.5 }, { transform: 'translate(0,0)' }], { duration: fast ? 140 : 220 });
    if (this.dead) return;
    sfx('shield_break');
    this.p.burst(mc.x, mc.y, SHIELD_BREAK);
    this.p.ring(mc.x, mc.y, '#7fd4ff', 18, 220, 0.32);
    this.float(monster, '🛡 破盾！', 'miss');
    await anim(monster, [{ transform: 'translate(0,0)' }, { transform: 'translate(14px,0) scale(.95,1.03)', offset: 0.4 }, { transform: 'translate(0,0)' }], { duration: fast ? 150 : 240 });
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  /** 怪物开启护盾 */
  async monsterShieldUp(val: number) {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    sfx('shield_up');
    this.p.burst(mc.x, mc.y, SHIELD_UP);
    this.p.ring(mc.x, mc.y, '#6ec6ff', 14, 180, 0.35);
    this.float(monster, `🛡 护盾 +${val}`, 'miss');
    await anim(monster, [{ transform: 'scale(1)' }, { transform: 'scale(1.07,.95)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 440 });
  }
  /** 怪物蓄力成功 */
  async monsterCharge() {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    sfx('charge_up');
    this.p.burst(mc.x, mc.y, CHARGE_UP);
    this.float(monster, '⚡ 蓄力！', 'hurt');
    await anim(monster, [{ transform: 'scale(1)' }, { transform: 'translateY(6px) scale(1.08,.92)', offset: 0.45 }, { transform: 'translateY(-4px) scale(1.04,1.05)', offset: 0.75 }, { transform: 'scale(1)' }], { duration: 480 });
  }
  /** 怪物发呆 */
  async monsterIdleSnooze() {
    if (this.dead) return;
    this.float(this.r.monster, '💤 发呆中', 'soft');
    await anim(this.r.monster, [{ transform: 'rotate(0)' }, { transform: 'rotate(-4deg)', offset: 0.35 }, { transform: 'rotate(4deg)', offset: 0.7 }, { transform: 'rotate(0)' }], { duration: 380 });
  }
  /** 控制技能降级怪物意图 */
  async downgradeEffect() {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    sfx('downgrade');
    this.p.burst(mc.x, mc.y - mc.h * 0.15, DOWNGRADE);
    this.float(monster, '⬇ 招式变弱', 'miss');
    await anim(monster, [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(10px) scale(.96)', offset: 0.45 }, { transform: 'translateY(0) scale(1)' }], { duration: 340 });
  }
  /** Boss 突破第一阶段线 / 狂暴变身（无全屏白闪） */
  async bossPhaseBreak(rage: boolean) {
    if (this.dead) return;
    const { monster, stage } = this.r;
    const mc = center(monster, stage);
    sfx('phase_break');
    this.p.burst(mc.x, mc.y, PHASE_BREAK);
    this.p.ring(mc.x, mc.y, '#b07cff', 20, 260, 0.42);
    if (rage) this.shakeScreen(1.5);
    const target = (monster.querySelector('.breathe') as HTMLElement | null) ?? monster;
    await anim(target, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 420 });
  }
  /** 怪物出手：后仰蓄力 → 扑向主角 → 主角受击 → 回位 */
  async monsterAttack(taken: number, onImpact?: () => void, opts?: { heavy?: boolean; guarded?: boolean }) {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    let dist = this.distance() * this.dashK;
    if (this.dashK < 1) { const sr = stage.getBoundingClientRect(), mr = (this.monSheets?.player.box ?? monster).getBoundingClientRect(); dist = Math.max(0, Math.min(dist, mr.left - sr.left - 8)); }   // r16：宽怪物冲刺按宽度缩短、不冲出战斗区
    sfx('monster_attack');
    const ms = this.monSheets;
    // 序列帧：伤害对齐 attack 的 hit_frame（第 5 帧）
    const atHit = ms ? new Promise<void>(r => { void ms.player.play(ms.anims.attack, f => { if (f >= ms.hitFrame) r(); }).then(ok => { r(); if (ok) this.monIdle(); }); }) : Promise.resolve();
    const windup = opts?.heavy ? 'translate(26px,8px) scale(1.12,.88)' : 'translate(22px,6px) scale(1.06,.92)';
    await anim(monster, [{ transform: 'translate(0,0) scale(1)' }, { transform: windup }], { duration: 220, fill: 'forwards' });
    if (this.dead) { this.cancelWaapi(); return; }
    await anim(monster, [{ transform: windup }, { transform: `translate(${-dist * 0.8}px,-20px) scale(1.05)`, offset: 0.7 }, { transform: `translate(${-dist}px,0) scale(1)` }],
      { duration: 220, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' });
    if (this.dead) { this.cancelWaapi(); return; }
    await atHit;
    if (this.dead) { this.cancelWaapi(); return; }
    if (taken > 0) {
      sfx('player_hurt');
      const hc = center(hero, stage); this.p.burst(hc.x + hc.w * 0.15, hc.y, MONSTER_HIT);
      if (opts?.guarded) {
        sfx('guard_block');
        this.p.burst(hc.x, hc.y, GUARD_BLOCK);
        this.float(hero, '🛡 护体减伤', 'miss');
      }
      onImpact?.();
      this.float(hero, `-${taken}`, 'hurt');
      hero.classList.add('hurt');
      this.shakeScreen(opts?.heavy ? 1.6 : 1);
      if (this.sheets) { const sh = this.sheets; void sh.player.play(sh.anims.hit).then(ok => { if (ok) this.idle(); }); }
      await anim(hero, [{ transform: 'translate(0,0)' }, { transform: 'translate(-28px,0) rotate(-6deg)', offset: 0.3 }, { transform: 'translate(6px,0) rotate(2deg)', offset: 0.7 }, { transform: 'translate(0,0)' }], { duration: 360 });
      hero.classList.remove('hurt');
    } else { onImpact?.(); this.float(monster, '护盾', 'miss'); }
    if (this.dead || this.ended) { monster.getAnimations().forEach(a => a.cancel()); return; }
    await anim(monster, [{ transform: `translate(${-dist}px,0)` }, { transform: 'translate(0,0)' }], { duration: 300, easing: 'ease-in-out' });
    if (!this.dead && !this.ended) monster.getAnimations().forEach(a => a.cancel());
  }
  async victory() {
    if (this.dead) return;
    this.ended = true;
    const { hero, monster, stage } = this.r;
    sfx('victory');
    const mc = center(monster, stage);
    this.p.burst(mc.x, mc.y, signatureOf('').impact);
    const ms = this.monSheets;
    if (ms) { await ms.player.play(ms.anims.defeat); if (this.dead) return; ms.player.box.style.visibility = 'hidden'; monster.style.opacity = '0'; }   // defeat 8 帧不循环，播完隐藏
    else await anim(monster, [{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: 'translate(30px,10px) rotate(12deg)', opacity: 0.8, offset: 0.3 }, { transform: 'translate(60px,60px) rotate(30deg) scale(.6)', opacity: 0 }], { duration: 700, fill: 'forwards' });
    if (this.dead) return;
    const hc = center(hero, stage);
    this.p.burst(hc.x, hc.y - 60, CONFETTI, -Math.PI / 2);
    await anim(hero, [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-50px) scale(1.08)', offset: 0.4 }, { transform: 'translateY(0) scale(1)', offset: 0.7 }, { transform: 'translateY(-14px)', offset: 0.85 }, { transform: 'translateY(0)' }], { duration: 800 });
    if (this.dead) return;
    await sleep(300);
  }
  async defeat() {
    if (this.dead) return;
    this.ended = true;
    const { hero } = this.r;
    sfx('defeat');
    this.r.stage.classList.add('defeated');
    await anim(hero, [{ transform: 'translateY(0) rotate(0)', opacity: 1 }, { transform: 'translateY(10px) rotate(-8deg)', opacity: 0.9, offset: 0.3 }, { transform: 'translateY(28px) rotate(-14deg) scale(.92)', opacity: 0.55 }], { duration: 750, fill: 'forwards' });   // 倒地 ≤0.8 s（策划 r7）
  }
  /** 复活：站起来 */
  recover() { if (this.dead) return; this.ended = false; this.r.stage.classList.remove('defeated'); this.r.hero.getAnimations().forEach(a => a.cancel()); this.r.monster.getAnimations().forEach(a => a.cancel()); this.r.hero.style.opacity = ''; this.r.hero.classList.remove('hurt', 'glowing'); this.r.monster.style.opacity = ''; this.idle(); this.monIdle(); }

  /* ---------- 幼儿园：柔和版（无白闪 / 无震屏 / 无伤害数字） ---------- */
  async kinderCorrect() {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    sfx('soft_pop');
    const hc = center(hero, stage), mc = center(monster, stage);
    this.sheetFx('heal_star', hc.x, hc.y + hc.h / 2, 0.7);
    if (this.sheets) { const sh = this.sheets; void sh.player.play(sh.anims.attack).then(ok => { if (ok) this.idle(); }); }
    await anim(hero, [{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(6px) scale(1.06,.94)', offset: 0.25 }, { transform: 'translateY(-42px) scale(.97,1.04)', offset: 0.6 }, { transform: 'translateY(0)' }], { duration: 520 });
    if (this.dead) return;
    this.p.trail(hc.x, hc.y - 40, mc.x, mc.y - 20, SOFT_STARS, 420);
    await sleep(reducedMotion() ? 0 : 420);
    if (this.dead) return;
    if (!this.sheetFx('heal_star', mc.x, mc.y + mc.h / 2, 0.7)) this.p.burst(mc.x, mc.y - 20, SOFT_STARS); else this.p.burst(mc.x, mc.y - 20, { ...SOFT_STARS, count: 8 });
    this.p.ring(mc.x, mc.y - 20, '#ffe9a8', 14, 150, 0.35);
    this.float(monster, '⭐ +1', 'soft');
    await anim(monster, [{ transform: 'translateY(0) rotate(0) scale(1)' }, { transform: 'translateY(-26px) rotate(-6deg) scale(1.05)', offset: 0.4 }, { transform: 'translateY(0) rotate(4deg)', offset: 0.75 }, { transform: 'rotate(0)' }], { duration: 700 });
  }
  async kinderRetry() {
    if (this.dead) return;
    // 轻轻歪头，不是「受伤」
    await anim(this.r.hero, [{ transform: 'rotate(0)' }, { transform: 'rotate(-7deg)', offset: 0.3 }, { transform: 'rotate(5deg)', offset: 0.65 }, { transform: 'rotate(0)' }], { duration: 600 });
  }
  async kinderFinale() {
    if (this.dead) return;
    const { hero, monster, stage } = this.r;
    sfx('soft_cheer');
    const hc = center(hero, stage), mc = center(monster, stage);
    this.p.burst((hc.x + mc.x) / 2, Math.min(hc.y, mc.y) - 60, SOFT_CONFETTI, -Math.PI / 2);
    // r16：宽 Boss 按宽度缩短走近距离（dashK），并且整只怪物（序列帧框）不出战斗区
    let dx = -(mc.x - hc.x) * 0.45 * this.dashK;
    if (this.dashK < 1) { const sr = stage.getBoundingClientRect(), mr = (this.monSheets?.player.box ?? monster).getBoundingClientRect(); dx = Math.min(Math.max(dx, sr.left + 8 - mr.left), sr.right - 8 - mr.right); }
    await Promise.all([
      anim(monster, [{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px) translateY(-20px)`, offset: 0.5 }, { transform: `translateX(${dx}px)` }], { duration: 900, fill: 'forwards' }),
      anim(hero, [{ transform: 'translateY(0)' }, { transform: 'translateY(-30px)', offset: 0.3 }, { transform: 'translateY(0)', offset: 0.6 }, { transform: 'translateY(-16px)', offset: 0.8 }, { transform: 'translateY(0)' }], { duration: 900 }),
    ]);
    await sleep(500);
  }
}
