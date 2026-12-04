import { useEffect, useMemo, useRef, useState } from 'react';
import { GRADE_LABEL, type Question, type GradeKey } from '../game/questions';
import { PROFILE_GRADES, bandConfig } from '../game/grades';
import { roundModeOf } from '../game/rounds';
import { toCSV, logFileName, type BossLog } from '../game/bossLog';
import { TIP_KEYS } from '../ui/rules';
import { downloadFile } from '../ui/common';
import { RoundBattle } from '../ui/RoundBattle';
import { listBosses, simBoss, batch, batchCSV, bossQuestions, charsFor, seeded, type BossRow, type BatchStat, type CardPlan } from './bossLabSim';

type W = { __zyBossLab?: boolean; __zyBossLog?: BossLog; __zyTest?: boolean };
interface Cfg { grade: GradeKey; subj: string; charId: string; major: string; card: 'manual' | CardPlan; wager: boolean; auto: 'manual' | 'auto'; p: number; seed: number; n: number }
interface Fight { row: BossRow; qs: Question[]; extra: Question[]; lab: { rng: () => number; rnd: () => number; cur?: Question }; nonce: number; cfg: Cfg }
const INIT: Cfg = { grade: '11', subj: '数学', charId: '', major: '', card: 'std', wager: false, auto: 'auto', p: 1, seed: 1, n: 20 };
const win = () => window as unknown as W, fname = (r: BossRow) => r.level.id.replace(/[^\w\u4e00-\u9fff-]+/g, '_'), allTips = Object.fromEntries([...TIP_KEYS, 'betHint'].map(k => [k, true]));
const S = { box: { position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(16,20,40,.97)', color: '#fff', overflow: 'auto', padding: 12, fontSize: 13, textAlign: 'left' }, btn: { padding: '2px 8px', fontSize: 12, margin: '0 2px', minHeight: 0 }, row: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }, card: (bg: string) => ({ background: bg, padding: 8, borderRadius: 6, margin: '6px 0' }) } as const;
const COLS = ['科目', '册别', '章', 'Boss', '关卡 id', '题池', '血量（阶段）', ''];
export const LAB_GRADES = PROFILE_GRADES.filter(g => !!roundModeOf(bandConfig(g).band));
export const summaryText = ({ summary: s }: BossLog) => `${s.result} · ${s.turns} 回合 · 对 ${s.correct} 错 ${s.wrong} 漏选 ${s.partial}${s.correctToKill != null ? ` · 答对 ${s.correctToKill} 题击杀` : ''}${s.correctByPhase.length > 1 ? `（分阶段 ${s.correctByPhase.join(' + ')}）` : ''} · 总伤害 ${s.totalDealt}，平均 ${s.avgPerQ} · 技能 ${s.skills} 封顶 ${s.caps} · 剩余血量 ${s.playerHp}${s.revived ? ' · 复活过' : ''} · 用时 ${s.seconds}s`;

function useAutoDriver(f: Fight | null, root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!f || f.cfg.auto !== 'auto') return;
    const { cfg } = f, pa = seeded(cfg.seed * 2 + 1); let lastQ: string | undefined, ok = true, typed = false;
    const el = (sel: string) => root.current?.querySelector<HTMLElement>(sel) ?? null, hit = (sel: string) => { const e = el(sel) as HTMLButtonElement | null; return !!(e && !e.disabled && (e.click(), 1)); };
    const t = setInterval(() => {
      const r = root.current; if (!r) return; r.querySelectorAll<HTMLElement>('.first-tip').forEach(x => x.click());
      if (hit('[data-testid=chal-normal]')) return;
      const go = el('[data-testid=card-std]') ? `[data-testid=card-${cfg.card === 'heavy' ? 'heavy' : 'std'}]` : el('[data-testid=bet-go]') ? '[data-testid=bet-go]' : '';
      if (go) { if (cfg.card === 'manual') return; const b = el('[data-testid=bet-toggle]'); return void (b && (b.dataset.on === '1') !== cfg.wager ? b.click() : hit(go)); }
      if (hit('[data-testid=wager-sure]') || hit('[data-testid=revive-yes]')) return;
      const cur = f.lab.cur;
      if (cur) {
        const id = cur.key + ':' + (r.querySelector('.revive-banner')?.textContent ?? ''); if (id !== lastQ) { lastQ = id; ok = pa() < cfg.p; typed = false; }
        const opts = [...r.querySelectorAll<HTMLButtonElement>('.quiz .opt[data-testid^=opt-]')];
        if (opts.length) {
          const right = opts.filter(b => cur.answer.includes(b.dataset.testid!.slice(4))), wrongs = opts.filter(b => !right.includes(b)), okBtn = el('.multi-ok') as HTMLButtonElement | null;
          if (okBtn) { const want = ok ? right : wrongs.slice(0, 1); for (const b of opts) if ((b.getAttribute('aria-pressed') === 'true') !== want.includes(b)) return b.click(); return void (!okBtn.disabled && okBtn.click()); }
          return void (ok ? right[0] : wrongs[0] ?? right[0])?.click();
        }
        const a = ok ? String(cur.answer[0]) : String(cur.answer[0]) + '7', inp = r.querySelector<HTMLInputElement>('.quiz input');
        if (inp) return void (inp.value !== a ? (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inp, a), inp.dispatchEvent(new Event('input', { bubbles: true }))) : hit('[data-testid=ok]'));
        if (el('.keypad')) { if (!typed) { typed = true; for (const ch of a) (el(`.keypad [data-key="${CSS.escape(ch)}"]`) as HTMLButtonElement | null)?.click(); return; } return void hit('[data-testid=ok]'); }
      }
      hit('[data-testid=next]');
    }, 250);
    return () => clearInterval(t);
  }, [f?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
}
const Sel = ({ l, id, v, on, o }: { l: string; id: string; v: string; on: (v: string) => void; o: [string, string][] }) => <label>{l} <select data-testid={'bosslab-' + id} value={v} onChange={e => on(e.target.value)}>{o.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>;
const Num = ({ l, id, v, min, max, step, on }: { l: string; id: string; v: number; min: number; max?: number; step?: number; on: (n: number) => void }) => <label>{l} <input data-testid={'bosslab-' + id} type="number" min={min} max={max} step={step} value={v} style={{ width: 60 }} onChange={e => on(Math.max(min, max != null ? Math.min(max, Number(e.target.value)) : Number(e.target.value)))} /></label>;

export default function BossLab({ qsOf, onEnsureAll }: { qsOf: (g: GradeKey) => Question[]; onEnsureAll?: () => void }) {
  const [open, setOpen] = useState(() => location.hash === '#bosslab' || /[?&]zytest=1\b/.test(location.search));
  useEffect(() => { if (open) onEnsureAll?.(); }, [open, onEnsureAll]);
  const [s, setS] = useState<Cfg>(INIT), set = (p: Partial<Cfg>) => setS(x => ({ ...x, ...p }));
  const [last, setLast] = useState<{ row: BossRow; log: BossLog; how: string } | null>(null), [bat, setBat] = useState<{ row: BossRow; b: BatchStat } | null>(null), [fight, setFight] = useState<Fight | null>(null);
  const froot = useRef<HTMLDivElement>(null); useAutoDriver(fight, froot);
  const qs = useMemo(() => open ? qsOf(s.grade) : [], [open, s.grade, qsOf]), rows = useMemo(() => qs.length ? listBosses(s.grade, qs) : [], [qs, s.grade]), subjects = useMemo(() => [...new Set(rows.map(r => r.subject))], [rows]);
  const shown = rows.filter(r => !s.subj || r.subject === s.subj), chars = charsFor(s.grade), ch0 = chars.find(c => c.id === s.charId) ?? chars[0], ch = s.major ? { ...ch0, major: s.major } : ch0;
  const opts = () => ({ charId: ch0.id, major: s.major || undefined, card: s.card === 'manual' ? 'std' as const : s.card, wager: s.wager, p: s.auto === 'auto' ? s.p : 1 });
  const show = (row: BossRow, log: BossLog, how: string) => { win().__zyBossLog = log; setLast({ row, log, how }); };
  const dl = (row: BossRow, ext: 'json' | 'csv', body: string, suffix = '') => downloadFile(logFileName(s.grade, fname(row) + suffix, ext), ext === 'csv' ? '\ufeff' + body : body, ext === 'csv' ? 'text/csv' : 'application/json');
  const enter = (row: BossRow) => { const lab = { rng: seeded(s.seed * 2 + 2), rnd: seeded(s.seed * 2 + 3) }, { start, pool } = bossQuestions(row, qs, seeded(s.seed * 2 + 4)); setLast(null); win().__zyBossLog = undefined; setFight({ row, qs: start, extra: pool.filter(x => !start.includes(x)), lab, nonce: Date.now(), cfg: s }); };
  const endFight = () => { const f = fight; setFight(null); const L = win().__zyBossLog; if (f && L) show(f.row, L, `进入 · 种子 ${f.cfg.seed}${f.cfg.auto === 'auto' ? ` · 自动 p=${f.cfg.p}` : ' · 手动'}`); };
  if (!open) return win().__zyTest ? null : <button data-testid="bosslab-btn" title="Boss 测试面板（仅测试版）" onClick={() => setOpen(true)} style={{ position: 'fixed', right: 8, bottom: 8, zIndex: 80, opacity: .45, fontSize: 18, padding: '2px 6px', minHeight: 0 }}>🧪</button>;
  if (fight) return <div ref={froot} data-testid="bosslab-fight" style={{ position: 'fixed', inset: 0, zIndex: 90, background: '#1d2340' }}><RoundBattle key={fight.nonce} cfg={bandConfig(s.grade)} c={ch} kind="boss" unit={fight.row.level.unit} title={fight.row.level.name} questions={fight.qs} extra={fight.extra} review={[]} reserve={[]} adj={[]} prior={[]} seen={new Set()} wrongHist={new Set()} tips={allTips} wagerOn lowGrade={s.grade === '3' || s.grade === '4'} labRng={fight.lab} onAnswer={() => {}} onEnd={endFight} onQuit={endFight} onFlag={() => {}} /><button data-testid="bosslab-abort" onClick={endFight} style={{ ...S.btn, position: 'fixed', right: 6, top: 6, zIndex: 95, opacity: .6 }}>✕ 回面板</button></div>;
  const row1: [string, string, string, (v: string) => void, [string, string][]][] = [
    ['年级', 'grade', s.grade, v => set({ grade: v as GradeKey, subj: '', charId: '', major: '' }), LAB_GRADES.map(g => [g, GRADE_LABEL[g] ?? g])],
    ['科目', 'subj', s.subj, subj => set({ subj }), [['', '全部'], ...subjects.map(x => [x, x] as [string, string])]],
    ['角色', 'char', ch0.id, charId => set({ charId }), chars.map(c => [c.id, `${c.name}（${c.major}）`])],
    ['主修', 'major', s.major, major => set({ major }), [['', '角色默认'], ...[...new Set(chars.map(c => c.major))].map(m => [m, m] as [string, string])]],
  ];
  const nums: [string, string, number, number, number | undefined, number | undefined, (n: number) => void][] = [['p', 'p', s.p, 0, 1, 0.05, p => set({ p })], ['种子', 'seed', s.seed, 1, undefined, undefined, v => set({ seed: Math.floor(v) || 1 })], ['N', 'n', s.n, 1, 500, undefined, v => set({ n: Math.floor(v) || 1 })]];
  return <div data-testid="bosslab-panel" style={S.box}>
    <div style={S.row}><b>🧪 Boss 测试面板</b><span style={{ opacity: .6 }}>（仅测试版；不写存档）</span><span style={{ flex: 1 }} /><button style={S.btn} data-testid="bosslab-close" onClick={() => setOpen(false)}>关闭</button></div>
    <div style={S.row}>{row1.map(([l, id, v, on, o]) => <Sel key={id} l={l} id={id} v={v} on={on} o={o} />)}</div>
    <div style={S.row}><Sel l="题卡" id="card" v={s.card} on={v => set({ card: v as Cfg['card'] })} o={[['manual', '手动'], ['std', '固定标准'], ['heavy', '固定重击']]} /><label><input type="checkbox" data-testid="bosslab-wager" checked={s.wager} onChange={e => set({ wager: e.target.checked })} /> 押注</label><Sel l="答题" id="auto" v={s.auto} on={v => set({ auto: v as Cfg['auto'] })} o={[['auto', '自动（正确率 p）'], ['manual', '手动']]} />{nums.map(([l, id, v, min, max, step, on]) => <Num key={id} l={l} id={id} v={v} min={min} max={max} step={step} on={on} />)}</div>
    {last && <div data-testid="bosslab-result" style={S.card('#2b3a78')}><div><b>{last.row.name}</b> {last.row.level.id} · {last.how}</div><div data-testid="bosslab-summary">{summaryText(last.log)}</div><button style={S.btn} data-testid="bosslab-export-json" onClick={() => dl(last.row, 'json', JSON.stringify(last.log, null, 1))}>导出 JSON</button><button style={S.btn} data-testid="bosslab-export-csv" onClick={() => dl(last.row, 'csv', toCSV(last.log.rounds))}>导出 CSV</button></div>}
    {bat && <div data-testid="bosslab-batch-result" style={S.card('#3a2b78')}><div><b>{bat.row.name}</b> 批量 {bat.b.n} 场（种子 1..{bat.b.n}）：击杀 {bat.b.kills} 场 · 答对击杀 均值 <b data-testid="bosslab-batch-mean">{bat.b.mean ?? '-'}</b> 中位数 {bat.b.median ?? '-'} 最大 {bat.b.max ?? '-'} 最小 {bat.b.min ?? '-'}</div><button style={S.btn} data-testid="bosslab-batch-csv" onClick={() => dl(bat.row, 'csv', batchCSV(bat.b), '_批量' + bat.b.n)}>导出汇总 CSV</button></div>}
    <table data-testid="bosslab-list" style={{ borderCollapse: 'collapse', width: '100%' }}><thead><tr style={{ opacity: .7 }}>{COLS.map(c => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{shown.map((r, i) => <tr key={r.id} data-testid={'bosslab-row-' + i} data-level={r.id} style={{ borderTop: '1px solid #445' }}>
        <td>{r.subject}</td><td>{r.volume}</td><td>{r.unit}</td><td data-testid="bosslab-name">{r.name}</td><td style={{ opacity: .7 }}>{r.id}</td><td>{r.pool}{r.bossOnly ? `（Boss 题 ${r.bossOnly}）` : ''}</td><td>{r.hp}{r.phases.length > 1 ? `（${r.phases.join(' + ')}）` : ''}</td>
        <td style={{ whiteSpace: 'nowrap' }}><button style={S.btn} data-testid="bosslab-enter" onClick={() => enter(r)}>进入</button><button style={S.btn} data-testid="bosslab-sim" onClick={() => show(r, simBoss(r, qs, { ...opts(), seed: s.seed }), `模拟 · 种子 ${s.seed} · p=${opts().p}`)}>模拟</button><button style={S.btn} data-testid="bosslab-batch" onClick={() => setBat({ row: r, b: batch(r, qs, s.n, opts()) })}>批量 {s.n}</button></td></tr>)}</tbody></table>
    {!shown.length && <p data-testid="bosslab-empty">这个年级{s.subj ? ` / ${s.subj}` : ''}没有 Boss（或题库还没载入）。</p>}</div>;
}
