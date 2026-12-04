import { PUPS } from './characters';
import { SKILL_DATA } from './skills.data';
import { KINDER_MON, KINDER_BOSS, kinderSkin } from './monsterSkin';
import { STAGES } from './stages';

export const KINDER_LOCK_VOICE = '还要先打赢前面的关，才能打开这一关哦';
export const DEMO_PRE = '我来帮你看看！是', DEMO_POST = '哦！', DEMO_THIS = '我来帮你看看！是这个哦！';
export const KINDER_CLOUD = '小乌云';
const cnCount = (n: number) => n === 2 ? '两' : String(n);
export const HAPPY_LINE = (lit: number, hearts: number) => `开心值${cnCount(lit)}个，一共${cnCount(hearts)}个。`;
export const HAPPY_TOTAL_LINE = (hearts: number) => `开心值一共${cnCount(hearts)}个。`;
export const SOON_LINE = (label: string) => `${label}还在准备中，快要来啦，等一等哦`;
export const HOME_LINE = (mon: string) => `${mon}变成你的好朋友，挥挥手回家啦！`;
export const kinderMons = (): [string, string][] => {
  const m = new Map<string, string>();
  for (const sub of Object.keys(KINDER_MON)) { const k = kinderSkin(sub); if (k) m.set(k.id.replace(/^mon_/, '').replace(/_normal$/, ''), k.name); }
  m.set('cloud', KINDER_CLOUD);
  for (const b of KINDER_BOSS) m.set(b.id.replace(/^mon_/, '').replace(/_boss$/, ''), b.name);
  return [...m];
};
export function dynamicPrompts(): Record<string, string> {
  const P: Record<string, string> = { map_kmon: '这里有小怪兽等你交朋友！', lock_prev: '先打赢前一关，就能打开这一关哦', lock_k: KINDER_LOCK_VOICE, demo_pre: DEMO_PRE, demo_post: DEMO_POST, demo_this: DEMO_THIS };
  for (const c of PUPS) { P['name_' + c.id] = c.name; P['go_' + c.id] = `${c.name}，出发！`; P['tut_hi_' + c.id] = `我是${c.name}！哪个是苹果？点一点苹果`; }
  for (const s of STAGES) {
    P['stage_' + s.id.toLowerCase()] = s.label;
    for (const g of s.grades) P[(g.grade ? 'grade_' : 'soon_') + g.key.toLowerCase()] = g.grade ? g.label : SOON_LINE(g.label);
  }
  for (let n = 1; n <= 20; n++) P['num_' + n] = String(n);
  for (const k of SKILL_DATA) if (k.seg === 'K') P['sk_' + k.id] = `${k.char}的${k.name}！`;
  for (let m = 1; m <= 5; m++) { for (let n = 1; n <= m; n++) P[`happy_${n}_${m}`] = HAPPY_LINE(n, m); P[`happy_total_${m}`] = HAPPY_TOTAL_LINE(m); }
  for (const [id, name] of kinderMons()) { P['home_' + id] = HOME_LINE(name); P['laugh_' + id] = `${name}笑啦！`; }
  return P;
}
