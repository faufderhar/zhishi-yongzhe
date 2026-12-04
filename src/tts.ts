const win = (): any => (typeof window !== 'undefined' ? window : null);
const synth: SpeechSynthesis | undefined = win()?.speechSynthesis;
let unlocked = false, warmed = false, noVoiceTold = false, kinderSpeech = false;
let sfxCtx: AudioContext | null = null, zhVoice: SpeechSynthesisVoice | null = null;
const pickVoice = () => { const vs = synth?.getVoices() ?? []; zhVoice = vs.find(v => /zh[-_]CN/i.test(v.lang)) ?? vs.find(v => /^zh/i.test(v.lang)) ?? null; };
const resumeCtx = () => { if (sfxCtx && sfxCtx.state !== 'running' && sfxCtx.state !== 'closed') void sfxCtx.resume().catch(() => {}); };
export function unlockAudio(e?: Event) {
  try {
    const AC = win()?.AudioContext || win()?.webkitAudioContext;
    if ((!sfxCtx || sfxCtx.state === 'closed') && AC) sfxCtx = new AC();
    if (sfxCtx && sfxCtx.state !== 'running' && sfxCtx.state !== 'closed') {
      resumeCtx();
      const src = sfxCtx.createBufferSource(); src.buffer = sfxCtx.createBuffer(1, 1, 22050); src.connect(sfxCtx.destination); src.start(0);
    }
  } catch { /* */ }
  if (synth && !warmed && (!e || e.type !== 'pointerdown' || (e as PointerEvent).pointerType === 'mouse')) {
    warmed = unlocked = true; const seq0 = sysSeq;
    queueMicrotask(() => { if (sysSeq !== seq0 || recSpeaking || sysSpeaking) return; try { pickVoice(); const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch { /* */ } });
  }
}
if (win()) for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) win().addEventListener(t, (ev: Event) => { if (ev.isTrusted && (!sfxCtx || sfxCtx.state !== 'running' || !warmed)) unlockAudio(ev); }, { capture: true, passive: true });
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { resumeCtx(); synth?.resume(); } });

export type TtsState = 'unknown' | 'ok' | 'none' | 'nozh' | 'broken';
let ttsState: TtsState = !synth ? 'none' : 'unknown';
export const ttsStatus = () => ttsState;
if (synth) {
  const sync = (changed = false) => {
    pickVoice(); const n = synth.getVoices().length;
    if (!n) { if (!changed && ttsState === 'unknown') ttsState = 'none'; return; }
    if (ttsState === 'none' || ttsState === 'nozh') ttsState = 'unknown';
    if (!zhVoice && ttsState === 'unknown') ttsState = 'nozh';
  };
  pickVoice(); synth.onvoiceschanged = () => sync(true); setTimeout(() => sync(), 2000);
}
export const audioState = () => ({ ctx: sfxCtx?.state ?? 'none', warmed, unlocked, tts: ttsState, voices: synth?.getVoices().length ?? 0, zh: zhVoice?.lang ?? null });
export const ttsSupported = () => !!synth, audioPrefs = { sfx: true, tts: true, volume: 0.8 }, hasVoice = () => audioPrefs.tts, noZhVoice = () => !!synth && synth.getVoices().length > 0 && !zhVoice;
const told = new Set<string>(), notify = (kind: 'novoice' | 'blocked' | 'unavailable' | 'missing') => { if (!told.has(kind)) { told.add(kind); try { win()?.dispatchEvent(new CustomEvent('zy-tts-issue', { detail: kind })); } catch { /* */ } } };

export const SYS_RATE = 0.9, K_VOICE_SPEED = 1.0, K_VOICE_SPEED_OLD = 1.5;
export const VOICE_GAP_STEM_MS = 200, VOICE_GAP_OPT_MS = 100, VOICE_GAP_SEG_MS = 120, VOICE_START_MS = 1200, VOICE_TAIL_MS = 300, VOICE_CAP_MS = 15000;
export const setKinderSpeech = (on: boolean) => { kinderSpeech = on; }, sysRate = () => kinderSpeech ? SYS_RATE * K_VOICE_SPEED / K_VOICE_SPEED_OLD : SYS_RATE;
export const voiceKey = (id: string, part: 'stem' | `opt${number}`) => `${id}#${part}`;
export function speakable(t: string) {
  if (t.includes('$')) t = t.replace(/\\\$/g, '\u0000').replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$]*\$/g, ' ').replace(/\u0000/g, '美元');
  t = t.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '');
  if (t.includes('_') || t.includes('＿')) t = t.replace(/[_＿]{2,}/g, '空格');
  t = t.replace(/？/g, '？ ').trim();
  return /^[\u25A0-\u25FF\s]*$/.test(t) ? '' : t;
}
export const sysEstimateMs = (text: string, rate: number) => Math.min(VOICE_CAP_MS, Math.round(((text.match(/[\u4e00-\u9fff]/g) ?? []).length / 4 + (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length / 2.5) * 1000 / (rate || 1)) + 1500);
export const segOffsets = (segTexts: string[], rate: number) => { const out: number[] = []; let t = 0; for (const x of segTexts) { out.push(t); t += Math.max(0, sysEstimateMs(x, rate) - 1500) + VOICE_GAP_OPT_MS; } return out; };

let recSpeaking = false, sysSpeaking = false, sysUntil = 0, sysSeq = 0, recPending = 0, recSeq = 0;
let recEl: HTMLAudioElement | null = null, recSrc: AudioBufferSourceNode | null = null, recAbort: (() => void) | null = null, activeUtt: SpeechSynthesisUtterance | null = null;
let prioBusy = false, prioPending: (() => void) | null = null, prioSeq = 0, prioTimer: ReturnType<typeof setTimeout> | undefined;
const sysTimers = new Set<ReturnType<typeof setTimeout>>();
const addSysTimer = (fn: () => void, ms: number) => { const id = setTimeout(() => { sysTimers.delete(id); fn(); }, ms); sysTimers.add(id); return id; };
const clearSysTimers = () => { for (const id of sysTimers) clearTimeout(id); sysTimers.clear(); };
const clearPrioTimer = () => { if (prioTimer !== undefined) { clearTimeout(prioTimer); prioTimer = undefined; } };
const cancelSys = () => { sysSeq++; clearSysTimers(); synth?.cancel(); sysSpeaking = false; sysUntil = 0; activeUtt = null; };
const stopRec = () => { const f = recAbort; recAbort = null; f?.(); recEl?.pause(); recEl = null; try { recSrc?.stop(); } catch { /* */ } recSrc = null; };
const prioDone = (my: number) => { if (my !== prioSeq || !prioBusy) return; prioBusy = false; clearPrioTimer(); const f = prioPending; prioPending = null; f?.(); };
export const prioState = () => ({ busy: prioBusy, pending: !!prioPending });
export function setAudioPrefs(p: Partial<typeof audioPrefs>) {
  Object.assign(audioPrefs, p);
  if (p.tts === false) { recSeq++; stopRec(); cancelSys(); recSpeaking = false; prioBusy = false; prioPending = null; clearPrioTimer(); }
}
const synthBusy = () => !!synth?.speaking && ttsState === 'ok' && (typeof performance === 'undefined' ? 0 : performance.now()) < sysUntil;
export const isSpeaking = () => audioPrefs.tts && (recSpeaking || sysSpeaking || synthBusy()) && !(__TEST_HOOKS__ && win()?.__zyTestNoTts);

interface VoiceMan { items?: Record<string, string | string[]>; meta?: Record<string, { duration?: number; text?: string } | undefined> }
let voiceMan: Promise<VoiceMan> | null = null;
const vbase = () => (typeof document !== 'undefined' ? (document.baseURI || '/') : '/').replace(/[^/]*$/, '');
export const voiceManifest = () => (voiceMan ??= (typeof fetch === 'undefined' ? Promise.resolve({}) : fetch(vbase() + 'voice/manifest.json').then(r => r.ok ? r.json() : (voiceMan = null, {})).catch(() => (voiceMan = null, {}))).then(m => (m && typeof m === 'object' ? m : {}) as VoiceMan));
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => new Promise<T>(res => { const t = setTimeout(() => res(fallback), ms); p.then(v => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); }); });

type ALog = { ev: string; key: string; url: string; t: number; state: string; dur?: number };
const aLog: ALog[] | null = __TEST_HOOKS__ && win() ? (win().__zyAudioLog = []) : null;
const recLog: { url: string; t: number; dur: number }[] | null = __TEST_HOOKS__ && win() ? (win().__zyRecLog = []) : null;
const urlKey = new Map<string, string>(), bufCache = new Map<string, Promise<AudioBuffer | null>>();
const alog = (ev: string, url: string, dur?: number) => { aLog?.push({ ev, key: urlKey.get(url) ?? '', url: url.split('/').pop() ?? url, t: performance.now(), state: sfxCtx?.state ?? 'none', dur }); };
let bufCtx: AudioContext | null = null;
const loadBuf = (url: string) => {
  const ctx = sfxCtx; if (!ctx || ctx.state === 'closed' || typeof fetch === 'undefined') return Promise.resolve(null);
  if (bufCtx !== ctx) { bufCache.clear(); bufCtx = ctx; }
  let p = bufCache.get(url);
  if (!p) {
    p = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))
      .then(b => new Promise<AudioBuffer>((res, rej) => { const ret = ctx.decodeAudioData(b, res, rej); ret?.catch?.(() => {}); }))
      .then(d => (alog('decode', url, d.duration), d)).catch(() => (alog('decode-fail', url), bufCache.delete(url), null));
    bufCache.set(url, p); if (bufCache.size > 60) bufCache.delete(bufCache.keys().next().value as string);
  }
  return p;
};

type MediaLike = { play(): Promise<void> | void; pause(): void; duration?: number; currentTime?: number; playbackRate?: number; onplaying?: unknown; ondurationchange?: unknown; onended?: unknown; onerror?: unknown; onabort?: unknown };
type CtxLike = { state: string; currentTime: number; destination: AudioNode; createBufferSource(): AudioBufferSourceNode; createGain(): GainNode };
export function watchMedia(el: MediaLike, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> {
  return new Promise(res => {
    let over = false, began = false, t1: ReturnType<typeof setTimeout> | undefined, t2: ReturnType<typeof setTimeout> | undefined;
    const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(t1); clearTimeout(t2); el.onplaying = el.ondurationchange = el.onended = el.onerror = el.onabort = null; if (!v) { try { el.pause(); } catch { /* */ } } log?.(ev); res(v); };
    const arm = () => { clearTimeout(t2); const d = el.duration, left = typeof d === 'number' && Number.isFinite(d) && d > 0 ? Math.max(0, d - (el.currentTime || 0)) * 1000 / (el.playbackRate || 1) : VOICE_START_MS; t2 = setTimeout(() => fin(true, 'el-timeout'), Math.min(VOICE_CAP_MS, left + VOICE_TAIL_MS)); };
    const begin = () => { if (over || began) return; began = true; clearTimeout(t1); log?.('el-start'); arm(); };
    onAbort?.(() => fin(false, 'el-abort')); t1 = setTimeout(() => fin(false, 'el-nostart'), VOICE_START_MS);
    el.onplaying = begin; el.ondurationchange = () => { if (!over && began) arm(); }; el.onended = () => fin(true, 'el-end'); el.onerror = () => fin(false, 'el-error'); el.onabort = () => fin(false, 'el-abort');
    try { const p = el.play(); p?.then?.(begin, () => fin(false, 'el-blocked')); } catch { fin(false, 'el-blocked'); }
  });
}
export function playBuf(ctx: CtxLike, buf: { duration: number }, onStart?: (src: AudioBufferSourceNode) => void, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> {
  return new Promise(res => {
    const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = audioPrefs.volume; src.buffer = buf as AudioBuffer; src.connect(g).connect(ctx.destination);
    let over = false, t1: ReturnType<typeof setTimeout> | undefined, t2: ReturnType<typeof setTimeout> | undefined;
    const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(t1); clearTimeout(t2); if (!v) { try { src.stop(); } catch { /* */ } } if (recSrc === src) recSrc = null; log?.(ev); res(v); };
    onAbort?.(() => fin(false, 'abort')); src.onended = () => fin(true, 'end');
    const ct0 = ctx.currentTime; try { src.start(); } catch { fin(false, 'start-fail'); return; }
    onStart?.(src); const stalled = () => ctx.state !== 'running' || ctx.currentTime - ct0 < 0.05;
    t1 = setTimeout(() => fin(!stalled(), stalled() ? 'stalled' : 'timeout'), Math.min(VOICE_CAP_MS, buf.duration * 1000 + VOICE_TAIL_MS));
    t2 = setTimeout(() => { if (stalled()) fin(false, 'stalled'); }, Math.min(VOICE_START_MS, Math.max(250, buf.duration * 1000)));
  });
}
const playEl = (url: string, my: number, onStart?: () => void) => {
  if (my !== recSeq) return Promise.resolve(false);
  const el = new Audio(url); recEl = el; el.volume = audioPrefs.volume; let st = false;
  return watchMedia(el, ev => { alog(ev, url); if (ev === 'el-start' && !st) { st = true; onStart?.(); } }, f => { recAbort = f; }).finally(() => { if (recEl === el) recEl = null; });
};
const playOne = async (url: string, my: number, onStart?: () => void): Promise<boolean> => {
  if (my !== recSeq) return false;
  const ctx = sfxCtx; if (!ctx || ctx.state !== 'running') return playEl(url, my, onStart);
  const buf = await within(loadBuf(url), VOICE_START_MS, null); if (my !== recSeq) return false; if (!buf) return playEl(url, my, onStart);
  return playBuf(ctx, buf, src => { recSrc = src; onStart?.(); recLog?.push({ url, t: performance.now(), dur: buf.duration }); alog('start', url, buf.duration); }, ev => alog(ev, url), f => { recAbort = f; });
};

const norm = (t: string) => t.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, ''), expectTexts = new Map<string, string[]>();
export const expectVoiceText = (key: string, ...texts: (string | null | undefined)[]) => { const t = texts.filter((x): x is string => !!x); if (t.length) expectTexts.set(key, t); return key; };
export const voiceTextStale = (key: string, meta: VoiceMan['meta']) => { const want = expectTexts.get(key), mt = meta?.[key]?.text; if (!want || typeof mt !== 'string') return false; const n = norm(mt); return !!n && !want.some(w => norm(w) === n); };
export async function playRecorded(keys: string[], strict = false, onSeg?: (i: number) => void, onHad?: () => void): Promise<boolean> {
  const my = ++recSeq; stopRec(); recSpeaking = false; recPending++;
  let items: Record<string, string | string[]>, meta: VoiceMan['meta'];
  try { const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan); if (my !== recSeq) return true; items = m.items ?? {}; meta = m.meta; } finally { recPending--; }
  const valOf = (k: string) => voiceTextStale(k, meta) ? undefined : items[k];
  if (strict && keys.some(k => !valOf(k))) return false;
  const steps: { url: string; gap: number; seg: number }[] = [], base = vbase() + 'voice/'; let prevKey = '';
  for (let ki = 0; ki < keys.length; ki++) {
    const k = keys[ki], v = valOf(k), fs = (Array.isArray(v) ? v : v ? [v] : []).filter(f => typeof f === 'string' && f);
    if (!fs.length) continue;
    fs.forEach((f, i) => { const u = base + f; if (aLog) urlKey.set(u, k); steps.push({ url: u, gap: i ? VOICE_GAP_SEG_MS : !steps.length ? 0 : prevKey.endsWith('#stem') ? VOICE_GAP_STEM_MS : VOICE_GAP_OPT_MS, seg: i ? -1 : ki }); });
    prevKey = k;
  }
  if (!steps.length || my !== recSeq) return my !== recSeq;
  onHad?.(); cancelSys(); stopRec(); recSpeaking = true; steps.forEach(st => { void loadBuf(st.url); });
  try {
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].gap) await new Promise(r => setTimeout(r, steps[i].gap));
      if (my !== recSeq) return true;
      const sg = steps[i].seg, ok = await playOne(steps[i].url, my, sg >= 0 && onSeg ? () => onSeg(sg) : undefined);
      if (my !== recSeq) return true; if (!ok && i === 0) return false;
    }
    return true;
  } finally { if (my === recSeq) recSpeaking = false; }
}

let promptIds: Record<string, string> = {}, normIds: Map<string, string> | null = null, maxPromptLen = 0;
export const registerPrompts = (m: Record<string, string>) => { promptIds = { ...promptIds, ...m }; normIds = null; };
function segmentKeys(text: string): string[] | null {
  if (!normIds) { normIds = new Map(); maxPromptLen = 0; for (const [t, id] of Object.entries(promptIds)) { const n = norm(t); if (n && !normIds.has(n)) { normIds.set(n, id); if (n.length > maxPromptLen) maxPromptLen = n.length; } } }
  const s = norm(text), n = s.length; if (!n) return null;
  const dist = new Int32Array(n + 1).fill(-1), prev = new Int32Array(n + 1), pick: (string | undefined)[] = Array(n + 1); dist[0] = 0;
  for (let i = 0; i < n; i++) { const d0 = dist[i]; if (d0 < 0) continue; for (let j = Math.min(n, i + maxPromptLen); j > i; j--) { const id = normIds.get(s.slice(i, j)); if (id && (dist[j] < 0 || dist[j] > d0 + 1)) { dist[j] = d0 + 1; prev[j] = i; pick[j] = id; } } }
  if (dist[n] < 0) return null;
  const out: string[] = []; for (let cur = n; cur > 0; cur = prev[cur]) out.push('p:' + pick[cur]); return out.reverse();
}
const keysFor = (text: string, o: { id?: string; keys?: string[]; alt?: string[] }) => o.keys ?? (o.id ? [voiceKey(o.id, 'stem')] : promptIds[text] ? ['p:' + promptIds[text]] : promptIds[text.trim()] ? ['p:' + promptIds[text.trim()]] : segmentKeys(text) ?? []);
const testPlain = () => __TEST_HOOKS__ && !!win()?.__zyTestNoTts && !win()?.__zyTestTtsDetect;
const canSystem = (lang: string) => testPlain() ? !!synth : !!synth && ttsState !== 'none' && ttsState !== 'broken' && !(ttsState === 'nozh' && !/^en/.test(lang));

export function speak(text: string, lang = 'zh-CN', o: { id?: string; keys?: string[]; alt?: string[]; prio?: boolean; onSeg?: (i: number) => void; segTexts?: string[] } = {}) {
  if (!audioPrefs.tts) return;
  if (prioBusy && !o.prio) { prioPending = () => speak(text, lang, o); return; }
  const myPrio = o.prio ? ++prioSeq : 0;
  if (o.prio) { prioBusy = true; prioPending = null; clearPrioTimer(); prioTimer = setTimeout(() => prioDone(myPrio), 8000); }
  const endPrio = () => { if (myPrio) prioDone(myPrio); };
  const fallback = () => {
    let recHad = false; const markHad = () => { recHad = true; }, seqAtStart = recSeq + 1;
    void (o.alt ? playRecorded(keysFor(text, o), true, o.onSeg, markHad).then(ok => ok || (recSeq === seqAtStart && playRecorded(o.alt!, false, undefined, markHad))) : playRecorded(keysFor(text, o), !o.keys && !o.id, o.onSeg, markHad))
      .then(ok => { endPrio(); if (!ok && __TEST_HOOKS__ && win()) (win().__zyMissLog ??= []).push(text); if (!ok) notify(recHad ? 'missing' : ttsState === 'nozh' ? 'novoice' : 'unavailable'); });
  };
  const sp = speakable(text);
  if (!sp) { if (o.keys || o.id) fallback(); else endPrio(); return; }
  if (!canSystem(lang)) { fallback(); return; }
  recSeq++; stopRec(); recSpeaking = false; clearSysTimers(); synth!.cancel();
  const u = new SpeechSynthesisUtterance(sp); u.lang = /^en/.test(lang) ? 'en-US' : 'zh-CN';
  if (u.lang === 'zh-CN' && zhVoice) u.voice = zhVoice;
  u.rate = sysRate(); u.pitch = 1.1; u.volume = audioPrefs.volume;
  if (!testPlain() && u.lang === 'zh-CN' && !zhVoice && synth!.getVoices().length > 0 && !noVoiceTold) { noVoiceTold = true; notify('novoice'); }
  let started = false; const mySys = ++sysSeq, est = sysEstimateMs(u.text, u.rate); activeUtt = u; sysSpeaking = true;
  const done = () => { if (mySys !== sysSeq) return; clearSysTimers(); sysSpeaking = false; sysUntil = 0; if (activeUtt === u) activeUtt = null; };
  u.onstart = () => {
    started = true; ttsState = 'ok'; if (mySys !== sysSeq) return; sysSpeaking = true; sysUntil = performance.now() + est;
    if (o.onSeg) segOffsets(o.segTexts ?? [text], u.rate).forEach((ms, i) => { if (!ms) o.onSeg!(i); else addSysTimer(() => { if (mySys === sysSeq) o.onSeg!(i); }, ms); });
    addSysTimer(() => { if (sysSpeaking && mySys === sysSeq) { done(); endPrio(); } }, est);
  };
  u.onend = () => { done(); endPrio(); };
  u.onerror = (ev: SpeechSynthesisErrorEvent) => { if (mySys !== sysSeq) return; done(); if (ev?.error === 'not-allowed') { notify('blocked'); endPrio(); } else if (!started && ev?.error !== 'interrupted' && ev?.error !== 'canceled') fallback(); else endPrio(); };
  try { synth!.speak(u); } catch { done(); fallback(); return; }
  addSysTimer(() => synth!.resume(), 250);
  if (!testPlain()) addSysTimer(() => { if (started || mySys !== sysSeq) return; if (ttsState !== 'ok' && sysSpeaking && document.visibilityState === 'visible' && warmed) { ttsState = 'broken'; synth!.cancel(); done(); fallback(); } else if (sysSpeaking) { done(); endPrio(); } }, 1500);
}

export const voiceBusy = () => audioPrefs.tts && !testPlain() && (recSpeaking || sysSpeaking || recPending > 0 || prioBusy || synthBusy());
export const afterVoice = (minMs: number, maxMs: number, tailMs = 250): Promise<void> => {
  const t0 = performance.now();
  return new Promise(res => { let q = 0; const tick = () => { const now = performance.now(), el = now - t0; if (el >= maxMs) return res(); if (voiceBusy()) q = 0; else if (!q) q = now; if (el >= minMs && q && now - q >= tailMs) return res(); setTimeout(tick, 100); }; setTimeout(tick, Math.min(minMs, 100)); });
};
export const afterVoiceThen = (minMs: number, maxMs: number, f: () => void) => { let live = true; void afterVoice(minMs, maxMs).then(() => { if (live) f(); }); return () => { live = false; }; };
export async function speechMs(text: string, lang = 'zh-CN', o: { id?: string; keys?: string[] } = {}): Promise<number> {
  if (!audioPrefs.tts) return 0;
  const sp = speakable(text); if (!sp && !o.keys?.length && !o.id) return 0;
  const est = () => sysEstimateMs(sp || text, sysRate());
  if (sp && canSystem(lang)) return est();
  const keys = keysFor(text, o); if (!keys.length) return 0;
  const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan); let ms = 0, n = 0;
  for (const k of keys) { if (!m.items?.[k]) continue; const d = m.meta?.[k]?.duration; if (typeof d !== 'number' || !(d > 0)) return est(); ms += d * 1000 + (n ? VOICE_GAP_OPT_MS : 0); n++; }
  return Math.round(ms);
}
export const audioCtx = () => { if (sfxCtx?.state === 'closed') unlockAudio(); else resumeCtx(); return sfxCtx; };
function playTone(type: OscillatorType, f0: number, f1: number | null, dur: number, gain: number) {
  const c = audioCtx(); if (!c || c.state !== 'running' || !audioPrefs.sfx || audioPrefs.volume <= 0) return;
  const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, c.currentTime);
  if (f1 !== null) o.frequency.exponentialRampToValueAtTime(f1, c.currentTime + dur - 0.05);
  g.gain.setValueAtTime(gain * audioPrefs.volume, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
}
export const softDong = () => playTone('sine', 330, 220, 0.35, 0.1), beep = (good: boolean) => playTone(good ? 'triangle' : 'sawtooth', good ? 880 : 220, null, 0.25, 0.08);
if (__TEST_HOOKS__ && win()) Object.assign(win(), { __zyAudio: audioState, __zySpeak: speak, __zyPrio: prioState });
