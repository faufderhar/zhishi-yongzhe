import type { GradeKey } from './questions';

export type StageId = 'K' | 'P' | 'J' | 'H';
export interface GradeItem { key: string; label: string; grade?: GradeKey; icon?: string }
export interface Stage { id: StageId; label: string; icon: string; grades: GradeItem[] }
export const STAGES: Stage[] = [
  { id: 'K', label: '幼儿园', icon: '🧸', grades: [{ key: 'K1', label: '小班', grade: 'K1', icon: '🐰' }, { key: 'K2', label: '中班', grade: 'K2', icon: '🐻' }, { key: 'K3', label: '大班', grade: 'K3', icon: '🦒' }] },
  { id: 'P', label: '小学', icon: '🎒', grades: (['1', '2', '3', '4', '5', '6'] as GradeKey[]).map((g, i) => ({ key: g, label: '一二三四五六'[i] + '年级', grade: g })) },
  { id: 'J', label: '初中', icon: '📘', grades: [{ key: '7', label: '初一', grade: '7' }, { key: '8', label: '初二', grade: '8' }, { key: '9', label: '初三', grade: '9' }] },
  { id: 'H', label: '高中', icon: '🔬', grades: [{ key: '10', label: '高一', grade: '10' }, { key: '11', label: '高二', grade: '11' }, { key: '12', label: '高三', grade: '12' }] },
];
const GRADE_BY_KEY = new Map(STAGES.flatMap(s => s.grades).filter(x => x.grade).map(x => [x.key, x.grade!]));
export const stageOf = (g: string): StageId => g.startsWith('K') ? 'K' : +g <= 6 ? 'P' : +g <= 9 ? 'J' : 'H';
export const needsGate = (profileGrade: string, g: string) => g !== profileGrade;
export const defaultPick = (profileGrade: GradeKey, last?: string): GradeKey => (last && GRADE_BY_KEY.get(last)) || profileGrade;
