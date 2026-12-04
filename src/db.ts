import { db, safe, safeW, STORES, STORAGE_ERROR, getKV, getKVStrict, setKV, lsSet, isObj } from './dbCore';
export { STORES, STORAGE_ERROR, getKV, getKVStrict, setKV };
import { dayStr, type WrongEntry } from './game/wrongbook';
import { findVault, findRec, writeRec, writeLocal, writeCache, readLocal, normCode } from './game/pinVault';
import { backupVault, mergePin } from './game/backupPin';
import { sanitizeData, cleanClock } from './game/sanitize';
import { verifyPin, freshLocks, LOCK_KEYS_ALL, loadLock, lockLeft, LK_IMPORT, PIN_MARK } from './game/pin';
import { beginRestoring, setRestoring } from './runtimeFlags';
import { mergeBackup, type MergeIn, type MergeSummary } from './game/merge';
export interface AnswerRecord { profileId: string; questionId: string; correct: boolean; at: number; subject?: string }
export type Rollup = Record<string, Record<string, { n: number; ok: number }>>;
export const ANSWER_CAP = 5000, RETAIN_DAYS = 180;
const dR = <T,>(f: (d: any) => Promise<T>, df: T) => safe<T>(() => db().then(f), df), dW = (f: (d: any) => Promise<unknown>) => safeW(() => db().then(f));
const byProf = <T,>(s: 'answers' | 'wrong', pid: string) => dR<T[]>(d => d.getAllFromIndex(s, 'byProfile', pid), []), txW = (stores: string | readonly string[], fn: (tx: any) => Promise<unknown> | void) => dW(async d => { const tx = d.transaction(stores, 'readwrite'); await fn(tx); await tx.done; });
export const recordAnswer = (r: AnswerRecord) => dW(d => d.add('answers', r)), answersOf = (pid: string) => byProf<AnswerRecord>('answers', pid), wrongOf = (pid: string) => byProf<WrongEntry>('wrong', pid);
export const putWrong = (e: WrongEntry) => dW(d => d.put('wrong', e)), delWrong = (id: string) => dR(d => d.delete('wrong', id), undefined), importedQuestions = () => dR<any[]>(d => d.getAll('bank'), []);
export const clearImported = () => dW(d => d.clear('bank')), rollupOf = (pid: string) => getKV<Rollup>('rollup:' + pid).then(v => v ?? {}), putImported = (qs: any[]) => txW('bank', tx => { for (const q of qs) void tx.store.put(q); });
export const monthOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const pickOld = (recs: AnswerRecord[], now: number, cap = ANSWER_CAP) => { const cut = now - RETAIN_DAYS * 864e5, ex = recs.length - cap; return recs.map((_, i) => i).sort((a, b) => recs[a].at - recs[b].at).filter((i, k) => recs[i].at < cut || k < ex); };
export const rollupAdd = (r0: Rollup, recs: AnswerRecord[], subjectOf: (r: AnswerRecord) => string): Rollup => {
  const r: Rollup = {}; for (const m in r0) { r[m] = {}; for (const s in r0[m]) r[m][s] = { ...r0[m][s] }; }
  for (const a of recs) { const e = ((r[monthOf(a.at)] ??= {})[a.subject ?? subjectOf(a)] ??= { n: 0, ok: 0 }); e.n++; if (a.correct) e.ok++; } return r; };
export const compactAnswers = (pid: string, subjectOf: (r: AnswerRecord) => string, now = Date.now()) => dR<number>(async d => {
  const tx = d.transaction(['answers', 'kv'], 'readwrite'), st = tx.objectStore('answers'), idx = st.index('byProfile'), [keys, vals] = await Promise.all([idx.getAllKeys(pid), idx.getAll(pid)]), pick = pickOld(vals, now);
  if (!pick.length) { await tx.done; return 0; }
  const prev = ((await tx.objectStore('kv').get('rollup:' + pid)) as Rollup | undefined) ?? {};
  void tx.objectStore('kv').put(rollupAdd(prev, pick.map(i => vals[i]), subjectOf), 'rollup:' + pid); for (const i of pick) void st.delete(keys[i]); await tx.done; return pick.length; }, 0);
export const deleteProfileData = (pid: string, kvKeys: string[]) => txW(['kv', 'wrong', 'answers'], async tx => {
  for (const k of kvKeys) void tx.objectStore('kv').delete(k);
  for (const s of ['wrong', 'answers'] as const) { const st = tx.objectStore(s); for (const k of await st.index('byProfile').getAllKeys(pid)) void st.delete(k); } });
async function readAllRaw(): Promise<MergeIn> {
  const tx = (await db()).transaction([...STORES], 'readonly'), [k, a, w, b] = STORES.map(s => tx.objectStore(s)), [ak, av, kk, kvv, wrong, bank] = await Promise.all([a.getAllKeys(), a.getAll(), k.getAllKeys(), k.getAll(), w.getAll(), b.getAll()]); await tx.done;
  return { kv: kk.map((x, i) => [String(x), kvv[i]]), answers: ak.map((x, i) => [x, av[i]]) as MergeIn['answers'], wrong, bank }; }
async function writeStores(data: Record<string, unknown[]>) {
  const tx = (await db()).transaction([...STORES], 'readwrite');
  for (const s of STORES) {
    const st = tx.objectStore(s), rows = data[s] ?? []; await st.clear();
    if (s === 'kv') for (const [k, v] of rows as [string, unknown][]) void st.put(v, k);
    else if (s === 'answers') for (const [, v] of rows as [unknown, unknown][]) void st.add(v);
    else for (const r of rows) void st.put(r); } await tx.done; }
const buildExport = async (stores: object) => {
  const pin = await currentPin(), rec = pin.vault?.recHash ?? await findRec(undefined, [], getKV);
  return { app: 'zhishi-yongzhe', format: 1, exportedAt: new Date().toISOString(), ...(pin.vault && { pin: { ...pin.vault, ...(rec && { recHash: rec }) } }), ...(rec && { rec }), stores }; };
export const exportAll = async () => buildExport(await readAllRaw());
const readPinCtx = async () => { const [st, ps] = await Promise.all([getKV<any>('settings'), getKV<any[]>('profiles')]), list = Array.isArray(ps) ? ps : []; return { st, list, vault: await findVault(isObj(st) ? st : undefined, list) }; };
export const currentPin = async () => { const { st, vault } = await readPinCtx(); return { vault, pinReset: st?.pinReset, pinResetDoneAt: st?.pinResetDoneAt }; };
export async function checkPinSaved(pin: string, tries = 10, gap = 150): Promise<{ ok: boolean; bad: string[] }> {
  let bad: string[] = [];
  for (let i = 0; i < tries; i++) {
    bad = []; if (__TEST_HOOKS__ && typeof window !== 'undefined' && (window as any).__zyTestPinSaveFail) bad.push('test');
    const { st, list, vault } = await readPinCtx(), loc = readLocal();
    for (const [tag, h, req] of [['settings', st?.pinHash, true], ['local', loc?.pinHash, !!loc], ['vault', vault?.pinHash, true]] as const) if (req && !(await verifyPin(pin, h))) bad.push(tag);
    for (const p of list) if (p?.pinVault?.pinHash && !(await verifyPin(pin, p.pinVault.pinHash))) { bad.push('profile'); break; }
    if (!bad.length) return { ok: true, bad }; if (i < tries - 1) await new Promise(r => setTimeout(r, gap)); }
  return { ok: false, bad }; }
export class NeedPinError extends Error { constructor(m = '要先输入当前的家长密码才能恢复') { super(m); } }
export class BackupSecretError extends Error { constructor() { super('备份时的家长密码 / 恢复码不对，没有恢复'); } }
type CleanStores = { kv: [string, unknown][]; answers: [unknown, unknown][]; wrong: unknown[]; bank: unknown[] };
const isStr = (x: unknown) => typeof x === 'string';
export function validateBackup(data: any): { clean: CleanStores; preview: { exportedAt?: string; profiles: number; kv: number; answers: number; wrong: number; bank: number; skipped: number } } {
  if (!isObj(data) || data.app !== 'zhishi-yongzhe' || !isObj(data.stores)) throw new Error('这个文件不是知识勇者的备份，或已损坏');
  if (data.format !== undefined && data.format !== 1) throw new Error(`备份格式版本 ${data.format} 不支持，请更新 App 后再恢复`);
  let skipped = 0, prof: unknown;
  const pick = <T,>(src: unknown, ok: (x: any) => boolean) => { const out: T[] = []; if (Array.isArray(src)) for (let i = 0; i < src.length; i++) if (ok(src[i])) out.push(src[i]); else skipped++; return out; };
  const kv = pick<[string, unknown]>(data.stores.kv, r => { const ok = Array.isArray(r) && r.length === 2 && isStr(r[0]); if (ok && r[0] === 'profiles' && prof === undefined) prof = r[1]; return ok; });
  const answers = pick<[unknown, unknown]>(data.stores.answers, r => { const v = Array.isArray(r) ? r[1] : null; return !!v && isStr(v.profileId) && isStr(v.questionId); });
  const wrong = pick<unknown>(data.stores.wrong, v => !!v && isStr(v.id) && isStr(v.profileId) && isStr(v.qkey)), bank = pick<unknown>(data.stores.bank, v => !!v && isStr(v.key) && isStr(v.question));
  if (prof !== undefined && !Array.isArray(prof)) throw new Error('备份里的孩子档案已损坏，不能恢复');
  return { clean: { kv, answers, wrong, bank }, preview: { exportedAt: data.exportedAt as string | undefined, profiles: Array.isArray(prof) ? prof.length : 0, kv: kv.length, answers: answers.length, wrong: wrong.length, bank: bank.length, skipped } }; }
export async function backupSecretOk(data: any, secret: string): Promise<boolean> {
  const bv = backupVault(data, validateBackup(data).clean.kv); if (!bv || !secret) return false;
  const c = normCode(secret); return await verifyPin(secret, bv.pinHash) || (!!bv.recHash && c.length === 8 && await verifyPin(c, bv.recHash)); }
export let lastImportPath: 'backup' | 'current' = 'current';
const withRestore = async <T,>(fn: () => Promise<T>) => { beginRestoring(15e3); try { return await fn(); } catch (e) { setRestoring(false); throw e; } };
const putClock = (kv: [string, unknown][], c: unknown): [string, unknown][] => c ? [...kv.filter(([k]) => k !== 'clock'), ['clock', c]] : kv;
export async function importAll(data: any, o: { pin?: string; trusted?: boolean; backupSecret?: string } = {}) {
  const { clean } = validateBackup(data), trusted = !!o.trusted; let cur = await currentPin();
  const pinOk = !trusted && !!cur.vault && !!o.pin && await verifyPin(o.pin, cur.vault.pinHash); let viaBackup = !!o.backupSecret && !trusted, sec = o.backupSecret;
  if (!viaBackup && !trusted && cur.vault && o.pin && !pinOk && !lockLeft(await loadLock(LK_IMPORT)) && await backupSecretOk(data, o.pin)) { viaBackup = true; sec = o.pin; }
  lastImportPath = viaBackup ? 'backup' : 'current';
  if (viaBackup) { if (sec === o.backupSecret && (lockLeft(await loadLock(LK_IMPORT)) > 0 || !(await backupSecretOk(data, sec!)))) throw new BackupSecretError(); cur = { ...cur, vault: null, pinResetDoneAt: undefined }; }
  else if (cur.vault && !trusted && !pinOk) throw new NeedPinError(o.pin ? '家长密码不对，没有恢复' : undefined);
  const bv = backupVault(data, clean.kv);
  if (!trusted && bv) cur = { ...cur, vault: null, pinReset: undefined, pinResetDoneAt: undefined };
  if (trusted) cur = { vault: null, pinReset: (clean.kv.find(r => r[0] === 'settings')?.[1] as any)?.pinReset, pinResetDoneAt: undefined };
  const m = mergePin(clean.kv, cur, bv), kvm = new Map<string, unknown>(m.kv), rawAll = await readAllRaw(), sObj = kvm.get('settings'); let localClock: ReturnType<typeof cleanClock>;
  if (!trusted && bv && isObj(sObj)) kvm.set('settings', { ...sObj, restoredFromAt: data.exportedAt ?? 'unknown', restoredSeen: undefined });
  if (!trusted) {
    const td = dayStr(), curKv = new Map(rawAll.kv), ck = curKv.get('clock'), ts = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= Date.now() ? x : 0;
    for (const k of new Set([...kvm.keys(), ...curKv.keys()].filter(k => k.startsWith('usage:')))) { const b = { ...((kvm.get(k) as Record<string, unknown>) ?? {}) }, c = curKv.get(k) as Record<string, unknown> | undefined; if (c?.[td]) b[td] = c[td]; else delete b[td]; if (kvm.has(k) || c?.[td]) kvm.set(k, b); }
    localClock = curKv.has('clock') ? cleanClock(ck, Infinity) : undefined; if (curKv.has('clock')) kvm.set('clock', ck); else kvm.delete('clock');
    const t = Math.max(ts(curKv.get('lastBackupAt')), ts(kvm.get('lastBackupAt')), ts(Date.parse(isStr(data.exportedAt) ? data.exportedAt : '')));
    if (t > 0) kvm.set('lastBackupAt', t); kvm.delete('backupSnoozeUntil'); }
  clean.kv = [...kvm.entries()]; const sd = sanitizeData(clean), zeroLocks = !trusted ? freshLocks() : null;
  clean.kv = sd.kv; clean.answers = sd.answers; clean.wrong = sd.wrong;
  if (!trusted) clean.kv = putClock(clean.kv, localClock);
  if (zeroLocks) clean.kv = [...clean.kv.filter(([k]) => !LOCK_KEYS_ALL.includes(k)), ...Object.entries(zeroLocks)];
  return withRestore(async () => {
    const snapshot = await buildExport(rawAll); await writeStores(clean);
    if (zeroLocks) for (const [k, v] of Object.entries(zeroLocks)) lsSet(k, v);
    writeLocal(m.vault); await writeCache(m.vault); await writeRec(m.vault?.recHash ?? null, setKV);
    if (!m.vault && !clean.kv.some(([k]) => k === PIN_MARK)) lsSet(PIN_MARK, undefined); await setKV('snapshot:last', snapshot); return snapshot; }); }
const cleanIn = (x: any): MergeIn => sanitizeData(x) as MergeIn;
export const mergePreview = async (data: any, today: string): Promise<MergeSummary> => mergeBackup(await readAllRaw(), cleanIn(validateBackup(data).clean), today).summary;
export async function mergeAll(data: any, o: { pin: string; today: string }) {
  const { clean } = validateBackup(data), cur = await currentPin(); if (!cur.vault || !(await verifyPin(o.pin, cur.vault.pinHash))) throw new NeedPinError('合并要先输入现在的家长密码');
  return withRestore(async () => {
    const rawAll = await readAllRaw(), snapshot = await buildExport(rawAll), localClock = cleanClock(rawAll.kv.find(([k]) => k === 'clock')?.[1], Infinity);
    const { out: out0, summary } = mergeBackup(rawAll, cleanIn(clean), o.today);
    const pv = cur.vault!, rh = pv.recHash; out0.kv = out0.kv.map(([k, v]) => k === 'profiles' && Array.isArray(v) ? [k, v.map((p: any) => isObj(p) ? { ...p, pinVault: pv, ...(rh && { recHash: rh }) } : p)] : [k, v]);
    const out = cleanIn(out0); out.kv = putClock(out.kv, localClock); await writeStores(out as unknown as Record<string, unknown[]>); await setKV('snapshot:last', snapshot); return { snapshot, summary }; }); }
