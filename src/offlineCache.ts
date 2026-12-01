/* 离线素材（技术QA R6-1）：学科怪物序列帧、技能特效/图标/音效不进安装预缓存（体积大）。
   首次启动后、联网且空闲时，按当前所有档案的学段与学科，在后台把它们放进 SW 运行时缓存（与 vite.config.ts 的 cacheName 一致）。
   小班与一二年级取 *_soft 版本。进度写 localStorage，家长页显示「离线就绪」。 */
import { TERM_GRADE, TERM_SFX } from './game/kinderTerm';
import MON from './game/monsters.manifest.json';
import KBOSS from './game/kinderBoss.gen.json';
import { bandOf, type Band } from './game/grades';
import type { GradeKey } from './game/questions';
const B = () => (import.meta.env?.BASE_URL ?? './');
const STAGE: Record<Band, string> = { K: 'k', G1: 'p12', G2: 'p36', G3: 'p36', J: 'j1', H: 'h1' };
type Mon = { pool_cn: string[]; dir: string; anims: Record<string, { json: string; soft: string }> };
export interface Need { grade: GradeKey; subjects: string[] }
export interface OfflineStatus { done: number; total: number; failed: number; at: number; key: string }
const KEY = 'zy-offline';
export const offlineStatus = (): OfflineStatus | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const listeners = new Set<(s: OfflineStatus) => void>();
export const onOffline = (f: (s: OfflineStatus) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const save = (s: OfflineStatus) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* */ } listeners.forEach(f => f(s)); };

/** 要缓存的 JSON（其 image 字段指向 webp，会一并缓存）与直接文件，按 SW cacheName 分组 */
export function offlineList(needs: Need[], skills: Record<string, { stage: string; sheet?: string; icon?: string }>, sfx: Record<string, { stage: string; file: string; kindergarten?: string }>) {
  const json: { url: string; cache: string }[] = []; const file: { url: string; cache: string }[] = [];
  const seen = new Set<string>(['fx/skills/manifest.json']); const add = (arr: typeof json, url: string, cache: string) => { if (!seen.has(url)) { seen.add(url); arr.push({ url, cache }); } };
  for (const n of needs) {
    const band = bandOf(n.grade); const soft = band === 'K' || band === 'G1';
    for (const m of Object.values(MON as Record<string, Mon>)) {
      if (!m.pool_cn.some(s => n.subjects.includes(s))) continue;
      for (const a of Object.values(m.anims)) add(json, `${m.dir}/${soft ? a.soft : a.json}.json`, 'zy-monsters');
    }
    // r16：中班专属 Boss（只有柔和版）
    for (const m of Object.values(KBOSS as unknown as Record<string, Mon & { grade: string }>)) if (m.grade === n.grade && m.pool_cn.some(s => n.subjects.includes(s)))
      for (const a of Object.values(m.anims)) add(json, `${m.dir}/${a.soft}.json`, 'zy-monsters');
    const st = STAGE[band];
    for (const [id, s] of Object.entries(skills)) if (s.stage === st) { add(json, `fx/skills/${id}.json`, 'zy-anim'); add(file, `fx/skills/icons/icon_${id}.webp`, 'zy-anim'); }
    for (const s of Object.values(sfx)) if (s.stage === st) add(file, 'sfx/' + (band === 'K' && s.kindergarten ? s.kindergarten : s.file), 'zy-sfx-skills');
    if (n.grade === TERM_GRADE) add(file, 'sfx/' + TERM_SFX, 'zy-sfx-term');   // r17 D：小班期末庆祝乐句
  }
  return { json, file };
}
const idle = () => new Promise<void>(r => { const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => void }).requestIdleCallback; ric ? ric(() => r(), { timeout: 2000 }) : setTimeout(r, 200); });
let running = false;
export async function cacheForOffline(needs: Need[]) {
  if (running || typeof caches === 'undefined' || !navigator.onLine || !needs.length) return; running = true;
  try {
    const get = (p: string): Promise<{ skills?: Record<string, never> } | null> => fetch(B() + p).then(r => r.ok ? r.json() : null).catch(() => null);
    const [sk, sf] = await Promise.all([get('fx/skills/manifest.json'), get('sfx/skills-manifest.json')]);
    const manFail = (sk ? 0 : 1) + (sf ? 0 : 1);
    const { json, file } = offlineList(needs, sk?.skills ?? {}, sf?.skills ?? {}); file.push({ url: 'fx/skills/manifest.json', cache: 'zy-anim' });
    const key = needs.map(n => n.grade + ':' + n.subjects.join('')).sort().join('|');
    const total = json.length * 2 + file.length + manFail; let done = manFail, failed = manFail;
    const one = async (url: string, cache: string) => {
      let c: Cache; try { c = await caches.open(cache); } catch { return false; }
      const full = new URL(B() + url, location.href).href;
      try { if (await c.match(full)) return true; } catch { /* */ }
      if (!navigator.onLine) return false;
      const r = await fetch(full).catch(() => null); if (!r?.ok || r.status !== 200) return false;
      try { await c.put(full, r.clone()); } catch { return false; }
      return r;
    };
    for (const j of json) {
      await idle();
      const r = await one(j.url, j.cache); let img: string | undefined;
      if (r instanceof Response) img = (await r.json().catch(() => ({})))?.image;
      else if (r) { try { img = (await (await caches.open(j.cache)).match(new URL(B() + j.url, location.href).href).then(x => x?.json()).catch(() => ({})))?.image; } catch { /* */ } }
      done++; if (!r) failed++;
      const ok2 = img ? await one(j.url.replace(/[^/]+$/, '') + img, j.cache) : false; done++; if (!ok2) failed++;
      if (done % 10 < 2) save({ done, total, failed, at: Date.now(), key });
    }
    for (const f of file) { await idle(); if (!await one(f.url, f.cache)) failed++; done++; if (done % 10 === 0) save({ done, total, failed, at: Date.now(), key }); }
    save({ done, total, failed, at: Date.now(), key });
  } finally { running = false; }
}

/* r15.4.1 技术QA P2-1：小班录音离线也要能播——以前只在线听过的进运行时缓存 zy-voice。
   录音文件本来就在 dist/voice（也在离线包里），这里在首次联网打开后（有小班档案时）后台把 manifest 里全部录音放进 zy-voice
   （约 500 个 / 4.5 MB；不进 SW 安装预缓存，避免装 SW 时一次拉太多、拖慢首屏）。开始前等一次空闲，之后 4 路并发，已缓存的跳过。
   进度写 localStorage「zy-offline-voice」，家长页显示「小班离线录音 n/N」，也可手动点「下载离线录音」。 */
const VKEY = 'zy-offline-voice';
/** ok（r15.4.2）：真正在缓存里的段数（已下载 + 之前就有）；state：running 下载中 / done 全部好了 / failed 有没下成功的（会自动重试）；retryAt：下次自动重试时间 */
export interface VoiceStatus { done: number; total: number; failed: number; at: number; ok?: number; state?: 'running' | 'done' | 'failed'; retryAt?: number }
export const voiceStatus = (): VoiceStatus | null => { try { return JSON.parse(localStorage.getItem(VKEY) || 'null'); } catch { return null; } };
const vListeners = new Set<(s: VoiceStatus) => void>();
export const onVoiceStatus = (f: (s: VoiceStatus) => void) => { vListeners.add(f); return () => { vListeners.delete(f); }; };
const vSave = (s: VoiceStatus) => { try { localStorage.setItem(VKEY, JSON.stringify(s)); } catch { /* */ } vListeners.forEach(f => f(s)); };
/** manifest items → 去重后的文件列表（值可以是文件名或分段文件名数组） */
export const voiceFiles = (items: Record<string, string | string[]> | undefined) => [...new Set(Object.values(items ?? {}).flatMap(v => Array.isArray(v) ? v : [v]).filter(f => typeof f === 'string' && /\.(mp3|m4a)$/.test(f)))];
let vRunning = false;
/* r15.4.2 技术QA P3-4：没下成功的自动重试——退避 10 秒 → 30 秒 → 1.5 分钟 → 5 分钟（之后每 5 分钟）；联网事件也会立刻重试（App 里 online 监听） */
export const VOICE_RETRY_MS = [10e3, 30e3, 90e3, 300e3];
let vRetryN = 0, vRetryT: ReturnType<typeof setTimeout> | null = null;
export const voiceRetryDelay = (n: number) => VOICE_RETRY_MS[Math.min(n, VOICE_RETRY_MS.length - 1)];
function scheduleVoiceRetry(s: VoiceStatus) {
  if (vRetryT) { clearTimeout(vRetryT); vRetryT = null; }
  if (s.failed === 0) { vRetryN = 0; return s; }
  const d = voiceRetryDelay(vRetryN++); vRetryT = setTimeout(() => { vRetryT = null; void cacheVoiceForOffline().catch(() => {}); }, d);
  return { ...s, retryAt: Date.now() + d };
}
/* r15.4.4 音频设计换整包（语速 1.5 → 1.2）：录音文件名带内容哈希（K-001_stem.<hash>.mp3），新包 = 新网址，CacheFirst 不会再拿旧文件；
   voice/manifest.json 在 SW 预缓存里（内容变了 revision 就变，新 SW 装好后给新 manifest）。
   这里把 zy-voice 里不在当前 manifest 里的旧录音删掉（不然旧包 ~500 个文件一直占着空间）。返回删掉的个数 */
export async function pruneVoiceCache(c: Cache, base: string, files: string[]) {
  const keep = new Set(files.map(f => base + f)); let n = 0;
  try { for (const req of await c.keys()) { const u = req.url.split('?')[0]; if (u.startsWith(base) && /\.(mp3|m4a)$/.test(u) && !keep.has(u)) { await c.delete(req); n++; } } } catch { /* 清理失败不影响下载 */ }
  return n;
}
export async function cacheVoiceForOffline(): Promise<VoiceStatus | null> {
  if (vRunning || typeof caches === 'undefined') return null;
  if (!navigator.onLine) { const p = voiceStatus(); if (p && p.state === 'running') vSave({ ...p, state: 'failed', failed: Math.max(1, p.total - (p.ok ?? 0)) }); return null; }
  vRunning = true;
  try {
    const base = new URL('voice/', document.baseURI).href;
    let manOk = true;
    const man = await fetch(base + 'manifest.json').then(r => { if (!r.ok) { manOk = false; return {}; } return r.json(); }).catch(() => { manOk = false; return {}; }) as { items?: Record<string, string | string[]> };
    let c: Cache;
    try { c = await caches.open('zy-voice'); } catch {
      const s = scheduleVoiceRetry({ done: 0, total: 0, failed: 1, ok: 0, at: Date.now(), state: 'failed' }); vSave(s); return s;
    }
    const files = voiceFiles(man.items);
    let done = 0, failed = 0, ok = 0; const total = files.length; const st = (): VoiceStatus => ({ done, total, failed, ok, at: Date.now(), state: done < total ? 'running' : failed ? 'failed' : 'done' });
    if (!manOk) {
      const s = scheduleVoiceRetry({ done: 0, total: 0, failed: 1, ok: 0, at: Date.now(), state: 'failed' }); vSave(s); return s;
    }
    if (!total) return null;
    await pruneVoiceCache(c, base, files);
    vSave(st()); await idle(); let i = 0;   // 只在开始时等一次空闲：每个文件都等空闲时，动画页面上 500 个文件要好几分钟
    const worker = async () => { while (i < files.length) { const f = files[i++]; const url = base + f;
      try { if (await c.match(url)) ok++; else { if (!navigator.onLine) { failed++; done++; continue; } const r = await fetch(url); if (r.ok && r.status === 200) { await c.put(url, r); ok++; } else failed++; } } catch { failed++; }
      done++; if (done % 10 === 0) vSave(st()); } };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const s = scheduleVoiceRetry(st()); vSave(s); return s;
  } finally { vRunning = false; }
}
