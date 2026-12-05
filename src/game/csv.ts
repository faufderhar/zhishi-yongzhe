export function parseCSV(text: string): string[][] {
  const s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text, rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; } else cell += c;
  }
  return row.push(cell), row.some(Boolean) && rows.push(row), rows;
}
const COLS = ['A', 'B', 'C', 'D', 'E', 'F'], esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function csvToQuestions(text: string): any[] {
  const [head, ...rows] = parseCSV(text); if (!head) return [];
  const h = head.map(x => x.trim()), hs = new Set(h), hi = COLS.some(L => hs.has(L + '_image')), ha = COLS.some(L => hs.has(L + '_audio')), ht = hs.has('tags') || hs.has('tag');
  return rows.map(r => {
    const o: Record<string, string> = {}; for (let i = 0; i < h.length; i++) o[h[i]] = (r[i] ?? '').trim();
    let last = -1; for (let i = 0; i < COLS.length; i++) if (o[COLS[i]] || o[COLS[i] + '_image'] || o[COLS[i] + '_audio']) last = i;
    const options = COLS.slice(0, last + 1).map(L => ({ text: o[L] ?? '', ...(hi ? { image: o[L + '_image'] ?? '' } : {}), ...(ha ? { audio: o[L + '_audio'] ?? '' } : {}) }));
    const q: any = { ...o, options, ...(ht ? { tags: (o.tags || o.tag || '').split('|').map(s => s.trim()).filter(Boolean) } : {}) };
    for (const L of COLS) { delete q[L]; delete q[L + '_image']; delete q[L + '_audio']; }
    if (o.type === '填空') q.answer = (o.answer ?? '').split('|').map(s => s.trim()).filter(Boolean); if (o.difficulty) q.difficulty = Number(o.difficulty); return q;
  });
}
export const toCSV = (head: string[], rows: Record<string, unknown>[]) => '\uFEFF' + [head.join(','), ...rows.map(r => head.map(k => esc(r[k])).join(','))].join('\r\n');
