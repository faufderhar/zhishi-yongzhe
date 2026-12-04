import type { GradeKey, Question } from './questions';

export type Band = 'K' | 'G1' | 'G2' | 'G3' | 'J' | 'H';
export type LevelKind = 'normal' | 'elite' | 'boss';
export interface BandConfig {
  band: Band; label: string; theme: 'kinder' | 'g1' | 'std' | 'hs'; chars: 'pups' | 'scifi';
  battle: 'kinder' | 'simple' | 'full'; canFail: boolean; questions: Record<LevelKind, number>;
  autoTTS: boolean; optionSpeaker: boolean; manualTTS: boolean; stats: 'std' | 'hs';
  dailyMinutes: { weekday: number; weekend: number }; adaptive: { up: number; down: number; min: number; max: number };
}
const STD_ADAPT = { up: 3, down: 2, min: 1, max: 5 };
const mkBand = (band: Band, label: string, q: [number, number, number], dm: [number, number], extra: Partial<BandConfig> = {}): BandConfig => ({
  band, label, theme: 'std', chars: 'pups', battle: 'full', canFail: true,
  questions: { normal: q[0], elite: q[1], boss: q[2] }, autoTTS: false, optionSpeaker: false, manualTTS: true,
  stats: 'std', dailyMinutes: { weekday: dm[0], weekend: dm[1] }, adaptive: STD_ADAPT, ...extra,
});
export const BANDS: Record<Band, BandConfig> = {
  K: mkBand('K', '幼儿园', [3, 3, 5], [15, 15], { theme: 'kinder', battle: 'kinder', canFail: false, autoTTS: true, adaptive: { up: 4, down: 99, min: 1, max: 2 } }),
  G1: mkBand('G1', '小学·启蒙', [5, 6, 8], [30, 40], { theme: 'g1', battle: 'simple', canFail: false, autoTTS: true, optionSpeaker: true }),
  G2: mkBand('G2', '小学·进阶', [6, 7, 10], [40, 60]),
  G3: mkBand('G3', '小学·挑战', [7, 7, 10], [40, 60]),
  J: mkBand('J', '初中', [6, 7, 10], [40, 60]),
  H: mkBand('H', '高中', [8, 9, 10], [45, 90], { theme: 'hs', chars: 'scifi', stats: 'hs' }),
};
export function bandOf(g: GradeKey): Band {
  if (g.charCodeAt(0) === 75) return 'K';
  const n = Number(g);
  return n <= 2 ? 'G1' : n <= 4 ? 'G2' : n <= 6 ? 'G3' : n <= 9 ? 'J' : 'H';
}
export const bandConfig = (g: GradeKey) => BANDS[bandOf(g)];
export const PROFILE_GRADES: GradeKey[] = ['K1', 'K2', 'K3', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const CALC_SUBJ = new Set(['数学', '物理', '化学', '科学']);
export const isCalc = (q: Question) => CALC_SUBJ.has(q.subject) && (q.type === '填空' || /计算|求|多少|=\s*\?|＝/.test(q.question));
export const BASE_LIMIT: Record<Band, number> = { K: 0, G1: 40, G2: 30, G3: 25, J: 25, H: 30 };
export const timePrefs = { lenient: false };
export function timeLimitFor(q: Question, band: Band, opts: { g1NoLimit?: boolean; lenient?: boolean } = {}): number {
  const base = BASE_LIMIT[band];
  if (!base || (band === 'G1' && opts.g1NoLimit)) return 0;
  let t = base;
  if (isCalc(q) || q.type === '填空') t *= 1.5;
  if (opts.lenient ?? timePrefs.lenient) t *= 1.5;
  return Math.round(t);
}
