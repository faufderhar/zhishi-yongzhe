import { openDB, type IDBPDatabase } from 'idb';
export const STORES = ['kv', 'answers', 'wrong', 'bank'] as const, STORAGE_ERROR = 'zy-storage-error';
export const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
let dbp: Promise<IDBPDatabase> | null = null;
export const db = () => (dbp ??= openDB('zhishi-yongzhe', 2, {
  upgrade(d, old) {
    if (old < 1) { d.createObjectStore('kv'); d.createObjectStore('answers', { autoIncrement: true }).createIndex('byProfile', 'profileId'); }
    if (old < 2) { d.createObjectStore('wrong', { keyPath: 'id' }).createIndex('byProfile', 'profileId'); d.createObjectStore('bank', { keyPath: 'key' }); } },
  terminated() { dbp = null; }, }).catch(e => { dbp = null; throw e; }));
export const safe = async <T>(f: () => Promise<T>, dflt: T): Promise<T> => { try { return await f(); } catch (e) { console.warn('IDB', e); return dflt; } };
export const safeW = async (f: () => Promise<unknown>): Promise<boolean> => { try { await f(); return true; } catch (e) { console.warn('IDB write', e); try { window.dispatchEvent(new CustomEvent(STORAGE_ERROR, { detail: String((e as Error)?.name ?? e) })); } catch { /* */ } return false; } };
export const getKV = <T>(k: string) => safe<T | undefined>(() => db().then(d => d.get('kv', k)), undefined), getKVStrict = <T>(k: string): Promise<T | undefined> => db().then(d => d.get('kv', k)), setKV = (k: string, v: unknown) => safeW(() => db().then(d => d.put('kv', v, k)));
export const lsGet = <T = unknown>(k: string, dflt: T): T => { try { const v = localStorage.getItem(k); return v === null ? dflt : JSON.parse(v); } catch { return dflt; } };
export const lsSet = (k: string, v: unknown) => { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };
export const lsPush = (k: string, item: unknown, max: number) => { const a = lsGet<unknown[]>(k, []); if (Array.isArray(a)) { a.push(item); lsSet(k, a.slice(-max)); } };
