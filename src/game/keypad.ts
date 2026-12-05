export type KeyFn = (v: string) => string;
export interface Burst { base: string; cur: string; at: number; ev: { t: number; f: KeyFn }[] }
export const BURST_MS = 150, minusOk = (v: string) => v === '' || v.endsWith('/') || v.endsWith('e'), addNumKey = (v: string, k: string) => (k === '-' ? toggleMinus(v) : v + k);
export function toggleMinus(v: string): string {
  if (minusOk(v)) return v + '-'; const i = v.lastIndexOf('e'), si = v.indexOf('/');
  if (i >= 0) { const seg = v.slice(i + 1); return v.slice(0, i + 1) + (seg.startsWith('-') ? seg.slice(1) : '-' + seg); }
  return si >= 0 && v.slice(si + 1).startsWith('-') ? v.slice(0, si + 1) + v.slice(si + 2) : v.startsWith('-') ? v.slice(1) : '-' + v;
}
export function press(b: Burst | null, value: string, t: number, now: number, f: KeyFn): Burst {
  const nb: Burst = !b || now - b.at > BURST_MS || value !== b.cur ? { base: value, cur: value, at: now, ev: [] } : { ...b, ev: [...b.ev] };
  let i = nb.ev.length; while (i > 0 && nb.ev[i - 1].t > t) i--; nb.ev.splice(i, 0, { t, f }); nb.at = now; nb.cur = nb.ev.reduce((v, e) => e.f(v), nb.base); return nb;
}
const KEY_MAP: Record<string, string> = { '－': '-', '−': '-', '–': '-', '—': '-', Subtract: '-', E: 'e', '／': '/', '。': '.', '．': '.' };
const CODE_MAP: Record<string, string> = { Minus: '-', NumpadSubtract: '-', Slash: '/', NumpadDivide: '/', Period: '.', NumpadDecimal: '.', KeyE: 'e' };
export function physKey(e: { key: string; code?: string }, letters: boolean): string {
  if (letters) return e.key; const k = e.key, c = e.code ?? '';
  if (k === 'Process' || k === 'Unidentified') { const m = c.match(/^(?:Digit|Numpad)(\d)$/); return m ? m[1] : (CODE_MAP[c] ?? k); }
  return k in KEY_MAP ? KEY_MAP[k] : /^[０-９]$/.test(k) ? String.fromCharCode(k.charCodeAt(0) - 0xFF10 + 48) : k;
}
