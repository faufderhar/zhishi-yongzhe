import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { noAdjacent } from '../game/adaptive';
import { DESIGN } from '../game/config';
import { QImage, CountVisual } from './QImage';
import { usePhonePortrait } from './Rotate';
import { kinderMon, dashScale } from '../game/monsterSkin';
import { roll as rollSkill, newRoll, segOf, skillsFor, type SkillRoll } from '../game/skills';
import { choicesOf, isCorrect, judge, kinderChoices, sideGroups, ttsText, type Question, type Option } from '../game/questions';
import { newBattle, resolveCorrect, resolveWrong, intentOf, outOfQuestions, newKinder, kinderAnswer, autoAction, type BattleState } from '../game/battle';
import { MONSTER, EXTRA_QUESTION_FACTOR } from '../game/balance';
import { MONSTER_IMG } from '../game/characters';
import { hasQban, qbanState } from '../game/kinderQban';
import { TERM_TEXT, TERM_KEYS, TERM_IMG, TERM_MEDAL_NAME, TERM_MON_NAME, type TermNo } from '../game/kinderTerm';
import { playTermCelebrate } from '../fx/assets';
import { hasVoice, voiceKey, expectVoiceText, afterVoice, speechMs } from '../tts';
import { HOME_LINE } from '../game/voiceLines';
import { softBump } from '../feedback';
import { onTabActive } from '../tabGuard';
import { ANIM_WAIT, AnswerFeedback, BOSS_CROWN, BattleArena, BattleHud, HoldButton, InfoModal, PauseOverlay, QBAN_CLOUD, QuestionInput, Sprite, TEST_DOM, Tex, ansAttr, answerFeedback, canSubmit, fillKind, lethalFast, listen, pendingTag, preloadQban, qbanUrl, raceAnim, sleep, softFor, speak, timeLimitFor, useAutoTts, useBattleEnv, useBattleKeys, useDirector, useKFit, useLatestCb, useMon, useSubmitRef, type BattleProps, type KMonOut } from './battleShared';
export * from './battleShared'; export { MONSTER };
export const K_WAIT = { endMax: 10000, nextCap: 3500, endCap: 4000, margin: 600, finMs: 3000, nextMax: 4000 };
export const kWaitCap = (base: number, ms: number) => Math.max(base, Math.round(ms) > 0 ? Math.round(ms) + K_WAIT.margin : 0), kCorrectLine = (o: { last: boolean; praise: string; skillLine: string; friendLine: string }) => o.last ? o.skillLine + o.friendLine : (o.skillLine || o.praise);
export function usePauseOnHide(setPaused: (b: boolean) => void, paused?: boolean) {
  const portrait = usePhonePortrait(), byRot = useRef(false), pRef = useRef(paused); pRef.current = paused;
  useEffect(() => { if (portrait) { if (!pRef.current) { byRot.current = true; setPaused(true); } } else if (byRot.current) { byRot.current = false; setPaused(false); } }, [portrait, setPaused]);
  useEffect(() => { const u1 = listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') setPaused(true); }), u2 = listen(window, 'zy-back-pause', () => setPaused(true)), u3 = onTabActive(a => { if (!a) setPaused(true); }); return () => { u1(); u2(); u3(); }; }, [setPaused]);
}
const PRAISE = ['真棒！', '太厉害了！', '答对啦！', '你好聪明！', '{mon}笑啦！'], KCOLORS = ['#cfe3ff', '#d5f0c4', '#fff0b3'];
const NO_DRAG = { alt: '', 'aria-hidden': true, draggable: false } as const, EMO = /(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)/u;
const termUrl = (p: string) => (import.meta.env?.BASE_URL ?? './') + p;
const optVoiceKey = (q: Question, ch: Option) => q.type === '判断' ? (ch.key === '对' ? 'p:dui' : 'p:cuo') : expectVoiceText(voiceKey(q.id, `opt${Math.max(0, q.options.findIndex(o => o.key === ch.key))}`), ch.text);
const stemVoiceKey = (q: Question) => expectVoiceText(voiceKey(q.id, 'stem'), ttsText(q), q.question), speakStem = (q: Question, shown?: Option[]) => { const t = ttsText(q); if (t) speak(t, 'zh-CN', { id: q.id, keys: [stemVoiceKey(q), ...(shown ?? []).map(ch => optVoiceKey(q, ch))] }); };
export function splitStem(t: string): { text: string; items: string[] }[] {
  const out: { text: string; items: string[] }[] = [];
  for (const p of t.split(EMO)) if (p) { if (EMO.test(p) && p.match(EMO)![0] === p) { const last = out.at(-1); if (last && !last.text) last.items.push(p); else out.push({ text: '', items: [p] }); } else if (!(/^\s+$/.test(p) && out.length && !out.at(-1)!.text)) out.push({ text: p, items: [] }); }
  return out;
}
const KStem = memo(function KStem({ q }: { q: Question }) {
  const segs = useMemo(() => splitStem(q.question), [q.question]), [lit, setLit] = useState(0); useEffect(() => setLit(0), [q.key]);
  const counting = /数一数|有几/.test(q.question), sides = sideGroups(q); let n = 0;
  if (sides) return <div className="kq" data-testid="kq-sides">{sides.ask}</div>;
  if (q.visual) return <div className="kq">{segs.filter(s => s.text).map((s, i) => <span key={i}>{s.text}</span>)}<CountVisual v={q.visual} />{q.question_image && <QImage image={q.question_image} cls="q-img" fallback={null} />}</div>;
  return <div className="kq">{q.question_image && <QImage image={q.question_image} cls="q-img" fallback={null} />}{segs.map((s, i) => s.text ? <span key={i}>{s.text}</span> : <div key={i} className={`kitems ${s.items.length > 5 ? 'two' : ''}`} data-testid="kitems" data-count={s.items.length}>{s.items.map((e, j) => { const k = ++n; return <button key={j} className={`kitem ${counting && k <= lit ? 'on' : ''}`} aria-label={e} onClick={() => { if (!counting) return; const v = Math.max(lit, k); setLit(v); speak(String(v)); }}>{e}</button>; })}</div>)}</div>;
});
export function KinderBattle({ unit, cfg, c, kind, questions, onAnswer, onEnd, onQuit, term, termLit0 = 0, onTermLit, demoReward = DESIGN.kinderDemoReward }: BattleProps & { demoReward?: boolean; term?: TermNo; termLit0?: number; onTermLit?: (t: TermNo, lit: number) => void }) {
  const rt = useRef({ skRoll: newRoll() as SkillRoll, lastSkill: '', wigId: 0, lock: false, wrong: [] as string[], down: null as string | null, forced: false, sleepy: false, ended: false, paused: false }).current;
  useEffect(() => { if (__TEST_HOOKS__) (window as unknown as { __zyLastSkill?: () => string }).__zyLastSkill = () => rt.lastSkill; }, []);
  const gentle = !term && kind !== 'normal'; const hearts = term ? questions.length + termLit0 : Math.min(questions.length, gentle ? (kind === 'elite' ? 3 : 5) : cfg.questions[kind]);
  const km = useMemo(() => kinderMon(questions[0]?.subject, term ? 'normal' : kind, { grade: questions[0]?.grade, unit: unit ?? questions[0]?.unit }), [questions[0]?.subject, questions[0]?.grade, questions[0]?.unit, term, kind, unit]);
  const gskin0 = gentle ? km.skin : null, qid = gskin0?.id ?? QBAN_CLOUD, [idx, setIdx] = useState(0), [ks, setKs] = useState(() => term ? { ...newKinder(hearts), lit: Math.min(termLit0, hearts) } : newKinder(hearts));
  const [paused, setPaused] = useState(false), [say, setSay] = useState<string | null>(null), [busy, setBusy] = useState(false), [nudge, setNudge] = useState(0), [medal, setMedal] = useState(false);
  const [ui, setUi] = useState({ qFail: false, fx: '' as '' | 'star' | 'shake' | 'demo' | 'ok', justLit: -1, tilt: false, wig: null as string | null, busyLow: false, monFace: null as string | null, home: false, introDone: !term, ended: false, sleepy: false });
  const patch = (p: Partial<typeof ui>) => setUi(u => ({ ...u, ...p })), { qFail, fx, justLit, tilt, wig, busyLow, monFace, home, introDone, ended, sleepy } = ui, useQ = hasQban(qid) && !qFail;
  rt.paused = paused; usePauseOnHide(setPaused, paused); useEffect(() => { if (useQ) preloadQban(qid); }, [qid, useQ]);
  const D = useDirector(true, c, 0.95, false, gskin0 && !useQ ? { skin: gskin0, soft: true } : undefined);
  useKFit(D.stage, { wrap: D.monster, enabled: useQ || km.aspect > 0.85, max: useQ ? 1 : dashScale(km.aspect), dep: `${D.monState}:${qid}` });
  useEffect(() => { if (D.dir.current) D.dir.current.dashK = dashScale(km.aspect); }, [D.monState, km.aspect]);
  const gskin = gskin0 && (useQ || D.monState !== 'fail') ? gskin0 : null, monName = term ? TERM_MON_NAME[term] : gskin?.name ?? '小乌云', monId = gskin?.id ?? 'cloud';
  const kMon: KMonOut | undefined = gskin ? { name: gskin.name, dir: gskin.art.dir, idle: gskin.art.anims.idle.soft, ...(useQ ? { qban: qid } : {}) } : useQ ? { name: '小乌云', dir: '', idle: '', qban: qid } : undefined;
  useEffect(() => { if (!term) return; let live = true; setSay(TERM_TEXT.intro[term]); speak(TERM_TEXT.intro[term], 'zh-CN', { keys: [TERM_KEYS.intro[term]] }); void afterVoice(600, 9000).then(() => { if (live) { setSay(x => x === TERM_TEXT.intro[term] ? null : x); patch({ introDone: true }); } }); return () => { live = false; }; }, [term]);
  const ksRef = useRef(ks); ksRef.current = ks;
  const waitActiveMs = async (ms: number) => { for (let left = ms, last = performance.now(); left > 0 && D.alive.current && !rt.forced;) { await sleep(Math.min(80, Math.max(16, left))); const now = performance.now(); if (!rt.paused) left -= now - last; last = now; } };
  const waitWhilePaused = async () => { while (rt.paused && D.alive.current && !rt.forced) await sleep(80); }, waitVoice = async (min: number, max: number) => { await afterVoice(min, max); await waitWhilePaused(); return D.alive.current && !rt.forced; };
  const kBase = (k: typeof ks, total = Math.max(1, k.first + k.retry + k.demo)) => ({ correct: k.first, total, revived: false, wrongKeys: rt.wrong }), kHead = (k: typeof ks) => ({ first: k.first, retry: k.retry });
  const termSleep = async () => { if (!term || rt.sleepy || rt.ended) return; rt.sleepy = rt.ended = rt.forced = rt.lock = true; setBusy(true); setPaused(false); patch({ sleepy: true }); setSay(null); speak(TERM_TEXT.sleep[term], 'zh-CN', { keys: [TERM_KEYS.sleep[term]] }); await sleep(400); await afterVoice(2500, 8000); if (D.alive.current) onQuit(); };
  const termDone = (k: typeof ks) => { if (rt.ended) return; rt.ended = rt.forced = true; onEnd({ win: true, term, ...kBase(k), kinder: { ...kHead(k), demo: k.demo }, kMon }); };
  const kQuit = () => { const k = ksRef.current; if (term) { if (k.done) termDone(k); else void termSleep(); return; }
    if (rt.ended || rt.forced) return; rt.ended = rt.forced = true;
    if (k.done) { onEnd({ win: true, ...kBase(k), kinder: { ...kHead(k), demo: k.demo }, kMon }); return; }
    if (!(k.first + k.retry + k.demo)) { onQuit(); return; } onEnd({ win: false, quit: true, ...kBase(k, k.first + k.retry + k.demo), kinder: { ...kHead(k), demo: k.demo }, kMon }); };
  const { later: kLater } = useBattleEnv(paused, async () => {
    if (rt.forced || rt.ended) return; rt.forced = rt.lock = true; setBusy(true); await afterVoice(0, K_WAIT.endMax); if (!D.alive.current) return; const k = ksRef.current;
    if (term) { if (k.done) termDone(k); else await termSleep(); return; }
    if (rt.ended) return; rt.ended = true; onEnd({ win: k.done, ...(k.done ? {} : { timeUp: true }), ...kBase(k), kinder: { ...kHead(k), demo: k.demo }, kMon });
  }, 'K', c.major);
  const talk = (t: string, ms = 1600, o?: { keys?: string[]; alt?: string[] }) => { setSay(t); speak(t, 'zh-CN', o); kLater(() => setSay(x => x === t ? null : x), ms); }, flashFace = (f: string) => { if (gentle) { patch({ monFace: f }); kLater(() => patch({ monFace: null }), 1100); } };
  const setWig = (k: string | null) => { clearTimeout(rt.wigId); patch({ wig: null }); if (k) { requestAnimationFrame(() => patch({ wig: k })); rt.wigId = kLater(() => patch({ wig: null }), 1000); } };
  const q = questions[idx], choices = useMemo(() => q ? kinderChoices(q) : [], [q]);
  const kFit = useMemo(() => { const kFit = choices.map(x => gridOf(emojiOnlyN(x.text))).reduce((a, g) => [Math.max(a[0], g[0]), Math.max(a[1], g[1])], [1, 1]); return kFit; }, [choices]);
  useEffect(() => { if (q && cfg.autoTTS && introDone) speakStem(q, choices); }, [q, cfg.autoTTS, introDone]);
  if (!q) return null;
  const T = DESIGN.kinder, kSides = sideGroups(q), qState = qbanState({ tilt, face: monFace, ok: fx === 'ok', home }), monAttr = { alt: monName, 'data-testid': 'kmon', draggable: false as const };
  const answer = (ch: Option) => {
    if (paused || rt.forced || ksRef.current.removed.includes(ch.key)) return;
    if (rt.lock || !introDone) { setNudge(n => n + 1); return; }
    rt.lock = true; setBusy(true); const cur = ksRef.current, ok = isCorrect(q, ch.key);
    if (cur.attempt === 0) { onAnswer(q, ok, ch.key); if (!ok) rt.wrong.push(q.key); }
    const [ns, r] = kinderAnswer(cur, ok, ch.key, choices.filter(x => !q.answer.includes(x.key) && !cur.removed.includes(x.key)).map(x => x.key), demoReward);
    if (ok) answerFeedback(true); else softBump();
    if (r === 'retry') {
      setKs(ns); patch({ tilt: true }); setWig(ch.key); flashFace('😜');
      if (term) talk(TERM_TEXT.retry, T.retryUnlockMs, { keys: [TERM_KEYS.retry] }); else { D.dir.current?.kinderRetry(); talk(gentle ? '再试试～' : '嗯～再想想', T.retryUnlockMs); }
      void waitActiveMs(T.retryUnlockMs).then(() => { if (D.alive.current) { patch({ tilt: false }); if (!rt.forced) { rt.lock = false; setBusy(false); } } }); return;
    }
    if (term) onTermLit?.(term, ns.lit);
    const last = ns.done || idx + 1 >= questions.length, friendLine = gentle ? HOME_LINE(monName) : '小乌云变成你的好朋友啦！';
    let spoken: string, spokenKeys: { keys?: string[] } = {};
    if (r === 'demo') {
      patch({ fx: 'demo', tilt: true }); setWig(ch.key); flashFace('😜'); const right = choices.find(x => q.answer.includes(x.key)); spoken = `我来帮你看看！是${right?.text || '这个'}哦！`;
      if (right) spokenKeys = { keys: ['p:demo_pre', optVoiceKey(q, right), 'p:demo_post'] }; talk(spoken, T.demoMs, right ? { ...spokenKeys, alt: ['p:demo_this'] } : undefined);
    } else if (term) { spoken = TERM_TEXT.heart; spokenKeys = { keys: [TERM_KEYS.heart] }; speak(spoken, 'zh-CN', spokenKeys); patch({ fx: 'ok' });
    } else {
      patch({ fx: 'ok' }); flashFace('😆');
      const praise = PRAISE[Math.floor(Math.random() * PRAISE.length)].replace('{mon}', monName), [nr, k] = rollSkill(rt.skRoll, { seg: 'K', major: c.major, side: 'P', correct: true, rng: Math.random }); rt.skRoll = nr;
      const ks2 = skillsFor('K', c.major), k2 = k ?? (gentle ? ks2[Math.floor(Math.random() * ks2.length)] : null), skillLine = k2 ? `${k2.char}的${k2.name}！` : '';
      spoken = kCorrectLine({ last, praise, skillLine, friendLine }); if (last && gentle) setSay(friendLine); speak(spoken);
      if (k2 && D.dir.current) { rt.lastSkill = k2.id; void D.dir.current.playSkill(k2, { kinder: true, maxMs: 1000 }); patch({ busyLow: true }); } else D.dir.current?.kinderCorrect();
    }
    setKs({ ...ns, removed: r === 'demo' ? choices.filter(x => !q.answer.includes(x.key)).map(x => x.key) : cur.removed }); kLater(() => patch({ justLit: ns.lit - 1 }), r === 'demo' ? 1800 : 600);
    const waitFrom = performance.now(), animMs = r === 'demo' ? T.demoMs : T.correctMs, capOf = (base: number, text: string, o: { keys?: string[] } = {}) => speechMs(text, 'zh-CN', o).then(ms => kWaitCap(base, ms), () => base);
    const capP = capOf(last && r !== 'demo' ? K_WAIT.endCap : K_WAIT.nextCap, spoken, spokenKeys).then(c => !last && r !== 'demo' ? Math.min(K_WAIT.nextMax, c) : c);
    void (async () => {
      await waitActiveMs(animMs); if (!D.alive.current || rt.forced) return; patch({ tilt: false });
      let cap = await capP, from = waitFrom; const left = () => Math.max(0, cap - (performance.now() - from));
      const termStep = async (t: string, key: string, d1: number, min: number, max: number) => { setSay(t); speak(t, 'zh-CN', { keys: [key] }); await waitActiveMs(d1); return waitVoice(min, max); };
      if (last && term) {
        if (!await waitVoice(0, left())) return; patch({ ended: true }); if (!await termStep(TERM_TEXT.end[term], TERM_KEYS.end[term], 400, 1200, 8000)) return;
        setMedal(true); void playTermCelebrate(); if (!await termStep(TERM_TEXT.medal[term], TERM_KEYS.medal[term], 600, 1800, 9000) || rt.ended) return;
        rt.ended = rt.forced = true; onEnd({ win: true, term, ...kBase(ns, idx + 1), kinder: { ...kHead(ns), demo: ns.demo }, kMon }); return;
      }
      if (last) {
        if (r === 'demo') { if (!await waitVoice(0, left())) return; from = performance.now(); cap = await capOf(K_WAIT.endCap, friendLine); if (gentle) setSay(friendLine); speak(friendLine); }
        const finAt = (r === 'demo' ? from : waitFrom) + K_WAIT.finMs, finLeft = () => Math.max(0, finAt - performance.now());
        if (gentle) { patch({ monFace: '👋' }); await waitActiveMs(Math.min(250, finLeft())); patch({ home: true }); await waitActiveMs(finLeft()); } else { await Promise.race([D.dir.current?.kinderFinale(), sleep(finLeft())]); await waitActiveMs(finLeft()); }
        await waitWhilePaused(); if (!D.alive.current || rt.forced || rt.ended) return;
        rt.ended = rt.forced = true; onEnd({ win: true, correct: ns.first, total: idx + 1, revived: false, wrongKeys: rt.wrong, kinder: { ...kHead(ns), demo: ns.demo }, kMon }); return;
      }
      if (!await waitVoice(0, left())) return; patch({ fx: '', busyLow: false, justLit: -1 }); setKs(ns); setIdx(i => i + 1); rt.lock = false; setBusy(false);
    })();
  };
  return <div className="kbattle" data-term-end={term && ended ? '1' : undefined}>
    <div className="ktop"><div className="row gap16 kleft"><HoldButton className="pause-btn" label="暂停（按住）" testid="pause" ms={2000} onDone={() => setPaused(true)}>⏸</HoldButton></div>
      <div className="kbubble" aria-hidden={term && ended ? true : undefined}>{hasVoice() && <button className="kspeaker" aria-label="再听一遍" data-testid="speak" onClick={() => speakStem(q, choices)}>🔊</button>}<KStem q={q} /></div>
      <div className={`hearts ${term ? 'kterm-hearts' : 'smiles'}`} data-testid="hearts" data-term={term ? '1' : undefined} data-gentle={!term && gentle ? '1' : undefined} aria-live="polite" aria-label={`${term ? '爱心' : '开心值'} ${ks.lit}/${ks.hearts}`}>{!term && <span className="hearts-label">开心值</span>}
        {Array.from({ length: ks.hearts }, (_, i) => { const on = i < ks.lit || i === justLit, pop = i === justLit ? 'pop' : ''; return term ? <span key={i} className={`kheart ${on ? 'on' : ''} ${pop}`} data-on={on ? '1' : '0'} data-testid="term-heart"><img className="kh-empty" src={termUrl(TERM_IMG.heartEmpty)} alt="" draggable={false} /><img className="kh-lit" src={termUrl(TERM_IMG.heartLit)} alt="" draggable={false} /></span> : <span key={i} className={`ksmile ${on ? 'on' : 'off'} ${pop}`} data-on={on ? '1' : '0'}>😊</span>; })}
        {!term && <b className="hearts-num" data-testid="hearts-num">{Math.max(ks.lit, justLit + 1)}/{ks.hearts}</b>}</div></div>
    <div className="kstage" ref={D.stage}><div className="fx-shake" ref={D.shake}>
      <div className={`unit-wrap kpup-wrap ${wig ? 'headshake' : ''}`} ref={D.hero} data-testid="kpup"><div className="breathe"><Sprite className="kpup" c={c} /></div>{say && <div key={say + nudge} className={`ksay ${nudge ? 'nudge' : ''}`} data-testid="ksay">{say}</div>}</div>
      {term ? <div className="unit-wrap kmon-wrap kterm-wrap" ref={D.monster} data-testid="term-mon" data-term={term} data-end={ended ? '1' : '0'}>
        {term === 1 ? <div className={`kterm1 ${ended ? 'end' : ''}`}><img className="kterm-overlay" src={termUrl(TERM_IMG.overlay1)} {...NO_DRAG} data-testid="term-overlay" /><img className="kmon qban kterm1-mon" src={qbanUrl(QBAN_CLOUD, ended ? 'happy' : qbanState({ tilt, face: monFace, ok: fx === 'ok', home: false }))} {...monAttr} data-mon="term1" /></div>
          : <div className={`kterm2 ${ended ? 'end' : ''}`}><img className="kmon kterm2-intro" src={termUrl(TERM_IMG.intro2)} {...monAttr} data-mon="term2" /><img className="kterm2-end" src={termUrl(TERM_IMG.end2)} {...NO_DRAG} /></div>}
        <img className="kmon white-flash" ref={D.flash} src={termUrl(TERM_IMG.heartEmpty)} {...NO_DRAG} /></div>
        : <div className={`unit-wrap kmon-wrap ${gentle ? 'gentle hop-in' : ''} ${home ? 'go-home' : ''}`} ref={D.monster} data-testid={gentle ? 'gentle-mon' : undefined}>
          <div className={`breathe slow ${tilt ? 'ktilt' : ''} ${D.monState === 'ok' ? 'has-sheet' : ''}`} data-kboss={kind === 'boss' ? (km.crown ? 'fallback' : 'art') : undefined} style={km.scale !== 1 ? { scale: String(km.scale), transformOrigin: '50% 100%' } : undefined}>
            {kind === 'boss' && km.crown && BOSS_CROWN}
            {useQ ? <img className={`kmon qban ${fx === 'ok' ? 'kmon-happy' : ''}`} src={qbanUrl(qid, qState)} {...monAttr} data-mon={monId} data-qban={qState} onError={() => patch({ qFail: true })} />
              : <img className={`kmon ${ks.lit >= 2 || gentle ? 'smile' : ''} ${fx === 'ok' ? 'kmon-happy' : ''} ${gskin ? 'under-sheet' : ''}`} src={MONSTER_IMG.kinder} {...monAttr} data-mon={monId} />}
            <img className={`kmon white-flash ${gskin && !useQ ? 'under-sheet' : ''}`} ref={D.flash} src={useQ ? qbanUrl(qid, 'default') : MONSTER_IMG.kinder} {...NO_DRAG} /></div>{monFace && !useQ && <div className="mon-face" data-testid="mon-face">{monFace}</div>}</div>}
    </div><canvas className="fx-canvas" ref={D.canvas} />
      {term && sleepy && <div className="sleepy-pop kterm-sleep" data-testid="term-sleep" role="dialog" aria-label={TERM_TEXT.sleep[term]} onClick={onQuit}><div className="sleepy-card"><div className="sleepy-mon"><img src={term === 1 ? qbanUrl(QBAN_CLOUD, 'default') : termUrl(TERM_IMG.intro2)} alt="" draggable={false} /><span className="zzz" aria-hidden>💤</span></div><h2 data-testid="term-sleep-text">{TERM_TEXT.sleep[term]}</h2></div></div>}
      {term && medal && <div className="kterm-medal" data-testid="term-medal" data-term={term} role="status"><img src={termUrl(TERM_IMG.medal[term])} alt={TERM_MEDAL_NAME[term]} draggable={false} /><b>{TERM_MEDAL_NAME[term]}</b></div>}
      {busy && !say && <div key={nudge} className={`kbusy ${busyLow ? 'low' : ''} ${nudge ? 'nudge' : ''}`} data-testid="kbusy">🐶 {c.name}在说话，等一下下哦</div>}</div>
    <div className={`kopts ${busy || !introDone ? 'kwait' : ''}`} data-testid="kopts">{choices.map((ch, i) => {
      const side = kSides ? (ch.text.trim() === '左边' ? kSides.left : kSides.right) : null, gone = ks.removed.includes(ch.key), right = q.answer.includes(ch.key);
      return <button key={ch.key} style={{ background: KCOLORS[i % 3] }} aria-pressed={fx === 'ok' && right} disabled={gone} className={`kopt ${gone ? 'dim' : ''} ${wig === ch.key ? 'kwiggle' : ''} ${fx === 'demo' && right ? 'reveal soft-pulse' : ''} ${fx === 'ok' && right ? 'okmark' : ''}`} data-testid={'opt-' + ch.key} data-correct={TEST_DOM ? (right ? '1' : '0') : undefined}
        onPointerDown={() => { if (rt.lock || paused || !introDone) { rt.down = null; setNudge(n => n + 1); return; } rt.down = ch.key; }} onPointerUp={() => { if (rt.down === ch.key) answer(ch); rt.down = null; }} onPointerCancel={() => { rt.down = null; }} onClick={e => { if (e.detail === 0) answer(ch); }}>
        {side && kSides ? <KSideFace items={side} label={ch.text.trim()} fit={sideFit(Math.max(kSides.left.length, kSides.right.length))} /> : <QImage image={ch.image} cls="kopt-img" fallback={<KOptFace text={ch.text} fit={kFit} />} />}</button>;
    })}</div>{paused && <PauseOverlay onResume={() => setPaused(false)} onQuit={kQuit} />}</div>;
}
/** 小班选项（策划 X-6）：上方 emoji 区 70%，下方文字 30%，不重叠 */
const emojiOnlyN = (t: string) => { const s = t.split(EMO).filter(Boolean); return s.some(x => !EMO.test(x) && x.trim()) ? 0 : s.filter(x => EMO.test(x)).length; };
const gridOf = (n: number) => { const c = n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3; return [c, Math.ceil(Math.max(1, n) / c)]; }, sideFit = (n: number) => { const c = n <= 5 ? Math.max(1, n) : Math.ceil(n / 2); return [c, Math.ceil(Math.max(1, n) / c)]; };
const KOptFace = memo(function KOptFace({ text, fit = [1, 1] }: { text: string; fit?: number[] }) {
  const segs = text.split(EMO).filter(Boolean), emos = segs.filter(x => EMO.test(x)), emo = emos.join(''), rest = segs.filter(x => !EMO.test(x)).join('').trim();
  if (emos.length && !rest) { const [cols, rows] = gridOf(emos.length); return <span className="kcount" data-testid="kcount" data-n={emos.length} style={{ '--cols': cols, '--fc': Math.max(fit[0], cols), '--fr': Math.max(fit[1], rows) } as CSSProperties}>{emos.map((e, i) => <span key={i} className="kcount-i">{e}</span>)}</span>; }
  if (emo && rest) return <span className="kface"><span className="kface-emo">{emo}</span><span className={`kface-txt ${[...rest].length > 4 ? 'small' : ''}`}>{rest}</span></span>;
  const lat = /[A-Za-z]{3,}/.test(text) && !/[\u4e00-\u9fff]/.test(text), wl = lat ? Math.max(...text.split(/\s+/).map(x => x.length)) : 0;
  return <span className={`kopt-text ${[...text].length <= 3 ? 'short' : ''} ${lat ? 'lat' : ''}`} style={{ '--len': Math.max(1, [...text].length), ...(lat ? { '--wl': Math.max(4, wl) } : {}) } as CSSProperties}>{text}</span>;
});
const KSideFace = memo(function KSideFace({ items, label, fit }: { items: string[]; label: string; fit: number[] }) { return <span className="kside" data-testid="kside" data-side={label} data-n={items.length}><span className="kcount kside-grid" style={{ '--cols': fit[0], '--fc': fit[0], '--fr': fit[1] + 0.4 } as CSSProperties}>{items.map((e, i) => <span key={i} className="kcount-i">{e}</span>)}</span><span className="kside-label">{label}</span></span>; });
export function StdBattle({ unit, cfg, c, kind, title, questions, extra, review, g1NoLimit, onAnswer, onEnd, onQuit, onFlag }: BattleProps) {
  const skSeg = segOf(cfg.band), mode = cfg.stats, { skin, mon } = useMon(mode, kind, cfg, questions[0], unit);
  const [queue, setQueue] = useState<Question[]>(questions), [idx, setIdx] = useState(0), [bs, setBs] = useState<BattleState>(() => newBattle(mode, kind, !cfg.canFail));
  const [phase, setPhase] = useState<'question' | 'feedback' | 'anim'>('question'), [paused, setPaused] = useState(false), [intentPop, setIntentPop] = useState(false), [view, setView] = useState({ p: bs.playerHp, m: bs.monsterHp, c: bs.combo });
  const [ui, setUi] = useState({ fb: undefined as { ok: boolean; text: string; dealt?: number; taken?: number } | undefined, canNext: true, picked: undefined as string | undefined, flagged: false, ending: false });
  const rt = useRef({ skRoll: newRoll() as SkillRoll, extraLeft: extra.filter(q => !questions.some(x => x.key === q.key)).slice(0, Math.ceil(questions.length * EXTRA_QUESTION_FACTOR)), correct: 0, total: 0, wrong: [] as string[], busy: false, ending: false, bs }).current;
  rt.bs = bs; const elapsedRef = useRef(0), D = useDirector(false, c, 0.75, false, { skin, soft: softFor(cfg.band) });
  const endWith = (win: boolean, x: { quit?: boolean; timeUp?: boolean } = {}) => onEnd({ win, ...x, correct: rt.correct, half: 0, total: rt.total, revived: false, wrongKeys: rt.wrong }), quitNow = useLatestCb(() => { if (rt.ending) return; rt.ending = true; if (!rt.total) { onQuit(); return; } endWith(false, { quit: true }); });
  usePauseOnHide(setPaused, paused);
  const { later } = useBattleEnv(paused, () => { if (rt.ending) return; rt.ending = true; const won = rt.bs.over === 'win'; endWith(won, { timeUp: !won }); }, skSeg, c.major);
  const q = queue[idx], limit = q ? timeLimitFor(q, cfg.band, { g1NoLimit }) : 0, intent = intentOf(bs.turn), asking = phase === 'question', qKey = asking ? `q:${q?.key ?? ''}:${idx}` : '';
  useEffect(() => { rt.busy = false; }, [phase, idx]); useAutoTts(q, asking, cfg.autoTTS, qq => [stemVoiceKey(qq), ...(qq.type === '选择' || qq.type === '判断' ? choicesOf(qq).map(ch => optVoiceKey(qq, ch)) : [])]);
  const finish = async (s: BattleState) => { if (rt.ending) return; rt.ending = true; setUi(u => ({ ...u, ending: true })); setPhase('anim'); const win = s.over === 'win' || (!s.over && outOfQuestions(s) === 'win') || !cfg.canFail; await raceAnim(() => win ? D.dir.current?.victory() : D.dir.current?.defeat(), 600); if (D.alive.current) endWith(win); };
  const play = async (ns: BattleState, show: () => Promise<void> | undefined) => { setPhase('anim'); await raceAnim(show, 3000); if (!D.alive.current || rt.ending) return false; setView({ p: ns.playerHp, m: ns.monsterHp, c: ns.combo }); setBs(ns); return true; };
  const { onTimeout, onSubmitQ } = useSubmitRef(val => {
    if (!q || phase !== 'question' || !canSubmit(rt.busy, rt.ending, paused, val)) return;
    rt.busy = true; const ok = val !== '' && judge(q, val) !== 'wrong', d = D.dir.current;
    setUi(u => ({ ...u, picked: val, flagged: false, canNext: ok })); answerFeedback(ok); rt.total++; if (ok) rt.correct++; else rt.wrong.push(q.key); onAnswer(q, ok, val);
    if (ok) {
      const a = autoAction(bs), [ns, r] = resolveCorrect(bs, c, a, q.subject, q.difficulty), crit = a === 'attack' && ns.combo >= 3, [nr, sk] = skSeg === 'P12' ? rollSkill(rt.skRoll, { seg: 'P12', major: c.major, side: 'P', correct: true, rng: Math.random }) : [rt.skRoll, null]; rt.skRoll = nr;
      const hitHero = () => setView(v => ({ ...v, p: ns.playerHp, c: ns.combo })), run = sk && d ? (hit: () => void) => (async () => {
        if (a === 'dodge') await d.dodge(); void d.heroSkillCast();
        await d.playSkill(sk, { maxMs: 1000, onImpact: () => { hit(); setView({ p: ns.playerHp, m: ns.monsterHp, c: ns.combo }); d.float(d.r.monster, crit ? `暴击 ${r.dealt}` : `-${r.dealt}`, crit ? 'crit' : 'dmg'); void d.skillMonsterHit([r.dealt], { crit }); if (r.healed) d.healHero(r.healed); } });
        if (r.taken) await d.monsterAttack(r.taken, hitHero);
      })() : (hit: () => void) => d?.playerAttack({ subject: q.subject, major: c.major, dealt: r.dealt, crit, dodge: a === 'dodge', healed: r.healed, taken: r.taken, onImpact: () => { hit(); setView(v => ({ ...v, m: ns.monsterHp, c: ns.combo })); }, onCounter: hitHero });
      void play(ns, lethalFast(ns.over === 'win', run)).then(alive => { if (!alive) return; setUi(u => ({ ...u, fb: { ok: true, text: '✔ 正确！自动' + (a === 'attack' ? (crit ? '💥 连击暴击！' : '⚔ 攻击！') : '🛡 闪避反击！'), dealt: r.dealt, taken: r.taken } })); if (ns.over === 'win') void finish(ns); else setPhase('feedback'); }); return;
    }
    const [ns, r] = resolveWrong(bs, c);
    void play(ns, () => d?.monsterAttack(r.taken, () => setView(v => ({ ...v, p: ns.playerHp, c: ns.combo })))).then(alive => { if (!alive) return; if (ns.over === 'lose') { void finish(ns); return; } setUi(u => ({ ...u, fb: { ok: false, text: val === '' ? '⏰ 超时了' : '答错了', taken: r.taken } })); setPhase('feedback'); later(() => setUi(u => ({ ...u, canNext: true })), 1200); });
  });
  const next = () => { if (bs.over) { void finish(bs); return; } if (idx + 1 >= queue.length) { if (kind !== 'normal' && rt.extraLeft.length) setQueue(qq => [...qq, ...noAdjacent(rt.extraLeft.splice(0, 3), qq.at(-1))]); else { void finish(bs); return; } } setIdx(i => i + 1); setPhase('question'); setUi(u => ({ ...u, picked: undefined, fb: undefined })); };
  const onPause = useCallback(() => setPaused(true), []), closePause = useCallback(() => setPaused(false), []), onIntent = useCallback(() => setIntentPop(true), []), closeIntent = useCallback(() => setIntentPop(false), []);
  useBattleKeys(phase === 'feedback' && ui.canNext && !paused && !intentPop, next); if (!q) return null;
  const isEn = q.subject === '英语', fk = fillKind(q, false), tts = ttsText(q), falling = view.p <= 0 || view.m <= 0;
  return <div className={`battle ${cfg.theme} ${mode}`}>
    <BattleHud hp={view.p} maxHp={bs.playerMax} active={asking} paused={paused} limit={limit} timerKey={qKey} elapsedRef={elapsedRef} onTimeout={onTimeout} combo={view.c} title={title} right={<span>{Math.min(idx + 1, queue.length)}/{queue.length}</span>} onPause={onPause} />
    <BattleArena D={D} c={c} mon={mon} kind={kind} mHp={view.m} mMax={bs.monsterMax} intentAria="怪物意图说明" onIntent={onIntent} shield={bs.monsterShield} heroLabel={`${c.name} · 简易模式${!cfg.canFail ? ' · 不会失败' : ''}`}
      intentBody={<>{intent === 'attack' ? `⚔ 要攻击 ${bs.monsterAtk}` : `🛡 要加盾 +${bs.shieldAmt}`}{bs.monsterShield > 0 && <span data-testid="mshield">（已有护盾 {bs.monsterShield}）</span>} ⓘ</>} />
    <div className="quiz"><div className="qmeta">{review?.includes(q.key) && <span className="review-tag" data-testid="review-tag">复习</span>}{q.subject} · {q.type} · 难度{q.difficulty}{pendingTag(q)}{tts && (cfg.manualTTS || isEn) && <button className="mini" aria-label="朗读" data-testid="tts" onClick={() => speak(tts, isEn ? 'en' : 'zh-CN')}>🔊</button>}</div>
      <div className="qtext" {...ansAttr(q)}><Tex text={q.question} /></div>
      {asking && <QuestionInput q={q} qKey={qKey} optCls={cfg.band === 'G1' ? 'opts big' : 'opts'} letters={fk === 'letters'} ime={fk === 'ime'} optionSpeaker={cfg.optionSpeaker} optVoiceKey={optVoiceKey} onSubmit={onSubmitQ} />}
      {phase === 'anim' && !ui.ending && !falling && ANIM_WAIT}
      {phase === 'feedback' && ui.fb && <AnswerFeedback q={q} ok={ui.fb.ok} title={`${ui.fb.text}${ui.fb.taken ? ` 受到 ${ui.fb.taken} 伤害` : ''}${ui.fb.dealt ? ` 造成 ${ui.fb.dealt} 伤害` : ''}`} picked={ui.picked} onFlag={onFlag} flagged={ui.flagged} onFlagClick={() => { onFlag?.(q); setUi(u => ({ ...u, flagged: true })); }} canNext={ui.canNext} onNext={next} nextLabel={bs.over ? '查看结果 ▶' : '继续 ▶'} />}</div>
    {intentPop && <InfoModal title="怪物意图" okId="intent-ok" onClose={closeIntent}><p className="intent-long" data-testid="intent-pop">{intent === 'attack' ? `下回合攻击 ${bs.monsterAtk} 点` : `护盾，挡 ${bs.shieldAmt} 点伤害`}</p><p className="hint">⚔ 攻击：数字是它这回合打你的伤害 · 🛡 护盾：先挡掉你的一部分伤害</p></InfoModal>}
    {paused && <PauseOverlay onResume={closePause} onQuit={quitNow} />}</div>;
}
