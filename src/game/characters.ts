export interface Character { id: string; name: string; img: string; webp?: string; major: string; desc: string; emoji: string }
const A = (p: string) => `${import.meta.env.BASE_URL}art/${p}`;
const DESC: Record<string, string> = {
  数学: '主修：数学题伤害 ×1.2\n被动：数学题再 ×1.1（合计 ×1.32）',
  语文: '主修：语文题伤害 ×1.2\n被动：语文题答对回复 3 血',
  英语: '主修：英语题伤害 ×1.2\n被动：每局第一次答错不断连击',
  诗词: '主修：诗词题伤害 ×1.2',
  化学: '主修：化学题伤害 ×1.2',
};
const mk = (rows: [string, string, string, string, string][]): Character[] =>
  rows.map(([id, name, path, major, emoji]) => { const img = A(path); return { id, name, img, webp: img.replace(/\.png$/, '.webp'), major, desc: DESC[major], emoji }; });

export const PUPS = mk([
  ['suansuan', '算算', 'pups/pup_math_suansuan.png', '数学', '🐶'],
  ['momo', '墨墨', 'pups/pup_chinese_momo.png', '语文', '🐶'],
  ['abei', '阿贝', 'pups/pup_english_abei.png', '英语', '🐶'],
  ['shishi', '诗诗', 'pups/pup_poetry_shishi.png', '诗词', '🐩'],
  ['beibei', '杯杯', 'pups/pup_chem_beibei.png', '化学', '🐶'],
]);
export const SCIFI = mk([
  ['asuan', '数理骑士·阿算', 'chars/char_math_asuan_sprite.png', '数学', '🛡️'],
  ['xiaomo', '墨灵书生·小墨', 'chars/char_chinese_xiaomo_sprite.png', '语文', '🖌️'],
  ['lexi', '星语旅者·Lexi', 'chars/char_english_lexi_sprite.png', '英语', '🌟'],
  ['xiaobai', '诗仙·小白', 'chars/char_poetry_xiaobai_sprite.png', '诗词', '🌙'],
  ['bola', '炼金师·铂拉', 'chars/char_alchemist_bola_sprite.png', '化学', '⚗️'],
]);
export const MONSTER_IMG = {
  kinder: A('monsters/mon_k_naughty_cloud_sprite.png'), k: A('monsters/mon_k_sticky_jelly_sprite.png'),
  j: A('monsters/mon_j_number_goblin_sprite.png'), jb: A('monsters/mon_j_ink_slime_sprite.png'),
  h: A('monsters/mon_h_inertia_ghost_sprite.png'), hb: A('monsters/mon_h_entropy_warden_sprite.png'),
};
export const passive = { mathBonus: (c: Character) => c.major === '数学', heal: (c: Character) => c.major === '语文', comboGuard: (c: Character) => c.major === '英语' };
export const SUBJECT_AFFINITY: Record<string, string> = { 道德与法治: '语文', 政治: '语文', 历史: '语文', 生物: '化学', 科学: '化学', 地理: '英语', 物理: '数学' };
export const isSignature = (subject: string, major: string) => subject === major || SUBJECT_AFFINITY[subject] === major;
export const PLAYABLE_CHARS: Character[] = PUPS;
const CHAR_MAP = new Map<string, Character>([
  ...PUPS.map((c): [string, Character] => [c.id, c]),
  ...SCIFI.map((c): [string, Character] => [c.id, PUPS.find(p => p.major === c.major)!]),
]);
export const resolvePlayableChar = (id?: string) => id ? CHAR_MAP.get(id) : undefined;
