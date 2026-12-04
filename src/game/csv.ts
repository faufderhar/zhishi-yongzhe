export function parseCSV(text: string): string[][] {
  const s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text, rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(Boolean)) rows.push(row);
  return rows;
}
const COLS = ['A', 'B', 'C', 'D', 'E', 'F'];
export function csvToQuestions(text: string): any[] {
  const [head, ...rows] = parseCSV(text);
  if (!head) return [];
  const h = head.map(x => x.trim()), hSet = new Set(h);
  const hasImg = COLS.some(L => hSet.has(L + '_image')), hasAud = COLS.some(L => hSet.has(L + '_audio')), hasTags = hSet.has('tags') || hSet.has('tag');
  return rows.map(r => {
    const o: Record<string, string> = {};
    for (let i = 0; i < h.length; i++) o[h[i]] = (r[i] ?? '').trim();
    let lastOpt = -1;
    for (let i = 0; i < COLS.length; i++) if (o[COLS[i]] || o[COLS[i] + '_image'] || o[COLS[i] + '_audio']) lastOpt = i;
    const options: any[] = [];
    for (let i = 0; i <= lastOpt; i++) {
      const L = COLS[i];
      options.push({ text: o[L] ?? '', ...(hasImg ? { image: o[L + '_image'] ?? '' } : {}), ...(hasAud ? { audio: o[L + '_audio'] ?? '' } : {}) });
    }
    const q: any = { ...o, options, ...(hasTags ? { tags: (o.tags || o.tag || '').split('|').map(s => s.trim()).filter(Boolean) } : {}) };
    for (const L of COLS) { delete q[L]; delete q[L + '_image']; delete q[L + '_audio']; }
    if (o.type === '填空') q.answer = (o.answer ?? '').split('|').map(s => s.trim()).filter(Boolean);
    if (o.difficulty) q.difficulty = Number(o.difficulty);
    return q;
  });
}
const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCSV = (head: string[], rows: Record<string, unknown>[]) => '\uFEFF' + [head.join(','), ...rows.map(r => head.map(k => esc(r[k])).join(','))].join('\r\n');
