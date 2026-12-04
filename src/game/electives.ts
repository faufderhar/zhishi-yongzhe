export const ELECTIVE_FIRST = ['物理', '历史'] as const;
export const ELECTIVE_SECOND = ['化学', '生物', '地理', '政治'] as const;
export interface Electives { all?: true; first?: string; second?: string[] }
export const ALL_SUBJECTS: Electives = { all: true };
export const needsElectives = (grade: string | undefined) => { const g = Number(grade); return Number.isFinite(g) && g >= 11; };
export const isAllSubjects = (e: Electives | null | undefined) => !e || e.all === true || (!e.first && !(e.second?.length));
export const electivesValid = (e: Electives | null | undefined) => !e || e.all === true
  || (!!e.first && (ELECTIVE_FIRST as readonly string[]).includes(e.first) && Array.isArray(e.second) && e.second.length === 2 && new Set(e.second).size === 2 && e.second.every(s => (ELECTIVE_SECOND as readonly string[]).includes(s)));
export function cleanElectives(v: unknown): Electives | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>; if (o.all === true) return { all: true };
  const first = typeof o.first === 'string' && (ELECTIVE_FIRST as readonly string[]).includes(o.first) ? o.first : undefined;
  const second = Array.isArray(o.second) ? [...new Set(o.second.filter((s): s is string => typeof s === 'string' && (ELECTIVE_SECOND as readonly string[]).includes(s)))].slice(0, 2) : [];
  return !first && !second.length ? { all: true } : { ...(first ? { first } : {}), ...(second.length ? { second } : {}) };
}
export const electivesLabel = (e: Electives | null | undefined) => isAllSubjects(e) ? '还没选科（全科）' : [e!.first, ...(e!.second ?? [])].filter(Boolean).join(' + ');
export const ELECT_ADD_HINT = '高二、高三默认「还没选科（全科）」，所有科目都能玩；已经选了科，到「家长 → 编辑档案 → 选科」里改。';
export const electMapNote = (worlds: number) => `已按「还没选科（全科）」建好：${worlds} 个科目都能玩，Boss 没有弱点加成。选了科？到「家长 → 编辑档案 → 选科」里改。`;
export const ELECT_UPGRADE_HINT = '升到高二后默认「还没选科（全科）」。孩子已经选科的话，在下面选「已选科」。';
