import { KINDER_BOSS, KINDER_MON } from './monsterSkin';
export type QState = 'default' | 'happy' | 'mischief';
export const QBAN_CLOUD = 'mon_k_naughty_cloud', qbanIds = () => [...IDS], qbanUrl = (id: string, s: QState) => `${import.meta.env?.BASE_URL ?? './'}art/k_qban/${id}_${s}.webp`;
const IDS = new Set<string>([QBAN_CLOUD, ...Object.values(KINDER_MON), ...KINDER_BOSS.map(b => b.id)]);
export const hasQban = (id: string | undefined): id is string => !!id && IDS.has(id);
export const qbanState = (o: { tilt?: boolean; face?: string | null; ok?: boolean; home?: boolean }): QState => o.tilt || o.face === '😜' ? 'mischief' : o.ok || o.home || o.face === '😆' || o.face === '👋' ? 'happy' : 'default';
