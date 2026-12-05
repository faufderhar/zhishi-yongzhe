import type { Character } from './characters';
import type { Question } from './questions';
import { PERFECT_FRACTION, PERFECT_NOLIMIT_SEC, FOCUS_MAX, type MIntent } from './balance';
import { estimateAttack, intentLabel, monAtk, nextIntent, weakOf, type CardKind, type RState } from './rounds';
import { skillsFor } from './skills';
export interface UpcomingIntent { intent: MIntent; icon: string; short: string; down: boolean; broken: boolean }
export interface PerfectWindow { show: boolean; active: boolean; windowSec: number; leftSec: number; pct: number }
export interface TacticalAdvice { icon: string; text: string; tone: 'good' | 'warn' | 'info' }
export interface CardTacticTag { text: string; tone: 'good' | 'warn' | 'info' }
const row = (intent: MIntent, icon: string, short: string, broken = false): UpcomingIntent => ({ intent, icon, short, down: false, broken });
const adv = (icon: string, text: string, tone: TacticalAdvice['tone'] = 'info'): TacticalAdvice => ({ icon, text, tone });
export const damagePreviewHp = (monsterHp: number, estDealt: number) => Math.max(0, monsterHp - Math.max(0, estDealt));
export function upcomingIntents(s: RState, count = 3): UpcomingIntent[] {
  const pat = s.pattern; if (count <= 0 || !pat.length) return [];
  const it0 = nextIntent(s), lbl0 = intentLabel(s), atk = monAtk(s), out: UpcomingIntent[] = [{ intent: it0, icon: lbl0.icon, short: lbl0.short, down: lbl0.down, broken: (it0 === 'heavy' || lbl0.down) && s.chargeBroken }];
  for (let k = 1, ch = it0 === 'charge', br = it0 === 'heavy' ? false : s.chargeBroken; k < count; k++) {
    const it = pat[(s.mi + k) % pat.length];
    if (it === 'charge') { ch = true; br = false; out.push(row(it, '⚡', '⚡ 蓄力')); }
    else if (it === 'heavy') { const broken = !ch && br; ch = false; br = false; out.push(row(it, '💥', `💥 ${broken ? atk : 2 * s.def.atk}`, broken)); }
    else out.push(it === 'idle' ? row(it, '💤', '💤 发呆') : it === 'atk' ? row(it, '⚔', `⚔ ${atk}`) : row(it, '🛡', '🛡 要开盾'));
  }
  return out;
}
export const perfectWindow = (limitSec: number, elapsedSec: number, perfectOn: boolean): PerfectWindow => {
  const windowSec = limitSec > 0 ? limitSec * PERFECT_FRACTION : PERFECT_NOLIMIT_SEC;
  return !perfectOn ? { show: false, active: false, windowSec, leftSec: 0, pct: 0 } : { show: true, active: elapsedSec <= windowSec, windowSec, leftSec: Math.max(0, Math.ceil(windowSec - elapsedSec)), pct: windowSec > 0 ? Math.max(0, Math.min(1, (windowSec - elapsedSec) / windowSec)) : 0 };
};
export function tacticalAdvice(s: RState, c: Character, ctx: { side: 'P' | 'M'; question?: Question; estDealt?: number; estOverflow?: number; ringMust?: boolean }): TacticalAdvice | null {
  if (ctx.side === 'M') {
    const it = nextIntent(s);
    if (it === 'charge') return adv('⚡', '答对可打断蓄力，化解下次双倍重击', 'warn');
    if (it === 'heavy') return s.chargeBroken ? adv('💥', s.rage ? `蓄力已被打断，重击降为 ${monAtk(s)} 点` : '蓄力已被打断，本次重击伤害减半') : adv('💥', `双倍重击来袭（${2 * s.def.atk} 点），答对即可闪避`, 'warn');
    if (it === 'shield') return adv('🛡', `答对即可破盾，阻止怪物开启 ${s.shieldVal} 点护盾`);
    if (it === 'idle') return adv('💤', '怪物正在发呆，稳稳作答攒连击与能量', 'good');
    return s.perfectOn ? adv('⚡', s.focus >= FOCUS_MAX ? '前半段时限内答对可完美闪避（专注已满）' : '前半段时限内答对可完美闪避，专注 +1') : adv('⚔', `答对即可闪开 ${monAtk(s)} 点攻击`);
  }
  if (s.monsterHp > 0 && (ctx.estDealt ?? 0) >= s.monsterHp) return adv('🏆', '本击预计伤害足够直接击败怪物！', 'good');
  if ((ctx.estOverflow ?? 0) > 0) return adv('🚧', '本击将破第一阶段线，多出伤害不会带入二阶段');
  const wk = weakOf(s); if (ctx.question && wk && wk === ctx.question.subject) return adv('🎯', `命中 Boss 弱点「${wk}」，外层伤害 ×1.5！`, 'good');
  if (s.shield > 0) {
    if (ctx.ringMust) { const r = skillsFor(s.seg, c.major).filter(k => k.type === 'atk' && (s.sk.cd[k.id] ?? 0) <= 0), av = r.length > 1 ? r.filter(k => k.id !== s.sk.last['atk']) : r; if ((av.length ? av : r).some(k => k.effect === 'A13P')) return adv('💠', `当前答对必放攻击技能，若触发穿盾可无视 ${s.shield} 点护盾`); }
    return adv('🛡', `怪物护盾 ${s.shield} 点，本击将先扣护盾`);
  }
  return null;
}
export function cardTacticalTag(s: RState, c: Character, q: Question, card: CardKind, wager: boolean): CardTacticTag | null {
  const est = estimateAttack(s, c, { subject: q.subject, difficulty: q.difficulty, card, wager });
  if (s.monsterHp > 0 && est.dealt >= s.monsterHp) return { text: '💥 可斩杀', tone: 'good' };
  return s.def.phases && s.monsterHp > s.def.phases[1].hp && s.monsterHp - est.dealt <= s.def.phases[1].hp ? { text: '🚧 破一阶段', tone: 'info' } : wager && est.capped ? { text: '⚠ 押注将封顶', tone: 'warn' } : null;
}
