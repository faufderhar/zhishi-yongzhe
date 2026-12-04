import { buildChapters, levelsOfUnit, type Chapter, type Level } from '../game/levels';
import { playable, type Question, type GradeKey } from '../game/questions';
import { bandConfig, bandOf } from '../game/grades';
import { newRound, resolveRound, reviveRound, roundModeOf, bossWeak, type RState, type CardKind } from '../game/rounds';
import { REVIVE } from '../game/balance';
import { skinFor } from '../game/monsterSkin';
import { drawNext } from '../game/draw';
import { newTier, nextTier } from '../game/consolidate';
import { PUPS, SCIFI, type Character } from '../game/characters';
import { logRound, summarize, type BossLog, type BossLogRound } from '../game/bossLog';
import type { Electives } from '../game/electives';
import { buildBattlePayload } from '../ui/Screens';

export interface BossRow { grade: GradeKey; subject: string; volume: string; unit: string; id: string; name: string; pool: number; bossOnly: number; hp: number; phases: number[]; cap: number; level: Level; chapter: Chapter }
export type CardPlan = 'std' | 'heavy';
export interface SimOpts { charId?: string; major?: string; card?: CardPlan; wager?: boolean; p?: number; seed?: number; fast?: boolean; electives?: Electives | null; seen?: Set<string> }
export interface BatchStat { n: number; kills: number; mean: number | null; median: number | null; max: number | null; min: number | null; perSeed: { seed: number; result: string; correctToKill: number | null; turns: number }[] }
export const seeded = (seed: number) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
export const charsFor = (g: GradeKey): Character[] => bandConfig(g).chars === 'scifi' ? SCIFI : PUPS;

export function listBosses(grade: GradeKey, gradeQs: Question[], electives?: Electives | null, includePending = false): BossRow[] {
  const cfg = bandConfig(grade), mode = roundModeOf(cfg.band), qs = playable(gradeQs, includePending), by = new Map(qs.map(q => [q.key, q]));
  return buildChapters(qs, null, gradeQs).flatMap(ch => ch.levels.filter(l => l.kind === 'boss' && !l.redirect).map(l => {
    const unitKeys = new Set([...levelsOfUnit(ch.levels, l).flatMap(x => x.pool), ...l.pool, ...(l.bossPool ?? [])].filter(k => by.has(k)));
    const skin = skinFor(ch.subject, 'boss', cfg.band, l.unit ?? by.get(l.pool[0])?.unit, { grade, volume: l.volume });
    const s0 = mode ? newRound(mode, 'boss', { grade, weak: bossWeak(grade, ch.subject, electives), noDeath: !cfg.canFail }) : null;
    return { grade, subject: ch.subject, volume: l.volume, unit: l.unit, id: l.id, name: skin?.name ?? l.name, pool: unitKeys.size, bossOnly: (l.bossPool ?? []).filter(k => by.has(k)).length, hp: s0?.monsterMax ?? 0, phases: s0?.def.phases?.map(p => p.hp) ?? [], cap: s0?.cap ?? 0, level: l, chapter: ch };
  }));
}

export function bossQuestions(row: Pick<BossRow, 'grade' | 'level' | 'chapter'>, gradeQs: Question[], rnd = seeded(1), seen = new Set<string>(), includePending = false) {
  const byKey = new Map(playable(gradeQs, includePending).map(q => [q.key, q]));
  const { qs: start, pool } = buildBattlePayload({ cfg: bandConfig(row.grade), chapter: row.chapter, level: row.level, byKey, playableKeys: new Set(byKey.keys()), seen, rnd, sim: true });
  return { start, pool };
}

export function simBoss(row: Pick<BossRow, 'grade' | 'subject' | 'level' | 'chapter'>, gradeQs: Question[], o: SimOpts = {}): BossLog {
  const g = row.grade, cfg = bandConfig(g), mode = roundModeOf(cfg.band);
  if (!mode) throw new Error(`${g} 年级不是回合制`);
  const hs = mode === 'h', cs = charsFor(g), c0 = cs.find(x => x.id === o.charId) ?? cs[0], c = o.major ? { ...c0, major: o.major } : c0;
  const seed = o.seed ?? 1, pa = seeded(seed * 2 + 1), pe = seeded(seed * 2 + 2), p = o.p ?? 1, seen = o.seen ?? new Set<string>();
  const { start, pool: all } = bossQuestions(row, gradeQs, pe, seen);
  let s: RState = newRound(mode, 'boss', { grade: g, weak: bossWeak(g, row.subject, o.electives), noDeath: !cfg.canFail, lowGrade: g === '3' || g === '4' });
  let unused = [...all], t = newTier(Math.round(start.reduce((a, q) => a + q.difficulty, 0) / Math.max(1, start.length)) || 2);
  const used: Question[] = [], rounds: BossLogRound[] = [], curated = new Set(start.map(x => x.key)), wrong = new Set<string>();
  const fresh3 = Math.max(2, Math.floor(all.filter(x => x.difficulty >= 3 && !seen.has(x.key)).length / 2));
  for (let guard = 0; !s.over && guard < 200; guard++) {
    const P = s.side === 'P', left = fresh3 - used.filter(x => x.difficulty >= 3 && !seen.has(x.key)).length;
    let q = drawNext(unused, used, { pred: () => true, curated, seen, tier: t, multi: (xs, pk) => pk(xs), first: !used.length, rnd: pe, boss: { wrong, fresh3Left: left } }).q;
    if (!q) break;
    const heavy = hs && P && o.card === 'heavy';
    if (heavy) q = unused.find(x => x.key !== q!.key && x.difficulty === q!.difficulty + 1) ?? q;
    used.push(q); unused = unused.filter(x => x.key !== q!.key);
    const ok = pa() < p, card: CardKind = heavy ? 'heavy' : 'std', wager = !!(hs && P && o.wager);
    if (!ok) wrong.add(q.key);
    t = !heavy ? nextTier(t, ok) : ok ? { ...t, wrong: 0 } : t;
    const [ns, out] = resolveRound(s, c, { correct: ok, subject: q.subject, difficulty: q.difficulty, fast: o.fast ?? true, card, wager, rng: pe });
    rounds.push(logRound(s, ns, out, q, { card, wager, challenge: false, grade: ok ? 'full' : 'wrong' })); s = ns;
    if (s.over === 'lose' && cfg.canFail && !s.revived) {
      let r = 0; for (let i = 0; i < REVIVE.tries && r < REVIVE.need && REVIVE.tries - i >= REVIVE.need - r; i++) if (pa() < p) r++;
      if (r >= REVIVE.need) s = reviveRound(s);
    }
  }
  return { summary: summarize(rounds, s, { level: row.level.id, monster: row.level.name, seconds: 0 }), rounds };
}

export function batch(row: Pick<BossRow, 'grade' | 'subject' | 'level' | 'chapter'>, gradeQs: Question[], n: number, o: Omit<SimOpts, 'seed'> = {}): BatchStat {
  const perSeed = Array.from({ length: n }, (_, i) => { const { summary: s } = simBoss(row, gradeQs, { ...o, seed: i + 1 }); return { seed: i + 1, result: s.result, correctToKill: s.correctToKill, turns: s.turns }; });
  const ks = perSeed.map(x => x.correctToKill).filter((x): x is number => x != null).sort((a, b) => a - b), r2 = (x: number) => Math.round(x * 100) / 100;
  return { n, kills: ks.length, mean: ks.length ? r2(ks.reduce((a, b) => a + b, 0) / ks.length) : null, median: ks.length ? (ks.length % 2 ? ks[(ks.length - 1) / 2] : r2((ks[ks.length / 2 - 1] + ks[ks.length / 2]) / 2)) : null, max: ks.at(-1) ?? null, min: ks[0] ?? null, perSeed };
}
export const batchCSV = (b: BatchStat) => ['种子,结果,答对几题击杀,回合数', ...b.perSeed.map(x => `${x.seed},${x.result},${x.correctToKill ?? ''},${x.turns}`), '', `场数,${b.n}`, `击杀,${b.kills}`, `均值,${b.mean ?? ''}`, `中位数,${b.median ?? ''}`, `最大,${b.max ?? ''}`, `最小,${b.min ?? ''}`].join('\n') + '\n';
export { bandOf };
