import { TERM_GRADE, TERM_SFX } from './game/kinderTerm';
import { SKINS, KINDER_BOSS } from './game/monsterSkin';
import { bandOf, type Band } from './game/grades';
import type { GradeKey } from './game/questions';
import { lsGet, lsSet } from './dbCore';
const B = () => import.meta.env?.BASE_URL ?? './', STAGE: Record<Band, string> = { K: 'k', G1: 'p12', G2: 'p36', G3: 'p36', J: 'j1', H: 'h1' }, AUDIO_RE = /\.(mp3|m4a)$/;
const idle = () => new Promise<void>(r => { const ric = (window as any).requestIdleCallback; if (ric) ric(() => r(), { timeout: 2000 }); else setTimeout(r, 200); });
const fetchJson = <T,>(url: string) => fetch(url).then(r => (r.ok ? r.json() as Promise<T> : null)).catch(() => null);
const makeStore = <T,>(key: string) => { const ls = new Set<(s: T) => void>(); return { read: (): T | null => lsGet<T | null>(key, null), on: (f: (s: T) => void) => { ls.add(f); return () => { ls.delete(f); }; }, save: (s: T) => { lsSet(key, s); ls.forEach(f => f(s)); } }; };
async function cacheUrl(c: Cache, url: string, resp = false): Promise<Response | boolean> {
  const hit = await c.match(url).catch(() => undefined); if (hit) return resp ? hit : true;
  const r = navigator.onLine ? await fetch(url).catch(() => null) : null; if (!r?.ok || r.status !== 200) return false;
  try { await c.put(url, resp ? r.clone() : r); return resp ? r : true; } catch { return false; } }
export interface Need { grade: GradeKey; subjects: string[] }
export interface OfflineStatus { done: number; total: number; failed: number; at: number; key: string }
export interface VoiceStatus { done: number; total: number; failed: number; at: number; ok?: number; state?: 'running' | 'done' | 'failed'; retryAt?: number }
const offStore = makeStore<OfflineStatus>('zy-offline'), vStore = makeStore<VoiceStatus>('zy-offline-voice');
export const offlineStatus = offStore.read, onOffline = offStore.on, voiceStatus = vStore.read, onVoiceStatus = vStore.on, VOICE_RETRY_MS = [10e3, 30e3, 90e3, 300e3];
export const voiceRetryDelay = (n: number) => VOICE_RETRY_MS[Math.min(n, VOICE_RETRY_MS.length - 1)], voiceFiles = (items: Record<string, string | string[]> | undefined) => [...new Set(Object.values(items ?? {}).flatMap(v => Array.isArray(v) ? v : [v]).filter(f => typeof f === 'string' && AUDIO_RE.test(f)))];
export function offlineList(needs: Need[], skills: Record<string, { stage: string; sheet?: string; icon?: string }>, sfx: Record<string, { stage: string; file: string; kindergarten?: string }>) {
  const json: { url: string; cache: string }[] = [], file: { url: string; cache: string }[] = [], seen = new Set(['fx/skills/manifest.json']);
  const add = (arr: typeof json, url: string, cache: string) => { if (!seen.has(url)) { seen.add(url); arr.push({ url, cache }); } };
  const addAnims = (m: { dir: string; anims: Record<string, { json: string; soft: string }> }, soft: boolean) => { for (const a of Object.values(m.anims)) add(json, `${m.dir}/${soft ? a.soft : a.json}.json`, 'zy-monsters'); };
  for (const n of needs) {
    const band = bandOf(n.grade), soft = band === 'K' || band === 'G1', subjs = new Set(n.subjects), st = STAGE[band];
    for (const grp of Object.values(SKINS)) for (const sk of Object.values(grp)) if (sk.art.pool_cn.some(s => subjs.has(s))) addAnims(sk.art, soft);
    for (const m of KINDER_BOSS) if (m.grade === n.grade && m.pool_cn.some(s => subjs.has(s))) addAnims(m, true);
    for (const [id, s] of Object.entries(skills)) if (s.stage === st) { add(json, `fx/skills/${id}.json`, 'zy-anim'); add(file, `fx/skills/icons/icon_${id}.webp`, 'zy-anim'); }
    for (const s of Object.values(sfx)) if (s.stage === st) add(file, 'sfx/' + (band === 'K' && s.kindergarten ? s.kindergarten : s.file), 'zy-sfx-skills');
    if (n.grade === TERM_GRADE) add(file, 'sfx/' + TERM_SFX, 'zy-sfx-term'); }
  return { json, file }; }
let running = false, vRunning = false, vRetryN = 0, vRetryT: ReturnType<typeof setTimeout> | null = null;
export async function cacheForOffline(needs: Need[]) {
  if (running || typeof caches === 'undefined' || !navigator.onLine || !needs.length) return; running = true;
  try {
    const [sk, sf] = await Promise.all([fetchJson<{ skills?: Record<string, never> }>(B() + 'fx/skills/manifest.json'), fetchJson<{ skills?: Record<string, never> }>(B() + 'sfx/skills-manifest.json')]);
    const manFail = (sk ? 0 : 1) + (sf ? 0 : 1), { json, file } = offlineList(needs, sk?.skills ?? {}, sf?.skills ?? {}); file.push({ url: 'fx/skills/manifest.json', cache: 'zy-anim' });
    const key = needs.map(n => n.grade + ':' + n.subjects.join('')).sort().join('|'), total = json.length * 2 + file.length + manFail; let done = manFail, failed = manFail;
    const opened = new Map<string, Promise<Cache>>(), one = async (u: string, c: string, resp = false) => { try { const p = opened.get(c) ?? (opened.set(c, caches.open(c)), opened.get(c)!); return await cacheUrl(await p, new URL(B() + u, location.href).href, resp); } catch { return false; } };
    const save = () => offStore.save({ done, total, failed, at: Date.now(), key });
    for (const j of json) { await idle(); const r = await one(j.url, j.cache, true), img = r instanceof Response ? (await r.json().catch(() => ({})))?.image : undefined; done++; if (!r) failed++; if (!(img && await one(j.url.replace(/[^/]+$/, '') + img, j.cache))) failed++; if (++done % 10 < 2) save(); }
    for (const f of file) { await idle(); if (!await one(f.url, f.cache)) failed++; if (++done % 10 === 0) save(); } save();
  } finally { running = false; } }
const scheduleVoiceRetry = (s: VoiceStatus): VoiceStatus => {
  if (vRetryT) { clearTimeout(vRetryT); vRetryT = null; } if (!s.failed) { vRetryN = 0; return s; }
  const d = voiceRetryDelay(vRetryN++); vRetryT = setTimeout(() => { vRetryT = null; void cacheVoiceForOffline().catch(() => {}); }, d); return { ...s, retryAt: Date.now() + d }; };
export async function pruneVoiceCache(c: Cache, base: string, files: string[]) {
  const keep = new Set(files.map(f => base + f)); let n = 0;
  try { for (const req of await c.keys()) { const u = req.url.split('?')[0]; if (u.startsWith(base) && AUDIO_RE.test(u) && !keep.has(u)) { await c.delete(req); n++; } } } catch { /* */ } return n; }
export async function cacheVoiceForOffline(): Promise<VoiceStatus | null> {
  if (vRunning || typeof caches === 'undefined') return null;
  if (!navigator.onLine) { const p = voiceStatus(); if (p?.state === 'running') vStore.save({ ...p, state: 'failed', failed: Math.max(1, p.total - (p.ok ?? 0)) }); return null; }
  vRunning = true;
  try {
    const base = new URL('voice/', document.baseURI).href, man = await fetchJson<{ items?: Record<string, string | string[]> }>(base + 'manifest.json');
    const fail = () => { const s = scheduleVoiceRetry({ done: 0, total: 0, failed: 1, ok: 0, at: Date.now(), state: 'failed' }); vStore.save(s); return s; };
    const c = await caches.open('zy-voice').catch(() => null); if (!c || !man) return fail();
    const files = voiceFiles(man.items), total = files.length; if (!total) return null; let done = 0, failed = 0, ok = 0, i = 0;
    const st = (): VoiceStatus => ({ done, total, failed, ok, at: Date.now(), state: done < total ? 'running' : failed ? 'failed' : 'done' });
    await pruneVoiceCache(c, base, files); vStore.save(st()); await idle();
    await Promise.all(Array.from({ length: 4 }, async () => { while (i < files.length) { if (await cacheUrl(c, base + files[i++])) ok++; else failed++; if (++done % 10 === 0) vStore.save(st()); } }));
    const s = scheduleVoiceRetry(st()); vStore.save(s); return s;
  } finally { vRunning = false; } }
