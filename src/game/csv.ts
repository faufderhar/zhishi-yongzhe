/* CSV 导入（UTF-8，可带 BOM）：表头见 GDD §6.3；A–F 列 + X_image/X_audio；tag 用 | 分隔；填空 answer 用 | 分隔 */
export function parseCSV(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
/** CSV 行 → v0.3 JSON 题目对象 */
export function csvToQuestions(text: string): any[] {
  const [head, ...rows] = parseCSV(text);
  if (!head) return [];
  const h = head.map(x => x.trim());
  return rows.map(r => {
    const o: Record<string, string> = {};
    h.forEach((k, i) => { o[k] = (r[i] ?? '').trim(); });
    const cols = 'ABCDEF';
    const hasImg = [...cols].some(L => h.includes(L + '_image'));
    const hasAud = [...cols].some(L => h.includes(L + '_audio'));
    let lastOpt = -1;
    for (let i = 0; i < cols.length; i++) {
      const L = cols[i];
      if (o[L] || o[L + '_image'] || o[L + '_audio']) lastOpt = i;
    }
    const options: any[] = [];
    for (let i = 0; i <= lastOpt; i++) {
      const L = cols[i];
      options.push({
        text: o[L] ?? '',
        ...(hasImg ? { image: o[L + '_image'] ?? '' } : {}),
        ...(hasAud ? { audio: o[L + '_audio'] ?? '' } : {}),
      });
    }
    const q: any = { ...o, options, ...(h.includes('tags') || h.includes('tag') ? { tags: (o.tags || o.tag || '').split('|').map(s => s.trim()).filter(Boolean) } : {}) };
    for (const L of 'ABCDEF') { delete q[L]; delete q[L + '_image']; delete q[L + '_audio']; }
    if (o.type === '填空') q.answer = (o.answer ?? '').split('|').map(s => s.trim()).filter(Boolean);
    if (o.difficulty) q.difficulty = Number(o.difficulty);
    return q;
  });
}
const esc = (v: unknown) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function toCSV(head: string[], rows: Record<string, unknown>[]) {
  return '\uFEFF' + [head.join(','), ...rows.map(r => head.map(k => esc(r[k])).join(','))].join('\r\n');
}
