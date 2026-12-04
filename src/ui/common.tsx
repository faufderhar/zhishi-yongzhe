import { useRef, useEffect, useState, type ReactNode } from 'react';
import { addNumKey, press, physKey, type Burst } from '../game/keypad';
import type { Character } from '../game/characters';
import { appReduceMotion, setAppReduceMotion } from '../fx/motion';
import { battlePaused, rotateLock, isInactive } from '../runtimeFlags';
import { speak } from '../tts';

const MODAL_SEL = '.modal-back, [role="dialog"], [role="alertdialog"], .tab-inactive', ALPHA_ROWS = ['qwertyuiop', 'asdfghjkl', "zxcvbnm'-"].map(r => [...r]), NUM_KEYS = [...'789456123-0.'], PIN_KEYS = [...'123456789'];
export const TEST_DOM = typeof window !== 'undefined' && !!(__TEST_HOOKS__ && (window as unknown as { __zyTest?: boolean }).__zyTest), NAME_MAX = 8;
export const fmtMin = (sec: number) => sec === Infinity ? '不限' : `${Math.ceil(sec / 60)} 分钟`;
export function downloadFile(name: string, content: string, mime = 'application/json') {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' })), download: name });
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function useTapButton(canAct: () => boolean, onAct: () => void, touchOnly = false) {
  const s = useRef({ down: false, at: 0 }).current, off = () => { s.down = false; };
  const inside = (e: React.PointerEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect?.(); return !r || (!r.width && !r.height) || (e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8); };
  return { onPointerDown: (e: React.PointerEvent) => { s.at = 0; if (e.pointerType !== 'mouse' || e.button === 0) s.down = true; }, onPointerLeave: off, onPointerCancel: off,
    onPointerUp: (e: React.PointerEvent) => { const w = s.down; s.down = false; if (w && !(touchOnly ? e.pointerType === 'mouse' : e.button !== 0) && inside(e) && canAct()) { s.at = Date.now(); onAct(); } },
    onClick: (e: React.MouseEvent) => { s.down = false; if ((e.detail === 0 || Date.now() - s.at >= 400) && canAct()) onAct(); } };
}
export function Bar({ label, v, max, cls, preview }: { label: string; v: number; max: number; cls: string; preview?: number }) {
  const r = max > 0 ? Math.max(0, v) / max : 0, pr = preview !== undefined && preview < v && max > 0 ? Math.max(0, preview) / max : null;
  return <span className={`bar ${cls}`} aria-live="polite" aria-label={`${cls === 'hp' ? '我的血量' : '怪物血量'} ${v}/${max}`}>{label}<span className="track"><span className="ghost" style={{ transform: `scaleX(${r})` }} />{pr !== null && <span className="hp-preview" style={{ transform: `scaleX(${r})` }} />}<span className="fill" style={{ transform: `scaleX(${pr ?? r})` }} /></span>{v}/{max}</span>;
}
export const Stars = ({ n, max = 3, size }: { n: number; max?: number; size?: number }) => <span className="stars" style={size ? { fontSize: size } : undefined}>{Array.from({ length: max }, (_, i) => <span key={i} className={i < n ? 'on' : 'off'}>★</span>)}</span>;
export const Sprite = ({ c, className }: { c: Character; className?: string }) => <picture>{c.webp && <source srcSet={c.webp} type="image/webp" />}<img className={className} src={c.img} alt={c.name} draggable={false} /></picture>;
export function ReduceToggle() {
  const [on, setOn] = useState(appReduceMotion);
  return <label className="toggle-line"><input type="checkbox" data-testid="reduce-motion" checked={on} onChange={e => { setAppReduceMotion(e.target.checked); setOn(e.target.checked); }} /> 减少动画（不晃屏、不冲刺）</label>;
}
export function Modal({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  const down = useRef(false), cb = useRef(onClose); cb.current = onClose;
  useEffect(() => { if (!onClose) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') cb.current?.(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [!!onClose]);
  return <div className="modal-back" onPointerDown={e => { down.current = e.target === e.currentTarget; }} onClick={e => { if (down.current && e.target === e.currentTarget) onClose?.(); down.current = false; }}><div className="modal" role="dialog" aria-modal="true">{children}</div></div>;
}
export function HoldButton({ ms, onDone, children, className, label, testid, shortHint = '按住不放就能暂停' }: { ms: number; onDone: () => void; children: ReactNode; className?: string; label: string; testid?: string; shortHint?: string }) {
  const btn = useRef<HTMLButtonElement>(null), [hint, setHint] = useState(false), s = useRef({ raf: 0, st: 0, id: null as number | null, done: false, ht: 0 }).current;
  const setP = (v: number) => btn.current?.style.setProperty('--p', String(v)), stop = () => { cancelAnimationFrame(s.raf); s.raf = 0; setP(0); };
  useEffect(() => () => { cancelAnimationFrame(s.raf); clearTimeout(s.ht); }, [s]);
  const end = (e: React.PointerEvent, say: boolean) => { if (s.id !== null && e.pointerId !== s.id) return; s.id = null; const held = s.st ? performance.now() - s.st : 0, was = s.done; stop(); s.st = 0; if (say && !was && held > 0 && held < ms) { speak(shortHint); setHint(true); clearTimeout(s.ht); s.ht = window.setTimeout(() => setHint(false), 1800); } };
  const tick = () => { const v = Math.min(1, (performance.now() - s.st) / ms); setP(v); if (v >= 1) { s.done = true; s.id = null; stop(); onDone(); } else s.raf = requestAnimationFrame(tick); };
  return <button ref={btn} className={`${className ?? ''} hold`} aria-label={label} data-testid={testid} style={{ ['--p' as string]: 0 }} onPointerDown={e => { if (s.id === null) { s.id = e.pointerId; s.done = false; s.st = performance.now(); s.raf = requestAnimationFrame(tick); } }} onPointerUp={e => end(e, true)} onPointerLeave={e => end(e, false)} onPointerCancel={e => end(e, false)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onDone(); }}>
    <span className="hold-ring" aria-hidden />{children}{hint && <span className="hold-hint" data-testid="hold-hint">{shortHint}</span>}</button>;
}
export function Keypad({ letters, sci, value, onChange, onOk, ime }: { letters: boolean; sci?: boolean; value: string; onChange: (v: string) => void; onOk: (v: string) => void; ime?: boolean }) {
  const [val, setVal] = useState(value), st = useRef({ burst: null as Burst | null, v: value, sent: value, ptr: new Map<string, number>(), onChange, onOk }).current;
  st.onChange = onChange; st.onOk = onOk;
  useEffect(() => { if (value !== st.sent) { st.sent = st.v = value; st.burst = null; setVal(value); } }, [value, st]);
  const commit = (n: string) => { st.v = st.sent = n; setVal(n); st.onChange(n); }, submitNow = () => { if (st.v.trim()) st.onOk(st.v); }, apply = (f: (v: string) => string) => commit(f(st.v));
  const keyProps = (id: string, f: (v: string) => string) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'mouse' && e.button !== 0) return; st.ptr.set(id, Date.now()); const nb = press(st.burst, st.v, e.timeStamp, performance.now(), f); st.burst = nb; commit(nb.cur); },
    onPointerUp: () => { if (st.ptr.has(id)) st.ptr.set(id, Date.now()); },
    onClick: (e: React.MouseEvent) => { const at = st.ptr.get(id); st.ptr.delete(id); if (at !== undefined && Date.now() - at < 1500 && e.detail !== 0) return; apply(f); },
  });
  const add = (k: string) => keyProps('k:' + k, v => letters ? v + k : addNumKey(v, k));
  const okBtn = <button className="ok" data-testid="ok" {...useTapButton(() => !!st.v.trim(), submitNow)} disabled={!val.trim()}>确定</button>, delBtn = <button className="del" aria-label="退格" {...keyProps('back', v => v.slice(0, -1))}>⌫</button>;
  useEffect(() => {
    if (ime) return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || battlePaused() || rotateLock() || isInactive() || (e.repeat && e.key !== 'Backspace')) return;
      const el = e.target as HTMLElement | null, btn = el?.closest('button');
      if ((el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) || document.querySelector(MODAL_SEL)) return;
      if (btn && (e.key === ' ' || (e.key === 'Enter' && (!btn.closest('.keypad') || btn.classList.contains('del'))))) return;
      const key = physKey(e, letters);
      if (e.key === 'Enter') { if (!st.v.trim()) return; submitNow(); } else if (e.key === 'Backspace') apply(x => x.slice(0, -1));
      else if (letters ? /^[a-zA-Z '\-’‘–—]$/.test(key) : (sci ? /^[0-9.\-/e]$/ : /^[0-9.\-/]$/).test(key)) { const k = letters ? key.toLowerCase() : key; apply(x => letters ? x + k : addNumKey(x, k)); }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [letters, ime, sci]);
  if (ime) return <div className="keypad-wrap ime-wrap"><input className="input-box ime-input" data-testid="input" type="text" inputMode="text" lang="zh-CN" enterKeyHint="done" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} maxLength={80} placeholder="用输入法打字，打完点「确定」" value={val} onChange={e => commit(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && !battlePaused() && !rotateLock() && !isInactive() && !document.querySelector(MODAL_SEL)) { e.preventDefault(); submitNow(); } }} /><div className="kp-row ime-row">{okBtn}</div></div>;
  return <div className="keypad-wrap"><div className="input-box" data-testid="input">{(letters ? val : val.replace(/e/g, '×10^')) || <span className="ph">点下面的键输入{letters ? '' : '（分数用 /）'}</span>}</div>
    {letters ? <div className="keypad alpha">{ALPHA_ROWS.map((r, i) => <div className="kp-row" key={i}>{r.map(k => <button key={k} data-key={k} className={k === "'" || k === '-' ? 'sym' : ''} {...add(k)}>{k}</button>)}</div>)}<div className="kp-row last"><button className="space" data-key="space" {...add(' ')}>空格</button>{delBtn}{okBtn}</div></div>
      : <div className="keypad num3"><div className="kp-digits">{NUM_KEYS.map(k => <button key={k} data-key={k} {...add(k)}>{k}</button>)}</div><div className="kp-side">{delBtn}<button data-key="/" {...add('/')}>/</button>{sci && <button data-key="e" {...add('e')}>×10ⁿ</button>}{okBtn}</div></div>}</div>;
}
export function PinPad({ title, hint, onSubmit, error, onCancel, disabled, extra }: { title: string; hint?: string; onSubmit: (pin: string) => void; error?: ReactNode; onCancel?: () => void; disabled?: boolean; extra?: ReactNode }) {
  const [v, setV] = useState(''), vRef = useRef(v), errKey = typeof error === 'string' ? error : !!error; vRef.current = v;
  useEffect(() => { if (errKey) setV(''); }, [errKey]);
  const push = (k: string) => setV(x => x.length < 6 ? x + k : x), okProps = useTapButton(() => !disabled && vRef.current.length >= 4, () => { const pin = vRef.current; setV(''); onSubmit(pin); }, true);
  return <div className="pinpad"><h2>{title}</h2>
    <div className="pin-dots" data-testid="pin-dots">{Array.from({ length: 6 }, (_, i) => <span key={i} className={i < v.length ? 'on' : ''} />)}</div>
    {error ? <p className="warn" data-testid="pin-error">{error}</p> : hint && <p className="pin-hint">{v.length < 4 ? `${hint}（已输入 ${v.length} 位）` : '可以点「确定」了'}</p>}
    <div className={`pin-keys ${disabled ? 'locked' : ''}`}>{PIN_KEYS.map(k => <button key={k} disabled={disabled} data-testid={'pin-' + k} onClick={() => push(k)}>{k}</button>)}
      <button className="del" disabled={disabled} aria-label="退格" onClick={() => setV(x => x.slice(0, -1))}>⌫</button><button data-testid="pin-0" disabled={disabled} onClick={() => push('0')}>0</button><button className="ok" data-testid="pin-ok" disabled={disabled || v.length < 4} {...okProps}>确定</button></div>
    <p className="pin-why" style={{ visibility: !disabled && v.length < 4 ? 'visible' : 'hidden' }}>请输入 4–6 位数字</p>
    {extra}{onCancel && <button className="btn ghost" onClick={onCancel}>返回</button>}
    <p className="hint">4–6 位数字。只用来防止孩子误入，不是安全密码。</p></div>;
}
export function pasteTooLong(e: { currentTarget: HTMLInputElement; clipboardData: DataTransfer | null }, max = NAME_MAX) {
  const t = e.currentTarget; return t.value.length - ((t.selectionEnd ?? t.value.length) - (t.selectionStart ?? t.value.length)) + (e.clipboardData?.getData('text') ?? '').length > max;
}
export const NameCount = ({ v, cut, testid = 'name-count' }: { v: string; cut?: boolean; testid?: string }) =>
  !v && !cut ? null : <small className={`hint name-count ${v.length >= NAME_MAX ? 'warn' : ''}`} data-testid={testid}>{v.length}/{NAME_MAX} 字{v.length >= NAME_MAX ? '，名字最多 8 个字' : ''}{cut ? '（粘贴的名字太长，第 9 个字以后没放进来）' : ''}</small>;
