import type { GradeKey, Question } from './questions';
export const MIN_SECTION_QS = 10, FORCE_HIDDEN: Partial<Record<GradeKey, string[]>> = { '11': ['物理'] }, AUTO_EXEMPT_GRADES = new Set<GradeKey>(['K1', 'K2', 'K3']), AUTO_EXEMPT = new Set<string>([]);
export interface HideRow { grade: GradeKey; subject: string; volume: string; why: 'force' | 'auto'; unit?: string; n?: number }
export interface Visibility { hiddenVol: Set<string>; hiddenSubj: Set<string>; rows: HideRow[] }
type SecTree = Map<GradeKey, Map<string, Map<string, Map<string, number>>>>;
const VIS_IDX = new WeakMap<Visibility, { sz: number; g: Map<GradeKey, Map<string, Set<string>>> }>(), mGet = <K, V>(m: Map<K, V>, k: K, mk: () => V): V => m.get(k) ?? m.set(k, mk()).get(k)!;
const addCnt = (m: Map<string, number>, k: string, n: number) => { m.set(k, (m.get(k) ?? 0) + n); };
let _hv: Visibility | null = null, _hi: { sz: number; g: Map<GradeKey, Map<string, Set<string>>> } | undefined, _hcg: GradeKey | '' = '';
function buildTree(qs: Question[], skipEx: boolean): SecTree {
  const tree: SecTree = new Map(); let lg: GradeKey | null = null, ls = '', lv = '', lu = '', ln = 0, gm!: Map<string, Map<string, Map<string, number>>>, sm!: Map<string, Map<string, number>>, vm!: Map<string, number>;
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i], st = q.status; if ((st !== '已通过' && st !== 'AI初审通过') || (skipEx && AUTO_EXEMPT_GRADES.has(q.grade))) continue;
    const u = q.unit ?? ''; if (q.grade === lg && q.subject === ls && q.volume === lv && u === lu) { ln++; continue; }
    if (ln) { addCnt(vm, lu, ln); ln = 0; }
    if (q.grade !== lg) { lg = q.grade; ls = ''; lv = ''; gm = tree.get(lg) ?? (tree.set(lg, gm = new Map()), gm); }
    if (q.subject !== ls) { ls = q.subject; lv = ''; sm = gm.get(ls) ?? (gm.set(ls, sm = new Map()), sm); }
    if (q.volume !== lv) { lv = q.volume; vm = sm.get(lv) ?? (sm.set(lv, vm = new Map()), vm); }
    lu = u; ln = 1;
  }
  if (ln) addCnt(vm, lu, ln);
  return tree;
}
function collectAuto(tree: SecTree): HideRow[] {
  const out: HideRow[] = [];
  for (const [grade, gm] of tree) if (!AUTO_EXEMPT_GRADES.has(grade)) for (const [subject, sm] of gm) for (const [volume, vm] of sm) {
    let minU: string | undefined, minN = MIN_SECTION_QS; for (const [u, n] of vm) if (n < minN) { minN = n; minU = u; }
    if (minU !== undefined && !AUTO_EXEMPT.has(`${grade}|${subject}|${volume}`)) out.push({ grade, subject, volume, why: 'auto', unit: minU, n: minN });
  }
  return out;
}
export const autoHidden = (qs: Question[]) => collectAuto(buildTree(qs, true));
export function computeVisibility(qs: Question[]): Visibility {
  const tree = buildTree(qs, false), rows: HideRow[] = [], byK = new Map<string, HideRow>(), hiddenVol = new Set<string>(), hiddenSubj = new Set<string>(), idx = new Map<GradeKey, Map<string, Set<string>>>();
  const add = (k: string, r: HideRow) => { hiddenVol.add(k); rows.push(r); byK.set(k, r); mGet(mGet(idx, r.grade, () => new Map()), r.subject, () => new Set()).add(r.volume); };
  for (const [grade, gm] of tree) { const f = FORCE_HIDDEN[grade]; if (f) for (const [subject, sm] of gm) for (const volume of sm.keys()) if (f.includes(subject) || f.includes(`${subject}|${volume}`)) add(`${grade}|${subject}|${volume}`, { grade, subject, volume, why: 'force' }); }
  for (const r of collectAuto(tree)) { const k = `${r.grade}|${r.subject}|${r.volume}`, ex = byK.get(k); if (ex) ex.n = r.n; else add(k, r); }
  for (const [grade, gm] of tree) if (idx.has(grade)) for (const [subject, sm] of gm) if (idx.get(grade)!.get(subject)?.size === sm.size) hiddenSubj.add(`${grade}|${subject}`);
  const vis: Visibility = { hiddenVol, hiddenSubj, rows }; return VIS_IDX.set(vis, { sz: hiddenVol.size, g: idx }), vis;
}
export function isHiddenBy(vis: Visibility, q: { grade: GradeKey; subject: string; volume: string }): boolean {
  const g = q.grade, sz = vis.hiddenVol.size;
  if (vis === _hv && g === _hcg && _hi && _hi.sz === sz) return false;
  const f = FORCE_HIDDEN[g]; if (f) for (let i = 0; i < f.length; i++) { const x = f[i]; if (x === q.subject || (x.length > q.subject.length && x.charCodeAt(q.subject.length) === 124 && x.startsWith(q.subject) && x.slice(q.subject.length + 1) === q.volume)) return true; }
  if (!sz) return false;
  const hit = vis === _hv ? _hi : (_hv = vis, _hi = VIS_IDX.get(vis), _hcg = '', _hi);
  if (hit && hit.sz === sz) { const gm = hit.g.get(g); if (!gm) { if (!f) _hcg = g; return false; } return gm.get(q.subject)?.has(q.volume) ?? false; }
  return vis.hiddenVol.has(`${g}|${q.subject}|${q.volume}`);
}
