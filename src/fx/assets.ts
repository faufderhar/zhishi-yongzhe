/* 音效调度：内置音频、按需解码的技能 / 期末庆祝音效（WebAudio）、合成占位音 */
import { TERM_SFX } from '../game/kinderTerm';
import { audioCtx, audioPrefs } from '../tts';
export type SfxName = 'swing' | 'hit' | 'crit' | 'dodge' | 'monster_attack' | 'player_hurt' | 'heal' | 'skill_math' | 'skill_chinese' | 'skill_english' | 'skill_poetry' | 'skill_chem' | 'skill_physics' | 'victory' | 'defeat' | 'soft_pop' | 'soft_cheer' | 'perfect_dodge' | 'shield_up' | 'shield_break' | 'charge_up' | 'charge_break' | 'guard_block' | 'phase_break' | 'downgrade' | 'rage_drum';
export const SKILL_SFX_GAIN = 0.5, TERM_SFX_GAIN = 0.5;
export const isSkillSfxId = (id: string) => /^(k|p12|p36|j1|h1)_[a-z]+_\d+$/.test(id);
export const sfxStats = { skillPlayed: 0, skillFallback: 0, last: '', paths: [] as string[] };
if (__TEST_HOOKS__ && typeof window !== 'undefined') (window as unknown as { __zySfxStats?: typeof sfxStats }).__zySfxStats = sfxStats;
export const SKILL_SFX: Record<string, SfxName> = { 数学: 'skill_math', 语文: 'skill_chinese', 英语: 'skill_english', 诗词: 'skill_poetry', 化学: 'skill_chem', 物理: 'skill_physics' };

type SkillMan = Record<string, { file: string; kindergarten?: string }>;
const base = () => import.meta.env.BASE_URL, cache = new Map<string, HTMLAudioElement>(), skillBuf = new Map<string, Promise<AudioBuffer | null>>();
let sfxFiles: Set<string> | null = null, skillMan: Promise<SkillMan> | null = null, skillBufCtx: AudioContext | null = null;
const muted = () => !audioPrefs.sfx || audioPrefs.volume <= 0;
export async function loadFxManifests() {
  try { sfxFiles = new Set(((await (await fetch(base() + 'sfx/manifest.json')).json()).sfx ?? []) as string[]); } catch { sfxFiles = new Set(); }
}
const skillManifest = (): Promise<SkillMan> => (skillMan ??= fetch(base() + 'sfx/skills-manifest.json')
  .then(r => r.ok ? r.json().then(j => (j.skills ?? {}) as SkillMan) : (skillMan = null, {} as SkillMan))
  .catch(() => (skillMan = null, {} as SkillMan)));

function loadSkillBuf(path: string) {
  const c = audioCtx(); if (!c || c.state === 'closed') return Promise.resolve(null);
  if (skillBufCtx !== c) { skillBuf.clear(); skillBufCtx = c; }
  let p = skillBuf.get(path);
  if (!p) {
    p = fetch(base() + 'sfx/' + path).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then(b => new Promise<AudioBuffer>((res, rej) => { const ret = c.decodeAudioData(b, res, rej); if (ret && typeof ret.catch === 'function') ret.catch(() => {}); }))
      .catch(() => { skillBuf.delete(path); return null; });
    skillBuf.set(path, p);
    if (skillBuf.size > 24) skillBuf.delete(skillBuf.keys().next().value as string);
  }
  return p;
}
async function playAudioBuf(path: string | undefined, gain: number, fallback: SfxName, tag: string, countSkill: boolean) {
  if (muted()) return;
  const buf = path ? await loadSkillBuf(path) : null, c = audioCtx();
  if (muted()) return;
  if (!buf || !c) { if (countSkill) sfxStats.skillFallback++; synth(fallback); return; }
  if (c.state !== 'running') return;
  const s = c.createBufferSource(), g = c.createGain();
  g.gain.value = gain * audioPrefs.volume; s.buffer = buf; s.connect(g).connect(c.destination); s.start();
  if (countSkill) sfxStats.skillPlayed++;
  sfxStats.last = path!; if (__TEST_HOOKS__) sfxStats.paths.push(tag + '=' + path);
}
export const playTermCelebrate = () => playAudioBuf(TERM_SFX, TERM_SFX_GAIN, 'soft_cheer', 'term', false);
export function sfx(name: SfxName | string, o: { kinder?: boolean; fallback?: SfxName } = {}) {
  if (muted()) return;
  if (isSkillSfxId(name)) { void skillManifest().then(m => { const e = m[name]; return playAudioBuf(e ? (o.kinder && e.kindergarten ? e.kindergarten : e.file) : undefined, SKILL_SFX_GAIN, o.fallback ?? 'skill_math', name, true); }); return; }
  const f = sfxFiles && [...sfxFiles].find(x => x === name || x.startsWith(name + '.'));
  if (f) { let a = cache.get(f); if (!a) { a = new Audio(base() + 'sfx/' + (f.includes('.') ? f : f + '.mp3')); cache.set(f, a); } a.volume = audioPrefs.volume; a.currentTime = 0; a.play().catch(() => {}); return; }
  synth(name as SfxName);
}

type Tone = [number, number, number, OscillatorType?, number?, number?];
type Recipe = [Tone[]?, [number, number?, number?]?];
const seq = (fs: number[], k: number, dur: number, type: OscillatorType, vol: number, step: number): Tone[] => fs.map((f, i) => [f, f * k, dur, type, vol, i * step]);
const SYNTH: Partial<Record<SfxName, Recipe>> = {
  swing: [undefined, [0.15, 0.05, 2500]], hit: [[[180, 60, 0.15, 'square', 0.08]], [0.08, 0.05, 1200]],
  crit: [[[220, 50, 0.25, 'sawtooth', 0.09], [880, 1760, 0.12, 'triangle', 0.05, 0.02]], [0.12, 0.07, 800]],
  dodge: [[[600, 1200, 0.15, 'sine', 0.03]], [0.2, 0.04, 4000]], monster_attack: [[[140, 70, 0.25, 'sawtooth', 0.06]]],
  player_hurt: [[[300, 120, 0.2, 'square', 0.06]]], heal: [[[523, 784, 0.25, 'sine', 0.05]]], soft_pop: [[[660, 990, 0.12, 'sine', 0.05]]],
  victory: [seq([523, 659, 784, 1047], 1, 0.18, 'triangle', 0.06, 0.12)], defeat: [seq([392, 330, 262], 0.95, 0.25, 'sine', 0.05, 0.18)],
  soft_cheer: [seq([659, 784, 988], 1, 0.2, 'sine', 0.045, 0.1)],
  perfect_dodge: [[[740, 1480, 0.14, 'sine', 0.05], [1174, 1568, 0.18, 'triangle', 0.045, 0.06]], [0.14, 0.03, 4200]],
  shield_up: [[[330, 523, 0.22, 'triangle', 0.055], [523, 660, 0.2, 'sine', 0.04, 0.1]]],
  shield_break: [[[620, 180, 0.18, 'triangle', 0.07]], [0.14, 0.06, 2200]],
  charge_up: [[[180, 440, 0.34, 'sine', 0.055], [270, 580, 0.28, 'triangle', 0.035, 0.08]]],
  charge_break: [[[880, 260, 0.16, 'triangle', 0.065], [440, 160, 0.18, 'sawtooth', 0.045, 0.05]], [0.12, 0.05, 1800]],
  guard_block: [[[440, 310, 0.14, 'sine', 0.055], [660, 520, 0.12, 'triangle', 0.04, 0.04]]],
  phase_break: [[[140, 55, 0.28, 'sine', 0.09], [523, 392, 0.25, 'triangle', 0.06, 0.08]], [0.16, 0.05, 1000]],
  downgrade: [[[494, 330, 0.2, 'sine', 0.045], [330, 247, 0.22, 'sine', 0.04, 0.12]]],
  rage_drum: [[[95, 45, 0.28, 'sine', 0.11, 0], [95, 45, 0.3, 'sine', 0.11, 0.32]]],
};
const DEF_SYNTH: Recipe = [[[700, 1400, 0.18, 'triangle', 0.05]], [0.1, 0.03, 3000]];

function synth(name: SfxName) {
  if (muted()) return;
  const c = audioCtx(); if (!c || c.state !== 'running') return;
  const t = c.currentTime, [tones, noise] = SYNTH[name] ?? DEF_SYNTH;
  for (const [f0, f1, dur, type = 'triangle', vol = 0.07, at = 0] of tones ?? []) {
    const o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + at + dur);
    g.gain.setValueAtTime(vol * audioPrefs.volume, t + at); g.gain.exponentialRampToValueAtTime(0.0008, t + at + dur);
    o.connect(g).connect(c.destination); o.start(t + at); o.stop(t + at + dur + 0.02);
  }
  if (noise) {
    const [dur, vol = 0.06, hp = 800] = noise, b = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol * audioPrefs.volume;
    s.buffer = b; s.connect(f).connect(g).connect(c.destination); s.start();
  }
}
