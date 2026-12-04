import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chalNeedOf } from '../game/levels';
import { tierCap, newTier, nextTier, pickByTier, isConsolidating, showConsolidateTag, type Tier } from '../game/consolidate';
import { fillKind } from '../game/inputKind';
import { stemOf, reviewGate, reviewAllowed } from '../game/adaptive';
import { Tex } from '../Tex';
import { TIP_TEXT, rulesFor, playRageDrum, type TipKey } from './rules';
import { Bar, Modal } from './common';
import { judge, ttsText, type Question } from '../game/questions';
import { drawNext, normStem, bossTiered, unseen, refill, REPEAT_CAP } from '../game/draw';
import { pickHarder, anyHarder } from '../game/harder';
import { DmgSum } from './DmgSum';
import { multiRule, pickWithMulti, isMultiSel, type MultiCtx } from '../game/multi';
import { estimateDealt, estimateInfo, estimateOverflow, phaseOverflow, newRound, resolveRound, reviveRound, intentLabel, nextIntent, roundModeOf, roundsLeft, weakOf, shortName, phaseOf, bossWeak, type Electives, type RState, type CardKind, type Wager, type ROut } from '../game/rounds';
import { upcomingIntents, tacticalAdvice, cardTacticalTag, damagePreviewHp } from '../game/tactics';
import { skillById, triggerWhy, TRIGGER_TAG, ringTag, RING_TAG } from '../game/skills';
import { SkillDetail } from './SkillDetail';
import { guardText, phaseCapText } from '../game/dmgText';
import { logRound, summarize, toCSV, logFileName, type BossLogRound, type BossLogSummary } from '../game/bossLog';
import { cardOut, CARDS, PERFECT_FRACTION, PERFECT_NOLIMIT_SEC, REVIVE, ENERGY_CAP, FOCUS_MAX, HURT_CAP } from '../game/balance';
import { timeLimitFor } from '../game/grades';
import { speak } from '../tts';
import { answerFeedback } from '../feedback';
import { sleep } from '../fx/motion';
import { softFor } from '../game/monsterSkin';
import { rotateLock, isInactive } from '../runtimeFlags';
import { usePauseOnHide } from './Battle';
import { AnswerFeedback, BattleStage, InfoModal, PauseOverlay, PerfectMeter, QuestionInput, QuestionTimer, ansAttr, downloadBlob, isModalOpen, lethalFast, monPrefix, resolveMon, useBattleEnv, useBattleKeys, useDirector, type BattleProps } from './battleShared';

type Phase = 'pre' | 'chal' | 'cards' | 'bet' | 'question' | 'anim' | 'feedback' | 'revive-ask' | 'revive-q' | 'retreat';
const isMulti = (q: Question) => (q as Question & { steps?: unknown[] }).steps?.length;
const isSingle = (x: Question) => !isMultiSel(x) && !isMulti(x);
const uniqByKey = (xs: Question[], skip?: Set<string>) => { const s = new Set(skip); return xs.filter(x => !s.has(x.key) && (s.add(x.key), true)); };
const TIMER_SLOT = <span className="timer-slot" aria-hidden>⏱ 00s</span>;
const RING_ARCS = Array.from({ length: ENERGY_CAP }, (_, i) => {
  const a0 = (i / ENERGY_CAP) * 2 * Math.PI - Math.PI / 2 + 0.08, a1 = ((i + 1) / ENERGY_CAP) * 2 * Math.PI - Math.PI / 2 - 0.08;
  return `M ${20 + 16 * Math.cos(a0)} ${20 + 16 * Math.sin(a0)} A 16 16 0 0 1 ${20 + 16 * Math.cos(a1)} ${20 + 16 * Math.sin(a1)}`;
});

export function RoundBattle({
  unit, cfg, c, kind, title, questions, extra, review, onAnswer, onEnd, onQuit, onFlag,
  wagerOn = true, lowGrade = false, tips, onTip, seen, prior, reserve, adj, prevStem, electives, wrongHist, labRng,
}: BattleProps & {
  labRng?: { rng: () => number; rnd: () => number; cur?: Question }; wrongHist?: Set<string>; electives?: Electives | null;
  prevStem?: string; prior?: Question[]; reserve?: Question[]; adj?: Question[][]; wagerOn?: boolean;
  lowGrade?: boolean; tips?: Record<string, boolean>; onTip?: (k: string) => void; seen?: Set<string>;
}) {
  const mode = roundModeOf(cfg.band)!; const hs = mode === 'h';
  const { skin, mon } = resolveMon(cfg.stats, kind, cfg, questions[0], unit);
  const poolExtra = useMemo(() => [...(reserve ?? []), ...(adj ?? []).flat()], []);
  const R = useRef((() => {
    const ks = new Set<string>(), ts = new Set<string>(), pool: Question[] = [];
    for (const q of [...questions, ...[...extra].sort((a, b) => +!!seen?.has(a.key) - +!!seen?.has(b.key)), ...(kind === 'boss' ? reserve ?? [] : [])]) {
      const t = normStem(q); if (!ks.has(q.key) && !ts.has(t)) { ks.add(q.key); ts.add(t); pool.push(q); }
    }
    return {
      pool, used: [] as Question[], priorQs: [...(prior ?? [])], over: false, curated: new Set(questions.map(q => q.key)),
      fresh3Quota: Math.max(2, Math.floor(pool.filter(x => x.difficulty >= 3 && !seen?.has(x.key)).length / 2)),
      maxD: Math.max(0, ...[...questions, ...extra, ...(reserve ?? []), ...(prior ?? [])].filter(x => !isMultiSel(x)).map(x => x.difficulty)),
      poolHasMulti: pool.some(isMultiSel), revSet: new Set(review ?? []), chalKeys: new Set<string>(), rep: new Map<string, number>(),
      wrongSet: new Set<string>(), wrong: [] as string[], wrongQs: [] as Question[], seenTip: { ...(tips ?? {}) } as Record<string, boolean>,
      half: 0, correct: 0, total: 0, shown: 0, lastRev: -1, usedMulti: 0, prevCombo: 0, chalRight: 0,
      exhausted: false, reviveFailed: false, busy: false, ending: false, normalQ: undefined as Question | undefined, hardQ: undefined as Question | undefined,
      tierTrace: [] as { d: number; ok: boolean; extra: boolean; before: number; after: number }[],
    };
  })()).current;
  const chalSeen = useRef(false), tierRef = useRef<Tier>(newTier(Math.round(questions.reduce((a, q) => a + q.difficulty, 0) / Math.max(1, questions.length)) || 2));
  const maxTurns = useMemo(() => new Set([...questions, ...extra, ...poolExtra].map(q => q.key)).size * 2, []);
  const bossOpt = () => kind === 'boss' ? { wrong: wrongHist ?? new Set<string>(), fresh3Left: R.fresh3Quota - R.used.filter(x => x.difficulty >= 3 && !seen?.has(x.key)).length } : undefined;
  const [bs, setBs] = useState<RState>(() => {
    const s0 = newRound(mode, kind, { lowGrade, noDeath: !cfg.canFail, weak: bossWeak(questions[0]?.grade, questions[0]?.subject, electives), grade: questions[0]?.grade });
    const w = __TEST_HOOKS__ ? (window as unknown as { __zyTest?: boolean; __zyTestHp?: number; __zyTestMonHp?: number }) : null;
    const s1 = w?.__zyTest && w.__zyTestMonHp ? { ...s0, monsterHp: w.__zyTestMonHp, monsterMax: w.__zyTestMonHp } : s0;
    return w?.__zyTest && w.__zyTestHp ? { ...s1, playerHp: w.__zyTestHp } : s1;
  });
  const bsRef = useRef(bs); bsRef.current = bs;
  const lab = __TEST_HOOKS__ ? labRng : undefined;
  const bossLog = useRef<{ rounds: BossLogRound[]; t0: number } | null>(__TEST_HOOKS__ ? { rounds: [], t0: Date.now() } : null);
  const writeBossLog = (s: RState, end?: BossLogSummary['result']) => {
    if (!__TEST_HOOKS__ || !bossLog.current) return;
    const L = bossLog.current; (window as unknown as { __zyBossLog?: unknown }).__zyBossLog = { summary: summarize(L.rounds, s, { level: unit ?? title ?? '', monster: mon.name, seconds: Math.round((Date.now() - L.t0) / 100) / 10, end }), rounds: L.rounds };
  };
  const exportBossLog = (ext: 'json' | 'csv') => {
    if (!__TEST_HOOKS__ || !bossLog.current) return;
    const log = (window as unknown as { __zyBossLog?: { rounds: BossLogRound[] } }).__zyBossLog; if (!log) return;
    downloadBlob(logFileName(questions[0]?.grade ?? '', String(unit ?? title ?? 'level').replace(/[^\w\u4e00-\u9fff-]+/g, '_'), ext), ext === 'json' ? JSON.stringify(log, null, 1) : '\ufeff' + toCSV(log.rounds), ext === 'json' ? 'application/json' : 'text/csv');
  };
  const [phase, setPhase] = useState<Phase>('pre'), [pop, setPop] = useState<'' | 'ring' | 'intent' | 'rules'>(''), [ringE, setRingE] = useState<number | null>(null);
  const [cards, setCards] = useState<Record<CardKind, Question> | null>(null), [card, setCard] = useState<CardKind>('std'), [hoverCard, setHoverCard] = useState<CardKind>('std');
  const [wager, setWager] = useState<Wager>(false), [q, setQ] = useState<Question | undefined>(), [animPreviewHp, setAnimPreviewHp] = useState<number | undefined>();
  const [fb, setFb] = useState<{ ok: boolean; o?: ROut; text: string }>(), [canNext, setCanNext] = useState(true), [paused, setPaused] = useState(false);
  const [picked, setPicked] = useState<string>(), [flagged, setFlagged] = useState(false), [chalWhy, setChalWhy] = useState(''), [chal, setChal] = useState(false), [chalMsg, setChalMsg] = useState('');
  const [rv, setRv] = useState<{ list: Question[]; i: number; right: number; tries: number } | null>(null), [reviveMsg, setReviveMsg] = useState('');
  const [view, setView] = useState({ p: bs.playerHp, m: bs.monsterHp }), [ending, setEnding] = useState(false), [ansSide, setAnsSide] = useState<'P' | 'M' | null>(null);
  const [tipNow, setTipNow] = useState<{ k: TipKey; t: string } | null>(null), [betHint, setBetHint] = useState(false), [comboTag, setComboTag] = useState(false), [rageAnim, setRageAnim] = useState(false);
  const [tierNow, setTierNow] = useState(0), [consol, setConsol] = useState(false);
  usePauseOnHide(setPaused, paused);
  const D = useDirector(false, c, 0.75, hs, { skin, soft: softFor(cfg.band) }), falling = view.p <= 0 || view.m <= 0;
  const result = (s: RState) => ({ endReason: s.over === 'lose' ? (R.reviveFailed ? 'reviveFail' as const : 'hp0' as const) : undefined, exhausted: s.over === 'retreat' && R.exhausted, win: s.over !== 'lose' || !cfg.canFail, retreat: s.over === 'retreat', turns: s.turn, correct: R.correct, half: R.half, total: R.total, revived: s.revived, hpPct: s.playerMax ? s.playerHp / s.playerMax : 1, wrongKeys: R.wrong, chalNeed: chalNeedOf(mode, kind, chalSeen.current), chalRight: R.chalRight });
  const quitNow = () => { if (R.ending) return; R.ending = true; if (__TEST_HOOKS__) writeBossLog(bsRef.current, '退出'); if (!R.total) { onQuit(); return; } onEnd({ ...result(bsRef.current), win: false, retreat: false, quit: true }); };
  const { later } = useBattleEnv(paused, quitNow, () => { if (R.ending) return; R.ending = true; const s = bsRef.current, won = s.over === 'win'; if (__TEST_HOOKS__) writeBossLog(s, won ? undefined : '超时'); onEnd({ ...result(s), win: won, retreat: false, timeUp: !won }); }, bs.seg, c.major);
  useEffect(() => {
    const w = window as unknown as { __zyTest?: boolean; __zyPlaySkill?: (id: string) => Promise<void> | undefined };
    if (__TEST_HOOKS__ && w.__zyTest) w.__zyPlaySkill = id => { const k = skillById(id); return k ? D.dir.current?.playSkill(k, { kinder: k.seg === 'K' }) : undefined; };
  }, []);
  const P = (phase === 'anim' || phase === 'feedback') && ansSide ? ansSide === 'P' : bs.side === 'P', il = intentLabel(bs);
  const markTip = (k: string) => { if (R.seenTip[k]) return; R.seenTip[k] = true; onTip?.(k as TipKey); };
  const tip = (k: TipKey) => { if (R.seenTip[k]) return; R.seenTip[k] = true; onTip?.(k); setTipNow({ k, t: TIP_TEXT[k] }); later(() => setTipNow(x => x?.k === k ? null : x), 2500); };
  useEffect(() => { if (bs.combo - R.prevCombo >= 2) { setComboTag(true); const t = setTimeout(() => setComboTag(false), 1800); R.prevCombo = bs.combo; return () => clearTimeout(t); } if (bs.combo < 2) setComboTag(false); R.prevCombo = bs.combo; }, [bs.combo]);
  useEffect(() => {
    const testSkip = __TEST_HOOKS__ && !!(window as unknown as { __zyTest?: boolean }).__zyTest && !(window as unknown as { __zyTestBetPop?: boolean }).__zyTestBetPop;
    if ((phase === 'cards' || phase === 'bet') && hs && wagerOn && bs.side === 'P' && !R.seenTip.betHint && !testSkip) setBetHint(true);
  }, [phase]);
  const closeBetHint = () => { setBetHint(false); markTip('betHint'); };
  const multiCtx = (): MultiCtx => ({ band: cfg.band, side: bs.side as 'P' | 'M', turn: bs.turn + 1, used: R.usedMulti, poolHas: R.poolHasMulti });
  const unseenOf = (xs: Question[]) => unseen(xs, R.used);
  const forceQ = () => (__TEST_HOOKS__ && (window as unknown as { __zyTest?: boolean; __zyForceQ?: string }).__zyTest) ? R.pool.find(x => x.id === (window as unknown as { __zyForceQ?: string }).__zyForceQ) : undefined;
  const harder = (base: Question | undefined, exclude: string[] = []) => {
    if (!base) return undefined;
    const hr = (x: Question) => !seen?.has(x.key) ? 0 : R.wrongSet.has(x.key) ? 1 : 2, byHist = (xs: Question[]) => [...xs].sort((a, b) => hr(a) - hr(b));
    const q = pickHarder({ cur: tierRef.current.tier, lesson: byHist(R.pool), prior: byHist(R.priorQs), used: [...R.used, base], exclude: [base.key, ...exclude, ...(reviewAllowed(R.shown, R.lastRev) ? [] : [...R.revSet])], subject: base.subject, skip: x => !isSingle(x) })?.q;
    if (q) return q;
    const cur = tierRef.current.tier;
    const back = R.used.filter(x => x.difficulty > cur && x.key !== base.key && !exclude.includes(x.key) && !R.chalKeys.has(x.key) && (R.rep.get(x.key) ?? 0) < REPEAT_CAP - 1 && isSingle(x) && x.subject === base.subject);
    return back.find(x => R.wrongSet.has(x.key)) ?? back[0] ?? anyHarder([...R.pool, ...R.priorQs, ...poolExtra, ...R.used], cur, { baseKey: base.key, subject: base.subject, exclude, skip: x => !isSingle(x), seen, wrongRun: R.wrongSet, wrongHist });
  };
  const chooseChal = (on: boolean) => {
    if (phase !== 'chal') return;
    if (on && !R.hardQ) { setChalMsg((R.normalQ?.difficulty ?? 0) >= 5 ? '已经是最难的题了' : '这一关没有更难的题了'); later(() => setChalMsg(''), 2000); return; }
    const x = on ? R.hardQ : R.normalQ; reveal(x); setQ(x); setChal(on); setConsol(!!x && x.difficulty < tierRef.current.base); setPhase('question');
  };
  useEffect(() => { if (phase === 'chal') tip('challenge'); }, [phase, bs.turn]);
  const take = (pred: (x: Question) => boolean = () => true) => {
    const dn = (pr: (x: Question) => boolean) => { const r = drawNext(R.pool, R.used, { pred: pr, strictPred: true, noRepeat: true, curated: R.curated, seen, tier: tierRef.current, multi: (xs, pk) => pickWithMulti(xs, multiCtx(), pk), force: multiRule(multiCtx()).force ? isMultiSel : undefined, first: R.shown === 0 && !R.used.length, boss: bossOpt(), rnd: lab?.rnd }); R.over = !!r.over; return r.q; };
    const revOk = reviewAllowed(R.shown, R.lastRev), nonRev = (x: Question) => pred(x) && !R.revSet.has(x.key);
    const first = R.shown === 0 && prevStem ? dn(x => (revOk || !R.revSet.has(x.key)) && pred(x) && stemOf(x) !== prevStem) : undefined;
    let q = forceQ() ?? first ?? (revOk || !R.revSet.size ? dn(pred) : dn(nonRev));
    if (!q && !revOk && R.revSet.size) { const add = unseenOf(poolExtra).filter(x => nonRev(x) && !R.pool.some(y => y.key === x.key) && !isMultiSel(x)); if (add.length) { R.pool = [...R.pool, add[0]]; q = dn(nonRev); } }
    if (!q) q = dn(pred);
    setConsol(isConsolidating(tierRef.current) && !!q && q.difficulty < tierRef.current.base); return q;
  };
  const reveal = (x: Question | undefined) => {
    if (!x) return x;
    if (R.revSet.has(x.key)) R.lastRev = R.shown;
    R.shown++; if (isMultiSel(x)) R.usedMulti++;
    R.pool = R.pool.filter(y => y.key !== x.key); R.priorQs = R.priorQs.filter(y => y.key !== x.key);
    if (!R.used.includes(x)) R.used.push(x); else R.rep.set(x.key, (R.rep.get(x.key) ?? 0) + 1);
    return x;
  };
  const reviveCandidates = (commit = false) => {
    const okRev = (x: Question) => !R.chalKeys.has(x.key) && !isMultiSel(x);
    const f = uniqByKey(unseenOf([...R.pool, ...R.priorQs.filter(x => x.difficulty <= tierRef.current.tier), ...poolExtra]).filter(okRev)).sort((a, b) => +R.revSet.has(a.key) - +R.revSet.has(b.key)).slice(0, REVIVE.tries);
    if (commit) f.forEach(reveal);
    const fKeys = new Set(f.map(x => x.key));
    let out = [...f, ...uniqByKey([...R.wrongQs, ...R.used], fKeys).filter(x => okRev(x) && (R.rep.get(x.key) ?? 0) < REPEAT_CAP - 1)].slice(0, REVIVE.tries);
    if (out.length < REVIVE.need) out = [...out, ...uniqByKey(R.wrongQs, new Set(out.map(x => x.key))).filter(okRev)].slice(0, REVIVE.tries);
    if (commit) out.filter(x => !fKeys.has(x.key)).forEach(x => R.rep.set(x.key, (R.rep.get(x.key) ?? 0) + 1));
    return out;
  };
  const canRevive = (s: RState) => cfg.canFail && !s.revived && R.wrongQs.length >= 1 && reviveCandidates(false).length >= REVIVE.need;
  const pickCards = (): Record<CardKind, Question> | null => {
    const g = reviewGate(R.pool.filter(x => !isMultiSel(x)), x => R.revSet.has(x.key), reviewAllowed(R.shown, R.lastRev), unseenOf(poolExtra).filter(isSingle));
    if (g.borrowed) R.pool = [...R.pool, g.borrowed];
    const rest = g.list, unseenH = (xs: Question[]) => { const u = xs.filter(x => !seen?.has(x.key)); return u.length ? u : xs; };
    const fq = forceQ(), cap = tierCap(tierRef.current.base), nm = rest.filter(x => !isMulti(x)), capped = nm.filter(x => x.difficulty <= cap);
    const bt = !fq && kind === 'boss' ? bossTiered(nm, { seen, curated: R.curated, tier: tierRef.current, boss: bossOpt()! }) : undefined;
    const base = fq ?? bt?.q ?? pickByTier(unseenH(capped.length ? capped : nm), tierRef.current, true) ?? rest[0]; if (!base) return null;
    R.over = bt ? bt.over : !fq && base.difficulty > tierRef.current.tier && !capped.some(x => x.difficulty <= tierRef.current.tier);
    const light = rest.filter(x => x.key !== base.key && !isMulti(x)).sort((a, b) => Math.abs(a.difficulty - (base.difficulty - 1)) - Math.abs(b.difficulty - (base.difficulty - 1)))[0] ?? base;
    const heavy = rest.find(x => isMulti(x) && x.key !== base.key) ?? harder(base, [light.key]) ?? rest.find(x => !isMulti(x) && x.key !== base.key && x.key !== light.key && x.difficulty === base.difficulty) ?? base;
    return { light, std: base, heavy };
  };
  const doRefill = (log = false) => {
    const r = refill(R.used, reserve ?? [], adj ?? [], R.wrongSet, R.chalKeys, R.rep), have = new Set(R.pool.map(x => x.key));
    R.pool = R.pool.length ? [...R.pool, ...r.pool.filter(x => !have.has(x.key))] : r.pool; R.used = r.used;
    if (!log) return;
    const w = window as unknown as { __zyAdj?: number; __zyRepeats?: number };
    if (r.kind === 'adj') { if (__TEST_HOOKS__) w.__zyAdj = (w.__zyAdj ?? 0) + 1; console.info('[zy] 本关题池出完，补同单元相邻小节', r.pool.length); }
    if (r.kind === 'repeat') { if (__TEST_HOOKS__) w.__zyRepeats = (w.__zyRepeats ?? 0) + 1; console.warn('[zy] 本关和相邻小节都出完了，开始重复', R.used.length); }
  };
  const bailOut = () => { R.exhausted = true; void retreat(bs); };
  useEffect(() => {
    if (phase !== 'pre' || bs.over) return;
    setCard('std'); setWager(false); setCards(null); setQ(undefined); setAnimPreviewHp(undefined); setHoverCard('std'); setChal(false); R.normalQ = undefined; setPicked(undefined); setFb(undefined);
    if (!R.pool.length) { doRefill(true); if (!R.pool.length) { bailOut(); return; } }
    if (hs && P && !multiRule(multiCtx()).force) {
      let cs = pickCards(); if (!cs) { doRefill(); cs = pickCards(); }
      if (cs) { setCards(cs); setPhase('cards'); return; }
      const fbQ = take(); if (fbQ) { setQ(reveal(fbQ)); setPhase(wagerOn ? 'bet' : 'question'); return; }
      bailOut(); return;
    }
    if (bs.mode === 'j' && bs.side === 'P') { const n = take();
      const n2 = n ?? (doRefill(), take()); if (!n2) { bailOut(); return; }
      R.normalQ = n2; R.hardQ = harder(n2); if (R.hardQ) chalSeen.current = true;
      setChalWhy(R.hardQ ? '' : `这一课（含前面学过的小节）最难的题就是难度 ${Math.max(R.maxD, tierRef.current.tier)}，没有更难的了`);
      setPhase('chal'); return;
    }
    const pred = (x: Question) => P || !isMulti(x), pickedQ = take(pred) ?? (doRefill(), take(pred));
    if (!pickedQ) { bailOut(); return; }
    setQ(reveal(pickedQ)); setPhase(hs && wagerOn && P ? 'bet' : 'question');
  }, [phase, bs.turn]);

  const cq = phase === 'revive-q' && rv ? rv.list[rv.i] : q, asking = phase === 'question' || phase === 'revive-q';
  const limit0 = cq ? timeLimitFor(cq, cfg.band, {}) : 0, limit = limit0 && phase !== 'revive-q' && bs.side === 'M' ? Math.max(15, limit0) : limit0;
  const qElapsedRef = useRef(0), qTimerKey = asking ? `${phase}:${cq?.key ?? ''}:${bs.turn}:${rv?.i ?? 0}:${rv?.tries ?? 0}` : '';
  useEffect(() => { R.busy = false; }, [phase, rv?.i, rv?.tries, cq?.key]);
  if (lab) lab.cur = asking ? cq : undefined;
  useEffect(() => { if (cq && cfg.autoTTS && asking) { const t = ttsText(cq); if (t) speak(t, cq.subject === '英语' ? 'en' : 'zh-CN'); } }, [cq?.key, asking]);
  const finish = async (s: RState, played = false) => {
    if (R.ending) return; R.ending = true; setEnding(true); const r = result(s); setPhase('anim'); if (__TEST_HOOKS__) writeBossLog(s);
    if (s.over !== 'retreat' && !played) await Promise.race([r.win ? D.dir.current?.victory() : D.dir.current?.defeat(), sleep(450)]);
    if (D.alive.current) onEnd(r);
  };
  async function retreat(s: RState) { setBs({ ...s, over: 'retreat' }); setPhase('retreat'); await sleep(1200); if (D.alive.current && !R.ending) void finish({ ...s, over: 'retreat' }); }
  async function play(show: () => Promise<unknown> | undefined) { setPhase('anim'); try { await Promise.race([show(), sleep(1800)]); } catch { /* */ } }
  const pickCard = (k: CardKind) => { if (!cards) return; setCard(k); setQ(reveal(cards[k])); setConsol(isConsolidating(tierRef.current) && cards[k].difficulty < tierRef.current.base); setPhase('question'); };

  function submit(val: string) {
    if (!cq || R.busy || R.ending || paused || rotateLock() || isInactive() || (val !== '' && isModalOpen())) return;
    if (phase === 'question') setAnsSide(bs.side as 'P' | 'M');
    const qq = cq, g = val === '' ? 'wrong' : judge(qq, qq.type === '多选' ? val.split('') : val);
    if (phase === 'revive-q' && rv) {
      R.busy = true; const ok = g === 'full', right = rv.right + (ok ? 1 : 0), tries = rv.tries + 1; answerFeedback(ok); setPicked(val);
      if (right >= REVIVE.need) {
        const ns = reviveRound(bs); if (ns.over === 'retreat') { setRv(null); setFb(undefined); void retreat(ns); return; }
        D.dir.current?.recover(); setBs(ns); setView({ p: ns.playerHp, m: ns.monsterHp }); setRv(null); setFb(undefined);
        D.dir.current?.float(D.dir.current.r.hero, '复活！50% 血量', 'heal'); setPhase('pre'); return;
      }
      if (tries >= REVIVE.tries || REVIVE.tries - tries < REVIVE.need - right) {
        R.reviveFailed = true; setRv(null); setPhase('anim');
        setReviveMsg(tries >= REVIVE.tries ? `复活失败：${REVIVE.tries} 次机会用完，只答对 ${right} 道` : `复活失败：剩下 ${REVIVE.tries - tries} 次机会，已经不够答对 ${REVIVE.need} 道了`);
        later(() => { if (D.alive.current) void finish(bs, true); }, 2200); return;
      }
      setRv({ list: rv.list, i: (rv.i + 1) % rv.list.length, right, tries }); return;
    }
    if (phase !== 'question') return;
    R.busy = true; const ok = g !== 'wrong', full = g === 'full', rCard = hs && P ? card : 'std', rChal = chal && bs.side === 'P' && bs.mode === 'j';
    if (ok && P) setAnimPreviewHp(previewHp);
    setPicked(val); answerFeedback(full); setFlagged(false); R.total++;
    if (chal && bs.side === 'P') { R.chalKeys.add(qq.key); if (full) R.chalRight++; }
    const extraHard = (chal && bs.side === 'P') || (hs && P && card === 'heavy'), t0 = tierRef.current;
    if (!extraHard) tierRef.current = nextTier(tierRef.current, full); else if (full) tierRef.current = { ...tierRef.current, wrong: 0 };
    setTierNow(tierRef.current.tier);
    if (__TEST_HOOKS__) { R.tierTrace.push({ d: qq.difficulty, ok: full, extra: extraHard, before: t0.tier, after: tierRef.current.tier }); (window as unknown as { __zyTier?: unknown }).__zyTier = R.tierTrace; }
    if (full) R.correct++; else { if (g === 'partial') { R.correct += 0.5; R.half++; } R.wrong.push(qq.key); R.wrongSet.add(qq.key); R.wrongQs.push(qq); }
    onAnswer(qq, full, val); if (R.pool.some(x => x.key === qq.key)) R.pool = R.pool.filter(x => x.key !== qq.key); if (!R.used.includes(qq)) R.used.push(qq);
    const fast = qElapsedRef.current / 1000 <= (limit ? limit * PERFECT_FRACTION : PERFECT_NOLIMIT_SEC);
    const [ns, o] = resolveRound(bs, c, { correct: ok, partial: g === 'partial', subject: qq.subject, difficulty: qq.difficulty, fast, card: rCard, wager: hs && P && wagerOn ? wager : false, challenge: rChal, rng: lab?.rng });
    if (__TEST_HOOKS__ && bossLog.current) { bossLog.current.rounds.push(logRound(bs, ns, o, qq, { card: rCard, wager: !!(hs && P && wagerOn && wager), challenge: !!rChal, grade: g })); writeBossLog(ns); }
    if (o.partial) tip('partial'); if (o.energyGain) tip('energy'); if (o.perfect && bs.perfectOn) tip('focus'); if (o.dodged && o.side === 'P') tip('dodge'); if (o.perfect) tip('perfect'); if (o.guardUsed) tip('guard'); if (o.capped) tip('cap');
    if (o.rage) { tip('rage'); setRageAnim(true); playRageDrum(); later(() => setRageAnim(false), 1400); }
    const k = o.skill, d = D.dir.current, ovN = phaseOverflow(o), lethal = o.side === 'P' && ns.over === 'win';
    const skTag = k ? TRIGGER_TAG[triggerWhy(bs.sk, bs.seg, bs.energy + o.energyGain)] : undefined; setRingE(ns.energy);
    const shieldFloat = () => { if (o.absorbed) later(() => D.dir.current?.float(D.dir.current.r.monster, `🛡 护盾挡掉 ${o.absorbed}`, 'soft'), 120); };
    const guardFloat = () => { if (ovN > 0) later(() => D.dir.current?.float(D.dir.current.r.monster, guardText(ovN), 'soft'), o.absorbed ? 420 : 160); };
    const hitHero = () => setView(v => ({ ...v, p: ns.playerHp }));
    const run = (hit: () => void) => k && d && o.side === 'P'
      ? (async () => {
          let hitAnim: Promise<void> = Promise.resolve(); void d.heroSkillCast();
          await d.playSkill(k, { maxMs: 1450, tag: skTag, onImpact: () => {
            hit(); setAnimPreviewHp(undefined); setView(v => ({ ...v, m: o.hits.length > 1 ? Math.max(ns.monsterHp, bs.monsterHp - o.hits[0]) : ns.monsterHp, p: ns.playerHp }));
            d.float(d.r.monster, `✨${k.name} ` + (o.hits.length > 1 ? o.hits.map(x => '-' + x).join(' ') : '-' + o.dealt), 'crit');
            shieldFloat(); guardFloat(); if (o.healed) d.healHero(o.healed); if (o.phaseShift) void d.bossPhaseBreak(!!o.rage);
            hitAnim = d.skillMonsterHit(o.hits, { crit: ns.combo >= 3, onStep: step => { if (step > 0) setView(v => ({ ...v, m: ns.monsterHp })); } });
          } }); if (!lethal) await hitAnim;
        })()
      : k && d ? (async () => {
          await (o.brokeCharge ? d.breakCharge(true) : o.brokeShield ? d.breakShield(true) : o.intent === 'idle' ? d.monsterIdleSnooze() : d.dodgeMonster({ heavy: o.intent === 'heavy' && !bs.chargeBroken, perfect: o.perfect, fast: true }));
          await d.playSkill(k, { maxMs: 1000, tag: skTag, onImpact: () => { hitHero(); if (o.healed) d.healHero(o.healed); if (o.downgraded) void d.downgradeEffect(); } });
        })()
      : o.side === 'P'
      ? ok ? d?.playerAttack({ subject: qq.subject, major: c.major, dealt: o.dealt, crit: ns.combo >= 3, dodge: false, healed: o.healed, onImpact: () => { hit(); setAnimPreviewHp(undefined); setView(v => ({ ...v, m: ns.monsterHp, p: ns.playerHp })); shieldFloat(); guardFloat(); if (o.phaseShift) void d.bossPhaseBreak(!!o.rage); } })
        : o.taken ? d?.monsterAttack(o.taken, hitHero, { guarded: o.guardUsed }) : o.dodged ? d?.dodgeMonster({ counter: true }) : sleep(350)
      : o.taken ? d?.monsterAttack(o.taken, hitHero, { heavy: o.intent === 'heavy' && !bs.chargeBroken, guarded: o.guardUsed })
      : o.brokeCharge ? d?.breakCharge() : o.brokeShield ? d?.breakShield() : o.gotShield ? d?.monsterShieldUp(ns.shield)
      : o.intent === 'charge' && !ok ? d?.monsterCharge() : o.intent === 'idle' ? d?.monsterIdleSnooze()
      : ok ? d?.dodgeMonster({ heavy: o.intent === 'heavy' && !bs.chargeBroken, perfect: o.perfect }) : sleep(350);
    void play(lethalFast(lethal, run)).then(() => {
      if (!D.alive.current || R.ending) return;
      setAnimPreviewHp(undefined); setView({ p: ns.playerHp, m: ns.monsterHp }); setBs(ns); setRingE(null);
      setFb({ ok: full, o, text: (full ? '✔ 正确！' : g === 'partial' ? '◐ 漏选了！' : val === '' ? '⏰ 超时了！' : '✘ 答错了！') + o.text + (k ? ` ✨${k.name}：${k.effectText}` : '') + (o.guardUsed ? '（护体：只受 70%）' : '') });
      if (ns.over === 'win') { void finish(ns); return; }
      if (ns.over === 'lose') { void Promise.race([D.dir.current?.defeat(), sleep(450)]).then(() => { if (!D.alive.current || R.ending) return; if (canRevive(ns)) setPhase('revive-ask'); else void finish(ns, true); }); return; }
      setCanNext(full); setPhase('feedback'); if (!full) later(() => setCanNext(true), 2000);
    });
  }
  const submitRef = useRef(submit); submitRef.current = submit;
  const onTimeout = useCallback(() => submitRef.current(''), []), onSubmitQ = useCallback((v: string) => submitRef.current(v), []);
  const next = () => {
    if (bs.over === 'lose') { if (canRevive(bs)) setPhase('revive-ask'); else void finish(bs); return; }
    if (bs.over === 'retreat') { void retreat(bs); return; }
    if (bs.over) { void finish(bs); return; }
    setPhase('pre');
  };
  if (__TEST_HOOKS__ && (window as unknown as { __zyTest?: boolean }).__zyTest) (window as unknown as { __zyAnswer?: () => string | undefined }).__zyAnswer = () => cq?.answer[0];
  useBattleKeys(!(paused || pop || betHint), phase === 'feedback' && canNext ? next : null, phase === 'chal' ? hard => { if (!hard || R.hardQ) chooseChal(hard); } : null);

  const qEst = useMemo(() => {
    if (!P || phase !== 'question' || !cq) return null;
    const inp = { subject: cq.subject, difficulty: cq.difficulty, card: hs ? card : 'std' as CardKind, wager: hs && wagerOn ? wager : false, challenge: chal && bs.mode === 'j' };
    const est = estimateDealt(bs, c, inp), raw = bs.shield > 0 ? estimateDealt({ ...bs, shield: 0 }, c, inp) : est;
    return { est, raw, ov: estimateOverflow(bs, c, inp), info: estimateInfo(bs, c, inp) };
  }, [P, phase, cq, bs, c, hs, card, wagerOn, wager, chal]);
  const cardViews = useMemo(() => !hs || phase !== 'cards' || !cards ? null : (['light', 'std', 'heavy'] as CardKind[]).map(k => {
    const qk = cards[k], inp = { subject: qk.subject, difficulty: qk.difficulty, card: k };
    return { k, q: qk, ct: cardTacticalTag(bs, c, qk, k, wagerOn ? wager : false), est: estimateDealt(bs, c, inp), wagerEst: wagerOn ? estimateDealt(bs, c, { ...inp, wager: true }) : 0, info: estimateInfo(bs, c, inp) };
  }), [hs, phase, cards, bs, c, wagerOn, wager]);
  const cardPreview = useMemo(() => !hs || phase !== 'cards' || !cards ? null : estimateDealt(bs, c, { subject: cards[hoverCard].subject, difficulty: cards[hoverCard].difficulty, card: hoverCard, wager: wagerOn ? wager : false }), [hs, phase, cards, hoverCard, bs, c, wagerOn, wager]);
  const previewHp = phase === 'anim' ? animPreviewHp : qEst ? damagePreviewHp(view.m, qEst.est) : cardPreview !== null ? damagePreviewHp(view.m, cardPreview) : undefined;
  const intentQueue = useMemo(() => upcomingIntents(bs, 3), [bs]), rt = ringTag(bs.sk, bs.seg, c.major, bs.side as 'P' | 'M', ringE ?? bs.energy, { combo: bs.combo, wager: hs && P && wagerOn ? wager : false });
  const advice = useMemo(() => !bs.over && (phase === 'question' || phase === 'cards' || phase === 'bet' || phase === 'chal') ? tacticalAdvice(bs, c, { side: P ? 'P' : 'M', question: cq, estDealt: qEst?.est, estOverflow: qEst?.ov, ringMust: rt === 'must' }) : null, [bs, c, phase, P, cq, qEst, rt]);
  const isEn = cq?.subject === '英语', fk = cq ? fillKind(cq, hs) : 'num', tts = cq ? ttsText(cq) : '';
  const showQ = cq && !ending && (asking || phase === 'feedback' || phase === 'anim'), left = roundsLeft(bs), curTurn = Math.min(bs.turn + (phase === 'feedback' || bs.over ? 0 : 1), bs.cap), tn = tierNow || tierRef.current.tier;
  const monCls = `${phase === 'retreat' ? 'retreating' : ''} ${rageAnim ? 'rage-pop' : ''} ${bs.rage ? 'raged' : ''} ${!bs.over && phase !== 'retreat' && nextIntent(bs) === 'heavy' && !bs.chargeBroken ? 'charging' : ''}`;
  const heroCls = `${bs.guard ? 'has-guard' : ''} ${bs.focus > 0 ? `has-focus focus-${bs.focus}` : ''}`;
  const fbTitle = fb ? `${fb.text}${fb.o?.dealt ? ` 造成 ${fb.o.hits.length > 1 ? fb.o.hits.join('+') : fb.o.dealt}` : ''}${fb.o?.taken ? ` · 受到 ${fb.o.taken}${hurtNote(fb.o)}` : ''}${fb.o?.healed ? ` · 回复 ${fb.o.healed}` : ''}${fb.o?.energyGain ? ` · 能量 +${fb.o.energyGain}${fb.o.bet && fb.o.energyGain >= 2 ? '（含押注额外 +1）' : ''}` : ''}` : '';

  return <div className={`battle ${cfg.theme} ${cfg.stats} rounds side-${bs.side}`}>
    <div className="hud">
      <Bar label="❤" v={view.p} max={bs.playerMax} cls="hp" />
      <QuestionTimer active={asking} paused={paused} limit={limit} timerKey={qTimerKey} elapsedRef={qElapsedRef} onTimeout={onTimeout} idleSlot={TIMER_SLOT} />
      <span data-testid="combo">连击 x{bs.combo}{comboTag && <small className="combo-tag" data-testid="combo-skill" title="技能让这次连击多 +1，前面的数字已经算进去了">含技能 +1</small>}</span>
      {bs.perfectOn && <span data-testid="focus">专注 {'◆'.repeat(bs.focus)}{'◇'.repeat(FOCUS_MAX - bs.focus)}</span>}
      <button className={`energy-ring${rt === 'must' ? ' must' : ''}`} data-testid="energy" aria-label={`能量 ${ringE ?? bs.energy}/${ENERGY_CAP}（${RING_TAG[rt]}），点开看技能说明`} data-e={ringE ?? bs.energy} data-tag={rt} onClick={() => setPop('ring')}>
        <svg viewBox="0 0 40 40" aria-hidden>{RING_ARCS.map((d, i) => <path key={i} d={d} fill="none" strokeWidth="5" strokeLinecap="round" stroke={i < (ringE ?? bs.energy) ? '#ffd54a' : 'rgba(255,255,255,.25)'} />)}<text x="20" y="25" textAnchor="middle" fontSize="13" fill="#fff">⚡</text></svg>{ringE ?? bs.energy}/{ENERGY_CAP}<small className="ring-tag" data-testid="energy-tag">{RING_TAG[rt]}</small></button>
      <span className="grow" />
      <span data-testid="turn" className={`turn-no ${left <= 2 ? 'warn' : ''}`} aria-label={`第 ${curTurn} 回合，最多 ${Math.min(bs.cap, maxTurns)} 回合`}>第 {curTurn} 回合{maxTurns < bs.cap ? <small className="turn-note" data-testid="turn-note">（题少，最多 {maxTurns} 回合）</small> : <small className="turn-cap" data-testid="turn-cap">（最多 {bs.cap}）</small>}</span>
      <span className="grow" /><span className="lvl-title" title={title} data-testid="lvl-title">{title}</span>
      <button className="rules-btn" aria-label="规则说明" data-testid="rules" onClick={() => setPop('rules')}>？</button>
      <button className="pause-btn" aria-label="暂停" data-testid="pause" onClick={() => setPaused(true)}>⏸</button>
    </div>
    {tipNow && !(tipNow.k === 'challenge' && phase === 'chal') && <div className="first-tip" data-testid={'tip-' + tipNow.k} onClick={() => setTipNow(null)}>💡 {tipNow.t}</div>}
    {!bs.over && phase !== 'revive-ask' && phase !== 'revive-q' && <div key={P ? 'P' : 'M'} className={`side-banner ${P ? 'p' : 'm'}`} data-testid="banner" data-side={P ? 'P' : 'M'}>{P ? '⚔ 我方回合：答对就攻击！' : '🛡 对方回合：答对就闪避！'}</div>}
    <div className="arena">
      <div className="mon-info">
        <b>{monPrefix(kind)}<span data-testid="monster-name">{mon.name}</span>{bs.def.phases && ` · 第 ${phaseOf(bs) + 1} 阶段${weakOf(bs) ? `（弱点 ${weakOf(bs)}）` : ''}${bs.rage ? ' · 怒' : ''}`}</b>
        {bs.def.phases ? <div className="seg-bar" data-testid="boss-bar" style={{ ['--seg' as string]: `${(bs.def.phases[1].hp / bs.monsterMax) * 100}%` }}><Bar label="" v={view.m} max={bs.monsterMax} cls={`mhp ${view.m > bs.def.phases[1].hp ? '' : 'phase2'}`} preview={previewHp} /><i className="seg-mark" aria-hidden /></div> : <Bar label="" v={view.m} max={bs.monsterMax} cls="mhp" preview={previewHp} />}
        <button className={`intent intent-${nextIntent(bs)} ${il.grey ? 'grey' : ''} ${!P && asking ? 'now' : ''}`} data-testid="intent" data-intent={nextIntent(bs)} onClick={() => setPop('intent')} aria-label={'怪物意图：' + il.long}>{il.short} ⓘ{bs.shield > 0 && <span data-testid="mshield">（怪物护盾 {bs.shield}：挡你下一击）</span>}</button>
        {intentQueue.length > 1 && <div className="intent-queue" data-testid="intent-queue" aria-label="后续招式预告"><span>随后</span>{intentQueue.slice(1).map((u, idx) => <span key={idx} className={`iq-item intent-${u.intent}`}>{u.short}</span>)}</div>}
        {!P && asking && phase !== 'revive-q' && <div className="intent-now" data-testid="intent-now">{il.long}</div>}
      </div>
      <BattleStage D={D} c={c} mon={mon} kind={kind} heroCls={heroCls} monCls={monCls} shield={bs.shield} monStyle={skin?.hue ? { filter: `hue-rotate(${skin.hue}deg)` } : undefined}
        guardBadge={bs.guard && <div className="guard-badge" data-testid="guard" title="护体：下一次受伤只受 70%" aria-label="护体：下一次受伤只受 70%">🛡️</div>}
        overlays={<>{rageAnim && <div className="rage-banner" data-testid="rage">Boss 怒了！攻击 +20%</div>}{fb?.o?.phaseShift && phase === 'feedback' && <div className="perfect-pop phase-pop" data-testid="phase-shift">{fb.o.rage ? 'Boss 怒了！攻击 +20%' : '第二阶段！'}</div>}{fb?.o?.perfect && phase === 'feedback' && <div className="perfect-pop" data-testid="perfect">完美闪避！</div>}</>} />
      {advice && <div className={`tactical-tip tone-${advice.tone}`} data-testid="tactical-tip">{advice.icon} {advice.text}</div>}
      <div className="hero-name">{c.name}</div>
    </div>
    <div className="quiz">
      <PerfectMeter active={bs.perfectOn && !P && asking && phase !== 'revive-q'} paused={paused} limit={limit} timerKey={qTimerKey} elapsedRef={qElapsedRef} />
      {phase === 'cards' && cardViews && <div className="cards card-pick" data-testid="cards"><p>选一张题卡</p><div className="row gap16">
        {cardViews.map(({ k, q: qk, ct, est, wagerEst, info }) => <button key={k} className={`qcard ${k}`} data-testid={'card-' + k} onMouseEnter={() => setHoverCard(k)} onFocus={() => setHoverCard(k)} onClick={() => pickCard(k)}>
          <b>{CARDS[k].label}</b><span>{qk.subject}{qk.subject === c.major ? <em className="card-major" data-testid={'card-major-' + k}>（主修 ×1.2{c.major === '数学' ? ` · ${shortName(c)} ×1.1` : ''}）</em> : null} · 难度 {qk.difficulty}{isMulti(qk) ? ' · 多步题' : ''}</span>
          <small data-testid={'card-mult-' + k}>伤害 ×{CARDS[k].out} · 答错反击 ×{CARDS[k].ctr}</small>{CARDS[k].out !== 1 && <small className="card-note" data-testid={'card-note-' + k}>题越难效果越足{cardOut(CARDS[k].out, qk.difficulty) !== CARDS[k].out ? ` · 本题 ×${+cardOut(CARDS[k].out, qk.difficulty).toFixed(2)}` : ''}</small>}
          <small className="card-dmg" data-testid={'card-dmg-' + k}>本题预计伤害 ≈ {est}{wagerOn ? `（押注 ≈ ${wagerEst}）` : ''}</small><DmgSum d={info} detail={false} tid={'card-sum-' + k} onCard />
          {ct && <small className={`card-tactic tone-${ct.tone}`}>{ct.text}</small>}</button>)}
      </div></div>}
      {(phase === 'cards' || phase === 'bet') && hs && wagerOn && P && <BetToggle on={wager} set={setWager} />}
      {phase === 'bet' && <div className="cards" data-testid="bet-phase"><p>这一回合是多步题</p><button className="next" data-testid="bet-go" onClick={() => setPhase('question')}>出题 ▶</button></div>}
      {phase === 'chal' && <div className="cards chal-pick" data-testid="chal-toggle" role="group" aria-label="选题难度"><p>这一回合出什么题？<small>（选好才出题、才开始计时）</small></p>
        {tipNow?.k === 'challenge' && <div className="first-tip inline" data-testid="tip-challenge" onClick={() => setTipNow(null)}>💡 {tipNow.t}</div>}
        <div className="row gap16"><button className="qcard default" data-testid="chal-normal" autoFocus onClick={() => chooseChal(false)}><b>普通题 <span className="def-tag">默认</span></b><small>照常出题</small></button>
          <button className={`qcard hot ${R.hardQ ? '' : 'grey'}`} data-testid="chal-on" aria-disabled={!R.hardQ} onClick={() => chooseChal(true)}><b>挑战题 🔥</b><small>{chalMsg || (R.hardQ ? '更难：对 ×1.5 / 错反击 ×1.5' : (chalWhy || '这一回合没有更难的题'))}</small></button></div></div>}
      {showQ && <>
        {phase === 'revive-q' && <div className="revive-banner">复活挑战：答对 2 题（已对 {rv?.right ?? 0}，剩 {REVIVE.tries - (rv?.tries ?? 0)} 次机会）</div>}
        <div className="qmeta"><span className="qmeta-txt">
          {review?.includes(cq.key) && <span className="review-tag" data-testid="review-tag">复习</span>}
          {phase !== 'revive-q' && (P ? '⚔ 攻击题' : '🛡 闪避题')} · {cq.subject} · {cq.type} · 难度{cq.difficulty}
          {phase !== 'revive-q' ? <span data-testid="tier-now">（当前难度 {tn}{tn >= tierCap(tierRef.current.base) ? '，普通题最高' : ''}{cq.difficulty > tn ? (chal || card === 'heavy' ? '，这题难一档' : R.over ? `，这${kind === 'boss' ? '一章' : '一关'}难度 ${tn} 及以下的题这局都出过了，这题更难` : '') : cq.difficulty < tn ? '，这题更容易' : ''}）</span> : null}
          {hs && P && phase !== 'revive-q' ? ` · ${CARDS[card].label}` : ''}{wager && P && phase !== 'revive-q' ? ' · 押注' : ''}
          {chal && P && phase !== 'revive-q' && <span className="chal-tag" data-testid="chal-tag"> · 🔥 挑战题</span>}
          {cq.status !== '已通过' && cq.status !== 'AI初审通过' && <span className="pending">{cq.status}</span>}
          {consol && showConsolidateTag(cfg.band) && phase !== 'revive-q' && <span className="consol-tag" data-testid="consol-tag">巩固题</span>}
        </span>{tts && (cfg.manualTTS || isEn) && <button className="mini" aria-label="朗读" data-testid="tts" onClick={() => speak(tts, isEn ? 'en' : 'zh-CN')}>🔊</button>}</div>
        {P && phase === 'question' && qEst && (() => { const { est, raw, ov, info } = qEst; return <small className="q-dmg" data-testid="q-dmg" data-raw={raw} data-est={est} data-over={ov}>本题答对预计伤害 ≈ {est}{ov > 0 && <b data-testid="q-dmg-phase">（{phaseCapText(est)}）</b>}{raw > est && <b data-testid="q-dmg-shield">（护盾挡掉 {raw - est}，没有护盾是 {raw}）</b>}<em className="q-dmg-sk" data-testid="q-dmg-sk">技能另算</em><span className="hint">（已含连击{hs ? '、押注' : ''}{bs.mode === 'j' ? '、挑战' : ''}、被动、护盾；技能触发时另外乘）</span><DmgSum d={info} detail={false} tid="q-sum" /></small>; })()}
        <div className="qtext" {...ansAttr(cq)}><Tex text={cq.question} /></div>
      </>}
      {asking && cq && <QuestionInput q={cq} qKey={qTimerKey} letters={fk === 'letters'} ime={fk === 'ime'} sci={hs} allowMulti onSubmit={onSubmitQ} />}
      {reviveMsg && <div className="feedback bad" data-testid="revive-fail"><h3>{reviveMsg}</h3></div>}
      {phase === 'anim' && !ending && !falling && !reviveMsg && <div className="anim-wait" data-testid="anim">⚔ 战斗中…</div>}
      {phase === 'retreat' && <div className="feedback ok" data-testid="retreating"><h3>回合用完，怪物撤退了！</h3></div>}
      {phase === 'feedback' && fb && cq && <AnswerFeedback q={cq} ok={fb.ok} title={fbTitle} picked={picked} showMultiWhy reviewMark={!!fb.o?.review}
        dmgNode={fb.o?.dmg && fb.o.dealt > 0 ? <DmgSum d={fb.o.dmg} dealt={fb.o.dealt} absorbed={fb.o.absorbed} /> : undefined}
        onFlag={onFlag} flagged={flagged} onFlagClick={() => { onFlag?.(cq); setFlagged(true); }}
        canNext={canNext} onNext={next} nextLabel={bs.over === 'lose' ? '继续 ▶' : bs.over ? '查看结果 ▶' : '继续 ▶'} testid="feedback" />}
      {phase === 'revive-ask' && <div className="feedback bad"><h3>💫 血量归零</h3><p>复活挑战：最多 4 次机会答对 2 道题（本关的新题），回到 50% 血量（每关 1 次，不计回合）。</p>
        <div className="row gap16 fb-btns"><button className="btn ghost" data-testid="revive-no" onClick={() => { void finish(bs, true); }}>放弃</button><button className="btn" data-testid="revive-yes" onClick={() => { setRv({ list: reviveCandidates(true), i: 0, right: 0, tries: 0 }); setPhase('revive-q'); setPicked(undefined); }}>挑战复活</button></div></div>}
    </div>
    {pop === 'ring' && <InfoModal title="⚡ 能量与技能" okId="ring-ok" onClose={() => setPop('')}><SkillDetail seg={bs.seg} major={c.major} testid="ring-pop" cdLeft={bs.sk.cd} /></InfoModal>}
    {pop === 'intent' && <InfoModal title="怪物意图" okId="intent-ok" onClose={() => setPop('')}><p className="intent-long" data-testid="intent-pop">{il.long}</p><p className="hint">⚔ 攻击 · ⚡ 蓄力（下次重击 ×2）· 💥 重击 · 🛡 护盾</p></InfoModal>}
    {pop === 'rules' && <InfoModal title="规则说明" okId="rules-ok" onClose={() => setPop('')}><ol className="rules-list" data-testid="rules-pop">{rulesFor(bs.mode, kind).map((r, i) => <li key={i}><b>{r[0]}</b>：{r[1]}</li>)}</ol></InfoModal>}
    {betHint && (phase === 'cards' || phase === 'bet') && <Modal onClose={closeBetHint}><h2>新玩法：押注</h2><BetHintList /><button className="btn" data-testid="bet-hint-ok" onClick={closeBetHint}>知道了</button></Modal>}
    {paused && <PauseOverlay onResume={() => setPaused(false)} onQuit={quitNow} />}
    {__TEST_HOOKS__ && (window as unknown as { __zyBossLab?: boolean }).__zyBossLab && <div data-testid="bosslog-export" style={{ position: 'fixed', left: 4, bottom: 4, zIndex: 60, display: 'flex', gap: 4, fontSize: 12 }}>
      <button style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => exportBossLog('json')}>导出 JSON</button><button style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => exportBossLog('csv')}>导出 CSV</button></div>}
  </div>;
}

const fmtM = (m: number) => String(Math.round(m * 100) / 100);
export function hurtNote(o: ROut) {
  const h = o.hurtInfo; if (!h || !h.parts.length || !o.taken) return '';
  const atk = h.parts.filter(([n]) => n !== '护体'), gd = h.parts.filter(([n]) => n === '护体'), prod = atk.reduce((a, [, m]) => a * m, 1);
  return `（基础 ${h.base}${atk.map(([n, m]) => ` × ${n} ×${fmtM(m)}`).join('')}${prod > HURT_CAP + 1e-9 ? `，最多 ×${HURT_CAP}` : ''}${gd.map(([n, m]) => ` × ${n} ×${fmtM(m)}`).join('')} = ${o.taken}）`;
}
export function capNote(o?: ROut) {
  const c = o?.capInfo; if (!c) return '';
  const ps = c.parts?.length ? `${c.parts.map(([n, m]) => `${n} ×${fmtM(m)}`).join(' × ')} = ` : '';
  return `（加成${ps ? '：' + ps : ' '}×${c.raw.toFixed(2)}，已到上限，按 ×${c.used} 算）`;
}
export const BET_LABEL = '押注：答对伤害 ×1.25，能量额外 +1；答错反击 ×1.25，且不能闪避', BET_RESET = '每回合重新选';
export const BET_HINT_LINES = [
  '题卡下面有个「押注」开关，默认是关的；有把握就点一下打开。每回合重新选。',
  '押了：答对伤害 ×1.25，能量额外 +1；答错（半对也算错）反击 ×1.25，而且闪不开。',
  '押注的 ×1.25 也算在「加成上限 ×1.8」里。',
  '不押就照常答题，答错还有机会闪开。',
];
export const BET_HINT = BET_HINT_LINES.join('');
function BetToggle({ on, set }: { on: boolean; set: (f: (x: boolean) => boolean) => void }) {
  return <div className="bet-wrap" data-testid="bet-wrap"><button className={`bet-toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} data-testid="bet-toggle" data-on={on ? '1' : '0'} onClick={() => set(x => !x)}><span className="bt-sw" aria-hidden><span className="bt-knob" /></span><span className="bt-label">{BET_LABEL}</span></button><small className="bet-reset" data-testid="bet-reset">{BET_RESET}</small></div>;
}
function BetHintList() {
  const ref = useRef<HTMLUListElement>(null), [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const chk = () => setMore(el.scrollHeight > el.clientHeight + 2 && el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    chk(); el.addEventListener('scroll', chk, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(chk) : null; ro?.observe(el);
    return () => { el.removeEventListener('scroll', chk); ro?.disconnect(); };
  }, []);
  return <><ul ref={ref} className={`rules-list bet-hint-pop ${more ? 'has-more' : ''}`} data-testid="bet-hint">{BET_HINT_LINES.map((t, i) => <li key={i}>{t}</li>)}</ul>
    {more && <small className="bet-hint-more" data-testid="bet-hint-more" aria-hidden="true">↓ 往下滑还有</small>}</>;
}
