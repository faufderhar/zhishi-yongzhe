import { KINDER_BOSS, KINDER_MON } from './monsterSkin';

export type QState = 'default' | 'happy' | 'mischief';
export const QBAN_CLOUD = 'mon_k_naughty_cloud';
const IDS = new Set<string>([QBAN_CLOUD, ...Object.values(KINDER_MON), ...KINDER_BOSS.map(b => b.id)]);
export const hasQban = (id: string | undefined): id is string => !!id && IDS.has(id);
export const qbanIds = () => [...IDS];
export const qbanUrl = (id: string, s: QState) => `${import.meta.env?.BASE_URL ?? './'}art/k_qban/${id}_${s}.webp`;
export function qbanState(o: { tilt?: boolean; face?: string | null; ok?: boolean; home?: boolean }): QState {
  if (o.tilt || o.face === '😜') return 'mischief';
  return o.ok || o.home || o.face === '😆' || o.face === '👋' ? 'happy' : 'default';
}
