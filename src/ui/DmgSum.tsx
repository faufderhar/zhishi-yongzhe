import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DmgInfo } from '../game/rounds';
import { summary, detailLines, fmtX, negText } from '../game/dmgText';

const KEY = 'zy-dmg-detail';
const readOpen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const saveOpen = (v: boolean) => { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* */ } };
const dmgSig = (d?: DmgInfo) => d ? `${d.base}|${d.innerUsed}|${d.per}|${d.hits}|${+!!d.capped}|${+!!d.half}|${d.skill ?? ''}|${d.card?.name ?? ''}|${d.outer.length}|${d.inner.length}` : '';

export const DmgSum = memo(function DmgSum({ d, dealt, absorbed, detail = true, tid = 'dmg-sum', onCard = false }: {
  d?: DmgInfo; dealt?: number; absorbed?: number; detail?: boolean; tid?: string; onCard?: boolean;
}) {
  const [n, setN] = useState(3), [open, setOpen] = useState(() => detail && readOpen());
  const line = useRef<HTMLSpanElement>(null), wrap = useRef<HTMLDivElement>(null), sig = dmgSig(d), s = useMemo(() => summary(d, n), [d, n]);
  useLayoutEffect(() => { setN(3); }, [sig]);
  useLayoutEffect(() => { const el = line.current; if (el && n > 1 && el.scrollWidth > el.clientWidth + 1) setN(n - 1); }, [sig, n]);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', f, true); return () => document.removeEventListener('pointerdown', f, true);
  }, [open]);
  if (!s || !d) return null;
  return <div className="dmg-sum-wrap" ref={wrap}>
    <div className="dmg-sum" data-testid={tid}>
      <span className="dmg-sum-line" ref={line} data-n={s.items.length}>
        {s.items.map((x, k) => <span key={k}>{k ? ' · ' : ''}{x.name} {fmtX(x.m)}</span>)}{s.more ? ' 等' : ''}
        {s.multi && <span className="dmg-multi" data-testid={tid + '-multi'}>{s.items.length ? ' ｜ ' : ''}{s.multi}</span>}
        {s.neg.length > 0 && <span className="dmg-neg" data-testid={tid + '-neg'}>{s.items.length || s.multi ? ' ｜ ' : ''}{negText(s.neg, onCard ? d.card?.name : undefined)}</span>}
        {s.cap && <b className="dmg-cap" data-testid={tid + '-cap'}>{s.items.length || s.multi || s.neg.length ? ' · ' : ''}{s.cap}</b>}
      </span>
      {detail && <button type="button" className="dmg-more" data-testid={tid + '-more'} aria-expanded={open} onClick={() => setOpen(v => { saveOpen(!v); return !v; })}>明细 ⓘ</button>}
    </div>
    {detail && open && <div className="dmg-detail" data-testid={tid + '-detail'} role="note">{detailLines(d, dealt, absorbed).map((t, k) => <div key={k}>{t}</div>)}</div>}
  </div>;
});
