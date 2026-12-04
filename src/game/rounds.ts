import { passive as PASSIVE, type Character } from './characters';
import type { LevelKind, Band } from './grades';
import { ROUND, LOW_GRADE_PATTERN, DIFF_MULT, comboMult, DODGE_CAP, DODGE_PER_FOCUS, FOCUS_MAX, FOCUS_DMG, ENERGY_CAP,
  WEAK, AFFINITY, CARDS, cardOut, CARD_K, INNER_CAP, CHALLENGE, WAGER, HURT_CAP, MULTI_STEP, REVIVE, LEVEL_UP, SKILL, BOSS_PHASES_BY_GRADE,
  type RoundMode, type MIntent, type RoundMonster } from './balance';
import { roll, newRoll, tickCd, type SkillRoll, type SkillDef, type SkillSeg } from './skills';
import { isAllSubjects, type Electives } from './electives';
export type { Electives };

export type Side = 'P' | 'M';
export type CardKind = keyof typeof CARDS;
export type Wager = boolean;
export interface RState {
  mode: RoundMode; seg: SkillSeg; kind: LevelKind; def: RoundMonster; shieldVal: number; baseDodge: number; perfectOn: boolean;
  side: Side; turn: number; cap: number; playerHp: number; playerMax: number; atk: number;
  monsterHp: number; monsterMax: number; shield: number; chargeBroken: boolean; mi: number; pattern: MIntent[];
  intentMod: MIntent | null; combo: number; focus: number; energy: number; comboGuardUsed: boolean;
  guard: boolean; /* 当前没有负面状态来源 */ silenced: number; debuffs: number; sk: SkillRoll;
  over: null | 'win' | 'lose' | 'retreat'; revived: boolean; noDeath: boolean; rage?: boolean;
}
export interface RInput {
  correct: boolean; partial?: boolean; subject: string; difficulty: number; fast?: boolean;
  card?: CardKind; wager?: Wager; rng?: () => number; stepIndex?: number; forceSkill?: SkillDef | null;
  noSkill?: boolean; simSkillMult?: number; challenge?: boolean;
}
export interface DmgInfo {
  atk: number; diff: number; outer: [string, number][]; base: number; inner: [string, number][]; innerRaw: number; innerUsed: number;
  capped: boolean; per: number; hits: number; half?: boolean; skill?: string;
  passive?: string; card?: { name: string; base: number; d: number; k: number }; multi?: { hits: number; perHit: number };
}
export interface ROut {
  side: Side; intent?: MIntent; dealt: number; hits: number[]; taken: number; dodged: boolean; perfect: boolean; healed: number;
  energyGain: number; skill: SkillDef | null; guardUsed: boolean; brokeCharge: boolean; brokeShield: boolean; gotShield: boolean; review: boolean; text: string;
  downgraded?: [MIntent, MIntent]; partial?: boolean; phaseShift?: boolean; capped?: boolean;
  capInfo?: { parts?: [string, number][]; raw: number; used: number }; bet?: boolean; hurtInfo?: { base: number; parts: [string, number][] };
  rage?: boolean; absorbed?: number; dmg?: DmgInfo;
}

export const monAtk = (s: RState) => s.rage && s.def.rage ? Math.round(s.def.atk * s.def.rage) : s.def.atk;
export const roundModeOf = (band: Band): RoundMode | null => band === 'G2' || band === 'G3' ? 'p36' : band === 'J' ? 'j' : band === 'H' ? 'h' : null;
const SEG_OF: Record<RoundMode, SkillSeg> = { p36: 'P36', j: 'J', h: 'H' };
export const CORE_SUBJECTS = ['语文', '数学', '英语', '诗词'];
export function bossWeak(grade: string | undefined, subject: string | undefined, el?: Electives | null): [string | undefined, string | undefined] | null {
  const g = Number(grade); if (!grade || !Number.isFinite(g) || g <= 10) return null;
  if (isAllSubjects(el)) return [undefined, undefined];
  const picked = [el?.first, ...(el?.second ?? [])].filter((x): x is string => !!x);
  return picked.length ? [subject, [...picked, ...CORE_SUBJECTS].find(x => x !== subject)] : [undefined, undefined];
}
export function bossForGrade(def: RoundMonster, grade?: string): RoundMonster {
  const o = grade != null ? BOSS_PHASES_BY_GRADE[String(grade)] : undefined;
  return o && def.phases ? { ...def, hp: o[0] + o[1], phases: [{ ...def.phases[0], hp: o[0] }, { ...def.phases[1], hp: o[1] }] } : def;
}
export function newRound(mode: RoundMode, kind: LevelKind, opts: { lowGrade?: boolean; level?: number; noDeath?: boolean; weak?: [string | undefined, string | undefined] | null; grade?: string } = {}): RState {
  const S = ROUND[mode], def0 = bossForGrade(S.monsters[kind], opts.grade);
  const def = opts.weak && def0.phases ? { ...def0, phases: def0.phases.map((p, i) => ({ ...p, weak: opts.weak![i] })) } : def0;
  const lv = Math.min(LEVEL_UP.max, Math.max(1, opts.level ?? 1)) - 1, hp = S.player.hp + lv * LEVEL_UP.hp, pattern = opts.lowGrade ? LOW_GRADE_PATTERN : def.pat;
  return {
    mode, seg: SEG_OF[mode], kind, def: opts.lowGrade ? { ...def, pat: LOW_GRADE_PATTERN, half: undefined } : def,
    shieldVal: S.shield, baseDodge: S.dodge, perfectOn: S.perfect, side: 'P', turn: 0, cap: def.cap,
    playerHp: hp, playerMax: hp, atk: S.player.atk + lv * LEVEL_UP.atk, monsterHp: def.hp, monsterMax: def.hp,
    shield: 0, chargeBroken: false, mi: 0, pattern, intentMod: null, combo: 0, focus: 0, energy: 0,
    comboGuardUsed: false, guard: false, silenced: 0, debuffs: 0, sk: newRoll(), over: null, revived: false, noDeath: !!opts.noDeath,
  };
}
export const nextIntent = (s: RState): MIntent => s.intentMod ?? s.pattern[s.mi % s.pattern.length];
export const baseIntent = (s: RState): MIntent => s.pattern[s.mi % s.pattern.length];
export const downgrade = (it: MIntent): MIntent => it === 'heavy' ? 'atk' : 'idle';
export const phaseOf = (s: RState) => s.def.phases && s.monsterHp <= s.def.phases[1].hp ? 1 : 0;
export const weakOf = (s: RState) => s.def.phases?.[phaseOf(s)].weak;
export function intentLabel(s: RState) {
  const it = nextIntent(s), A = monAtk(s), down = !!s.intentMod, tag = down ? ' ↓' : '';
  if (it === 'idle') return { icon: '💤', short: '💤 发呆' + tag, grey: true, down, long: '怪物被技能打乱了，下次对方回合它会发呆，不会攻击！' };
  if (it === 'atk') return { icon: '⚔', short: `⚔ ${A}${tag}`, grey: down, down, long: down ? `重击被降级了，只剩普通攻击 ${A} 点。答对就能闪开。` : `怪物要攻击了！对方回合答对就能闪开，答错会受到 ${A} 点伤害。` };
  if (it === 'charge') return { icon: '⚡', short: '⚡ 蓄力', grey: false, down, long: '怪物在蓄力，下次会放重击（×2）！这题答对能打断它。' };
  if (it === 'heavy') return s.chargeBroken
    ? { icon: '💥', short: `💥 ${A}`, grey: true, down, long: `蓄力被你打断了，重击只剩 ${A} 点。` }
    : { icon: '💥', short: `💥 ${2 * s.def.atk}`, grey: false, down, long: `重击来了！答对闪开，答错受到 ${2 * s.def.atk} 点伤害。` };
  return { icon: '🛡', short: '🛡 要开盾', grey: false, down, long: `怪物想开护盾！答对就能破盾，答错的话怪物开盾：你下一次攻击少 ${s.shieldVal} 点伤害。` };
}

const r1 = (x: number) => Math.max(1, Math.round(x));
export const shortName = (c: { name: string }) => c.name.split('·').pop()!;
function calcPartsWithCombo(s: RState, c: Character, i: Omit<RInput, 'correct'>, combo: number) {
  const card = CARDS[i.card ?? 'std'];
  let outer = s.atk * (DIFF_MULT[i.difficulty] ?? 1) * (i.subject === c.major ? AFFINITY : 1) * (weakOf(s) === i.subject ? WEAK : 1);
  if (PASSIVE.mathBonus(c) && i.subject === '数学') outer *= 1.1;
  if (i.stepIndex != null) outer *= MULTI_STEP[Math.min(i.stepIndex, MULTI_STEP.length - 1)];
  const inner = comboMult(combo) * (1 + FOCUS_DMG * s.focus) * cardOut(card.out, i.difficulty) * (i.challenge ? CHALLENGE.out : 1) * (i.wager && s.side === 'P' ? WAGER.out : 1) * (i.simSkillMult ?? 1);
  return { outer, inner };
}
export const calcParts = (s: RState, c: Character, i: RInput) => calcPartsWithCombo(s, c, i, s.combo);
export const calcD = (s: RState, c: Character, i: RInput) => { const { outer, inner } = calcParts(s, c, i); return outer * Math.min(INNER_CAP, inner); };

function buildInnerParts(s: RState, i: Omit<RInput, 'correct'>, combo: number, forCap: boolean): [string, number][] {
  const card = CARDS[i.card ?? 'std'], P: [string, number][] = [], cm = comboMult(combo), co = cardOut(card.out, i.difficulty);
  if (cm !== 1) P.push([forCap ? `连击${combo}` : '连击', cm]);
  if (s.focus) P.push([forCap ? `专注${s.focus}` : '专注', 1 + FOCUS_DMG * s.focus]);
  if (co !== 1) P.push([card.label + '卡', co]);
  if (i.challenge) P.push([forCap ? '挑战' : '挑战题', CHALLENGE.out]);
  if (i.wager && s.side === 'P') P.push(['押注', WAGER.out]);
  if (i.simSkillMult && i.simSkillMult !== 1) P.push(['技能', i.simSkillMult]);
  return P;
}
export const innerParts = (s: RState, i: RInput): [string, number][] => buildInnerParts(s, i, s.combo, true);

function dmgInfoAt(s: RState, c: Character, i: Omit<RInput, 'correct'>, combo: number, outer: number, inner: number, skillM = 1, skillName?: string, hits = 1, half = false): DmgInfo {
  const O: [string, number][] = [], math = PASSIVE.mathBonus(c) && i.subject === '数学';
  if (i.subject === c.major) O.push(['主修', AFFINITY]);
  if (math) O.push([shortName(c), 1.1]);
  if (weakOf(s) === i.subject) O.push(['克制', WEAK]);
  if (i.stepIndex != null) { const m = MULTI_STEP[Math.min(i.stepIndex, MULTI_STEP.length - 1)]; if (m !== 1) O.push(['多步题', m]); }
  const card = CARDS[i.card ?? 'std'], co = cardOut(card.out, i.difficulty), I = buildInnerParts(s, i, combo, false);
  if (skillM !== 1) I.push(['技能', skillM]);
  const raw = inner * skillM, used = Math.min(INNER_CAP, raw);
  return {
    atk: s.atk, diff: DIFF_MULT[i.difficulty] ?? 1, outer: O, base: outer, inner: I, innerRaw: raw, innerUsed: used, capped: raw > INNER_CAP + 1e-9,
    per: half ? r1(outer * Math.min(INNER_CAP, inner) * 0.5) : r1(outer * used), hits, half: half || undefined, skill: skillName,
    passive: math ? shortName(c) : undefined,
    card: co !== 1 ? { name: card.label + '卡', base: card.out, d: i.difficulty, k: i.difficulty >= 3 ? 1 : CARD_K[i.difficulty] ?? 0.5 } : undefined,
    multi: hits > 1 && skillM !== 1 ? { hits, perHit: skillM } : undefined,
  };
}
export function dmgInfo(s: RState, c: Character, i: RInput, skillM = 1, skillName?: string, hits = 1, half = false): DmgInfo {
  const { outer, inner } = calcParts(s, c, i);
  return dmgInfoAt(s, c, i, s.combo, outer, inner, skillM, skillName, hits, half);
}

function shiftPattern(s: RState, pat: MIntent[]) {
  s.pattern = pat; s.mi = 0;
  if (s.intentMod && s.intentMod !== 'idle' && pat.length) s.intentMod = pat[0] === 'idle' ? null : downgrade(pat[0]);
}
function hit(s: RState, d: number, pierce = false, o?: ROut) {
  if (o?.phaseShift) return 0;
  const ab = pierce ? 0 : Math.min(s.shield, d);
  if (!pierce) s.shield -= ab;
  if (o && ab > 0) o.absorbed = (o.absorbed ?? 0) + ab;
  let dealt = d - ab;
  // 第二阶段从 phases[1].hp 开始，溢出不带入（Boss补测裁定_r17 §2）
  if (s.def.phases && phaseOf(s) === 0) {
    const floor = s.def.phases[1].hp;
    if (s.monsterHp - dealt <= floor) {
      dealt = s.monsterHp - floor; s.monsterHp = floor; if (o) o.phaseShift = true; s.shield = 0;
      if (s.def.half) shiftPattern(s, s.def.half);
      if (s.def.rage) { s.rage = true; if (o) o.rage = true; }
      return dealt;
    }
  }
  s.monsterHp = Math.max(0, s.monsterHp - dealt); return dealt;
}

const ATK_MULT: Record<string, number> = SKILL.atk;
export function resolveRound(prev: RState, c: Character, i: RInput, endTurn = true): [RState, ROut] {
  const s: RState = { ...prev }, rng = i.rng ?? Math.random;
  const o: ROut = { side: s.side, dealt: 0, hits: [], taken: 0, dodged: false, perfect: false, healed: 0, energyGain: 0, skill: null, guardUsed: false, brokeCharge: false, brokeShield: false, gotShield: false, review: false, text: '' };
  const bet = !!i.wager && s.side === 'P'; if (bet) o.bet = true;
  const part = !!i.partial && i.correct && !bet, ok = i.correct && !i.partial; if (part) o.partial = true;
  if (ok) {
    s.combo++; const g = 1 + (s.combo === 3 ? 1 : 0) + (bet ? WAGER.energy : 0);
    o.energyGain = Math.min(ENERGY_CAP, s.energy + g) - s.energy; s.energy += o.energyGain;
    if (PASSIVE.heal(c) && i.subject === c.major) { const h = Math.min(3, s.playerMax - s.playerHp); s.playerHp += h; o.healed = h; }
  } else if (!part) {
    if (PASSIVE.comboGuard(c) && !s.comboGuardUsed && s.combo > 0) s.comboGuardUsed = true; else s.combo = 0;
  }
  let sk: SkillDef | null = i.forceSkill ?? null;
  if (ok && !i.noSkill && i.forceSkill === undefined && (i.stepIndex ?? 0) === 0) {
    const [r, k] = roll(s.sk, { seg: s.seg, major: c.major, side: s.side, correct: true, energy: s.energy, silenced: s.silenced > 0, rng });
    s.sk = r; sk = k; if (k) s.energy = 0;
  }
  o.skill = ok ? sk : null;
  const takeHurt = (base: number, m1 = 1, m2 = 1, m3 = 1) => {
    const t = r1(base * Math.min(HURT_CAP, m1 * m2 * m3) * (s.guard ? SKILL.guardHurt : 1));
    if (s.guard) { s.guard = false; o.guardUsed = true; }
    return t;
  };
  if (s.side === 'P') {
    if (ok || part) {
      const { outer, inner } = calcParts(s, c, i), e = ok ? sk?.effect : undefined, m = e ? (ATK_MULT[e] ?? 1) : 1, raw = inner * m, hitsN = e === 'A2H' ? 2 : 1;
      if (raw > INNER_CAP + 1e-9) { o.capped = true; o.capInfo = { raw, used: INNER_CAP, parts: [...innerParts(s, i), ...(m !== 1 ? [[sk?.name ? `技能「${sk.name}」` : '技能', m] as [string, number]] : [])] }; }
      o.dmg = dmgInfoAt(s, c, i, s.combo, outer, inner, m, ok ? sk?.name : undefined, hitsN, part);
      const per = r1(outer * Math.min(INNER_CAP, raw) * (part ? 0.5 : 1));
      for (let k = 0; k < hitsN; k++) { const d = hit(s, per, e === 'A13P', o); o.hits.push(d); o.dealt += d; }
      if (e !== 'A13P' && o.hits.length) s.shield = 0;
      if (e === 'A125C' && (i.stepIndex ?? 0) === 0) s.combo++;
      o.text = part ? '漏选：只造成一半伤害，怪物没有反击' : o.dealt ? (o.absorbed ? `⚔ 攻击命中！（怪物护盾挡掉 ${o.absorbed} 点）` : '⚔ 攻击命中！') : '⚔ 被护盾挡住了';
    } else {
      const dodge = bet || i.challenge ? 0 : Math.min(DODGE_CAP, s.baseDodge + DODGE_PER_FOCUS * s.focus);
      if (rng() < dodge) { o.dodged = true; o.text = `没打中！还好躲开了怪物的反击（闪避几率 ${Math.round(dodge * 100)}%）`; }
      else {
        const cc = i.stepIndex != null ? CARDS.heavy : CARDS[i.card ?? 'std'], gd = s.guard, base = monAtk(s);
        o.taken = takeHurt(base, cc.ctr, bet ? WAGER.ctr : 1, i.challenge ? CHALLENGE.ctr : 1);
        const parts: [string, number][] = [];
        if (cc.ctr !== 1) parts.push([cc.label + '卡', cc.ctr]);
        if (bet) parts.push(['押注', WAGER.ctr]);
        if (i.challenge) parts.push(['挑战', CHALLENGE.ctr]);
        if (gd) parts.push(['护体', SKILL.guardHurt]);
        o.hurtInfo = { base, parts };
        o.text = bet && i.correct && i.partial ? '押注时半对算答错：押注失手，反击 ×1.25，闪不开！' : bet ? '押注失手：反击 ×1.25，闪不开！' : '怪物反击！';
      }
    }
    if (endTurn || !ok) s.focus = 0;
  } else {
    const it = nextIntent(s); o.intent = it; s.mi++; s.intentMod = null;
    if (ok) {
      if (s.perfectOn && i.fast) { o.perfect = true; s.focus = Math.min(FOCUS_MAX, s.focus + 1); if (s.debuffs) s.debuffs--; }
      if (it === 'charge') { s.chargeBroken = true; o.brokeCharge = true; o.text = '⚡ 打断了蓄力！'; }
      else if (it === 'heavy') { s.chargeBroken = false; o.text = '💥 闪开了重击！'; }
      else if (it === 'shield') { o.brokeShield = true; o.text = '🛡 破盾成功！'; }
      else o.text = it === 'idle' ? '💤 怪物在发呆' : '闪避成功！';
      if (o.perfect) o.text = '完美闪避！' + o.text.replace('闪避成功！', '');
    } else {
      const m = part ? 0.5 : 1, ep: [string, number][] = [...(part ? [['漏选减半', 0.5] as [string, number]] : []), ...(s.guard ? [['护体', SKILL.guardHurt] as [string, number]] : [])];
      if (it === 'atk') { const a = monAtk(s); o.taken = takeHurt(a, m); o.hurtInfo = { base: a, parts: ep }; o.text = '被攻击了'; }
      else if (it === 'heavy') { const full = !s.chargeBroken, a = monAtk(s); o.taken = takeHurt(full ? 2 * s.def.atk : a, m); o.hurtInfo = full ? { base: s.def.atk, parts: [['蓄力重击', 2], ...ep] } : { base: a, parts: ep }; s.chargeBroken = false; o.text = '💥 被重击了'; }
      else if (it === 'charge') { s.chargeBroken = false; o.text = '⚡ 怪物蓄力成功，下次重击 ×2'; }
      else if (it === 'shield') { s.shield = s.shieldVal; o.gotShield = true; o.text = `🛡 怪物开了护盾：你下一次攻击少 ${s.shieldVal} 点伤害（这回合它没攻击）`; }
      else o.text = '💤 怪物在发呆，没有攻击';
      if (part) o.text = '漏选：' + o.text + (o.taken ? '（伤害减半）' : '');
    }
    if (ok && sk) {
      if (sk.effect === 'G70') s.guard = true;
      else if (sk.effect === 'H5') { const h = Math.min(Math.round(s.playerMax * SKILL.healPct), s.playerMax - s.playerHp); s.playerHp += h; o.healed += h; }
      else if (sk.effect === 'F1') { if (s.debuffs) s.debuffs--; s.silenced = 0; s.focus = Math.min(FOCUS_MAX, s.focus + 1); }
      else if (sk.effect === 'C') { const from = baseIntent(s), to = downgrade(from); if (from === 'charge') s.chargeBroken = true; s.intentMod = to; o.downgraded = [from, to]; }
    }
  }
  s.playerHp = Math.max(s.noDeath ? 1 : 0, s.playerHp - o.taken);
  if (o.phaseShift) o.text += o.rage ? ' Boss 怒了！攻击变强，还换了招式' : ' 第一阶段被打破！进入第二阶段（满血 ' + s.monsterHp + '）';
  if (s.def.half && !s.def.phases && s.pattern !== s.def.half && s.monsterHp < s.monsterMax / 2) shiftPattern(s, s.def.half);
  if (endTurn || !ok) {
    s.turn++; s.sk = tickCd(s.sk); if (s.silenced) s.silenced--;
    const trigSk = o.skill ?? i.forceSkill ?? null;
    if (trigSk?.cd) s.sk = { ...s.sk, cd: { ...s.sk.cd, [trigSk.id]: trigSk.cd } };
    if (s.monsterHp <= 0) s.over = 'win'; else if (s.playerHp <= 0) s.over = 'lose'; else if (s.turn >= s.cap) s.over = 'retreat';
    s.side = s.side === 'P' ? 'M' : 'P';
  } else if (s.monsterHp <= 0) { s.turn++; s.over = 'win'; s.side = 'M'; }
  return [s, o];
}
export function reviveRound(s: RState): RState {
  const n = { ...s, playerHp: Math.round(s.playerMax * REVIVE.hp), revived: true, over: null as RState['over'] };
  if (n.turn >= n.cap) n.over = 'retreat';
  return n;
}
export const roundsLeft = (s: RState) => s.cap - s.turn;
export const phaseOverflow = (o: Pick<ROut, 'phaseShift' | 'dmg' | 'absorbed' | 'dealt'>) =>
  o.phaseShift && o.dmg ? Math.max(0, o.dmg.per * o.dmg.hits - (o.absorbed ?? 0) - o.dealt) : 0;
export function estimateAttack(s: RState, c: Character, i: Omit<RInput, 'correct'>): { dealt: number; overflow: number; capped: boolean; outer: number; inner: number } {
  if (s.side !== 'P') return { dealt: 0, overflow: 0, capped: false, outer: 0, inner: 0 };
  const { outer, inner } = calcPartsWithCombo(s, c, i, s.combo + 1), per = r1(outer * Math.min(INNER_CAP, inner)), raw = per - Math.min(s.shield, per);
  if (s.def.phases && phaseOf(s) === 0) {
    const floor = s.def.phases[1].hp;
    if (s.monsterHp - raw <= floor) { const dealt = s.monsterHp - floor; return { dealt, overflow: Math.max(0, raw - dealt), capped: inner > INNER_CAP + 1e-9, outer, inner }; }
  }
  return { dealt: raw, overflow: 0, capped: inner > INNER_CAP + 1e-9, outer, inner };
}
export const estimateDealt = (s: RState, c: Character, i: Omit<RInput, 'correct'>) => estimateAttack(s, c, i).dealt;
export const estimateOverflow = (s: RState, c: Character, i: Omit<RInput, 'correct'>) => estimateAttack(s, c, i).overflow;
export function estimateInfo(s: RState, c: Character, i: Omit<RInput, 'correct'>): DmgInfo | undefined {
  if (s.side !== 'P') return undefined;
  const { outer, inner } = calcPartsWithCombo(s, c, i, s.combo + 1);
  return dmgInfoAt(s, c, i, s.combo + 1, outer, inner);
}
