type Timer = ReturnType<typeof setTimeout>;
type SpeakOpt = { id?: string; keys?: string[]; alt?: string[]; prio?: boolean; onSeg?: (i: number) => void; segTexts?: string[] };
type MediaLike = { play(): Promise<void> | void; pause(): void; duration?: number; currentTime?: number; playbackRate?: number; [k: string]: any };
type CtxLike = { state: string; currentTime: number; destination: AudioNode; createBufferSource(): AudioBufferSourceNode; createGain(): GainNode };
const win = (): any => typeof window !== 'undefined' ? window : null, synth: SpeechSynthesis | undefined = win()?.speechSynthesis;
const perf = () => typeof performance === 'undefined' ? 0 : performance.now(), tryRun = (f: () => void) => { try { f(); } catch { /* */ } };
let unlocked = false, warmed = false, noZhTold = false, kSpeech = false, sfxCtx: AudioContext | null = null, zhVoice: SpeechSynthesisVoice | null = null;
const pickVoice = () => { const vs = synth?.getVoices() ?? []; zhVoice = vs.find(v => /zh[-_]CN/i.test(v.lang)) ?? vs.find(v => /^zh/i.test(v.lang)) ?? null; };
const needResume = () => !!sfxCtx && sfxCtx.state !== 'running' && sfxCtx.state !== 'closed', resumeCtx = () => { if (needResume()) void sfxCtx!.resume().catch(() => {}); };
export function unlockAudio(e?: Event) {
  tryRun(() => {
    const AC = win()?.AudioContext || win()?.webkitAudioContext; if ((!sfxCtx || sfxCtx.state === 'closed') && AC) sfxCtx = new AC();
    if (needResume()) { resumeCtx(); const s = sfxCtx!.createBufferSource(); s.buffer = sfxCtx!.createBuffer(1, 1, 22050); s.connect(sfxCtx!.destination); s.start(0); } });
  if (!synth || warmed || (e?.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse')) return;
  warmed = unlocked = true; const seq0 = sysSeq;
  queueMicrotask(() => { if (sysSeq === seq0 && !recOn && !sysOn) tryRun(() => { pickVoice(); const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); }); }); }
if (win()) for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) win().addEventListener(t, (ev: Event) => { if (ev.isTrusted && (!sfxCtx || sfxCtx.state !== 'running' || !warmed)) unlockAudio(ev); }, { capture: true, passive: true });
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { resumeCtx(); synth?.resume(); } });
export type TtsState = 'unknown' | 'ok' | 'none' | 'nozh' | 'broken';
let ttsState: TtsState = synth ? 'unknown' : 'none';
if (synth) {
  const sync = (ch = false) => { pickVoice(); if (!synth.getVoices().length) { if (!ch && ttsState === 'unknown') ttsState = 'none'; return; } if (ttsState === 'none' || ttsState === 'nozh') ttsState = 'unknown'; if (!zhVoice && ttsState === 'unknown') ttsState = 'nozh'; };
  pickVoice(); synth.onvoiceschanged = () => sync(true); setTimeout(() => sync(), 2000); }
export const ttsStatus = () => ttsState, ttsSupported = () => !!synth, audioPrefs = { sfx: true, tts: true, volume: 0.8 }, hasVoice = () => audioPrefs.tts, noZhVoice = () => !!synth && synth.getVoices().length > 0 && !zhVoice;
export const audioState = () => ({ ctx: sfxCtx?.state ?? 'none', warmed, unlocked, tts: ttsState, voices: synth?.getVoices().length ?? 0, zh: zhVoice?.lang ?? null });
const told = new Set<string>(), notify = (kind: 'novoice' | 'blocked' | 'unavailable' | 'missing') => { if (!told.has(kind)) { told.add(kind); tryRun(() => win()?.dispatchEvent(new CustomEvent('zy-tts-issue', { detail: kind }))); } };
export const SYS_RATE = 0.9, K_VOICE_SPEED = 1.0, K_VOICE_SPEED_OLD = 1.5, VOICE_GAP_STEM_MS = 200, VOICE_GAP_OPT_MS = 100, VOICE_GAP_SEG_MS = 120, VOICE_START_MS = 1200, VOICE_TAIL_MS = 300, VOICE_CAP_MS = 15000;
export const setKinderSpeech = (on: boolean) => { kSpeech = on; }, sysRate = () => kSpeech ? SYS_RATE * K_VOICE_SPEED / K_VOICE_SPEED_OLD : SYS_RATE, voiceKey = (id: string, part: 'stem' | `opt${number}`) => `${id}#${part}`;
export const speakable = (t: string) => {
  if (t.includes('$')) t = t.replace(/\\\$/g, '\0').replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$]*\$/g, ' ').replace(/\0/g, '美元');
  t = t.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/[_＿]{2,}/g, '空格').replace(/？/g, '？ ').trim(); return /^[\u25A0-\u25FF\s]*$/.test(t) ? '' : t; };
export const sysEstimateMs = (text: string, rate: number) => Math.min(VOICE_CAP_MS, Math.round(((text.match(/[\u4e00-\u9fff]/g)?.length ?? 0) / 4 + (text.match(/[A-Za-z0-9]+/g)?.length ?? 0) / 2.5) * 1000 / (rate || 1)) + 1500);
export const segOffsets = (segTexts: string[], rate: number) => { let t = 0; return segTexts.map(x => { const s = t; t += Math.max(0, sysEstimateMs(x, rate) - 1500) + VOICE_GAP_OPT_MS; return s; }); };
let recOn = false, sysOn = false, sysUntil = 0, sysSeq = 0, recPending = 0, recSeq = 0, prioOn = false, prioSeq = 0;
let recEl: HTMLAudioElement | null = null, recSrc: AudioBufferSourceNode | null = null, recAbort: (() => void) | null = null, activeUtt: SpeechSynthesisUtterance | null = null, prioNext: (() => void) | null = null, prioTimer: Timer | undefined;
const sysTimers = new Set<Timer>(), addSysTimer = (fn: () => void, ms: number) => { const id = setTimeout(() => { sysTimers.delete(id); fn(); }, ms); sysTimers.add(id); return id; };
const clearSysTimers = () => { sysTimers.forEach(clearTimeout); sysTimers.clear(); }, clearPrioTimer = () => { if (prioTimer !== undefined) { clearTimeout(prioTimer); prioTimer = undefined; } };
const cancelSys = () => { sysSeq++; clearSysTimers(); synth?.cancel(); sysOn = false; sysUntil = 0; activeUtt = null; }, stopRec = () => { const f = recAbort; recAbort = null; f?.(); recEl?.pause(); recEl = null; tryRun(() => recSrc?.stop()); recSrc = null; };
const prioDone = (my: number) => { if (my !== prioSeq || !prioOn) return; prioOn = false; clearPrioTimer(); const f = prioNext; prioNext = null; f?.(); };
export const prioState = () => ({ busy: prioOn, pending: !!prioNext }), setAudioPrefs = (p: Partial<typeof audioPrefs>) => { Object.assign(audioPrefs, p); if (p.tts === false) { recSeq++; stopRec(); cancelSys(); recOn = prioOn = false; prioNext = null; clearPrioTimer(); } };
const synthBusy = () => !!synth?.speaking && ttsState === 'ok' && perf() < sysUntil;
export const isSpeaking = () => audioPrefs.tts && (recOn || sysOn || synthBusy()) && !(__TEST_HOOKS__ && win()?.__zyTestNoTts);
interface VoiceMan { items?: Record<string, string | string[]>; meta?: Record<string, { duration?: number; text?: string } | undefined> }
let voiceMan: Promise<VoiceMan> | null = null, bufCtx: AudioContext | null = null;
const vbase = () => (typeof document !== 'undefined' ? (document.baseURI || '/') : '/').replace(/[^/]*$/, ''), resetMan = () => (voiceMan = null, {});
export const voiceManifest = () => (voiceMan ??= (typeof fetch === 'undefined' ? Promise.resolve({}) : fetch(vbase() + 'voice/manifest.json').then(r => r.ok ? r.json() : resetMan()).catch(resetMan)).then(m => (m && typeof m === 'object' ? m : {}) as VoiceMan));
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => new Promise(res => { const t = setTimeout(() => res(fallback), ms); p.then(v => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); }); });
const aLog = __TEST_HOOKS__ && win() ? (win().__zyAudioLog = [] as any[]) : null, recLog = __TEST_HOOKS__ && win() ? (win().__zyRecLog = [] as any[]) : null;
const urlKey = new Map<string, string>(), bufCache = new Map<string, Promise<AudioBuffer | null>>();
const alog = (ev: string, url: string, dur?: number) => { aLog?.push({ ev, key: urlKey.get(url) ?? '', url: url.split('/').pop() ?? url, t: perf(), state: sfxCtx?.state ?? 'none', dur }); };
const loadBuf = (url: string) => {
  const ctx = sfxCtx; if (!ctx || ctx.state === 'closed' || typeof fetch === 'undefined') return Promise.resolve(null);
  if (bufCtx !== ctx) { bufCache.clear(); bufCtx = ctx; } let p = bufCache.get(url); if (p) return p;
  p = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => new Promise<AudioBuffer>((res, rej) => { ctx.decodeAudioData(b, res, rej)?.catch?.(() => {}); })).then(d => (alog('decode', url, d.duration), d)).catch(() => (alog('decode-fail', url), bufCache.delete(url), null));
  bufCache.set(url, p); if (bufCache.size > 60) bufCache.delete(bufCache.keys().next().value as string); return p; };
export const watchMedia = (el: MediaLike, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> => new Promise(res => {
  let over = false, began = false, t1: Timer | undefined, t2: Timer | undefined;
  const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(t1); clearTimeout(t2); el.onplaying = el.ondurationchange = el.onended = el.onerror = el.onabort = null; if (!v) tryRun(() => el.pause()); log?.(ev); res(v); };
  const arm = () => { clearTimeout(t2); const d = el.duration, left = typeof d === 'number' && Number.isFinite(d) && d > 0 ? Math.max(0, d - (el.currentTime || 0)) * 1000 / (el.playbackRate || 1) : VOICE_START_MS; t2 = setTimeout(() => fin(true, 'el-timeout'), Math.min(VOICE_CAP_MS, left + VOICE_TAIL_MS)); };
  const begin = () => { if (!over && !began) { began = true; clearTimeout(t1); log?.('el-start'); arm(); } };
  onAbort?.(() => fin(false, 'el-abort')); t1 = setTimeout(() => fin(false, 'el-nostart'), VOICE_START_MS);
  Object.assign(el, { onplaying: begin, ondurationchange: () => { if (!over && began) arm(); }, onended: () => fin(true, 'el-end'), onerror: () => fin(false, 'el-error'), onabort: () => fin(false, 'el-abort') });
  try { el.play()?.then?.(begin, () => fin(false, 'el-blocked')); } catch { fin(false, 'el-blocked'); } });
export const playBuf = (ctx: CtxLike, buf: { duration: number }, onStart?: (src: AudioBufferSourceNode) => void, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> => new Promise(res => {
  const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = audioPrefs.volume; src.buffer = buf as AudioBuffer; src.connect(g).connect(ctx.destination);
  let over = false, t1: Timer | undefined, t2: Timer | undefined;
  const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(t1); clearTimeout(t2); if (!v) tryRun(() => src.stop()); if (recSrc === src) recSrc = null; log?.(ev); res(v); };
  onAbort?.(() => fin(false, 'abort')); src.onended = () => fin(true, 'end'); const ct0 = ctx.currentTime; try { src.start(); } catch { fin(false, 'start-fail'); return; }
  onStart?.(src); const st = () => ctx.state !== 'running' || ctx.currentTime - ct0 < 0.05;
  t1 = setTimeout(() => fin(!st(), st() ? 'stalled' : 'timeout'), Math.min(VOICE_CAP_MS, buf.duration * 1000 + VOICE_TAIL_MS));
  t2 = setTimeout(() => { if (st()) fin(false, 'stalled'); }, Math.min(VOICE_START_MS, Math.max(250, buf.duration * 1000))); });
const playOne = async (url: string, my: number, onStart?: () => void) => {
  const ctx = sfxCtx, buf = ctx?.state === 'running' ? await within(loadBuf(url), VOICE_START_MS, null) : null; if (my !== recSeq) return false;
  if (buf && ctx) return playBuf(ctx, buf, s => { recSrc = s; onStart?.(); recLog?.push({ url, t: perf(), dur: buf.duration }); alog('start', url, buf.duration); }, e => alog(e, url), f => { recAbort = f; });
  const el = new Audio(url); recEl = el; el.volume = audioPrefs.volume; let st = false;
  return watchMedia(el, e => { alog(e, url); if (e === 'el-start' && !st) { st = true; onStart?.(); } }, f => { recAbort = f; }).finally(() => { if (recEl === el) recEl = null; }); };
const norm = (t: string) => t.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, ''), expectTexts = new Map<string, string[]>();
export const expectVoiceText = (key: string, ...texts: (string | null | undefined)[]) => { const t = texts.filter((x): x is string => !!x); if (t.length) expectTexts.set(key, t); return key; };
export const voiceTextStale = (key: string, meta: VoiceMan['meta']) => { const want = expectTexts.get(key), mt = meta?.[key]?.text; if (!want || typeof mt !== 'string') return false; const n = norm(mt); return !!n && !want.some(w => norm(w) === n); };
export async function playRecorded(keys: string[], strict = false, onSeg?: (i: number) => void, onHad?: () => void): Promise<boolean> {
  const my = ++recSeq; stopRec(); recOn = false; recPending++;
  const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan).finally(() => { recPending--; }); if (my !== recSeq) return true;
  const valOf = (k: string) => voiceTextStale(k, m.meta) ? undefined : m.items?.[k]; if (strict && keys.some(k => !valOf(k))) return false;
  const steps: [string, number, number][] = [], base = vbase() + 'voice/'; let prevKey = '';
  for (let ki = 0; ki < keys.length; ki++) {
    const k = keys[ki], v = valOf(k), fs = (Array.isArray(v) ? v : v ? [v] : []).filter(f => typeof f === 'string' && f); if (!fs.length) continue;
    fs.forEach((f, i) => { const u = base + f; if (aLog) urlKey.set(u, k); steps.push([u, i ? VOICE_GAP_SEG_MS : !steps.length ? 0 : prevKey.endsWith('#stem') ? VOICE_GAP_STEM_MS : VOICE_GAP_OPT_MS, i ? -1 : ki]); }); prevKey = k; }
  if (!steps.length || my !== recSeq) return my !== recSeq;
  onHad?.(); cancelSys(); stopRec(); recOn = true; for (const [u] of steps) void loadBuf(u);
  try { for (let i = 0; i < steps.length; i++) {
    const [url, gap, sg] = steps[i]; if (gap) await new Promise(r => setTimeout(r, gap)); if (my !== recSeq) return true;
    const ok = await playOne(url, my, sg >= 0 && onSeg ? () => onSeg(sg) : undefined); if (my !== recSeq) return true; if (!ok && i === 0) return false; } return true;
  } finally { if (my === recSeq) recOn = false; } }
let promptIds: Record<string, string> = {}, normIds: Map<string, string> | null = null, maxPromptLen = 0;
export const registerPrompts = (m: Record<string, string>) => { promptIds = { ...promptIds, ...m }; normIds = null; };
function segmentKeys(text: string): string[] | null {
  if (!normIds) { normIds = new Map(); maxPromptLen = 0; for (const [t, id] of Object.entries(promptIds)) { const n = norm(t); if (n && !normIds.has(n)) { normIds.set(n, id); if (n.length > maxPromptLen) maxPromptLen = n.length; } } }
  const s = norm(text), n = s.length; if (!n) return null;
  const dist = new Int32Array(n + 1).fill(-1), prev = new Int32Array(n + 1), pick: string[] = []; dist[0] = 0;
  for (let i = 0; i < n; i++) if (dist[i] >= 0) for (let j = Math.min(n, i + maxPromptLen); j > i; j--) { const id = normIds.get(s.slice(i, j)); if (id && (dist[j] < 0 || dist[j] > dist[i] + 1)) { dist[j] = dist[i] + 1; prev[j] = i; pick[j] = id; } }
  if (dist[n] < 0) return null; const out: string[] = []; for (let c = n; c > 0; c = prev[c]) out.push('p:' + pick[c]); return out.reverse(); }
const keysFor = (text: string, o: SpeakOpt) => { const p = promptIds[text] ?? promptIds[text.trim()]; return o.keys ?? (o.id ? [voiceKey(o.id, 'stem')] : p ? ['p:' + p] : segmentKeys(text) ?? []); };
const testPlain = () => __TEST_HOOKS__ && !!win()?.__zyTestNoTts && !win()?.__zyTestTtsDetect, canSystem = (lang: string) => testPlain() ? !!synth : !!synth && ttsState !== 'none' && ttsState !== 'broken' && !(ttsState === 'nozh' && !/^en/.test(lang));
export function speak(text: string, lang = 'zh-CN', o: SpeakOpt = {}) {
  if (!audioPrefs.tts) return; if (prioOn && !o.prio) { prioNext = () => speak(text, lang, o); return; }
  const myPrio = o.prio ? ++prioSeq : 0, endPrio = () => { if (myPrio) prioDone(myPrio); };
  if (o.prio) { prioOn = true; prioNext = null; clearPrioTimer(); prioTimer = setTimeout(() => prioDone(myPrio), 8000); }
  const fallback = () => {
    let recHad = false; const mark = () => { recHad = true; }, seq0 = recSeq + 1, ks = keysFor(text, o);
    const job = o.alt ? playRecorded(ks, true, o.onSeg, mark).then(ok => ok || (recSeq === seq0 && playRecorded(o.alt!, false, undefined, mark))) : playRecorded(ks, !o.keys && !o.id, o.onSeg, mark);
    void job.then(ok => { endPrio(); if (!ok && __TEST_HOOKS__ && win()) (win().__zyMissLog ??= []).push(text); if (!ok) notify(recHad ? 'missing' : ttsState === 'nozh' ? 'novoice' : 'unavailable'); }); };
  const sp = speakable(text); if (!sp) { if (o.keys || o.id) fallback(); else endPrio(); return; } if (!canSystem(lang)) { fallback(); return; }
  const s = synth!, zh = !/^en/.test(lang); recSeq++; stopRec(); recOn = false; clearSysTimers(); s.cancel();
  const u = Object.assign(new SpeechSynthesisUtterance(sp), { lang: zh ? 'zh-CN' : 'en-US', rate: sysRate(), pitch: 1.1, volume: audioPrefs.volume });
  if (zh && zhVoice) u.voice = zhVoice; if (!testPlain() && zh && !zhVoice && s.getVoices().length > 0 && !noZhTold) { noZhTold = true; notify('novoice'); }
  let started = false; const mySys = ++sysSeq, est = sysEstimateMs(u.text, u.rate); activeUtt = u; sysOn = true;
  const done = () => { if (mySys !== sysSeq) return; clearSysTimers(); sysOn = false; sysUntil = 0; if (activeUtt === u) activeUtt = null; }, finish = () => { done(); endPrio(); };
  u.onstart = () => {
    started = true; ttsState = 'ok'; if (mySys !== sysSeq) return; sysOn = true; sysUntil = perf() + est;
    if (o.onSeg) segOffsets(o.segTexts ?? [text], u.rate).forEach((ms, i) => { if (!ms) o.onSeg!(i); else addSysTimer(() => { if (mySys === sysSeq) o.onSeg!(i); }, ms); });
    addSysTimer(() => { if (sysOn && mySys === sysSeq) finish(); }, est); };
  u.onend = finish; u.onerror = (ev: SpeechSynthesisErrorEvent) => { if (mySys !== sysSeq) return; done(); if (ev?.error === 'not-allowed') { notify('blocked'); endPrio(); } else if (!started && ev?.error !== 'interrupted' && ev?.error !== 'canceled') fallback(); else endPrio(); };
  try { s.speak(u); } catch { done(); fallback(); return; } addSysTimer(() => s.resume(), 250);
  if (!testPlain()) addSysTimer(() => { if (started || mySys !== sysSeq) return; if (ttsState !== 'ok' && sysOn && document.visibilityState === 'visible' && warmed) { ttsState = 'broken'; s.cancel(); done(); fallback(); } else if (sysOn) finish(); }, 1500); }
export const voiceBusy = () => audioPrefs.tts && !testPlain() && (recOn || sysOn || recPending > 0 || prioOn || synthBusy());
export const afterVoice = (minMs: number, maxMs: number, tailMs = 250): Promise<void> => new Promise(res => {
  const t0 = perf(); let q = 0;
  const tick = () => { const now = perf(), el = now - t0; if (el >= maxMs) return res(); q = voiceBusy() ? 0 : q || now; if (el >= minMs && q && now - q >= tailMs) return res(); setTimeout(tick, 100); };
  setTimeout(tick, Math.min(minMs, 100)); });
export const afterVoiceThen = (minMs: number, maxMs: number, f: () => void) => { let live = true; void afterVoice(minMs, maxMs).then(() => { if (live) f(); }); return () => { live = false; }; };
export async function speechMs(text: string, lang = 'zh-CN', o: SpeakOpt = {}): Promise<number> {
  const sp = audioPrefs.tts ? speakable(text) : ''; if (!audioPrefs.tts || (!sp && !o.keys?.length && !o.id)) return 0;
  const est = () => sysEstimateMs(sp || text, sysRate()); if (sp && canSystem(lang)) return est(); const keys = keysFor(text, o); if (!keys.length) return 0;
  const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan); let ms = 0, n = 0;
  for (const k of keys) { if (!m.items?.[k]) continue; const d = m.meta?.[k]?.duration; if (typeof d !== 'number' || !(d > 0)) return est(); ms += d * 1000 + (n++ ? VOICE_GAP_OPT_MS : 0); } return Math.round(ms); }
export const audioCtx = () => { if (sfxCtx?.state === 'closed') unlockAudio(); else resumeCtx(); return sfxCtx; };
function playTone(type: OscillatorType, f0: number, f1: number | null, dur: number, gain: number) {
  const c = audioCtx(); if (!c || c.state !== 'running' || !audioPrefs.sfx || audioPrefs.volume <= 0) return;
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== null) o.frequency.exponentialRampToValueAtTime(f1, t + dur - 0.05);
  g.gain.setValueAtTime(gain * audioPrefs.volume, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(c.destination); o.start(); o.stop(t + dur); }
export const softDong = () => playTone('sine', 330, 220, 0.35, 0.1), beep = (good: boolean) => playTone(good ? 'triangle' : 'sawtooth', good ? 880 : 220, null, 0.25, 0.08);
if (__TEST_HOOKS__ && win()) Object.assign(win(), { __zyAudio: audioState, __zySpeak: speak, __zyPrio: prioState });
