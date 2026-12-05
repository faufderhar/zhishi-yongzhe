import type { DmgInfo } from './rounds';
import { INNER_CAP } from './balance';
export interface SumItem { name: string; m: number; outer: boolean }
export const fmtX = (m: number) => '×' + String(Math.round(m * 100) / 100), guardText = (n: number) => `🚧 阶段线！第一阶段破了，多出 ${n} 点没打进去`;
export const phaseCapText = (x: number) => `本阶段最多扣 ${x}，多出的不会带到下一阶段`, multiText = (d: DmgInfo) => d.multi ? `${d.skill ?? '技能'} ${d.multi.hits} 段×${Math.round(d.multi.perHit * 100)}%` : null;
const f1 = (x: number) => String(Math.round(x * 10) / 10), isMS = (d: DmgInfo, n: string, m: number) => !!d.multi && n === '技能' && Math.abs(m - d.multi.perHit) < 1e-9;
const cardSrc = (d: DmgInfo, n: string) => d.card && d.card.name === n && d.card.k < 1 ? `（基础 ${fmtX(d.card.base)}，难度 ${d.card.d} 按 ${Math.round(d.card.k * 100)}% 生效）` : '';
export const bonusItems = (d: DmgInfo): SumItem[] => [
  ...d.outer.filter(([, m]) => Math.abs(m - 1) > 1e-9).map(([name, m]) => ({ name, m, outer: true })).sort((a, b) => b.m - a.m),
  ...d.inner.filter(([n, m]) => Math.abs(m - 1) > 1e-9 && !isMS(d, n, m)).map(([name, m]) => ({ name, m, outer: false })).sort((a, b) => b.m - a.m),
];
export function summary(d: DmgInfo | undefined, n = 3): { items: SumItem[]; more: boolean; cap: string | null; multi: string | null; neg: SumItem[] } | null {
  if (!d) return null; const all = bonusItems(d), gain = all.filter(x => x.m > 1), multi = multiText(d);
  const neg = [...all.filter(x => x.m < 1), ...(d.half ? [{ name: '漏选', m: 0.5, outer: false }] : [])].sort((a, b) => a.m - b.m).slice(0, 2);
  if (!gain.length && !neg.length && !multi && !d.capped) return null; const keep = new Set([...gain].sort((a, b) => b.m - a.m).slice(0, n));
  return { items: gain.filter(x => keep.has(x)), more: gain.length > n, cap: d.capped ? `已到上限 ${fmtX(INNER_CAP)}` : null, multi, neg };
}
export const negText = (neg: SumItem[], self?: string) => !neg.length ? '' : (self && neg.every(x => x.name === self) ? '减 ' : '减：') + neg.map(x => self && x.name === self ? fmtX(x.m) : `${x.name} ${fmtX(x.m)}`).join(' · ');
export const summaryText = (s: NonNullable<ReturnType<typeof summary>>) => [[s.items.map(x => `${x.name} ${fmtX(x.m)}`).join(' · ') + (s.more ? ' 等' : ''), s.multi ?? '', negText(s.neg)].filter(Boolean).join(' ｜ '), s.cap ?? ''].filter(Boolean).join(' · ');
export function detailLines(d: DmgInfo, dealt?: number, absorbed = 0): string[] {
  const L = [`攻击 ${d.atk} × 难度 ${fmtX(d.diff)} = ${f1(d.atk * d.diff)}`], o = d.outer.filter(([, m]) => Math.abs(m - 1) > 1e-9), i = d.inner.filter(([, m]) => Math.abs(m - 1) > 1e-9);
  L.push(`不封顶加成：${o.length ? o.map(([n, m]) => n === d.passive ? `被动「${n}」${fmtX(m)}` : `${n} ${fmtX(m)}`).join(' · ') : '无'} → 基础 ≈ ${f1(d.base)}`);
  const one = ([n, m]: [string, number]) => isMS(d, n, m) ? `技能「${d.skill ?? ''}」每段 ${fmtX(m)}（共 ${d.multi!.hits} 段）` : n === '技能' && d.skill ? `技能「${d.skill}」${fmtX(m)}` : `${n} ${fmtX(m)}${cardSrc(d, n)}`;
  const up = i.filter(([n, m]) => m > 1 || isMS(d, n, m)).map(one), dn = i.filter(([n, m]) => m < 1 && !isMS(d, n, m)).map(one), tot = d.per * d.hits;
  L.push(`封顶加成：${i.length ? [up.join(' · '), dn.length ? '减：' + dn.join(' · ') : ''].filter(Boolean).join('；') + (i.length > 1 ? ` = ${fmtX(d.innerRaw)}` : '') : '无'}`);
  if (d.capped) L.push(`已到上限，按 ${fmtX(INNER_CAP)} 算`);
  L.push(`${f1(d.base)} × ${fmtX(d.innerUsed)}${d.half ? ' × 漏选 ×0.5' : ''} ≈ ${d.per}${d.hits > 1 ? `（每段）× ${d.hits} 段 = ${tot}` : ''}`);
  if (d.multi) L.push(`${d.skill ?? '技能'}：每段 ${Math.round(d.multi.perHit * 100)}%，${d.multi.hits} 段合计约 ${Math.round(d.multi.perHit * d.multi.hits * 100)}%，每段的倍率算在 ${fmtX(INNER_CAP)} 上限里`);
  if (dealt !== undefined && dealt !== tot) L.push(`${absorbed ? `护盾挡掉 ${absorbed} · ` : ''}实际造成 ${dealt}${dealt < tot - absorbed ? `（${guardText(tot - absorbed - dealt)}）` : ''}`);
  return L;
}
