import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DmgInfo } from '../game/rounds';
import { summary, detailLines, fmtX, negText } from '../game/dmgText';
import { listen } from './battleShared';
const lsOpen = (v?: boolean) => { try { return v === undefined ? localStorage.getItem('zy-dmg-detail') === '1' : (localStorage.setItem('zy-dmg-detail', v ? '1' : '0'), v); } catch { return false; } };
const dmgSig = (d?: DmgInfo) => d ? [d.base, d.innerUsed, d.per, d.hits, d.capped, d.half, d.skill, d.card?.name, d.outer.length, d.inner.length].join('|') : '';
export const DmgSum = memo(function DmgSum({ d, dealt, absorbed, detail = true, tid = 'dmg-sum', onCard = false }: { d?: DmgInfo; dealt?: number; absorbed?: number; detail?: boolean; tid?: string; onCard?: boolean }) {
  const [n, setN] = useState(3), [open, setOpen] = useState(() => detail && lsOpen());
  const line = useRef<HTMLSpanElement>(null), wrap = useRef<HTMLDivElement>(null), sig = dmgSig(d), s = useMemo(() => summary(d, n), [d, n]);
  useLayoutEffect(() => setN(3), [sig]);
  useLayoutEffect(() => { const el = line.current; if (el && n > 1 && el.scrollWidth > el.clientWidth + 1) setN(n - 1); }, [sig, n]);
  useEffect(() => open ? listen(document, 'pointerdown', e => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); }, true) : undefined, [open]);
  if (!s || !d) return null;
  const has = s.items.length > 0;
  return <div className="dmg-sum-wrap" ref={wrap}><div className="dmg-sum" data-testid={tid}><span className="dmg-sum-line" ref={line} data-n={s.items.length}>
    {s.items.map((x, k) => <span key={k}>{k ? ' · ' : ''}{x.name} {fmtX(x.m)}</span>)}{s.more ? ' 等' : ''}{s.multi && <span className="dmg-multi" data-testid={tid + '-multi'}>{has ? ' ｜ ' : ''}{s.multi}</span>}
    {s.neg.length > 0 && <span className="dmg-neg" data-testid={tid + '-neg'}>{has || s.multi ? ' ｜ ' : ''}{negText(s.neg, onCard ? d.card?.name : undefined)}</span>}
    {s.cap && <b className="dmg-cap" data-testid={tid + '-cap'}>{has || s.multi || s.neg.length ? ' · ' : ''}{s.cap}</b>}
  </span>{detail && <button type="button" className="dmg-more" data-testid={tid + '-more'} aria-expanded={open} onClick={() => setOpen(v => lsOpen(!v))}>明细 ⓘ</button>}
  </div>{detail && open && <div className="dmg-detail" data-testid={tid + '-detail'} role="note">{detailLines(d, dealt, absorbed).map((t, k) => <div key={k}>{t}</div>)}</div>}</div>;
});
