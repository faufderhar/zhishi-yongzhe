import { STEM_MAX, OPTION_MAX } from './importCheck';

export type QType = '选择' | '多选' | '判断' | '填空';
export type Status = '待审核' | 'AI初审通过' | '需家长确认' | '已通过' | '停用';
export type GradeKey = 'K1' | 'K2' | 'K3' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11' | '12';
export type Grade = 'full' | 'partial' | 'wrong';
export interface Option { key: string; text: string; image?: string; audio?: string }
export interface Visual { item?: string; emoji?: string; count: number; label?: string }
export interface Question {
  key: string; id: string; status: Status; subject: string; grade: GradeKey; gradeNum: number;
  textbook?: string; textbook_note?: string; unit?: string; volume: string; usage?: 'boss';
  type: QType; question: string; question_image?: string; question_audio?: string; tts_text?: string;
  options: Option[]; answer: string[]; template?: string; visual?: Visual; tolerance?: number; explanation: string; difficulty: number;
  tags: string[]; knowledge_point?: string; time?: number; source?: string; review_note?: string;
  input_type?: 'numeric' | 'text'; term?: 1 | 2; order: number;
}
export interface BankIssue { row: number; id: string; errors: string[] }
export interface Bank {
  name: string; version?: string; grade?: GradeKey; all: Question[]; bad: BankIssue[]; warnings: BankIssue[];
  counts: { playable: number; pendingParent: number; pending: number; disabled: number; total: number };
}

export const STATUSES: Status[] = ['待审核', 'AI初审通过', '需家长确认', '已通过', '停用'];
export const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const NO_VOLUME = '（未标册别）';
export const GRADE_LABEL: Record<string, string> = { K1: '幼儿园小班', K2: '幼儿园中班', K3: '幼儿园大班', 1: '一年级', 2: '二年级', 3: '三年级', 4: '四年级', 5: '五年级', 6: '六年级', 7: '初一', 8: '初二', 9: '初三', 10: '高一', 11: '高二', 12: '高三' };
export const EDIT_FIELDS = ['status', 'subject', 'textbook', 'unit', 'volume', 'type', 'question', 'question_image', 'question_audio', 'tts_text', 'options', 'answer', 'tolerance', 'explanation', 'difficulty', 'tags', 'knowledge_point', 'time', 'source', 'usage', 'template', 'visual', 'input_type', 'term'] as const;
export const EXPORT_DROP = ['key', 'gradeNum', 'order', 'textbook_note', 'review_note', 'change_tag'] as const;
type EditField = typeof EDIT_FIELDS[number];

const STATUS_SET = new Set<string>(STATUSES);
const NUM_GRADE: readonly GradeKey[] = ['K1', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const VALID_GRADES = new Set<string>(['K1', 'K2', 'K3', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
const READY_T = new Set<unknown>([true, 'true', '是', 'TRUE', 1, '1']), READY_F = new Set<unknown>([false, 'false', '否', 'FALSE', 0, '0']);
const GRADE_CN: Record<string, GradeKey> = { 初一: '7', 初二: '8', 初三: '9', 高一: '10', 高二: '11', 高三: '12' };
const SUP_MAP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };
const DASH_RE = /[‐‑‒–—−]/g, SPACE_RE = /\s+/g, HAN = /[\u3400-\u9fff\uf900-\ufaff]/;
const MIXED_RE = /^([+-]?)(\d+)\s*(?:又| )\s*(\d+)\s*\/\s*(\d+)$/, PCT_RE = /^[+-]?(\d+\.?\d*|\.\d+)%$/, FRAC_RE = /^[+-]?\d+(\.\d+)?\/[+-]?\d+(\.\d+)?$/, NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const EXP_VER_RE = /[（(]?\s*(?:📘\s*)?(?:统编版|人教版|译林版|苏教版|鲁教版|北师大版)\d{0,4}\s*[:：][^。\n]*?(?:本题库[^。\n]*|默认[^。\n]*)[。]?[)）]?/g;
const SIDE_EMO = '\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic}|\\p{Emoji_Modifier})*';
const SIDE_RE = new RegExp(`^左边((?:${SIDE_EMO})+)[，,]\\s*右边((?:${SIDE_EMO})+)[，,]\\s*(.+)$`, 'u'), SIDE_ITEM_RE = new RegExp(SIDE_EMO, 'gu');
const fastTrim = (s: string) => s.length && (s.charCodeAt(0) <= 32 || s.charCodeAt(s.length - 1) <= 32) ? s.trim() : s;

const fnv36 = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); };
const nil = (v: unknown) => v === '' || v == null || (Array.isArray(v) && !v.length) ? null : v;

export function parseVisual(v: unknown): Visual | undefined {
  let o: any = v;
  if (typeof v === 'string') { if (!v.trim()) return undefined; try { o = JSON.parse(v); } catch { return undefined; } }
  return o && typeof o === 'object' && Number(o.count) > 0 ? { item: o.item || undefined, emoji: o.emoji || o.item || undefined, count: Number(o.count), label: o.label || undefined } : undefined;
}
export function parseTerm(v: unknown): 1 | 2 | undefined {
  if (v == null || v === '') return undefined;
  if (v === 1 || v === '1') return 1;
  if (v === 2 || v === '2') return 2;
  const t = String(v).trim();
  return /^(1|上|上学期|上册)$/.test(t) ? 1 : /^(2|下|下学期|下册)$/.test(t) ? 2 : undefined;
}

export function qRev(q: Pick<Question, 'type' | 'question' | 'options' | 'answer'> & { tolerance?: number; question_image?: string }): string {
  const n = q.options.length, opts = new Array(n);
  for (let i = 0; i < n; i++) opts[i] = [q.options[i].text, q.options[i].image ?? ''];
  return fnv36(JSON.stringify([q.type, q.question, q.question_image ?? '', opts, q.answer, q.tolerance ?? null]));
}
export function editRev(q: Question, fields: readonly EditField[] = EDIT_FIELDS, optCols = { img: true, aud: true }): string {
  const n = q.options.length, opts = new Array(n);
  for (let i = 0; i < n; i++) { const x = q.options[i]; opts[i] = [x.text, optCols.img ? (x.image ?? '') : '', optCols.aud ? (x.audio ?? '') : '']; }
  const arr = fields === EDIT_FIELDS
    ? [nil(q.status), nil(q.subject), nil(q.textbook), nil(q.unit), nil(q.volume), nil(q.type), nil(q.question), nil(q.question_image), nil(q.question_audio), nil(q.tts_text),
      opts, nil(q.answer), nil(q.tolerance), nil(q.explanation), nil(q.difficulty), nil(q.tags), nil(q.knowledge_point), nil(q.time), nil(q.source), nil(q.usage), nil(q.template), nil(q.visual), nil(q.input_type), nil(q.term)]
    : fields.map(k => k === 'options' ? opts : nil((q as unknown as Record<string, unknown>)[k]));
  const s = JSON.stringify(arr);
  return fnv36(s) + ':' + s.length.toString(36);
}
export function rawFields(raw: unknown): readonly EditField[] {
  if (!raw || typeof raw !== 'object') return EDIT_FIELDS;
  const r = raw as Record<string, unknown>;
  return EDIT_FIELDS.filter(k => k in r || (k === 'tags' && 'tag' in r) || (k === 'term' && ('term' in r || 'semester' in r)) || (k === 'options' && KEYS.some(x => x in r)));
}
export const sameAsBuiltin = (builtin: Question, imported: Question, raw?: unknown) => {
  const f = rawFields(raw);
  if (!raw || typeof raw !== 'object') return editRev(builtin, f) === editRev(imported, f);
  const r = raw as Record<string, unknown>;
  const optCols = Array.isArray(r.options)
    ? { img: r.options.some((o: unknown) => !!o && typeof o === 'object' && 'image' in o), aud: r.options.some((o: unknown) => !!o && typeof o === 'object' && 'audio' in o) }
    : { img: KEYS.some(L => (L + '_image') in r), aud: KEYS.some(L => (L + '_audio') in r) };
  return editRev(builtin, f, optCols) === editRev(imported, f, optCols);
};

export function parseGradeKey(g: unknown): GradeKey | null {
  if (typeof g === 'number') return g >= 0 && g <= 12 && (g | 0) === g ? NUM_GRADE[g] : null;
  if (typeof g === 'string' && VALID_GRADES.has(g)) return g as GradeKey;
  if (g == null || g === '') return null;
  const s = String(g).trim().toUpperCase();
  if (VALID_GRADES.has(s)) return s as GradeKey;
  const n = Number(s);
  return s !== '' && Number.isInteger(n) && n >= 0 && n <= 12 ? NUM_GRADE[n] : null;
}
export const gradeNumOf = (g: GradeKey) => g.charCodeAt(0) === 75 ? 0 : Number(g);
export const parseGrade = (g: unknown): number | null => { const k = parseGradeKey(g); return k === null ? null : gradeNumOf(k); };
export const isPlayableStatus = (s: Status) => s === '已通过' || s === 'AI初审通过';
export const canPlay = (s: Status, includePending: boolean) => isPlayableStatus(s) || (includePending && (s === '待审核' || s === '需家长确认'));
const resolveGrade = (g: unknown, ctx?: GradeKey) => typeof g === 'string' && g === ctx ? ctx : parseGradeKey(g == null || g === '' || (typeof g === 'string' && !g.trim()) ? ctx : g);

export function gameReadyMismatch(q: any): string | null {
  const gr = q.game_ready; if (gr === undefined || gr === '' || gr === null) return null;
  const st = q.status || '待审核';
  if (gr === true && (st === '已通过' || st === 'AI初审通过')) return null;
  const derived = isPlayableStatus(st);
  const given = gr === true ? true : gr === false ? false : READY_T.has(gr) ? true : READY_F.has(gr) ? false : null;
  return given === null ? `game_ready 值无法识别：${gr}（已按 status 重新计算）` : given !== derived ? `game_ready=${gr} 与 status=${st} 不一致，已按 status 重新计算为 ${derived ? '是' : '否'}` : null;
}

/* Unified single-pass parser: mode 0=validate, 1=validate+build (loadBank), 2=normalize */
function parseQ(q: any, order: number, g: GradeKey | null, key: string, mode: 0 | 1 | 2, dup = false): Question | string[] | null {
  const val = mode !== 2, build = mode !== 0;
  if (!q || typeof q !== 'object') return ['不是对象'];
  let e: string[] | null = null; const push = (m: string) => { (e ??= []).push(m); };
  const qs = typeof q.question === 'string' ? q.question : q.question == null ? '' : String(q.question);
  const subj = typeof q.subject === 'string' ? fastTrim(q.subject) : String(q.subject ?? '').trim();
  const qt = q.type;
  if (val) {
    if (!q.id) push('缺少 id');
    if (!fastTrim(qs) && !q.question_image) push('题干为空');
    if (qs.length > STEM_MAX) push(`题干太长（${qs.length} 字，最多 ${STEM_MAX} 字）`);
    if (g === null) push(`grade 非法（应为 K1-K3 或 1-12）: ${q.grade}`);
    if (!subj) push('缺少 subject');
    const st = q.status;
    if (st !== '已通过' && st !== 'AI初审通过' && st !== undefined && st !== '' && !STATUS_SET.has(st)) push(`status 非法: ${st}`);
    if (qt !== '选择' && qt !== '填空' && qt !== '判断' && qt !== '多选') push(`未知题型: ${qt}`);
  }
  const ans = q.answer; let answer: string[] = [];
  if (val && ans == null) push('答案为空');
  else if (qt === '填空') {
    if (Array.isArray(ans) && ans.length === 1 && typeof ans[0] === 'string' && ans[0].length && ans[0].charCodeAt(0) > 32 && ans[0].charCodeAt(ans[0].length - 1) > 32) answer = [ans[0]];
    else { answer = (Array.isArray(ans) ? ans : String(ans).split('|')).map((s: any) => typeof s === 'string' ? fastTrim(s) : String(s).trim()).filter(Boolean); if (val && !answer.length) push('答案为空'); }
  } else if (qt === '判断') {
    const a0 = Array.isArray(ans) ? String(ans[0] ?? '') : String(ans);
    if (val) { if (!fastTrim(a0)) push('答案为空'); if (a0 !== '对' && a0 !== '错') push('判断题答案须为 对/错'); }
    answer = [a0];
  } else if (typeof ans === 'string' && ans.length === 1 && ans.charCodeAt(0) >= 65 && ans.charCodeAt(0) <= 90) {
    answer = [ans];
  } else {
    if (val && (Array.isArray(ans) ? !ans.length || ans.every((a: any) => !String(a).trim()) : !fastTrim(String(ans)))) push('答案为空');
    const rawL = (Array.isArray(ans) ? ans.join('') : String(ans)).toUpperCase().replace(/[^A-Z]/g, '');
    answer = qt === '多选' || !val ? [...new Set(rawL)] : rawL.split('');
  }
  const hasRawOpts = Array.isArray(q.options);
  if (val && q.options != null && !hasRawOpts) push('options 必须是数组');
  const rawOpts: any[] = hasRawOpts ? q.options : [], optLen = rawOpts.length;
  const options: Option[] = build && optLen ? new Array(optLen) : [];
  let emptyOpt = false, longOpt = false;
  const isChoice = qt === '选择' || qt === '多选';
  for (let i = 0; i < optLen; i++) {
    const o = rawOpts[i], t = o && typeof o.text === 'string' ? o.text : o?.text == null ? '' : String(o.text);
    if (val && isChoice) { if (!fastTrim(t) && !o?.image) emptyOpt = true; if (t.length > OPTION_MAX) longOpt = true; }
    if (build) options[i] = { key: KEYS[i], text: t, image: (o && o.image) || '', audio: (o && o.audio) || '' };
  }
  const d = q.difficulty, tolRaw = q.tolerance, hasTol = tolRaw !== undefined && tolRaw !== '' && tolRaw !== null, tol = hasTol ? Number(tolRaw) : undefined;
  if (val) {
    if (isChoice) {
      if (optLen < 2) push('选项少于 2 个');
      if (optLen > 6) push('选项多于 6 个');
      if (emptyOpt) push('有空选项');
      if (longOpt) push(`选项太长（最多 ${OPTION_MAX} 字）`);
      for (let i = 0; i < answer.length; i++) { const c = answer[i].charCodeAt(0) - 65; if (c < 0 || c >= optLen) { push(`answer 为 ${ans}，但只有 ${optLen} 个选项`); break; } }
      if (qt === '选择' && answer.length !== 1) push('单选题答案应为 1 个字母');
      if (qt === '多选' && answer.length < 2) push('多选题答案应至少 2 个字母');
      if (g && g.charCodeAt(0) === 75 && optLen > 3) push('幼儿园题最多 3 个选项');
    }
    if (d !== undefined && d !== '' && d !== null) { const dn = typeof d === 'number' ? d : Number(d); if (!Number.isInteger(dn) || dn < 1 || dn > 5) push('difficulty 应为 1-5'); }
    if (hasTol && (!Number.isFinite(tol!) || tol! < 0)) push('tolerance 应为非负数');
    if (q.status === '需家长确认' && !String(q.review_note ?? '').trim()) push('需家长确认 必须写 review_note');
    if (dup) push('id 重复');
    if (e || !build) return e;
  }
  const t = q.time == null ? NaN : Number(q.time), vol = typeof q.volume === 'string' ? fastTrim(q.volume) : q.volume == null ? '' : String(q.volume).trim();
  const term = q.term != null || q.semester != null ? (parseTerm(q.term) ?? parseTerm(q.semester)) : undefined;
  return {
    key, id: typeof q.id === 'string' ? q.id : String(q.id), status: (q.status || '待审核') as Status, subject: subj,
    grade: g!, gradeNum: gradeNumOf(g!), textbook: q.textbook || undefined, textbook_note: q.textbook_note || undefined,
    unit: q.unit || undefined, volume: vol || NO_VOLUME, usage: q.usage === 'boss' ? 'boss' : undefined, type: qt, question: qs,
    question_image: q.question_image || undefined, question_audio: q.question_audio || undefined, tts_text: q.tts_text ?? undefined,
    options, answer, template: q.template ? String(q.template) : undefined, visual: q.visual ? parseVisual(q.visual) : undefined,
    tolerance: tol, explanation: cleanExplanation(q.explanation ?? ''), difficulty: Number(d) || 2,
    tags: Array.isArray(q.tags) ? q.tags : (q.tags ?? q.tag ? String(q.tags ?? q.tag).split('|').map(s => s.trim()).filter(Boolean) : []),
    knowledge_point: q.knowledge_point || undefined, time: Number.isFinite(t) && t > 0 ? t : undefined,
    source: q.source, review_note: q.review_note || undefined,
    input_type: qt === '填空' && (q.input_type === 'numeric' || q.input_type === 'text') ? q.input_type : undefined, term, order,
  };
}
export const validateQuestion = (q: any, ctxGrade?: GradeKey): string[] =>
  (parseQ(q, 0, q && typeof q === 'object' ? resolveGrade(q.grade, ctxGrade) : null, '', 0) as string[] | null) ?? [];
export function normalize(q: any, order = 0, ctxGrade?: GradeKey): Question {
  const g = resolveGrade(q.grade, ctxGrade)!;
  return parseQ(q, order, g, `${g}:${q.id}`, 2) as Question;
}

export function gradeFromFileName(name: string): GradeKey | null {
  if (/幼儿园小班|_K1\b|K1\./i.test(name)) return 'K1';
  if (/幼儿园中班|_K2/i.test(name)) return 'K2';
  if (/幼儿园大班|_K3/i.test(name)) return 'K3';
  const m = name.match(/(\d{1,2})年级/) ?? name.match(/bank_(\d{1,2})\./);
  if (m) return parseGradeKey(m[1]);
  for (const k in GRADE_CN) if (name.includes(k)) return GRADE_CN[k];
  return null;
}
function bumpStatus(c: Bank['counts'], s: Status) {
  if (s === '已通过' || s === 'AI初审通过') c.playable++; else if (s === '需家长确认') c.pendingParent++; else if (s === '停用') c.disabled++; else c.pending++;
}
export function countStatuses(qs: { status: Status }[]) {
  const c = { playable: 0, pendingParent: 0, pending: 0, disabled: 0, total: qs.length };
  for (let i = 0; i < qs.length; i++) bumpStatus(c, qs[i].status);
  return c;
}
export function loadBank(raw: any, fileName = ''): Bank {
  const list: any[] = Array.isArray(raw) ? raw : raw?.questions ?? [];
  const ctx = parseGradeKey(raw?.grade) ?? gradeFromFileName(fileName) ?? undefined;
  const ctxNum = ctx && ctx.charCodeAt(0) !== 75 ? Number(ctx) : -1;
  const all: Question[] = [], bad: BankIssue[] = [], warnings: BankIssue[] = [], seenCtx = new Set<string>();
  let seenOther: Set<string> | null = null;
  const counts = { playable: 0, pendingParent: 0, pending: 0, disabled: 0, total: 0 };
  for (let i = 0; i < list.length; i++) {
    const q = list[i], isObj = q && typeof q === 'object';
    const g = !isObj ? null : (ctx && (q.grade === ctxNum || q.grade === ctx) ? ctx : resolveGrade(q.grade, ctx));
    const id = isObj ? q.id : undefined, key = `${g}:${id}`;
    let dup = false;
    if (ctx && g === ctx && typeof id === 'string') { dup = !!id && seenCtx.has(id); seenCtx.add(id); }
    else { seenOther ??= new Set(); dup = !!id && seenOther.has(key); seenOther.add(key); }
    if (ctx && g && g !== ctx) warnings.push({ row: i + 1, id, errors: [`题目 grade=${q.grade} 与文件年级 ${ctx} 不同，以题目字段为准`] });
    if (isObj) {
      if (q.game_ready !== undefined) { const mm = gameReadyMismatch(q); if (mm) warnings.push({ row: i + 1, id, errors: [mm] }); }
      if (q.usage != null && q.usage !== '' && q.usage !== 'normal' && q.usage !== 'boss') {
        warnings.push({ row: i + 1, id, errors: [`usage=${String(q.usage)} 不认识，按 normal 处理`] });
        console.warn('[题库] usage 不认识，按 normal 处理', id, q.usage);
      }
    }
    const r = parseQ(q, i, g, key, 1, dup);
    if (Array.isArray(r)) bad.push({ row: i + 1, id: id ?? '?', errors: r });
    else if (r) { all.push(r); counts.total++; bumpStatus(counts, r.status); }
  }
  return { name: raw?.bank_name ?? fileName, version: raw?.version == null ? undefined : String(raw.version), grade: ctx, all, bad, warnings, counts };
}
export const playable = (qs: Question[], includePending: boolean) => qs.filter(q => canPlay(q.status, includePending));
export const choicesOf = (q: Question): Option[] => q.type === '判断' ? [{ key: '对', text: '✔ 对' }, { key: '错', text: '✘ 错' }] : q.options;

export function normNumText(s: string): string {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) {
    let t = '';
    for (let j = 0; j < s.length; j++) { const c = s.charCodeAt(j); t += c >= 0xFF01 && c <= 0xFF5E ? String.fromCharCode(c - 0xFEE0) : c === 0x3000 || c === 0x00A0 ? ' ' : s[j]; }
    return t.trim().replace(DASH_RE, '-').replace(SPACE_RE, ' ');
  }
  const f = fastTrim(s);
  return f.includes('  ') ? f.replace(SPACE_RE, ' ') : f;
}
export const normSciBody = (t: string) => t.replace(/\s*([×^/%])\s*/g, '$1')
  .replace(/×10\s*([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e: string) => 'e' + [...e].map(c => SUP_MAP[c] ?? c).join(''))
  .replace(/×10\^([+-]?\d+)/g, 'e$1');
export function parseNum(s: string): number | null {
  const fin = (v: number) => Number.isFinite(v) ? v : null, raw = normNumText(s);
  if (raw.includes('/')) { const m = raw.match(MIXED_RE); if (m) { const d = Number(m[4]); return d === 0 ? null : fin((m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3]) / d)); } }
  const t = raw.includes('×') || raw.includes(' ') ? normSciBody(raw) : raw;
  if (PCT_RE.test(t)) return fin(Number(t.slice(0, -1)) / 100);
  if (FRAC_RE.test(t)) { const i = t.indexOf('/'), b = Number(t.slice(i + 1)); return b === 0 ? null : fin(Number(t.slice(0, i)) / b); }
  return NUM_RE.test(t) ? fin(Number(t)) : null;
}
function norm(s0: string): string {
  let ascii = true;
  for (let i = 0; i < s0.length; i++) { const c = s0.charCodeAt(i); if (c > 0x7f || c === 96) { ascii = false; break; } }
  if (ascii) return s0.trim().replace(SPACE_RE, ' ').toLowerCase().replace(/[!?;,]+$/, '').trim();
  let s = s0.normalize('NFKC').replace(/[’‘ʼ′`]/g, "'").replace(DASH_RE, '-').trim().replace(SPACE_RE, ' ').replace(/，/g, ',').replace(/[“”]/g, '"').toLowerCase();
  if (HAN.test(s)) s = s.replace(SPACE_RE, '').replace(/\.+$/, '');
  return s.replace(/[。．！？；!?;,、]+$/, '').trim();
}
export function judge(q: Question, input: string | string[]): Grade {
  if (q.type === '多选') {
    const arr = Array.isArray(input) ? input : input.split(''), sel = new Set<string>();
    for (let i = 0; i < arr.length; i++) sel.add(String(arr[i]).toUpperCase());
    if (!sel.size) return 'wrong';
    for (const k of sel) if (!q.answer.includes(k)) return 'wrong';
    return sel.size === q.answer.length ? 'full' : 'partial';
  }
  const v = Array.isArray(input) ? input.join('') : input;
  if (q.type !== '填空') { const a0 = q.answer[0]; return v === a0 || v.toUpperCase() === a0.toUpperCase() ? 'full' : 'wrong'; }
  const nv = norm(v);
  for (let i = 0; i < q.answer.length; i++) if (norm(q.answer[i]) === nv) return 'full';
  const n = parseNum(v); if (n === null) return 'wrong';
  const tol = q.tolerance ?? 0;
  for (let i = 0; i < q.answer.length; i++) { const m = parseNum(q.answer[i]); if (m !== null && Math.abs(m - n) <= tol + 1e-9 * Math.max(Math.abs(m), tol)) return 'full'; }
  return 'wrong';
}
export const isCorrect = (q: Question, input: string | string[]) => judge(q, input) === 'full';
export const correctText = (q: Question) => q.type === '选择' || q.type === '多选' ? q.answer.map(k => `${k}. ${q.options.find(o => o.key === k)?.text ?? ''}`).join('；') : q.answer[0];
export function ttsText(q: Pick<Question, 'tts_text' | 'question'>): string | null {
  if (q.tts_text === '-') return null;
  if (q.tts_text?.trim()) return q.tts_text;
  if (q.question.includes('$')) { const t = q.question.replace(/\\\$/g, '美元').replace(/\$\$[\s\S]*?\$\$/g, '').replace(/\$[^$]*\$/g, '').trim(); return t.length >= 4 ? t : null; }
  return q.question;
}
export function shuffle<T>(a: T[], rnd = Math.random): T[] {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
export function sideGroups(q: Pick<Question, 'question' | 'type' | 'options'>): { left: string[]; right: string[]; ask: string } | null {
  if (q.type !== '选择' || q.options.length !== 2 || q.options[0].image || q.options[1].image) return null;
  const a = q.options[0].text.trim(), b = q.options[1].text.trim();
  if (!((a === '左边' && b === '右边') || (a === '右边' && b === '左边'))) return null;
  const m = q.question.match(SIDE_RE);
  return m ? { left: m[1].match(SIDE_ITEM_RE) ?? [], right: m[2].match(SIDE_ITEM_RE) ?? [], ask: m[3].trim() } : null;
}
export function kinderChoices(q: Question, rnd = Math.random): Option[] {
  const all = choicesOf(q);
  if (sideGroups(q)) return [...all].sort((a, b) => (a.text.trim() === '左边' ? 0 : 1) - (b.text.trim() === '左边' ? 0 : 1));
  if (all.length <= 3) return all;
  const right = all.filter(c => q.answer.includes(c.key));
  return shuffle([...right, ...shuffle(all.filter(c => !right.includes(c)), rnd).slice(0, 3 - right.length)], rnd);
}
export function exportQuestion(q: Question) {
  const o: Record<string, unknown> = { ...q };
  for (const k of EXPORT_DROP) delete o[k];
  return { ...o, options: q.options.map(x => ({ text: x.text, image: x.image, audio: x.audio })), answer: q.type === '填空' ? q.answer : q.answer.join('') };
}
export function cleanExplanation(e: string): string {
  const s = typeof e === 'string' ? e : String(e);
  if (!s) return '';
  if (s.indexOf('版') < 0 && s.indexOf('📘') < 0) return fastTrim(s);
  return s.split(/\n+/).filter(l => !/^\s*📘/.test(l)).join('\n').replace(EXP_VER_RE, '').replace(/📘[^\n]*/g, '').trim();
}
export const isBossOnly = (q: { usage?: string }) => q.usage === 'boss';
