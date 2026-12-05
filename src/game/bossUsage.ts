export const withBossFirst = <T extends { key: string }>(boss: T[], rest: T[], n: number): T[] => {
  const out: T[] = [], seen = new Set<string>();
  for (const src of [boss, rest]) for (const q of src) { if (out.length >= n) return out; if (!seen.has(q.key)) { seen.add(q.key); out.push(q); } } return out;
};
