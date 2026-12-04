import type { GradeKey } from './questions';

export type Vols = string[] | null;
export function toggleVol(cur: Vols, v: string, all: string[]): Vols {
  const base = cur ?? all, nx = base.includes(v) ? base.filter(x => x !== v) : [...base, v];
  return all.every(x => nx.includes(x)) ? null : nx;
}
export const toggleAllVols = (cur: Vols): Vols => (cur === null ? [] : null);
export const isRealVolume = (v: string) => !/通用|拓展复习|不分册/.test(v) && v.trim() !== '';
export const learnedCount = (cur: Vols) => (cur ?? []).filter(isRealVolume).length;
export const volsValid = (cur: Vols) => cur === null || cur.length > 0;
export const VOL_ADDED: Partial<Record<GradeKey, string[]>> = { '10': ['必修第三册'], '8': ['学考复习（七年级）'], '9': ['九年级下册'], '11': ['必修第三册'] };
export interface VolSync { volumes: string[] | null; volsKnown?: string[]; added: string[] }
export function syncNewVolumes(p: { grade: GradeKey; volumes: string[] | null; volsKnown?: string[] }, gradeVols: string[]): VolSync | null {
  if (!gradeVols.length) return null;
  if (p.volumes === null) return p.volsKnown ? { volumes: null, volsKnown: undefined, added: [] } : null;
  const known = p.volsKnown ?? gradeVols.filter(v => !(VOL_ADDED[p.grade] ?? []).includes(v));
  const added = gradeVols.filter(v => !known.includes(v) && !p.volumes!.includes(v));
  const same = !!p.volsKnown && p.volsKnown.length === gradeVols.length && gradeVols.every(v => p.volsKnown!.includes(v));
  return !added.length && same ? null : { volumes: [...p.volumes, ...added], volsKnown: [...gradeVols], added };
}
export const volLabel = (v: string, subjects: string[]) => subjects.length ? `${subjects.join('、')} ${v}` : v;
