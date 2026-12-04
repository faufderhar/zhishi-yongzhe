import { Fragment, Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VERSION_LABEL } from '../version';
import { fillKind, sciOf } from '../game/inputKind';
import { KINDER_LOCK_VOICE, HAPPY_TOTAL_LINE } from '../game/voiceLines';
import { skinFor, kinderMon } from '../game/monsterSkin';
import { Stars, Keypad, Modal, TEST_DOM, fmtMin, NameCount, NAME_MAX, pasteTooLong } from './common';
import type { KMonOut } from './Battle';
import { qbanUrl, QBAN_CLOUD } from '../game/kinderQban';
import { TERM_TEXT, TERM_KEYS, TERM_IMG, TERM_NAME, TERM_MEDAL_NAME, termOpen, termBlocker, termSlots, termHintKey, type TermNo } from '../game/kinderTerm';
import { PLAYABLE_CHARS, resolvePlayableChar, type Character } from '../game/characters';
import { SLEEPY_TEXT, SLEEPY_RESET, SLEEPY_VOICE, TIMEUP_K_TEXT, K_NOSTAR_TEXT, K_AGAIN_TEXT, K_NOSTAR_WHY, K_FIRST_LINE } from '../game/playtime';
import { PROMPT_BY_TEXT } from '../game/voicePrompts';
import { GRADE_LABEL, choicesOf, correctText, isBossOnly, judge, shuffle, ttsText, type GradeKey, type Question } from '../game/questions';
import { assignedBefore, bossPool, capMulti, CHAL_STAR_HINT, elitePool, isUnlocked, lessonRank, levelsOfUnit, missingPrereqs, starOf, starRulesFor, type Chapter, type Level } from '../game/levels';
import { noAdjacent, selectQuestions, spaceReviews, spreadTemplates, stemOf } from '../game/adaptive';
import { withBossFirst } from '../game/bossUsage';
import { isMultiSel, multiBand } from '../game/multi';
import type { BandConfig, LevelKind } from '../game/grades';
import { segOf, skillBlock, SKILL_BLOCK_HEAD } from '../game/skills';
import { SkillDetail } from './SkillDetail';
import { newProfile, AVATARS, type Profile, type Progress } from '../state';
import { needsElectives, ELECT_ADD_HINT } from '../game/electives';
import { isDue, INTERVAL, wrongStale, type WrongEntry } from '../game/wrongbook';
import { speak, hasVoice, afterVoiceThen, voiceManifest } from '../tts';
import { answerFeedback } from '../feedback';
import { rotateLock, setBattlePaused } from '../runtimeFlags';
import { onTabActive } from '../tabGuard';
import { usePhonePortrait } from './Rotate';

const LazyTex = lazy(() => import('../Tex').then(m => ({ default: m.Tex })));
const MathText = ({ text }: { text: string }) => text.includes('$') ? <Suspense fallback={text}><LazyTex text={text} /></Suspense> : <>{text}</>;
const BASE = () => import.meta.env?.BASE_URL ?? './';

export const readLS = <T,>(k: string, fb: T): T => { try { const s = localStorage.getItem(k); return s === null ? fb : JSON.parse(s) as T; } catch { return fb; } };
export const writeLS = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };
export const Sprite = ({ c, className }: { c: Character; className?: string }) => (
  <picture>{c.webp && <source srcSet={c.webp} type="image/webp" />}<img className={className} src={c.img} alt={c.name} draggable={false} /></picture>
);

function useLongPress(ms: number) {
  const ref = useRef(0);
  const clear = useCallback(() => { if (ref.current > 0) { clearTimeout(ref.current); ref.current = 0; } }, []);
  useEffect(() => clear, [clear]);
  const bind = (onLong: () => void) => ({
    onPointerDown: () => { clear(); ref.current = window.setTimeout(() => { ref.current = -1; onLong(); }, ms); },
    onPointerUp: clear, onPointerLeave: clear, onPointerCancel: clear, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const consume = () => ref.current === -1 ? (ref.current = 0, true) : false;
  return { bind, consume };
}

function useTimed<T>(init?: T) {
  const [val, setVal] = useState<T | undefined>(init);
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const trigger = useCallback((next: T, ms: number | 'voice', match?: boolean) => {
    setVal(next);
    stop.current?.();
    const clear = () => setVal(x => !match || x === next ? undefined : x);
    if (ms === 'voice') stop.current = afterVoiceThen(4000, 9000, clear);
    else { const id = window.setTimeout(clear, ms); stop.current = () => clearTimeout(id); }
  }, []);
  return [val, trigger, setVal] as const;
}

export interface BattlePayloadOpts {
  cfg: BandConfig; chapter: Chapter; level: Level; byKey: Map<string, Question>; playableKeys: Set<string>;
  seen: Set<string>; wrong?: WrongEntry[]; recentRight?: Set<string>; target?: number; prevQ?: Question;
  rnd?: () => number; sim?: boolean; forceQ?: Question;
}
export function buildBattlePayload(o: BattlePayloadOpts) {
  const { cfg, chapter, level, byKey, playableKeys, seen, wrong = [], recentRight, target = 2, prevQ, rnd = Math.random, sim = false, forceQ } = o;
  const get = (ks: string[]) => ks.map(k => byKey.get(k)).filter((q): q is Question => !!q && playableKeys.has(q.key));
  const isBoss = level.kind === 'boss', n = cfg.questions[level.kind], pool = get(level.pool), lessonKeys = new Set(level.pool);
  const sameUnitKeys = isBoss ? [...new Set([...levelsOfUnit(chapter.levels, level).flatMap(l => l.pool), ...level.pool])] : level.pool;
  const sameUnitQs = get(sameUnitKeys), wrongKeys = new Set(wrong.map(e => e.qkey));
  const histRank = (q: Question) => !seen.has(q.key) ? 0 : wrongKeys.has(q.key) ? 1 : 2;
  const fallback0 = sim ? sameUnitQs : [...sameUnitQs].sort((a, b) => histRank(a) - histRank(b));
  const fallback = isBoss ? bossPool(fallback0, seen, wrongKeys, cfg.questions.boss) : fallback0;
  const unitSet = new Set(sameUnitKeys);
  const due = isBoss ? [] : wrong.filter(e => isDue(e) && unitSet.has(e.qkey)).map(e => byKey.get(e.qkey)).filter((q): q is Question => !!q && playableKeys.has(q.key));
  const lessonOthers = isBoss || !level.lesson ? [] : get([...new Set(chapter.levels.filter(l => l.lesson === level.lesson && l.id !== level.id && l.kind !== 'boss' && !l.redirect).flatMap(l => l.pool))].filter(k => !lessonKeys.has(k))).filter(q => !isBossOnly(q)).sort((a, b) => histRank(a) - histRank(b));
  const lessonPool = level.kind === 'normal' ? [...pool, ...lessonOthers] : pool;
  const runRank = isBoss ? undefined : level.kind === 'normal' ? lessonRank(lessonKeys, seen, wrongKeys) : histRank;
  const assigned = isBoss ? new Set<string>() : assignedBefore(chapter.levels, level);
  const pref = isBoss ? bossPool(pool, seen, wrongKeys, n, new Set(levelsOfUnit(chapter.levels, level).flatMap(l => l.fresh ?? [])))
    : level.kind === 'elite' ? elitePool(pool, level.fresh, seen, wrongKeys, n, assigned, rnd) : lessonPool;
  const alt = shuffle(lessonPool, rnd);
  if (!sim) alt.sort((a, b) => (runRank ?? histRank)(a) - (runRank ?? histRank)(b));
  const qs0 = capMulti(spreadTemplates(selectQuestions({ pool: pref, fallback, rank: runRank, n, target, kind: level.kind, due, recentCorrect: recentRight, rnd, maxDifficulty: cfg.band === 'K' ? 2 : 5 }), alt), pool);
  const bossOnly = isBoss ? get(level.bossPool ?? []) : [];
  const qs = bossOnly.length ? withBossFirst(bossPool(bossOnly, seen, wrongKeys, n), qs0, n) : qs0;
  const isRound = cfg.band === 'G2' || cfg.band === 'G3' || cfg.band === 'J' || cfg.band === 'H';
  if (forceQ) qs.unshift(forceQ);
  if (!sim && !isRound && cfg.battle !== 'full' && qs.length < n && pool.length && level.kind === 'normal') {
    const rep = [...pool].sort((a, b) => +wrongKeys.has(b.key) - +wrongKeys.has(a.key));
    for (let i = 0; qs.length < n; i++) qs.push(rep[i % rep.length]);
  }
  const extra = selectQuestions({ pool: sim || cfg.battle === 'full' ? lessonPool : fallback, fallback: sim || cfg.battle === 'full' ? fallback : [], n: sim ? 30 : cfg.battle === 'full' ? Math.max(n * 2, 30) : n * 2, target, kind: level.kind, rank: runRank, rnd });
  if (sim) {
    const ks = new Set<string>(), all: Question[] = [];
    for (const q of [...qs, ...extra, ...sameUnitQs, ...bossOnly]) if (!ks.has(q.key)) { ks.add(q.key); all.push(q); }
    return { qs, extra, pool: all, prior: [] as Question[], review: [] as string[], reserve: [] as Question[], adj: [] as Question[][], prevStem: undefined as string | undefined };
  }
  const allowMulti = multiBand(cfg.band), poolMulti = allowMulti ? pool.filter(isMultiSel) : [];
  const fallbackM = new Set((poolMulti.some(q => !seen.has(q.key)) ? [] : [...poolMulti.filter(q => wrongKeys.has(q.key)), ...poolMulti.filter(q => !wrongKeys.has(q.key))].slice(0, 2)).map(q => q.key));
  const keep = (q: Question) => (allowMulti || !isMultiSel(q)) && !(level.kind === 'normal' && isMultiSel(q) && seen.has(q.key) && !fallbackM.has(q.key));
  if (isRound) { const u = new Set<string>(); qs.splice(0, qs.length, ...qs.filter(q => !u.has(q.key) && !!u.add(q.key))); }
  const dueKeys = new Set(due.map(q => q.key));
  const qs1 = spaceReviews(qs.filter(keep), q => dueKeys.has(q.key));
  const qs2 = ['K', 'G1', 'G2'].includes(cfg.band) && new Set(qs1.map(q => q.key)).size > 1 ? noAdjacent(qs1, prevQ) : [...qs1];
  if (prevQ && qs2.length && stemOf(qs2[0]) === stemOf(prevQ)) { const i = qs2.findIndex(q => stemOf(q) !== stemOf(prevQ)); if (i > 0) qs2.unshift(qs2.splice(i, 1)[0]); }
  const extra2 = (allowMulti ? [...extra, ...pool.filter(q => isMultiSel(q) && !extra.some(x => x.key === q.key) && !qs.some(x => x.key === q.key))] : extra).filter(keep);
  const prior = isBoss ? [] : get([...assigned].filter(k => !lessonKeys.has(k))).filter(q => !isBossOnly(q) && (allowMulti || !isMultiSel(q)));
  const allL = chapter.levels, idx = allL.findIndex(l => l.id === level.id), sameLesson = new Set(lessonOthers.map(q => q.key));
  const adj = isBoss || ['语文', '诗词'].includes(chapter.subject) ? [] : levelsOfUnit(allL, level).filter(l => l.kind === 'normal' && l.id !== level.id && !l.redirect && allL.indexOf(l) < idx).reverse().map(l => get(l.pool).filter(q => !isBossOnly(q) && !lessonKeys.has(q.key) && !sameLesson.has(q.key) && keep(q))).filter(g => g.length);
  const reserve = [...fallback0, ...lessonOthers.filter(q => !fallback0.some(x => x.key === q.key))].filter(keep);
  return { qs: qs2, extra: extra2, pool: [] as Question[], prior, review: [...dueKeys], reserve, adj, prevStem: prevQ ? stemOf(prevQ) : undefined };
}

export const HOME_GRADES: { g: GradeKey; open: boolean }[] = (['K1', 'K2', 'K3', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as GradeKey[]).map(g => ({ g, open: true }));
const DEFAULT_AVATAR: Record<string, string> = { K1: '🐰', K2: '🐻', K3: '🦒', 1: '🐣', 2: '🐥', 3: '🦊', 4: '🐼', 5: '🦁', 6: '🐯', 7: '🧑‍🎓', 8: '🧑‍🎓', 9: '🧑‍🎓', 10: '🧑‍🔬', 11: '🧑‍🔬', 12: '🧑‍🔬' };
const DUP_COLORS = ['#4cc9f0', '#f72585', '#ffd23f', '#80ed99'];

function AddChild({ onAdd, onClose }: { onAdd: (p: Profile) => void; onClose: () => void }) {
  const [name, setName] = useState(''), [cut, setCut] = useState(false);
  return (
    <Modal onClose={onClose}>
      <h2>添加孩子 · 选年级</h2>
      <input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} className="name-input" data-testid="add-name" placeholder="名字（可不填）" value={name} maxLength={NAME_MAX} onPaste={e => setCut(pasteTooLong(e))} onChange={e => { setName(e.target.value); if (!e.target.value) setCut(false); }} /><NameCount v={name} cut={cut} />
      <div className="grade-grid" data-testid="grade-list">
        {HOME_GRADES.map(({ g, open }) => (
          <button key={g} className="grade-btn" disabled={!open} data-testid={'home-grade-' + g}
            onClick={() => onAdd({ ...newProfile(name.trim() || '小勇者', g, DEFAULT_AVATAR[g] ?? AVATARS[0]), ...(needsElectives(g) ? { electNote: true } : {}) })}>
            {GRADE_LABEL[g]}{!open && <small>即将开放</small>}
          </button>
        ))}
      </div>
      <p className="hint" data-testid="add-hint">之后可在「家长」里改名字、头像和每日时长。{HOME_GRADES.some(x => x.open && needsElectives(x.g)) && <><br /><span data-testid="add-hint-elect">{ELECT_ADD_HINT}</span></>}</p>
      <button className="btn ghost" onClick={onClose}>取消</button>
    </Modal>
  );
}

export const bonusNote = (rem: number | undefined, b: number | undefined) => b && b > 0 && rem !== undefined && Number.isFinite(rem) ? `（含今天临时加时 ${Math.round(b / 60)} 分钟）` : '';
export const timeLeftText = (rem: number | undefined, b: number | undefined, cancelled?: boolean) =>
  cancelled && !(b && b > 0) && rem !== undefined && Number.isFinite(rem) ? (rem === 0 ? '今天的时间已用完（加时已取消）' : `今天还能玩 ${fmtMin(rem)}（加时已取消）`)
  : rem === 0 && b && b > 0 ? `今天的时间已用完（其中临时加时 ${Math.max(1, Math.round(b / 60))} 分钟也已用完）`
  : `今天还能玩 ${fmtMin(rem ?? Infinity)}${bonusNote(rem, b)}`;

type BIP = { prompt: () => Promise<void> | void; userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferredPrompt: BIP | null = null, installDismissed = false;
const ipListeners = new Set<() => void>(), notifyIp = () => ipListeners.forEach(f => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e as unknown as BIP; notifyIp(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; notifyIp(); });
}
export function useInstallPrompt() { const [, f] = useState(0); useEffect(() => { const g = () => f(x => x + 1); ipListeners.add(g); return () => { ipListeners.delete(g); }; }, []); return deferredPrompt; }
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export async function promptInstall(): Promise<boolean> {
  const d = deferredPrompt; if (!d) return false; deferredPrompt = null; notifyIp();
  try { await d.prompt(); if ((await d.userChoice)?.outcome === 'dismissed') { installDismissed = true; notifyIp(); return false; } return true; } catch { return false; }
}
export const wasInstallDismissed = () => installDismissed;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || !!(navigator as unknown as { standalone?: boolean }).standalone;
export const IosSteps = () => (
  <span className="ios-steps" data-testid="ios-steps">点 Safari 的 <b className="share-ic" aria-label="分享"><svg width="22" height="26" viewBox="0 0 22 26" aria-hidden><path d="M11 1v15M6 6l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /><path d="M4 10H2v15h18V10h-2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /></svg> 分享</b> → 往下找 <b>「添加到主屏幕」</b> ➕ → 右上角〔添加〕，像 App 一样全屏玩</span>
);
function InstallGuide() {
  useInstallPrompt();
  const [hide, setHide] = useState(() => { const t = Number(readLS('zy.installHide', 0)); return t > 1 && Date.now() - t < 30 * 864e5; });
  const ios = isIOS();
  if (isStandalone() || hide || (!ios && !deferredPrompt && !installDismissed)) return null;
  const close = () => { writeLS('zy.installHide', Date.now()); setHide(true); };
  return (
    <div className="install-guide" data-testid="install-guide">
      {ios ? <IosSteps /> : deferredPrompt ? <button className="btn" data-testid="install-btn" onClick={() => { void promptInstall().then(ok => { if (ok) close(); }); }}>📲 安装到主屏幕</button>
        : <span data-testid="install-manual">没装上也没关系：点地址栏右侧的安装图标 ⊕，或菜单 ⋮ →「投放、保存和分享」→「安装页面…」。家长设置 →「备份/恢复」里也能再装。</span>}
      <button className="chip" onClick={close} aria-label="关闭">✕</button>
    </div>
  );
}

export const ProfileSelect = memo(function ProfileSelect({ profiles, remaining, bonus = {}, bonusCancelled = {}, onPick, onParent, onAdd, onAddRequest, onAddClose, adding, canAdd }: {
  profiles: Profile[]; remaining: Record<string, number>; bonus?: Record<string, number>; bonusCancelled?: Record<string, boolean>;
  onPick: (p: Profile) => void; onParent: () => void; onAdd: (p: Profile) => void; onAddRequest: () => void; onAddClose: () => void; adding: boolean; canAdd: boolean;
}) {
  const lp = useLongPress(800), [delAsk, setDelAsk] = useState<Profile | null>(null);
  return (
    <div className="center-screen">
      <h1 className="title">⚔️ 知识勇者</h1><p className="sub">谁来玩？点自己的头像</p>
      <div className="row gap24 wrap profiles">
        {profiles.map(p => {
          const same = profiles.filter(x => x.name === p.name && x.avatar === p.avatar), dup = same.length > 1 ? same.indexOf(p) : -1;
          return (
            <button key={p.id} className="profile-card" data-testid={'profile-' + p.id} {...lp.bind(() => setDelAsk(p))} onClick={() => { if (!lp.consume()) onPick(p); }}>
              <span className="big-emoji">{p.avatar}</span><span>{p.name}</span><small>{GRADE_LABEL[p.grade]}</small>
              {dup >= 0 && <small className="dup-tag" data-testid={'dup-' + p.id} style={{ background: DUP_COLORS[dup % 4] }}>{p.name} {dup + 1} 号</small>}
              <small className={`left-time ${remaining[p.id] === 0 ? 'warn' : ''}`}>{timeLeftText(remaining[p.id], bonus[p.id], bonusCancelled[p.id])}</small>
            </button>
          );
        })}
        {canAdd && <button className="profile-card add-card" data-testid="add-child" onClick={onAddRequest}><span className="big-emoji">➕</span><span>添加孩子</span><small>需要家长密码</small></button>}
      </div>
      {adding && <AddChild onClose={onAddClose} onAdd={onAdd} />}
      {delAsk && <div className="modal-back" data-testid="del-ask"><div className="modal"><h2>要删除「{delAsk.name}」的档案吗？</h2><p>删除档案需要家长密码，会进入家长设置的「孩子档案」页，在那里点〔删除〕并长按确认。</p>
        <div className="row gap16"><button className="btn ghost" onClick={() => setDelAsk(null)}>取消</button><button className="btn" data-testid="del-ask-go" onClick={() => { setDelAsk(null); onParent(); }}>去家长设置</button></div></div></div>}
      <InstallGuide />
      <button className="parent-btn icon-only" data-testid="parent" aria-label="家长" title="家长" onClick={onParent}>🔒</button>
      <span className="ver-corner" data-testid="version-label">{VERSION_LABEL}{__TEST_HOOKS__ && <b data-testid="test-build-tag" style={{ color: '#ff5a5a', marginLeft: 6 }}>• 测试版</b>}</span>
    </div>
  );
});

export const CharSelect = memo(function CharSelect({ cfg, current, subjects, onPick, onBack }: { cfg: BandConfig; current?: string; subjects?: string[]; onPick: (c: Character) => void; onBack: () => void }) {
  const own = PLAYABLE_CHARS;
  const rec = (c: Character) => !subjects?.length || subjects.some(s => s.includes(c.major));
  const list = cfg.band === 'K' ? own : [...own.filter(rec), ...own.filter(c => !rec(c))];
  const curId = resolvePlayableChar(current)?.id, [sel, setSel] = useState(curId), [detail, setDetail] = useState<string>();
  const chosen = list.find(c => c.id === sel), detailC = list.find(c => c.id === detail);
  return (
    <div className="center-screen">
      <button className="back labeled" data-testid="back-char" onClick={() => { speak('返回'); onBack(); }} aria-label="返回">← <small>返回</small></button>
      <h2>{cfg.band === 'K' ? '选角色 · 选一只小狗伙伴' : '选角色 · 选择你的勇者'}</h2>
      <div className="row gap24 wrap char-list" data-testid="charlist">
        {list.map(c => (
          <button key={c.id} className={`char-card ${c.id === sel ? 'sel' : ''} ${c.id === curId ? 'last' : ''}`} data-testid={'char-' + c.id} aria-pressed={c.id === sel}
            onClick={() => { setSel(c.id); if (cfg.band === 'K' || cfg.band === 'G1') speak(c.name); }}>
            <Sprite className="char-img" c={c} /><b>{c.name}</b>
            {cfg.band !== 'K' && rec(c) && <span className="tag rec" data-testid="rec">⭐ 推荐</span>}
            {cfg.band !== 'K' && <span className="tag">主修 {c.major}</span>}
            {cfg.band !== 'K' && <small className="char-desc" data-testid={'char-desc-' + c.id}>{c.desc.split('\n').map(l => <span key={l}>{l}</span>)}</small>}
            {cfg.band !== 'K' && (() => { const sb = skillBlock(segOf(cfg.band), c.major); return sb ? <small className="char-skill" data-testid={'char-skill-' + c.id}>
              <span className="cs-head">{SKILL_BLOCK_HEAD}</span>
              <span data-testid={'char-skill-mine-' + c.id}>⚔ 我方回合：{sb.mine.map(k => k.name).join(' · ')}</span>
              <span data-testid={'char-skill-theirs-' + c.id}>🛡 对方回合：{sb.theirs.map(k => k.name).join(' · ')}</span>
              <span className="cs-more" role="button" tabIndex={-1} data-testid={'char-skill-more-' + c.id} onClick={e => { e.stopPropagation(); setSel(c.id); setDetail(c.id); }}>〔技能详情〕</span>
            </small> : null; })()}
          </button>
        ))}
      </div>
      {detailC && <Modal onClose={() => setDetail(undefined)}><h2>{detailC.name} · 技能详情</h2><SkillDetail seg={segOf(cfg.band)} major={detailC.major} testid="skill-detail" /><button className="btn" data-testid="skill-detail-ok" onClick={() => setDetail(undefined)}>知道了</button></Modal>}
      <div className="row gap16 wrap char-actions">
        {chosen && skillBlock(segOf(cfg.band), chosen.major) && <button className="btn ghost" data-testid="char-skill-detail" onClick={() => setDetail(chosen.id)}>〔技能详情：{chosen.name}〕</button>}
        <button className="btn big" data-testid="char-confirm" disabled={!chosen} onClick={() => { if (!chosen) return; if (cfg.band === 'K' || cfg.band === 'G1') speak(chosen.name + '，出发！'); onPick(chosen); }}>就选它{chosen ? `：${chosen.name}` : ''}</button>
      </div>
    </div>
  );
});

function TermNode({ l, open, s, hint, nudge, onClick }: { l: Level; open: boolean; s: number; hint: boolean; nudge: boolean; onClick: () => void }) {
  const t = l.term!, ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (hint) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [hint]);
  return (
    <button ref={ref} className={`level kterm-node ${open ? '' : 'locked'} ${s ? 'done' : ''} ${hint ? 'khint' : ''} ${nudge ? 'nudge' : ''}`}
      data-testid={`term-node-${t}`} data-locked={open ? '0' : '1'} data-hint={hint ? '1' : '0'} aria-disabled={!open} aria-label={open ? TERM_NAME[t] : `${TERM_NAME[t]}（还没打开）`} onClick={onClick}>
      <img className={`kterm-node-img ${open ? '' : 'silhouette'}`} src={t === 1 ? qbanUrl(QBAN_CLOUD, 'default') : BASE() + TERM_IMG.intro2} alt="" draggable={false} data-testid={`term-node-img-${t}`} />
      <span className="lv-name">{open ? TERM_NAME[t] : '🔒 ' + TERM_NAME[t]}</span>
      {s > 0 && <img className="kterm-map-medal" src={BASE() + TERM_IMG.medal[t]} alt={TERM_MEDAL_NAME[t]} data-testid={`term-medal-${t}`} draggable={false} />}<Stars n={s} />
    </button>
  );
}

export const MapScreen = memo(function MapScreen({ p, cfg, chapters, termLevels = [], progress, wrong, remaining, bonus = 0, bonusCancelled = false, c, onLevel, onBack, onWrongBook, onReview, onChar, onSwitchGrade, chapterIdx, setChapterIdx }: {
  p: Profile; cfg: BandConfig; chapters: Chapter[]; termLevels?: Level[]; progress: Progress; wrong: WrongEntry[]; remaining: number; bonus?: number; bonusCancelled?: boolean; c: Character | undefined;
  onLevel: (l: Level) => void; onBack: () => void; onWrongBook: () => void; onReview: () => void; onChar: () => void; onSwitchGrade?: () => void; chapterIdx: number; setChapterIdx: (i: number) => void;
}) {
  const ch = chapters[Math.min(chapterIdx, chapters.length - 1)], timeUp = remaining <= 0;
  const unlockAll = __TEST_HOOKS__ && !!(window as unknown as { __zyUnlockAll?: boolean }).__zyUnlockAll;
  const termReal = (t: TermNo) => termOpen(chapters, t, progress.stars) || (__TEST_HOOKS__ && !!(window as unknown as { __zyTestTermOpen?: number[] }).__zyTestTermOpen?.includes(t));
  const termIsOpen = (t: TermNo) => unlockAll || termReal(t);
  const { chStars, levelById, levelStarsTotal } = useMemo(() => {
    const chStars = chapters.map(x => x.levels.reduce((a, l, i) => a + (l.redirect || !isUnlocked(x.levels, i, progress.stars) ? 0 : starOf(l, progress.stars)), 0));
    const levelById = new Map(chapters.flatMap(x => x.levels.map(l => [l.id, l] as const)));
    return { chStars, levelById, levelStarsTotal: chStars.reduce((a, b) => a + b, 0) + termLevels.reduce((a, l) => a + (termIsOpen(l.term!) ? starOf(l, progress.stars) : 0), 0) };
  }, [chapters, termLevels, progress.stars, unlockAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = useMemo(() => wrong.filter(e => isDue(e)).length, [wrong]);
  const slot = useMemo(() => ch && termLevels.length ? termSlots(ch) : null, [ch, termLevels.length]);
  const bossMeta = useMemo(() => new Map((ch?.levels ?? []).filter(l => l.kind === 'boss').map(l => {
    const km = cfg.band === 'K' ? kinderMon(ch.subject, 'boss', { grade: l.pool[0]?.split(':')[0], unit: l.unit }) : null;
    const bk = !km ? skinFor(ch.subject, 'boss', cfg.band, l.unit, { grade: l.pool[0]?.split(':')[0], volume: l.volume }) : null;
    return [l.id, { label: `${l.name === '本册 Boss' ? '本册' : '章节'} Boss · ${km?.skin?.name ?? bk?.name ?? ch.subject}`, hue: bk?.hue ?? '' }] as const;
  })), [ch, cfg.band]);
  const lp = useLongPress(550);
  const [tip, showTip] = useTimed<string>(), [shake, showShake] = useTimed<string>(), [lockHint, showLockHint] = useTimed<string>(), [sleepy, showSleepy0, setSleepy] = useTimed<boolean>();
  const [termHint, setTermHint] = useState<TermNo>();
  const setLockHint = (id: string) => showLockHint(id, 3500);
  const say = (t: string, voice: boolean) => { if (voice) speak(t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim()); showTip(t, 'voice', true); };
  const showSleepy = () => { if (cfg.band === 'K') speak(SLEEPY_VOICE); showSleepy0(true, 'voice'); };
  useEffect(() => {
    const k = 'zy.bossTip.' + p.id;
    try { if (ch?.levels.some(l => l.kind !== 'normal') && !localStorage.getItem(k)) { localStorage.setItem(k, '1'); say(cfg.band === 'K' ? '这里有小怪兽等你交朋友！' : '这里有厉害的大怪兽！', cfg.band === 'K'); } } catch { /* */ }
  }, [ch?.subject]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (timeUp) return;
    let t: TermNo | undefined;
    try { t = termLevels.map(l => l.term!).find(t => termReal(t) && !localStorage.getItem(termHintKey(p.id, t))); } catch { t = undefined; }
    if (!t) return;
    try { localStorage.setItem(termHintKey(p.id, t), '1'); } catch { /* */ }
    setTermHint(t); speak(TERM_TEXT.intro[t], 'zh-CN', { keys: [TERM_KEYS.intro[t]] }); const id = window.setTimeout(() => setTermHint(undefined), 1600); return () => clearTimeout(id);
  }, [termLevels, progress.stars, p.id, timeUp]); // eslint-disable-line react-hooks/exhaustive-deps
  const termAfter = (i: number) => !termLevels.length || !slot ? null : termLevels.filter(tl => (tl.term === 1 && i === slot.after1) || (tl.term === 2 && i === ch.levels.length - 1)).map(tl => {
    const t = tl.term!, op = termIsOpen(t);
    return <TermNode key={tl.id} l={tl} open={op} s={op ? starOf(tl, progress.stars) : 0} hint={termHint === t} nudge={shake === tl.id} onClick={() => {
      if (timeUp) return showSleepy();
      if (!op) { showShake(tl.id, 500); const b = termBlocker(chapters, t, progress.stars); say(`🔒 ${t === 1 ? '上' : '下'}学期的每一课都打一关，就能来这里庆祝啦${b ? `（还差：${b.chapter} · ${b.unit}）` : ''}`, false); speak(KINDER_LOCK_VOICE); return; }
      onLevel(tl);
    }} />;
  });
  const hg = (p as { homeGrade?: GradeKey }).homeGrade;
  return (
    <div className="map">
      <div className="map-top">
        <button className="back-inline labeled" data-testid="map-back" onClick={() => { speak('返回'); onBack(); }} aria-label="返回选孩子">← <small>返回</small></button>
        <span className="who" data-testid="map-who">{p.avatar} {p.name} · {hg && hg !== p.grade ? `${GRADE_LABEL[hg]}档案 · 在玩${GRADE_LABEL[p.grade]}的关卡` : GRADE_LABEL[p.grade]}</span>
        <span className="star-total" data-testid="star-total" title={progress.masteredStars ? `关卡 ${levelStarsTotal} + 错题掌握 ${progress.masteredStars}` : undefined}>★ {levelStarsTotal}{progress.masteredStars ? <small> ＋掌握 {progress.masteredStars}</small> : null}</span>
        <span className={`time-left ${timeUp ? 'warn' : ''}`} data-testid="time-left">⏳ {timeLeftText(remaining, bonus, bonusCancelled)}</span>
        <span className="grow" />
        {onSwitchGrade && <button className="chip" onClick={onSwitchGrade} data-testid="switch-grade">🎓 换年级</button>}
        <button className="chip" onClick={onChar} data-testid="change-char">{c ? <Sprite className="chip-img" c={c} /> : '🐶'} 选角色</button>
        {cfg.band !== 'K' && <button className="chip" data-testid="wrongbook" onClick={onWrongBook}>📕 错题本 {wrong.length}</button>}
        {cfg.band !== 'K' && <button className={`chip ${due ? 'hot' : ''}`} data-testid="review" disabled={!due || timeUp} onClick={onReview}>🔁 今日复习 {Math.min(due, 10)}</button>}
      </div>
      {!chapters.length ? <div className="center-screen"><p>这个年级还没有可玩的题。请家长在「家长 → 题库」导入题目或打开「显示待审核题」。</p></div> : (
        <div className="map-body">
          <div className="chapters">
            {chapters.map((x, i) => (
              <button key={x.subject} className={`chapter ${i === chapterIdx ? 'on' : ''}`} data-testid={'chapter-' + x.subject} onClick={() => setChapterIdx(i)}>
                <span className="ch-icon">{x.icon}</span><span><b>{x.name}</b><small>{x.subject} · {x.count} 题 · ★{chStars[i]}/{x.levels.length * 3}</small></span>
              </button>
            ))}
          </div>
          <div className="levels" data-testid="levels">
            {ch.levels.map((l, i) => {
              const open = unlockAll || isUnlocked(ch.levels, i, progress.stars), s = open ? starOf(l.redirect ? (levelById.get(l.redirect) ?? l) : l, progress.stars) : 0;
              const prev = ch.levels[i - 1], bm = bossMeta.get(l.id);
              return (
                <Fragment key={l.id}>
                  {(!prev || prev.unit !== l.unit || prev.volume !== l.volume) && <div className="unit-head" data-testid="unit-head"><small>{l.volume}</small> {l.unit}</div>}
                  <button className={`level ${l.kind} ${open ? '' : 'locked'} ${s ? 'done' : ''} ${shake === l.id ? 'nudge' : ''} ${lockHint === l.id ? 'lock-target' : ''}`}
                    aria-disabled={!open || timeUp} data-testid={`level-${i + 1}`} data-locked={open ? '0' : '1'} {...lp.bind(() => say('📖 ' + l.name, false))}
                    onClick={() => {
                      if (lp.consume()) return;
                      if (timeUp) return showSleepy();
                      if (!open) {
                        showShake(l.id, 500); const miss = missingPrereqs(ch.levels, i, progress.stars), need = miss.map(x => x.name);
                        if (need.length && cfg.band === 'K') { say(`🔒 还要先打赢（共 ${need.length} 关）：${need.join('、')}`, false); speak(KINDER_LOCK_VOICE); setLockHint(miss[0].id); }
                        else say(need.length ? `🔒 还要先打赢（共 ${need.length} 关）：${need.join('、')}` : '🔒 先打赢前一关，就能打开这一关哦', true);
                        return;
                      }
                      onLevel(l);
                    }}>
                    {lockHint === l.id && <span className="lock-hint" data-testid="lock-hint" aria-hidden>👆</span>}
                    <span className="lv-no">{open ? (l.kind === 'boss' ? '👑' : l.kind === 'elite' ? '⚡' : i + 1) : '🔒'}</span>
                    {l.kind === 'normal' ? <span className={`lv-name ${l.name.length > 10 ? 'long' : ''}`} title={l.name}>{l.name}</span>
                      : <span className={`kind-tag ${l.kind}`} data-testid="kind-tag" data-hue={bm?.hue ?? ''} style={bm?.hue ? { filter: `hue-rotate(${bm.hue}deg)` } : undefined}>{l.kind === 'elite' ? '精英挑战' : bm?.label}</span>}
                    <Stars n={s} />
                  </button>{termAfter(i)}</Fragment>
              );
            })}
          </div>
        </div>
      )}
      {tip && <div className="map-tip" data-testid="map-tip" role="status">{tip}</div>}
      {sleepy && <div className="sleepy-pop" data-testid="sleepy" role="dialog" aria-label={SLEEPY_TEXT} onClick={() => setSleepy(false)}><div className="sleepy-card"><div className="sleepy-mon"><img src={qbanUrl(QBAN_CLOUD, 'default')} alt="" draggable={false} /><span className="zzz" aria-hidden>💤</span></div><h2>{SLEEPY_TEXT}</h2><p data-testid="sleepy-reset">{SLEEPY_RESET}</p></div></div>}
      {timeUp && <div className="timeup-bar" data-testid="timeup-bar">今天的时间用完啦。<br />明天 0:00 重新计时。<br /><small>（家长可在设置里加时间）</small></div>}
    </div>
  );
});

export const K_RESULT_AUTO = { minMs: 800, maxMs: 15000 };
export function kResultAuto(happy: number, parts: { text: string; key?: string }[], hasClip: (k: string) => boolean): { text: string; keys?: string[] } {
  const all = [...(happy > 0 ? [{ text: HAPPY_TOTAL_LINE(happy), key: hasClip(`p:happy_total_${happy}`) || !hasClip(`p:happy_${happy}_${happy}`) ? `p:happy_total_${happy}` : `p:happy_${happy}_${happy}` }] : []), ...parts];
  const text = all.map(x => x.text.replace(/[。．.]$/, '')).join('。');
  return all.every(x => x.key && (!x.key.startsWith('p:happy_total_') || PROMPT_BY_TEXT[HAPPY_TOTAL_LINE(happy)])) ? { text, keys: all.map(x => x.key!) } : { text };
}
function useKAuto(on: boolean, say: (hasClip: (k: string) => boolean) => void, deps: unknown[]) {
  useEffect(() => {
    if (!on) return; let live = true;
    const off = afterVoiceThen(K_RESULT_AUTO.minMs, K_RESULT_AUTO.maxMs, () => { void voiceManifest().then(m => { if (live) say(k => !!m.items?.[k]); }); });
    return () => { live = false; off(); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
export const kFriendLine = (m?: { name: string }) => `${m?.name ?? '小乌云'}变成你的好朋友啦！`;
export function KMonFace({ m }: { m?: KMonOut }) {
  const base = BASE(), [sh, setSh] = useState<{ img: string; cols: number; rows: number; ar: number } | null>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    if (!m || m.qban) return; let live = true; setSh(null); setBad(false);
    fetch(`${base}${m.dir}/${m.idle}.json`).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status)))).then((j: { image: string; columns: number; rows: number; frame_width: number; frame_height: number }) => {
      if (!live) return; const img = new Image(); img.onload = () => { if (live) setSh({ img: img.src, cols: j.columns, rows: j.rows, ar: j.frame_width / j.frame_height }); }; img.onerror = () => { if (live) setBad(true); }; img.src = `${base}${m.dir}/${j.image}`;
    }).catch(() => { if (live) setBad(true); }); return () => { live = false; };
  }, [m?.dir, m?.idle, m?.qban, base]); // eslint-disable-line react-hooks/exhaustive-deps
  if (m?.qban) return <img className="kmon-q" src={qbanUrl(m.qban, 'happy')} alt="" data-testid="result-k-mon" data-mon={m.name} data-qban="happy" draggable={false} />;
  if (m && sh && !bad) return <div className="kmon-face" data-testid="result-k-mon" data-mon={m.name} role="img" aria-label={m.name} style={{ backgroundImage: `url(${sh.img})`, backgroundSize: `${sh.cols * 100}% ${sh.rows * 100}%`, aspectRatio: String(sh.ar) }} />;
  return <img src={`${base}art/monsters/mon_k_naughty_cloud_sprite.png`} alt="" data-testid="result-k-mon" data-mon={m && !bad ? m.name : '小乌云'} />;
}
export const kinderSubtitle = (k: { first: number } | undefined, total: number) => {
  const f = k?.first ?? 0;
  return f === 0 ? '每道题都认真学会啦！下次试试第一次就答对哦' : f / Math.max(1, total) < 0.6 ? '越来越棒啦！' : '太厉害啦！';
};
function KinderSub({ k, total, extra, happy = 0, onSeg }: { k?: { first: number }; total: number; extra?: string; happy?: number; onSeg?: (i: number) => void }) {
  const t = kinderSubtitle(k, total), first = !extra || extra !== TIMEUP_K_TEXT ? (k?.first ?? 0) : 0;
  useKAuto(true, has => {
    const parts = [t, ...(extra ? [extra] : []), ...(first > 0 ? [K_FIRST_LINE(first)] : [])].map(x => ({ text: x, key: PROMPT_BY_TEXT[x] ? 'p:' + PROMPT_BY_TEXT[x] : undefined }));
    if (parts.length === 1 && !happy) { speak(t, 'zh-CN', { onSeg }); return; }
    const a = kResultAuto(happy, parts, has), segTexts = [...(happy > 0 ? [HAPPY_TOTAL_LINE(happy)] : []), ...parts.map(x => x.text)];
    speak(a.text, 'zh-CN', a.keys ? { keys: a.keys, onSeg, segTexts } : { onSeg, segTexts });
  }, [t, extra, first, happy]);
  const again = () => { if (!extra) return speak(t); const ks = [PROMPT_BY_TEXT[t], PROMPT_BY_TEXT[extra]]; speak(`${t}。${extra}`, 'zh-CN', ks.every(Boolean) ? { keys: ks.map(x => 'p:' + x) } : {}); };
  return <div className="row gap16 kt-title"><p className="ksub" data-testid="kinder-sub">{t}</p>{hasVoice() && extra && <button className="kspeaker" aria-label="再听一遍" data-testid="timeup-replay" onClick={again}>🔊</button>}</div>;
}

export const ResultScreen = memo(function ResultScreen({ kind, kTerm, kMon, playN, endReason, chalHint = false, cfg, c, win, stars, correct, total, newlyMastered, timeUp, forcedTimeUp, quit, onAgain, onNext, onMap, kinder, retreat, turns, best, prevBest, exhausted = false, half = 0, capped = false }: {
  kind?: LevelKind; kTerm?: TermNo; endReason?: 'hp0' | 'reviveFail'; chalHint?: boolean; capped?: boolean; playN?: number; prevBest?: number; exhausted?: boolean;
  half?: number; best?: number; cfg: BandConfig; c: Character; win: boolean; stars: number; correct: number; total: number; newlyMastered: number; timeUp: boolean; forcedTimeUp?: boolean; quit?: boolean; kinder?: { first: number; retry: number; demo: number }; kMon?: KMonOut; retreat?: boolean; turns?: number;
  onAgain: () => void; onNext?: () => void; onMap: () => void;
}) {
  const acc = total ? Math.round(correct / total * 100) : 0, isK = cfg.band === 'K';
  const kTime = isK && (timeUp || !!forcedTimeUp), kNoStar = isK && !kTime && capped && win, kQuit = isK && !forcedTimeUp && !!quit && !win, kAgain = isK && !kTime && !capped && playN === 2;
  const kHappy = isK && win && kinder ? kinder.first + kinder.retry + kinder.demo : 0;
  const kFin = isK && win && !kQuit && !kNoStar && !kTime && !forcedTimeUp && !kTerm;
  useKAuto(kNoStar, has => { const a = kResultAuto(kHappy, [{ text: K_NOSTAR_TEXT, key: 'p:res_k_done' }, { text: K_NOSTAR_WHY, key: 'p:res_k_why' }], has); speak(a.text, 'zh-CN', a.keys ? { keys: a.keys } : {}); }, [kNoStar]);
  const rootRef = useRef<HTMLDivElement>(null), finRef = useRef<{ seg: (i: number) => void; stop: () => void } | null>(null);
  useLayoutEffect(() => {
    if (!kFin || !rootRef.current) return; let live = true; const el = rootRef.current;
    void import('./kFinale').then(({ runKFinale }) => { if (live) finRef.current = runKFinale(el, hasVoice()); });
    return () => { live = false; finRef.current?.stop(); finRef.current = null; };
  }, [kFin]);
  useEffect(() => { if (isK && forcedTimeUp) { const id = setTimeout(() => speak(TIMEUP_K_TEXT), 800); return () => clearTimeout(id); } }, [isK, forcedTimeUp]);
  const aRate = total ? correct / total : 0, showCap = !kTime && ((capped && !kNoStar) || (!isK && !capped && best !== undefined && best < stars));
  const stdTitle = forcedTimeUp ? '⏰ 时间到' : timeUp && win ? '时间到啦，这一关在收尾时间里打完了' : timeUp ? '⏰ 时间到' : quit ? '中途退出' : retreat ? (win ? '怪物撤退了！' : '未通关 · 怪物溜走了，再来一次吧！') : win ? '胜利！' : `未通关 · ${endReason === 'reviveFail' ? '复活失败' : endReason === 'hp0' ? '血量归零' : '怪物还在'}`;
  return (
    <div className={`center-screen result-screen ${kFin ? 'kfin' : ''}`} data-ktime={kTime ? '1' : undefined} ref={rootRef} data-testid="result-screen">
      {kFin && <div className="kfin-layer" data-kfin="layer" aria-hidden />}
      {isK && forcedTimeUp ? <><div className="big-emoji xl" aria-hidden>😴</div><div className="row gap16 kt-title"><h1 data-testid="result-title">{TIMEUP_K_TEXT}</h1>{hasVoice() && <button className="kspeaker" aria-label="再听一遍" data-testid="timeup-replay" onClick={() => speak(TIMEUP_K_TEXT)}>🔊</button>}</div><p data-testid="timeup">⏰ 今天的时间到啦</p></>
        : kQuit ? <><div className="big-emoji xl" aria-hidden>🌈</div><h1 data-testid="result-title">先休息一下，下次再来玩！</h1><p className="ksub">答对的题都记住啦，下次接着和{kMon?.name ?? '小乌云'}玩～</p></>
        : kNoStar ? <><div className="big-emoji xl" aria-hidden data-testid="result-k-icon">🌈</div><div className="row gap16 kt-title"><h1 data-testid="result-k-done">{K_NOSTAR_TEXT}</h1>{hasVoice() && <button className="kspeaker" aria-label="再听一遍" data-testid="result-k-replay" onClick={() => speak(`${K_NOSTAR_TEXT}。${K_NOSTAR_WHY}`, 'zh-CN', { keys: ['p:res_k_done', 'p:res_k_why'] })}>🔊</button>}</div><div className="knostar-why" data-testid="result-k-why" role="img" aria-label={K_NOSTAR_WHY}><span className="kplays">{[1, 2, 3].map(n => <b key={n}>{n}</b>)}</span><span className="karrow">➜</span><span>🌙</span><span className="karrow">➜</span><span className="kstar-tmr">⭐</span></div></>
        : isK ? <>
          {kTerm ? <div className="row friends kterm-res"><Sprite c={c} /><img className="kterm-res-medal" src={BASE() + TERM_IMG.medal[kTerm]} alt={TERM_MEDAL_NAME[kTerm]} data-testid="result-term-medal" draggable={false} /></div>
            : kFin ? <div className="row friends kfin-stage"><div className="kfin-pup" data-kfin="pup"><Sprite c={c} /></div><div className="kfin-mon" data-kfin="mon"><span className="kfin-heart" data-kfin="heart" aria-hidden>💗</span>{kMon?.qban ? <span className="kfin-q" data-testid="result-k-mon" data-mon={kMon.name} role="img" aria-label={kMon.name}><img className="kmon-q kfin-def" src={qbanUrl(kMon.qban, 'default')} alt="" draggable={false} /><img className="kmon-q kfin-happy" src={qbanUrl(kMon.qban, 'happy')} alt="" draggable={false} /><span className="kfin-up" aria-hidden>💗</span></span> : <KMonFace m={kMon} />}</div></div>
            : <div className="row friends"><Sprite c={c} /><span className="big-emoji">🤝</span><KMonFace m={kMon} /></div>}
          {kTerm ? <h1 data-testid="result-term-title">{TERM_TEXT.end[kTerm]} {TERM_MEDAL_NAME[kTerm]}</h1> : <h1 data-testid="result-k-friend">{kFriendLine(kMon)}</h1>}
          <KinderSub k={kinder} total={total} happy={kHappy} extra={kTime ? TIMEUP_K_TEXT : kAgain ? K_AGAIN_TEXT : undefined} onSeg={kFin ? i => finRef.current?.seg(i) : undefined} />
          {kAgain && <p className="ksub" data-testid="result-k-again">{K_AGAIN_TEXT}</p>}
        </> : <>
          <div className="big-emoji xl">{forcedTimeUp || timeUp ? '⏰' : win ? '🏆' : '💫'}</div>
          <h1 data-testid="result-title">{stdTitle}</h1>
          {!win && !forcedTimeUp && !timeUp && !quit && !retreat && <p data-testid="lose-why">{endReason === 'reviveFail' ? '复活挑战没成功。' : endReason === 'hp0' ? '血量打光了。' : ''}{aRate >= 0.6 ? `答对 ${correct}/${total}，这次差一点！` : aRate >= 0.3 ? `答对 ${correct}/${total}，再练练就能过。` : `答对 ${correct}/${total}。先去错题本看看错的题，再来挑战。`}</p>}
          {(forcedTimeUp || timeUp) && <p data-testid="timeup">今天的游戏时间到啦，明天接着打！</p>}
          {retreat && !forcedTimeUp && <p data-testid={exhausted ? 'retreat-exhausted' : 'retreat'}>{exhausted ? `题都答过两遍了，怪物提前撤退（这一关题比较少，每道题一局最多出 2 次）：${win ? '正确率够四成，算通关，最多 ★。' : '正确率不到四成，这次不算通关、不得星。'}` : win ? '到了回合上限，怪物逃走了：正确率够四成，算通关，但最多 ★。下次试试更快打倒它！' : '到了回合上限，怪物溜走了：正确率不到四成，这次不算通关、不得星；答对的题照常算经验。'}</p>}
          {quit && !forcedTimeUp && <p data-testid="quit">本关未通过，不得星。</p>}
          {!win && !forcedTimeUp && <p>答对的题都算经验，错题已放进错题本，下次再来！</p>}
          {forcedTimeUp && <p className="hint">本关不算通关、不得星；已答对的题照常算经验。</p>}
        </>}
      {!(isK && forcedTimeUp) && !capped && (isK || !(prevBest !== undefined && prevBest > 0 && stars <= prevBest)) && (kFin ? <span className="kfin-stars" data-kfin="stars" data-testid="result-k-stars"><Stars n={stars} size={72} /></span> : <Stars n={stars} size={72} />)}
      {!kTime && cfg.band !== 'K' && !capped && prevBest !== undefined && prevBest > 0 && stars <= prevBest && <p className="sub" data-testid="result-nonew">这次 {'★'.repeat(stars) || '0★'}，没有超过最佳 {'★'.repeat(prevBest)}，地图上的星星不变。</p>}
      {showCap && <p className="sub" data-testid="result-capped">这是今天第 {playN ?? 3} 次玩这一关（同一关每天从第 3 次起不再加星）{capped ? `，这次不加星（本次按规则可得 ${'★'.repeat(stars)}）` : ''}；地图上保留最佳 {'★'.repeat(best ?? 0) || '0★'}。明天再来挑战吧！</p>}
      {!kTime && !kNoStar && best !== undefined && best > stars && !(prevBest && stars <= prevBest) && <p className="sub" data-testid="result-best">本次 {'★'.repeat(stars) || '0★'} · 最佳 {'★'.repeat(best)}（地图上显示历史最佳，星星只升不降）</p>}
      {chalHint && <p className="sub" data-testid="result-chal-hint">🔥 {CHAL_STAR_HINT}</p>}
      {!kTime && !isK && <p className="star-rules" data-testid="star-rules">{starRulesFor(cfg.band, kind)}</p>}
      {kNoStar ? null : isK && kinder ? (
        <div className="klines" data-testid="result-stats">
          {([[kinder.first, '🌟 自己答对'], [kinder.retry, '💪 再试一次答对'], [kinder.demo, '👀 看演示学会']] as [number, string][]).filter(([n]) => n > 0).map(([n, l]) => l.startsWith('🌟')
            ? <button key={l} className="kfirst" data-testid="result-k-first" data-n={n} aria-label={K_FIRST_LINE(n)} onClick={() => speak(K_FIRST_LINE(kinder.first), 'zh-CN', kinder.first <= 10 ? { keys: ['p:res_k_first_' + kinder.first] } : {})}><span className="kfirst-icons" aria-hidden>{'⭐'.repeat(Math.min(n, 10))}</span><span>{l} {n} 题</span><span className="kfirst-spk" aria-hidden>🔊</span></button>
            : <div key={l}>{l} {n} 题</div>)}
        </div>
      ) : !isK ? <p className="sub" data-testid="result-stats">{half ? `答对 ${Math.round(correct - half / 2)} 题、半对 ${half} 题，共 ${total} 题` : `答对 ${Math.round(correct)} / ${total} 题`}{` · 正确率 ${acc}%`}{turns ? ` · 共 ${turns} 回合` : ''}{newlyMastered ? ` · 掌握错题 +${newlyMastered}★` : ''}</p> : null}
      {timeUp && !(isK && forcedTimeUp) && <p className="warn">{kTime ? <>😴 {TIMEUP_K_TEXT}</> : '今天的时间用完啦，休息一下吧！明天 0:00 重新计时。'}</p>}
      <div className="row gap24 result-actions" data-testid="result-actions">
        {!timeUp && <button className="btn ghost" data-testid="again" onClick={onAgain}><span className="bicon" aria-hidden>🔁</span>再玩一次</button>}
        {!timeUp && onNext && <button className="btn" data-testid="next-level" onClick={onNext}><span className="bicon" aria-hidden>⏩</span>下一关</button>}
        <button className={`btn ${timeUp || !onNext ? '' : 'ghost'}`} data-testid="to-map" onClick={onMap}><span className="bicon" aria-hidden>🗺️</span>回地图</button>
      </div>
    </div>
  );
});

export const WrongBookScreen = memo(function WrongBookScreen({ wrong, byKey, onBack, onReview, timeUp = false }: { wrong: WrongEntry[]; byKey: Map<string, Question>; onBack: () => void; onReview: (keys: string[]) => void; timeUp?: boolean }) {
  const subjects = useMemo(() => [...new Set(wrong.map(w => w.subject))], [wrong]);
  const [sub, setSub] = useState('全部'), [boxInfo, setBoxInfo] = useState(false);
  const totalDue = useMemo(() => wrong.filter(e => isDue(e)).length, [wrong]);
  const list = useMemo(() => wrong.filter(w => sub === '全部' || w.subject === sub).sort((a, b) => a.due.localeCompare(b.due)), [wrong, sub]);
  const due = useMemo(() => list.filter(e => isDue(e)), [list]);
  return (
    <div className="wrongbook">
      <div className="map-top">
        <button className="back-inline labeled" onClick={onBack} aria-label="返回">← <small>返回</small></button>
        <h2>📕 错题本</h2><span className="sub">共 {wrong.length} 题 · 今天到期 {totalDue} 题</span>
        <button className="chip" data-testid="wb-box-info" aria-label="盒子是什么" onClick={() => setBoxInfo(x => !x)}>ⓘ 盒子是什么</button><span className="grow" />
        <button className="chip hot" data-testid="wb-review-due" disabled={timeUp || !due.length} onClick={() => onReview(due.slice(0, 10).map(e => e.qkey))}>🔁 复习到期 {Math.min(due.length, 10)}</button>
        <button className="chip" data-testid="wb-review-all" disabled={timeUp || !list.length} onClick={() => onReview(list.slice(0, 10).map(e => e.qkey))}>✍ 练习这些 {Math.min(list.length, 10)}</button>
      </div>
      {timeUp && <div className="sys-bar warn-bar static" data-testid="wb-timeup">⏰ 今天的时间用完啦：错题本可以看，但不能练习和复习。<br />明天 0:00 重新计时。（家长可在设置里加时间）</div>}
      {boxInfo && <p className="p-card hint" data-testid="wb-box-pop">📦 「第 N 盒」是间隔复习的盒子：答错的题放进第 1 盒，隔 1 天复习；复习答对就升一盒，隔的天数变长（第 2 盒隔 {INTERVAL[2]} 天，第 3 盒隔 {INTERVAL[3]} 天）；第 3 盒再答对就算掌握，从错题本移走。复习答错会回到第 1 盒。</p>}
      <div className="row gap16 wrap wb-tabs">{['全部', ...subjects].map(s => <button key={s} className={`chip ${s === sub ? 'on' : ''}`} onClick={() => setSub(s)}>{s}</button>)}</div>
      <div className="wb-list">
        {!list.length && <p className="sub center">还没有错题，太棒了！</p>}
        {list.map(e => {
          const q = byKey.get(e.qkey); if (!q) return null;
          return (
            <div key={e.id} className="wb-item">
              <div className="wb-meta"><span className="tag">{q.subject}</span> 第 {e.box} 盒 · {isDue(e) ? <b className="hot-text">今天复习</b> : `下次 ${e.due}`} · 错 {e.wrongCount} 次</div>
              <div className="wb-q"><MathText text={q.question} /></div>
              <div className="wb-a">你的答案：{wrongStale(e, q) ? <span className="hint" data-testid="wb-stale">（这题后来更新过，当时的答案不再显示）</span> : !e.lastAnswer ? '（超时）' : (q.type === '选择' || q.type === '多选') ? <MathText text={e.lastAnswer.split('').map(k => `${k}. ${q.options.find(o => o.key === k)?.text ?? ''}`).join('；')} /> : e.lastAnswer} · 正确答案：<b><MathText text={correctText(q)} /></b></div>
              {q.explanation && <div className="expl">💡 <MathText text={q.explanation} /></div>}
            </div>
          );
        })}
      </div>
    </div>
  );
});

export const ReviewSession = memo(function ReviewSession({ questions, onAnswer, onDone }: { questions: Question[]; onAnswer: (q: Question, correct: boolean, ans: string) => void; onDone: (right: number, total: number) => void }) {
  const [i, setI] = useState(0), [res, setRes] = useState<null | { ok: boolean; ans: string }>(null), [input, setInput] = useState(''), [multi, setMulti] = useState<string[]>([]), [paused, setPaused] = useState(false);
  const submitted = useRef(false), right = useRef(0), portrait = usePhonePortrait(), byRot = useRef(false), pRef = useRef(paused), endRef = useRef(() => {});
  pRef.current = paused; endRef.current = () => onDone(right.current, i + (res ? 1 : 0));
  useEffect(() => { if (portrait) { if (!pRef.current) { byRot.current = true; setPaused(true); } } else if (byRot.current) { byRot.current = false; setPaused(false); } }, [portrait]);
  useEffect(() => { setBattlePaused(paused); return () => setBattlePaused(false); }, [paused]);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'hidden') setPaused(true); }, onBack = () => setPaused(true), onEnd = () => endRef.current(), offTab = onTabActive(a => { if (!a) setPaused(true); });
    document.addEventListener('visibilitychange', onVis); window.addEventListener('zy-back-pause', onBack); window.addEventListener('zy-force-end', onEnd);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('zy-back-pause', onBack); window.removeEventListener('zy-force-end', onEnd); offTab(); };
  }, []);
  const q = questions[i]; if (!q) return null;
  const submit = (v: string) => {
    if (res || submitted.current || paused || rotateLock() || document.querySelector('.tab-inactive')) return;
    submitted.current = true;
    const ok = judge(q, q.type === '多选' ? v.split('') : v) === 'full';
    if (ok) right.current++;
    answerFeedback(ok); onAnswer(q, ok, v); setRes({ ok, ans: v });
  };
  const next = () => { submitted.current = false; if (i + 1 >= questions.length) onDone(right.current, questions.length); else { setI(i + 1); setRes(null); setInput(''); setMulti([]); } };
  const tts = ttsText(q), fk = fillKind(q, sciOf(q.grade)), isMulti = q.type === '多选';
  return (
    <div className="review">
      <div className="hud"><b>🔁 错题复习</b><span>{i + 1}/{questions.length}</span><span>答对 {right.current}</span><span className="grow" /><button className="pause-btn" aria-label="结束" data-testid="review-exit" onClick={() => endRef.current()}>✕</button></div>
      {paused && <Modal><div data-testid="review-paused"><h2>已暂停</h2><button className="btn" onClick={() => setPaused(false)}>继续复习</button></div></Modal>}
      <div className="review-card">
        <div className="qmeta">{q.subject} · {q.type}{tts && <button className="mini" onClick={() => speak(tts, q.subject === '英语' ? 'en' : 'zh-CN')}>🔊</button>}</div>
        <div className="qtext"><MathText text={q.question} /></div>
        {!res && q.type !== '填空' && (
          <div className={`opts ${q.type === '判断' ? 'tf' : ''}`}>
            {(isMulti ? q.options : choicesOf(q)).map(ch => (
              <button key={ch.key} className={`opt ${isMulti && multi.includes(ch.key) ? 'sel' : ''}`} data-testid={isMulti ? undefined : 'opt-' + ch.key} data-correct={!isMulti && TEST_DOM ? (q.answer.includes(ch.key) ? '1' : '0') : undefined}
                onClick={() => isMulti ? setMulti(m => m.includes(ch.key) ? m.filter(x => x !== ch.key) : [...m, ch.key].sort()) : submit(ch.key)}>
                {q.type !== '判断' && <i>{ch.key}</i>}<span className="opt-txt"><MathText text={ch.text} /></span>
              </button>
            ))}
            {isMulti && <button className="next multi-ok" disabled={!multi.length} onClick={() => submit(multi.join(''))}>确定</button>}
          </div>
        )}
        {!res && q.type === '填空' && <Keypad key={q.key} letters={fk === 'letters'} ime={fk === 'ime'} sci={sciOf(q.grade)} value={input} onChange={setInput} onOk={submit} />}
        {res && <div className={`feedback ${res.ok ? 'ok' : 'bad'}`}><h3>{res.ok ? '✔ 答对了！这题升一个盒子' : '✘ 还没记住，明天再复习'}</h3><p>正确答案：<b><MathText text={correctText(q)} /></b></p>{q.explanation && <p className="expl">💡 <MathText text={q.explanation} /></p>}<button className="next" data-testid="next" onClick={next}>{i + 1 >= questions.length ? '完成' : '下一题 ▶'}</button></div>}
      </div>
    </div>
  );
});
