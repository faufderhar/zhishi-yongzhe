import { useEffect, useMemo, useRef, useState } from 'react';
import { GRADE_LABEL, type Question, type GradeKey } from '../game/questions';
import { PROFILE_GRADES, bandConfig } from '../game/grades';
import { roundModeOf } from '../game/rounds';
import { toCSV, logFileName, type BossLog } from '../game/bossLog';
import { TIP_KEYS } from '../ui/rules';
import { RoundBattle } from '../ui/RoundBattle';
import { listBosses, simBoss, batch, batchCSV, bossQuestions, charsFor, seeded, type BossRow, type BatchStat, type CardPlan } from './bossLabSim';

type W = { __zyBossLab?: boolean; __zyBossLog?: BossLog; __zyTest?: boolean };
type Auto = 'manual' | 'auto';
interface Fight { row: BossRow; qs: Question[]; extra: Question[]; lab: { rng: () => number; rnd: () => number; cur?: Question }; nonce: number; auto: Auto; p: number; card: 'manual' | CardPlan; wager: boolean; seed: number }
const win = () => window as unknown as W;
export const LAB_GRADES = PROFILE_GRADES.filter(g => !!roundModeOf(bandConfig(g).band));
const S = { box: { position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(16,20,40,.97)', color: '#fff', overflow: 'auto', padding: 12, fontSize: 13, textAlign: 'left' }, btn: { padding: '2px 8px', fontSize: 12, margin: '0 2px', minHeight: 0 }, row: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' } } as const;
const dl = (name: string, body: string, type: string) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([body], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const fname = (row: BossRow) => row.level.id.replace(/[^\w\u4e00-\u9fff-]+/g, '_');
const allTips = Object.fromEntries([...TIP_KEYS, 'betHint'].map(k => [k, true]));
export const summaryText = ({ summary: s }: BossLog) =>
  `${s.result} · ${s.turns} 回合 · 对 ${s.correct} 错 ${s.wrong} 漏选 ${s.partial}${s.correctToKill != null ? ` · 答对 ${s.correctToKill} 题击杀` : ''}${s.correctByPhase.length > 1 ? `（分阶段 ${s.correctByPhase.join(' + ')}）` : ''} · 总伤害 ${s.totalDealt}，平均 ${s.avgPerQ} · 技能 ${s.skills} 封顶 ${s.caps} · 剩余血量 ${s.playerHp}${s.revived ? ' · 复活过' : ''} · 用时 ${s.seconds}s`;

function useAutoDriver(f: Fight | null, root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!f || f.auto !== 'auto') return;
    const pa = seeded(f.seed * 2 + 1); let lastQ: string | undefined, ok = true, typed = false;
    const q = (sel: string) => root.current?.querySelector<HTMLElement>(sel) ?? null;
    const click = (sel: string) => { const e = q(sel) as HTMLButtonElement | null; return e && !e.disabled ? (e.click(), true) : false; };
    const t = setInterval(() => {
      if (!root.current) return;
      root.current.querySelectorAll<HTMLElement>('.first-tip').forEach(x => x.click());
      if (click('[data-testid=chal-normal]')) return;
      for (const go of ['[data-testid=card-std]', '[data-testid=bet-go]']) if (q(go)) {
        if (f.card === 'manual') return;
        const b = q('[data-testid=bet-toggle]'); if (b && (b.dataset.on === '1') !== f.wager) { b.click(); return; }
        click(go === '[data-testid=bet-go]' ? go : `[data-testid=card-${f.card === 'heavy' ? 'heavy' : 'std'}]`); return;
      }
      if (click('[data-testid=wager-sure]') || click('[data-testid=revive-yes]')) return;
      const cur = f.lab.cur;
      if (cur) {
        const id = cur.key + ':' + (root.current.querySelector('.revive-banner')?.textContent ?? '');
        if (id !== lastQ) { lastQ = id; ok = pa() < f.p; typed = false; }
        const opts = [...root.current.querySelectorAll<HTMLButtonElement>('.quiz .opt[data-testid^=opt-]')];
        if (opts.length) {
          const right = opts.filter(b => cur.answer.includes(b.dataset.testid!.slice(4))), wrongs = opts.filter(b => !right.includes(b)), okBtn = q('.multi-ok') as HTMLButtonElement | null;
          if (okBtn) { const want = ok ? right : wrongs.slice(0, 1); for (const b of opts) if ((b.getAttribute('aria-pressed') === 'true') !== want.includes(b)) { b.click(); return; } if (!okBtn.disabled) okBtn.click(); return; }
          (ok ? right[0] : wrongs[0] ?? right[0])?.click(); return;
        }
        const a = ok ? String(cur.answer[0]) : String(cur.answer[0]) + '7', inp = root.current.querySelector<HTMLInputElement>('.quiz input');
        if (inp) { if (inp.value !== a) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inp, a); inp.dispatchEvent(new Event('input', { bubbles: true })); return; } click('[data-testid=ok]'); return; }
        if (q('.keypad')) { if (!typed) { typed = true; for (const ch of a) (q(`.keypad [data-key="${CSS.escape(ch)}"]`) as HTMLButtonElement | null)?.click(); return; } click('[data-testid=ok]'); return; }
      }
      click('[data-testid=next]');
    }, 250);
    return () => clearInterval(t);
  }, [f?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
}

const Sel = ({ label, id, value, onChange, options }: { label: string; id: string; value: string; onChange: (v: string) => void; options: [string, string][] }) =>
  <label>{label} <select data-testid={'bosslab-' + id} value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
const Num = ({ label, id, value, min, max, step, onChange }: { label: string; id: string; value: number; min: number; max?: number; step?: number; onChange: (n: number) => void }) =>
  <label>{label} <input data-testid={'bosslab-' + id} type="number" min={min} max={max} step={step} value={value} style={{ width: 60 }} onChange={e => onChange(Math.max(min, max != null ? Math.min(max, Number(e.target.value)) : Number(e.target.value)))} /></label>;

export default function BossLab({ qsOf }: { qsOf: (g: GradeKey) => Question[] }) {
  const [open, setOpen] = useState(() => location.hash === '#bosslab' || /[?&]zytest=1\b/.test(location.search));
  const [grade, setGrade] = useState<GradeKey>('11'), [subj, setSubj] = useState('数学'), [charId, setCharId] = useState(''), [major, setMajor] = useState('');
  const [card, setCard] = useState<'manual' | CardPlan>('std'), [wager, setWager] = useState(false), [auto, setAuto] = useState<Auto>('auto');
  const [p, setP] = useState(1), [seed, setSeed] = useState(1), [n, setN] = useState(20);
  const [last, setLast] = useState<{ row: BossRow; log: BossLog; how: string } | null>(null), [bat, setBat] = useState<{ row: BossRow; b: BatchStat } | null>(null), [fight, setFight] = useState<Fight | null>(null);
  const froot = useRef<HTMLDivElement>(null); useAutoDriver(fight, froot);
  const qs = useMemo(() => open ? qsOf(grade) : [], [open, grade, qsOf]);
  const rows = useMemo(() => qs.length ? listBosses(grade, qs) : [], [qs, grade]);
  const subjects = useMemo(() => [...new Set(rows.map(r => r.subject))], [rows]);
  const shown = rows.filter(r => !subj || r.subject === subj), chars = charsFor(grade), ch0 = chars.find(c => c.id === charId) ?? chars[0], ch = major ? { ...ch0, major } : ch0;
  const opts = () => ({ charId: ch0.id, major: major || undefined, card: card === 'manual' ? 'std' as const : card, wager, p: auto === 'auto' ? p : 1 });
  const show = (row: BossRow, log: BossLog, how: string) => { win().__zyBossLog = log; setLast({ row, log, how }); };
  const enter = (row: BossRow) => {
    const lab = { rng: seeded(seed * 2 + 2), rnd: seeded(seed * 2 + 3) }, { start, pool } = bossQuestions(row, qs, seeded(seed * 2 + 4));
    setLast(null); win().__zyBossLog = undefined;
    setFight({ row, qs: start, extra: pool.filter(x => !start.includes(x)), lab, nonce: Date.now(), auto, p, card, wager, seed });
  };
  const endFight = () => { const f = fight; setFight(null); const L = win().__zyBossLog; if (f && L) show(f.row, L, `进入 · 种子 ${f.seed}${f.auto === 'auto' ? ` · 自动 p=${f.p}` : ' · 手动'}`); };
  if (!open) return win().__zyTest ? null : <button data-testid="bosslab-btn" title="Boss 测试面板（仅测试版）" onClick={() => setOpen(true)} style={{ position: 'fixed', right: 8, bottom: 8, zIndex: 80, opacity: .45, fontSize: 18, padding: '2px 6px', minHeight: 0 }}>🧪</button>;
  if (fight) return (
    <div ref={froot} data-testid="bosslab-fight" style={{ position: 'fixed', inset: 0, zIndex: 90, background: '#1d2340' }}>
      <RoundBattle key={fight.nonce} cfg={bandConfig(grade)} c={ch} kind="boss" unit={fight.row.level.unit} title={fight.row.level.name} questions={fight.qs} extra={fight.extra} review={[]} reserve={[]} adj={[]} prior={[]} seen={new Set()} wrongHist={new Set()} tips={allTips} wagerOn lowGrade={grade === '3' || grade === '4'} labRng={fight.lab} onAnswer={() => {}} onEnd={endFight} onQuit={endFight} onFlag={() => {}} />
      <button data-testid="bosslab-abort" onClick={endFight} style={{ ...S.btn, position: 'fixed', right: 6, top: 6, zIndex: 95, opacity: .6 }}>✕ 回面板</button>
    </div>
  );
  return (
    <div data-testid="bosslab-panel" style={S.box}>
      <div style={S.row}><b>🧪 Boss 测试面板</b><span style={{ opacity: .6 }}>（仅测试版；不写存档）</span><span style={{ flex: 1 }} /><button style={S.btn} data-testid="bosslab-close" onClick={() => setOpen(false)}>关闭</button></div>
      <div style={S.row}>
        <Sel label="年级" id="grade" value={grade} onChange={v => { setGrade(v as GradeKey); setSubj(''); setCharId(''); setMajor(''); }} options={LAB_GRADES.map(g => [g, GRADE_LABEL[g] ?? g])} />
        <Sel label="科目" id="subj" value={subj} onChange={setSubj} options={[['', '全部'], ...subjects.map(s => [s, s] as [string, string])]} />
        <Sel label="角色" id="char" value={ch0.id} onChange={setCharId} options={chars.map(c => [c.id, `${c.name}（${c.major}）`])} />
        <Sel label="主修" id="major" value={major} onChange={setMajor} options={[['', '角色默认'], ...[...new Set(chars.map(c => c.major))].map(m => [m, m] as [string, string])]} />
      </div>
      <div style={S.row}>
        <Sel label="题卡" id="card" value={card} onChange={v => setCard(v as typeof card)} options={[['manual', '手动'], ['std', '固定标准'], ['heavy', '固定重击']]} />
        <label><input type="checkbox" data-testid="bosslab-wager" checked={wager} onChange={e => setWager(e.target.checked)} /> 押注</label>
        <Sel label="答题" id="auto" value={auto} onChange={v => setAuto(v as Auto)} options={[['auto', '自动（正确率 p）'], ['manual', '手动']]} />
        <Num label="p" id="p" value={p} min={0} max={1} step={0.05} onChange={setP} />
        <Num label="种子" id="seed" value={seed} min={1} onChange={v => setSeed(Math.floor(v) || 1)} />
        <Num label="N" id="n" value={n} min={1} max={500} onChange={v => setN(Math.floor(v) || 1)} />
      </div>
      {last && <div data-testid="bosslab-result" style={{ background: '#2b3a78', padding: 8, borderRadius: 6, margin: '6px 0' }}><div><b>{last.row.name}</b> {last.row.level.id} · {last.how}</div><div data-testid="bosslab-summary">{summaryText(last.log)}</div><button style={S.btn} data-testid="bosslab-export-json" onClick={() => dl(logFileName(grade, fname(last.row), 'json'), JSON.stringify(last.log, null, 1), 'application/json')}>导出 JSON</button><button style={S.btn} data-testid="bosslab-export-csv" onClick={() => dl(logFileName(grade, fname(last.row), 'csv'), '\ufeff' + toCSV(last.log.rounds), 'text/csv')}>导出 CSV</button></div>}
      {bat && <div data-testid="bosslab-batch-result" style={{ background: '#3a2b78', padding: 8, borderRadius: 6, margin: '6px 0' }}><div><b>{bat.row.name}</b> 批量 {bat.b.n} 场（种子 1..{bat.b.n}）：击杀 {bat.b.kills} 场 · 答对击杀 均值 <b data-testid="bosslab-batch-mean">{bat.b.mean ?? '-'}</b> 中位数 {bat.b.median ?? '-'} 最大 {bat.b.max ?? '-'} 最小 {bat.b.min ?? '-'}</div><button style={S.btn} data-testid="bosslab-batch-csv" onClick={() => dl(logFileName(grade, fname(bat.row) + '_批量' + bat.b.n, 'csv'), '\ufeff' + batchCSV(bat.b), 'text/csv')}>导出汇总 CSV</button></div>}
      <table data-testid="bosslab-list" style={{ borderCollapse: 'collapse', width: '100%' }}><thead><tr style={{ opacity: .7 }}><th>科目</th><th>册别</th><th>章</th><th>Boss</th><th>关卡 id</th><th>题池</th><th>血量（阶段）</th><th /></tr></thead>
        <tbody>{shown.map((r, i) => <tr key={r.id} data-testid={'bosslab-row-' + i} data-level={r.id} style={{ borderTop: '1px solid #445' }}><td>{r.subject}</td><td>{r.volume}</td><td>{r.unit}</td><td data-testid="bosslab-name">{r.name}</td><td style={{ opacity: .7 }}>{r.id}</td><td>{r.pool}{r.bossOnly ? `（Boss 题 ${r.bossOnly}）` : ''}</td><td>{r.hp}{r.phases.length > 1 ? `（${r.phases.join(' + ')}）` : ''}</td><td style={{ whiteSpace: 'nowrap' }}><button style={S.btn} data-testid="bosslab-enter" onClick={() => enter(r)}>进入</button><button style={S.btn} data-testid="bosslab-sim" onClick={() => show(r, simBoss(r, qs, { ...opts(), seed }), `模拟 · 种子 ${seed} · p=${opts().p}`)}>模拟</button><button style={S.btn} data-testid="bosslab-batch" onClick={() => setBat({ row: r, b: batch(r, qs, n, opts()) })}>批量 {n}</button></td></tr>)}</tbody></table>
      {!shown.length && <p data-testid="bosslab-empty">这个年级{subj ? ` / ${subj}` : ''}没有 Boss（或题库还没载入）。</p>}
    </div>
  );
}
