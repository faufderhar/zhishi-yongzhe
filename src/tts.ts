let unlocked = false;
let sfxCtx: AudioContext | null = null;
let zhVoice: SpeechSynthesisVoice | null = null;
const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
function pickVoice() {
  const vs = synth?.getVoices() ?? [];
  zhVoice = vs.find(v => /zh[-_]CN/i.test(v.lang)) ?? vs.find(v => /^zh/i.test(v.lang)) ?? null;
}
if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
/* r15.4 安卓真机没声音（根因）：以前只在第一次 pointerdown 里建 AudioContext + 空朗读，并且只试一次。
   规范里触屏的 pointerdown 不算「用户激活」（只有 pointerup / touchend / click / keydown 算），安卓 Chrome 上
   这时建的 AudioContext 一直是 suspended，空朗读也被拒，之后再也不重试 → 音效全静音。桌面用鼠标，pointerdown 算激活，所以测不出来。
   现在：每次手势（pointerdown/pointerup/touchend/click/keydown）都检查，AudioContext 没在跑就 resume + 播一个静音样本，直到真正 running；
   朗读预热在第一个算激活的手势里做；切回前台也 resume。 */
let warmed = false;
const activating = (e?: Event) => !e || e.type !== 'pointerdown' || (e as PointerEvent).pointerType === 'mouse';
export function unlockAudio(e?: Event) {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if ((!sfxCtx || sfxCtx.state === 'closed') && AC) sfxCtx = new AC();
    if (sfxCtx && sfxCtx.state !== 'running' && sfxCtx.state !== 'closed') {
      void sfxCtx.resume().catch(() => {});
      const b = sfxCtx.createBuffer(1, 1, 22050), src = sfxCtx.createBufferSource(); src.buffer = b; src.connect(sfxCtx.destination); src.start(0);
    }
  } catch { /* */ }
  if (synth && !warmed && activating(e)) {
    warmed = true; unlocked = true;
    const seq0 = sysSeq;
    queueMicrotask(() => {
      if (sysSeq !== seq0 || recSpeaking || sysSpeaking) return;
      try { pickVoice(); const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch { /* */ }
    });
  }
}
if (typeof window !== 'undefined') for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(t, ev => { if (ev.isTrusted && (!sfxCtx || sfxCtx.state !== 'running' || !warmed)) unlockAudio(ev); }, { capture: true, passive: true });
export const audioState = () => ({ ctx: sfxCtx?.state ?? 'none', warmed, unlocked, tts: ttsState, voices: synth?.getVoices().length ?? 0, zh: zhVoice?.lang ?? null });
/** r15.4：朗读出问题时通知界面（没有中文语音 / 被浏览器拦了），不再静悄悄失败 */
/* r15.4：每种问题本次打开只提示一次（不每题弹一次盖住题目）；提示条几秒后自己收起（App） */
const told = new Set<string>();
const notify = (kind: 'novoice' | 'blocked' | 'unavailable' | 'missing') => { if (told.has(kind)) return; told.add(kind); try { window.dispatchEvent(new CustomEvent('zy-tts-issue', { detail: kind })); } catch { /* */ } };
let noVoiceTold = false;
export const ttsSupported = () => !!synth;
/** 家长页「音效」「朗读」开关 + 音量（技术QA P3-4） */
export const audioPrefs = { sfx: true, tts: true, volume: 0.8 };
export function setAudioPrefs(p: Partial<typeof audioPrefs>) {
  Object.assign(audioPrefs, p);
  if (p.tts === false) {
    recSeq++; stopRec(); sysSeq++; clearSysTimers(); synth?.cancel(); recSpeaking = false; sysSpeaking = false; sysUntil = 0; activeUtt = null; prioBusy = false; prioPending = null;
    if (prioTimer !== undefined) { clearTimeout(prioTimer); prioTimer = undefined; }
  }
}
/** 有可用中文语音才显示 🔊（voices 异步加载，未加载完时先当有） */
/** 显示 🔊：系统朗读可能可用，或者有录音退路（点了没声音会出提示） */
export const hasVoice = () => audioPrefs.tts;
export const noZhVoice = () => !!synth && synth.getVoices().length > 0 && !zhVoice;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (sfxCtx && sfxCtx.state !== 'closed') void sfxCtx.resume().catch(() => {}); synth?.resume(); } });
/** 把 emoji 去掉、符号读法友好化 */
export function speakable(t: string) {
  // 公式段（$$…$$、$…$，\$ 为字面美元符号）不朗读，其余照读（技术QA P3-5）
  t = t.replace(/\\\$/g, '\u0000').replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$]*\$/g, ' ').replace(/\u0000/g, '美元');
  t = t.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/[_＿]{2,}/g, '空格').replace(/？/g, '？ ').trim();
  // r15.4.4：只有几何图形符号（▭ 等，U+25A0–25FF，不算 emoji）的选项和 🔺⚪ 一样不朗读（KC-028 选项「▭」）
  return /^[\u25A0-\u25FF\s]*$/.test(t) ? '' : t;
}
let recSpeaking = false;
let sysSpeaking = false;
/* r16.2：系统朗读「在读」只信到预计读完的时间（sysUntil）。没有输出设备时有的浏览器 speechSynthesis.speaking 一直是 true、onend 永远不来，
   以前 voiceBusy / isSpeaking 直接看 synth.speaking → 一直「在说话」（答题计时也一直停着）。 */
let sysUntil = 0; let sysSeq = 0;
const synthBusy = () => !!synth?.speaking && ttsState === 'ok' && (typeof performance === 'undefined' ? 0 : performance.now()) < sysUntil;
/** 系统朗读预计时长（毫秒）：汉字约 4 字 / 秒 × 语速，英文按词；+1.5 s 余量，最多 VOICE_CAP_MS */
export const sysEstimateMs = (text: string, rate: number) => { const zh = (text.match(/[\u4e00-\u9fff]/g) ?? []).length, words = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length;
  return Math.min(VOICE_CAP_MS, Math.round((zh / 4 + words / 2.5) * 1000 / (rate || 1)) + 1500); };
/* r15.4.4 音频设计：小班录音语速 1.5 → 1.2（zf_002）。r17.5：幼儿园录音 zf_003@1.0，系统朗读退路同步：0.9 × 1.0 / 1.5 = 0.6。App 按当前档案的学段设 */
export const SYS_RATE = 0.9, K_VOICE_SPEED = 1.0, K_VOICE_SPEED_OLD = 1.5;
let kinderSpeech = false;
export const setKinderSpeech = (on: boolean) => { kinderSpeech = on; };
export const sysRate = () => kinderSpeech ? SYS_RATE * K_VOICE_SPEED / K_VOICE_SPEED_OLD : SYS_RATE;
let recPending = 0;   // playRecorded 还在查 manifest（还没开始播）
/** 正在朗读（朗读时答题计时暂停，策划 r7） */
export const isSpeaking = () => audioPrefs.tts && (recSpeaking || sysSpeaking || synthBusy()) && !(__TEST_HOOKS__ && typeof window !== 'undefined' && (window as unknown as { __zyTestNoTts?: boolean }).__zyTestNoTts);
/* r15.4 华为平板（华为浏览器 / 鸿蒙）：speechSynthesis 可能没有、没有中文语音、或 speak() 根本不开始。
   能力检测：没有 speechSynthesis → none；voiceschanged 后 / 2 秒后仍 0 个语音 → none；有语音但没有中文 → nozh；
   speak() 1.5 秒内没有 onstart → broken（本次会话不再用系统朗读）。
   退路：录音文件（public/voice/manifest.json：题号 / 文字 → 文件，按需加载，Service Worker 运行时缓存 zy-voice）；
   都没有 → 界面提示「这台平板暂时不能朗读」（zy-tts-issue 事件），不再静悄悄失败。 */
export type TtsState = 'unknown' | 'ok' | 'none' | 'nozh' | 'broken';
let ttsState: TtsState = !synth ? 'none' : 'unknown';
export const ttsStatus = () => ttsState;
if (synth) { const chk = () => { const n = synth.getVoices().length; if (n === 0) { if (ttsState === 'unknown') ttsState = 'none'; } else { pickVoice(); if (!zhVoice && (ttsState === 'unknown' || ttsState === 'none')) ttsState = 'nozh'; else if (zhVoice && (ttsState === 'none' || ttsState === 'nozh')) ttsState = 'unknown'; } };
  synth.addEventListener?.('voiceschanged', () => { pickVoice(); if (synth.getVoices().length) { if (ttsState === 'none' || ttsState === 'nozh') ttsState = 'unknown'; chk(); } }); setTimeout(chk, 2000); }
/* 录音规格（音频设计）：mp3 单声道 24 kHz 40 kbps，放 public/voice/（CREDITS.md 写来源 / 授权），由 /workspace/tts/batch.py 生成。
   题干和每个选项是单独的文件（点选项单独听）。文件本身带 50 ms 头 / 150 ms 尾静音，所以播放器只补：题干 → 选项 200 ms，选项之间 100 ms；
   同一题干的中英文分段：batch.py 合成在一个文件里（中间 120 ms）；如果 manifest 给的是分段文件数组，播放器在分段之间插 120 ms。
   常用提示语（答对、再试试…）共用文件。小班不再降 6 dB。
   manifest：items 的键 = 「题号#stem」「题号#optN」（N = 原始选项序号）「p:提示语 id」→ 文件名（相对 voice/，或分段文件名数组）；meta 只给生成脚本用。
   manifest 不存在 / 为空时照常工作（全部走系统朗读或提示）。 */
interface VoiceMan { items?: Record<string, string | string[]>; meta?: Record<string, { duration?: number; text?: string } | undefined> }
let voiceMan: Promise<VoiceMan> | null = null;
const vbase = () => (typeof document !== 'undefined' ? (document.baseURI || '/') : '/').replace(/[^/]*$/, '');
export function voiceManifest() { return voiceMan ??= (typeof fetch === 'undefined' ? Promise.resolve({}) : fetch(vbase() + 'voice/manifest.json').then(r => { if (!r.ok) { voiceMan = null; return {}; } return r.json(); }).catch(() => { voiceMan = null; return {}; })).then(m => (m && typeof m === 'object' ? m : {}) as VoiceMan); }
export const VOICE_GAP_STEM_MS = 200, VOICE_GAP_OPT_MS = 100, VOICE_GAP_SEG_MS = 120;
export const voiceKey = (id: string, part: 'stem' | `opt${number}`) => `${id}#${part}`;
let recEl: HTMLAudioElement | null = null; let recSeq = 0; let recSrc: AudioBufferSourceNode | null = null;
let activeUtt: SpeechSynthesisUtterance | null = null;
/* r15.4：有已解锁的 AudioContext 时用 fetch + decodeAudioData 播（不发 Range 请求 → 整个 200 响应进 SW 缓存 zy-voice，离线也能播；
   停顿按毫秒准；和音效同一个已解锁的 context，不受 <audio> 自动播放限制）。没有 context 才退回 <audio>。 */
const bufCache = new Map<string, Promise<AudioBuffer | null>>();
let bufCtx: AudioContext | null = null;
const loadBuf = (url: string) => { const ctx = sfxCtx; if (!ctx || ctx.state === 'closed' || typeof fetch === 'undefined') return Promise.resolve(null); if (bufCtx !== ctx) { bufCache.clear(); bufCtx = ctx; } let p = bufCache.get(url); if (!p) { p = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))).then(b => new Promise<AudioBuffer>((res, rej) => { const ret = ctx.decodeAudioData(b, res, rej); if (ret && typeof ret.catch === 'function') ret.catch(() => {}); })).then(d => { if (aLog) alog('decode', url, d.duration); return d; }).catch(() => { if (aLog) alog('decode-fail', url); bufCache.delete(url); return null; }); bufCache.set(url, p); if (bufCache.size > 60) bufCache.delete(bufCache.keys().next().value as string); } return p; };
/* r16.2 小萌新（没有声卡 / 静音平板 / 蓝牙断开）：播放永远不能卡住流程。以前 <audio> 只等 ended / error，
   play() 一直 pending、没有输出设备、AudioContext 卡在 suspended 时这句永远「在播」，答对后要等到 8 / 10 秒的上限才出下一题。
   现在每段录音都有看门狗：VOICE_START_MS 内没开始播（没有 playing / currentTime 不走）→ 当作放不出来（false）；
   开始播了 → 最多等「片长 + VOICE_TAIL_MS」（不超过 VOICE_CAP_MS），收不到 ended 也照样往下走。 */
export const VOICE_START_MS = 1200, VOICE_TAIL_MS = 300, VOICE_CAP_MS = 15000;
type MediaLike = { play(): Promise<void> | void; pause(): void; duration?: number; currentTime?: number; playbackRate?: number;
  onplaying?: unknown; ondurationchange?: unknown; onended?: unknown; onerror?: unknown; onabort?: unknown };
/** 放一段 <audio>（或同接口的对象）：ended → true；出错 / 被拒 / VOICE_START_MS 内没开始 → false；
    开始（playing 事件或 play() 兑现）后最多等「剩余片长 + VOICE_TAIL_MS」，片长未知按 VOICE_START_MS + VOICE_TAIL_MS */
export function watchMedia(el: MediaLike, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> {
  return new Promise<boolean>(res => {
    let over = false, began = false; let tStart: ReturnType<typeof setTimeout> | undefined, tEnd: ReturnType<typeof setTimeout> | undefined;
    const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(tStart); clearTimeout(tEnd); el.onplaying = el.ondurationchange = el.onended = el.onerror = el.onabort = null; if (!v) { try { el.pause(); } catch { /* */ } } log?.(ev); res(v); };
    onAbort?.(() => fin(false, 'el-abort'));
    const arm = () => { clearTimeout(tEnd); const d = el.duration; const left = typeof d === 'number' && Number.isFinite(d) && d > 0 ? Math.max(0, d - (el.currentTime || 0)) * 1000 / (el.playbackRate || 1) : VOICE_START_MS;
      tEnd = setTimeout(() => fin(true, 'el-timeout'), Math.min(VOICE_CAP_MS, left + VOICE_TAIL_MS)); };
    const begin = () => { if (over || began) return; began = true; clearTimeout(tStart); log?.('el-start'); arm(); };
    tStart = setTimeout(() => fin(false, 'el-nostart'), VOICE_START_MS);
    el.onplaying = begin;
    el.ondurationchange = () => { if (!over && began) arm(); };
    el.onended = () => fin(true, 'el-end');
    el.onerror = () => fin(false, 'el-error');
    el.onabort = () => fin(false, 'el-abort');
    try { const p = el.play(); if (p && typeof p.then === 'function') p.then(begin, () => fin(false, 'el-blocked')); } catch { fin(false, 'el-blocked'); }
  });
}
/** 限时等一个 promise：超时返回 fallback（原 promise 照常继续，结果留给下次用） */
export const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => new Promise<T>(res => { const t = setTimeout(() => res(fallback), ms); p.then(v => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); }); });
let recAbort: (() => void) | null = null;
const playEl = (url: string, my: number, onStart?: () => void) => { if (my !== recSeq) return Promise.resolve(false); const el = new Audio(url); recEl = el; el.volume = audioPrefs.volume; let st = false; return watchMedia(el, ev => { if (aLog) alog(ev, url); if (ev === 'el-start' && !st) { st = true; onStart?.(); } }, f => { recAbort = f; }).finally(() => { if (recEl === el) recEl = null; }); };
const playOne = async (url: string, my: number, onStart?: () => void): Promise<boolean> => {
  if (my !== recSeq) return false;
  const ctx = sfxCtx; if (!ctx || ctx.state !== 'running') return playEl(url, my, onStart);
  const buf = await within(loadBuf(url), VOICE_START_MS, null); if (my !== recSeq) return false; if (!buf) return playEl(url, my, onStart);   // r16.2：取 / 解码卡住也不等
  return playBuf(ctx, buf, src => { recSrc = src; onStart?.(); recLog?.push({ url, t: performance.now(), dur: buf.duration }); if (aLog) alog('start', url, buf.duration); }, ev => { if (aLog) alog(ev, url); }, f => { recAbort = f; });
};
type CtxLike = { state: string; currentTime: number; destination: AudioNode; createBufferSource(): AudioBufferSourceNode; createGain(): GainNode };
/** r16.2：在 AudioContext 上放一段：ended → true；最多等片长 + VOICE_TAIL_MS（收不到 ended 也走）；
    开始后 VOICE_START_MS 内 context 不在 running 或 currentTime 不走（没有输出设备 / 被挂起）→ false */
export function playBuf(ctx: CtxLike, buf: { duration: number }, onStart?: (src: AudioBufferSourceNode) => void, log?: (ev: string) => void, onAbort?: (f: () => void) => void): Promise<boolean> {
  return new Promise<boolean>(res => { const src = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = audioPrefs.volume; src.buffer = buf as AudioBuffer; src.connect(g).connect(ctx.destination);
    let over = false, tEnd: ReturnType<typeof setTimeout> | undefined, tChk: ReturnType<typeof setTimeout> | undefined; const fin = (v: boolean, ev: string) => { if (over) return; over = true; clearTimeout(tEnd); clearTimeout(tChk); if (!v) { try { src.stop(); } catch { /* */ } } if (recSrc === src) recSrc = null; log?.(ev); res(v); };
    onAbort?.(() => fin(false, 'abort'));
    src.onended = () => fin(true, 'end');
    const ct0 = ctx.currentTime;
    try { src.start(); } catch { fin(false, 'start-fail'); return; }
    onStart?.(src);
    tEnd = setTimeout(() => { if (ctx.state !== 'running' || ctx.currentTime - ct0 < 0.05) fin(false, 'stalled'); else fin(true, 'timeout'); }, Math.min(VOICE_CAP_MS, buf.duration * 1000 + VOICE_TAIL_MS));
    tChk = setTimeout(() => { if (ctx.state !== 'running' || ctx.currentTime - ct0 < 0.05) fin(false, 'stalled'); }, Math.min(VOICE_START_MS, Math.max(250, buf.duration * 1000))); });
};
const stopRec = () => { const f = recAbort; recAbort = null; f?.(); recEl?.pause(); recEl = null; try { recSrc?.stop(); } catch { /* */ } recSrc = null; };
/* 仅测试构建：记录每段录音开始的时间（r154-nosynth 量停顿） */
/* 仅测试构建（r15.4.2 小萌新）：每段录音的 解码 / 开始 / 结束（带 manifest 键和 AudioContext 状态），<audio> 退路的开始 / 失败 */
type ALog = { ev: string; key: string; url: string; t: number; state: string; dur?: number };
const aLog: ALog[] | null = __TEST_HOOKS__ && typeof window !== 'undefined' ? ((window as unknown as { __zyAudioLog?: ALog[] }).__zyAudioLog = []) : null;
const urlKey = new Map<string, string>();
const alog = (ev: string, url: string, dur?: number) => { aLog?.push({ ev, key: urlKey.get(url) ?? '', url: url.split('/').pop() ?? url, t: performance.now(), state: sfxCtx?.state ?? 'none', dur }); };
const recLog: { url: string; t: number; dur: number }[] | null = __TEST_HOOKS__ && typeof window !== 'undefined' ? ((window as unknown as { __zyRecLog?: { url: string; t: number; dur: number }[] }).__zyRecLog = []) : null;
/* r17：题库改了字、录音包还没跟上（v56：K-050 选项「11」录音还是「8」等 18 个选项）——录音的文字（manifest meta.text）和这道题现在显示 / 朗读的文字对不上，
   这段录音就当没有（不读错的数）：题干 / 选项朗读跳过这一段，演示句改用「是这个哦」，单独点选项 → 没有录音的提示。
   期望文字由 Battle 在拼键时登记（expectVoiceText）；只比汉字 / 字母 / 数字（标点、表情、零宽字符不算）。没登记 / 包里没写文字的键照常播。 */
const expectTexts = new Map<string, string[]>();
export const expectVoiceText = (key: string, ...texts: (string | null | undefined)[]) => { const t = texts.filter((x): x is string => !!x); if (t.length) expectTexts.set(key, t); return key; };
export const voiceTextStale = (key: string, meta: VoiceMan['meta']) => { const want = expectTexts.get(key); const mt = meta?.[key]?.text; if (!want || typeof mt !== 'string') return false; const n = norm(mt); return !!n && !want.some(w => norm(w) === n); };
function staleFilter(items: Record<string, string | string[]>, meta: VoiceMan['meta'], keys: string[]) {
  if (!keys.some(k => voiceTextStale(k, meta))) return items; const out = { ...items }; for (const k of keys) if (voiceTextStale(k, meta)) delete out[k]; return out; }
/** 录音：按 manifest 键依次播放（键之间按规格插停顿）。一个都没有 → false */
/* r17：onSeg(i) = 第 i 个键（keys 里的序号）的录音开始播的那一刻（结算页动画按语音分段卡拍子）。被跳过的键（缺录音 / 文字过期）不回调。 */
export async function playRecorded(keys: string[], strict = false, onSeg?: (i: number) => void, onHad?: () => void): Promise<boolean> {
  const my = ++recSeq;
  stopRec(); recSpeaking = false;
  recPending++; let it: Record<string, string | string[]>; try { const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan); if (my !== recSeq) return true; it = staleFilter(m.items ?? {}, m.meta, keys); } finally { recPending--; }   // r16.2：清单取不到也不等
  if (strict && keys.some(k => !it[k])) return false;   // 拼接的句子：缺一段就不用录音（不读半句）
  const steps: { url: string; gap: number; seg: number }[] = []; let prevKey = '';
  for (const [ki, k] of keys.entries()) { const v = it[k]; const fs = (Array.isArray(v) ? v : v ? [v] : []).filter(f => typeof f === 'string' && f); if (!fs.length) continue;
    fs.forEach(f => { if (aLog) urlKey.set(vbase() + 'voice/' + f, k); }); fs.forEach((f, i) => steps.push({ url: vbase() + 'voice/' + f, gap: i ? VOICE_GAP_SEG_MS : !steps.length ? 0 : prevKey.endsWith('#stem') ? VOICE_GAP_STEM_MS : VOICE_GAP_OPT_MS, seg: i ? -1 : ki })); prevKey = k; }
  if (!steps.length || my !== recSeq) return my !== recSeq;
  onHad?.();   // r15.4.2：有录音只是没放出来（多半是还没下载、又断网）→ 提示「联网后自动补全」而不是「安装语音引擎」
  sysSeq++; clearSysTimers(); synth?.cancel(); sysSpeaking = false; sysUntil = 0; activeUtt = null;
  stopRec(); recSpeaking = true;
  steps.forEach(st => { void loadBuf(st.url); });   // 先并行取 / 解码，后面按顺序播
  try { for (let i = 0; i < steps.length; i++) { if (steps[i].gap) await new Promise(r => setTimeout(r, steps[i].gap)); if (my !== recSeq) return true; const ok = await playOne(steps[i].url, my, steps[i].seg >= 0 && onSeg ? (() => { const sg = steps[i].seg; return () => onSeg(sg); })() : undefined); if (my !== recSeq) return true; /* 被下一句打断不算失败 */ if (!ok && i === 0) return false; } return true; }
  finally { if (my === recSeq) recSpeaking = false; }
}
/** 共用提示语：文字 → 提示语 id（ui/voicePrompts 登记）；speak() 用文字查录音 */
let promptIds: Record<string, string> = {};
export const registerPrompts = (m: Record<string, string>) => { promptIds = { ...promptIds, ...m }; normIds = null; };
/* r15.4：整句没有录音时，按登记过的句子拼接（只看汉字 / 字母 / 数字，标点和表情不算）；必须整句都拼得上，否则不用录音 */
const norm = (t: string) => t.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
let normIds: Map<string, string> | null = null;
function segmentKeys(text: string): string[] | null {
  if (!normIds) { normIds = new Map(); for (const [t, id] of Object.entries(promptIds)) { const n = norm(t); if (n && !normIds.has(n)) normIds.set(n, id); } }
  const s = norm(text); if (!s) return null; const n = s.length; const best: (string[] | null)[] = Array(n + 1).fill(null); best[0] = [];
  for (let i = 0; i < n; i++) { const cur = best[i]; if (!cur) continue; for (let j = n; j > i; j--) { const id = normIds.get(s.slice(i, j)); if (id && (!best[j] || best[j]!.length > cur.length + 1)) best[j] = [...cur, 'p:' + id]; } }
  return best[n];
}
const keysFor = (text: string, o: { id?: string; keys?: string[]; alt?: string[] }) => o.keys ?? (o.id ? [voiceKey(o.id, 'stem')] : promptIds[text] ? ['p:' + promptIds[text]] : promptIds[text.trim()] ? ['p:' + promptIds[text.trim()]] : segmentKeys(text) ?? []);
/* 测试构建：大多数浏览器测试把 speechSynthesis.speak 换成记录函数（不会触发 onstart），这时不做能力检测，照旧走系统朗读；
   专门的测试设 __zyTestTtsDetect 才走检测 / 退路 */
const testPlain = () => __TEST_HOOKS__ && typeof window !== 'undefined' && !!(window as unknown as { __zyTestNoTts?: boolean }).__zyTestNoTts && !(window as unknown as { __zyTestTtsDetect?: boolean }).__zyTestTtsDetect;
const canSystem = (lang: string) => testPlain() ? !!synth : !!synth && ttsState !== 'none' && ttsState !== 'broken' && !(ttsState === 'nozh' && !/^en/.test(lang));
/* r15.4.2 小萌新：重要提示（小班收尾「时间到啦，打完这关就休息哦」）用 prio：它播的时候，别的朗读（答对表扬、下一题题干）不打断它，
   而是等它播完再播最后那一句。以前孩子在横条出现的同时点了答案，表扬 / 下一题题干会把收尾提示切掉（录音 recSeq / 系统朗读 cancel）。 */
let prioBusy = false; let prioPending: (() => void) | null = null; let prioSeq = 0;
let prioTimer: ReturnType<typeof setTimeout> | undefined;
const sysTimers = new Set<ReturnType<typeof setTimeout>>();
const addSysTimer = (fn: () => void, ms: number) => { const id = setTimeout(() => { sysTimers.delete(id); fn(); }, ms); sysTimers.add(id); return id; };
const clearSysTimers = () => { for (const id of sysTimers) clearTimeout(id); sysTimers.clear(); };
const prioDone = (my: number) => { if (my !== prioSeq || !prioBusy) return; prioBusy = false; if (prioTimer !== undefined) { clearTimeout(prioTimer); prioTimer = undefined; } const f = prioPending; prioPending = null; f?.(); };
export const prioState = () => ({ busy: prioBusy, pending: !!prioPending });
/** 朗读。o.id = 题号（有录音时用录音兜底）；o.prio = 重要提示，播完前别的朗读排队（只留最后一句） */
/** r17：o.onSeg(i) = 第 i 段开始读（录音：keys[i] 那段开始播；系统朗读没有逐段事件 → 开始读时回调 0，后面的段按 o.segTexts 的字数估算时间回调）。
    读不出来（没有声音）就不回调——调用方要有兜底时间。 */
export const segOffsets = (segTexts: string[], rate: number) => { const out: number[] = []; let t = 0; for (const x of segTexts) { out.push(t); t += Math.max(0, sysEstimateMs(x, rate) - 1500) + VOICE_GAP_OPT_MS; } return out; };
export function speak(text: string, lang = 'zh-CN', o: { id?: string; keys?: string[]; alt?: string[] /* keys 缺段时改放这几段 */; prio?: boolean; onSeg?: (i: number) => void; segTexts?: string[] } = {}) {
  if (!audioPrefs.tts) return;
  if (prioBusy && !o.prio) { prioPending = () => speak(text, lang, o); return; }
  const myPrio = o.prio ? ++prioSeq : 0; if (o.prio) { prioBusy = true; prioPending = null; if (prioTimer !== undefined) clearTimeout(prioTimer); prioTimer = setTimeout(() => prioDone(myPrio), 8000); }   // 兜底：最多挡 8 秒
  const endPrio = () => { if (myPrio) prioDone(myPrio); };
  const fallback = () => { let recHad = false; const markHad = () => { recHad = true; }; const seqAtStart = recSeq + 1; void (o.alt ? playRecorded(keysFor(text, o), true, o.onSeg, markHad).then(ok => ok || (recSeq === seqAtStart && playRecorded(o.alt!, false, undefined, markHad))) : playRecorded(keysFor(text, o), !o.keys && !o.id, o.onSeg, markHad)).then(ok => { endPrio(); if (!ok && __TEST_HOOKS__ && typeof window !== 'undefined') ((window as unknown as { __zyMissLog?: string[] }).__zyMissLog ??= []).push(text); if (!ok) notify(recHad ? 'missing' : ttsState === 'nozh' ? 'novoice' : 'unavailable'); }); };
  const sp = speakable(text);
  if (!sp) { if (o.keys || o.id) fallback(); else endPrio(); return; }
  if (!canSystem(lang)) { fallback(); return; }
  recSeq++; stopRec(); recSpeaking = false;
  clearSysTimers();
  synth!.cancel();
  const u = new SpeechSynthesisUtterance(sp);
  u.lang = /^en/.test(lang) ? 'en-US' : 'zh-CN';
  if (u.lang === 'zh-CN' && zhVoice) u.voice = zhVoice;
  u.rate = sysRate(); u.pitch = 1.1; u.volume = audioPrefs.volume;
  if (!testPlain() && u.lang === 'zh-CN' && !zhVoice && synth!.getVoices().length > 0 && !noVoiceTold) { noVoiceTold = true; notify('novoice'); }
  let started = false; const mySys = ++sysSeq;
  activeUtt = u;
  sysSpeaking = true; const done = () => { if (mySys !== sysSeq) return; clearSysTimers(); sysSpeaking = false; sysUntil = 0; if (activeUtt === u) activeUtt = null; };
  const est = sysEstimateMs(u.text, u.rate);
  u.onstart = () => { started = true; ttsState = 'ok'; if (mySys !== sysSeq) return; sysSpeaking = true; sysUntil = performance.now() + est;
    if (o.onSeg) segOffsets(o.segTexts ?? [text], u.rate).forEach((ms, i) => { if (!ms) o.onSeg!(i); else addSysTimer(() => { if (mySys === sysSeq) o.onSeg!(i); }, ms); });
    addSysTimer(() => { if (sysSpeaking && mySys === sysSeq) { done(); endPrio(); } }, est); };   // r16.2：开始了但 onend 一直不来 → 按预计时长结束
  u.onend = () => { done(); endPrio(); };
  u.onerror = (ev: SpeechSynthesisErrorEvent) => { if (mySys !== sysSeq) return; done(); if (ev?.error === 'not-allowed') { notify('blocked'); endPrio(); } else if (!started && ev?.error !== 'interrupted' && ev?.error !== 'canceled') fallback(); else endPrio(); };
  try { synth!.speak(u); } catch { done(); fallback(); return; }
  // iOS Safari 偶发卡住：resume 兜底
  addSysTimer(() => synth!.resume(), 250);
  // 1.5 秒还没开始：系统朗读不可用（华为浏览器等），本次会话改用录音 / 提示
  if (!testPlain()) addSysTimer(() => { if (started || mySys !== sysSeq) return;
    if (ttsState !== 'ok' && sysSpeaking && document.visibilityState === 'visible' && warmed) { ttsState = 'broken'; synth!.cancel(); done(); fallback(); }
    else if (sysSpeaking) { done(); endPrio(); } }, 1500);   // r16.2：没开始（还没手势 / 在后台 / 以前好过这次不响）→ 不再一直算「在说话」
}
/* r15.4.4：自动跳转 / 自动收起（收尾横条、时间到、睡着的小怪兽、结算、新手引导、未解锁提示……）等这句读完再走。
   录音 1.2 倍速比以前长，固定毫秒会把话切掉。voiceBusy：录音在播 / 在取、系统朗读在读、重要提示（prio）在挡。
   测试里换成记录函数的假 speechSynthesis 不会结束，不算（testPlain）。 */
export const voiceBusy = () => audioPrefs.tts && !testPlain() && (recSpeaking || sysSpeaking || recPending > 0 || prioBusy || synthBusy());
/** 至少等 minMs；之后这句读完（再留 tailMs）就走；最多等 maxMs（系统朗读不报结束、录音卡住时也照样走） */
export function afterVoice(minMs: number, maxMs: number, tailMs = 250): Promise<void> {
  const t0 = performance.now();
  return new Promise(res => { let quietAt = 0;
    const tick = () => { const now = performance.now(), el = now - t0; if (el >= maxMs) { res(); return; }
      if (voiceBusy()) quietAt = 0; else if (!quietAt) quietAt = now;
      if (el >= minMs && quietAt && now - quietAt >= tailMs) { res(); return; }
      setTimeout(tick, 100); };
    setTimeout(tick, Math.min(minMs, 100)); });
}
/** 组件用：卸载后不再回调 */
export function afterVoiceThen(minMs: number, maxMs: number, f: () => void) { let live = true; void afterVoice(minMs, maxMs).then(() => { if (live) f(); }); return () => { live = false; }; }
/* r16.3 总管方案 A：这句话大概要读多久（毫秒），给「答对后等多久」算上限用（技能名不能被下一题切掉）。
   会走系统朗读 → 按字数估（sysEstimateMs，含 1.5 s 余量）；走录音 → manifest 里每段的片长 + 段间停顿；查不到片长的段按字数估整句。 */
export async function speechMs(text: string, lang = 'zh-CN', o: { id?: string; keys?: string[] } = {}): Promise<number> {
  if (!audioPrefs.tts) return 0;
  const sp = speakable(text);
  if (!sp && !o.keys?.length && !o.id) return 0;
  const est = () => sysEstimateMs(sp || text, sysRate());
  if (sp && canSystem(lang)) return est();
  const keys = keysFor(text, o); if (!keys.length) return 0;
  const m = await within(voiceManifest(), VOICE_START_MS, {} as VoiceMan); let ms = 0, n = 0;
  for (const k of keys) { if (!m.items?.[k]) continue; const d = m.meta?.[k]?.duration; if (typeof d !== 'number' || !(d > 0)) return est();
    ms += d * 1000 + (n ? VOICE_GAP_OPT_MS : 0); n++; }
  return Math.round(ms);
}
export const audioCtx = () => { if (sfxCtx && sfxCtx.state === 'closed') unlockAudio(); else if (sfxCtx && sfxCtx.state !== 'running') void sfxCtx.resume().catch(() => {}); return sfxCtx; };
/** 小班答错：柔和的「咚」（不用刺耳锯齿波） */
export function softDong() {
  const c = audioCtx();
  if (!c || c.state !== 'running' || !audioPrefs.sfx || audioPrefs.volume <= 0) return;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(330, c.currentTime); o.frequency.exponentialRampToValueAtTime(220, c.currentTime + 0.3); o.type = 'sine';
  g.gain.setValueAtTime(0.1 * audioPrefs.volume, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.35);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.35);
}
export function beep(good: boolean) {
  const c = audioCtx();
  if (!c || c.state !== 'running' || !audioPrefs.sfx || audioPrefs.volume <= 0) return;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.value = good ? 880 : 220; o.type = good ? 'triangle' : 'sawtooth';
  g.gain.setValueAtTime(0.08 * audioPrefs.volume, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
}

/* 仅测试构建：r154-nosynth 用来读音频状态、直接触发朗读 */
if (__TEST_HOOKS__ && typeof window !== 'undefined') Object.assign(window, { __zyAudio: audioState, __zySpeak: speak, __zyPrio: prioState });
