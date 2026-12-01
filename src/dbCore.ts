/* IndexedDB 底层连接与 kv 读写原语（独立出来避免 pin <-> db <-> sanitize 循环依赖） */
import { openDB, type IDBPDatabase } from 'idb';

const DB = 'zhishi-yongzhe';
export const STORES = ['kv', 'answers', 'wrong', 'bank'] as const;
let dbp: Promise<IDBPDatabase> | null = null;
export function db() {
  if (!dbp) dbp = openDB(DB, 2, {
    upgrade(d, old) {
      if (old < 1) {
        d.createObjectStore('kv');
        d.createObjectStore('answers', { autoIncrement: true }).createIndex('byProfile', 'profileId');
      }
      if (old < 2) {
        d.createObjectStore('wrong', { keyPath: 'id' }).createIndex('byProfile', 'profileId');
        d.createObjectStore('bank', { keyPath: 'key' });
      }
    },
    terminated() { dbp = null; },
  }).catch(e => { dbp = null; throw e; });
  return dbp;
}
export const safe = async <T>(f: () => Promise<T>, dflt: T): Promise<T> => { try { return await f(); } catch (e) { console.warn('IDB', e); return dflt; } };
/** 写入失败不再静默：广播 zy-storage-error，界面给家长可见提示（技术QA P1-4） */
export const STORAGE_ERROR = 'zy-storage-error';
export const safeW = async (f: () => Promise<void>): Promise<boolean> => {
  try { await f(); return true; } catch (e) { console.warn('IDB write', e); try { window.dispatchEvent(new CustomEvent(STORAGE_ERROR, { detail: String((e as Error)?.name ?? e) })); } catch { /* */ } return false; }
};
export const getKV = <T>(k: string) => safe<T | undefined>(async () => (await db()).get('kv', k), undefined);
/** r10：读失败时抛错（区分「没读到」和「确实没有」） */
export const getKVStrict = async <T>(k: string): Promise<T | undefined> => (await db()).get('kv', k);
export const setKV = (k: string, v: unknown) => safeW(async () => { await (await db()).put('kv', v, k); });
