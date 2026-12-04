import { DIFF_MULT, legacyComboMult as comboMult, PLAYER, MONSTERS } from './balance';
import type { LevelKind } from './grades';
import { passive, type Character } from './characters';

export type Intent = 'attack' | 'shield';
export type Action = 'attack' | 'dodge';
export interface TurnResult { dealt: number; taken: number; healed: number }
export interface BattleState {
  mode: 'std' | 'hs'; playerHp: number; playerMax: number; atk: number;
  monsterHp: number; monsterMax: number; monsterAtk: number; monsterShield: number; shieldAmt: number;
  turn: number; combo: number; focus: number; usedLexiPassive: boolean;
  over: null | 'win' | 'lose'; log: string[]; noDeath: boolean; revived: boolean; kind: LevelKind;
}
export const intentOf = (turn: number): Intent => turn % 3 === 2 ? 'shield' : 'attack';
export function newBattle(mode: 'std' | 'hs', kind: LevelKind = 'normal', noDeath = false): BattleState {
  const p = PLAYER[mode], m = MONSTERS[mode][kind];
  return { mode, playerHp: p.hp, playerMax: p.hp, atk: p.atk, monsterHp: m.hp, monsterMax: m.hp, monsterAtk: m.atk,
    monsterShield: 0, shieldAmt: m.shield, turn: 0, combo: 0, focus: 0, usedLexiPassive: false, over: null, log: [], noDeath, revived: false, kind };
}
export function calcDamage(s: BattleState, ch: Character, subject: string, difficulty: number, combo: number): number {
  let d = s.atk * (DIFF_MULT[difficulty] ?? 1) * comboMult(combo) * (subject === ch.major ? 1.2 : 1) * (1 + 0.25 * s.focus);
  if (passive.mathBonus(ch) && subject === '数学') d *= 1.1;
  return Math.max(1, Math.round(d));
}
function hitMonster(s: BattleState, dmg: number) {
  const ab = Math.min(s.monsterShield, dmg); s.monsterShield -= ab; s.monsterHp = Math.max(0, s.monsterHp - (dmg - ab)); return dmg - ab;
}
function endTurn(s: BattleState) {
  if (s.noDeath && s.playerHp <= 0) s.playerHp = 1;
  if (s.monsterHp <= 0) s.over = 'win'; else if (s.playerHp <= 0) s.over = 'lose';
  s.turn++;
}
export function resolveCorrect(prev: BattleState, ch: Character, action: Action, subject: string, difficulty: number, mult = 1): [BattleState, TurnResult] {
  const s = { ...prev, log: prev.log.slice() }, intent = intentOf(s.turn); s.combo++;
  const base = Math.max(1, Math.round(calcDamage(s, ch, subject, difficulty, s.combo) * mult));
  let dealt = 0, taken = 0, healed = 0;
  if (action === 'attack') {
    dealt = hitMonster(s, base); s.focus = 0;
    if (intent === 'attack' && s.monsterHp > 0 && mult >= 1) taken = Math.round(s.monsterAtk * 0.5);
  } else { dealt = hitMonster(s, Math.max(1, Math.round(base * 0.3))); s.focus = Math.min(2, s.focus + 1); }
  if (intent === 'shield' && s.monsterHp > 0) s.monsterShield += s.shieldAmt;
  s.playerHp = Math.max(0, s.playerHp - taken);
  if (s.playerHp > 0 && passive.heal(ch) && subject === '语文') { healed = Math.min(3, s.playerMax - s.playerHp); s.playerHp += healed; }
  s.log.push(`回合${s.turn + 1}: 答对·${action === 'attack' ? '攻击' : '闪避'} 造成${dealt} 受到${taken}`);
  endTurn(s); return [s, { dealt, taken, healed }];
}
export function resolveWrong(prev: BattleState, ch: Character): [BattleState, TurnResult] {
  const s = { ...prev, log: prev.log.slice() }, intent = intentOf(s.turn);
  const taken = intent === 'attack' ? s.monsterAtk : Math.round(s.monsterAtk * 0.5);
  if (passive.comboGuard(ch) && !s.usedLexiPassive && s.combo > 0) s.usedLexiPassive = true; else s.combo = 0;
  if (intent === 'shield') s.monsterShield += s.shieldAmt;
  s.playerHp = Math.max(0, s.playerHp - taken);
  s.log.push(`回合${s.turn + 1}: 答错 受到${taken}`);
  endTurn(s); return [s, { dealt: 0, taken, healed: 0 }];
}
export const autoAction = (s: BattleState): Action => intentOf(s.turn) === 'attack' ? 'dodge' : 'attack';
export const revive = (s: BattleState): BattleState => ({ ...s, playerHp: Math.ceil(s.playerMax / 2), over: null, revived: true, log: [...s.log, '复活'] });
export const outOfQuestions = (s: BattleState): 'win' | 'lose' => s.monsterHp / s.monsterMax <= s.playerHp / s.playerMax ? 'win' : 'lose';

export interface KinderState { hearts: number; lit: number; attempt: 0 | 1; removed: string[]; stars: number; done: boolean; first: number; retry: number; demo: number }
export const newKinder = (hearts: number): KinderState => ({ hearts, lit: 0, attempt: 0, removed: [], stars: 0, done: false, first: 0, retry: 0, demo: 0 });
export type KinderOutcome = 'correct' | 'retry' | 'demo';
export function kinderAnswer(prev: KinderState, correct: boolean, pickedKey: string, wrongVisible: string[], demoReward = true): [KinderState, KinderOutcome] {
  if (prev.done) return [prev, 'correct'];
  if (!correct && prev.attempt === 0 && wrongVisible.some(k => k !== pickedKey)) return [{ ...prev, attempt: 1, removed: [...prev.removed, pickedKey] }, 'retry'];
  const lit = Math.min(prev.hearts, prev.lit + 1), kind: 'first' | 'retry' | 'demo' = correct ? (prev.attempt === 0 ? 'first' : 'retry') : 'demo';
  return [{ ...prev, lit, stars: prev.stars + (correct || demoReward ? 1 : 0), attempt: 0, removed: [], done: lit >= prev.hearts, [kind]: prev[kind] + 1 }, correct ? 'correct' : 'demo'];
}
