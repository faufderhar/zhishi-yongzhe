import { useEffect, useState, type ReactNode } from 'react';
import { parseImage, shapeSvg } from '../game/shapes';

export function QImage({ image, fallback, cls }: { image?: string; fallback: ReactNode; cls: string }) {
  const r = parseImage(image), [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [image]);
  if (r.kind === 'none' || (r.kind === 'shape' && !r.known && fallback) || (r.kind === 'path' && bad)) return <>{fallback}</>;
  if (r.kind === 'shape') return <span className={`${cls} shape-img`} data-testid="shape-img" data-shape={r.shape} role="img" aria-label={typeof fallback === 'string' ? fallback : ''} dangerouslySetInnerHTML={{ __html: shapeSvg(r.known ? r.shape : '?', r.color) }} />;
  return <img className={cls} src={r.src} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />;
}

export function CountVisual({ v }: { v?: { emoji?: string; item?: string; count?: number; label?: string } }) {
  if (!v || !(Number(v.count) > 0)) return null;
  const e = v.emoji || v.item || '⭐', n = Math.min(20, Number(v.count));
  return <div className={`kitems visual ${n > 5 ? 'two' : ''}`} data-testid="visual" aria-label={v.label ? `数一数${v.label}` : '数一数'}>{Array.from({ length: n }, (_, i) => <span key={i} className="kitem" aria-hidden>{e}</span>)}</div>;
}
