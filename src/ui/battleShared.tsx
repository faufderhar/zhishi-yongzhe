/* Shared battle hooks, leaf timers, stage & question UI */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Tex } from '../Tex';
import { QImage } from './QImage';
import { Keypad, Modal, TEST_DOM } from './common';
import { choicesOf, correctText, type Option, type Question } from '../game/questions';
import type { BandConfig, LevelKind } from '../game/grades';
import { MONSTERS } from '../game/balance';
import { MONSTER_IMG, type Character } from '../game/characters';
import { skinFor, type MonSkin } from '../game/monsterSkin';
import { skillsFor } from '../game/skills';
import { qbanUrl } from '../game/kinderQban';
import { perfectWindow } from '../game/tactics';
import { speak, isSpeaking } from '../tts';
import { Director } from '../fx/director';
import { loadCharAnims, loadMonsterAnims, SheetPlayer, SUBJECT_FX } from '../fx/sheets';
import { preloadSkillArt } from '../fx/skillFx';
import { appReduceMotion, setAppReduceMotion, sleep } from '../fx/motion';
import { setBattlePaused, rotateLock, isInactive } from '../runtimeFlags';
import type { TermNo } from '../game/kinderTerm';

export interface KMonOut { name: string; dir: string; idle: string; qban?: string }
export interface BattleResult {
  term?: TermNo; kMon?: KMonOut; endReason?: 'hp0' | 'reviveFail'; chalNeed?: boolean; chalRight?: number;
  exhausted?: boolean; half?: number; win: boolean; correct: number; total: number; revived: boolean;
  hpPct?: number; wrongKeys: string[]; retreat?: boolean; turns?: number; timeUp?: boolean; quit?: boolean;
  kinder?: { first: number; retry: number; demo: number };
}
export interface BattleProps {
  unit?: string; review?: string[]; cfg: BandConfig; c: Character; kind: LevelKind; title: string;
  questions: Question[]; extra: Question[]; g1NoLimit?: boolean;
  onAnswer: (q: Question, correct: boolean, answer: string) => void;
  onEnd: (r: BattleResult) => void; onQuit: () => void; onFlag?: (q: Question) => void;
}

export const FORCE_END = 'zy-force-end';
const NOOP = () => {};
export const isModalOpen = () => !!document.querySelector('.modal-back, [role="dialog"], [role="alertdialog"], .tab-inactive');
export const ansAttr = (q: Question) => __TEST_HOOKS__ && (window as unknown as { __zyTest?: boolean }).__zyTest ? { 'data-ans': q.answer[0] } : {};
export const monPrefix = (kind: LevelKind) => kind === 'boss' ? '👑 ' : kind === 'elite' ? '⚡ ' : '';
export const preloadQban = (id: string) => { for (const s of ['default', 'happy', 'mischief'] as const) new Image().src = qbanUrl(id, s); };
export function resolveMon(stats: 'std' | 'hs', kind: LevelKind, cfg: BandConfig, q0?: Question, unit?: string) {
  const mon0 = MONSTERS[stats][kind], skin = skinFor(q0?.subject, kind, cfg.band, unit ?? q0?.unit, { grade: q0?.grade, volume: q0?.volume });
  return { skin, mon: skin ? { ...mon0, name: skin.name, img: skin.img } : mon0 };
}
export function downloadBlob(name: string, body: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function useTimers() {
  const ids = useRef<number[]>([]), clear = () => { for (const id of ids.current) clearTimeout(id); ids.current = []; };
  const later = (fn: () => void, ms: number) => { const id = window.setTimeout(() => { ids.current = ids.current.filter(x => x !== id); fn(); }, ms); ids.current.push(id); return id; };
  useEffect(() => clear, []);
  return { later, clear };
}
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, dead = false;
    const req = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        if (wl && document.visibilityState === 'visible') { lock = await wl.request('screen'); if (dead) void lock.release(); }
      } catch { /* */ }
    };
    const f = () => { if (document.visibilityState === 'visible') void req(); };
    void req(); document.addEventListener('visibilitychange', f);
    return () => { dead = true; document.removeEventListener('visibilitychange', f); void lock?.release().catch(() => {}); };
  }, []);
}
export function usePauseTimeout(paused: boolean, onQuit: () => void) { useEffect(() => { setBattlePaused(paused); return () => setBattlePaused(false); }, [paused]); void onQuit; }
export function useForceEnd(f: () => void) { const r = useRef(f); r.current = f; useEffect(() => { const h = () => r.current(); window.addEventListener(FORCE_END, h); return () => window.removeEventListener(FORCE_END, h); }, []); }
export function useBattleEnv(paused: boolean, onQuit: () => void, onForceEnd: () => void, seg: Parameters<typeof skillsFor>[0], major: string) {
  useWakeLock(); usePauseTimeout(paused, onQuit); useForceEnd(onForceEnd);
  useEffect(() => { preloadSkillArt(skillsFor(seg, major)); }, [seg, major]);
  return useTimers();
}
export function lethalFast(lethal: boolean, run: (hit: () => void) => Promise<void> | undefined): () => Promise<void> | undefined {
  return () => { let hit = NOOP; const p = new Promise<void>(r => { hit = r; }); const a = run(hit); return lethal ? Promise.race([a, p.then(() => sleep(120))]) as Promise<void> : a; };
}

/** Single rAF-debounced observer for kindergarten stage fit (--kfit) and dash room (--kdash) */
export function useKFit(stage: RefObject<HTMLDivElement | null>, dash?: { wrap: RefObject<HTMLDivElement | null>; enabled: boolean; max: number; dep?: string }) {
  useLayoutEffect(() => {
    const el = stage.current; if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0, lastK = '', lastDash = '';
    const fit = () => {
      raf = 0; let need = 0;
      el.querySelectorAll<HTMLElement>('.kpup-wrap > .breathe, .kmon-wrap > .breathe').forEach(b => { need = Math.max(need, b.offsetHeight); });
      const raw = need > 0 ? Math.max(0, el.clientHeight - 4) / need : 1, k = Math.min(1, Math.max(0.3, raw)), kb = el.closest('.kbattle'), k3 = k.toFixed(3);
      if (raw < 0.6 && kb && !kb.classList.contains('ktight')) { kb.classList.add('ktight'); schedule(); }
      if (k3 !== lastK) { lastK = k3; el.style.setProperty('--kfit', k3); el.dataset.kfit = k.toFixed(2); }
      if (dash?.enabled && dash.wrap.current) {
        const wrap = dash.wrap.current, box = (wrap.querySelector('[data-testid=monster-sheet], img.kmon.qban') as HTMLElement | null) ?? wrap;
        const cs = getComputedStyle(wrap), tx = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform).m41, sc = parseFloat(cs.scale) || 1;
        const val = String(Math.max(0, Math.min(dash.max, (el.getBoundingClientRect().right - (box.getBoundingClientRect().right - tx * sc) - 6) / (160 * sc))));
        if (val !== lastDash) { lastDash = val; wrap.style.setProperty('--kdash', val); }
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(fit); };
    const ro = new ResizeObserver(schedule), watched = new WeakSet<Element>(); ro.observe(el);
    const watch = () => el.querySelectorAll<HTMLElement>('.kpup-wrap > .breathe, .kmon-wrap > .breathe').forEach(b => { if (!watched.has(b)) { watched.add(b); ro.observe(b); } });
    const relevant = (n: Node) => n instanceof Element && (n.matches('.kpup-wrap, .kmon-wrap, .breathe, .sheet-box, img.kmon, img.kpup') || !!n.closest('.kpup-wrap, .kmon-wrap'));
    const mo = new MutationObserver(ms => { if (ms.some(m => relevant(m.target) || [...m.addedNodes, ...m.removedNodes].some(relevant))) { watch(); schedule(); } });
    const qImg = dash?.enabled ? dash.wrap.current?.querySelector('img.kmon.qban') as HTMLImageElement | null : null;
    if (qImg && !qImg.complete) qImg.addEventListener('load', schedule, { once: true });
    watch(); mo.observe(el, { childList: true, subtree: true }); fit();
    return () => { if (raf) cancelAnimationFrame(raf); qImg?.removeEventListener('load', schedule); ro.disconnect(); mo.disconnect(); };
  }, [stage, dash?.enabled, dash?.max, dash?.dep]);
}

function attachSheet(wrap: HTMLElement | null, scale: number, idle: Parameters<SheetPlayer['play']>[0]) {
  const holder = wrap?.querySelector('.breathe') as HTMLElement | null; if (!holder) return null;
  const pl = new SheetPlayer(scale); holder.classList.add('has-sheet'); holder.appendChild(pl.box); void pl.play(idle);
  return pl;
}
export function useDirector(gentle: boolean, c: Character, scale: number, hs = false, mon?: { skin: MonSkin | null; soft: boolean }) {
  const stage = useRef<HTMLDivElement>(null), shake = useRef<HTMLDivElement>(null), hero = useRef<HTMLDivElement>(null);
  const monster = useRef<HTMLDivElement>(null), flash = useRef<HTMLImageElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const dir = useRef<Director | null>(null), alive = useRef(true);
  const [monState, setMonState] = useState<'none' | 'loading' | 'ok' | 'fail'>(mon?.skin?.art ? 'loading' : 'none');
  useEffect(() => {
    alive.current = true;
    const d = stage.current && shake.current && hero.current && monster.current && flash.current && canvas.current
      ? new Director({ stage: stage.current, shake: shake.current, hero: hero.current, monster: monster.current, flash: flash.current, canvas: canvas.current, heroImg: hero.current.querySelector('img') ?? undefined }, gentle) : null;
    dir.current = d;
    if (d) {
      void d.preloadFx([...new Set([SUBJECT_FX[c.major], 'hit_spark_light', 'hit_spark_crit', 'heal_star', ...(hs ? ['hs_energy_beam'] : [])].filter(Boolean))]);
      void loadCharAnims(c.id).then(a => {
        if (!a || !alive.current || dir.current !== d) return;
        const pl = attachSheet(hero.current, scale, a.idle); if (pl) { d.sheets = { player: pl, anims: a, hs }; d.r.heroImg = pl.box; }
      });
    }
    const art = mon?.skin?.art, noArt = __TEST_HOOKS__ && !!(window as unknown as { __zyNoArt?: boolean }).__zyNoArt;
    if (art && (!d || noArt)) setMonState('fail');
    if (d && art && !noArt) {
      setMonState('loading');
      const names = Object.fromEntries((['idle', 'attack', 'hit', 'defeat'] as const).map(k => [k, mon!.soft ? art.anims[k].soft : art.anims[k].json])) as Record<'idle' | 'attack' | 'hit' | 'defeat', string>;
      void loadMonsterAnims(art.dir, names).then(a => {
        if (!alive.current || dir.current !== d || !monster.current) return;
        const img = monster.current.querySelector('.breathe img') as HTMLElement | null;
        const h = img?.offsetHeight || img?.getBoundingClientRect().height || 220;
        const sw = (monster.current.closest('.stage') as HTMLElement | null)?.getBoundingClientRect().width || 1e4;
        const pl = a ? attachSheet(monster.current, Math.min(h / 260, sw * 0.42 / a.idle.meta.frame_width), a.idle) : null;
        if (!a || !pl) { setMonState('fail'); return; }
        pl.box.dataset.testid = 'monster-sheet'; pl.box.dataset.mon = art.id; pl.box.classList.add('mon-sheet');
        d.monSheets = { player: pl, anims: a, hitFrame: art.anims.attack.hit_frame ?? a.attack.meta.hit_frame ?? 5 }; setMonState('ok');
      });
    }
    const onR = () => dir.current?.resize(), ro = typeof ResizeObserver !== 'undefined' && stage.current ? new ResizeObserver(onR) : null;
    window.addEventListener('resize', onR); ro?.observe(stage.current!);
    return () => {
      alive.current = false; ro?.disconnect(); window.removeEventListener('resize', onR);
      for (const el of [hero.current, monster.current]) el?.querySelector('.breathe')?.classList.remove('has-sheet');
      for (const s of [dir.current?.sheets, dir.current?.monSheets]) { s?.player.stop(); s?.player.box.remove(); }
      dir.current?.destroy(); dir.current = null;
    };
  }, [gentle, c.id, mon?.skin?.id, mon?.soft]);
  return { stage, shake, hero, monster, flash, canvas, dir, alive, monState };
}

export function useBattleKeys(enabled: boolean, onNext: (() => void) | null, onChal?: ((hard: boolean) => void) | null) {
  const nextR = useRef(onNext), chalR = useRef(onChal); nextR.current = onNext; chalR.current = onChal;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.repeat || rotateLock() || isModalOpen() || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (nextR.current && (e.key === 'Enter' || e.key === ' ') && tag !== 'BUTTON') { e.preventDefault(); nextR.current(); }
      else if (chalR.current && (e.key === '1' || e.key === '2')) { e.preventDefault(); chalR.current(e.key === '2'); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

/** Leaf countdown timer: isolates 1Hz/10Hz timer ticks from battle parent state */
export const QuestionTimer = memo(function QuestionTimer({ active, paused, limit, timerKey, elapsedRef, onTimeout, idleSlot }: {
  active: boolean; paused: boolean; limit: number; timerKey: string; elapsedRef: RefObject<number>; onTimeout: () => void; idleSlot?: ReactNode;
}) {
  const [sec, setSec] = useState(limit), remRef = useRef(limit * 1000), cbRef = useRef(onTimeout); cbRef.current = onTimeout;
  useEffect(() => { if (!timerKey) return; remRef.current = limit * 1000; elapsedRef.current = 0; setSec(limit); }, [timerKey, limit, elapsedRef]);
  useEffect(() => {
    if (!timerKey || paused) return;
    let last = performance.now();
    const t = window.setInterval(() => {
      const now = performance.now(), dt = Math.min(250, now - last); last = now;
      if (isSpeaking() || isInactive()) return;
      elapsedRef.current += dt;
      if (limit > 0) { remRef.current = Math.max(0, remRef.current - dt); const s = Math.ceil(remRef.current / 1000); setSec(p => p === s ? p : s); if (remRef.current <= 0) { clearInterval(t); cbRef.current(); } }
    }, 100);
    return () => clearInterval(t);
  }, [timerKey, paused, limit, elapsedRef]);
  if (!active) return <>{idleSlot ?? (limit ? <span className="timer" data-testid="timer">⏱ —s</span> : <span>⏱ 不限时</span>)}</>;
  return limit ? <span className={`timer ${sec <= 5 ? 'low' : ''}`} data-testid="timer">⏱ {sec}s</span> : <span>⏱ 不限时</span>;
});

/** Leaf perfect-dodge meter: isolates 5Hz progress updates from RoundBattle */
export const PerfectMeter = memo(function PerfectMeter({ active, paused, limit, timerKey, elapsedRef }: {
  active: boolean; paused: boolean; limit: number; timerKey: string; elapsedRef: RefObject<number>;
}) {
  const [elSec, setElSec] = useState(0);
  useEffect(() => { setElSec(0); }, [timerKey]);
  useEffect(() => {
    if (!active || paused) return;
    const t = window.setInterval(() => { const s = elapsedRef.current / 1000; setElSec(p => Math.abs(p - s) >= 0.2 ? s : p); if (!perfectWindow(limit, s, true).active) clearInterval(t); }, 200);
    return () => clearInterval(t);
  }, [active, paused, limit, timerKey, elapsedRef]);
  if (!active) return null;
  const pw = perfectWindow(limit, elSec, true);
  if (!pw.show) return null;
  return <div className={`perfect-meter ${pw.active ? 'active' : 'expired'}`} data-testid="perfect-meter"><span className="pm-label">{pw.active ? `⚡ 完美闪避窗口 ${pw.leftSec === 0 ? '<1s' : pw.leftSec + 's'}` : '完美闪避窗口已过'}</span><span className="pm-track"><span className="pm-fill" style={{ transform: `scaleX(${pw.pct})` }} /></span></div>;
});

export const BossCrown = () => (
  <svg className="boss-crown in-mon" data-testid="boss-crown" viewBox="0 0 64 40" aria-hidden="true">
    <path d="M4 36 L8 10 L22 24 L32 4 L42 24 L56 10 L60 36 Z" fill="#ffd23f" stroke="#b8860b" strokeWidth="3" strokeLinejoin="round" />
    <circle cx="32" cy="26" r="4" fill="#e63946" /><circle cx="16" cy="29" r="3" fill="#4cc9f0" /><circle cx="48" cy="29" r="3" fill="#4cc9f0" />
  </svg>
);
export const Sprite = ({ c, className }: { c: Character; className?: string }) => <picture>{c.webp && <source srcSet={c.webp} type="image/webp" />}<img className={className} src={c.img} alt={c.name} draggable={false} /></picture>;
export function ReduceToggle() {
  const [on, setOn] = useState(appReduceMotion());
  return <label className="toggle-line"><input type="checkbox" data-testid="reduce-motion" checked={on} onChange={e => { setAppReduceMotion(e.target.checked); setOn(e.target.checked); }} /> 减少动画（不晃屏、不冲刺）</label>;
}
export const InfoModal = ({ title, okId, onClose, children }: { title: string; okId: string; onClose: () => void; children: ReactNode }) => <Modal onClose={onClose}><h2>{title}</h2>{children}<button className="btn" data-testid={okId} onClick={onClose}>知道了</button></Modal>;
export function PauseOverlay({ onResume, onQuit }: { onResume: () => void; onQuit: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return <Modal><h2>⏸ 暂停中</h2><p className="sub">计时已停止</p>{confirm && <p className="pause-q">现在回地图吗？这一关要重新开始哦</p>}
    <div className="row gap24 pause-btns">
      <button className="btn xl-btn" data-testid="resume" onClick={() => { setConfirm(false); onResume(); }}>{confirm ? '继续玩' : '▶ 继续玩'}</button>
      <button className="btn ghost xl-btn" data-testid={confirm ? 'quit-confirm' : 'quit'} onClick={confirm ? onQuit : () => setConfirm(true)}>回地图</button>
    </div><ReduceToggle /></Modal>;
}

/** Long-press button: drives --p via ref/rAF with zero React re-renders during hold */
export function HoldButton({ ms, onDone, children, className, label, testid, shortHint = '按住不放就能暂停' }: {
  ms: number; onDone: () => void; children: ReactNode; className?: string; label: string; testid?: string; shortHint?: string;
}) {
  const btnRef = useRef<HTMLButtonElement>(null), r = useRef({ raf: 0, st: 0, ptrId: null as number | null, done: false, hintT: 0 }).current, [hint, setHint] = useState(false);
  const stop = () => { cancelAnimationFrame(r.raf); r.raf = 0; btnRef.current?.style.setProperty('--p', '0'); };
  useEffect(() => () => { cancelAnimationFrame(r.raf); clearTimeout(r.hintT); }, []);
  const endHold = (e: React.PointerEvent, checkShort: boolean) => {
    if (r.ptrId !== null && e.pointerId !== r.ptrId) return;
    r.ptrId = null; const held = r.st ? performance.now() - r.st : 0, was = r.done; stop(); r.st = 0;
    if (checkShort && !was && held > 0 && held < ms) { speak(shortHint); setHint(true); clearTimeout(r.hintT); r.hintT = window.setTimeout(() => setHint(false), 1800); }
  };
  const tick = () => { const v = Math.min(1, (performance.now() - r.st) / ms); btnRef.current?.style.setProperty('--p', String(v)); if (v >= 1) { r.done = true; r.ptrId = null; stop(); onDone(); } else r.raf = requestAnimationFrame(tick); };
  return <button ref={btnRef} className={`${className ?? ''} hold`} aria-label={label} data-testid={testid} style={{ ['--p' as string]: 0 }}
    onPointerDown={e => { if (r.ptrId !== null) return; r.ptrId = e.pointerId; r.done = false; r.st = performance.now(); r.raf = requestAnimationFrame(tick); }}
    onPointerUp={e => endHold(e, true)} onPointerLeave={e => endHold(e, false)} onPointerCancel={e => endHold(e, false)}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onDone(); }}><span className="hold-ring" aria-hidden />{children}{hint && <span className="hold-hint" data-testid="hold-hint">{shortHint}</span>}</button>;
}

/** Shared single-choice / TF / multi-select / Keypad answer input */
export const QuestionInput = memo(function QuestionInput({ q, qKey, optCls = 'opts', letters, ime, sci, allowMulti, optionSpeaker, optVoiceKey, onSubmit }: {
  q: Question; qKey: string; optCls?: string; letters: boolean; ime: boolean; sci?: boolean;
  allowMulti?: boolean; optionSpeaker?: boolean; optVoiceKey?: (q: Question, ch: Option) => string; onSubmit: (v: string) => void;
}) {
  const [multi, setMulti] = useState<string[]>([]); useEffect(() => { setMulti([]); }, [qKey]);
  const choices = useMemo(() => q.type === '选择' || q.type === '判断' ? choicesOf(q) : [], [q]);
  const corr = (k: string) => TEST_DOM ? (q.answer.includes(k) ? '1' : '0') : undefined;
  if (allowMulti && q.type === '多选') return <div className="opts">
    {q.options.map(ch => {
      const sel = multi.includes(ch.key);
      return <button key={ch.key} className={`opt ${sel ? 'sel' : ''}`} aria-pressed={sel} data-testid={'opt-' + ch.key} data-correct={corr(ch.key)}
        onClick={() => setMulti(m => sel ? m.filter(x => x !== ch.key) : [...m, ch.key].sort())}>
        <i>{sel ? '✔' : ch.key}</i><span className="opt-txt"><Tex text={ch.text} /></span>
      </button>;
    })}
    <button className="next multi-ok" disabled={!multi.length} data-testid="ok" onClick={() => onSubmit(multi.join(''))}>确定（多选）</button>
  </div>;
  if (q.type === '选择' || q.type === '判断') return <div className={`${optCls} ${q.type === '判断' ? 'tf' : ''}`}>
    {choices.map(ch => <div key={ch.key} className="opt-wrap">
      <button className="opt" data-testid={'opt-' + ch.key} data-correct={corr(ch.key)} onClick={() => onSubmit(ch.key)}>
        {q.type === '选择' && <i>{ch.key}</i>}<QImage image={ch.image} cls="opt-img" fallback={<span className="opt-txt"><Tex text={ch.text} /></span>} />
      </button>
      {optionSpeaker && optVoiceKey && q.type === '选择' && !ch.text.includes('$') &&
        <button className="opt-spk" aria-label="读选项" onClick={() => speak(ch.text, 'zh-CN', { keys: [optVoiceKey(q, ch)] })}>🔈</button>}
    </div>)}
  </div>;
  return q.type === '填空' ? <Keypad key={qKey} letters={letters} ime={ime} sci={sci} value="" onChange={NOOP} onOk={onSubmit} /> : null;
});

/** Shared feedback card for StdBattle & RoundBattle */
export function AnswerFeedback({ q, ok, title, picked, showMultiWhy, reviewMark, dmgNode, onFlag, flagged, onFlagClick, canNext, onNext, nextLabel, testid }: {
  q: Question; ok: boolean; title: string; picked?: string; showMultiWhy?: boolean; reviewMark?: boolean;
  dmgNode?: ReactNode; onFlag?: (q: Question) => void; flagged: boolean; onFlagClick: () => void; canNext: boolean; onNext: () => void; nextLabel: string; testid?: string;
}) {
  const optSpan = (k: string) => <span key={k}>{k}. <Tex text={q.options.find(o => o.key === k)?.text ?? ''} />　</span>;
  const ex = showMultiWhy && picked && q.type === '多选' ? picked.split('').filter(k => !q.answer.includes(k)) : [];
  const miss = showMultiWhy && picked && q.type === '多选' ? q.answer.filter(k => !picked.includes(k)) : [];
  return <div className={`feedback ${ok ? 'ok' : 'bad'}`} data-testid={testid}><h3>{title}</h3>{dmgNode}
    {!ok && <>{picked && <p>你的答案：{q.type === '选择' || q.type === '多选' ? picked.split('').map(optSpan) : picked}</p>}
      <p>正确答案：<b><Tex text={correctText(q)} /></b></p>
      {(ex.length > 0 || miss.length > 0) && <p className="expl" data-testid="multi-why">{ex.length > 0 && <>多选了不该选的：{ex.map(optSpan)}</>}{miss.length > 0 && <>{ex.length > 0 ? '；' : ''}漏选了：{miss.map(optSpan)}</>}</p>}
      {q.explanation && <p className="expl">💡 <Tex text={q.explanation} /></p>}{reviewMark && <p className="hint">已标记「重点复习」</p>}</>}
    <div className="row gap16 fb-btns">{!ok && onFlag && <button className="flag" disabled={flagged} onClick={onFlagClick}>{flagged ? '已告诉家长' : '⚠ 我觉得这题有错'}</button>}<button className="next" data-testid="next" disabled={!canNext} onClick={onNext}>{nextLabel}</button></div></div>;
}

/** Shared battle stage (hero + monster + flash + shield aura + FX canvas) */
export function BattleStage({ D, c, mon, kind, heroCls = '', monCls = '', monStyle, shield = 0, guardBadge, overlays }: {
  D: ReturnType<typeof useDirector>; c: Character; mon: { name: string; img: keyof typeof MONSTER_IMG }; kind: LevelKind;
  heroCls?: string; monCls?: string; monStyle?: CSSProperties; shield?: number; guardBadge?: ReactNode; overlays?: ReactNode;
}) {
  return <div className="stage" ref={D.stage}><div className="fx-shake" ref={D.shake}>{guardBadge}
    <div className={`unit-wrap hero-wrap ${heroCls}`} ref={D.hero}><div className="breathe"><Sprite className="unit hero" c={c} /></div></div>
    <div className={`unit-wrap mon-wrap ${kind} ${shield > 0 ? 'has-shield' : ''} ${monCls}`} ref={D.monster} style={monStyle}>
      <div className="breathe slow">{kind === 'boss' && <BossCrown />}<img className={`unit monster ${kind}`} src={MONSTER_IMG[mon.img]} alt={mon.name} data-testid="monster-img" draggable={false} /><img className={`unit monster ${kind} white-flash`} ref={D.flash} src={MONSTER_IMG[mon.img]} alt="" aria-hidden draggable={false} /></div>
      {shield > 0 && <span className="mon-shield-aura" aria-hidden>🛡 {shield}</span>}
    </div></div>{overlays}<canvas className="fx-canvas" ref={D.canvas} /></div>;
}
