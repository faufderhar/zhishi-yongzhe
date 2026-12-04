import { memo, useEffect, useState } from 'react';

type KatexMod = { renderToString(tex: string, opts: object): string };
let kx: KatexMod | null = null, kxLoad: Promise<KatexMod> | null = null;
const waiters = new Set<() => void>(), MAX = 512, texCache = new Map<string, string>(), chunkCache = new Map<string, string[]>(), htmlCache = new Map<string, string>();
export const preloadKatex = () => kx ? Promise.resolve(kx) : (kxLoad ??= Promise.all([import('katex'), import('katex/contrib/mhchem'), import('katex/dist/katex.min.css')])
  .then(([m]) => { kx = m.default; waiters.forEach(f => f()); waiters.clear(); return kx; }).catch(e => { kxLoad = null; throw e; }));
if (import.meta.env.SSR) await preloadKatex();

const lru = <V,>(m: Map<string, V>, k: string, fn: () => V): V => {
  const hit = m.get(k); if (hit !== undefined) return hit;
  const v = fn(); if (m.size >= MAX) m.delete(m.keys().next().value as string); m.set(k, v); return v;
};
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const renderTex = (tex: string, displayMode: boolean) => lru(texCache, (displayMode ? 'D:' : 'I:') + tex, () => kx!.renderToString(tex, { throwOnError: false, displayMode, maxSize: 20 }));
const isDisp = (p: string) => p.startsWith('$$') && p.endsWith('$$') && p.length > 4;
const isMath = (p: string) => isDisp(p) || (p.startsWith('$') && p.endsWith('$') && !p.startsWith('$$') && p.length > 2);
const renderFullHtml = (text: string) => lru(htmlCache, text, () =>
  text.replace(/\\\$/g, '\u0001').split(/(\$\$[\s\S]+?\$\$|\$[^$]+\$)/g).map(raw => {
    const p = raw.replace(/\u0001/g, isMath(raw) ? '\\$' : '$');
    if (!isMath(p)) return `<span>${p.replace(/[&<>"']/g, c => ESC[c])}</span>`;
    const disp = isDisp(p), chunks = mathChunks(disp ? p.slice(2, -2) : p.slice(1, -1));
    if (disp && chunks.length > 1) return `<span class="katex-display">${chunks.map(c => `<span class="tex-chunk">${renderTex('\\displaystyle ' + c, false)}</span>`).join('\u200b')}</span>`;
    return chunks.length === 1 ? `<span>${renderTex(chunks[0], disp)}</span>` : chunks.map(c => `<span class="tex-chunk">${renderTex(c, disp)}</span>`).join('\u200b');
  }).join(''));
const renderSpan = (text: string) => <span dangerouslySetInnerHTML={{ __html: renderFullHtml(text) }} />;

function TexWait({ text }: { text: string }) {
  const [, setReady] = useState(0);
  useEffect(() => {
    const f = () => setReady(1);
    if (kx) { queueMicrotask(f); return; }
    waiters.add(f); void preloadKatex().catch(() => {});
    return () => { waiters.delete(f); };
  }, []);
  return kx ? renderSpan(text) : <>{text}</>;
}
export const Tex = memo(function Tex({ text }: { text: string }) {
  return !text.includes('$') ? <>{text}</> : kx ? renderSpan(text) : <TexWait text={text} />;
});

const CE_OPS = /^(\+|=|->|<-|<=>|<->|<=>>|<<=>|->\[.*\]|<=>\[.*\]|<-\[.*\])$/, SEP_SP = / +/y, SEP_CM = /,\\ /y;
function topSplit(s: string, sep: RegExp): string[] {
  const out: string[] = []; let d = 0, st = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{' || c === '[' || c === '(') d++; else if (c === '}' || c === ']' || c === ')') d = Math.max(0, d - 1);
    else if (d === 0) { sep.lastIndex = i; const m = sep.exec(s); if (m) { out.push(s.slice(st, i + m[0].length)); i += m[0].length - 1; st = i + 1; } }
  }
  if (st < s.length) out.push(s.slice(st));
  return out;
}
function singleCeBody(t: string): string | null {
  if (!t.startsWith('\\ce{') || !t.endsWith('}')) return null;
  for (let i = 3, d = 0; i < t.length; i++) { if (t[i] === '{') d++; else if (t[i] === '}' && --d === 0) return i === t.length - 1 ? t.slice(4, -1) : null; }
  return null;
}
export const mathChunks = (m: string): string[] => lru(chunkCache, m, () => {
  const t = m.trim(), ceBody = singleCeBody(t);
  if (ceBody !== null && !ceBody.includes('\\ce{')) {
    const out: string[] = []; let cur: string[] = [];
    for (const raw of topSplit(ceBody, SEP_SP)) { const k = raw.trim(); if (!k) continue; cur.push(k); if (CE_OPS.test(k)) { out.push(cur.join(' ')); cur = []; } }
    if (cur.length) out.push(cur.join(' '));
    return out.length > 1 ? out.map(x => `\\ce{${x}}`) : [m];
  }
  if (t.includes(',\\ ') && !/\\(?:begin\{|left\b)/.test(t)) { const out = topSplit(t, SEP_CM).map(x => x.replace(/\\ $/, '')); if (out.length > 1) return out; }
  return [m];
});
