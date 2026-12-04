import type { LevelKind } from './grades';
import MANIFEST from './monsters.manifest.json';
import GEN from './chapterBoss.gen.json';
import KBOSS from './kinderBoss.gen.json';
import { chapterOf, splitDot } from './levels';

export type MonTheme = 'number' | 'ink' | 'letter' | 'flask' | 'gear' | 'plant' | 'fossil' | 'mist';
export type MonAnim = 'idle' | 'attack' | 'hit' | 'defeat';
export interface MonArt { id: string; name: string; theme: MonTheme; tier: LevelKind; pool_cn: string[]; dir: string; anims: Record<MonAnim, { json: string; soft: string; hit_frame?: number | null }> }
export interface MonSkin { hue?: number; id: string; name: string; img: 'k' | 'j' | 'jb' | 'h' | 'hb'; art: MonArt }
export interface BossCtx { grade?: string; volume?: string }
export type BossRow = [string, string, string, string, string, number, string?];

const MON_ANIMS = Object.fromEntries((['idle', 'attack', 'hit', 'defeat'] as MonAnim[]).map(a => [a, { json: a, soft: a + '_soft', hit_frame: a === 'attack' ? 5 : null }])) as MonArt['anims'];
const ART: MonArt[] = Object.entries(MANIFEST as unknown as Record<string, Pick<MonArt, 'name' | 'theme' | 'tier' | 'pool_cn'>>).map(([id, v]) => ({ id, ...v, dir: `art/monsters/subjects/anim/${id}`, anims: MON_ANIMS }));
const ART_BY_ID = new Map(ART.map(a => [a.id, a]));
export const THEME_OF: Record<string, MonTheme> = Object.fromEntries(ART.flatMap(a => a.pool_cn.map(s => [s, a.theme])));
const FALLBACK: Record<MonTheme, MonSkin['img']> = { number: 'j', ink: 'jb', letter: 'j', flask: 'jb', gear: 'h', plant: 'jb', fossil: 'hb', mist: 'h' };
const THEMES = Object.keys(FALLBACK) as MonTheme[];
export const SKINS = Object.fromEntries(THEMES.map(t => [t, Object.fromEntries(
  (['normal', 'elite', 'boss'] as LevelKind[]).map(k => { const a = ART.find(x => x.theme === t && x.tier === k)!; return [k, { id: a.id, name: a.name, img: FALLBACK[t], art: a }]; })
)])) as Record<MonTheme, Record<LevelKind, MonSkin>>;
const SHARED_THEMES = new Set(THEMES.filter(t => new Set(ART.filter(a => a.theme === t).flatMap(a => a.pool_cn)).size > 1));

export const BOSS_NAME: Record<'J' | 'H', Record<MonTheme, string>> = {
  J: { number: '有理数大将', ink: '墨韵书生王', letter: '单词迷宫王', flask: '实验怪博士', gear: '齿轮守卫长', plant: '森林巨木王', fossil: '史册守护者', mist: '迷雾大法官' },
  H: { number: '函数魔方帝', ink: '文言墨龙', letter: '语法巨像', flask: '元素炼金王', gear: '力学钢铁兽', plant: '基因藤蔓女王', fossil: '时空化石巨人', mist: '哲思迷雾王' },
};
const H_MATH_MAP = new Map<string, { name: string; hue: number }>([
  ['指数与对数', { name: '对数巨塔主', hue: 40 }], ['函数概念与性质', { name: '奇偶双面王', hue: 140 }], ['幂函数、指数函数和对数函数', { name: '指对双生龙', hue: 200 }],
  ['三角函数', { name: '周期轮回将', hue: 260 }], ['函数应用', { name: '零点潜行者', hue: 310 }], ['集合', { name: '交并迷雾主', hue: 24 }],
  ['常用逻辑用语', { name: '充要辩论王', hue: 72 }], ['不等式', { name: '均值天平守', hue: 96 }], ['平面向量', { name: '向量风暴骑', hue: 168 }],
  ['三角恒等变换', { name: '变形角度师', hue: 216 }], ['解三角形', { name: '正余弦三角将', hue: 240 }], ['复数', { name: '虚数幻影帝', hue: 288 }],
  ['立体几何初步', { name: '棱柱巨像', hue: 336 }], ['统计', { name: '样本收集者', hue: 120 }], ['概率', { name: '骰子命运师', hue: 352 }],
]);
export const hMathBoss = (unit: string | undefined) => !unit ? undefined : H_MATH_MAP.get(unit.split('·').find(x => /^第\d+章/.test(x))?.replace(/^第\d+章\s*/, '') ?? unit);

type BossGrp = [string, string, ([string, string] | [string, string, string])[]];
const R15_GROUPS: BossGrp[] = [
  ['7', '数学', [['第1章', '数学与我们同行', '数学旅行家'], ['第2章', '有理数', '正负数轴王'], ['第3章', '代数式', '字母代数师'], ['第4章', '一元一次方程', '方程天平侠'], ['第5章', '走进几何世界', '几何积木王'], ['第6章', '平面图形的初步认识', '直线射线仙'], ['第7章', '幂的运算', '幂次火箭王'], ['第8章', '整式乘法', '乘法公式匠'], ['第9章', '图形的变换', '平移旋转师'], ['第10章', '二元一次方程组', '消元双子星'], ['第11章', '一元一次不等式', '不等号骑士'], ['第12章', '定义 命题 证明', '命题推理官']]],
  ['7', '语文', [['第一单元', '四季画卷仙'], ['第二单元', '亲情暖灯使'], ['第三单元', '百草园书童']]],
  ['7', '英语', [['7A Unit 1', 'This is me!', '自我介绍星'], ['7A Unit 2', 'Hobbies', '爱好百宝熊'], ['7A Unit 3', 'Welcome to our school!', '校园导游龙'], ['7A Unit 4', 'School days', '校园日程官']]],
  ['7', '诗词', [['第一单元', '沧海秋思客'], ['第三单元', '峨眉山月仙'], ['—', '拓展（非七上课文）', '山寺摘星客']]],
  ['7', '历史', [['第一单元', '史前时期：原始社会与中华文明的起源', '远古取火王'], ['第二单元', '夏商周时期：奴隶制王朝的更替和向封建社会的过渡', '青铜鼎王'], ['第三单元', '秦汉时期：统一多民族封建国家的建立和巩固', '秦汉长城将']]],
  ['7', '道德与法治', [['第一单元', '少年有梦', '追梦少年星'], ['第二单元', '成长的时空', '时空成长树'], ['第三单元', '珍爱我们的生命', '生命守护灵'], ['第四单元', '追求美好人生', '美好人生师'], ['第一单元', '珍惜青春时光', '青春沙漏仙'], ['第二单元', '焕发青春活力', '活力青春鸟'], ['第三单元', '传承中华优秀传统文化', '文化传承龙'], ['第四单元', '生活在法治社会', '法治天秤官']]],
  ['10', '语文', [['第一单元', '橘子洲诗龙'], ['第六单元', '劝学师说翁'], ['第七单元', '荷塘月色仙']]],
  ['10', '历史', [['第一单元', '从中华文明起源到秦汉大一统', '华夏一统王'], ['第二单元', '三国两晋南北朝的民族交融与隋唐统一多民族封建国家的发展', '盛唐交融使'], ['第五单元', '晚清时期的内忧外患与救亡图存', '晚清觉醒狮']]],
  ['10', '地理', [['第一章', '宇宙中的地球', '宇宙星轨使'], ['第二章', '地球上的大气', '大气环流精'], ['第三章', '地球上的水', '水循环精灵'], ['第四章', '地貌', '地貌雕刻师'], ['第五章', '植被与土壤', '森林沃土王'], ['第六章', '自然灾害', '防灾预警官']]],
  ['10', '政治', [['第一课', '社会主义从空想到科学、从理论到实践的发展', '空想科学使'], ['第二课', '只有社会主义才能救中国', '星火燎原使'], ['第三课', '只有中国特色社会主义才能发展中国', '改革开放舵手'], ['第四课', '只有坚持和发展中国特色社会主义才能实现中华民族伟大复兴', '复兴梦想舟'], ['第一课', '我国的生产资料所有制', '公有制基石'], ['第二课', '我国的社会主义市场经济体制', '市场调控师'], ['第三课', '我国的经济发展', '高质量引擎'], ['第四课', '我国的个人收入分配与社会保障', '分配保障官']]],
  ['10', '物理', [['第一章', '运动的描述', '位移速度侠'], ['第二章', '匀变速直线运动的研究', '匀变速飞车'], ['第三章', '相互作用——力', '三力平衡师'], ['第四章', '运动和力的关系', '牛顿惯性王'], ['第五章', '抛体运动', '抛物线射手'], ['第六章', '圆周运动', '向心力陀螺']]],
  ['10', '化学', [['专题1', '物质的分类及计量', '摩尔计量师'], ['专题2', '研究物质的基本方法', '过滤蒸馏师'], ['专题3', '从海水中获得的化学物质', '海盐氯钠龙'], ['专题4', '硫与环境保护', '硫黄酸雨精'], ['专题5', '微观结构与物质的多样性', '元素周期表王'], ['专题6', '化学反应与能量变化', '原电池火花'], ['专题7', '氮与社会可持续发展', '固氮循环王']]],
  ['10', '生物', [['第1章', '走近细胞', '显微探秘者'], ['第2章', '组成细胞的分子', '分子拼图后'], ['第3章', '细胞的基本结构', '细胞城堡主'], ['第4章', '细胞的物质输入和输出', '细胞膜门卫'], ['第5章', '细胞的能量供应和利用', '能量工坊魔'], ['第6章', '细胞的生命历程', '分裂镜像女王']]],
];
export const CHAPTER_BOSS: BossRow[] = [
  ...R15_GROUPS.flatMap(([g, s, rows]) => rows.map((r): BossRow => r.length === 2 ? [g, s, r[0], r[0], r[1], 0] : [g, s, r[0], r[1], r[2], 0])),
  ...(GEN as unknown as BossRow[]),
];
const BAND_GRADE: Record<string, string> = { J: '7', H: '10' }, BAND_OF_GRADE: Record<string, string> = { '7': 'J', '8': 'J', '9': 'J', '10': 'H', '11': 'H', '12': 'H', K1: 'K', K2: 'K', K3: 'K' };
{
  const g = new Map<string, number[]>();
  for (let i = 0; i < CHAPTER_BOSS.length; i++) {
    const r = CHAPTER_BOSS[i], k = (BAND_OF_GRADE[r[0]] ?? r[0]) + (THEME_OF[r[1]] ?? r[1]);
    (g.get(k) ?? g.set(k, []).get(k)!).push(i);
  }
  for (const ix of g.values()) ix.forEach((i, j) => { CHAPTER_BOSS[i][5] = Math.round(360 * (j + 1) / (ix.length + 1)); });
}
const BOSS_BY_GS = new Map<string, BossRow[]>(), bossMemo = new Map<string, { name: string; hue: number } | undefined>();
let bossIdxLen = -1, bossIdxHead: BossRow | undefined;

const segMatch = (seg: string, no: string, name: string) => no === '—' ? seg === name : seg.startsWith(no) && (name === no || seg.includes(name)) && !/^\d/.test(seg.slice(no.length));
const bare = (s: string) => (splitDot(s, true).pop() ?? '').replace(/\s+/g, '').replace(/（选必[^）]*）$/, '');
const volMatch = (unit: string, ch: string, byKey: boolean) => {
  const u = unit.replace(/\s+/g, ''), c = ch.replace(/\s+/g, '');
  if (u === c || u.startsWith(c + '·') || (u.startsWith(c) && !/^[\d\u4e00-\u9fa5A-Za-z]/.test(u.slice(c.length)))) return true;
  if (!byKey) return false;
  const ku = chapterOf(unit)?.key, kc = chapterOf(ch)?.key;
  return ku && kc ? ku === kc : !ku && !kc && bare(unit) === bare(ch);
};
export function chapterBoss(band: string | undefined, subject: string | undefined, unit: string | undefined, ctx: BossCtx = {}): { name: string; hue: number } | undefined {
  const grade = ctx.grade ?? (band ? BAND_GRADE[band] : undefined);
  if (!unit || !subject || !grade) return undefined;
  if (CHAPTER_BOSS.length !== bossIdxLen || CHAPTER_BOSS[0] !== bossIdxHead) {
    BOSS_BY_GS.clear(); bossMemo.clear();
    for (let i = 0; i < CHAPTER_BOSS.length; i++) { const r = CHAPTER_BOSS[i], gs = `${r[0]}|${r[1]}`; (BOSS_BY_GS.get(gs) ?? BOSS_BY_GS.set(gs, []).get(gs)!).push(r); }
    bossIdxLen = CHAPTER_BOSS.length; bossIdxHead = CHAPTER_BOSS[0];
  }
  const mk = `${grade}|${subject}|${ctx.volume ?? ''}|${unit}`;
  if (bossMemo.has(mk)) return bossMemo.get(mk);
  const rows = BOSS_BY_GS.get(`${grade}|${subject}`), segs = rows ? [unit, ...unit.split('·')] : null;
  const m = rows?.find(r => r[6] !== undefined ? (!ctx.volume || ctx.volume === r[6]) && volMatch(unit, r[3], !!ctx.volume) : segs!.some(x => segMatch(x.trim(), r[2], r[3])));
  const res = m ? { name: m[4], hue: m[5] } : undefined;
  bossMemo.set(mk, res); return res;
}
export function skinFor(subject: string | undefined, kind: LevelKind, band?: string, unit?: string, ctx: BossCtx = {}): MonSkin | null {
  const t = subject ? THEME_OF[subject] : undefined; if (!t) return null;
  const sk0 = SKINS[t][kind], bn = kind === 'boss' && (band === 'J' || band === 'H') ? BOSS_NAME[band][t] : undefined;
  const g = ctx.grade ?? (band ? BAND_GRADE[band] : undefined);
  const hb = kind !== 'boss' ? undefined : band === 'H' && t === 'number' && g === '10' ? hMathBoss(unit) : chapterBoss(band, subject, unit, ctx);
  const sk = sk0 && hb ? { ...sk0, name: hb.name, hue: hb.hue } : sk0 && bn ? { ...sk0, name: bn } : sk0;
  return kind === 'boss' && sk && !hb && SHARED_THEMES.has(t) ? { ...sk, name: `${subject}·${sk.name}` } : sk;
}
export const sharedPool = (t: MonTheme) => SHARED_THEMES.has(t);
export const softFor = (band: string) => band === 'K' || band === 'G1';

export const KINDER_MON: Record<string, string> = { 数数: 'mon_math_normal', 颜色形状: 'mon_chem_normal', 认识动物: 'mon_histgeo_normal', 生活常识: 'mon_bio_normal', 儿歌古诗: 'mon_bio_normal', 英语: 'mon_english_normal' };
export function kinderSkin(subject: string | undefined): MonSkin | null {
  const a = subject ? ART_BY_ID.get(KINDER_MON[subject]) : undefined;
  return a ? { id: a.id, name: a.name, img: 'k', art: a } : null;
}

interface KBossEntry { name: string; grade: string; level_kind: LevelKind; k2_subject: string; k2_topic: string; subject: string; unit: string; subject_key: string; theme: MonTheme; tier: LevelKind; pool_cn: string[]; dir: string; anims: MonArt['anims']; aspect: number }
export const K2_SUBJECT: Record<string, string[]> = { 数数: ['num'], 颜色形状: ['shape'], 认识动物: ['ani'], 生活常识: ['life'], 儿歌古诗: ['song', 'poem'], 英语: ['eng'] };
export const KINDER_SUBJECT_KEY: Record<string, string> = { 数数: 'math', 颜色形状: 'math', 认识动物: 'science', 生活常识: 'life', 儿歌古诗: 'chinese', 英语: 'english' };
const KB_THEME: Record<string, MonTheme> = { 数数: 'number', 颜色形状: 'number', 认识动物: 'plant', 生活常识: 'mist', 儿歌古诗: 'ink', 英语: 'letter' };
export const KINDER_BOSS: (KBossEntry & { id: string })[] = Object.entries(KBOSS as unknown as Record<string, [string, string, string, number]>).map(([id, [name, subject, unit, aspect]]) => {
  const [, g, k2_subject, k2_topic] = id.match(/^mon_(k[23])_([a-z]+)_([a-z0-9]+)_boss$/)!;
  return { id, name, grade: g.toUpperCase(), level_kind: 'boss', k2_subject, k2_topic, subject, unit, subject_key: KINDER_SUBJECT_KEY[subject], theme: KB_THEME[subject], tier: 'boss', pool_cn: [subject], dir: `art/monsters/${g}_boss/anim/${id}`, anims: MON_ANIMS, aspect };
});
const KBOSS_BY_UNIT = new Map(KINDER_BOSS.map(b => [`${b.grade}|${b.subject}|${b.unit}`, b]));
export const KBOSS_SCALE = 1.15;
export interface KinderMon { skin: MonSkin | null; crown: boolean; scale: number; aspect: number }
export function kinderMon(subject: string | undefined, kind: LevelKind, ctx: { grade?: string; unit?: string } = {}): KinderMon {
  if (kind === 'normal') return { skin: null, crown: false, scale: 1, aspect: 1 };
  const base = kinderSkin(subject);
  if (kind === 'elite') return { skin: base, crown: false, scale: 1, aspect: 1 };
  const b = KBOSS_BY_UNIT.get(`${ctx.grade}|${subject}|${(ctx.unit ?? '').trim()}`);
  return b
    ? { skin: { id: b.id, name: b.name, img: 'k', art: { id: b.id, name: b.name, theme: b.theme, tier: 'boss', pool_cn: b.pool_cn, dir: b.dir, anims: b.anims } }, crown: false, scale: 1, aspect: b.aspect }
    : { skin: base, crown: true, scale: KBOSS_SCALE, aspect: 1 };
}
export const dashScale = (aspect: number) => Math.min(1, 0.85 / Math.max(0.85, aspect));
