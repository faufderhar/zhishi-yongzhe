/* 各科目「招牌技能」特效配方（程序生成） */
import type { Preset } from './particles';
export interface Signature { name: string; trail: Preset; impact: Preset; glow: string }
type O = Partial<Preset>;
const P = (colors: string[], shapes: Preset['shapes'], o?: O): Preset => ({ colors, shapes, count: 26, speed: [120, 420], size: [6, 14], life: [0.4, 0.9], ...o });
const sig = (name: string, glow: string, t: Preset, i: Preset): Signature => ({ name, glow, trail: t, impact: i });

export const SIGNATURES: Record<string, Signature> = {
  数学: sig('公式斩', '#4da3ff', P(['#4da3ff', '#bfe0ff'], ['glyph'], { glyphs: ['+', '−', '×', '÷', '=', 'π', '√'] }), P(['#4da3ff', '#ffffff', '#9fd0ff'], ['square', 'glyph', 'spark'], { glyphs: ['+', '×', '=', '∑'], count: 34, size: [8, 20] })),
  语文: sig('墨染千里', '#e5484d', P(['#222', '#3a3a3a', '#c0392b'], ['ink'], { size: [10, 22] }), P(['#111', '#2b2b2b', '#c0392b'], ['ink', 'dot'], { count: 30, size: [10, 26], gravity: 300 })),
  英语: sig('Echo 回声', '#3ecf6e', P(['#3ecf6e', '#c9f7d8'], ['glyph'], { glyphs: ['A', 'B', 'C', 'a', 'e', '!'] }), P(['#3ecf6e', '#ffffff'], ['ring', 'glyph'], { glyphs: ['A', 'B', 'C'], count: 22, size: [10, 26], grow: 40 })),
  诗词: sig('飞花令', '#b07cff', P(['#d8b4ff', '#ffc1e3', '#fff'], ['petal'], { size: [10, 18] }), P(['#d8b4ff', '#ffc1e3', '#b07cff', '#fff'], ['petal', 'star'], { count: 36, speed: [80, 300], gravity: 60 })),
  化学: sig('沸腾试剂', '#ff9f43', P(['#ffb36b', '#ffe0b8'], ['bubble'], { size: [8, 18] }), P(['#ff9f43', '#ffd166', '#7bed9f'], ['bubble', 'dot'], { count: 32, gravity: -200, size: [8, 22] })),
  物理: sig('受力分析', '#3dd6ff', P(['#3dd6ff', '#ffffff'], ['spark'], { size: [8, 16] }), P(['#3dd6ff', '#ffffff', '#a0f0ff'], ['spark', 'ring'], { count: 30, speed: [200, 520], size: [6, 18] })),
  历史: sig('时光回溯', '#f5c542', P(['#f5c542', '#fff3c4'], ['dot'], { size: [4, 8] }), P(['#f5c542', '#e6a817', '#fff3c4'], ['dot', 'ring'], { count: 34, size: [4, 14], gravity: 120 })),
  道德与法治: sig('公正之光', '#ffd166', P(['#ffd166', '#fff6d5'], ['star']), P(['#ffd166', '#ffffff', '#f4a261'], ['ring', 'star'], { count: 26, grow: 30 })),
  政治: sig('理想之火', '#e63946', P(['#e63946', '#ffd166'], ['star', 'dot']), P(['#e63946', '#ffd166', '#fff'], ['star', 'ring'], { count: 28 })),
  生物: sig('细胞分裂', '#52d681', P(['#52d681', '#c9f7d8'], ['bubble']), P(['#52d681', '#a7f3d0', '#fff'], ['bubble', 'petal'], { count: 30, grow: 20 })),
  地理: sig('地脉涌动', '#3a86ff', P(['#3a86ff', '#8ecae6', '#90be6d'], ['dot']), P(['#3a86ff', '#90be6d', '#ffd166'], ['ring', 'dot'], { count: 30, gravity: 150 })),
  科学: sig('自然之力', '#7bd389', P(['#7bd389', '#c8f2c4'], ['petal']), P(['#7bd389', '#4caf50', '#fff'], ['petal', 'dot'], { count: 28, gravity: 80 })),
};
export const GENERIC = sig('普通攻击', '#ffffff', P(['#fff'], ['spark'], { count: 8 }), P(['#ffffff', '#ffe08a', '#ffb347'], ['spark', 'dot'], { count: 20, speed: [180, 460], size: [5, 12] }));
export const CRIT = P(['#fff', '#ffd54a', '#ff6b6b'], ['spark', 'star'], { count: 40, speed: [260, 640], size: [8, 20], life: [0.3, 0.7] });
export const HEAL = P(['#7dffa0', '#d4ffe0'], ['dot', 'glyph'], { glyphs: ['+'], count: 14, speed: [40, 120], gravity: -160 });
export const MONSTER_HIT = P(['#ff6b6b', '#ffb3b3', '#fff'], ['spark', 'dot'], { count: 16, speed: [160, 380] });
export const CONFETTI = P(['#ffd54a', '#4da3ff', '#ff6b9a', '#7bed9f', '#b07cff'], ['square', 'star'], { count: 60, speed: [200, 560], gravity: 520, life: [1, 1.8], size: [6, 12] });
export const SOFT_STARS = P(['#ffe9a8', '#ffd1dc', '#cdebff', '#fff'], ['star', 'heart'], { count: 18, speed: [60, 200], size: [12, 22], life: [0.7, 1.2], gravity: -30 });
export const SOFT_CONFETTI = P(['#ffe9a8', '#ffd1dc', '#cdebff', '#d5f0c4'], ['heart', 'star'], { count: 40, speed: [100, 320], gravity: 140, life: [1.2, 2], size: [12, 22] });
export const PERFECT_DODGE = P(['#ffd54a', '#9fd0ff', '#fff'], ['star', 'spark'], { count: 24, speed: [140, 360], size: [6, 15], life: [0.35, 0.7] });
export const SHIELD_UP = P(['#6ec6ff', '#bfe9ff', '#ffffff'], ['ring', 'dot'], { count: 16, speed: [40, 140], size: [6, 14], life: [0.45, 0.85], gravity: -60, grow: 12 });
export const SHIELD_BREAK = P(['#7fd4ff', '#d9f2ff', '#ffffff'], ['shard', 'spark'], { count: 24, speed: [160, 420], size: [7, 16], life: [0.35, 0.75], gravity: 240 });
export const CHARGE_UP = P(['#ff9f43', '#ffd166', '#fff3c4'], ['dot', 'spark'], { count: 20, speed: [50, 150], size: [5, 13], life: [0.45, 0.8], gravity: -90 });
export const CHARGE_BREAK = P(['#ffd54a', '#ffffff', '#ff9f43'], ['bolt', 'spark'], { count: 22, speed: [160, 440], size: [8, 18], life: [0.35, 0.7] });
export const GUARD_BLOCK = P(['#4dd0e1', '#b2ebf2', '#ffffff'], ['shard', 'ring'], { count: 16, speed: [100, 260], size: [6, 14], life: [0.35, 0.65] });
export const PHASE_BREAK = P(['#b07cff', '#ff6b9a', '#ffd54a'], ['shard', 'star', 'ring'], { count: 32, speed: [140, 440], size: [7, 18], life: [0.45, 0.9] });
export const DOWNGRADE = P(['#c5b3ff', '#9fa8da', '#e8eaf6'], ['glyph', 'dot'], { glyphs: ['⬇', '💤'], count: 14, speed: [30, 110], size: [10, 18], life: [0.55, 1.0], gravity: 100 });
export const signatureOf = (subject: string) => SIGNATURES[subject] ?? GENERIC;
