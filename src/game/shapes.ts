export const SHAPES = ['circle', 'square', 'rect', 'triangle', 'star', 'heart'] as const;
export const COLORS: Record<string, string> = { red: '#e53935', orange: '#fb8c00', yellow: '#fdd835', green: '#43a047', blue: '#1e88e5', purple: '#8e24aa', pink: '#ec407a', white: '#ffffff', black: '#212121', brown: '#795548', gray: '#9e9e9e' };
export type ImgRef = { kind: 'shape'; shape: string; color: string; known: boolean } | { kind: 'path'; src: string } | { kind: 'none' };
export function parseImage(v?: string): ImgRef {
  const s = (v ?? '').trim(); if (!s) return { kind: 'none' };
  const m = s.match(/^image:shape_([a-z]+)(?:\?color=([a-z]+))?$/i);
  if (m) { const shape = m[1].toLowerCase(), c = (m[2] ?? 'gray').toLowerCase(), ok = Object.hasOwn(COLORS, c); return { kind: 'shape', shape, color: ok ? COLORS[c] : COLORS.gray, known: (SHAPES as readonly string[]).includes(shape) && ok }; }
  if (/^image:/i.test(s)) return { kind: 'shape', shape: s, color: COLORS.gray, known: false };
  if (/^javascript:/i.test(s)) return { kind: 'none' };
  if (/^data:/i.test(s)) return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(s) ? { kind: 'path', src: s } : { kind: 'none' };
  return { kind: 'path', src: /^(https?:|\/)/i.test(s) ? s : './' + s.replace(/^\.\//, '') };
}
const SHAPE_TAG: Record<string, string> = {
  circle: '<circle cx="50" cy="50" r="40"', square: '<rect x="12" y="12" width="76" height="76" rx="4"', rect: '<rect x="6" y="26" width="88" height="48" rx="4"',
  triangle: '<polygon points="50,10 92,86 8,86"', star: '<polygon points="50,6 61,38 95,38 67,58 78,92 50,71 22,92 33,58 5,38 39,38"',
  heart: '<path d="M50 88 C10 60 4 34 22 20 C36 10 48 18 50 30 C52 18 64 10 78 20 C96 34 90 60 50 88Z"',
};
export function shapeSvg(shape: string, fill: string): string {
  const white = fill.toLowerCase() === '#ffffff', tag = SHAPE_TAG[shape];
  const inner = tag ? `${tag} fill="${fill}" stroke="${white ? '#333' : 'rgba(0,0,0,.25)'}" stroke-width="${white ? 5 : 2}" stroke-linejoin="round"/>`
    : '<rect x="10" y="10" width="80" height="80" rx="12" fill="#ddd" stroke="#999" stroke-width="3" stroke-dasharray="8 6"/><text x="50" y="62" font-size="36" text-anchor="middle" fill="#888">?</text>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;
}
