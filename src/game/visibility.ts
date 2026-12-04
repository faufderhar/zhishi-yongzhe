import { isPlayableStatus, type GradeKey, type Question } from './questions';

export const MIN_SECTION_QS = 10;
export const FORCE_HIDDEN: Partial<Record<GradeKey, string[]>> = { '11': ['物理'] };
export const AUTO_EXEMPT_GRADES = new Set<GradeKey>(['K1', 'K2', 'K3']);
export const AUTO_EXEMPT = new Set<string>([]);
export interface HideRow { grade: GradeKey; subject: string; volume: string; why: 'force' | 'auto'; unit?: string; n?: number }
export interface Visibility { hiddenVol: Set<string>; hiddenSubj: Set<string>; rows: HideRow[] }

type SecTree = Map<GradeKey, Map<string, Map<string, Map<string, number>>>>;
const VIS_GRADES = new WeakMap<Visibility, Set<string>>();
let _lastVis: Visibility | null = null, _lastGs: Set<string> | undefined;

function buildTree(qs: Question[], skipExempt: boolean): SecTree {
  const tree: SecTree = new Map();
  let lg: GradeKey | null = null, ls = '', lv = '';
  let gm!: Map<string, Map<string, Map<string, number>>>, sm!: Map<string, Map<string, number>>, vm!: Map<string, number>;
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    if (!isPlayableStatus(q.status) || (skipExempt && AUTO_EXEMPT_GRADES.has(q.grade))) continue;
    if (q.grade !== lg) { lg = q.grade; ls = ''; lv = ''; gm = tree.get(lg) ?? tree.set(lg, new Map()).get(lg)!; }
    if (q.subject !== ls) { ls = q.subject; lv = ''; sm = gm.get(ls) ?? gm.set(ls, new Map()).get(ls)!; }
    if (q.volume !== lv) { lv = q.volume; vm = sm.get(lv) ?? sm.set(lv, new Map()).get(lv)!; }
    const u = q.unit ?? ''; vm.set(u, (vm.get(u) ?? 0) + 1);
  }
  return tree;
}
function collectAuto(tree: SecTree): HideRow[] {
  const out: HideRow[] = [];
  for (const [grade, gm] of tree) if (!AUTO_EXEMPT_GRADES.has(grade)) for (const [subject, sm] of gm) for (const [volume, vm] of sm) {
    let minU: string | undefined, minN = MIN_SECTION_QS;
    for (const [u, n] of vm) if (n < minN) { minN = n; minU = u; }
    if (minU !== undefined && !AUTO_EXEMPT.has(`${grade}|${subject}|${volume}`)) out.push({ grade, subject, volume, why: 'auto', unit: minU, n: minN });
  }
  return out;
}
export const autoHidden = (qs: Question[]): HideRow[] => collectAuto(buildTree(qs, true));
export function computeVisibility(qs: Question[]): Visibility {
  const tree = buildTree(qs, false), rows: HideRow[] = [], byKey = new Map<string, HideRow>();
  const hiddenVol = new Set<string>(), hiddenSubj = new Set<string>(), hiddenGrades = new Set<string>();
  const add = (k: string, row: HideRow) => { hiddenVol.add(k); hiddenGrades.add(row.grade); rows.push(row); byKey.set(k, row); };
  for (const [grade, gm] of tree) {
    const f = FORCE_HIDDEN[grade]; if (!f) continue;
    for (const [subject, sm] of gm) for (const volume of sm.keys())
      if (f.includes(subject) || f.includes(`${subject}|${volume}`)) add(`${grade}|${subject}|${volume}`, { grade, subject, volume, why: 'force' });
  }
  for (const r of collectAuto(tree)) {
    const k = `${r.grade}|${r.subject}|${r.volume}`, ex = byKey.get(k);
    if (ex) ex.n = r.n; else add(k, r);
  }
  for (const [grade, gm] of tree) if (hiddenGrades.has(grade)) for (const [subject, sm] of gm) {
    let allH = true; for (const volume of sm.keys()) if (!hiddenVol.has(`${grade}|${subject}|${volume}`)) { allH = false; break; }
    if (allH) hiddenSubj.add(`${grade}|${subject}`);
  }
  const vis: Visibility = { hiddenVol, hiddenSubj, rows };
  VIS_GRADES.set(vis, hiddenGrades); _lastVis = vis; _lastGs = hiddenGrades;
  return vis;
}
export function isHiddenBy(vis: Visibility, q: { grade: GradeKey; subject: string; volume: string }): boolean {
  const f = FORCE_HIDDEN[q.grade];
  if (f && (f.includes(q.subject) || f.includes(`${q.subject}|${q.volume}`))) return true;
  if (!vis.hiddenVol.size) return false;
  if (_lastVis !== vis) { _lastVis = vis; _lastGs = VIS_GRADES.get(vis); }
  return _lastGs && !_lastGs.has(q.grade) ? false : vis.hiddenVol.has(`${q.grade}|${q.subject}|${q.volume}`);
}
