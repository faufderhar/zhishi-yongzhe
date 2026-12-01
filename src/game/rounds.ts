/* D6 轮流回合引擎（实现规格 v0.3.6）+ 角色技能随机释放（v0.3.7）。纯函数，UI 与模拟测试共用 */
import type { Character } from './characters';
import type { LevelKind, Band } from './grades';
import { ROUND, LOW_GRADE_PATTERN, DIFF_MULT, comboMult, DODGE_CAP, DODGE_PER_FOCUS, DODGE_BONUS_CAP, FOCUS_MAX, FOCUS_DMG, ENERGY_CAP,
  WEAK, AFFINITY, CARDS, cardOut, CARD_K, INNER_CAP, CHALLENGE, WAGER, HURT_CAP, MULTI_STEP, REVIVE, LEVEL_UP, SKILL, BOSS_PHASES_BY_GRADE, type RoundMode, type MIntent, type RoundMonster } from './balance';
import { passive as PASSIVE } from './characters';
import { roll, newRoll, tickCd, type SkillRoll, type SkillDef, type SkillSeg } from './skills';

export type Side = 'P' | 'M';
export type CardKind = keyof typeof CARDS;
/** r15.4.2：押注 = 我方回合看题前打开的开关（true = 押） */
export type Wager = boolean;
export interface RState {
  mode: RoundMode; seg: SkillSeg; kind: LevelKind; def: RoundMonster; shieldVal: number; baseDodge: number; perfectOn: boolean;
  side: Side; turn: number; cap: number;
  playerHp: number; playerMax: number; atk: number;
  monsterHp: number; monsterMax: number; shield: number; chargeBroken: boolean; mi: number; pattern: MIntent[];
  /** 控制技能：把怪物下一个意图降级（不推进循环索引） */
  intentMod: MIntent | null;
  combo: number; focus: number; energy: number; comboGuardUsed: boolean;
  /** 护体：下一次受伤只受 70%（×0.7），不叠加 */
  guard: boolean; /** 当前没有负面状态来源：silenced / debuffs 只会被清，不会被加（r17-13） */ silenced: number; debuffs: number; sk: SkillRoll;
  over: null | 'win' | 'lose' | 'retreat'; revived: boolean; noDeath: boolean;
  /** D14：Boss 二阶段「怒」 */
  rage?: boolean;
}
/** 怪物当前攻击（二阶段 ×1.2 四舍五入）；r10：蓄力重击按基础攻击 ×2，不叠加怒气 */
export const monAtk = (s: RState) => s.rage && s.def.rage ? Math.round(s.def.atk * s.def.rage) : s.def.atk;
export const roundModeOf = (band: Band): RoundMode | null => band === 'G2' || band === 'G3' ? 'p36' : band === 'J' ? 'j' : band === 'H' ? 'h' : null;
const SEG_OF: Record<RoundMode, SkillSeg> = { p36: 'P36', j: 'J', h: 'H' };
/* r16 R-13（/workspace/playtest/sim/R13_高一模拟.md §4）：Boss 两阶段弱点。
   grade ≤ 10（及非数字年级）→ null = 不动（balance.ts 现值：数学 / 化学）；
   grade ≥ 11 已选科 → 一阶段 = 本关科目，二阶段 = 已选科目里另一个（首选 → 再选按勾选顺序 → 语数英诗词）；
   grade ≥ 11 未选科 → 两阶段都没有弱点。倍率仍 × WEAK（1.5），HP / 攻击 / 回合上限不变。 */
import { isAllSubjects, type Electives } from './electives';
export type { Electives };
export const CORE_SUBJECTS = ['语文', '数学', '英语', '诗词'];
export function bossWeak(grade: string | undefined, subject: string | undefined, el?: Electives | null): [string | undefined, string | undefined] | null {
  const g = Number(grade); if (!grade || !Number.isFinite(g) || g <= 10) return null;
  if (isAllSubjects(el)) return [undefined, undefined];   // r16.1：「还没选科（全科）」→ 两阶段都没有弱点
  const picked = [el?.first, ...(el?.second ?? [])].filter((x): x is string => !!x);
  if (!picked.length) return [undefined, undefined];
  return [subject, [...picked, ...CORE_SUBJECTS].find(x => x !== subject)];
}
/** r17.1：命中 BOSS_PHASES_BY_GRADE 的年级，Boss 换成该年级的两阶段 HP（总 HP = 两段之和），弱点 / 攻击 / 回合上限不变 */
export function bossForGrade(def: RoundMonster, grade?: string): RoundMonster {
  const o = grade != null ? BOSS_PHASES_BY_GRADE[String(grade)] : undefined;
  if (!o || !def.phases) return def;
  return { ...def, hp: o[0] + o[1], phases: [{ ...def.phases[0], hp: o[0] }, { ...def.phases[1], hp: o[1] }] };
}
export function newRound(mode: RoundMode, kind: LevelKind, opts: { lowGrade?: boolean; level?: number; noDeath?: boolean; weak?: [string | undefined, string | undefined] | null; grade?: string } = {}): RState {
  const S = ROUND[mode], def0 = bossForGrade(S.monsters[kind], opts.grade), def = opts.weak && def0.phases ? { ...def0, phases: def0.phases.map((p, i) => ({ ...p, weak: opts.weak![i] })) } : def0, lv = Math.min(LEVEL_UP.max, Math.max(1, opts.level ?? 1)) - 1;
  const pattern = opts.lowGrade ? LOW_GRADE_PATTERN : def.pat;
  const hp = S.player.hp + lv * LEVEL_UP.hp;
  return { mode, seg: SEG_OF[mode], kind, def: opts.lowGrade ? { ...def, pat: LOW_GRADE_PATTERN, half: undefined } : def, shieldVal: S.shield, baseDodge: S.dodge, perfectOn: S.perfect,
    side: 'P', turn: 0, cap: def.cap, playerHp: hp, playerMax: hp, atk: S.player.atk + lv * LEVEL_UP.atk,
    monsterHp: def.hp, monsterMax: def.hp, shield: 0, chargeBroken: false, mi: 0, pattern, intentMod: null,
    combo: 0, focus: 0, energy: 0, comboGuardUsed: false, guard: false, silenced: 0, debuffs: 0, sk: newRoll(),
    over: null, revived: false, noDeath: !!opts.noDeath };
}
/** 下一个对方回合的意图（控制技能降级优先；Boss 半血后从下一个意图起换循环） */
export function nextIntent(s: RState): MIntent { return s.intentMod ?? s.pattern[s.mi % s.pattern.length]; }
export const baseIntent = (s: RState): MIntent => s.pattern[s.mi % s.pattern.length];
export const downgrade = (it: MIntent): MIntent => it === 'heavy' ? 'atk' : 'idle';
export const phaseOf = (s: RState) => s.def.phases && s.monsterHp <= s.def.phases[1].hp ? 1 : 0;
export const weakOf = (s: RState) => s.def.phases?.[phaseOf(s)].weak;
export function intentLabel(s: RState) {
  const it = nextIntent(s), A = monAtk(s), down = !!s.intentMod;
  const tag = down ? ' ↓' : '';
  switch (it) {
    case 'idle': return { icon: '💤', short: '💤 发呆' + tag, grey: true, down, long: '怪物被技能打乱了，下次对方回合它会发呆，不会攻击！' };
    case 'atk': return { icon: '⚔', short: `⚔ ${A}${tag}`, grey: down, down, long: down ? `重击被降级了，只剩普通攻击 ${A} 点。答对就能闪开。` : `怪物要攻击了！对方回合答对就能闪开，答错会受到 ${A} 点伤害。` };
    case 'charge': return { icon: '⚡', short: '⚡ 蓄力', grey: false, down, long: '怪物在蓄力，下次会放重击（×2）！这题答对能打断它。' };
    case 'heavy': return s.chargeBroken
      ? { icon: '💥', short: `💥 ${A}`, grey: true, down, long: `蓄力被你打断了，重击只剩 ${A} 点。` }
      : { icon: '💥', short: `💥 ${2 * s.def.atk}`, grey: false, down, long: `重击来了！答对闪开，答错受到 ${2 * s.def.atk} 点伤害。` };
    case 'shield': return { icon: '🛡', short: `🛡 要开盾`, grey: false, down, long: `怪物想开护盾！答对就能破盾，答错的话怪物开盾：你下一次攻击少 ${s.shieldVal} 点伤害。` };
  }
}

export interface RInput {
  correct: boolean; partial?: boolean; subject: string; difficulty: number;
  fast?: boolean;          // 对方回合用时 ≤ 时限一半
  card?: CardKind; wager?: Wager;   // r15.4.2：只在我方回合有效
  rng?: () => number;      // 闪避判定 + 技能判定（可注入种子）
  stepIndex?: number;      // 多步题第几小问（0 起）；仅我方回合；技能只在第 0 小问判定
  forceSkill?: SkillDef | null; // 多步题后续小问沿用第一小问的技能
  noSkill?: boolean;       // 模拟专用：关闭随机技能
  simSkillMult?: number;   // 模拟专用：通用技能倍率
  challenge?: boolean;     // D14 初一挑战题：答对内层 ×1.5；答错不能闪避、反击 ×1.5
}
export interface ROut { side: Side; intent?: MIntent; dealt: number; hits: number[]; taken: number; dodged: boolean; perfect: boolean; healed: number;
  energyGain: number; skill: SkillDef | null; guardUsed: boolean; brokeCharge: boolean; brokeShield: boolean; gotShield: boolean; review: boolean; text: string; downgraded?: [MIntent, MIntent]; partial?: boolean; phaseShift?: boolean; capped?: boolean; /** r15.4.3 学霸：内层加成（连击×专注×技能×题卡×挑战×押注）封顶前 / 实际用到的倍率；只在真的被 ×1.8 截掉时才有 */ capInfo?: { parts?: [string, number][]; raw: number; used: number }; /** r15.4.3：这一题押了注（我方回合） */ bet?: boolean; /** r15.4.3：我方回合答错反击的倍率明细（题卡 / 押注 / 挑战 / 护体） */ hurtInfo?: { base: number; parts: [string, number][] }; rage?: boolean; absorbed?: number /* r15.4.1：本次攻击被怪物护盾挡掉的点数 */; /** r16 D15：我方答对命中的加成明细（只用于显示） */ dmg?: DmgInfo }

/** D14：返回外层伤害（固定倍率、多步段倍率，不封顶）与内层倍率（连击×专注×题卡×挑战×押注，技能另乘后统一封顶 ×1.8）。r15.4.2：押注 ×1.25 改进内层，和重击卡一起也不超过 ×1.8 */
export function calcParts(s: RState, c: Character, i: RInput) {
  const card = CARDS[i.card ?? 'std'];
  let outer = s.atk * (DIFF_MULT[i.difficulty] ?? 1) * (i.subject === c.major ? AFFINITY : 1) * (weakOf(s) === i.subject ? WEAK : 1);
  if (PASSIVE.mathBonus(c) && i.subject === '数学') outer *= 1.1;
  if (i.stepIndex != null) outer *= MULTI_STEP[Math.min(i.stepIndex, MULTI_STEP.length - 1)];
  const inner = comboMult(s.combo) * (1 + FOCUS_DMG * s.focus) * cardOut(card.out, i.difficulty) * (i.challenge ? CHALLENGE.out : 1) * (i.wager && s.side === 'P' ? WAGER.out : 1) * (i.simSkillMult ?? 1);
  return { outer, inner };
}
/** r15.4.4 学霸：内层加成逐项写来源（结果里「加成：连击 ×1.4 × 重击卡 ×1.5 × 押注 ×1.25 = ×2.63，已到上限，按 ×1.8 算」）。乘积 = calcParts 的 inner（不含技能） */
export function innerParts(s: RState, i: RInput): [string, number][] {
  const card = CARDS[i.card ?? 'std']; const P: [string, number][] = [];
  const cm = comboMult(s.combo); if (cm !== 1) P.push([`连击${s.combo}`, cm]);
  if (s.focus) P.push([`专注${s.focus}`, 1 + FOCUS_DMG * s.focus]);
  const co = cardOut(card.out, i.difficulty); if (co !== 1) P.push([card.label + '卡', co]);
  if (i.challenge) P.push(['挑战', CHALLENGE.out]);
  if (i.wager && s.side === 'P') P.push(['押注', WAGER.out]);
  if (i.simSkillMult && i.simSkillMult !== 1) P.push(['技能', i.simSkillMult]);
  return P;
}
/** r16 D15：命中加成明细（只用于显示；数值来自 calcParts，和实际结算同一套）。
    outer = 不封顶（主修 / 被动 / 克制 / 多步题；难度单列在 diff），inner = 封顶（连击 / 专注 / 题卡 / 挑战题 / 押注 / 技能）。
    per = 每段护盾抵扣前的伤害（引擎同样 max(1, round)）；hits 段数；half 漏选 ×0.5 */
export interface DmgInfo { atk: number; diff: number; outer: [string, number][]; base: number; inner: [string, number][]; innerRaw: number; innerUsed: number; capped: boolean; per: number; hits: number; half?: boolean; skill?: string;
  /** r17.1 D15 §6.3：只用于显示——outer 里哪一项是角色被动（短名）；题卡的基础值 / 难度 / 生效比例；多段技能每段倍率 */
  passive?: string; card?: { name: string; base: number; d: number; k: number }; multi?: { hits: number; perHit: number } }
/** 被动在摘要里用角色短名：「数理骑士·阿算」→「阿算」 */
export const shortName = (c: { name: string }) => c.name.split('·').pop()!;
export function dmgInfo(s: RState, c: Character, i: RInput, skillM = 1, skillName?: string, hits = 1, half = false): DmgInfo {
  const { outer, inner } = calcParts(s, c, i); const diff = DIFF_MULT[i.difficulty] ?? 1; const O: [string, number][] = [];
  const math = PASSIVE.mathBonus(c) && i.subject === '数学';
  if (i.subject === c.major) O.push(['主修', AFFINITY]);
  if (math) O.push([shortName(c), 1.1]);   // r17.1 D15 §6.2 B：主修和被动分开列（不再合成 ×1.32）
  if (weakOf(s) === i.subject) O.push(['克制', WEAK]);
  if (i.stepIndex != null) { const m = MULTI_STEP[Math.min(i.stepIndex, MULTI_STEP.length - 1)]; if (m !== 1) O.push(['多步题', m]); }
  const card = CARDS[i.card ?? 'std']; const I: [string, number][] = [];
  const cm = comboMult(s.combo); if (cm !== 1) I.push(['连击', cm]);
  if (s.focus) I.push(['专注', 1 + FOCUS_DMG * s.focus]);
  const co = cardOut(card.out, i.difficulty); if (co !== 1) I.push([card.label + '卡', co]);
  const cardSrc = co !== 1 ? { name: card.label + '卡', base: card.out, d: i.difficulty, k: i.difficulty >= 3 ? 1 : CARD_K[i.difficulty] ?? 0.5 } : undefined;
  if (i.challenge) I.push(['挑战题', CHALLENGE.out]);
  if (i.wager && s.side === 'P') I.push(['押注', WAGER.out]);
  if (i.simSkillMult && i.simSkillMult !== 1) I.push(['技能', i.simSkillMult]);
  if (skillM !== 1) I.push(['技能', skillM]);
  const raw = inner * skillM, used = Math.min(INNER_CAP, raw);
  return { atk: s.atk, diff, outer: O, base: outer, inner: I, innerRaw: raw, innerUsed: used, capped: raw > INNER_CAP + 1e-9, per: half ? r1(outer * Math.min(INNER_CAP, inner) * 0.5) : r1(outer * used), hits, half: half || undefined, skill: skillName,
    passive: math ? shortName(c) : undefined, card: cardSrc, multi: hits > 1 && skillM !== 1 ? { hits, perHit: skillM } : undefined };
}
/** 无技能时的伤害（封顶后） */
export function calcD(s: RState, c: Character, i: RInput) { const { outer, inner } = calcParts(s, c, i); return outer * Math.min(INNER_CAP, inner); }
const r1 = (x: number) => Math.max(1, Math.round(x));
function shiftPattern(s: RState, pat: MIntent[]) {
  s.pattern = pat; s.mi = 0;
  if (s.intentMod && s.intentMod !== 'idle' && pat.length) {
    const nxt = pat[0];
    s.intentMod = nxt === 'idle' ? null : downgrade(nxt);
  }
}
/** 命中：护盾依次抵扣（多段时剩余护盾留给下一段）；pierce 不扣护盾、护盾不变 */
function hit(s: RState, d: number, pierce = false, o?: ROut) {
  if (o?.phaseShift) return 0;   // 本击已打破第一阶段：同一次攻击的后续段不再结算
  const ab = pierce ? 0 : Math.min(s.shield, d);
  if (!pierce) s.shield -= ab;
  if (o && ab > 0) o.absorbed = (o.absorbed ?? 0) + ab;
  let dealt = d - ab;
  // 高一 Boss 两阶段（策划裁定 7）：第二阶段从 phases[1].hp 开始，溢出不带入（Boss补测裁定_r17 §2）
  if (s.def.phases && phaseOf(s) === 0) { const floor = s.def.phases[1].hp; if (s.monsterHp - dealt <= floor) { dealt = s.monsterHp - floor; s.monsterHp = floor; if (o) o.phaseShift = true; s.shield = 0;
    // D14：Boss 怒了——换循环（从头开始），攻击 ×1.2
    if (s.def.half) shiftPattern(s, s.def.half);
    if (s.def.rage) { s.rage = true; if (o) o.rage = true; }
    return dealt; } }
  s.monsterHp = Math.max(0, s.monsterHp - dealt); return dealt;
}

/** 结算一个回合（每回合 1 题）。多步题：每小问调一次，传 stepIndex，最后一小问或答错时 endTurn=true */
export function resolveRound(prev: RState, c: Character, i: RInput, endTurn = true): [RState, ROut] {
  const s: RState = { ...prev }; const rng = i.rng ?? Math.random;
  const o: ROut = { side: s.side, dealt: 0, hits: [], taken: 0, dodged: false, perfect: false, healed: 0, energyGain: 0, skill: null, guardUsed: false, brokeCharge: false, brokeShield: false, gotShield: false, review: false, text: '' };
  // 多选漏选（策划裁定 6）：不算答对；不判技能 / 完美闪避 / 专注 / 能量，连击不变
  const bet = !!i.wager && s.side === 'P';   // r15.4.2：押注只在我方回合；押了以后半对按答错
  if (bet) o.bet = true;
  const part = !!i.partial && i.correct && !bet; const ok = i.correct && !i.partial; if (part) o.partial = true;
  if (ok) {
    s.combo++; const g = 1 + (s.combo === 3 ? 1 : 0) + (bet ? WAGER.energy : 0); o.energyGain = Math.min(ENERGY_CAP, s.energy + g) - s.energy; s.energy += o.energyGain;
    if (PASSIVE.heal(c) && i.subject === c.major) {   // r14：墨墨回血只在语文题
    const h = Math.min(3, s.playerMax - s.playerHp); s.playerHp += h; o.healed = h; }
  } else if (part) { /* 连击、能量不变 */ } else if (PASSIVE.comboGuard(c) && !s.comboGuardUsed && s.combo > 0) s.comboGuardUsed = true; else s.combo = 0;
  // 技能判定：能量 +1 之后；只有答对；多步题只在第一小问
  let sk: SkillDef | null = i.forceSkill ?? null;
  if (ok && !i.noSkill && i.forceSkill === undefined && (i.stepIndex ?? 0) === 0) {
    const [r, k] = roll(s.sk, { seg: s.seg, major: c.major, side: s.side, correct: true, energy: s.energy, silenced: s.silenced > 0, rng });
    s.sk = r; sk = k; if (k) s.energy = 0;
  }
  o.skill = ok ? sk : null;
  const hurtMult = (...m: number[]) => Math.min(HURT_CAP, m.reduce((a, b) => a * b, 1));
  const guardMult = () => s.guard ? SKILL.guardHurt : 1;
  const takeHurt = (base: number, ...m: number[]) => { const t = r1(base * hurtMult(...m) * guardMult()); if (s.guard) { s.guard = false; o.guardUsed = true; } return t; };
  if (s.side === 'P') {
    const card = CARDS[i.card ?? 'std'];
    if (ok) {
      const { outer, inner } = calcParts(s, c, i);
      const e = sk?.effect;
      /* r15.4.3 学霸：封顶只管内层（连击×专注×技能×题卡×挑战×押注）；难度、主修 ×1.2、算算/阿算数学 +10%、Boss 弱点 ×1.5 是外层，按 D14 规格不封顶。
         只有内层 × 技能真的超过 ×1.8 被截掉时才记 capped / capInfo（「加成到顶」提示只在这时弹） */
      const capM = (m: number) => { const raw = inner * m; if (raw > INNER_CAP + 1e-9) { o.capped = true; o.capInfo = { raw: Math.max(raw, o.capInfo?.raw ?? 0), used: INNER_CAP, parts: [...innerParts(s, i), ...(m !== 1 ? [[sk?.name ? `技能「${sk.name}」` : '技能', m] as [string, number]] : [])] }; } return Math.min(INNER_CAP, raw); };
      { const m = e === 'A2H' ? SKILL.atk.A2H : e === 'A14' ? SKILL.atk.A14 : e === 'A13P' ? SKILL.atk.A13P : e === 'A125C' ? SKILL.atk.A125C : 1; o.dmg = dmgInfo(s, c, i, m, sk?.name, e === 'A2H' ? 2 : 1); }   // r16 D15
      if (e === 'A2H') { for (let k = 0; k < 2; k++) { const d = hit(s, r1(outer * capM(SKILL.atk.A2H)), false, o); o.hits.push(d); o.dealt += d; } }
      else { const m = e === 'A14' ? SKILL.atk.A14 : e === 'A13P' ? SKILL.atk.A13P : e === 'A125C' ? SKILL.atk.A125C : 1; const d = hit(s, r1(outer * capM(m)), e === 'A13P', o); o.hits.push(d); o.dealt = d; }
      if (e !== 'A13P' && o.hits.length) s.shield = 0;   // 护盾挡完这一击（或多段）后清零，不叠加
      if (e === 'A125C' && (i.stepIndex ?? 0) === 0) s.combo++;   // 连击 +1 只在第 0 小问触发，避免多步题每小问重复 +1
      o.text = o.dealt ? (o.absorbed ? `⚔ 攻击命中！（怪物护盾挡掉 ${o.absorbed} 点）` : '⚔ 攻击命中！') : '⚔ 被护盾挡住了';   /* r15.4.1 学霸：写明护盾挡掉多少 */
    } else if (part) {   // 我方回合漏选：50% 伤害，不反击
      { const { inner } = calcParts(s, c, i); if (inner > INNER_CAP + 1e-9) { o.capped = true; o.capInfo = { raw: inner, used: INNER_CAP, parts: innerParts(s, i) }; } }
      o.dmg = dmgInfo(s, c, i, 1, undefined, 1, true);   // r16 D15
      const d = hit(s, r1(calcD(s, c, i) * 0.5), false, o); o.hits.push(d); o.dealt = d; s.shield = 0;
      o.text = '漏选：只造成一半伤害，怪物没有反击';
    } else {
      const dodge = bet || i.challenge ? 0 : Math.min(DODGE_CAP, s.baseDodge + DODGE_PER_FOCUS * s.focus + Math.min(DODGE_BONUS_CAP, 0));
      if (rng() < dodge) { o.dodged = true; o.text = `没打中！还好躲开了怪物的反击（闪避几率 ${Math.round(dodge * 100)}%）`;   /* r14.1 学霸：恢复 r12 文案，只附上几率 */ }   // r12：我方回合答错是「没打中」
      else {
        const cc = i.stepIndex != null ? CARDS.heavy : card, gd = s.guard;
        o.taken = takeHurt(monAtk(s), cc.ctr, bet ? WAGER.ctr : 1, i.challenge ? CHALLENGE.ctr : 1);
        /* r15.4.3 学霸：反击倍率写明。意图上的数是怪物基础攻击；轻击 ×0.8 × 押注 ×1.25 = ×1，所以「轻击 · 押注」押错受到的数和意图一样 */
        const parts: [string, number][] = [];
        if (cc.ctr !== 1) parts.push([cc.label + '卡', cc.ctr]);
        if (bet) parts.push(['押注', WAGER.ctr]);
        if (i.challenge) parts.push(['挑战', CHALLENGE.ctr]);
        if (gd) parts.push(['护体', SKILL.guardHurt]);
        o.hurtInfo = { base: monAtk(s), parts };
        o.text = bet && i.correct && i.partial ? '押注时半对算答错：押注失手，反击 ×1.25，闪不开！' : bet ? '押注失手：反击 ×1.25，闪不开！' : '怪物反击！';
      }
    }
    if (endTurn || !ok) s.focus = 0;   // 我方回合结束时专注清零
  } else {
    const it = nextIntent(s); o.intent = it; s.mi++; s.intentMod = null;
    if (ok) {
      if (s.perfectOn && i.fast) { o.perfect = true; s.focus = Math.min(FOCUS_MAX, s.focus + 1); if (s.debuffs) s.debuffs--; }
      if (it === 'charge') { s.chargeBroken = true; o.brokeCharge = true; o.text = '⚡ 打断了蓄力！'; }
      else if (it === 'heavy') { s.chargeBroken = false; o.text = '💥 闪开了重击！'; }
      else if (it === 'shield') { o.brokeShield = true; o.text = '🛡 破盾成功！'; }
      else if (it === 'idle') o.text = '💤 怪物在发呆';
      else o.text = '闪避成功！';
      if (o.perfect) o.text = '完美闪避！' + o.text.replace('闪避成功！', '');
    } else {
      const m = part ? 0.5 : 1;   // 对方回合漏选：按答错结算，受到伤害减半
      /* r15.4.4 学霸：对方回合受到的伤害也逐项写来源（基础 = 意图上的数） */
      const eParts = (): [string, number][] => [...(part ? [['漏选减半', 0.5] as [string, number]] : []), ...(s.guard ? [['护体', SKILL.guardHurt] as [string, number]] : [])];
      if (it === 'atk') { const ep = eParts(); o.taken = takeHurt(monAtk(s), m); o.hurtInfo = { base: monAtk(s), parts: ep }; o.text = '被攻击了'; }
      else if (it === 'heavy') { const ep = eParts(), full = !s.chargeBroken; o.taken = takeHurt(full ? 2 * s.def.atk : monAtk(s), m); o.hurtInfo = full ? { base: s.def.atk, parts: [['蓄力重击', 2], ...ep] } : { base: monAtk(s), parts: ep }; s.chargeBroken = false; o.text = '💥 被重击了'; }
      else if (it === 'charge') { s.chargeBroken = false; o.text = '⚡ 怪物蓄力成功，下次重击 ×2'; }
      else if (it === 'shield') { s.shield = s.shieldVal; o.gotShield = true; o.text = `🛡 怪物开了护盾：你下一次攻击少 ${s.shieldVal} 点伤害（这回合它没攻击）`; }
      else o.text = '💤 怪物在发呆，没有攻击';
      if (part) o.text = '漏选：' + o.text + (o.taken ? '（伤害减半）' : '');
    }
    // 守护池技能（对方回合答对后生效）
    if (ok && sk) {
      if (sk.effect === 'G70') s.guard = true;
      else if (sk.effect === 'H5') { const h = Math.min(Math.round(s.playerMax * SKILL.healPct), s.playerMax - s.playerHp); s.playerHp += h; o.healed += h; }
      // r17-13：F1 的「解除负面状态」（debuffs-- / silenced = 0）当前没有负面状态来源（debuffs / silenced 没有地方会加），只留着不改逻辑；卡面只写「专注 +1」
      else if (sk.effect === 'F1') { if (s.debuffs) s.debuffs--; s.silenced = 0; s.focus = Math.min(FOCUS_MAX, s.focus + 1); }
      else if (sk.effect === 'C') {
        const from = baseIntent(s), to = downgrade(from);
        if (from === 'charge') s.chargeBroken = true;   // ⚡ 取消后，后面的 💥 按「已打断」处理
        s.intentMod = to; o.downgraded = [from, to];
      }
    }
  }
  s.playerHp = Math.max(s.noDeath ? 1 : 0, s.playerHp - o.taken);
  // Boss 半血后换循环：从下一个意图开始（控制效果保留到新循环第一个意图）
  if (o.phaseShift) o.text += o.rage ? ' Boss 怒了！攻击变强，还换了招式' : ' 第一阶段被打破！进入第二阶段（满血 ' + s.monsterHp + '）';
  if (s.def.half && !s.def.phases && s.pattern !== s.def.half && s.monsterHp < s.monsterMax / 2) shiftPattern(s, s.def.half);
  if (endTurn || !ok) {
    s.turn++; s.sk = tickCd(s.sk); if (s.silenced) s.silenced--;
    const trigSk = o.skill ?? i.forceSkill ?? null;
    if (trigSk?.cd) s.sk = { ...s.sk, cd: { ...s.sk.cd, [trigSk.id]: trigSk.cd } };   // 本回合触发的冷却从下一回合起算
    if (s.monsterHp <= 0) s.over = 'win';
    else if (s.playerHp <= 0) s.over = 'lose';
    else if (s.turn >= s.cap) s.over = 'retreat';
    s.side = s.side === 'P' ? 'M' : 'P';
  } else if (s.monsterHp <= 0) { s.turn++; s.over = 'win'; s.side = 'M'; }
  return [s, o];
}
/** 复活成功：回到 50% 血量，不计回合、不推进循环；之后如果已到上限则撤退 */
export function reviveRound(s: RState): RState {
  const n = { ...s, playerHp: Math.round(s.playerMax * REVIVE.hp), revived: true, over: null as RState['over'] };
  if (n.turn >= n.cap) n.over = 'retreat';
  return n;
}
export const roundsLeft = (s: RState) => s.cap - s.turn;
/** r15.3 学霸：「本题预计伤害」= 答对且不触发技能时实际打出的伤害——同一套结算（连击 +1 后的倍率、亲和 / 弱点、
    押注（我方）、挑战、题卡、专注、被动加成、封顶、护盾抵扣、Boss 阶段下限）全算进去；只有技能是答完才随机判定，不含 */
export function estimateDealt(s: RState, c: Character, i: Omit<RInput, 'correct'>): number {
  return resolveRound(s, c, { ...i, correct: true, partial: false, noSkill: true, rng: () => 0.999999 })[1].dealt;
}
/** r16.1 (v)(w) Boss补测裁定_r17 §2：本击打穿第一阶段线时被「护体」挡掉的点数（原始伤害 − 护盾 − 实际扣血）；只用于显示，不改结算 */
export function phaseOverflow(o: Pick<ROut, 'phaseShift' | 'dmg' | 'absorbed' | 'dealt'>): number {
  if (!o.phaseShift || !o.dmg) return 0;
  return Math.max(0, o.dmg.per * o.dmg.hits - (o.absorbed ?? 0) - o.dealt);
}
/** r16.1 (v)：预计伤害会被阶段线截住多少（同 estimateDealt 的结算；0 = 不会截） */
export function estimateOverflow(s: RState, c: Character, i: Omit<RInput, 'correct'>): number {
  return phaseOverflow(resolveRound(s, c, { ...i, correct: true, partial: false, noSkill: true, rng: () => 0.999999 })[1]);
}
/** r16 D15：预计伤害的加成明细（同 estimateDealt 的结算） */
export function estimateInfo(s: RState, c: Character, i: Omit<RInput, 'correct'>): DmgInfo | undefined {
  return resolveRound(s, c, { ...i, correct: true, partial: false, noSkill: true, rng: () => 0.999999 })[1].dmg;
}
