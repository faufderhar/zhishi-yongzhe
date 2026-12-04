import type { Character } from './characters';
import type { Question } from './questions';
import { PERFECT_FRACTION, PERFECT_NOLIMIT_SEC, FOCUS_MAX, type MIntent } from './balance';
import { estimateAttack, intentLabel, monAtk, nextIntent, weakOf, type CardKind, type RState } from './rounds';
import { skillsFor } from './skills';

export interface UpcomingIntent { intent: MIntent; icon: string; short: string; down: boolean; broken: boolean }
export interface PerfectWindow { show: boolean; active: boolean; windowSec: number; leftSec: number; pct: number }
export interface TacticalAdvice { icon: string; text: string; tone: 'good' | 'warn' | 'info' }
export interface CardTacticTag { text: string; tone: 'good' | 'warn' | 'info' }

export function upcomingIntents(s: RState, count = 3): UpcomingIntent[] {
  const pat = s.pattern; if (count <= 0 || !pat.length) return [];
  const it0 = nextIntent(s), lbl0 = intentLabel(s), atk = monAtk(s);
  const out: UpcomingIntent[] = [{ intent: it0, icon: lbl0.icon, short: lbl0.short, down: lbl0.down, broken: (it0 === 'heavy' || lbl0.down) && s.chargeBroken }];
  let charged = it0 === 'charge', chargeBroken = it0 === 'heavy' ? false : s.chargeBroken;
  for (let k = 1; k < count; k++) {
    const it = pat[(s.mi + k) % pat.length];
    if (it === 'charge') { charged = true; chargeBroken = false; out.push({ intent: it, icon: '⚡', short: '⚡ 蓄力', down: false, broken: false }); }
    else if (it === 'heavy') { const broken = !charged && chargeBroken; charged = false; chargeBroken = false; out.push({ intent: it, icon: '💥', short: `💥 ${broken ? atk : 2 * s.def.atk}`, down: false, broken }); }
    else out.push(it === 'idle' ? { intent: it, icon: '💤', short: '💤 发呆', down: false, broken: false }
      : it === 'atk' ? { intent: it, icon: '⚔', short: `⚔ ${atk}`, down: false, broken: false }
      : { intent: it, icon: '🛡', short: '🛡 要开盾', down: false, broken: false });
  }
  return out;
}

export function perfectWindow(limitSec: number, elapsedSec: number, perfectOn: boolean): PerfectWindow {
  const windowSec = limitSec > 0 ? limitSec * PERFECT_FRACTION : PERFECT_NOLIMIT_SEC;
  if (!perfectOn) return { show: false, active: false, windowSec, leftSec: 0, pct: 0 };
  return { show: true, active: elapsedSec <= windowSec, windowSec, leftSec: Math.max(0, Math.ceil(windowSec - elapsedSec)), pct: windowSec > 0 ? Math.max(0, Math.min(1, (windowSec - elapsedSec) / windowSec)) : 0 };
}

export function tacticalAdvice(s: RState, c: Character, ctx: { side: 'P' | 'M'; question?: Question; estDealt?: number; estOverflow?: number; ringMust?: boolean }): TacticalAdvice | null {
  if (ctx.side === 'M') {
    const it = nextIntent(s);
    if (it === 'charge') return { icon: '⚡', text: '答对可打断蓄力，化解下次双倍重击', tone: 'warn' };
    if (it === 'heavy') return s.chargeBroken
      ? { icon: '💥', text: s.rage ? `蓄力已被打断，重击降为 ${monAtk(s)} 点` : '蓄力已被打断，本次重击伤害减半', tone: 'info' }
      : { icon: '💥', text: `双倍重击来袭（${2 * s.def.atk} 点），答对即可闪避`, tone: 'warn' };
    if (it === 'shield') return { icon: '🛡', text: `答对即可破盾，阻止怪物开启 ${s.shieldVal} 点护盾`, tone: 'info' };
    if (it === 'idle') return { icon: '💤', text: '怪物正在发呆，稳稳作答攒连击与能量', tone: 'good' };
    return s.perfectOn
      ? { icon: '⚡', text: s.focus >= FOCUS_MAX ? '前半段时限内答对可完美闪避（专注已满）' : '前半段时限内答对可完美闪避，专注 +1', tone: 'info' }
      : { icon: '⚔', text: `答对即可闪开 ${monAtk(s)} 点攻击`, tone: 'info' };
  }
  if (s.monsterHp > 0 && (ctx.estDealt ?? 0) >= s.monsterHp) return { icon: '🏆', text: '本击预计伤害足够直接击败怪物！', tone: 'good' };
  if ((ctx.estOverflow ?? 0) > 0) return { icon: '🚧', text: '本击将破第一阶段线，多出伤害不会带入二阶段', tone: 'info' };
  const wk = weakOf(s);
  if (ctx.question && wk && wk === ctx.question.subject) return { icon: '🎯', text: `命中 Boss 弱点「${wk}」，外层伤害 ×1.5！`, tone: 'good' };
  if (s.shield > 0) {
    if (ctx.ringMust) {
      const ready = skillsFor(s.seg, c.major).filter(k => k.type === 'atk' && (s.sk.cd[k.id] ?? 0) <= 0);
      const avail = ready.length > 1 ? ready.filter(k => k.id !== s.sk.last['atk']) : ready;
      if ((avail.length ? avail : ready).some(k => k.effect === 'A13P')) return { icon: '💠', text: `当前答对必放攻击技能，若触发穿盾可无视 ${s.shield} 点护盾`, tone: 'info' };
    }
    return { icon: '🛡', text: `怪物护盾 ${s.shield} 点，本击将先扣护盾`, tone: 'info' };
  }
  return null;
}

export function cardTacticalTag(s: RState, c: Character, q: Question, card: CardKind, wager: boolean): CardTacticTag | null {
  const est = estimateAttack(s, c, { subject: q.subject, difficulty: q.difficulty, card, wager });
  if (s.monsterHp > 0 && est.dealt >= s.monsterHp) return { text: '💥 可斩杀', tone: 'good' };
  if (s.def.phases && s.monsterHp > s.def.phases[1].hp && s.monsterHp - est.dealt <= s.def.phases[1].hp) return { text: '🚧 破一阶段', tone: 'info' };
  if (wager && est.capped) return { text: '⚠ 押注将封顶', tone: 'warn' };
  return null;
}
export const damagePreviewHp = (monsterHp: number, estDealt: number) => Math.max(0, monsterHp - Math.max(0, estDealt));
