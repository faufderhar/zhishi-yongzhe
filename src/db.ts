import { db, safe, safeW, STORES, STORAGE_ERROR, getKV, getKVStrict, setKV, lsSet } from './dbCore';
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
const byProf = <T,>(s: 'answers' | 'wrong', pid: string) => safe<T[]>(async () => (await db()).getAllFromIndex(s, 'byProfile', pid), []);
export const recordAnswer = (r: AnswerRecord) => safeW(async () => { await (await db()).add('answers', r); });
export const answersOf = (pid: string) => byProf<AnswerRecord>('answers', pid), wrongOf = (pid: string) => byProf<WrongEntry>('wrong', pid);
export const putWrong = (e: WrongEntry) => safeW(async () => { await (await db()).put('wrong', e); }), delWrong = (id: string) => safe(async () => { await (await db()).delete('wrong', id); }, undefined);
export const importedQuestions = () => safe<any[]>(async () => (await db()).getAll('bank'), []), clearImported = () => safeW(async () => { await (await db()).clear('bank'); });
export const putImported = (qs: any[]) => safeW(async () => { const tx = (await db()).transaction('bank', 'readwrite'); for (const q of qs) void tx.store.put(q); await tx.done; });
export const rollupOf = (pid: string) => safe<Rollup>(async () => ((await (await db()).get('kv', 'rollup:' + pid)) as Rollup | undefined) ?? {}, {});
export const monthOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const pickOld = (recs: AnswerRecord[], now: number, cap = ANSWER_CAP) => {
  const cut = now - RETAIN_DAYS * 864e5, excess = recs.length - cap;
  return recs.map((_, i) => i).sort((a, b) => recs[a].at - recs[b].at).filter((i, k) => recs[i].at < cut || k < excess);
};
export function rollupAdd(r0: Rollup, recs: AnswerRecord[], subjectOf: (r: AnswerRecord) => string): Rollup {
  const r: Rollup = {};
  for (const m in r0) { const dst: Record<string, { n: number; ok: number }> = {}; for (const s in r0[m]) dst[s] = { ...r0[m][s] }; r[m] = dst; }
  for (const a of recs) { const e = ((r[monthOf(a.at)] ??= {})[a.subject ?? subjectOf(a)] ??= { n: 0, ok: 0 }); e.n++; if (a.correct) e.ok++; }
  return r;
}
export const compactAnswers = (pid: string, subjectOf: (r: AnswerRecord) => string, now = Date.now()) => safe<number>(async () => {
  const tx = (await db()).transaction(['answers', 'kv'], 'readwrite'), st = tx.objectStore('answers'), idx = st.index('byProfile');
  const [keys, vals] = await Promise.all([idx.getAllKeys(pid), idx.getAll(pid)]), pick = pickOld(vals, now);
  if (!pick.length) { await tx.done; return 0; }
  const prev = ((await tx.objectStore('kv').get('rollup:' + pid)) as Rollup | undefined) ?? {};
  void tx.objectStore('kv').put(rollupAdd(prev, pick.map(i => vals[i]), subjectOf), 'rollup:' + pid);
  for (const i of pick) void st.delete(keys[i]);
  await tx.done; return pick.length;
}, 0);
export const deleteProfileData = (pid: string, kvKeys: string[]) => safeW(async () => {
  const tx = (await db()).transaction(['kv', 'wrong', 'answers'], 'readwrite');
  for (const k of kvKeys) void tx.objectStore('kv').delete(k);
  for (const s of ['wrong', 'answers'] as const) { const st = tx.objectStore(s); for (const k of await st.index('byProfile').getAllKeys(pid)) void st.delete(k); }
  await tx.done;
});

async function readAllRaw(): Promise<MergeIn> {
  const tx = (await db()).transaction([...STORES], 'readonly');
  const [ak, av, kk, kvv, wrong, bank] = await Promise.all([tx.objectStore('answers').getAllKeys(), tx.objectStore('answers').getAll(), tx.objectStore('kv').getAllKeys(), tx.objectStore('kv').getAll(), tx.objectStore('wrong').getAll(), tx.objectStore('bank').getAll()]);
  await tx.done;
  return { kv: kk.map((k, i) => [String(k), kvv[i]]), answers: ak.map((k, i) => [k, av[i]]) as MergeIn['answers'], wrong, bank };
}
async function writeStores(data: Record<string, unknown[]>) {
  const tx = (await db()).transaction([...STORES], 'readwrite');
  for (const s of STORES) {
    const st = tx.objectStore(s), rows = data[s] ?? []; await st.clear();
    if (s === 'kv') for (const [k, v] of rows as [string, unknown][]) void st.put(v, k);
    else if (s === 'answers') for (const [, v] of rows as [unknown, unknown][]) void st.add(v);
    else for (const r of rows) void st.put(r);
  }
  await tx.done;
}
async function buildExport(stores: Record<string, unknown>) {
  const pin = await currentPin(), rec = pin.vault?.recHash ?? await findRec(undefined, [], getKV);
  return { app: 'zhishi-yongzhe', format: 1, exportedAt: new Date().toISOString(), ...(pin.vault ? { pin: { ...pin.vault, ...(rec ? { recHash: rec } : {}) } } : {}), ...(rec ? { rec } : {}), stores };
}
export const exportAll = async () => buildExport((await readAllRaw()) as unknown as Record<string, unknown>);
export async function currentPin() {
  const [st, ps] = await Promise.all([getKV<any>('settings'), getKV<any[]>('profiles')]);
  return { vault: await findVault(st && typeof st === 'object' ? st : undefined, Array.isArray(ps) ? ps : []), pinReset: st?.pinReset, pinResetDoneAt: st?.pinResetDoneAt };
}
export async function checkPinSaved(pin: string, tries = 10, gap = 150): Promise<{ ok: boolean; bad: string[] }> {
  let bad: string[] = [];
  for (let i = 0; i < tries; i++) {
    bad = []; if (__TEST_HOOKS__ && typeof window !== 'undefined' && (window as any).__zyTestPinSaveFail) bad.push('test');
    const [st, ps] = await Promise.all([getKV<any>('settings'), getKV<any[]>('profiles')]), list = Array.isArray(ps) ? ps : [], loc = readLocal(), v = await findVault(st && typeof st === 'object' ? st : undefined, list);
    for (const [tag, h, req] of [['settings', st?.pinHash, true], ['local', loc?.pinHash, !!loc], ['vault', v?.pinHash, true]] as const) if (req && !(await verifyPin(pin, h))) bad.push(tag);
    for (const p of list) if (p?.pinVault?.pinHash && !(await verifyPin(pin, p.pinVault.pinHash))) { bad.push('profile'); break; }
    if (!bad.length) return { ok: true, bad };
    if (i < tries - 1) await new Promise(r => setTimeout(r, gap));
  }
  return { ok: false, bad };
}
export class NeedPinError extends Error { constructor(m = '要先输入当前的家长密码才能恢复') { super(m); } }
export class BackupSecretError extends Error { constructor() { super('备份时的家长密码 / 恢复码不对，没有恢复'); } }
export function validateBackup(data: any): { clean: Record<string, unknown[]>; preview: { exportedAt?: string; profiles: number; kv: number; answers: number; wrong: number; bank: number; skipped: number } } {
  if (!data || typeof data !== 'object' || data.app !== 'zhishi-yongzhe' || !data.stores || typeof data.stores !== 'object') throw new Error('这个文件不是知识勇者的备份，或已损坏');
  if (data.format !== undefined && data.format !== 1) throw new Error(`备份格式版本 ${data.format} 不支持，请更新 App 后再恢复`);
  let skipped = 0, prof: unknown;
  const pick = (src: unknown, ok: (x: any) => boolean) => { const out: unknown[] = []; if (Array.isArray(src)) for (let i = 0; i < src.length; i++) if (ok(src[i])) out.push(src[i]); else skipped++; return out; };
  const kv = pick(data.stores.kv, r => { const ok = Array.isArray(r) && r.length === 2 && typeof r[0] === 'string'; if (ok && r[0] === 'profiles' && prof === undefined) prof = r[1]; return ok; });
  const answers = pick(data.stores.answers, r => { const v = Array.isArray(r) ? r[1] : null; return !!v && typeof v.profileId === 'string' && typeof v.questionId === 'string'; });
  const wrong = pick(data.stores.wrong, v => !!v && typeof v.id === 'string' && typeof v.profileId === 'string' && typeof v.qkey === 'string');
  const bank = pick(data.stores.bank, v => !!v && typeof v.key === 'string' && typeof v.question === 'string');
  if (prof !== undefined && !Array.isArray(prof)) throw new Error('备份里的孩子档案已损坏，不能恢复');
  return { clean: { kv, answers, wrong, bank }, preview: { exportedAt: data.exportedAt, profiles: Array.isArray(prof) ? prof.length : 0, kv: kv.length, answers: answers.length, wrong: wrong.length, bank: bank.length, skipped } };
}
export async function backupSecretOk(data: any, secret: string): Promise<boolean> {
  const { clean } = validateBackup(data), bv = backupVault(data, clean.kv as [string, unknown][]);
  if (!bv || !secret) return false;
  if (await verifyPin(secret, bv.pinHash)) return true;
  const c = normCode(secret); return !!bv.recHash && c.length === 8 && await verifyPin(c, bv.recHash);
}
export let lastImportPath: 'backup' | 'current' = 'current';
const withRestore = async <T,>(fn: () => Promise<T>) => { beginRestoring(15e3); try { return await fn(); } catch (e) { setRestoring(false); throw e; } };
const putClock = (kv: [string, unknown][], c: unknown): [string, unknown][] => c ? [...kv.filter(([k]) => k !== 'clock'), ['clock', c]] : kv;

export async function importAll(data: any, o: { pin?: string; trusted?: boolean; backupSecret?: string } = {}) {
  const { clean } = validateBackup(data); let cur = await currentPin();
  if (!o.backupSecret && o.pin && cur.vault && !o.trusted && !(await verifyPin(o.pin, cur.vault.pinHash)) && lockLeft(await loadLock(LK_IMPORT)) === 0 && await backupSecretOk(data, o.pin)) o = { ...o, backupSecret: o.pin, pin: undefined };
  const viaBackup = !!o.backupSecret && !o.trusted; lastImportPath = viaBackup ? 'backup' : 'current';
  if (viaBackup) { if (lockLeft(await loadLock(LK_IMPORT)) > 0 || !(await backupSecretOk(data, o.backupSecret!))) throw new BackupSecretError(); cur = { ...cur, vault: null, pinResetDoneAt: undefined }; }
  else if (cur.vault && !o.trusted && !(o.pin && await verifyPin(o.pin, cur.vault.pinHash))) throw new NeedPinError(o.pin ? '家长密码不对，没有恢复' : undefined);
  const bv = backupVault(data, clean.kv as [string, unknown][]);
  if (!o.trusted && bv) cur = { ...cur, vault: null, pinReset: undefined, pinResetDoneAt: undefined };
  if (o.trusted) cur = { vault: null, pinReset: (clean.kv as [string, any][]).find(r => r[0] === 'settings')?.[1]?.pinReset, pinResetDoneAt: undefined };
  const m = mergePin(clean.kv as [string, unknown][], cur, bv), kvm = new Map<string, unknown>(m.kv);
  if (!o.trusted && bv) { const st = kvm.get('settings'); if (st && typeof st === 'object') kvm.set('settings', { ...(st as object), restoredFromAt: data.exportedAt ?? 'unknown', restoredSeen: undefined }); }
  const rawAll = await readAllRaw(); let localClock: ReturnType<typeof cleanClock>;
  if (!o.trusted) {
    const td = dayStr(), curKv = new Map(rawAll.kv);
    for (const k of new Set([...kvm.keys(), ...curKv.keys()].filter(k => k.startsWith('usage:')))) {
      const b = { ...((kvm.get(k) as Record<string, unknown>) ?? {}) }, c = curKv.get(k) as Record<string, unknown> | undefined;
      if (c?.[td]) b[td] = c[td]; else delete b[td];
      if (kvm.has(k) || c?.[td]) kvm.set(k, b);
    }
    localClock = curKv.has('clock') ? cleanClock(curKv.get('clock'), Infinity) : undefined;
    if (curKv.has('clock')) kvm.set('clock', curKv.get('clock')); else kvm.delete('clock');
    const ts = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= Date.now() ? x : 0;
    const t = Math.max(ts(curKv.get('lastBackupAt')), ts(kvm.get('lastBackupAt')), ts(Date.parse(typeof data.exportedAt === 'string' ? data.exportedAt : '')));
    if (t > 0) kvm.set('lastBackupAt', t);
    kvm.delete('backupSnoozeUntil');
  }
  clean.kv = [...kvm.entries()];
  const sd = sanitizeData(clean); clean.kv = sd.kv; clean.answers = sd.answers; clean.wrong = sd.wrong;
  const zeroLocks = !o.trusted ? freshLocks() : null;
  if (!o.trusted) clean.kv = putClock(clean.kv as [string, unknown][], localClock);
  if (zeroLocks) clean.kv = [...(clean.kv as [string, unknown][]).filter(([k]) => !LOCK_KEYS_ALL.includes(k)), ...Object.entries(zeroLocks)];
  return withRestore(async () => {
    const snapshot = await buildExport(rawAll as unknown as Record<string, unknown>);
    await writeStores(clean);
    if (zeroLocks) for (const [k, v] of Object.entries(zeroLocks)) lsSet(k, v);
    writeLocal(m.vault); await writeCache(m.vault); await writeRec(m.vault?.recHash ?? null, setKV);
    if (!m.vault && !(clean.kv as [string, unknown][]).some(([k]) => k === PIN_MARK)) lsSet(PIN_MARK, undefined);
    await setKV('snapshot:last', snapshot); return snapshot;
  });
}
const cleanIn = (x: MergeIn): MergeIn => sanitizeData(x) as unknown as MergeIn;
export async function mergePreview(data: any, today: string): Promise<MergeSummary> { return mergeBackup(await readAllRaw(), cleanIn(validateBackup(data).clean as unknown as MergeIn), today).summary; }
export async function mergeAll(data: any, o: { pin: string; today: string }) {
  const { clean } = validateBackup(data), cur = await currentPin();
  if (!cur.vault || !(await verifyPin(o.pin, cur.vault.pinHash))) throw new NeedPinError('合并要先输入现在的家长密码');
  return withRestore(async () => {
    const rawAll = await readAllRaw(), snapshot = await buildExport(rawAll as unknown as Record<string, unknown>);
    const localClock = cleanClock(rawAll.kv.find(([k]) => k === 'clock')?.[1], Infinity);
    const { out: out0, summary } = mergeBackup(rawAll, cleanIn(clean as unknown as MergeIn), o.today);
    out0.kv = out0.kv.map(([k, v]) => k === 'profiles' && Array.isArray(v) ? [k, v.map((p: any) => p && typeof p === 'object' ? { ...p, pinVault: cur.vault, ...(cur.vault?.recHash ? { recHash: cur.vault.recHash } : {}) } : p)] : [k, v]);
    const out = cleanIn(out0); out.kv = putClock(out.kv, localClock);
    await writeStores(out as unknown as Record<string, unknown[]>);
    await setKV('snapshot:last', snapshot); return { snapshot, summary };
  });
}
