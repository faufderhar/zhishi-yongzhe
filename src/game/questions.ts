import { STEM_MAX, OPTION_MAX } from './importCheck';
export type QType = '选择' | '多选' | '判断' | '填空';
export type Status = '待审核' | 'AI初审通过' | '需家长确认' | '已通过' | '停用';
export type GradeKey = 'K1' | 'K2' | 'K3' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11' | '12';
export type Grade = 'full' | 'partial' | 'wrong';
export interface Option { key: string; text: string; image?: string; audio?: string }
export interface Visual { item?: string; emoji?: string; count: number; label?: string }
export interface Question {
  key: string; id: string; status: Status; subject: string; grade: GradeKey; gradeNum: number; textbook?: string; textbook_note?: string; unit?: string; volume: string;
  usage?: 'boss'; type: QType; question: string; question_image?: string; question_audio?: string; tts_text?: string; options: Option[]; answer: string[]; template?: string;
  visual?: Visual; tolerance?: number; explanation: string; difficulty: number; tags: string[]; knowledge_point?: string; time?: number; source?: string; review_note?: string; input_type?: 'numeric' | 'text'; term?: 1 | 2; order: number;
}
export interface BankIssue { row: number; id: string; errors: string[] }
export interface Bank { name: string; version?: string; grade?: GradeKey; all: Question[]; bad: BankIssue[]; warnings: BankIssue[]; counts: { playable: number; pendingParent: number; pending: number; disabled: number; total: number } }
export const STATUSES: Status[] = ['待审核', 'AI初审通过', '需家长确认', '已通过', '停用'], KEYS = ['A', 'B', 'C', 'D', 'E', 'F'], NO_VOLUME = '（未标册别）';
export const GRADE_LABEL: Record<string, string> = { K1: '幼儿园小班', K2: '幼儿园中班', K3: '幼儿园大班', 1: '一年级', 2: '二年级', 3: '三年级', 4: '四年级', 5: '五年级', 6: '六年级', 7: '初一', 8: '初二', 9: '初三', 10: '高一', 11: '高二', 12: '高三' };
export const EDIT_FIELDS = ['status', 'subject', 'textbook', 'unit', 'volume', 'type', 'question', 'question_image', 'question_audio', 'tts_text', 'options', 'answer', 'tolerance', 'explanation', 'difficulty', 'tags', 'knowledge_point', 'time', 'source', 'usage', 'template', 'visual', 'input_type', 'term'] as const;
export const EXPORT_DROP = ['key', 'gradeNum', 'order', 'textbook_note', 'review_note', 'change_tag'] as const;
type EditField = typeof EDIT_FIELDS[number];
const STATUS_SET = new Set<string>(STATUSES), NUM_GRADE: readonly GradeKey[] = ['K1', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const VALID_GRADES = new Set<string>(['K1', 'K2', 'K3', ...NUM_GRADE.slice(1)]), READY_T = new Set<unknown>([true, 'true', '是', 'TRUE', 1, '1']), READY_F = new Set<unknown>([false, 'false', '否', 'FALSE', 0, '0']);
const DASH_RE = /[‐‑‒–—−]/g, SPACE_RE = /\s+/g, HAN = /[\u3400-\u9fff\uf900-\ufaff]/, MIXED_RE = /^([+-]?)(\d+)\s*(?:又| )\s*(\d+)\s*\/\s*(\d+)$/;
const PCT_RE = /^[+-]?(\d+\.?\d*|\.\d+)%$/, FRAC_RE = /^[+-]?\d+(\.\d+)?\/[+-]?\d+(\.\d+)?$/, NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i, DEC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const EXP_VER_RE = /[（(]?\s*(?:📘\s*)?(?:统编版|人教版|译林版|苏教版|鲁教版|北师大版)\d{0,4}\s*[:：][^。\n]*?(?:本题库[^。\n]*|默认[^。\n]*)[。]?[)）]?/g;
const SIDE_EMO = '\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic}|\\p{Emoji_Modifier})*', SIDE_RE = new RegExp(`^左边((?:${SIDE_EMO})+)[，,]\\s*右边((?:${SIDE_EMO})+)[，,]\\s*(.+)$`, 'u'), SIDE_ITEM_RE = new RegExp(SIDE_EMO, 'gu');
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz', B36_2 = Array.from({ length: 1296 }, (_, i) => B36[(i / 36) | 0] + B36[i % 36]), B36_P = Array.from({ length: 2558 }, (_, i) => i.toString(36)), DEF_OPT = { img: true, aud: true };
const trim = (s: string) => s.length && (s.charCodeAt(0) <= 32 || s.charCodeAt(s.length - 1) <= 32) ? s.trim() : s;
const nil = (v: unknown) => v === '' || v == null || (Array.isArray(v) && !v.length) ? null : v, has = (v: unknown) => v !== undefined && v !== null && v !== '';
const str = (v: unknown) => typeof v === 'string' ? v : v == null ? '' : String(v), fin = (v: number) => Number.isFinite(v) ? v : null;
const imul = Math.imul, P = 0x01000193, _pm = new Map<string, [string, string, string | undefined, string, number, number]>();
let _h = 0, _n = 0, _ph = 0, _pn = 0, _err: string[] | null = null, _p0: string | undefined, _p1: string | undefined, _p2: string | undefined, _p3: string | undefined, _p4: string | undefined;
const pe = (m: string) => (_err ??= []).push(m), pw = (w: BankIssue[], row: number, id: any, e: string) => w.push({ row, id, errors: [e] });
function to36(v: number): string {
  v = v >>> 0; const hi = (v / 1679616) | 0, r = v - hi * 1679616, mid = (r / 1296) | 0, lo = r - mid * 1296;
  return hi ? B36_P[hi] + B36_2[mid] + B36_2[lo] : mid ? B36_P[mid] + B36_2[lo] : B36_P[lo]; }
function fRaw(s: string) { let h = _h; for (let i = 0; i < s.length; i++) h = imul(h ^ s.charCodeAt(i), P); _h = h; _n += s.length; }
function fEsc(h: number, s: string, i: number, cm: number, a: number) {
  for (const n = s.length; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c === 92 || c === 34) { h = imul(imul(h ^ 92, P) ^ c, P); a++; }
    else if (c >= 32 && (c & 0xf800) !== 0xd800) h = imul(h ^ c, P);
    else { _h = h; _n += a - n + i - 1 - cm; fRaw(JSON.stringify(s.slice(i)).slice(1)); if (cm) { _h = imul(_h ^ 44, P); _n++; } return; }
  }
  h = imul(h ^ 34, P); _h = cm ? imul(h ^ 44, P) : h; _n += a; }
const fN = (h: number) => imul(imul(imul(imul(h ^ 110, P) ^ 117, P) ^ 108, P) ^ 108, P);
function fNull() { _h = fN(_h); _n += 4; }
function fNullC() { _h = imul(fN(_h) ^ 44, P); _n += 5; }
function fStrC(s: string) { let h = imul(_h ^ 34, P), a = s.length + 3; for (let i = 0, n = s.length; i < n; i++) { const c = s.charCodeAt(i); if (c === 92 || c === 34) { h = imul(h ^ 92, P); a++; } else if (c < 32 || (c & 0xf800) === 0xd800) return fEsc(h, s, i, 1, a); h = imul(h ^ c, P); } _h = imul(imul(h ^ 34, P) ^ 44, P); _n += a; }
function fAscC(s: string) { let h = imul(_h ^ 34, P), a = s.length + 3; for (let i = 0, n = s.length; i < n; i++) { const c = s.charCodeAt(i); if (c === 92 || c === 34) { h = imul(h ^ 92, P); a++; } else if (c < 32 || (c & 0xf800) === 0xd800) return fEsc(h, s, i, 1, a); h = imul(h ^ c, P); } _h = imul(imul(h ^ 34, P) ^ 44, P); _n += a; }
function fMetaC(s: string) { let h = imul(_h ^ 34, P), a = s.length + 3; for (let i = 0, n = s.length; i < n; i++) { const c = s.charCodeAt(i); if (c === 92 || c === 34) { h = imul(h ^ 92, P); a++; } else if (c < 32 || (c & 0xf800) === 0xd800) return fEsc(h, s, i, 1, a); h = imul(h ^ c, P); } _h = imul(imul(h ^ 34, P) ^ 44, P); _n += a; }
function fStr(s: string) { let h = imul(_h ^ 34, P), a = s.length + 2; for (let i = 0, n = s.length; i < n; i++) { const c = s.charCodeAt(i); if (c === 92 || c === 34) { h = imul(h ^ 92, P); a++; } else if (c < 32 || (c & 0xf800) === 0xd800) return fEsc(h, s, i, 0, a); h = imul(h ^ c, P); } _h = imul(h ^ 34, P); _n += a; }
const fSC = (s?: string) => (s ? fStrC(s) : fNullC()), fAC = (s?: string) => (s ? fAscC(s) : fNullC()), fMC = (s?: string) => (s ? fMetaC(s) : fNullC());
function fNumC(v?: number) { if (v == null || !Number.isFinite(v)) fNullC(); else if (v >= 0 && v <= 9 && (v | 0) === v) { _h = imul(imul(_h ^ (48 + v), P) ^ 44, P); _n += 2; } else { fRaw(String(v)); _h = imul(_h ^ 44, P); _n++; } }
function fArrC(a: string[]) {
  const n = a.length; if (!n) return fNullC();
  if (n === 1) {
    const s = a[0];
    if (s.length === 1) { const c = s.charCodeAt(0); if (c >= 32 && c !== 34 && c !== 92 && (c & 0xf800) !== 0xd800) { _h = imul(imul(imul(imul(imul(imul(_h ^ 91, P) ^ 34, P) ^ c, P) ^ 34, P) ^ 93, P) ^ 44, P); _n += 6; return; } }
    _h = imul(_h ^ 91, P); fStr(s); _h = imul(imul(_h ^ 93, P) ^ 44, P); _n += 3; return;
  }
  _h = imul(_h ^ 91, P); _n++;
  for (let i = 0; i < n; i++) if (i < n - 1) fStrC(a[i]); else fStr(a[i]);
  _h = imul(imul(_h ^ 93, P) ^ 44, P); _n += 2; }
function fOpts(opts: Option[], img: boolean, aud: boolean, hasAud: boolean) {
  let h = imul(_h ^ 91, P), add = 2;
  for (let i = 0; i < opts.length; i++) {
    if (i) { h = imul(h ^ 44, P); add++; }
    const o = opts[i], t = o.text, im = img ? o.image : '', au = hasAud && aud ? o.audio : ''; h = imul(imul(h ^ 91, P) ^ 34, P);
    let j = 0, ta = t.length + 3;
    for (const tn = t.length; j < tn; j++) { const c = t.charCodeAt(j); if (c === 92 || c === 34) { h = imul(h ^ 92, P); ta++; } else if (c < 32 || (c & 0xf800) === 0xd800) { _n += add; add = 0; fEsc(h, t, j, 1, ta); h = _h; break; } h = imul(h ^ c, P); }
    if (j === t.length) { h = imul(imul(h ^ 34, P) ^ 44, P); add += ta; }
    if (!im && !au) { h = imul(imul(h ^ 34, P) ^ 34, P); if (hasAud) { h = imul(imul(imul(h ^ 44, P) ^ 34, P) ^ 34, P); add += 7; } else add += 4; h = imul(h ^ 93, P); }
    else { _h = h; _n += add; add = 0; if (im) fStr(im); else fRaw('""'); if (hasAud) { _h = imul(_h ^ 44, P); _n++; if (au) fStr(au); else fRaw('""'); } h = imul(_h ^ 93, P); add = 2; }
  }
  _h = imul(imul(h ^ 93, P) ^ 44, P); _n += add + 1; }
const fnv0 = (s: string) => (_h = 0x811c9dc5 | 0, _n = 0, fRaw(s), _h), H_QSEL = fnv0('["选择",'), H_QFIL = fnv0('["填空",'), H_QTF = fnv0('["判断",'), H_QMUL = fnv0('["多选",'), H_EPASS = fnv0('["已通过",');
export function qRev(q: Pick<Question, 'type' | 'question' | 'options' | 'answer'> & { tolerance?: number; question_image?: string }): string {
  const qt = q.type; if (qt === '选择') _h = H_QSEL; else if (qt === '填空') _h = H_QFIL; else if (qt === '判断') _h = H_QTF; else if (qt === '多选') _h = H_QMUL; else { _h = imul(0x811c9dc5 ^ 91, P); fStrC(qt); }
  fStrC(q.question); if (q.question_image) fStrC(q.question_image); else _h = imul(imul(imul(_h ^ 34, P) ^ 34, P) ^ 44, P);
  fOpts(q.options, true, false, false); if (q.answer.length) fArrC(q.answer); else fRaw('[],');
  if (q.tolerance == null || !Number.isFinite(q.tolerance)) fNull(); else fRaw(String(q.tolerance)); return to36(imul(_h ^ 93, P)); }
function editRevSub(q: Question, fields: readonly EditField[], optCols: { img: boolean; aud: boolean }): string {
  const opts = q.options.map(x => [x.text, optCols.img ? (x.image ?? '') : '', optCols.aud ? (x.audio ?? '') : '']);
  return _h = 0x811c9dc5 | 0, _n = 0, fRaw(JSON.stringify(fields.map(k => k === 'options' ? opts : nil((q as unknown as Record<string, unknown>)[k])))), to36(_h) + ':' + to36(_n); }
export function editRev(q: Question, fields: readonly EditField[] = EDIT_FIELDS, optCols = DEF_OPT): string {
  if (fields !== EDIT_FIELDS) return editRevSub(q, fields, optCols);
  if (q.status === _p0 && q.subject === _p1 && q.textbook === _p2 && q.unit === _p3 && q.volume === _p4) { _h = _ph; _n = _pn; }
  else {
    const pk = q.unit ?? '', pe0 = _pm.get(pk);
    if (pe0 && pe0[0] === q.status && pe0[1] === q.subject && pe0[2] === q.textbook && pe0[3] === q.volume) { _h = pe0[4]; _n = pe0[5]; }
    else { if (q.status === '已通过') { _h = H_EPASS; _n = 8; } else { _h = imul(0x811c9dc5 ^ 91, P); _n = 2; fMC(q.status); } fMC(q.subject); fSC(q.textbook); fMC(q.unit); fMC(q.volume); if (_pm.size > 256) _pm.clear(); _pm.set(pk, [q.status, q.subject, q.textbook, q.volume, _h, _n]); }
    _p0 = q.status; _p1 = q.subject; _p2 = q.textbook; _p3 = q.unit; _p4 = q.volume; _ph = _h; _pn = _n;
  }
  fMC(q.type); fSC(q.question);
  if (!q.question_image && !q.question_audio) { fNullC(); fNullC(); const tt = q.tts_text; if (!tt) fNullC(); else if (tt === '-') { _h = imul(imul(imul(imul(_h ^ 34, P) ^ 45, P) ^ 34, P) ^ 44, P); _n += 4; } else fStrC(tt); }
  else { fSC(q.question_image); fSC(q.question_audio); fSC(q.tts_text); }
  fOpts(q.options, optCols.img, optCols.aud, true); fArrC(q.answer); fNumC(q.tolerance); fSC(q.explanation);
  const d = q.difficulty; if (d >= 0 && d <= 9 && (d | 0) === d) { _h = imul(imul(_h ^ (48 + d), P) ^ 44, P); _n += 2; } else fNumC(d);
  fArrC(q.tags); fSC(q.knowledge_point); fNumC(q.time); fAC(q.source); fMC(q.usage); fAC(q.template);
  if (q.visual) { fRaw(JSON.stringify(q.visual)); _h = imul(_h ^ 44, P); _n++; } else fNullC();
  fMC(q.input_type); if (q.term == null) fNull(); else if (q.term === 1 || q.term === 2) { _h = imul(_h ^ (48 + q.term), P); _n++; } else fRaw(String(q.term));
  return to36(imul(_h ^ 93, P)) + ':' + (_n < 2558 ? B36_P[_n] : to36(_n)); }
export const rawFields = (raw: unknown): readonly EditField[] => { if (!raw || typeof raw !== 'object') return EDIT_FIELDS; const r = raw as any; return EDIT_FIELDS.filter(k => k in r || (k === 'tags' && 'tag' in r) || (k === 'term' && ('term' in r || 'semester' in r)) || (k === 'options' && KEYS.some(x => x in r))); };
export function sameAsBuiltin(builtin: Question, imported: Question, raw?: unknown) {
  const f = rawFields(raw); if (!raw || typeof raw !== 'object') return editRev(builtin, f) === editRev(imported, f);
  const r = raw as any, hk = (k: string) => Array.isArray(r.options) ? r.options.some((o: any) => !!o && typeof o === 'object' && k in o) : KEYS.some(L => (L + '_' + k) in r), c = { img: hk('image'), aud: hk('audio') };
  return editRev(builtin, f, c) === editRev(imported, f, c); }
export function parseVisual(v: unknown): Visual | undefined {
  let o: any = v; if (typeof v === 'string') { if (!v.trim()) return undefined; try { o = JSON.parse(v); } catch { return undefined; } }
  return o && typeof o === 'object' && Number(o.count) > 0 ? { item: o.item || undefined, emoji: o.emoji || o.item || undefined, count: Number(o.count), label: o.label || undefined } : undefined; }
export const parseTerm = (v: unknown): 1 | 2 | undefined => v === 1 || v === '1' ? 1 : v === 2 || v === '2' ? 2 : !has(v) ? undefined : /^(1|上|上学期|上册)$/.test(String(v).trim()) ? 1 : /^(2|下|下学期|下册)$/.test(String(v).trim()) ? 2 : undefined;
export function parseGradeKey(g: unknown): GradeKey | null {
  if (typeof g === 'number') return g >= 0 && g <= 12 && (g | 0) === g ? NUM_GRADE[g] : null;
  if (typeof g === 'string' && VALID_GRADES.has(g)) return g as GradeKey; if (!has(g)) return null;
  const s = String(g).trim().toUpperCase(), n = Number(s); return VALID_GRADES.has(s) ? s as GradeKey : s !== '' && Number.isInteger(n) && n >= 0 && n <= 12 ? NUM_GRADE[n] : null; }
export const gradeNumOf = (g: GradeKey) => g.charCodeAt(0) === 75 ? 0 : +g, parseGrade = (g: unknown) => { const k = parseGradeKey(g); return k === null ? null : gradeNumOf(k); };
export const isPlayableStatus = (s: Status) => s === '已通过' || s === 'AI初审通过', canPlay = (s: Status, includePending: boolean) => isPlayableStatus(s) || (includePending && (s === '待审核' || s === '需家长确认'));
const resolveGrade = (g: unknown, ctx?: GradeKey) => typeof g === 'string' && g === ctx ? ctx : parseGradeKey(!has(g) || (typeof g === 'string' && !g.trim()) ? ctx : g);
export function gameReadyMismatch(q: any): string | null {
  const gr = q.game_ready; if (!has(gr)) return null; const st = q.status || '待审核'; if (gr === true && isPlayableStatus(st)) return null;
  const der = isPlayableStatus(st), giv = typeof gr === 'boolean' ? gr : READY_T.has(gr) ? true : READY_F.has(gr) ? false : null;
  return giv === null ? `game_ready 值无法识别：${gr}（已按 status 重新计算）` : giv !== der ? `game_ready=${gr} 与 status=${st} 不一致，已按 status 重新计算为 ${der ? '是' : '否'}` : null; }
function parseQ(q: any, order: number, g: GradeKey | null, key: string, mode: 0 | 1 | 2, dup = false): Question | string[] | null {
  if (!q || typeof q !== 'object') return ['不是对象'];
  const v = mode !== 2, b = mode !== 0, qs = typeof q.question === 'string' ? q.question : str(q.question), subj = trim(typeof q.subject === 'string' ? q.subject : str(q.subject)), ans = q.answer; _err = null;
  const qst = q.status, st: Status = qst === '已通过' ? '已通过' : qst === 'AI初审通过' ? 'AI初审通过' : (qst || '待审核');
  const qtr = q.type, qt: QType = qtr === '选择' ? '选择' : qtr === '填空' ? '填空' : qtr === '判断' ? '判断' : qtr === '多选' ? '多选' : qtr;
  if (v) {
    if (!q.id) pe('缺少 id'); if (!trim(qs) && !q.question_image) pe('题干为空'); if (qs.length > STEM_MAX) pe(`题干太长（${qs.length} 字，最多 ${STEM_MAX} 字）`);
    if (g === null) pe(`grade 非法（应为 K1-K3 或 1-12）: ${q.grade}`); if (!subj) pe('缺少 subject');
    if (qst && st !== '已通过' && st !== 'AI初审通过' && !STATUS_SET.has(st)) pe(`status 非法: ${qst}`);
    if (qt !== '选择' && qt !== '填空' && qt !== '判断' && qt !== '多选') pe(`未知题型: ${qtr}`); }
  let answer: string[];
  if (v && ans == null) { pe('答案为空'); answer = []; }
  else if (qt === '填空') {
    if (Array.isArray(ans) && ans.length === 1 && typeof ans[0] === 'string' && ans[0].length && ans[0].charCodeAt(0) > 32 && ans[0].charCodeAt(ans[0].length - 1) > 32) answer = [ans[0]];
    else { answer = (Array.isArray(ans) ? ans : String(ans).split('|')).map((s: any) => trim(str(s))).filter(Boolean); if (v && !answer.length) pe('答案为空'); }
  } else if (qt === '判断') { const a0 = Array.isArray(ans) ? str(ans[0]) : String(ans); if (v) { if (!trim(a0)) pe('答案为空'); if (a0 !== '对' && a0 !== '错') pe('判断题答案须为 对/错'); } answer = [a0]; }
  else if (typeof ans === 'string' && ans.length === 1 && ans.charCodeAt(0) >= 65 && ans.charCodeAt(0) <= 90) answer = [ans];
  else {
    if (v && (Array.isArray(ans) ? !ans.length || ans.every((a: any) => !String(a).trim()) : !trim(String(ans)))) pe('答案为空');
    const rawL = (Array.isArray(ans) ? ans.join('') : String(ans)).toUpperCase().replace(/[^A-Z]/g, ''); answer = qt === '多选' || !v ? [...new Set(rawL)] : rawL.split(''); }
  const ro: any[] | null = Array.isArray(q.options) ? q.options : null, ol = ro ? ro.length : 0, ch = qt === '选择' || qt === '多选', options: Option[] = b && ol ? new Array(ol) : [];
  if (v && q.options != null && !ro) pe('options 必须是数组');
  let eo = false, lo = false;
  for (let i = 0; i < ol; i++) { const o = ro![i], t = o && typeof o.text === 'string' ? o.text : o ? str(o.text) : ''; if (v && ch) { if (!trim(t) && !o?.image) eo = true; if (t.length > OPTION_MAX) lo = true; } if (b) options[i] = { key: KEYS[i], text: t, image: o ? o.image || '' : '', audio: o ? o.audio || '' : '' }; }
  const d = q.difficulty, ht = q.tolerance != null && q.tolerance !== '', tol = ht ? Number(q.tolerance) : undefined;
  if (v) {
    if (ch) {
      if (ol < 2) pe('选项少于 2 个'); if (ol > 6) pe('选项多于 6 个'); if (eo) pe('有空选项'); if (lo) pe(`选项太长（最多 ${OPTION_MAX} 字）`);
      for (let i = 0; i < answer.length; i++) { const c = answer[i].charCodeAt(0) - 65; if (c < 0 || c >= ol) { pe(`answer 为 ${ans}，但只有 ${ol} 个选项`); break; } }
      if (qt === '选择' && answer.length !== 1) pe('单选题答案应为 1 个字母'); if (qt === '多选' && answer.length < 2) pe('多选题答案应至少 2 个字母'); if (g && g.charCodeAt(0) === 75 && ol > 3) pe('幼儿园题最多 3 个选项'); }
    if (d != null && d !== '') { const dn = typeof d === 'number' ? d : Number(d); if (!Number.isInteger(dn) || dn < 1 || dn > 5) pe('difficulty 应为 1-5'); }
    if (ht && (!Number.isFinite(tol!) || tol! < 0)) pe('tolerance 应为非负数'); if (st === '需家长确认' && !str(q.review_note).trim()) pe('需家长确认 必须写 review_note');
    if (dup) pe('id 重复'); const e = _err; _err = null; if (e || !b) return e; }
  const t = q.time == null ? NaN : Number(q.time), vol = typeof q.volume === 'string' ? trim(q.volume) : str(q.volume).trim();
  return {
    key, id: typeof q.id === 'string' ? q.id : str(q.id), status: st, subject: subj, grade: g!, gradeNum: gradeNumOf(g!), textbook: q.textbook || undefined, textbook_note: q.textbook_note || undefined,
    unit: q.unit || undefined, volume: vol || NO_VOLUME, usage: q.usage === 'boss' ? 'boss' : undefined, type: qt, question: qs, question_image: q.question_image || undefined, question_audio: q.question_audio || undefined,
    tts_text: q.tts_text ?? undefined, options, answer, template: q.template ? String(q.template) : undefined, visual: q.visual ? parseVisual(q.visual) : undefined, tolerance: tol,
    explanation: cleanExplanation(q.explanation ?? ''), difficulty: Number(d) || 2, knowledge_point: q.knowledge_point || undefined, source: q.source, review_note: q.review_note || undefined,
    tags: Array.isArray(q.tags) ? q.tags : (q.tags ?? q.tag ? String(q.tags ?? q.tag).split('|').map(s => s.trim()).filter(Boolean) : []),
    time: Number.isFinite(t) && t > 0 ? t : undefined, input_type: qt === '填空' ? (q.input_type === 'numeric' ? 'numeric' : q.input_type === 'text' ? 'text' : undefined) : undefined,
    term: q.term != null || q.semester != null ? (parseTerm(q.term) ?? parseTerm(q.semester)) : undefined, order }; }
export const validateQuestion = (q: any, ctxGrade?: GradeKey): string[] => (parseQ(q, 0, q && typeof q === 'object' ? resolveGrade(q.grade, ctxGrade) : null, '', 0) as string[] | null) ?? [];
export const normalize = (q: any, order = 0, ctxGrade?: GradeKey): Question => { const g = resolveGrade(q.grade, ctxGrade)!; return parseQ(q, order, g, `${g}:${q.id}`, 2) as Question; };
export const gradeFromFileName = (name: string): GradeKey | null => {
  if (/幼儿园小班|_K1\b|K1\./i.test(name)) return 'K1'; if (/幼儿园中班|_K2/i.test(name)) return 'K2'; if (/幼儿园大班|_K3/i.test(name)) return 'K3';
  const m = name.match(/(\d{1,2})年级/) ?? name.match(/bank_(\d{1,2})\./), cn = !m && name.match(/初([一二三])|高([一二三])/);
  return m ? parseGradeKey(m[1]) : cn ? String((cn[1] ? 7 : 10) + '一二三'.indexOf(cn[1] ?? cn[2])) as GradeKey : null; };
function bumpStatus(c: Bank['counts'], s: Status) { if (s === '已通过' || s === 'AI初审通过') c.playable++; else if (s === '需家长确认') c.pendingParent++; else if (s === '停用') c.disabled++; else c.pending++; }
export const countStatuses = (qs: { status: Status }[]) => { const c = { playable: 0, pendingParent: 0, pending: 0, disabled: 0, total: qs.length }; for (let i = 0; i < qs.length; i++) bumpStatus(c, qs[i].status); return c; };
export function loadBank(raw: any, fileName = ''): Bank {
  const list: any[] = Array.isArray(raw) ? raw : raw?.questions ?? [], ctx = parseGradeKey(raw?.grade) ?? gradeFromFileName(fileName) ?? undefined, ctxNum = ctx && ctx.charCodeAt(0) !== 75 ? Number(ctx) : -1;
  const all: Question[] = [], bad: BankIssue[] = [], warnings: BankIssue[] = [], seenCtx = new Set<string>(), counts = { playable: 0, pendingParent: 0, pending: 0, disabled: 0, total: 0 };
  let seenOther: Set<string> | null = null;
  for (let i = 0; i < list.length; i++) {
    const q = list[i], isObj = q && typeof q === 'object', g = !isObj ? null : (ctx && (q.grade === ctxNum || q.grade === ctx) ? ctx : resolveGrade(q.grade, ctx)), id = isObj ? q.id : undefined, key = `${g}:${id}`;
    let dup = false;
    if (ctx && g === ctx && typeof id === 'string') { const sz = seenCtx.size; seenCtx.add(id); dup = !!id && seenCtx.size === sz; }
    else { seenOther ??= new Set(); const sz = seenOther.size; seenOther.add(key); dup = !!id && seenOther.size === sz; }
    if (ctx && g && g !== ctx) pw(warnings, i + 1, id, `题目 grade=${q.grade} 与文件年级 ${ctx} 不同，以题目字段为准`);
    if (isObj && q.game_ready !== undefined) { const mm = gameReadyMismatch(q); if (mm) pw(warnings, i + 1, id, mm); }
    if (isObj && q.usage != null && q.usage !== '' && q.usage !== 'normal' && q.usage !== 'boss') { pw(warnings, i + 1, id, `usage=${String(q.usage)} 不认识，按 normal 处理`); console.warn('[题库] usage 不认识，按 normal 处理', id, q.usage); }
    const r = parseQ(q, i, g, key, 1, dup); if (Array.isArray(r)) bad.push({ row: i + 1, id: id ?? '?', errors: r }); else if (r) { all.push(r); counts.total++; bumpStatus(counts, r.status); }
  }
  return { name: raw?.bank_name ?? fileName, version: raw?.version == null ? undefined : String(raw.version), grade: ctx, all, bad, warnings, counts }; }
export const playable = (qs: Question[], includePending: boolean) => qs.filter(q => canPlay(q.status, includePending)), choicesOf = (q: Question): Option[] => q.type === '判断' ? [{ key: '对', text: '✔ 对' }, { key: '错', text: '✘ 错' }] : q.options;
export function normNumText(s: string): string {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) { let t = ''; for (let j = 0; j < s.length; j++) { const c = s.charCodeAt(j); t += c >= 0xFF01 && c <= 0xFF5E ? String.fromCharCode(c - 0xFEE0) : c === 0x3000 || c === 0x00A0 ? ' ' : s[j]; } return t.trim().replace(DASH_RE, '-').replace(SPACE_RE, ' '); }
  const f = trim(s); return f.includes('  ') ? f.replace(SPACE_RE, ' ') : f; }
export const normSciBody = (t: string) => t.replace(/\s*([×^/%])\s*/g, '$1').replace(/×10\s*([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e: string) => 'e' + [...e].map(c => '0123456789+-'['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'.indexOf(c)] ?? c).join('')).replace(/×10\^([+-]?\d+)/g, 'e$1');
export function parseNum(s: string): number | null {
  const f = trim(s); if (!f) return null; const c0 = f.charCodeAt(0); if (c0 < 128 && c0 !== 43 && c0 !== 45 && c0 !== 46 && (c0 < 48 || c0 > 57)) return null;
  if (DEC_RE.test(f)) return fin(Number(f));
  const raw = normNumText(f), m = raw.includes('/') ? raw.match(MIXED_RE) : null;
  if (m) { const d = Number(m[4]); return d === 0 ? null : fin((m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3]) / d)); }
  const t = raw.includes('×') || raw.includes(' ') ? normSciBody(raw) : raw;
  if (PCT_RE.test(t)) return fin(Number(t.slice(0, -1)) / 100);
  if (FRAC_RE.test(t)) { const k = t.indexOf('/'), b = Number(t.slice(k + 1)); return b === 0 ? null : fin(Number(t.slice(0, k)) / b); }
  return NUM_RE.test(t) ? fin(Number(t)) : null; }
function norm(s0: string): string {
  let ascii = true, dirty = false, up = false;
  for (let i = 0; i < s0.length; i++) { const c = s0.charCodeAt(i); if (c > 0x7f || c === 96) { ascii = false; break; } if (c <= 32) dirty = true; else if (c >= 65 && c <= 90) up = true; }
  if (ascii) { if (!dirty && s0.length) { const lc = s0.charCodeAt(s0.length - 1); if (lc !== 33 && lc !== 63 && lc !== 59 && lc !== 44) return up ? s0.toLowerCase() : s0; } return s0.trim().replace(SPACE_RE, ' ').toLowerCase().replace(/[!?;,]+$/, '').trim(); }
  const s = s0.normalize('NFKC').replace(/[’‘ʼ′`]/g, "'").replace(DASH_RE, '-').trim().replace(SPACE_RE, ' ').replace(/，/g, ',').replace(/[“”]/g, '"').toLowerCase();
  return (HAN.test(s) ? s.replace(SPACE_RE, '').replace(/\.+$/, '') : s).replace(/[。．！？；!?;,、]+$/, '').trim(); }
export function judge(q: Question, input: string | string[]): Grade {
  if (q.type === '多选') { if (!input.length) return 'wrong'; const sel = new Set<string>(); for (let i = 0; i < input.length; i++) sel.add(String(input[i]).toUpperCase()); for (const k of sel) if (!q.answer.includes(k)) return 'wrong'; return sel.size === q.answer.length ? 'full' : 'partial'; }
  const v = Array.isArray(input) ? input.join('') : input, ans = q.answer;
  if (q.type !== '填空') { const a0 = ans[0]; return a0 !== undefined && (v === a0 || (v.length === a0.length && v.toUpperCase() === a0.toUpperCase())) ? 'full' : 'wrong'; }
  for (let i = 0; i < ans.length; i++) if (ans[i] === v) return 'full';
  const nv = norm(v), nv0 = nv.charCodeAt(0); let nvA = true; for (let i = 0; i < nv.length; i++) if (nv.charCodeAt(i) > 0x7f) { nvA = false; break; }
  for (let i = 0; i < ans.length; i++) { const a = ans[i], a0 = a.charCodeAt(0); if (nvA && ((a0 >= 0x3400 && a0 <= 0x9fff) || (a0 >= 48 && a0 <= 57 && nv0 >= 97 && nv0 <= 122))) continue; if (norm(a) === nv) return 'full'; }
  const n = parseNum(v); if (n === null) return 'wrong'; const tol = q.tolerance ?? 0;
  for (let i = 0; i < ans.length; i++) { const m = parseNum(ans[i]); if (m !== null && Math.abs(m - n) <= tol + 1e-9 * Math.max(Math.abs(m), tol)) return 'full'; }
  return 'wrong'; }
export const isCorrect = (q: Question, input: string | string[]) => judge(q, input) === 'full', isBossOnly = (q: { usage?: string }) => q.usage === 'boss';
export const correctText = (q: Question) => q.type === '选择' || q.type === '多选' ? q.answer.map(k => `${k}. ${q.options.find(o => o.key === k)?.text ?? ''}`).join('；') : q.answer[0];
export const ttsText = (q: Pick<Question, 'tts_text' | 'question'>): string | null => q.tts_text === '-' ? null : q.tts_text?.trim() ? q.tts_text : !q.question.includes('$') ? q.question : ((t => t.length >= 4 ? t : null)(q.question.replace(/\\\$/g, '美元').replace(/\$\$[\s\S]*?\$\$/g, '').replace(/\$[^$]*\$/g, '').trim()));
export const shuffle = <T>(a: T[], rnd = Math.random): T[] => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
export const sideGroups = (q: Pick<Question, 'question' | 'type' | 'options'>) => { if (q.type !== '选择' || q.options.length !== 2 || q.options[0].image || q.options[1].image) return null; const a = q.options[0].text.trim(), b = q.options[1].text.trim(), m = ((a === '左边' && b === '右边') || (a === '右边' && b === '左边')) ? q.question.match(SIDE_RE) : null; return m ? { left: m[1].match(SIDE_ITEM_RE) ?? [], right: m[2].match(SIDE_ITEM_RE) ?? [], ask: m[3].trim() } : null; };
export const kinderChoices = (q: Question, rnd = Math.random): Option[] => { const all = choicesOf(q); if (sideGroups(q)) return [...all].sort((a, b) => (a.text.trim() === '左边' ? 0 : 1) - (b.text.trim() === '左边' ? 0 : 1)); if (all.length <= 3) return all; const right = all.filter(c => q.answer.includes(c.key)); return shuffle([...right, ...shuffle(all.filter(c => !right.includes(c)), rnd).slice(0, 3 - right.length)], rnd); };
export const exportQuestion = (q: Question) => { const o: Record<string, unknown> = { ...q }; for (const k of EXPORT_DROP) delete o[k]; return { ...o, options: q.options.map(x => ({ text: x.text, image: x.image, audio: x.audio })), answer: q.type === '填空' ? q.answer : q.answer.join('') }; };
export const cleanExplanation = (e: string): string => { const s = str(e); return !s ? '' : s.indexOf('版') < 0 && s.indexOf('📘') < 0 ? trim(s) : (s.indexOf('📘') < 0 ? s.replace(EXP_VER_RE, '') : s.split(/\n+/).filter(l => !/^\s*📘/.test(l)).join('\n').replace(EXP_VER_RE, '').replace(/📘[^\n]*/g, '')).trim(); };
