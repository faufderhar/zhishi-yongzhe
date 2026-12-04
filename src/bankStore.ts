import { loadBank, normalize, validateQuestion, qRev, sameAsBuiltin, type Bank, type GradeKey, type Question } from './game/questions';
import { importedQuestions } from './db';
import { logErr } from './navLog';
import { computeVisibility, isHiddenBy, type Visibility, type HideRow } from './game/visibility';

declare const __BANK_VER__: string, __BANK_RELEASE__: string;
export const BANK_VER = typeof __BANK_VER__ === 'string' ? __BANK_VER__ : 'dev';
export const BANK_RELEASE = typeof __BANK_RELEASE__ === 'string' ? __BANK_RELEASE__ : 'dev';
export const BUILTIN_GRADES: GradeKey[] = ['K1', 'K2', 'K3', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
export interface SupRow { grade: string; id: string; subject: string; stem: string }
export interface BankState { vis?: Visibility; hidden?: HideRow[]; byKey: Map<string, Question>; byGrade?: Map<GradeKey, Question[]>; builtin: Record<string, Bank>; importedCount: number; importedInvalid: number; importedSuperseded?: number; importedSupersededList?: SupRow[] }
export interface BankFetchResult { builtin: Record<string, Bank>; stale: string[]; refetched: string[]; offline: string[] }
const NO_VIS: Visibility = { hiddenVol: new Set(), hiddenSubj: new Set(), rows: [] };
export const shortStem = (s: string, n = 24) => { const t = s.replace(/\$[^$]*\$/g, '…').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
export const emptyBankState = (): BankState => ({ byKey: new Map(), byGrade: new Map(), builtin: {}, importedCount: 0, importedInvalid: 0, hidden: [], vis: { hiddenVol: new Set(), hiddenSubj: new Set(), rows: [] } });

export function mergeImported(byKey: Map<string, Question>, imp: any[], vis: Visibility = NO_VIS) {
  let i = 0, bad = 0, superseded = 0, same = 0; const supList: SupRow[] = [];
  for (const raw of imp) {
    try {
      if (validateQuestion(raw, raw?.grade).length) { bad++; continue; }
      const q = normalize(raw, 100000 + i++); if (isHiddenBy(vis, q)) continue;
      const old = byKey.get(q.key);
      if (old) {
        if (sameAsBuiltin(old, q, raw)) { same++; continue; }
        if (raw.base_rev !== qRev(old)) { superseded++; supList.push({ grade: q.grade, id: q.id, subject: q.subject, stem: shortStem(q.question) }); continue; }
      }
      byKey.set(q.key, old ? { ...q, order: old.order } : q);
    } catch { bad++; }
  }
  return { bad, superseded, same, supList };
}
export async function fetchBuiltinBanks(o: { base: string; ver: string; release: string; grades?: GradeKey[]; fetchFn?: typeof fetch; onProgress?: (done: number, total: number) => void; now?: () => number; timeoutMs?: number; log?: (kind: string, msg: string) => void }): Promise<BankFetchResult> {
  const grades = o.grades ?? BUILTIN_GRADES, f = o.fetchFn ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), log = o.log ?? (() => {});
  const builtin: Record<string, Bank> = {}, raws: Record<string, any> = {}, offline: string[] = [], refetched: string[] = [];
  let done = 0;
  const get = async (url: string, init?: RequestInit, ms = 0) => {
    const ac = ms > 0 && typeof AbortController !== 'undefined' ? new AbortController() : undefined; let t: ReturnType<typeof setTimeout> | undefined;
    const job = f(url, ac ? { ...init, signal: ac.signal } : init).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    if (!ms) return job;
    try { return await Promise.race([job, new Promise((_, rej) => { t = setTimeout(() => { ac?.abort(); rej(new Error('timeout')); }, ms); })]); } finally { clearTimeout(t); }
  };
  await Promise.all(grades.map(async g => {
    const plain = `${o.base}banks/bank_${g}.json`, url = `${plain}?v=${o.ver}`;
    try { raws[g] = await get(url, undefined, o.timeoutMs); } catch (e) { try { raws[g] = await get(plain); offline.push(g); } catch { console.warn('题库加载失败', url, e); } }
    o.onProgress?.(++done, grades.length);
  }));
  const verOf = (raw: any) => raw && !Array.isArray(raw) && raw.version != null ? String(raw.version) : undefined;
  const stale = o.release === 'dev' ? [] : grades.filter(g => { const v = verOf(raws[g]); return v !== undefined && v !== o.release; });
  if (stale.length) {
    log('bank-stale', `题库缓存旧了：${stale.map(g => `${g}=${verOf(raws[g])}`).join(',')}，应为 ${o.release}；no-store 重拉`);
    console.warn('[zy] bank-stale', stale, o.release);
    const t = (o.now ?? Date.now)();
    await Promise.all(stale.map(async g => {
      try { const raw = await get(`${o.base}banks/bank_${g}.json?v=${o.ver}&r=${t}`, { cache: 'no-store' }, o.timeoutMs ? o.timeoutMs + 4000 : 0); if (verOf(raw) === o.release) { raws[g] = raw; refetched.push(g); } else log('bank-stale', `bank_${g} 重拉后仍是 ${verOf(raw)}`); }
      catch (e) { log('bank-stale', `bank_${g} 重拉失败（可能断网），先用旧的：${(e as Error)?.message ?? e}`); }
    }));
  }
  for (const g of grades) if (raws[g] !== undefined) { try { builtin[g] = loadBank(raws[g], `bank_${g}.json`); } catch (e) { console.warn('题库解析失败', g, e); } }
  return { builtin, stale, refetched: refetched.sort(), offline };
}
export async function loadBankGrades(grades: GradeKey[], prev?: BankState, opts?: { onProgress?: (done: number, total: number) => void; refreshImported?: boolean }): Promise<BankState> {
  const missing = grades.filter(g => !prev?.builtin[g]);
  if (!missing.length && prev && !opts?.refreshImported) { opts?.onProgress?.(grades.length, grades.length); return prev; }
  const prevB = prev?.builtin ?? {};
  const fetched = missing.length ? (await fetchBuiltinBanks({ base: import.meta.env.BASE_URL, ver: BANK_VER, release: BANK_RELEASE, grades: missing, onProgress: opts?.onProgress, log: logErr, timeoutMs: typeof navigator !== 'undefined' && navigator.serviceWorker?.controller ? 8000 : 0 })).builtin : {};
  if (!missing.length) opts?.onProgress?.(grades.length, grades.length);
  const builtin: Record<string, Bank> = {}, allBuiltin: Question[] = [], byKey = new Map<string, Question>(), byGrade = new Map<GradeKey, Question[]>();
  for (const g of BUILTIN_GRADES) { const b = prevB[g] ?? fetched[g]; if (b) { builtin[g] = b; for (const q of b.all) allBuiltin.push(q); } }
  const vis = computeVisibility(allBuiltin);
  for (const q of allBuiltin) if (!isHiddenBy(vis, q)) byKey.set(q.key, q);
  const imp = await importedQuestions(), { bad, superseded, supList } = mergeImported(byKey, imp, vis);
  for (const q of byKey.values()) { const a = byGrade.get(q.grade); if (a) a.push(q); else byGrade.set(q.grade, [q]); }
  return { byKey, byGrade, builtin, importedCount: imp.length - bad, importedInvalid: bad, importedSuperseded: superseded, importedSupersededList: supList, hidden: vis.rows, vis };
}
export const loadAllBanks = (onProgress?: (done: number, total: number) => void, prev?: BankState) => loadBankGrades(BUILTIN_GRADES, prev, { onProgress });
export const questionsOfGrade = (b: BankState, g: GradeKey) => b.byGrade?.get(g) ?? [...b.byKey.values()].filter(q => q.grade === g);
