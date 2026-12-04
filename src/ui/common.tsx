import { useRef, useEffect, useState, type ReactNode } from 'react';
import { addNumKey, press, physKey, type Burst } from '../game/keypad';
import type { Character } from '../game/characters';
import { appReduceMotion, setAppReduceMotion } from '../fx/motion';
import { battlePaused, rotateLock, isInactive } from '../runtimeFlags';
import { speak } from '../tts';

const MODAL_SEL = '.modal-back, [role="dialog"], [role="alertdialog"], .tab-inactive';
const ALPHA_ROWS = ['qwertyuiop', 'asdfghjkl', "zxcvbnm'-"].map(r => r.split(''));
const NUM_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '-', '0', '.'];

/** 触发浏览器文本 / JSON 文件下载 */
export function downloadFile(name: string, content: string, mime = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
/** 触屏抬手立即确认（8px 容差 + 400ms click 去重），避免布局重排吞掉 click */
function useTapButton(canAct: () => boolean, onAct: () => void, touchOnly = false) {
  const down = useRef(false), at = useRef(0), off = () => { down.current = false; };
  const inside = (e: React.PointerEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect?.(); return !r || (!r.width && !r.height) || (e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8); };
  return {
    onPointerDown: (e: React.PointerEvent) => { at.current = 0; if (e.pointerType !== 'mouse' || e.button === 0) down.current = true; },
    onPointerLeave: off, onPointerCancel: off,
    onPointerUp: (e: React.PointerEvent) => { const w = down.current; down.current = false; if (w && !(touchOnly ? e.pointerType === 'mouse' : e.button !== 0) && inside(e) && canAct()) { at.current = Date.now(); onAct(); } },
    onClick: (e: React.MouseEvent) => { down.current = false; if ((e.detail === 0 || Date.now() - at.current >= 400) && canAct()) onAct(); },
  };
}
export function Bar({ label, v, max, cls, preview }: { label: string; v: number; max: number; cls: string; preview?: number }) {
  const r = max > 0 ? Math.max(0, v) / max : 0, pr = preview !== undefined && preview < v && max > 0 ? Math.max(0, preview) / max : null;
  return <span className={`bar ${cls}`} aria-live="polite" aria-label={`${cls === 'hp' ? '我的血量' : '怪物血量'} ${v}/${max}`}>{label}<span className="track"><span className="ghost" style={{ transform: `scaleX(${r})` }} />{pr !== null && <span className="hp-preview" style={{ transform: `scaleX(${r})` }} />}<span className="fill" style={{ transform: `scaleX(${pr ?? r})` }} /></span>{v}/{max}</span>;
}
export function Stars({ n, max = 3, size }: { n: number; max?: number; size?: number }) {
  return <span className="stars" style={size ? { fontSize: size } : undefined}>{Array.from({ length: max }, (_, i) => <span key={i} className={i < n ? 'on' : 'off'}>★</span>)}</span>;
}
export const Sprite = ({ c, className }: { c: Character; className?: string }) => (
  <picture>{c.webp && <source srcSet={c.webp} type="image/webp" />}<img className={className} src={c.img} alt={c.name} draggable={false} /></picture>
);
export function ReduceToggle() {
  const [on, setOn] = useState(appReduceMotion());
  return <label className="toggle-line"><input type="checkbox" data-testid="reduce-motion" checked={on} onChange={e => { setAppReduceMotion(e.target.checked); setOn(e.target.checked); }} /> 减少动画（不晃屏、不冲刺）</label>;
}
export function Modal({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  const downOnBack = useRef(false), onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  useEffect(() => { if (!onClose) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current?.(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [!!onClose]);
  return <div className="modal-back" onPointerDown={e => { downOnBack.current = e.target === e.currentTarget; }}
    onClick={e => { if (downOnBack.current && e.target === e.currentTarget) onClose?.(); downOnBack.current = false; }}>
    <div className="modal" role="dialog" aria-modal="true">{children}</div></div>;
}
/** 长按确认按钮：rAF 内直接更新 DOM `--p`，按住期间 0 次 React 重渲染 */
export function HoldButton({ ms, onDone, children, className, label, testid, shortHint = '按住不放就能暂停' }: {
  ms: number; onDone: () => void; children: ReactNode; className?: string; label: string; testid?: string; shortHint?: string;
}) {
  const btnRef = useRef<HTMLButtonElement>(null), [hint, setHint] = useState(false);
  const raf = useRef(0), st = useRef(0), ptrId = useRef<number | null>(null), done = useRef(false), hintT = useRef(0);
  const setP = (v: number) => btnRef.current?.style.setProperty('--p', String(v));
  const stop = () => { cancelAnimationFrame(raf.current); raf.current = 0; setP(0); };
  useEffect(() => () => { cancelAnimationFrame(raf.current); clearTimeout(hintT.current); }, []);
  const abort = (e: React.PointerEvent) => { if (ptrId.current === null || e.pointerId === ptrId.current) { ptrId.current = null; stop(); st.current = 0; } };
  const release = (e: React.PointerEvent) => {
    if (ptrId.current !== null && e.pointerId !== ptrId.current) return;
    ptrId.current = null; const held = st.current ? performance.now() - st.current : 0, was = done.current; stop(); st.current = 0;
    if (!was && held > 0 && held < ms) { speak(shortHint); setHint(true); clearTimeout(hintT.current); hintT.current = window.setTimeout(() => setHint(false), 1800); }
  };
  const tick = () => { const v = Math.min(1, (performance.now() - st.current) / ms); setP(v); if (v >= 1) { done.current = true; ptrId.current = null; stop(); onDone(); } else raf.current = requestAnimationFrame(tick); };
  return <button ref={btnRef} className={`${className ?? ''} hold`} aria-label={label} data-testid={testid} style={{ ['--p' as string]: 0 }}
    onPointerDown={e => { if (ptrId.current !== null) return; ptrId.current = e.pointerId; done.current = false; st.current = performance.now(); raf.current = requestAnimationFrame(tick); }}
    onPointerUp={release} onPointerLeave={abort} onPointerCancel={abort} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onDone(); }}>
    <span className="hold-ring" aria-hidden />{children}{hint && <span className="hold-hint" data-testid="hold-hint">{shortHint}</span>}</button>;
}
/** 自带屏幕键盘（数字 / 字母）与系统输入法框（ime） */
export function Keypad({ letters, sci, value, onChange, onOk, ime }: { letters: boolean; sci?: boolean; value: string; onChange: (v: string) => void; onOk: (v: string) => void; ime?: boolean }) {
  const [val, setVal] = useState(value), burst = useRef<Burst | null>(null), vRef = useRef(value), sentRef = useRef(value), ptrMap = useRef(new Map<string, number>());
  const onChangeRef = useRef(onChange), onOkRef = useRef(onOk); onChangeRef.current = onChange; onOkRef.current = onOk;
  useEffect(() => { if (value !== sentRef.current) { sentRef.current = value; vRef.current = value; burst.current = null; setVal(value); } }, [value]);
  const commit = (n: string) => { vRef.current = n; sentRef.current = n; setVal(n); onChangeRef.current(n); };
  const submitNow = () => { const v = vRef.current; if (v.trim()) onOkRef.current(v); };
  const apply = (f: (v: string) => string) => commit(f(vRef.current));
  const keyProps = (id: string, f: (v: string) => string) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'mouse' && e.button !== 0) return; ptrMap.current.set(id, Date.now()); const nb = press(burst.current, vRef.current, e.timeStamp, performance.now(), f); burst.current = nb; commit(nb.cur); },
    onPointerUp: () => { if (ptrMap.current.has(id)) ptrMap.current.set(id, Date.now()); },
    onClick: (e: React.MouseEvent) => { const at = ptrMap.current.get(id); ptrMap.current.delete(id); if (at !== undefined && Date.now() - at < 1500 && e.detail !== 0) return; apply(f); },
  });
  const add = (k: string) => keyProps('k:' + k, v => letters ? v + k : addNumKey(v, k)), back = keyProps('back', v => v.slice(0, -1));
  const okBtnProps = useTapButton(() => !!vRef.current.trim(), submitNow);
  useEffect(() => {
    if (ime) return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || battlePaused() || rotateLock() || isInactive() || (e.repeat && e.key !== 'Backspace')) return;
      const el = e.target as HTMLElement | null;
      if ((el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) || document.querySelector(MODAL_SEL)) return;
      const btn = el?.closest('button');
      if (btn && (e.key === ' ' || (e.key === 'Enter' && (!btn.closest('.keypad') || btn.classList.contains('del'))))) return;
      const key = physKey(e, letters);
      if (e.key === 'Enter') { if (!vRef.current.trim()) return; submitNow(); }
      else if (e.key === 'Backspace') apply(x => x.slice(0, -1));
      else if (letters ? /^[a-zA-Z '\-’‘–—]$/.test(key) : (sci ? /^[0-9.\-/e]$/ : /^[0-9.\-/]$/).test(key)) { const k = letters ? key.toLowerCase() : key; apply(x => letters ? x + k : addNumKey(x, k)); }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [letters, ime, sci]);
  if (ime) return <div className="keypad-wrap ime-wrap">
    <input className="input-box ime-input" data-testid="input" type="text" inputMode="text" lang="zh-CN" enterKeyHint="done" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} maxLength={80} placeholder="用输入法打字，打完点「确定」" value={val}
      onChange={e => commit(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { if (battlePaused() || rotateLock() || isInactive() || document.querySelector(MODAL_SEL)) return; e.preventDefault(); submitNow(); } }} />
    <div className="kp-row ime-row"><button className="ok" data-testid="ok" {...okBtnProps} disabled={!val.trim()}>确定</button></div></div>;
  return <div className="keypad-wrap">
    <div className="input-box" data-testid="input">{(letters ? val : val.replace(/e/g, '×10^')) || <span className="ph">点下面的键输入{letters ? '' : '（分数用 /）'}</span>}</div>
    {letters ? <div className="keypad alpha">
      {ALPHA_ROWS.map((r, i) => <div className="kp-row" key={i}>{r.map(k => <button key={k} data-key={k} className={k === "'" || k === '-' ? 'sym' : ''} {...add(k)}>{k}</button>)}</div>)}
      <div className="kp-row last"><button className="space" data-key="space" {...add(' ')}>空格</button><button className="del" aria-label="退格" {...back}>⌫</button><button className="ok" data-testid="ok" {...okBtnProps} disabled={!val.trim()}>确定</button></div>
    </div> : <div className="keypad num3">
      <div className="kp-digits">{NUM_KEYS.map(k => <button key={k} data-key={k} {...add(k)}>{k}</button>)}</div>
      <div className="kp-side"><button className="del" aria-label="退格" {...back}>⌫</button><button data-key="/" {...add('/')}>/</button>{sci && !letters && <button data-key="e" {...add('e')}>×10ⁿ</button>}<button className="ok" data-testid="ok" {...okBtnProps} disabled={!val.trim()}>确定</button></div>
    </div>}</div>;
}
/** 家长密码键盘 */
export function PinPad({ title, hint, onSubmit, error, onCancel, disabled, extra }: { title: string; hint?: string; onSubmit: (pin: string) => void; error?: ReactNode; onCancel?: () => void; disabled?: boolean; extra?: ReactNode }) {
  const [v, setV] = useState(''), vRef = useRef(v); vRef.current = v;
  const errKey = typeof error === 'string' ? error : !!error;
  useEffect(() => { if (errKey) setV(''); }, [errKey]);
  const okProps = useTapButton(() => !disabled && vRef.current.length >= 4, () => { const pin = vRef.current; setV(''); onSubmit(pin); }, true);
  return <div className="pinpad">
    <h2>{title}</h2>
    <div className="pin-dots" data-testid="pin-dots">{Array.from({ length: 6 }, (_, i) => <span key={i} className={i < v.length ? 'on' : ''} />)}</div>
    {error ? <p className="warn" data-testid="pin-error">{error}</p> : hint && <p className="pin-hint">{v.length < 4 ? `${hint}（已输入 ${v.length} 位）` : '可以点「确定」了'}</p>}
    <div className={`pin-keys ${disabled ? 'locked' : ''}`}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => <button key={k} disabled={disabled} data-testid={'pin-' + k} onClick={() => setV(x => x.length < 6 ? x + k : x)}>{k}</button>)}
      <button className="del" disabled={disabled} aria-label="退格" onClick={() => setV(x => x.slice(0, -1))}>⌫</button>
      <button data-testid="pin-0" disabled={disabled} onClick={() => setV(x => x.length < 6 ? x + '0' : x)}>0</button>
      <button className="ok" data-testid="pin-ok" disabled={disabled || v.length < 4} {...okProps}>确定</button>
    </div>
    <p className="pin-why" style={{ visibility: !disabled && v.length < 4 ? 'visible' : 'hidden' }}>请输入 4–6 位数字</p>
    {extra}{onCancel && <button className="btn ghost" onClick={onCancel}>返回</button>}
    <p className="hint">4–6 位数字。只用来防止孩子误入，不是安全密码。</p></div>;
}
export function fmtMin(sec: number) { return sec === Infinity ? '不限' : `${Math.ceil(sec / 60)} 分钟`; }
export const TEST_DOM = typeof window !== 'undefined' && !!(__TEST_HOOKS__ && (window as unknown as { __zyTest?: boolean }).__zyTest);
export const NAME_MAX = 8;
export function pasteTooLong(e: { currentTarget: HTMLInputElement; clipboardData: DataTransfer | null }, max = NAME_MAX) {
  const t = e.currentTarget, sel = (t.selectionEnd ?? t.value.length) - (t.selectionStart ?? t.value.length);
  return t.value.length - sel + (e.clipboardData?.getData('text') ?? '').length > max;
}
export function NameCount({ v, cut, testid = 'name-count' }: { v: string; cut?: boolean; testid?: string }) {
  if (!v && !cut) return null;
  return <small className={`hint name-count ${v.length >= NAME_MAX ? 'warn' : ''}`} data-testid={testid}>{v.length}/{NAME_MAX} 字{v.length >= NAME_MAX ? '，名字最多 8 个字' : ''}{cut ? '（粘贴的名字太长，第 9 个字以后没放进来）' : ''}</small>;
}
