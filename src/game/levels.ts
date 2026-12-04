import { isBossOnly, shuffle, type Question } from './questions';
import { STAR3, STAR2 } from './balance';
import type { LevelKind } from './grades';
import LEVEL_ALIASES from './levelAliases.json';

const ALIASES = LEVEL_ALIASES as Record<string, string[]>, ALIAS_CLOSURE = new Map<string, string[]>();
for (const k in ALIASES) {
  const seen = new Set<string>(), q = [...(ALIASES[k] ?? [])];
  for (let i = 0; i < q.length; i++) {
    const x = q[i]; if (!x || x === k || seen.has(x)) continue;
    seen.add(x); for (const nx of ALIASES[x] ?? []) if (!seen.has(nx)) q.push(nx);
  }
  if (seen.size) ALIAS_CLOSURE.set(k, [...seen]);
}
function expandAliases(seed: Iterable<string>, self?: string): string[] {
  const seen = new Set<string>();
  for (const k of seed) { if (!k || k === self || seen.has(k)) continue; seen.add(k); for (const c of ALIAS_CLOSURE.get(k) ?? []) if (c !== self) seen.add(c); }
  return [...seen];
}

export interface Level {
  lesson?: string; ord?: number; bossPool?: string[]; id: string; chapter: string; index: number; kind: LevelKind; name: string;
  pool: string[]; volume: string; unit: string; aliases?: string[]; redirect?: string; fresh?: string[]; parts?: string[]; term?: 1 | 2; sem?: 1 | 2;
}
export interface Chapter { subject: string; name: string; icon: string; levels: Level[]; volumes: string[]; count: number }
export const AREA: Record<string, [string, string]> = {
  数学: ['数之城', '🔢'], 语文: ['墨韵山', '🖌️'], 英语: ['星语港', '🔤'], 诗词: ['诗词江湖', '📜'], 历史: ['时光长廊', '⏳'],
  物理: ['力之塔', '🧲'], 化学: ['炼金工坊', '⚗️'], 科学: ['探索森林', '🔬'], 道德与法治: ['正义广场', '⚖️'], 生物: ['生命花园', '🧬'],
  地理: ['山河地图', '🌏'], 政治: ['理想议事厅', '🏛️'], 数数: ['数数小路', '🍎'], 颜色形状: ['彩虹花园', '🌈'], 认识动物: ['动物农场', '🐮'], 生活常识: ['温馨小屋', '🏠'], 儿歌古诗: ['儿歌小河', '🎵'],
};
export const CHUNK = 8, MERGE_BELOW = 4, SPLIT_AT = 6, SHORT_CN = 3, RETREAT_CLEAR = 0.4;
export const NEVER_MERGE = new Set(['语文', '诗词', '儿歌古诗']), BANK_ORDER_GRADES = new Set(['K2', 'K3', '8', '11']);
const SUBJECT_ORDER = ['数数', '颜色形状', '认识动物', '生活常识', '儿歌古诗', '数学', '语文', '英语', '诗词', '科学', '历史', '道德与法治', '地理', '政治', '物理', '化学', '生物'];
const SUBJECT_SET = new Set(SUBJECT_ORDER), SUBJECT_RANK = new Map(SUBJECT_ORDER.map((s, i) => [s, i + 1]));
const UNIT_VOL = /[上下]$|必修|选修|纲要|^[\dA-Z]+[AB]$|一轮复习/, UNIT_MARK = /^(?:第[一二三四五六七八九十\d]+(?:单元|[章课节])|专题\s*\d+|引言$)/;

export function splitLesson<T>(plain: T[], legacy = false): T[][] {
  if (!plain.length) return [[]];
  if (legacy) {
    const ch: T[][] = [];
    for (let i = 0; i < plain.length; i += CHUNK) ch.push(plain.slice(i, i + CHUNK));
    if (ch.length > 1 && ch[ch.length - 1].length < 4) ch[ch.length - 2].push(...ch.pop()!);
    return ch;
  }
  const n = Math.max(1, Math.min(Math.ceil(plain.length / CHUNK), Math.floor(plain.length / 6))), base = Math.floor(plain.length / n), extra = plain.length % n, out: T[][] = [];
  for (let k = 0, i = 0; k < n; k++) { const sz = base + (k < extra ? 1 : 0); out.push(plain.slice(i, i + sz)); i += sz; }
  return out;
}
export function splitDot(u: string, parens?: boolean): string[] {
  const out: string[] = [], par = parens ?? /^(八[上下]|选择性必修)/.test(u); let cur = '', depth = 0;
  for (let i = 0; i < u.length; i++) {
    const ch = u[i];
    if (ch === '《' || (par && ch === '（')) depth++; if (ch === '》' || (par && ch === '）')) depth = Math.max(0, depth - 1);
    if (ch === '·' && !depth) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}
const SHORT_CACHE = new Map<string, string>(), SEC_CACHE = new Map<string, number | null>();
export function shortUnit(u?: string): string {
  if (!u) return '';
  let res = SHORT_CACHE.get(u); if (res !== undefined) return res;
  const parts = splitDot(u, true); let t = parts[parts.length - 1];
  if (parts.length > 1) {
    let last = (UNIT_VOL.test(parts[0]) ? 1 : 0) - 1;
    for (let j = last + 1; j < parts.length; j++) if (UNIT_MARK.test(parts[j]) || SUBJECT_SET.has(parts[j])) last = j;
    if (last >= 0 && last < parts.length - 1) t = parts.slice(last + 1).join('·');
  }
  SHORT_CACHE.set(u, (res = (t || u).replace(/^第[一二三四五六七八九十\d]+(?:单元|[章课节])\s*/, ''))); return res;
}
function secNum(u?: string): number | null {
  if (!u) return null;
  let v = SEC_CACHE.get(u); if (v !== undefined) return v;
  const i = u.lastIndexOf('·'), m = (i >= 0 ? u.slice(i + 1) : u).match(/^(\d+)\.(\d+)/);
  SEC_CACHE.set(u, (v = m ? +m[1] * 1000 + +m[2] : null)); return v;
}

type Sub = { volume: string; units: string[]; qs: Question[]; parts?: string[] };
type Group = { volume: string; title: string; subs: Sub[]; tag?: string; chKey?: string };

function legacyIdsOf(subject: string, g: Group, splitSub: { plain: Question[]; multi: Question[]; lesson: string }[]): Map<string, string> {
  const om = new Map<string, string>(), normals: { c: Question[]; sub: number }[] = [], eords = new Map<string, number>();
  for (let si = 0; si < splitSub.length; si++) for (const c of splitLesson(splitSub[si].plain, true)) normals.push({ c, sub: si });
  let recent: Question[][] = [], prevSub = -1, subOrd = 0;
  for (let k = 0; k < normals.length; k++) {
    const { c, sub } = normals[k], s = splitSub[sub];
    if (sub !== prevSub) { recent = []; subOrd = 0; prevSub = sub; }
    recent.push(c);
    om.set(`normal|${s.lesson}|${subOrd++}`, `${subject}|N|${(c[0] ?? s.multi[0]).key}`);
    if (recent.length === 3 && k < normals.length - 1) {
      const eord = eords.get(s.lesson) ?? 0; eords.set(s.lesson, eord + 1);
      om.set(`elite|${s.lesson}|${eord}`, `${subject}|E|${recent[0][0].key}`); recent = [];
    }
  }
  return om;
}

export function buildChapters(qs0: Question[], volumes: string[] | null = null, all?: Question[]): Chapter[] {
  const qs: Question[] = [], bq: Question[] = [], volSet = volumes ? new Set(volumes) : null, groupHomes = new Map<string, string>();
  for (let i = 0; i < qs0.length; i++) (isBossOnly(qs0[i]) ? bq : qs).push(qs0[i]);
  const chs = ensureBoss(linkShortChinese(buildChapters0(qs, volSet, groupHomes), zeroCnLessons(qs, volSet, all)));
  if (bq.length) {
    const bySV = new Map<string, Level[]>(), assigned = new Map<Level, string[]>();
    for (const ch of chs) for (const l of ch.levels) if (l.kind === 'boss') { const k = `${ch.subject}|${l.volume}`; (bySV.get(k) ?? bySV.set(k, []).get(k)!).push(l); }
    for (const q of bq) {
      if (volSet && !volSet.has(q.volume)) continue;
      const bosses = bySV.get(`${q.subject}|${q.volume}`); if (!bosses) continue;
      const ch = chapterOf(q.unit), unitTitle = (ch && groupHomes.get(`${q.subject}|${q.volume}|K:${ch.key}`)) ?? groupHomes.get(`${q.subject}|${q.volume}|U:${q.unit ?? ''}`) ?? (ch?.title || shortUnit(q.unit) || q.volume);
      for (const l of bosses) if (l.id.includes('|VB|') || l.unit === unitTitle) (assigned.get(l) ?? assigned.set(l, []).get(l)!).push(q.key);
    }
    for (const [l, ks] of assigned) if (ks.length) l.bossPool = ks;
  }
  return chs;
}
export function ensureBoss(chs: Chapter[]): Chapter[] {
  for (const ch of chs) {
    if (ch.levels.some(l => l.kind === 'boss')) continue;
    for (const v of new Set(ch.levels.map(l => l.volume))) {
      const ls = ch.levels.filter(l => l.volume === v && !l.redirect), pool = [...new Set(ls.flatMap(l => l.pool))];
      if (ls.length < 2 || pool.length < 8) continue;
      const last = ls[ls.length - 1], id = `${ch.subject}|VB|${pool[0]}`, al = ALIASES[id] ? expandAliases(ALIASES[id], id) : [];
      ch.levels.splice(ch.levels.indexOf(last) + 1, 0, { id, chapter: ch.subject, index: 0, kind: 'boss', name: '本册 Boss', pool, volume: v, unit: last.unit, ...(al.length ? { aliases: al } : {}) });
    }
    for (let i = 0; i < ch.levels.length; i++) ch.levels[i].index = i + 1;
  }
  return chs;
}
function zeroCnLessons(qs: Question[], volSet: Set<string> | null, all?: Question[]) {
  if (!all?.length) return [];
  const have = new Set<string>(), out = new Map<string, Question>();
  for (let i = 0; i < qs.length; i++) if (qs[i].subject === '语文') have.add(qs[i].volume + '|' + (qs[i].unit ?? ''));
  for (let i = 0; i < all.length; i++) {
    const q = all[i]; if (q.subject !== '语文' || (volSet && !volSet.has(q.volume))) continue;
    const k = q.volume + '|' + (q.unit ?? ''); if (!have.has(k) && !out.has(k)) out.set(k, q);
  }
  return [...out.values()];
}

function buildChapters0(qs: Question[], volSet: Set<string> | null, groupHomes: Map<string, string>): Chapter[] {
  const bySubj = new Map<string, Question[]>();
  for (let i = 0; i < qs.length; i++) { const q = qs[i]; if (!volSet || volSet.has(q.volume)) (bySubj.get(q.subject) ?? bySubj.set(q.subject, []).get(q.subject)!).push(q); }
  return [...bySubj.keys()].sort((a, b) => (SUBJECT_RANK.get(a) ?? 99) - (SUBJECT_RANK.get(b) ?? 99)).map(subject => {
    const list = bySubj.get(subject)!, volSeen = new Set<string>(), volOrder: string[] = [], bankOrder = BANK_ORDER_GRADES.has(list[0]?.grade ?? '');
    type Bucket = Sub & { v: number; ck: string; sec: number | null; fs: number; sorted: boolean };
    const bySub = new Map<string, Bucket>(), buckets: Bucket[] = [];
    for (let i = 0; i < list.length; i++) {
      const q = list[i], u = q.unit ?? '', uk = q.volume + '|' + u;
      if (!volSeen.has(q.volume)) { volSeen.add(q.volume); volOrder.push(q.volume); }
      let sb = bySub.get(uk);
      if (!sb) {
        const ch = bankOrder ? null : chapterOf(q.unit);
        bySub.set(uk, (sb = { volume: q.volume, units: [u], qs: [q], v: 0, ck: bankOrder ? '' : unitKey(ch ? ch.key : q.unit), sec: bankOrder ? null : secNum(q.unit), fs: q.order, sorted: true }));
        buckets.push(sb);
      } else { if (q.order < sb.qs[sb.qs.length - 1].order) sb.sorted = false; sb.qs.push(q); }
    }
    volOrder.sort((a, b) => volRank(a) - volRank(b));
    const volIdx = new Map(volOrder.map((v, i) => [v, i]));
    for (const b of buckets) { b.v = volIdx.get(b.volume)!; if (!b.sorted) b.qs.sort((a, b2) => a.order - b2.order); }
    const ck = (r: Bucket) => r.ck;
    buckets.sort((a, b) => (a.v - b.v) || (bankOrder ? a.fs - b.fs : (a.ck !== b.ck ? a.ck.localeCompare(ck(b), 'en') : 0) || (a.sec !== null && b.sec !== null && a.sec !== b.sec ? a.sec - b.sec : a.fs - b.fs)));
    const groups: Group[] = [];
    for (const sb of buckets) {
      const ch = chapterOf(sb.units[0]), last = groups[groups.length - 1];
      if (last && last.volume === sb.volume && ch && last.chKey === ch.key) last.subs.push(sb);
      else groups.push({ volume: sb.volume, title: ch?.title || shortUnit(sb.units[0]) || sb.volume, subs: [sb], chKey: ch?.key });
    }
    if (bankOrder) {
      const vols = new Map<string, Set<string>>();
      for (const g of groups) if (!g.chKey) (vols.get(g.title) ?? vols.set(g.title, new Set()).get(g.title)!).add(g.volume);
      for (const g of groups) if ((vols.get(g.title)?.size ?? 0) > 1) { g.tag = `（${volShort(g.volume)}）`; g.title += g.tag; }
    }
    const levels: Level[] = [], eords = new Map<string, number>();
    for (const g of groups) {
      if (g.chKey) groupHomes.set(`${subject}|${g.volume}|K:${g.chKey}`, g.title);
      for (const sb of g.subs) for (const u of sb.units) groupHomes.set(`${subject}|${g.volume}|U:${u}`, g.title);
      g.subs = mergeSmallLessons(subject, g.subs);
      const splitSub = g.subs.map(sb => {
        const plain: Question[] = [], multi: Question[] = [];
        for (let i = 0; i < sb.qs.length; i++) (sb.qs[i].type === '多选' ? multi : plain).push(sb.qs[i]);
        return { sb, plain, multi, lesson: `${g.volume}|${sb.units.join('+')}` };
      });
      const om = g.subs.some(sb => sb.qs.length > CHUNK) ? legacyIdsOf(subject, g, splitSub) : null, meta = { volume: g.volume, unit: g.title }, all = g.subs.flatMap(x => x.qs);
      const normals: { c: Question[]; name: string; sub: number; res?: Question[] }[] = [], subFirst: number[] = [];
      for (let si = 0; si < splitSub.length; si++) {
        subFirst[si] = normals.length;
        const { sb, plain } = splitSub[si], chunks = splitLesson(plain, false), nm = sb.units.map(u => shortUnit(u) || sb.volume).join(' + ') + (g.tag ?? '');
        for (let k = 0; k < chunks.length; k++) normals.push({ c: chunks[k], name: chunks.length > 1 ? `${nm} ${k + 1}` : nm, sub: si });
      }
      for (let k = 0; k + 2 < normals.length; k++) {
        const s0 = normals[k].sub;
        if (normals[k + 1].sub !== s0 || normals[k + 2].sub !== s0 || (k - subFirst[s0]) % 3 !== 0 || k + 2 >= normals.length - 1) continue;
        for (let j = k; j < k + 3; j++) { const r = Math.min(2, normals[j].c.length - 6); if (r > 0) normals[j].res = normals[j].c.splice(normals[j].c.length - r, r); }
      }
      let recent: Question[][] = [], reserved: Question[] = [], subOrd = 0, prevSub = -1;
      for (let k = 0; k < normals.length; k++) {
        const { c, name, sub, res } = normals[k], { sb, multi, lesson } = splitSub[sub];
        if (sub !== prevSub) { recent = []; reserved = []; subOrd = 0; prevSub = sub; }
        if (res) reserved.push(...res);
        recent.push(c);
        const nid = `${subject}|N|${(c[0] ?? multi[0]).key}`, ord = subOrd++, oid = om?.get(`normal|${lesson}|${ord}`);
        const partAl = sb.parts && k === subFirst[sub] ? sb.parts.filter(x => x !== nid) : undefined;
        const lv: Level = { id: nid, chapter: subject, index: levels.length + 1, kind: 'normal', name, pool: [...c, ...multi].map(q => q.key), ...meta, lesson, ord };
        if (partAl) { lv.parts = partAl; lv.aliases = partAl; }
        if (oid && oid !== nid) lv.aliases = [...(lv.aliases ?? []), oid];
        levels.push(lv);
        if (recent.length === 3 && k < normals.length - 1) {
          const pool = [...reserved, ...recent.flat()], eid = `${subject}|E|${recent[0][0].key}`, fresh = reserved.map(q => q.key); recent = []; reserved = [];
          const eord = eords.get(lesson) ?? 0; eords.set(lesson, eord + 1);
          const eoid = om?.get(`elite|${lesson}|${eord}`), elv: Level = { id: eid, chapter: subject, index: levels.length + 1, kind: 'elite', name: '精英挑战', pool: pool.map(q => q.key), ...meta, lesson, ord: eord };
          if (fresh.length) elv.fresh = fresh; if (eoid && eoid !== eid) elv.aliases = [eoid];
          levels.push(elv);
        }
      }
      if (all.length >= 12) levels.push({ id: `${subject}|B|${all[0].key}`, chapter: subject, index: levels.length + 1, kind: 'boss', name: '章节 Boss', pool: all.map(q => q.key), ...meta, aliases: g.subs.filter((x, i) => i > 0 && x.qs.length >= 12).map(x => `${subject}|B|${x.qs[0].key}`) });
    }
    for (const l of levels) {
      const base = ALIASES[l.id];
      if (l.aliases?.length || base?.length) { const al = expandAliases([...(l.aliases ?? []), ...(base ?? [])], l.id); if (al.length) l.aliases = al; else delete l.aliases; }
    }
    const [name, icon] = AREA[subject] ?? [subject + '之地', '⭐'];
    return { subject, name, icon, levels, volumes: volOrder, count: list.length };
  });
}

export function mergeSmallLessons(subject: string, subs: Sub[]): Sub[] {
  if (NEVER_MERGE.has(subject)) return subs;
  const out: Sub[] = [], idOf = (x: Sub) => `${subject}|N|${(x.qs.find(q => q.type !== '多选') ?? x.qs[0]).key}`;
  for (const sb of subs) {
    const last = out[out.length - 1];
    if (last && last.volume === sb.volume && sb.qs.length < SPLIT_AT && (last.parts || last.qs.length < SPLIT_AT) && (last.qs.length < MERGE_BELOW || (sb.qs.length < MERGE_BELOW && last.qs.length < SPLIT_AT))) {
      out[out.length - 1] = { volume: last.volume, units: [...last.units, ...sb.units], qs: [...last.qs, ...sb.qs], parts: [...(last.parts ?? [idOf(last)]), idOf(sb)] };
    } else out.push({ ...sb });
  }
  return out;
}
const poemTitle = (s: string) => s.replace(/[（(][^）)]*[）)]/g, '').replace(/^.*?古诗(?:词)?(?:[一二三四两]首)?\s*/, '').replace(/[《》\s]/g, '');
export function linkShortChinese(chs: Chapter[], zero: Question[] = []): Chapter[] {
  const cn = chs.find(c => c.subject === '语文'), po = chs.find(c => c.subject === '诗词'); if (!cn) return chs;
  const poems = (po?.levels ?? []).filter(l => l.kind === 'normal').map(p => ({ p, pt: poemTitle(p.name) })).filter(x => x.pt.length >= 2);
  const findPoem = (t: string) => t.length >= 2 ? poems.find(({ pt }) => pt === t || t.includes(pt) || pt.includes(t))?.p : undefined;
  const keep: Level[] = [];
  for (const l of cn.levels) {
    if (l.kind !== 'normal' || l.pool.length >= SHORT_CN) { keep.push(l); continue; }
    const hit = findPoem(poemTitle(l.name)); if (hit) keep.push({ ...l, redirect: hit.id, name: `${l.name} → 古诗关` });
  }
  for (const q of zero) {
    const nm = shortUnit(q.unit) || q.volume, hit = findPoem(poemTitle(nm)); if (!hit) continue;
    const unit = chapterOf(q.unit)?.title || nm; let at = -1;
    for (let i = 0; i < keep.length; i++) if (keep[i].volume === q.volume && keep[i].unit === unit) at = i;
    const lv: Level = { id: `语文|R|${q.key}`, chapter: '语文', index: 0, kind: 'normal', name: `${nm} → 古诗关`, pool: [], volume: q.volume, unit, redirect: hit.id };
    if (at >= 0) keep.splice(at + 1, 0, lv); else keep.push(lv);
  }
  for (let i = 0; i < keep.length; i++) keep[i].index = i + 1;
  cn.levels = keep; return chs;
}

export const volShort = (v: string) => v.replace(/^选择性必修/, '选必').replace(/第([一二三四])册$/, '$1').replace(/册$/, '');
const VOL_RULES: [RegExp, number][] = [[/^必修第四册$/, 2.55], [/^选择性必修(第一册|上册)$/, 2.61], [/^选择性必修(第二册|中册)$/, 2.62], [/^选择性必修(第三册|下册)$/, 2.63], [/通用/, 3], [/上册|上$|第一册|7A|\(7A\)/, 1], [/下册|下$|第二册|7B|\(7B\)/, 2], [/第三册/, 2.5], [/未标/, 9]];
export const volRank = (v: string) => VOL_RULES.find(([re]) => re.test(v))?.[1] ?? 5;
export const levelsOfUnit = (levels: Level[], l: Level) => levels.filter(x => x.volume === l.volume && x.unit === l.unit);
export const STAR_RULES = '⭐ 过关　⭐⭐ 答对六成　⭐⭐⭐ 答对八成';
export const STAR_RULES_ROUND = '⭐ 过关　⭐⭐ 答对六成　⭐⭐⭐ 答对八成、没复活、剩一半血以上';
export const STAR_RULES_J_NORMAL = STAR_RULES_ROUND + '，还要答对 1 道挑战题 🔥';
export const STAR_RULES_K = '⭐ 过关　⭐⭐ 第一次就答对六成　⭐⭐⭐ 第一次就答对八成';
export const starRulesFor = (band: string, kind?: LevelKind | string) => band === 'K' ? STAR_RULES_K : band === 'G1' ? STAR_RULES : band === 'J' && kind === 'normal' ? STAR_RULES_J_NORMAL : STAR_RULES_ROUND;
export const STAR_NOTE = '答对率 = 答对的题 ÷ 答过的题（攻击题和闪避题都算；超时算错，漏选算半道；复活题不算）。复活过的关最多 ⭐⭐。怪物撤退时，答对四成以上得 ⭐，不到四成没有星。时间用完没有星。初中普通关的 ⭐⭐⭐ 还要答对 1 道挑战题——这一关挑战按钮一直是灰的（没有更难的题）就不用。同一关每天从第 3 次起不再加星，地图上显示最好成绩。';
export const retreatCleared = (r: { correct: number; total: number }) => !!r.total && r.correct / r.total >= RETREAT_CLEAR - 1e-9;
export const CHAL_STAR_HINT = '其他条件都够 ⭐⭐⭐ 了，就差答对 1 道挑战题';
export const chalNeedOf = (mode: string | null | undefined, kind: LevelKind | string, chalSeen: boolean) => mode === 'j' && kind === 'normal' && chalSeen;
export const chalMissing = (r: { chalNeed?: boolean; chalRight?: number }) => !!r.chalNeed && !(r.chalRight ?? 0);
export function levelStars(r: { win: boolean; correct: number; total: number; revived: boolean; retreat?: boolean; timeUp?: boolean; hpPct?: number; chalNeed?: boolean; chalRight?: number }) {
  if (r.timeUp || (r.retreat && !retreatCleared(r))) return 0;
  const s0 = starsFor(r.win, r.total ? r.correct / r.total : 0, r.revived, r.hpPct ?? 1), s = s0 === 3 && chalMissing(r) ? 2 : s0;
  return r.retreat ? Math.min(1, s) : s;
}
export const chalCostStar = (r: Parameters<typeof levelStars>[0]) => levelStars(r) === 2 && levelStars({ ...r, chalNeed: false }) === 3;
export const starsFor = (win: boolean, accuracy: number, revived: boolean, hpPct = 1): number =>
  !win ? 0 : accuracy >= STAR3.acc - 1e-9 ? (revived || hpPct < STAR3.hp - 1e-9 ? 2 : 3) : accuracy >= STAR2.acc - 1e-9 ? 2 : 1;

export function elitePool<T extends { key: string }>(pool: T[], fresh: string[] = [], seen: Set<string>, wrong: Set<string>, n: number, assigned: Set<string> = new Set(), rnd?: () => number): T[] {
  const f = new Set(fresh), a: T[] = [], b: T[] = [], b2: T[] = [], c: T[] = [], d: T[] = [];
  for (const q of pool) (!seen.has(q.key) ? (f.has(q.key) ? a : assigned.has(q.key) ? b2 : b) : wrong.has(q.key) ? c : d).push(q);
  const un = [...a, ...b, ...b2], mix = (xs: T[]) => rnd ? shuffle(xs, rnd) : xs;
  return un.length >= n ? un : [...un, ...[...mix(c), ...mix(d)].slice(0, n - un.length)];
}
export const lessonRank = (levelKeys: Set<string>, seen: Set<string>, wrong: Set<string>) => (q: { key: string }) => (!seen.has(q.key) ? 0 : wrong.has(q.key) ? 2 : 4) + (levelKeys.has(q.key) ? 0 : 1);
export function assignedBefore(levels: Level[], level: Level): Set<string> {
  const out = new Set<string>();
  for (const l of levels) { if (l.id === level.id) break; if (l.volume === level.volume && l.unit === level.unit) for (const k of l.pool) out.add(k); }
  return out;
}
export function capMulti<T extends { key: string; type: string }>(qs: T[], pool: T[], cap = 2): T[] {
  let m = 0, si = 0; const used = new Set(qs.map(q => q.key)), spare = pool.filter(q => q.type !== '多选' && !used.has(q.key)), out: T[] = [];
  for (const q of qs) { if (q.type === '多选' && ++m > cap) { if (si < spare.length) out.push(spare[si++]); continue; } out.push(q); }
  return out;
}
export function bossPool<T extends { key: string }>(pool: T[], seen: Set<string>, wrong: Set<string>, n: number, freshFirst: Set<string> = new Set()): T[] {
  const fresh: T[] = [], bad: T[] = [], rest: T[] = [];
  for (const q of pool) (!seen.has(q.key) ? fresh : wrong.has(q.key) ? bad : rest).push(q);
  fresh.sort((x, y) => +freshFirst.has(y.key) - +freshFirst.has(x.key));
  const pref = [...fresh, ...bad]; return pref.length >= n ? pref : [...pref, ...rest];
}
export function starOf(l: Level, stars: Record<string, number>) {
  let m = stars[l.id] ?? 0;
  if (l.aliases) for (let i = 0; i < l.aliases.length; i++) { const v = stars[l.aliases[i]] ?? 0; if (v > m) m = v; }
  return m;
}
export function migrateStars(levels: Level[], stars: Record<string, number>): Record<string, number> | null {
  let nx: Record<string, number> | null = null;
  for (const l of levels) { const v = starOf(l, stars); if (v > (stars[l.id] ?? 0)) { nx ??= { ...stars }; nx[l.id] = v; } }
  return nx;
}
export function missingPrereqs(levels: Level[], i: number, stars: Record<string, number>): Level[] {
  const out: Level[] = [];
  for (let j = i - 1; j >= 0; j--) { const p = levels[j]; if (p.unit !== levels[i].unit || p.volume !== levels[i].volume) break; if (!p.redirect && starOf(p, stars) <= 0) out.push(p); }
  return out.reverse();
}
export function isUnlocked(levels: Level[], i: number, stars: Record<string, number>) {
  if (i < 0 || i >= levels.length) return false;
  if (levels[i].redirect || (stars[levels[i].id] ?? 0) > 0) return true;
  let j = i - 1; while (j >= 0 && levels[j].redirect) j--;
  return j < 0 || levels[j].unit !== levels[i].unit || levels[j].volume !== levels[i].volume || starOf(levels[j], stars) > 0;
}

const CH_CACHE = new Map<string, { key: string; title: string } | null>(), UK_CACHE = new Map<string, string>();
const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const cnNum = (t: string) => { if (t === '十') return 10; const m = t.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/); return m ? (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0) : t.length === 1 ? CN[t] : NaN; };
const CH_PATTERNS: [RegExp, (m: RegExpMatchArray, sg: string) => { key: string; title: string }][] = [
  [/^专题\s*(\d+)/, (m, sg) => ({ key: '专题' + m[1], title: sg.replace(/\s*第[一二三四五六七八九十]+单元.*$/, '').trim() })],
  [/^第([一二三四五六七八九十\d]+)([章单元课]+)/, (m, sg) => ({ key: '第' + (/\d/.test(m[1]) ? m[1] : String(cnNum(m[1]))) + m[2], title: sg.trim() })],
  [/\bUnit\s*(\d+)/i, (m, sg) => ({ key: 'Unit' + m[1], title: sg.replace(/（.*$|\(.*$/, '').trim() })],
  [/^(\d+)\.\d+/, m => ({ key: '第' + m[1] + '章', title: '第' + m[1] + '章' })],
  [/^([一二三四五六七八九十]+)[\s、]/, (m, sg) => ({ key: '第' + cnNum(m[1]) + '单元', title: sg.trim() })],
];
export function chapterOf(u?: string): { key: string; title: string } | null {
  if (!u) return null;
  let hit = CH_CACHE.get(u); if (hit !== undefined) return hit;
  const segs = splitDot(u), body = segs.length > 1 && /[上下]$|必修|选修|纲要|^[\dA-Z]+[AB]$/.test(segs[0]) ? segs.slice(1) : segs;
  hit = null;
  outer: for (const sg of body) for (const [re, fn] of CH_PATTERNS) { const m = sg.match(re); if (m) { hit = fn(m, sg); break outer; } }
  CH_CACHE.set(u, hit); return hit;
}
export function unitKey(u?: string): string {
  const s = u ?? ''; let hit = UK_CACHE.get(s); if (hit !== undefined) return hit;
  UK_CACHE.set(s, (hit = s.replace(/[一二三四五六七八九十]+/g, m => { const n = cnNum(m); return isNaN(n) ? m : String(n).padStart(3, '0'); }).replace(/\d+/g, m => m.padStart(4, '0'))));
  return hit;
}
