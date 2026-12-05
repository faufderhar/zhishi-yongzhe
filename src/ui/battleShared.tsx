/* Shared battle hooks, leaf timers, stage & question UI */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Tex } from '../Tex';
import { QImage } from './QImage';
import { Bar, HoldButton, Keypad, Modal, ReduceToggle, Sprite, TEST_DOM, downloadFile } from './common';
import { choicesOf, correctText, ttsText, type Option, type Question } from '../game/questions';
import { timeLimitFor, type BandConfig, type LevelKind } from '../game/grades';
import { MONSTERS } from '../game/balance';
import { MONSTER_IMG, type Character } from '../game/characters';
import { skinFor, softFor, type MonSkin } from '../game/monsterSkin';
import { skillsFor } from '../game/skills';
import { fillKind } from '../game/inputKind';
import { qbanUrl, QBAN_CLOUD } from '../game/kinderQban';
import { perfectWindow } from '../game/tactics';
import { speak, isSpeaking } from '../tts';
import { answerFeedback } from '../feedback';
import { Director } from '../fx/director';
import { loadCharAnims, loadMonsterAnims, SheetPlayer, SUBJECT_FX } from '../fx/sheets';
import { preloadSkillArt } from '../fx/skillFx';
import { sleep } from '../fx/motion';
import { setBattlePaused, rotateLock, isInactive } from '../runtimeFlags';
import type { TermNo } from '../game/kinderTerm';
export { Bar, HoldButton, Modal, ReduceToggle, Sprite, TEST_DOM, Tex, answerFeedback, downloadFile, fillKind, isInactive, qbanUrl, QBAN_CLOUD, rotateLock, sleep, softFor, speak, timeLimitFor };
export interface KMonOut { name: string; dir: string; idle: string; qban?: string }
export interface BattleResult {
  term?: TermNo; kMon?: KMonOut; endReason?: 'hp0' | 'reviveFail'; chalNeed?: boolean; chalRight?: number; exhausted?: boolean; half?: number;
  win: boolean; correct: number; total: number; revived: boolean; hpPct?: number; wrongKeys: string[]; retreat?: boolean; turns?: number; timeUp?: boolean; quit?: boolean; kinder?: { first: number; retry: number; demo: number };
}
export interface BattleProps {
  unit?: string; review?: string[]; cfg: BandConfig; c: Character; kind: LevelKind; title: string; questions: Question[]; extra: Question[]; g1NoLimit?: boolean;
  onAnswer: (q: Question, correct: boolean, answer: string) => void; onEnd: (r: BattleResult) => void; onQuit: () => void; onFlag?: (q: Question) => void;
}
export type TestWin = Record<string, unknown> & { __zyTest?: boolean; __zyTestHp?: number; __zyTestMonHp?: number; __zyTestBetPop?: boolean; __zyForceQ?: string; __zyNoArt?: boolean; __zyAdj?: number; __zyRepeats?: number; __zyPlaySkill?: (id: string) => Promise<void> | undefined; __zyAnswer?: () => string | undefined };
type TimerBase = { active: boolean; paused: boolean; limit: number; timerKey: string; elapsedRef: RefObject<number> };
type StageProps = { D: ReturnType<typeof useDirector>; c: Character; mon: { name: string; img: keyof typeof MONSTER_IMG }; kind: LevelKind; heroCls?: string; monCls?: string; monStyle?: CSSProperties; shield?: number; guardBadge?: ReactNode; rageAnim?: boolean; phasePop?: '' | 'p2' | 'rage'; perfectPop?: boolean };
export const FORCE_END = 'zy-force-end', ANIM_WAIT = <div className="anim-wait" data-testid="anim">⚔ 战斗中…</div>;
export const BOSS_CROWN = <svg className="boss-crown in-mon" data-testid="boss-crown" viewBox="0 0 64 40" aria-hidden="true"><path d="M4 36 L8 10 L22 24 L32 4 L42 24 L56 10 L60 36 Z" fill="#ffd23f" stroke="#b8860b" strokeWidth="3" strokeLinejoin="round" /><circle cx="32" cy="26" r="4" fill="#e63946" /><circle cx="16" cy="29" r="3" fill="#4cc9f0" /><circle cx="48" cy="29" r="3" fill="#4cc9f0" /></svg>;
const NOOP = () => {}, KFIT_SEL = '.kpup-wrap > .breathe, .kmon-wrap > .breathe';
export const testWin = () => window as unknown as TestWin, listen = (t: EventTarget, ev: string, fn: EventListenerOrEventListenerObject, opt?: boolean | AddEventListenerOptions) => { t.addEventListener(ev, fn, opt); return () => t.removeEventListener(ev, fn, opt); };
export const isModalOpen = () => !!document.querySelector('.modal-back, [role="dialog"], [role="alertdialog"], .tab-inactive'), canSubmit = (busy: boolean, ending: boolean, paused: boolean, val: string) => !(busy || ending || paused || rotateLock() || isInactive() || (val !== '' && isModalOpen()));
export const ansAttr = (q: Question) => __TEST_HOOKS__ && testWin().__zyTest ? { 'data-ans': q.answer[0] } : {}, monPrefix = (kind: LevelKind) => kind === 'boss' ? '👑 ' : kind === 'elite' ? '⚡ ' : '';
export const pendingTag = (q: Question) => q.status !== '已通过' && q.status !== 'AI初审通过' ? <span className="pending">{q.status}</span> : null, preloadQban = (id: string) => { for (const s of ['default', 'happy', 'mischief'] as const) new Image().src = qbanUrl(id, s); };
export const raceAnim = async (show: () => Promise<unknown> | undefined, ms: number) => { try { await Promise.race([show(), sleep(ms)]); } catch { /* */ } };
export const useMon = (stats: 'std' | 'hs', kind: LevelKind, cfg: BandConfig, q0?: Question, unit?: string) => useMemo(() => {
  const m = MONSTERS[stats][kind], skin = skinFor(q0?.subject, kind, cfg.band, unit ?? q0?.unit, { grade: q0?.grade, volume: q0?.volume });
  return { skin, mon: skin ? { ...m, name: skin.name, img: skin.img } : m, monStyle: skin?.hue ? { filter: `hue-rotate(${skin.hue}deg)` } as CSSProperties : undefined };
}, [stats, kind, cfg.band, q0?.subject, q0?.unit, q0?.grade, q0?.volume, unit]);
export function useTimers() {
  const ids = useRef<number[]>([]), clear = useCallback(() => { ids.current.forEach(clearTimeout); ids.current = []; }, []);
  const later = useCallback((fn: () => void, ms: number) => { const id = window.setTimeout(() => { ids.current = ids.current.filter(x => x !== id); fn(); }, ms); ids.current.push(id); return id; }, []);
  useEffect(() => clear, [clear]); return { later, clear };
}
export function useBattleEnv(paused: boolean, onForceEnd: () => void, seg: Parameters<typeof skillsFor>[0], major: string) {
  const endRef = useRef(onForceEnd); endRef.current = onForceEnd;
  useEffect(() => { setBattlePaused(paused); return () => setBattlePaused(false); }, [paused]);
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null, dead = false;
    const req = async () => { try { const wl = (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock; if (wl && document.visibilityState === 'visible') { lock = await wl.request('screen'); if (dead) void lock.release(); } } catch { /* */ } };
    void req(); const u1 = listen(document, 'visibilitychange', () => { if (document.visibilityState === 'visible') void req(); }), u2 = listen(window, FORCE_END, () => endRef.current());
    return () => { dead = true; u1(); u2(); void lock?.release().catch(NOOP); };
  }, []);
  useEffect(() => { preloadSkillArt(skillsFor(seg, major)); }, [seg, major]); return useTimers();
}
export const useAutoTts = (q: Question | undefined, active: boolean, on: boolean, keys?: (q: Question) => string[]) => { useEffect(() => { const t = q && on && active ? ttsText(q) : ''; if (t) speak(t, q!.subject === '英语' ? 'en' : 'zh-CN', keys ? { id: q!.id, keys: keys(q!) } : undefined); }, [q?.key, active]); };
export const useLatestCb = <A extends unknown[], R>(fn: (...a: A) => R) => { const ref = useRef(fn); ref.current = fn; return useCallback((...a: A) => ref.current(...a), []); };
export const useSubmitRef = (submit: (v: string) => void) => { const onSubmitQ = useLatestCb(submit); return { onTimeout: useCallback(() => onSubmitQ(''), [onSubmitQ]), onSubmitQ }; };
export const lethalFast = (lethal: boolean, run: (hit: () => void) => Promise<void> | undefined) => () => { let hit = NOOP; const p = new Promise<void>(r => { hit = r; }), a = run(hit); return lethal ? Promise.race([a, p.then(() => sleep(120))]) as Promise<void> : a; };
export function useKFit(stage: RefObject<HTMLDivElement | null>, dash?: { wrap: RefObject<HTMLDivElement | null>; enabled: boolean; max: number; dep?: string }) {
  useLayoutEffect(() => {
    const el = stage.current; if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0, lastK = '', lastDash = '';
    const qAll = () => el.querySelectorAll<HTMLElement>(KFIT_SEL), schedule = () => { if (!raf) raf = requestAnimationFrame(fit); };
    const fit = () => {
      raf = 0; let need = 0; qAll().forEach(b => { need = Math.max(need, b.offsetHeight); });
      const raw = need > 0 ? Math.max(0, el.clientHeight - 4) / need : 1, k = Math.min(1, Math.max(0.3, raw)), kb = el.closest('.kbattle'), k3 = k.toFixed(3);
      if (raw < 0.6 && kb && !kb.classList.contains('ktight')) { kb.classList.add('ktight'); schedule(); }
      if (k3 !== lastK) { lastK = k3; el.style.setProperty('--kfit', k3); el.dataset.kfit = k.toFixed(2); }
      if (dash?.enabled && dash.wrap.current) {
        const w = dash.wrap.current, box = (w.querySelector('[data-testid=monster-sheet],img.kmon.qban') as HTMLElement | null) ?? w, cs = getComputedStyle(w);
        const tx = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform).m41, sc = parseFloat(cs.scale) || 1;
        const val = String(Math.max(0, Math.min(dash.max, (el.getBoundingClientRect().right - (box.getBoundingClientRect().right - tx * sc) - 6) / (160 * sc))));
        if (val !== lastDash) { lastDash = val; w.style.setProperty('--kdash', val); }
      }
    };
    const ro = new ResizeObserver(schedule), watch = () => qAll().forEach(b => ro.observe(b)); ro.observe(el);
    const rel = (n: Node) => n instanceof Element && (n.matches('.kpup-wrap,.kmon-wrap,.breathe,.sheet-box,img.kmon,img.kpup') || !!n.closest('.kpup-wrap,.kmon-wrap'));
    const mo = new MutationObserver(ms => { if (ms.some(m => rel(m.target) || [...m.addedNodes, ...m.removedNodes].some(rel))) { watch(); schedule(); } });
    const qImg = dash?.enabled ? dash.wrap.current?.querySelector('img.kmon.qban') as HTMLImageElement | null : null, uImg = qImg && !qImg.complete ? listen(qImg, 'load', schedule, { once: true }) : NOOP;
    watch(); mo.observe(el, { childList: true, subtree: true }); fit();
    return () => { if (raf) cancelAnimationFrame(raf); uImg(); ro.disconnect(); mo.disconnect(); };
  }, [stage, dash?.enabled, dash?.max, dash?.dep]);
}
const attachSheet = (wrap: HTMLElement | null, scale: number, idle: Parameters<SheetPlayer['play']>[0]) => {
  const holder = wrap?.querySelector('.breathe') as HTMLElement | null; if (!holder) return null;
  const pl = new SheetPlayer(scale); holder.classList.add('has-sheet'); holder.appendChild(pl.box); void pl.play(idle); return pl;
};
export function useDirector(gentle: boolean, c: Character, scale: number, hs = false, mon?: { skin: MonSkin | null; soft: boolean }) {
  const stage = useRef<HTMLDivElement>(null), shake = useRef<HTMLDivElement>(null), hero = useRef<HTMLDivElement>(null), monster = useRef<HTMLDivElement>(null);
  const flash = useRef<HTMLImageElement>(null), canvas = useRef<HTMLCanvasElement>(null), dir = useRef<Director | null>(null), alive = useRef(true);
  const [monState, setMonState] = useState<'none' | 'loading' | 'ok' | 'fail'>(mon?.skin?.art ? 'loading' : 'none');
  useEffect(() => {
    alive.current = true; const s = stage.current, sh = shake.current, h = hero.current, m = monster.current, fl = flash.current, cv = canvas.current;
    const d = s && sh && h && m && fl && cv ? new Director({ stage: s, shake: sh, hero: h, monster: m, flash: fl, canvas: cv, heroImg: h.querySelector('img') ?? undefined }, gentle) : null; dir.current = d;
    if (d) {
      void d.preloadFx([...new Set([SUBJECT_FX[c.major], 'hit_spark_light', 'hit_spark_crit', 'heal_star', ...(hs ? ['hs_energy_beam'] : [])].filter(Boolean))]);
      void loadCharAnims(c.id).then(a => { if (a && alive.current && dir.current === d) { const pl = attachSheet(h, scale, a.idle); if (pl) { d.sheets = { player: pl, anims: a, hs }; d.r.heroImg = pl.box; } } });
    }
    const art = mon?.skin?.art, noArt = __TEST_HOOKS__ && !!testWin().__zyNoArt;
    if (art && (!d || noArt)) setMonState('fail');
    else if (d && art && m) {
      setMonState('loading'); const an = art.anims, fk = mon!.soft ? 'soft' : 'json';
      void loadMonsterAnims(art.dir, { idle: an.idle[fk], attack: an.attack[fk], hit: an.hit[fk], defeat: an.defeat[fk] }).then(a => {
        if (!alive.current || dir.current !== d) return;
        const img = m.querySelector('.breathe img') as HTMLElement | null, mh = img?.offsetHeight || img?.getBoundingClientRect().height || 220, sw = (m.closest('.stage') as HTMLElement | null)?.getBoundingClientRect().width || 1e4;
        const pl = a ? attachSheet(m, Math.min(mh / 260, sw * 0.42 / a.idle.meta.frame_width), a.idle) : null; if (!a || !pl) { setMonState('fail'); return; }
        pl.box.dataset.testid = 'monster-sheet'; pl.box.dataset.mon = art.id; pl.box.classList.add('mon-sheet');
        d.monSheets = { player: pl, anims: a, hitFrame: an.attack.hit_frame ?? a.attack.meta.hit_frame ?? 5 }; setMonState('ok');
      });
    }
    const onR = () => dir.current?.resize(), ro = typeof ResizeObserver !== 'undefined' && s ? new ResizeObserver(onR) : null, uR = listen(window, 'resize', onR); if (s) ro?.observe(s);
    return () => { alive.current = false; ro?.disconnect(); uR(); [h, m].forEach(el => el?.querySelector('.breathe')?.classList.remove('has-sheet')); [dir.current?.sheets, dir.current?.monSheets].forEach(st => { st?.player.stop(); st?.player.box.remove(); }); dir.current?.destroy(); dir.current = null; };
  }, [gentle, c.id, mon?.skin?.id, mon?.soft]);
  return useMemo(() => ({ stage, shake, hero, monster, flash, canvas, dir, alive, monState }), [monState]);
}
export function useBattleKeys(enabled: boolean, onNext: (() => void) | null, onChal?: ((hard: boolean) => void) | null) {
  const nextR = useRef(onNext), chalR = useRef(onChal); nextR.current = onNext; chalR.current = onChal;
  useEffect(() => enabled ? listen(window, 'keydown', ev => {
    const e = ev as KeyboardEvent, tag = (e.target as HTMLElement | null)?.tagName; if (e.repeat || rotateLock() || isModalOpen() || tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (nextR.current && (e.key === 'Enter' || e.key === ' ') && tag !== 'BUTTON') { e.preventDefault(); nextR.current(); } else if (chalR.current && (e.key === '1' || e.key === '2')) { e.preventDefault(); chalR.current(e.key === '2'); }
  }) : undefined, [enabled]);
}
export const QuestionTimer = memo(function QuestionTimer({ active, paused, limit, timerKey, elapsedRef, onTimeout, idleSlot }: TimerBase & { onTimeout: () => void; idleSlot?: ReactNode }) {
  const [sec, setSec] = useState(limit), remRef = useRef(limit * 1000), cbRef = useRef(onTimeout); cbRef.current = onTimeout;
  useEffect(() => { if (!timerKey) return; remRef.current = limit * 1000; elapsedRef.current = 0; setSec(limit); }, [timerKey, limit, elapsedRef]);
  useEffect(() => {
    if (!timerKey || paused) return; let last = performance.now();
    const t = window.setInterval(() => { const now = performance.now(), dt = Math.min(250, now - last); last = now; if (isSpeaking() || isInactive()) return; elapsedRef.current += dt;
      if (limit > 0) { remRef.current = Math.max(0, remRef.current - dt); const s = Math.ceil(remRef.current / 1000); setSec(p => p === s ? p : s); if (remRef.current <= 0) { clearInterval(t); cbRef.current(); } }
    }, 100); return () => clearInterval(t);
  }, [timerKey, paused, limit, elapsedRef]);
  if (!active) return <>{idleSlot ?? (limit ? <span className="timer" data-testid="timer">⏱ —s</span> : <span>⏱ 不限时</span>)}</>;
  return limit ? <span className={`timer ${sec <= 5 ? 'low' : ''}`} data-testid="timer">⏱ {sec}s</span> : <span>⏱ 不限时</span>;
});
export const PerfectMeter = memo(function PerfectMeter({ active, paused, limit, timerKey, elapsedRef }: TimerBase) {
  const [elSec, setElSec] = useState(0); useEffect(() => setElSec(0), [timerKey]);
  useEffect(() => { if (!active || paused) return; const t = window.setInterval(() => { const s = elapsedRef.current / 1000; setElSec(p => Math.abs(p - s) >= 0.2 ? s : p); if (!perfectWindow(limit, s, true).active) clearInterval(t); }, 200); return () => clearInterval(t); }, [active, paused, limit, timerKey, elapsedRef]);
  const pw = active ? perfectWindow(limit, elSec, true) : null;
  return pw?.show ? <div className={`perfect-meter ${pw.active ? 'active' : 'expired'}`} data-testid="perfect-meter"><span className="pm-label">{pw.active ? `⚡ 完美闪避窗口 ${pw.leftSec === 0 ? '<1s' : pw.leftSec + 's'}` : '完美闪避窗口已过'}</span><span className="pm-track"><span className="pm-fill" style={{ transform: `scaleX(${pw.pct})` }} /></span></div> : null;
});
export const InfoModal = memo(function InfoModal({ title, okId, onClose, children }: { title: string; okId: string; onClose: () => void; children: ReactNode }) { return <Modal onClose={onClose}><h2>{title}</h2>{children}<button className="btn" data-testid={okId} onClick={onClose}>知道了</button></Modal>; });
export const PauseOverlay = memo(function PauseOverlay({ onResume, onQuit }: { onResume: () => void; onQuit: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return <Modal><h2>⏸ 暂停中</h2><p className="sub">计时已停止</p>{confirm && <p className="pause-q">现在回地图吗？这一关要重新开始哦</p>}<div className="row gap24 pause-btns">
    <button className="btn xl-btn" data-testid="resume" onClick={() => { setConfirm(false); onResume(); }}>{confirm ? '继续玩' : '▶ 继续玩'}</button>
    <button className="btn ghost xl-btn" data-testid={confirm ? 'quit-confirm' : 'quit'} onClick={confirm ? onQuit : () => setConfirm(true)}>回地图</button></div><ReduceToggle /></Modal>;
});
export const QuestionInput = memo(function QuestionInput({ q, qKey, optCls = 'opts', letters, ime, sci, allowMulti, optionSpeaker, optVoiceKey, onSubmit }: {
  q: Question; qKey: string; optCls?: string; letters: boolean; ime: boolean; sci?: boolean; allowMulti?: boolean; optionSpeaker?: boolean; optVoiceKey?: (q: Question, ch: Option) => string; onSubmit: (v: string) => void;
}) {
  const [multi, setMulti] = useState<string[]>([]); useEffect(() => setMulti([]), [qKey]);
  const isSel = q.type === '选择', isChoice = isSel || q.type === '判断', choices = useMemo(() => isChoice ? choicesOf(q) : [], [q, isChoice]), corr = (k: string) => TEST_DOM ? (q.answer.includes(k) ? '1' : '0') : undefined;
  if (allowMulti && q.type === '多选') return <div className="opts">{q.options.map(ch => { const sel = multi.includes(ch.key); return <button key={ch.key} className={`opt ${sel ? 'sel' : ''}`} aria-pressed={sel} data-testid={'opt-' + ch.key} data-correct={corr(ch.key)} onClick={() => setMulti(m => sel ? m.filter(x => x !== ch.key) : [...m, ch.key].sort())}><i>{sel ? '✔' : ch.key}</i><span className="opt-txt"><Tex text={ch.text} /></span></button>; })}<button className="next multi-ok" disabled={!multi.length} data-testid="ok" onClick={() => onSubmit(multi.join(''))}>确定（多选）</button></div>;
  if (isChoice) return <div className={`${optCls} ${isSel ? '' : 'tf'}`}>{choices.map(ch => <div key={ch.key} className="opt-wrap">
    <button className="opt" data-testid={'opt-' + ch.key} data-correct={corr(ch.key)} onClick={() => onSubmit(ch.key)}>{isSel && <i>{ch.key}</i>}<QImage image={ch.image} cls="opt-img" fallback={<span className="opt-txt"><Tex text={ch.text} /></span>} /></button>
    {optionSpeaker && optVoiceKey && isSel && !ch.text.includes('$') && <button className="opt-spk" aria-label="读选项" onClick={() => speak(ch.text, 'zh-CN', { keys: [optVoiceKey(q, ch)] })}>🔈</button>}</div>)}</div>;
  return q.type === '填空' ? <Keypad key={qKey} letters={letters} ime={ime} sci={sci} value="" onChange={NOOP} onOk={onSubmit} /> : null;
});
export const AnswerFeedback = memo(function AnswerFeedback({ q, ok, title, picked, showMultiWhy, reviewMark, dmgNode, onFlag, flagged, onFlagClick, canNext, onNext, nextLabel, testid }: {
  q: Question; ok: boolean; title: string; picked?: string; showMultiWhy?: boolean; reviewMark?: boolean; dmgNode?: ReactNode; onFlag?: (q: Question) => void; flagged: boolean; onFlagClick: () => void; canNext: boolean; onNext: () => void; nextLabel: string; testid?: string;
}) {
  const optSpan = (k: string) => <span key={k}>{k}. <Tex text={q.options.find(o => o.key === k)?.text ?? ''} />　</span>;
  const multi = showMultiWhy && picked && q.type === '多选', ex = multi ? picked.split('').filter(k => !q.answer.includes(k)) : [], miss = multi ? q.answer.filter(k => !picked.includes(k)) : [];
  return <div className={`feedback ${ok ? 'ok' : 'bad'}`} data-testid={testid}><h3>{title}</h3>{dmgNode}
    {!ok && <>{picked && <p>你的答案：{q.type === '选择' || q.type === '多选' ? picked.split('').map(optSpan) : picked}</p>}<p>正确答案：<b><Tex text={correctText(q)} /></b></p>
      {(!!ex.length || !!miss.length) && <p className="expl" data-testid="multi-why">{!!ex.length && <>多选了不该选的：{ex.map(optSpan)}</>}{!!miss.length && <>{ex.length ? '；' : ''}漏选了：{miss.map(optSpan)}</>}</p>}
      {q.explanation && <p className="expl">💡 <Tex text={q.explanation} /></p>}{reviewMark && <p className="hint">已标记「重点复习」</p>}</>}
    <div className="row gap16 fb-btns">{!ok && onFlag && <button className="flag" disabled={flagged} onClick={onFlagClick}>{flagged ? '已告诉家长' : '⚠ 我觉得这题有错'}</button>}<button className="next" data-testid="next" disabled={!canNext} onClick={onNext}>{nextLabel}</button></div></div>;
});
export const BattleStage = memo(function BattleStage({ D, c, mon, kind, heroCls = '', monCls = '', monStyle, shield = 0, guardBadge, rageAnim, phasePop, perfectPop }: StageProps) {
  const src = MONSTER_IMG[mon.img], mCls = `unit monster ${kind}`;
  return <div className="stage" ref={D.stage}><div className="fx-shake" ref={D.shake}>{guardBadge}
    <div className={`unit-wrap hero-wrap ${heroCls}`} ref={D.hero}><div className="breathe"><Sprite className="unit hero" c={c} /></div></div>
    <div className={`unit-wrap mon-wrap ${kind} ${shield > 0 ? 'has-shield' : ''} ${monCls}`} ref={D.monster} style={monStyle}>
      <div className="breathe slow">{kind === 'boss' && BOSS_CROWN}<img className={mCls} src={src} alt={mon.name} data-testid="monster-img" draggable={false} /><img className={`${mCls} white-flash`} ref={D.flash} src={src} alt="" aria-hidden draggable={false} /></div>
      {shield > 0 && <span className="mon-shield-aura" aria-hidden>🛡 {shield}</span>}</div></div>
    {rageAnim && <div className="rage-banner" data-testid="rage">Boss 怒了！攻击 +20%</div>}{phasePop && <div className="perfect-pop phase-pop" data-testid="phase-shift">{phasePop === 'rage' ? 'Boss 怒了！攻击 +20%' : '第二阶段！'}</div>}{perfectPop && <div className="perfect-pop" data-testid="perfect">完美闪避！</div>}<canvas className="fx-canvas" ref={D.canvas} /></div>;
});
export const BattleHud = memo(function BattleHud({ hp, maxHp, combo, comboExtra, mid, title, right, onPause, ...tp }: TimerBase & { hp: number; maxHp: number; onTimeout: () => void; idleSlot?: ReactNode; combo: number; comboExtra?: ReactNode; mid?: ReactNode; title: string; right?: ReactNode; onPause: () => void }) { return <div className="hud"><Bar label="❤" v={hp} max={maxHp} cls="hp" /><QuestionTimer {...tp} /><span data-testid="combo">连击 x{combo}{comboExtra}</span>{mid}<span className="grow" /><span className="lvl-title" title={title} data-testid="lvl-title">{title}</span>{right}<button className="pause-btn" aria-label="暂停" data-testid="pause" onClick={onPause}>⏸</button></div>; });
export const BattleArena = memo(function BattleArena({ mHp, mMax, previewHp, segHp, monMeta, intentCls = 'intent', intentAttr, intentAria, intentBody, onIntent, intentExtra, advice, heroLabel, ...sp }: StageProps & {
  mHp: number; mMax: number; previewHp?: number; segHp?: number; monMeta?: string; intentCls?: string; intentAttr?: string; intentAria: string; intentBody: ReactNode; onIntent: () => void; intentExtra?: ReactNode; advice?: { tone: string; icon: string; text: string } | null; heroLabel: string;
}) {
  return <div className="arena"><div className="mon-info"><b>{monPrefix(sp.kind)}<span data-testid="monster-name">{sp.mon.name}</span>{monMeta}</b>
    {segHp !== undefined ? <div className="seg-bar" data-testid="boss-bar" style={{ ['--seg' as string]: `${(segHp / mMax) * 100}%` }}><Bar label="" v={mHp} max={mMax} cls={`mhp ${mHp > segHp ? '' : 'phase2'}`} preview={previewHp} /><i className="seg-mark" aria-hidden /></div> : <Bar label="" v={mHp} max={mMax} cls="mhp" preview={previewHp} />}
    <button className={intentCls} data-testid="intent" data-intent={intentAttr} onClick={onIntent} aria-label={intentAria}>{intentBody}</button>{intentExtra}</div>
    <BattleStage {...sp} />{advice && <div className={`tactical-tip tone-${advice.tone}`} data-testid="tactical-tip">{advice.icon} {advice.text}</div>}<div className="hero-name">{heroLabel}</div></div>;
});
