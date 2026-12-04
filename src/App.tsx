import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import './app.css';
import './ui/hierarchy.css';
import { claimTab, onTabActive, isActiveTab } from './tabGuard';
import { launchCause, markAlive, beat, setSafeScreen, logReload, getPendingUpdate } from './swUpdate';
import { bonusShown, bonusCancelledShown, effBonus, tickGrace, GRACE_MS, GRACE_VOICE, clampUsageAdd, graceBudgetMs, limitMinutes, remainingSec, addUsage, type Usage } from './game/playtime';
import { netCheck, pendingDays, pendingWaitedMs, PEND_DAYS, tickPending, resumePending, pendingDue, pendingLeftMs, writeRec, findRec, findVault, vaultOf, writeLocal, writeCache, newPending, type PinVault } from './game/pinVault';
import { tickActiveLocks, LOCK_KEYS_ALL, PIN_MARK } from './game/pin';
import { GRADE_LABEL, playable, isBossOnly, qRev, type GradeKey, type Question } from './game/questions';
import { isMultiSel } from './game/multi';
import { stageOf, needsGate, type StageId } from './game/stages';
import { STORAGE_ERROR, deleteProfileData, compactAnswers, getKV, setKV, recordAnswer, wrongOf, putWrong, delWrong, answersOf } from './db';
import { DESIGN } from './game/config';
import { setAudioPrefs, unlockAudio, speak, registerPrompts, afterVoiceThen, setKinderSpeech } from './tts';
import { BUILTIN_GRADES, emptyBankState, loadBankGrades, questionsOfGrade, type BankState } from './bankStore';
import { syncNewVolumes, volLabel } from './game/volumes';
import { bandConfig, timePrefs } from './game/grades';
import { withSemesters, termLevels, termQuestions, termResume, withTermLit, clearTermLit, TERM_GRADE, type TermNo } from './game/kinderTerm';
import { starOf, retreatCleared, buildChapters, levelStars, chalCostStar, migrateStars, type Level } from './game/levels';
import { updateSkill, type Skills } from './game/adaptive';
import { onWrong, onReviewRight, isDue, dayStr, type WrongEntry } from './game/wrongbook';
import { PLAYABLE_CHARS, resolvePlayableChar, type Character } from './game/characters';
import { PROMPT_BY_TEXT } from './game/voicePrompts';
import { electMapNote } from './game/electives';
import * as S from './state';
import type { Profile, Progress, Settings } from './state';
import type { BattleResult } from './ui/Battle';
import { usePhonePortrait, RotateOverlay } from './ui/Rotate';
import { ProfileSelect, CharSelect, MapScreen, ResultScreen, WrongBookScreen, ReviewSession, Sprite, readLS, writeLS, buildBattlePayload } from './ui/Screens';
import { ResetWhy, ResetCancelBox, CANCEL_BTN } from './ui/ResetCancel';
import { logNav, logErr } from './navLog';
import { battlePaused, rotateLock, isRestoring, isInactive } from './runtimeFlags';

registerPrompts(PROMPT_BY_TEXT);

const GradePick = lazy(() => import('./ui/StagePick').then(m => ({ default: m.GradePick })));
const KinderTutorial = lazy(() => import('./ui/Tutorial').then(m => ({ default: m.KinderTutorial })));
const StdTutorial = lazy(() => import('./ui/Tutorial').then(m => ({ default: m.StdTutorial })));
const RoundBattle = lazy(() => import('./ui/RoundBattle').then(m => ({ default: m.RoundBattle })));
const KinderBattle = lazy(() => import('./ui/Battle').then(m => ({ default: m.KinderBattle })));
const StdBattle = lazy(() => import('./ui/Battle').then(m => ({ default: m.StdBattle })));
const ParentGate = lazy(() => import('./ui/Parent').then(m => ({ default: m.ParentGate })));
const ParentSettings = lazy(() => import('./ui/Parent').then(m => ({ default: m.ParentSettings })));
const BossLab = __TEST_HOOKS__ ? lazy(() => import('./debug/BossLab')) : null;

const FORCE_END = 'zy-force-end', BAL_VER = 'v0.3.8', NAV_KEY = 'zy-nav', IDLE_MS = 120e3;
const SAFE_RELOAD = ['profiles', 'stage', 'grade', 'map'], PIN_F = ['pinHash', 'pinHint', 'pinRec'] as const;
const ANSWER_SCREENS = ['battle', 'review'];
const allowedChars = (_g: GradeKey) => PLAYABLE_CHARS;

type Interrupted = { levelId: string; name: string; pid?: string; upd?: boolean; n?: number; cause?: string };
type Nav = { pid: string; grade?: GradeKey; s: string; level?: string; name?: string; at: number; bv?: string };
type RunRec = { levelId: string; name: string; at: number; bv?: string; n: number };
type Screen =
  | { s: 'loading' } | { s: 'profiles'; adding?: boolean } | { s: 'gate'; next?: 'add' | 'pick'; pick?: string } | { s: 'parent' }
  | { s: 'stage' } | { s: 'grade'; stage: StageId } | { s: 'gate-grade'; g: GradeKey } | { s: 'map' } | { s: 'char'; then?: Level }
  | { s: 'battle'; level: Level; qs: Question[]; extra: Question[]; prior?: Question[]; reserve?: Question[]; adj?: Question[][]; review?: string[]; prevStem?: string; nonce: number; termLit0?: number }
  | { s: 'result'; level: Level; r: BattleResult; stars: number; mastered: number; best?: number; prevBest?: number; capped?: boolean; playN?: number }
  | { s: 'wrongbook' } | { s: 'review'; qs: Question[]; nonce: number } | { s: 'review-done'; right: number; total: number };

const CAUSE_TEXT: Record<string, string> = { discarded: '浏览器为了省内存把页面回收了（不是游戏自己退出的）', sw: '游戏在更新版本时刷新了', reload: '页面被重新加载了（下拉刷新或浏览器重载）', crash: '页面崩溃或内存不足被浏览器重启了（不是游戏自己刷新的，已记录）', restore: '刚才从备份恢复 / 合并 / 撤销后重新打开了', tab: '在这个标签页点了「在这里继续」，重新打开了', navigate: '答题中途游戏被关掉了（平板把切到后台的游戏关掉）' };
const parentReloadNote = (kind: string) => `刚才在家长设置里：${CAUSE_TEXT[kind] ?? '页面被重新加载了'}。请重新进入家长设置。`;
const EXIT_TEXT: Record<string, string> = { quit: '刚才在暂停里点了〔回地图〕，还没答题，所以没有结算。', timeup: '今天的游戏时间用完了，关卡已结束。' };

const readRun = (pid: string): RunRec | null => { const v = readLS<RunRec | null>('zy-run-' + pid, null); return v && typeof v.levelId === 'string' ? v : null; };
const writeRun = (pid: string, r: RunRec | null) => { if (!isInactive()) writeLS('zy-run-' + pid, r); };
const readNav = (): Nav | null => { const v = readLS<Nav | null>(NAV_KEY, null); return v && typeof v.pid === 'string' && typeof v.at === 'number' ? v : null; };
const writeNav = (n: Nav | null) => { if (!isInactive()) writeLS(NAV_KEY, n); };
const gradesOfKeys = (keys: string[]) => [...new Set(keys.map(k => k.split(':')[0] as GradeKey).filter(g => BUILTIN_GRADES.includes(g)))];

function useRefState<T>(init: T | (() => T)) {
  const [val, set0] = useState<T>(init), ref = useRef<T>(val);
  ref.current = val;
  const set = useCallback((next: T | ((prev: T) => T)) => {
    const v = typeof next === 'function' ? (next as (p: T) => T)(ref.current) : next;
    ref.current = v; set0(v); return v;
  }, []);
  return [val, ref, set] as const;
}

function GraceBar({ kinder, initial, subRef }: { kinder: boolean; initial: number; subRef: MutableRefObject<((sec: number) => void) | null> }) {
  const [sec, setSec] = useState(initial);
  useEffect(() => { setSec(initial); }, [initial]);
  useEffect(() => { subRef.current = setSec; return () => { subRef.current = null; }; }, [subRef]);
  return kinder
    ? <button className="grace-icon" data-testid="grace-icon" aria-label={GRACE_VOICE} onClick={() => speak(GRACE_VOICE)}><span className="gi-clock" aria-hidden>⏰</span><span className="gi-track" aria-hidden><span className="gi-fill" style={{ width: `${Math.max(0, Math.min(100, sec / 180 * 100))}%` }} /></span><span className="gi-sleep" aria-hidden>🛏️</span></button>
    : <div className="grace-bar" data-testid="grace-bar">⏰ 今天的时间到啦 · 收尾时间 {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}：打完这一关就休息（收尾最多 3 分钟，不是还能玩的时间）· 明天 0:00 重新计时</div>;
}

type BarItem = [unknown, string, string, ReactNode, (() => void)?, string?];
const SysBars = ({ items }: { items: BarItem[] }) => (
  <>{items.map(([on, cls, tid, body, onClick, role]) => on ? <div key={tid} className={`sys-bar ${cls}`} data-testid={tid} role={role} onClick={onClick}>{body}</div> : null)}</>
);

export default function App() {
  const phonePortrait = usePhonePortrait();
  const [screen, screenRef, setScreen0] = useRefState<Screen>({ s: 'loading' });
  const [settings, settingsRef, setSettingsState] = useRefState<Settings>(S.DEFAULT_SETTINGS);
  const [profiles, profilesRef, setProfilesState] = useRefState<Profile[]>([]);
  const [pid, pidRef, setPid] = useRefState<string | undefined>(undefined);
  const [progress, progressRef, setProgress] = useRefState<Progress>(S.emptyProgress);
  const [skills, skillsRef, setSkills] = useRefState<Skills>({});
  const [usage, usageRef, setUsageAll] = useRefState<Record<string, Usage>>({});
  const [wrong, wrongRef, setWrong] = useRefState<WrongEntry[]>([]);
  const [clock, clockRef, setClock] = useRefState<S.ClockState>({ maxSeen: 0, locked: false });

  const [tabActive, setTabActive] = useState(isActiveTab), [booted, setBooted] = useState(false), [loadPct, setLoadPct] = useState(0);
  const [bank, bankRef, setBank] = useRefState<BankState>(emptyBankState), [bankLoading, setBankLoading] = useState(false), [allBanksDone, setAllBanksDone] = useState(false);
  const [allSkills, setAllSkills] = useState<Record<string, Skills>>({});
  const [recentRight, setRecentRight] = useState<Set<string>>(() => new Set()), [seenKeys, setSeenKeys] = useState<Set<string>>(() => new Set());
  const [flags, setFlags] = useState<Record<string, number>>({}), [chapterIdx, setChapterIdx] = useState(0), [portrait, setPortrait] = useState(false);
  const [exitNote, setExitNote] = useState<string>(), [storageErr, setStorageErr] = useState<string>(), [updateReady, setUpdateReady] = useState<null | (() => void)>(null);
  const [tipGone, setTipGone] = useState(false), [lastPid, setLastPid] = useState<string>(), [pinNudge, setPinNudge] = useState<Profile | null>(null);
  const [interruptedAll, setInterruptedAll] = useState<Record<string, Interrupted>>({}), [viewGradeOf, setViewGradeOf] = useState<{ pid: string; g: GradeKey }>();
  const [electBar, setElectBar] = useState<{ pid: string; n: number } | null>(null), [timeUpNote, setTimeUpNote] = useState(false);
  const [resetNoticeSeen, setResetNoticeSeen] = useState(false), [cancelBox, setCancelBox] = useState(false), [cancelDone, setCancelDone] = useState(false);
  const [ttsIssue, setTtsIssue] = useState<string | null>(null), [warn3, setWarn3] = useState(false), [warnMini, setWarnMini] = useState(false);
  const [graceCard, setGraceCard] = useState(false), [graceInit, setGraceInit] = useState(180), [resetCancelled, setResetCancelled] = useState(false), [pendingStart, setPendingStart] = useState<Level | null>(null);

  const rt = useRef({ lastInput: 0, userGen: 0, pickGen: 0, progressPid: undefined as string | undefined, lastAns: undefined as { pid: string; q: Question } | undefined, mastered: 0, addedPid: undefined as string | undefined, restoring: false, compactedPids: new Set<string>(), warned: '', activeAns: '', settingsGen: 0, pendResumed: false, fxLoaded: false, exiting: false }).current;
  const graceMs = useRef<number | null>(null), graceSub = useRef<((sec: number) => void) | null>(null), cancelDoneT = useRef<number>(0);
  const bankChain = useRef<Promise<void>>(Promise.resolve()), bankPending = useRef(0);

  const setScreen = useCallback((to: Screen, reason = '') => {
    const from = screenRef.current.s; logNav(from, to.s, reason || to.s);
    if (['profiles', 'gate', 'parent'].includes(to.s)) rt.pickGen++;
    if ((from === 'battle' || from === 'review') && !['result', 'review-done', 'battle', 'review'].includes(to.s)) setExitNote(EXIT_TEXT[reason] ?? `刚才离开了关卡（${reason || '未知原因'}）`);
    setScreen0(to); beat(to.s); setSafeScreen(['profiles', 'stage', 'grade', 'map'].includes(to.s));
  }, [rt, screenRef, setScreen0]);
  const saveClock = useCallback((n: S.ClockState) => { setClock(n); void S.saveClock(n); }, [setClock]);
  const saveProgress = useCallback((id: string, nx: Progress) => { setProgress(nx); S.saveProgress(id, nx); }, [setProgress]);
  const ensureGrades = useCallback((grades: GradeKey[], opts?: { refreshImported?: boolean; trackPct?: boolean }) => {
    if (!opts?.refreshImported && grades.every(g => bankRef.current.builtin[g])) return Promise.resolve();
    bankPending.current++; setBankLoading(true);
    const run = async () => {
      try {
        const prev = bankRef.current;
        if (!opts?.refreshImported && grades.every(g => prev.builtin[g])) return;
        setBank(await loadBankGrades(grades, prev, { refreshImported: opts?.refreshImported, onProgress: opts?.trackPct ? (d, t) => setLoadPct(Math.round(d / t * 100)) : undefined }));
      } finally {
        if (--bankPending.current <= 0) { bankPending.current = 0; setBankLoading(false); }
      }
    };
    const p = bankChain.current.then(run, run);
    bankChain.current = p;
    return p;
  }, [bankRef, setBank]);
  const ensureAllBanks = useCallback((refreshImported = false) => ensureGrades(BUILTIN_GRADES, { refreshImported, trackPct: true }).finally(() => setAllBanksDone(true)), [ensureGrades]);
  const reloadBank = useCallback((grades?: GradeKey[]) => grades ? ensureGrades(grades, { refreshImported: true }) : ensureAllBanks(true), [ensureAllBanks, ensureGrades]);
  const openParent = useCallback(() => { void ensureAllBanks(); setScreen({ s: __DEV_NO_PIN__ ? 'parent' : 'gate' }); }, [ensureAllBanks, setScreen]);
  const stamp = (ps: Profile[], v: PinVault | null) => ps.map(x => { const { pinVault: _o, ...rest } = x; return v ? { ...rest, pinVault: v } : rest; });
  const syncProfiles = useCallback((ps: Profile[]) => { setProfilesState(ps); S.saveProfiles(ps); }, [setProfilesState]);
  const mirrorPin = useCallback((v: PinVault | null) => { writeLocal(v); void writeCache(v); const ps = stamp(profilesRef.current, v); if (JSON.stringify(ps) !== JSON.stringify(profilesRef.current)) syncProfiles(ps); }, [profilesRef, syncProfiles]);
  const pinDiff = (a: Settings, b: Settings) => PIN_F.some(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

  const setSettings = useCallback((s: Settings) => {
    const gen = ++rt.settingsGen, prev = settingsRef.current, pinChanged = pinDiff(s, prev);
    setSettingsState(s);
    if (!isActiveTab() || isRestoring()) return;
    if (!pinChanged) {
      void S.loadSettings().then(cur => {
        if (rt.settingsGen !== gen) return;
        const fresh = { ...settingsRef.current };
        if (cur?.pinHash) for (const k of PIN_F) (fresh as Record<string, unknown>)[k] = cur[k];
        if (pinDiff(fresh, settingsRef.current)) { logErr('pin-stale-memory', '本页内存里的密码和库里不同，以库里为准'); setSettingsState(fresh); }
        void S.saveSettings(fresh);
      });
      return;
    }
    S.saveSettings(s); if (s.pinHash) mirrorPin(vaultOf(s));
    if (s.pinRec && s.pinRec !== prev.pinRec) { void writeRec(s.pinRec, setKV); syncProfiles(profilesRef.current.map(x => ({ ...x, recHash: s.pinRec }))); }
  }, [mirrorPin, profilesRef, rt, settingsRef, setSettingsState, syncProfiles]);
  const patchSettings = useCallback((patch: Partial<Settings>) => setSettings({ ...settingsRef.current, ...patch }), [setSettings, settingsRef]);
  const clearPin = (extra: Partial<Settings> = {}) => {
    rt.settingsGen++;
    const s = { ...settingsRef.current, pinHash: undefined, pinRec: undefined, ...extra };
    setSettingsState(s);
    if (!isActiveTab() || isRestoring()) return;
    S.saveSettings(s); mirrorPin(null); void writeRec(null, setKV);
    syncProfiles(profilesRef.current.map(({ recHash: _r, ...x }) => x));
  };
  const setProfiles = (arg: Profile[] | ((ps: Profile[]) => Profile[])) => {
    const prev = profilesRef.current, ps0 = typeof arg === 'function' ? arg(prev) : arg, ps = stamp(ps0, vaultOf(settingsRef.current));
    setProfilesState(ps);
    if (!isActiveTab() || isRestoring()) return;
    for (const old of prev) if (!ps0.some(x => x.id === old.id)) void deleteProfileData(old.id, S.profileKeys(old.id));
    S.saveProfiles(ps);
  };
  const patchProfile = (id: string, fn: (x: Profile) => Profile) => setProfiles(ps => ps.map(x => x.id === id ? fn(x) : x));
  const setUsage = (id: string, u: Usage) => {
    usageRef.current = { ...usageRef.current, [id]: u };
    setUsageAll(usageRef.current);
    if (isActiveTab() && !isRestoring()) S.saveUsage(id, u);
  };

  useEffect(() => { setAudioPrefs({ sfx: settings.sfx ?? true, tts: settings.tts ?? true, volume: settings.volume ?? 0.8 }); }, [settings.sfx, settings.tts, settings.volume]);
  timePrefs.lenient = !!settings.lenientTime;
  useEffect(() => { if (!portrait || tipGone) return; const t = setTimeout(() => setTipGone(true), 7000); return () => clearTimeout(t); }, [portrait, tipGone]);
  useEffect(() => { if (!ttsIssue) return; const t = window.setTimeout(() => setTtsIssue(null), 6000); return () => clearTimeout(t); }, [ttsIssue]);
  useEffect(() => { if (!warn3) return; setWarnMini(true); const t = setTimeout(() => setWarn3(false), 5000); return () => clearTimeout(t); }, [warn3]);

  const backRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    const offs: (() => void)[] = [onTabActive(setTabActive)];
    const on = (t: EventTarget, ev: string, fn: EventListener, cap?: boolean) => { t.addEventListener(ev, fn, cap); offs.push(() => t.removeEventListener(ev, fn, cap)); };
    const touch = (e: Event) => { if (e.isTrusted) { rt.userGen++; rt.lastInput = Date.now(); } };
    const onResize = () => setPortrait(window.innerHeight > window.innerWidth);
    on(window, 'pointerdown', touch, true); on(window, 'keydown', touch, true); on(window, 'resize', onResize);
    on(window, STORAGE_ERROR, e => setStorageErr(String((e as CustomEvent).detail ?? '')));
    on(window, 'zy-update-ready', e => setUpdateReady(() => (e as CustomEvent).detail as () => void));
    on(window, 'zy-tts-issue', e => setTtsIssue((e as CustomEvent).detail as string));
    on(document, 'visibilitychange', () => { if (document.visibilityState !== 'visible') return; const c = clockRef.current, n = S.checkClock(c, Date.now()); if (n.locked !== c.locked || n.maxSeen !== c.maxSeen) saveClock(n); });
    try { history.pushState({ zy: 1 }, ''); } catch { /* */ }
    let exitT = 0; const exitTick = () => { clearTimeout(exitT); exitT = window.setTimeout(() => { rt.exiting = false; }, 1500); };
    on(window, 'popstate', () => {
      logNav(screenRef.current.s, screenRef.current.s, 'popstate');
      if (rt.exiting) { exitTick(); history.back(); return; }
      if (backRef.current()) { try { history.pushState({ zy: 1 }, ''); } catch { /* */ } return; }
      if (confirm('要退出知识勇者吗？')) { rt.exiting = true; exitTick(); history.back(); } else try { history.pushState({ zy: 1 }, ''); } catch { /* */ }
    });
    const pending = getPendingUpdate(); if (pending) setUpdateReady(() => pending);
    onResize(); void navigator.storage?.persist?.().catch(() => {});
    return () => { offs.forEach(f => f()); clearTimeout(cancelDoneT.current); clearTimeout(exitT); };
  }, [clockRef, rt, saveClock, screenRef]);

  useEffect(() => {
    (async () => {
      const cause0 = launchCause(), nav = readNav();
      const swReload = (() => { try { const v = sessionStorage.getItem('zy-sw-reload'); sessionStorage.removeItem('zy-sw-reload'); return !!v; } catch { return false; } })();
      const beat0 = readLS<{ screen: string; at: number } | null>('zy.beat', null);
      const inParent = !['navigate', 'restore', 'tab'].includes(cause0.kind) && !!beat0 && ['parent', 'gate', 'gate-grade'].includes(beat0.screen) && Date.now() - beat0.at < 30 * 60e3;
      const mayRestore = !inParent && !!nav && Date.now() - nav.at < 2 * 3600e3 && nav.s !== 'profiles' && (swReload || (cause0.kind !== 'navigate' && Date.now() - nav.at < 30 * 60e3));
      const bootBankP = mayRestore && nav.grade ? ensureGrades([nav.grade]) : null;
      const [st, ps, fl, ck] = await Promise.all([S.loadSettings(), S.loadProfiles(), S.loadFlags(), S.loadClock()]);
      const ck2 = S.checkClock(ck, Date.now());
      let st2 = st, ps2 = ps;
      if (__DEV_NO_PIN__) {
        const { pinHash: _1, pinHint: _2, pinRec: _3, pinReset: _4, pinResetDoneAt: _5, ...ns } = st;
        st2 = ns; ps2 = ps.map(({ pinVault: _v, recHash: _r, ...x }) => x);
        void S.saveSettings(st2); void S.saveProfiles(ps2); writeLocal(null); void writeCache(null); void writeRec(null, setKV);
        for (const k of [PIN_MARK, ...LOCK_KEYS_ALL]) { try { localStorage.removeItem(k); } catch { /* */ } void setKV(k, undefined); }
      } else {
        if (!st.pinHash) { const v = await findVault(st, ps); if (v) { st2 = { ...st, pinHash: v.pinHash, pinHint: v.pinHint ?? st.pinHint, pinRec: v.recHash ?? st.pinRec }; void S.saveSettings(st2); } }
        if (!st2.pinRec) { const rh = await findRec(st2, ps, getKV); if (rh) { st2 = { ...st2, pinRec: rh }; void S.saveSettings(st2); } }
        if (st2.pinRec) void writeRec(st2.pinRec, setKV);
      }
      setSettingsState(st2); setProfilesState(ps2); setFlags(fl);
      if (!__DEV_NO_PIN__ && st2.pinHash) mirrorPin(vaultOf(st2));
      const rows = await Promise.all(ps2.map(async x => [x.id, await S.loadUsage(x.id), await S.loadSkills(x.id)] as const));
      if (ck2.staleReset) logErr('stale-clock', new Date(ck2.staleReset).toISOString());
      saveClock(ck2); setUsageAll(Object.fromEntries(rows.map(([id, u]) => [id, u]))); setAllSkills(Object.fromEntries(rows.map(([id, , s]) => [id, s])));
      markAlive(); if (cause0.kind !== 'navigate') console.info('[zy] 启动原因', cause0);
      const runs: Record<string, Interrupted> = {};
      for (const x of ps2) {
        const r = readRun(x.id), endAt = readLS<{ at: number } | null>('zy.lastEnd:' + x.id, null)?.at ?? 0;
        if (r && r.at <= endAt) { writeRun(x.id, null); continue; }
        if (r && Date.now() - r.at < 12 * 3600e3) runs[x.id] = { levelId: r.levelId, name: r.name, pid: x.id, upd: r.bv !== BAL_VER, n: r.n, cause: cause0.kind };
        else if (r) writeRun(x.id, null);
      }
      setInterruptedAll(runs);
      const r0 = Object.values(runs)[0];
      if (r0) setExitNote(`有一关没有打完就离开了：${CAUSE_TEXT[r0.cause ?? 'navigate']}。点自己的头像进入地图可以看到详情。`);
      if (inParent) setExitNote(parentReloadNote(cause0.kind));
      const pp = nav && ps2.find(x => x.id === nav.pid);
      const restore = mayRestore && nav && pp ? { nav, pp } : null;
      const g0 = rt.userGen;
      if (restore) {
        rt.restoring = true;
        try {
          const g = restore.nav.grade && (__DEV_NO_PIN__ || !needsGate(restore.pp.grade, restore.nav.grade)) ? restore.nav.grade : restore.pp.grade;
          await Promise.all([bootBankP, ensureGrades([g]), latest.current.pickProfile(restore.pp, true, 'restore')]);
          if (rt.userGen === g0 && ['map', 'battle', 'result', 'char', 'wrongbook', 'review', 'review-done', 'grade', 'stage'].includes(restore.nav.s)) latest.current.enterGrade(g, g === restore.pp.grade, restore.pp);
        } catch (e) { console.warn('[zy] 恢复位置失败', e); }
        rt.restoring = false;
      }
      if (screenRef.current.s === 'loading') setScreen({ s: 'profiles' }, 'startup');
      setBooted(true);
    })();
  }, [ensureGrades, mirrorPin, rt, saveClock, screenRef, setProfilesState, setScreen, setSettingsState, setUsageAll]);

  const interrupted = pid ? interruptedAll[pid] ?? null : null;
  const clearInterrupted = () => { if (pid) setInterruptedAll(m => { const n = { ...m }; delete n[pid]; return n; }); };
  const p0 = useMemo(() => profiles.find(x => x.id === pid), [profiles, pid]);
  const viewGrade = viewGradeOf && p0 && viewGradeOf.pid === p0.id ? viewGradeOf.g : undefined;
  const setViewGrade = useCallback((g: GradeKey | undefined, id = pidRef.current) => setViewGradeOf(g && id ? { pid: id, g } : undefined), [pidRef]);
  const vg = p0 ? viewGrade ?? p0.grade : undefined;
  const resolvedCharId = useMemo(() => {
    if (!vg || !p0) return undefined;
    const vChars = allowedChars(vg);
    return [p0.charIds?.[bandConfig(vg).chars], p0.charIds?.pups, p0.charId].map(resolvePlayableChar).find((ch): ch is Character => !!ch && vChars.some(x => x.id === ch.id))?.id;
  }, [vg, p0]);
  const p = useMemo(() => p0 && vg ? { ...p0, homeGrade: p0.grade, grade: vg, volumes: vg === p0.grade ? p0.volumes : null, charId: resolvedCharId } : p0, [p0, vg, resolvedCharId]);
  const cfg = p ? bandConfig(p.grade) : null, char = p && cfg ? resolvePlayableChar(p.charId) : undefined, today = dayStr();
  setKinderSpeech(cfg?.band === 'K');

  const allGradeQs = useMemo(() => bank && p ? questionsOfGrade(bank, p.grade) : [], [bank, p?.grade]); // eslint-disable-line react-hooks/exhaustive-deps
  const gradeQs = useMemo(() => playable(allGradeQs, settings.includePending), [allGradeQs, settings.includePending]);
  const chapters = useMemo(() => {
    const ch = buildChapters(gradeQs, p?.volumes ?? null, allGradeQs);
    if (p?.grade !== TERM_GRADE) return ch;
    const tk = new Map(allGradeQs.filter(q => q.term).map(q => [q.key, q.term!]));
    return tk.size ? withSemesters(ch, k => tk.get(k)) : ch;
  }, [gradeQs, p?.volumes, allGradeQs, p?.grade]);
  const kTermLevels = useMemo(() => termLevels(chapters, p?.grade ?? ''), [chapters, p?.grade]);
  const playableKeys = useMemo(() => new Set(gradeQs.map(q => q.key)), [gradeQs]);
  const wrongKeySet = useMemo(() => new Set(wrong.map(e => e.qkey)), [wrong]);

  useEffect(() => {
    if (screen.s === 'parent' || (screen.s === 'gate' && !screen.next)) void ensureAllBanks();
  }, [screen.s, screen.s === 'gate' ? screen.next : '', ensureAllBanks]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!profiles.length) return;
    for (const pp of profiles) {
      if (rt.compactedPids.has(pp.id) || !bank.builtin[pp.grade]) continue;
      rt.compactedPids.add(pp.id);
      void compactAnswers(pp.id, r => bank.byKey.get(r.questionId)?.subject ?? '其他');
    }
  }, [bank, profiles, rt]);
  useEffect(() => {
    if ((screen.s !== 'map' && screen.s !== 'battle') || !cfg) return;
    const warm = () => {
      if (!rt.fxLoaded) { rt.fxLoaded = true; void import('./fx/assets').then(m => m.loadFxManifests()); }
      if (cfg.battle === 'kinder') { void import('./ui/Battle'); void import('./ui/kFinale'); }
      else { void (cfg.battle === 'full' ? import('./ui/RoundBattle') : import('./ui/Battle')); void import('./Tex'); }
    };
    if (screen.s === 'battle') { warm(); return; }
    const t = window.setTimeout(warm, 500);
    return () => clearTimeout(t);
  }, [screen.s, cfg?.battle, rt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!p || rt.progressPid !== p.id) return;
    const pr = progressRef.current, nx = migrateStars(chapters.flatMap(c => c.levels), pr.stars);
    if (!nx) return;
    const upd = Object.fromEntries(Object.entries(nx).filter(([k, x]) => x > (pr.stars[k] ?? 0)));
    if (Object.keys(upd).length) saveProgress(p.id, { ...pr, stars: { ...pr.stars, ...upd } });
  }, [chapters, p?.id, progress.stars, rt, saveProgress]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const w = window as unknown as { __zyTest?: boolean; __zyLevels?: unknown };
    if (!(__TEST_HOOKS__ && w.__zyTest) || !bank) return;
    w.__zyLevels = chapters.map(c => ({ subject: c.subject, levels: c.levels.map(l => ({ id: l.id, kind: l.kind, name: l.name, qs: l.pool.map(k => { const q = bank.byKey.get(k); return { unit: q?.unit, question: q?.question }; }) })) }));
  }, [chapters, bank]);

  const remaining = useCallback((id: string) => {
    if (clock.locked) return 0;
    const pp = profiles.find(x => x.id === id); if (!pp) return Infinity;
    const r = remainingSec(S.effLimit(pp), usage[id] ?? {}, dayStr());
    const sp = __TEST_HOOKS__ ? Number((window as unknown as { __zyTestSpentSec?: number }).__zyTestSpentSec) || 0 : 0;
    return sp ? Math.max(0, r - sp) : r;
  }, [clock.locked, profiles, usage]);
  const myRemaining = pid ? remaining(pid) : Infinity;

  const profileGradesKey = profiles.map(x => x.grade).join();
  useEffect(() => {
    if (!profiles.length) return;
    const kinds: ('pup' | 'hs')[] = ['pup'], hasK = profiles.some(x => bandConfig(x.grade).band === 'K');
    const noBg = __TEST_HOOKS__ && !!(window as unknown as { __zyNoOfflineCache?: boolean }).__zyNoOfflineCache;
    const runBg = () => {
      const b = bankRef.current, needs = [...new Set(profilesRef.current.map(x => x.grade))].filter(g => b.builtin[g]).map(g => ({ grade: g, subjects: [...new Set(questionsOfGrade(b, g).map(q => q.subject))] }));
      void import('./fx/sheets').then(m => m.prefetchAll(undefined, kinds)).catch(() => {}).then(() => import('./offlineCache').then(m => m.cacheForOffline(needs))).catch(() => {});
    };
    const cacheVoiceForOffline = () => import('./offlineCache').then(m => m.cacheVoiceForOffline()).catch(() => {});
    const t = navigator.onLine ? setTimeout(() => { if (!noBg) runBg(); }, 8000) : undefined;
    const tv = navigator.onLine ? setTimeout(() => { if (hasK && !noBg) void cacheVoiceForOffline(); }, 3000) : undefined;
    const on = () => { if (!noBg) { runBg(); if (hasK) void cacheVoiceForOffline(); } }; window.addEventListener('online', on);
    return () => { clearTimeout(t); clearTimeout(tv); window.removeEventListener('online', on); };
  }, [profileGradesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const replay = !!p && (!p.tutorialDone || !!settings.tutorialReplay?.[p.id]), onlyCard3 = !!p && !replay && cfg?.battle === 'full' && !p.tutorialV036, needTutorial = replay || onlyCard3;
  const finishTutorial = () => {
    if (!p) return;
    patchProfile(p.id, x => ({ ...x, tutorialDone: true, ...(cfg?.battle === 'full' ? { tutorialV036: true } : {}) }));
    if (settings.tutorialReplay?.[p.id]) { const r = { ...settings.tutorialReplay }; delete r[p.id]; patchSettings({ tutorialReplay: r }); }
  };

  useEffect(() => {
    if (!pid || !Number.isFinite(myRemaining)) return;
    const k = pid + today;
    if (myRemaining > 0 && myRemaining <= 180 && rt.warned !== k) { rt.warned = k; setWarn3(true); }
    if (myRemaining <= 0) setWarn3(false);
  }, [myRemaining, pid, rt, today]);
  useEffect(() => {
    const activeKey = ANSWER_SCREENS.includes(screen.s) && !(screen.s === 'battle' && needTutorial) ? `${pid ?? ''}:${screen.s}:${'nonce' in screen ? screen.nonce : ''}` : '';
    if (!activeKey) rt.activeAns = ''; else if (myRemaining > 0) rt.activeAns = activeKey;
    if (ANSWER_SCREENS.includes(screen.s) && myRemaining <= 0 && (!activeKey || rt.activeAns !== activeKey)) { setTimeUpNote(true); rt.activeAns = ''; setScreen({ s: 'map' }, 'timeup'); }
  }, [screen, needTutorial, myRemaining <= 0, pid]); // eslint-disable-line react-hooks/exhaustive-deps

  const overTime = myRemaining <= 0 && ANSWER_SCREENS.includes(screen.s) && !(screen.s === 'battle' && needTutorial);
  useEffect(() => {
    if (overTime && cfg?.band === 'K') { speak(GRACE_VOICE, 'zh-CN', { prio: true }); setGraceCard(true); return afterVoiceThen(4000, 9000, () => setGraceCard(false)); }
    setGraceCard(false);
  }, [overTime, cfg?.band]);

  const limitBase = (id: string, u: Record<string, Usage> = usageRef.current) => {
    const pp = profilesRef.current.find(x => x.id === id), m = pp ? limitMinutes(S.effLimit(pp)) : 0;
    return pp && m ? m * 60 + effBonus(u[id]?.[dayStr()], m * 60) : Infinity;
  };
  useEffect(() => {
    const G0 = (__TEST_HOOKS__ && (window as unknown as { __zyGraceMs?: number }).__zyGraceMs) || GRACE_MS;
    const G = overTime && pid ? graceBudgetMs(usageRef.current[pid]?.[dayStr()]?.used ?? 0, limitBase(pid), G0) : G0;
    graceMs.current = overTime ? G : null;
    const s0 = Math.ceil(G / 1000); setGraceInit(s0); graceSub.current?.(s0);
    if (overTime && G <= 0) { graceMs.current = null; window.dispatchEvent(new Event(FORCE_END)); }
  }, [overTime]); // eslint-disable-line react-hooks/exhaustive-deps

  const playing = !!pid && !['parent', 'gate', 'gate-grade', 'profiles', 'loading'].includes(screen.s);
  useEffect(() => {
    if (!playing || !pid) return;
    let lastPerf = performance.now(), lastWall = Date.now(), acc = 0, graceDone = false;
    const commitUsage = (sec: number, inGrace: boolean) => {
      if (sec <= 0) return;
      const d = dayStr(), cur = usageRef.current, base = limitBase(pid, cur);
      const add = clampUsageAdd(cur[pid]?.[d]?.used ?? 0, sec, base, inGrace);
      if (add) setUsage(pid, addUsage(cur[pid] ?? {}, d, add, base));
    };
    const t = setInterval(() => {
      const nowP = performance.now(), nowW = Date.now(), prevWall = lastWall, dp = nowP - lastPerf, dw = nowW - lastWall;
      lastPerf = nowP; lastWall = nowW;
      if (!isActiveTab()) return;
      const c = clockRef.current;
      if (dw < -5 * 60e3 || dw < dp - 10 * 60e3 || nowW < c.maxSeen - 5 * 60e3) saveClock({ ...c, maxSeen: Math.max(c.maxSeen, prevWall), locked: true, lockedAt: c.lockedAt ?? nowW });
      else if (nowW > c.maxSeen + 30e3) saveClock({ ...c, maxSeen: nowW });
      const pausedNow = document.visibilityState !== 'visible' || Date.now() - rt.lastInput > IDLE_MS || !isActiveTab() || battlePaused() || rotateLock();
      if (graceMs.current !== null) { const g = tickGrace(graceMs.current, dp, pausedNow); graceMs.current = g.left; graceSub.current?.(Math.ceil(g.left / 1000)); if (g.fire) { graceMs.current = null; graceDone = true; window.dispatchEvent(new Event(FORCE_END)); } }
      if (pausedNow) return;
      acc += Math.min(dp, 2000);
      if (graceDone) { graceDone = false; const sec = Math.ceil(acc / 1000 - 1e-6); acc = 0; commitUsage(sec, true); return; }
      const base = limitBase(pid), near = Number.isFinite(base) && base - ((usageRef.current[pid]?.[dayStr()]?.used ?? 0) + acc / 1000) <= 6;
      if (acc >= 5000 || (near && acc >= 1000)) { const sec = Math.floor(acc / 1000); acc -= sec * 1000; commitUsage(sec, graceMs.current !== null); }
    }, 1000);
    return () => { clearInterval(t); commitUsage(Math.round(acc / 1000), graceMs.current !== null); };
  }, [playing, pid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (screen.s !== 'map' || !p0?.electNote || !chapters.length) return;
    setElectBar({ pid: p0.id, n: chapters.length }); patchProfile(p0.id, x => ({ ...x, electNote: undefined }));
  }, [screen.s, p0?.electNote, p0?.id, chapters.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const gradeVolSig = profiles.map(x => `${x.id}:${x.grade}:${x.volumes?.length ?? -1}:${x.volsKnown?.length ?? 0}`).join('|');
  useEffect(() => {
    if (!profilesRef.current.length) return; let ch = false;
    const nx = profilesRef.current.map(x => {
      if (!bank.builtin[x.grade]) return x;
      const qs = questionsOfGrade(bank, x.grade), r = syncNewVolumes(x, [...new Set(qs.map(q => q.volume))]);
      if (!r) return x; ch = true;
      const labels = r.added.map(v => volLabel(v, [...new Set(qs.filter(q => q.volume === v).map(q => q.subject))]));
      const { volsKnown: _k, ...y } = x;
      return { ...y, volumes: r.volumes, ...(r.volsKnown ? { volsKnown: r.volsKnown } : {}), ...(labels.length ? { volNotice: [...(x.volNotice ?? []), ...labels] } : {}) };
    });
    if (ch) setProfiles(nx);
  }, [bank, gradeVolSig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!settings.pinReset) return;
    const cancel = () => { if (settingsRef.current.pinReset) { patchSettings({ pinReset: undefined }); setResetCancelled(true); } };
    const savePr = (r: NonNullable<Settings['pinReset']>, extra?: Partial<NonNullable<Settings['pinReset']>>) => patchSettings({ pinReset: { ...r, ready: pendingDue(r), ...extra } });
    if (clock.locked) return cancel();
    if (!rt.pendResumed) { rt.pendResumed = true; const pr = settingsRef.current.pinReset; if (pr) { const r0 = resumePending(pr, Date.now()); if (r0 === 'cancel') return cancel(); savePr(r0); } }
    let lp = performance.now(), lw = Date.now(), k = 0;
    const tick = () => {
      const pr = settingsRef.current.pinReset; if (!pr) return;
      const np = performance.now(), nw = Date.now(), r = tickPending(pr, np - lp, nw - lw, nw); lp = np; lw = nw;
      if (r === 'cancel' || clock.locked) return cancel();
      savePr(r, { effectiveAt: nw + pendingLeftMs(r) });
    };
    const net = async () => {
      if (!navigator.onLine || !isActiveTab()) return; let t = NaN;
      try { const r = await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' }); if (r.headers.get('x-zy-sw-cache')) return; t = Date.parse(r.headers.get('date') ?? ''); } catch { return; }
      let pr = settingsRef.current.pinReset; if (!pr || !Number.isFinite(t)) return;
      const m = readLS<{ requestedAt?: number; netReq?: number; netLast?: number } | null>('zy.pendNet', null);
      if (m?.requestedAt === pr.requestedAt) pr = { ...pr, netReq: pr.netReq ?? m.netReq, netLast: Math.max(pr.netLast ?? 0, m.netLast ?? 0) || undefined };
      const r = netCheck(pr, t, Date.now());
      if (r === 'cancel') { logErr('pend-net-skew', `网络时间 ${new Date(t).toISOString()} 本机 ${new Date().toISOString()}`); return cancel(); }
      writeLS('zy.pendNet', { requestedAt: r.requestedAt, netReq: r.netReq, netLast: r.netLast });
      savePr(r);
    };
    void net(); const id = setInterval(() => { tick(); if (++k % 10 === 0) void net(); }, 30e3); return () => clearInterval(id);
  }, [!!settings.pinReset, clock.locked, patchSettings, rt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (['gate', 'gate-grade', 'parent', 'loading'].includes(screen.s) || cancelBox) return;
    let last = performance.now();
    const t = setInterval(() => { const now = performance.now(), dt = now - last; last = now; if (document.visibilityState === 'visible' && isActiveTab() && !isRestoring()) void tickActiveLocks(dt, Date.now()); }, 2000);
    return () => clearInterval(t);
  }, [screen.s, cancelBox]);

  useEffect(() => {
    if (screen.s === 'loading') return;
    const lv = screen.s === 'battle' ? screen.level : undefined;
    writeNav(screen.s === 'profiles' || !pid ? null : { pid, grade: vg, s: screen.s, level: lv?.id, name: lv?.name, at: Date.now(), bv: BAL_VER });
    if (pid) { if (lv) { const old = readRun(pid); writeRun(pid, { levelId: lv.id, name: lv.name, at: Date.now(), bv: BAL_VER, n: old?.levelId === lv.id ? old.n : 0 }); } else writeRun(pid, null); }
  }, [screen, pid, vg]);

  useEffect(() => {
    if (!updateReady || !SAFE_RELOAD.includes(screen.s) || rt.restoring) return;
    let t = 0;
    const attempt = () => {
      const sc = screenRef.current.s; if (!SAFE_RELOAD.includes(sc) || rt.restoring) return;
      const ae = document.activeElement;
      const blocked = (pid && readRun(pid) && sc !== 'profiles') || document.querySelector('[data-testid=interrupted]') || (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) || document.querySelector('.modal, [role=dialog]') || Date.now() - rt.lastInput < 5000;
      if (blocked) { t = window.setTimeout(attempt, 3000); return; }
      try { sessionStorage.setItem('zy-sw-reload', '1'); } catch { /* */ } logNav(sc, 'reload', 'sw-update'); (updateReady as (sc?: string) => void)(sc);
    };
    t = window.setTimeout(attempt, 2000); return () => clearTimeout(t);
  }, [updateReady, screen.s, pid, rt, screenRef]);

  const flushMastered = useCallback(() => {
    if (!rt.mastered || !p) return;
    const add = rt.mastered; rt.mastered = 0;
    saveProgress(p.id, { ...progressRef.current, masteredStars: progressRef.current.masteredStars + add });
  }, [p, progressRef, rt, saveProgress]);
  const goHome = useCallback(() => { setPid(undefined); setViewGrade(undefined); setScreen({ s: 'profiles' }); }, [setPid, setScreen, setViewGrade]);

  useEffect(() => {
    if (!booted) return;
    if (['stage', 'grade', 'gate-grade', 'map', 'char', 'battle', 'result', 'wrongbook', 'review', 'review-done'].includes(screen.s) && !profiles.some(x => x.id === pid)) {
      logErr('blank', `screen=${screen.s} 但当前孩子 ${pid ?? '无'} 不存在`); setExitNote('刚才的页面找不到当前孩子的档案，已回到首页（已记录）。'); setScreen({ s: 'profiles' }, 'no-profile'); return;
    }
    const t = window.setTimeout(() => { const root = document.getElementById('root'); if (root && !root.textContent?.trim() && !root.querySelector('img,svg,canvas,button')) { logErr('blank-render', screenRef.current.s); setExitNote('刚才的页面没有显示出来，已回到首页（已记录）。'); goHome(); } }, 600);
    return () => clearTimeout(t);
  }, [booted, screen, pid, profiles, goHome, screenRef, setScreen]);

  backRef.current = () => {
    const sc = screen;
    if (sc.s === 'battle') return window.dispatchEvent(new Event('zy-back-pause')), true;
    if (sc.s === 'review') return flushMastered(), setScreen({ s: 'wrongbook' }), true;
    if (sc.s === 'map' || sc.s === 'gate' || sc.s === 'parent') return goHome(), true;
    if (sc.s === 'gate-grade') return setScreen({ s: 'grade', stage: stageOf(sc.g) }), true;
    if (sc.s === 'char') return p?.charId ? setScreen({ s: 'map' }) : goHome(), true;
    if (sc.s === 'profiles') return sc.adding ? (setScreen({ s: 'profiles' }), true) : false;
    return setScreen({ s: 'map' }), true;
  };

  const latest = useRef({ pickProfile: (..._: Parameters<typeof pickProfile>) => Promise.resolve(), enterGrade: (..._: Parameters<typeof enterGrade>) => {} });
  latest.current = { pickProfile, enterGrade };

  async function pickProfile(pp: Profile, viaPin = false, why: 'user' | 'restore' = 'user') {
    if (why === 'user' && !booted) return;
    const gen = ++rt.pickGen, ug = rt.userGen, st = settingsRef.current, ps = profilesRef.current;
    const stale = () => rt.pickGen !== gen || (why === 'restore' && rt.userGen !== ug);
    const lp = readLS<{ pid: string } | null>('zy.lastPlayer', null), prevPid = lastPid ?? (typeof lp?.pid === 'string' ? lp.pid : undefined);
    if (!__DEV_NO_PIN__ && !viaPin && st.pinHash && !st.switchNoPin && ps.length > 1 && rt.addedPid !== pp.id) { setScreen({ s: 'gate', next: 'pick', pick: pp.id }); return; }
    if (!__DEV_NO_PIN__ && why === 'user' && !viaPin && !st.pinHash && !st.pinNudged && ps.length > 1 && prevPid && prevPid !== pp.id) { setPinNudge(pp); return; }
    rt.addedPid = undefined;
    const [pr, sk, wr, ans] = await Promise.all([S.loadProgress(pp.id), S.loadSkills(pp.id), wrongOf(pp.id), answersOf(pp.id), ensureGrades([pp.grade])]);
    if (stale()) { logNav(screenRef.current.s, screenRef.current.s, `pickProfile(${pp.name}) 作废：有更新的导航`); return; }
    writeLS('zy.lastPlayer', { pid: pp.id, day: today });
    setPid(pp.id); setViewGrade(undefined); setLastPid(pp.id); setChapterIdx(0);
    rt.progressPid = pp.id; setProgress(pr); setSkills(sk); setWrong(wr);
    const cutoff = Date.now() - 3 * 86400e3;
    setRecentRight(new Set(ans.filter(a => a.correct && a.at > cutoff).map(a => a.questionId)));
    setSeenKeys(new Set(ans.map(a => a.questionId)));
    if (why === 'user') { enterGrade(pp.grade, true, pp); return; }
    setViewGrade(undefined);
  }

  function enterGrade(g: GradeKey, gateOk = false, prof?: Profile) {
    const curP = prof ?? profilesRef.current.find(x => x.id === pidRef.current), st = settingsRef.current;
    if (!curP) return;
    if (!prof && g === (viewGrade ?? curP.grade) && screenRef.current.s === 'grade') return setScreen({ s: 'map' });
    if (!__DEV_NO_PIN__ && ((needsGate(curP.grade, g) && !gateOk) || (!gateOk && !prof && (viewGrade ?? curP.grade) !== g && st.pinHash && !st.switchNoPin))) return setScreen({ s: 'gate-grade', g });
    setViewGrade(g, curP.id); setChapterIdx(0); void ensureGrades([g]);
    patchProfile(curP.id, x => ({ ...x, lastGrade: g }));
    try { localStorage.setItem('zy-lastGrade-' + curP.id, g); } catch { /* */ }
    const ch = allowedChars(g), has = [curP.charIds?.[bandConfig(g).chars], curP.charIds?.pups, curP.charId].map(resolvePlayableChar).some(c => c && ch.some(x => x.id === c.id));
    setScreen(has ? { s: 'map' } : { s: 'char' });
  }

  function onAnswer(q: Question, correct: boolean, ans: string, isReview = false) {
    if (!p || !cfg) return;
    const r = readRun(p.id); if (r) writeRun(p.id, { ...r, n: r.n + 1 });
    recordAnswer({ profileId: p.id, questionId: q.key, correct, at: Date.now(), subject: q.subject });
    setSeenKeys(s => s.has(q.key) ? s : new Set(s).add(q.key));
    rt.lastAns = { pid: p.id, q };
    if (!isReview) { const nx = setSkills({ ...skillsRef.current, [q.subject]: updateSkill(skillsRef.current[q.subject], correct, cfg) }); S.saveSkills(p.id, nx); setAllSkills(a => ({ ...a, [p.id]: nx })); }
    const id = `${p.id}|${q.key}`, list0 = wrongRef.current, prev = list0.find(e => e.id === id);
    if (!correct) { const e = onWrong(prev, { profileId: p.id, qkey: q.key, subject: q.subject, rev: qRev(q) }, ans); putWrong(e); setWrong([...list0.filter(x => x.id !== id), e]); }
    else if (prev && (isReview || isDue(prev))) {
      const nx = onReviewRight(prev);
      if (!nx) { delWrong(id); rt.mastered++; setWrong(list0.filter(x => x.id !== id)); }
      else { putWrong(nx); setWrong(list0.map(x => x.id === id ? nx : x)); }
    }
    if (correct) saveProgress(p.id, { ...progressRef.current, xp: progressRef.current.xp + 5 * q.difficulty });
  }

  useEffect(() => { if (!pendingStart || !char || screen.s !== 'map') return; const l = pendingStart; setPendingStart(null); startLevel(l); }, [pendingStart, char, screen.s]); // eslint-disable-line react-hooks/exhaustive-deps

  function startLevel(level: Level) {
    if (!p || !cfg || myRemaining <= 0) return;
    if (!char) return setScreen({ s: 'char', then: level });
    if (level.redirect) { const t = chapters.flatMap(c => c.levels).find(l => l.id === level.redirect); if (t) return startLevel(t); }
    const w = window as unknown as { __zyTest?: boolean; __zyForceQ?: string };
    const forceQ = __TEST_HOOKS__ && w.__zyTest && w.__zyForceQ ? [...bank!.byKey.values()].find(q => q.id === w.__zyForceQ) : undefined;
    if (level.term) {
      const lit0 = termResume(progress.termLit?.[level.id], cfg.questions.normal);
      const qs = termQuestions(chapters, level.term, progress.stars, bank!.byKey, q => playableKeys.has(q.key) && !isMultiSel(q) && !isBossOnly(q), cfg.questions.normal - lit0);
      if (forceQ) qs.unshift(forceQ);
      if (!qs.length) return;
      rt.mastered = 0; clearInterrupted();
      setScreen({ s: 'battle', level, qs, extra: [], prior: [], review: [], reserve: [], adj: [], prevStem: undefined, nonce: Date.now(), termLit0: lit0 }); return;
    }
    const chapter = chapters.find(c => c.subject === level.chapter)!, prevQ = rt.lastAns?.pid === p.id ? rt.lastAns.q : undefined;
    const pay = buildBattlePayload({ cfg, chapter, level, byKey: bank!.byKey, playableKeys, seen: seenKeys, wrong, recentRight, target: skills[level.chapter]?.level ?? 2, prevQ, forceQ });
    rt.mastered = 0; clearInterrupted();
    setScreen({ s: 'battle', level, qs: pay.qs, extra: pay.extra, prior: pay.prior, review: pay.review, reserve: pay.reserve, adj: pay.adj, prevStem: pay.prevStem, nonce: Date.now() });
  }

  function endLevel(level: Level, r: BattleResult) {
    if (!p) return;
    const pr = progressRef.current, played = pr.plays[level.id]?.day === today ? pr.plays[level.id].count : 0;
    if (!r.kinder && r.correct === 0 && r.win) r = { ...r, win: false };
    if (myRemaining <= 0 && !r.win && !r.quit) r = { ...r, timeUp: r.timeUp || r.correct === 0 };
    if (r.retreat && !retreatCleared(r)) r = { ...r, win: false };
    const stars = levelStars(r), prevBest = starOf(level, pr.stars), gain = played >= 2 && prevBest > 0 ? 0 : stars, mastered = rt.mastered;
    rt.mastered = 0;
    const pr1 = level.term && r.win ? clearTermLit(pr, level.term) : pr;
    const nx = { ...pr1, stars: { ...pr.stars, ...Object.fromEntries([level.id, ...(level.parts ?? [])].map(id => [id, Math.max(pr.stars[id] ?? 0, gain)])) }, masteredStars: pr.masteredStars + mastered, plays: { ...pr.plays, [level.id]: { day: today, count: played + 1 } } };
    writeRun(p.id, null); writeNav({ pid: p.id, grade: vg, s: 'map', at: Date.now(), bv: BAL_VER }); writeLS('zy.lastEnd:' + p.id, { levelId: level.id, at: Date.now() });
    saveProgress(p.id, nx);
    setScreen({ s: 'result', level, r, stars, mastered, best: Math.max(pr.stars[level.id] ?? 0, gain), prevBest, capped: gain === 0 && stars > 0, playN: played + 1 });
  }

  function unlockClock(reset: boolean) {
    saveClock({ maxSeen: Date.now(), locked: false });
    if (reset) { const td = dayStr(); for (const [id, u] of Object.entries(usageRef.current)) if (u[td]) setUsage(id, { ...u, [td]: { used: 0, bonus: 0 } }); }
    logNav('parent', 'parent', reset ? 'reset-timing' : 'unlock-clock');
  }
  const nextLevelOf = (level: Level) => { if (level.term) return undefined; const ch = chapters.find(c => c.subject === level.chapter), i = ch?.levels.findIndex(l => l.id === level.id) ?? -1; return ch && i >= 0 ? ch.levels[i + 1] : undefined; };
  const flagQ = (q: Question) => { const nf = { ...flags, [q.key]: (flags[q.key] ?? 0) + 1 }; setFlags(nf); S.saveFlags(nf); };
  const startReview = (keys: string[]) => { if (myRemaining <= 0) { setTimeUpNote(true); return; } const run = () => { const qs = keys.map(k => bankRef.current.byKey.get(k)).filter((q): q is Question => !!q); if (qs.length) { rt.mastered = 0; setScreen({ s: 'review', qs, nonce: Date.now() }); } }; const gs = gradesOfKeys(keys); if (gs.some(g => !bankRef.current.builtin[g])) void ensureGrades(gs).then(run); else run(); };
  const labQsOf = useCallback((g: GradeKey) => questionsOfGrade(bank, g), [bank]);

  const gateCommon = {
    allHints: profiles.map(x => x.pinVault?.pinHint?.a).filter((a): a is string => !!a), settings, hasProgress: profiles.length > 0,
    onRecConfirmed: () => patchSettings({ recConfirmed: true }),
    onSetPin: (h: Settings['pinHash'], hint?: Settings['pinHint'], rec?: string) => { const cur = settingsRef.current, done = cur.pinReset ? { pinReset: undefined, pinResetDoneAt: Date.now() } : {}; if (h) patchSettings({ pinHash: h, pinHint: hint ?? cur.pinHint, pinRec: rec ?? cur.pinRec, ...(rec ? { recConfirmed: false, ...done } : {}) }); else clearPin(done); },
    onRestorePin: (h: Settings['pinHash'], hint?: Settings['pinHint'], rec?: string) => patchSettings({ pinHash: h, pinHint: hint ?? settingsRef.current.pinHint, pinRec: rec ?? settingsRef.current.pinRec }),
    onRequestReset: () => { setResetNoticeSeen(true); patchSettings({ pinReset: newPending(Date.now()) }); },
  };
  const battleCommon = screen.s === 'battle' && cfg && char ? {
    cfg, c: char, kind: screen.level.kind, unit: screen.level.unit, questions: screen.qs, review: screen.review, extra: screen.extra,
    onAnswer: (q: Question, ok: boolean, a: string) => onAnswer(q, ok, a), onEnd: (r: BattleResult) => endLevel(screen.level, r), onQuit: () => setScreen({ s: 'map' }, 'quit'),
  } : null;
  const prHrs = settings.pinReset ? Math.min(72, Math.floor(pendingWaitedMs(settings.pinReset) / 3600e3)) : 0;
  const prDays = settings.pinReset ? Math.min(PEND_DAYS, pendingDays(settings.pinReset)) : 0;
  const theme = cfg && !['profiles', 'gate', 'parent', 'loading'].includes(screen.s) ? 'theme-' + cfg.theme : '';

  return (
    <div className={`app ${theme}`} onPointerDown={e => unlockAudio(e.nativeEvent)}>
      {!tabActive && <div className="tab-inactive" data-testid="tab-inactive"><div className="p-card wide-panel"><h2>已在别处打开</h2><p>知识勇者在这台设备的另一个标签页 / 窗口里打开了。为了不把数据弄乱，这里先停下。</p><button className="btn big-sq" data-testid="tab-takeover" onClick={() => { claimTab(); logReload('tab-takeover', screenRef.current.s); location.reload(); }}>在这里继续</button></div></div>}
      {portrait && !tipGone && !(phonePortrait && (screen.s === 'battle' || screen.s === 'review')) && <div className="portrait-tip" data-testid="portrait-tip" aria-hidden onAnimationEnd={() => setTipGone(true)}>横过来玩更舒服哦 ↻</div>}
      <SysBars items={[
        [clock.locked && ['profiles', 'map'].includes(screen.s), 'warn-bar inflow', 'clock-lock', <>⏰ 平板时间好像被调过了，请爸爸妈妈确认一下 <button className="chip" onClick={openParent}>家长解锁</button></>],
        [exitNote && (screen.s === 'profiles' || (screen.s === 'map' && !interrupted)), 'warn-bar inflow', 'exit-note', `ℹ️ ${exitNote}（点此关闭）`, () => setExitNote(undefined)],
      ]} />
      {electBar && screen.s === 'map' && electBar.pid === pid && <div className="sys-bar ok-bar inflow" role="status" data-testid="elect-note" onClick={() => setElectBar(null)}>ℹ️ {electMapNote(electBar.n)}（点此关闭）</div>}
      {interrupted && screen.s === 'map' && interrupted.pid === pid && (
        <div className="sys-bar warn-bar inflow" data-testid="interrupted">
          上次玩「{interrupted.name}」没有打完：{CAUSE_TEXT[interrupted.cause ?? 'navigate'] ?? CAUSE_TEXT.navigate}。{interrupted.n ? `已答的 ${interrupted.n} 道题记进了学习记录和错题本，` : ''}这一关的星星没有算。点〔重新开始这一关〕＝马上从第 1 题重新打；点〔知道了〕＝关掉这条提示，留在地图。
          <button className="chip" data-testid="interrupted-again" onClick={() => { const l = [...chapters.flatMap(c => c.levels), ...kTermLevels].find(x => x.id === interrupted.levelId); clearInterrupted(); if (l) startLevel(l); }}>重新开始这一关</button>
          <button className="chip" onClick={clearInterrupted}>知道了</button>
        </div>
      )}
      {screen.s === 'loading' && <div className="center-screen"><h1 className="title">⚔️ 知识勇者</h1><p className="sub">正在加载题库… {loadPct}%</p></div>}
      {overTime && <GraceBar kinder={cfg?.band === 'K'} initial={graceInit} subRef={graceSub} />}
      {overTime && cfg?.band === 'K' && graceCard && <div className="grace-pop" data-testid="grace-pop" aria-hidden><div className="gp-card"><div className="gp-pup">{char && <img src={char.img} alt="" draggable={false} />}<span className="gp-yawn">🥱</span></div><div className="gp-clock">⏰</div><div className="gp-bed">🛏️</div></div></div>}
      {ttsIssue && <div className="sys-bar warn-bar inflow tts-bar" data-testid="tts-issue" role="status" onClick={() => setTtsIssue(null)}>🔇 {ttsIssue === 'blocked' ? '点一下屏幕就能听到朗读' : ttsIssue === 'missing' ? '这段录音还没下载好，联网后自动补全' : ttsIssue === 'novoice' ? '没有中文朗读语音（家长：系统设置 → 文字转语音）' : '这台平板暂时不能朗读（家长：系统设置 → 文字转语音）'} <span className="tts-x" aria-label="关闭">✕</span></div>}
      <div className="sys-stack sys-stack-top">
        <SysBars items={[
          [storageErr && screen.s === 'parent', 'yellow-bar', 'storage-error', `保存失败：平板存储空间可能不足，请导出备份（${storageErr}）。点此关闭`, () => setStorageErr(undefined)],
          [resetCancelled, 'warn-bar', 'pin-reset-cancelled', '⏰ 检测到平板时间被调过，正在进行的家长密码重设申请已自动取消。（点此关闭）', () => setResetCancelled(false)],
          [settings.pinReset && ['profiles', 'map', 'stage', 'grade', 'char', 'wrongbook', 'result', 'review-done', 'parent', 'gate'].includes(screen.s), 'warn-bar', 'pin-reset-pending', <>🔑 有人申请重设家长密码：{settings.pinReset?.ready ? '已到期（还要回答找回问题或输入恢复码）' : `已等 ${prHrs} 小时（满 72）· 已打开 ${prDays}/${PEND_DAYS} 天`}。<button className="chip" data-testid="pin-reset-cancel" onClick={() => setCancelBox(true)}>{CANCEL_BTN}</button></>],
          [warn3 && myRemaining > 0 && myRemaining <= 180, 'warn-bar', 'warn3', `⏳ 还有 ${Math.ceil(myRemaining / 60)} 分钟就到今天的游戏时间了，准备收尾吧（点此关闭）`, () => setWarn3(false)],
          [timeUpNote && screen.s === 'map', 'warn-bar', 'timeup-note', <>⏰ 今天的时间用完啦，不能再答题了。<br />明天 0:00 重新计时。<br />（家长可在设置里加时间）</>, () => setTimeUpNote(false)],
        ]} />
      </div>
      <div className="sys-stack sys-stack-bottom">
        {updateReady && ['profiles', 'map'].includes(screen.s) && <button className="sys-bar" data-testid="update-ready" onClick={() => updateReady()}>✨ 有新版本，点这里更新（不会丢进度）</button>}
        {cancelDone && <div className="sys-bar ok-bar" role="status" data-testid="reset-cancel-done" onClick={() => setCancelDone(false)}>✅ 已取消申请：家长密码没有变，还是原来的。（点此关闭）</div>}
      </div>
      {settings.pinReset && !resetNoticeSeen && screen.s !== 'loading' && (
        <div className="fullscreen-notice" data-testid="pin-reset-notice-full" role="dialog"><div className="fs-card">
          <h1>有人申请重设家长密码</h1><ResetWhy testid="reset-rules" />
          <p data-testid="pin-reset-days">已申请 {Math.max(0, Math.floor((Date.now() - settings.pinReset.requestedAt) / 86400e3))} 天</p>
          {settings.pinReset.ready ? <p>已到期</p> : <p className="big-rule">已等 {prHrs} 小时（满 72 小时）<br />已打开 {prDays}/{PEND_DAYS} 天</p>}
          <p className="hint">到期后还要答对找回问题（或输入恢复码）才能设新密码。</p>
          <div className="row gap16"><button className="btn danger" data-testid="pin-reset-full-cancel" onClick={() => setCancelBox(true)}>{CANCEL_BTN}</button><button className="btn ghost" data-testid="pin-reset-full-ok" onClick={() => setResetNoticeSeen(true)}>知道了</button></div>
        </div></div>
      )}
      {settings.pinReset && cancelBox && <ResetCancelBox settings={settings} onBack={() => setCancelBox(false)} onCancelled={() => { patchSettings({ pinReset: undefined }); setResetNoticeSeen(true); setCancelBox(false); setCancelDone(true); clearTimeout(cancelDoneT.current); cancelDoneT.current = window.setTimeout(() => setCancelDone(false), 8000); }} />}
      {!warn3 && warnMini && myRemaining > 0 && myRemaining <= 180 && <div className="warn-mini" data-testid="warn3-mini" title="今天的游戏时间快到了">⏳ {Math.ceil(myRemaining / 60)} 分</div>}
      {pinNudge && (
        <div className="modal-back" data-testid="pin-nudge"><div className="modal">
          <h2>要不要设一个家长密码？</h2><p>现在换孩子档案不需要密码，孩子可以随意进别人的档案、改设置。设了密码后，换档案和进家长页都要输密码（家长页里可以关掉「换档案要密码」）。</p>
          <div className="row gap16">
            <button className="btn" data-testid="pin-nudge-set" onClick={() => { const pp = pinNudge; setPinNudge(null); patchSettings({ pinNudged: true }); setScreen({ s: 'gate', next: 'pick', pick: pp.id }); }}>设置密码</button>
            <button className="btn ghost" data-testid="pin-nudge-skip" onClick={() => { const pp = pinNudge; setPinNudge(null); patchSettings({ pinNudged: true }); void pickProfile(pp, true); }}>跳过</button>
          </div>
        </div></div>
      )}

      {screen.s === 'profiles' && (
        <ProfileSelect profiles={profiles} remaining={Object.fromEntries(profiles.map(x => [x.id, remaining(x.id)]))} bonus={Object.fromEntries(profiles.map(x => [x.id, bonusShown(usage[x.id], today)]))} bonusCancelled={Object.fromEntries(profiles.map(x => [x.id, bonusCancelledShown(usage[x.id]?.[today])]))}
          onPick={pickProfile} onParent={openParent} canAdd={profiles.length < DESIGN.maxProfiles} adding={!!screen.adding}
          onAddRequest={() => setScreen(__DEV_NO_PIN__ ? { s: 'profiles', adding: true } : { s: 'gate', next: 'add' })} onAddClose={() => setScreen({ s: 'profiles' })}
          onAdd={np => { setProfiles(ps => [...ps, np]); setLastPid(np.id); rt.addedPid = np.id; writeLS('zy.lastPlayer', { pid: np.id, day: today }); setScreen({ s: 'profiles' }); }} />
      )}
      {screen.s === 'char' && cfg && p && (
        <CharSelect cfg={cfg} current={p.charId} subjects={chapters.map(c => c.subject)} onBack={() => p.charId ? setScreen({ s: 'map' }) : goHome()}
          onPick={c => { patchProfile(p.id, x => ({ ...x, charId: c.id, charIds: { ...x.charIds, [cfg.chars]: c.id, pups: c.id } })); const then = screen.then; setScreen({ s: 'map' }); if (then) setPendingStart(then); }} />
      )}
      {screen.s === 'map' && cfg && p && (bankLoading && !bank.builtin[p.grade] ? <div className="center-screen"><p className="sub">正在加载题库…</p></div> : (
        <MapScreen p={p} cfg={cfg} chapters={chapters} termLevels={kTermLevels} progress={progress} wrong={wrong} remaining={myRemaining} bonus={pid ? bonusShown(usage[pid], today) : 0} bonusCancelled={pid ? bonusCancelledShown(usage[pid]?.[today]) : false}
          c={char} chapterIdx={chapterIdx} setChapterIdx={setChapterIdx} onLevel={startLevel} onBack={goHome} onSwitchGrade={() => setScreen({ s: 'grade', stage: stageOf(p.grade) })}
          onWrongBook={() => { const gs = gradesOfKeys(wrong.map(e => e.qkey)); if (gs.length) void ensureGrades(gs); setScreen({ s: 'wrongbook' }); }} onChar={() => setScreen({ s: 'char' })} onReview={() => startReview(wrong.filter(e => isDue(e)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 10).map(e => e.qkey))} />
      ))}
      {screen.s === 'result' && cfg && char && (
        <ResultScreen kind={screen.level.kind} kTerm={screen.r.term} kMon={screen.r.kMon} endReason={screen.r.endReason} chalHint={chalCostStar(screen.r)} exhausted={!!screen.r.exhausted} prevBest={screen.prevBest} capped={screen.capped} playN={screen.playN} half={screen.r.half}
          cfg={cfg} c={char} win={screen.r.win} stars={screen.stars} best={screen.best} correct={screen.r.correct} total={screen.r.total} kinder={screen.r.kinder} retreat={screen.r.retreat} quit={screen.r.quit} turns={screen.r.turns}
          newlyMastered={screen.mastered} timeUp={myRemaining <= 0} forcedTimeUp={!!screen.r.timeUp} onAgain={() => startLevel(screen.level)} onMap={() => setScreen({ s: 'map' })}
          onNext={screen.r.win && !screen.r.timeUp && nextLevelOf(screen.level) ? () => startLevel(nextLevelOf(screen.level)!) : undefined} />
      )}
      {screen.s === 'wrongbook' && <WrongBookScreen wrong={wrong} byKey={bank.byKey} onBack={() => setScreen({ s: 'map' })} onReview={startReview} timeUp={myRemaining <= 0} />}
      {screen.s === 'review' && <ReviewSession key={screen.nonce} questions={screen.qs} onAnswer={(q, ok, a) => onAnswer(q, ok, a, true)} onDone={(right, total) => { flushMastered(); setScreen({ s: 'review-done', right, total }); }} />}
      {screen.s === 'review-done' && <div className="center-screen"><div className="big-emoji xl">📕</div><h1>复习完成</h1><p className="sub" data-testid="review-stats">答对 {screen.right} / {screen.total} 题</p><div className="row gap24"><button className="btn ghost" onClick={() => setScreen({ s: 'wrongbook' })}>看错题本</button><button className="btn" onClick={() => setScreen({ s: 'map' })}>回地图</button></div></div>}

      <Suspense fallback={<div className="center-screen"><p className="sub">正在加载…</p></div>}>
        {screen.s === 'gate' && <ParentGate {...gateCommon} purpose={screen.next === 'add' ? '添加孩子需要家长确认' : undefined} onOk={() => { if (screen.next === 'pick') { const pp = profiles.find(x => x.id === screen.pick); if (pp) { void pickProfile(pp, true); return; } } setScreen(screen.next === 'add' ? { s: 'profiles', adding: true } : { s: 'parent' }); }} onCancel={() => { setPid(undefined); setScreen({ s: 'profiles' }); }} />}
        {screen.s === 'parent' && (!allBanksDone ? <div className="center-screen"><p className="sub" data-testid="bank-loading">正在加载全部年级题库… {loadPct}%</p></div> : <ParentSettings currentPid={lastPid} settings={settings} setSettings={setSettings} profiles={profiles} setProfiles={setProfiles} bank={bank} reloadBank={reloadBank} usage={usage} setUsage={setUsage} skills={allSkills} flags={flags} clockLocked={clock.locked} unlockClock={() => unlockClock(false)} resetTiming={() => unlockClock(true)} remainingOf={remaining} onClose={() => { setPid(undefined); setScreen({ s: 'profiles' }); }} />)}
        {(screen.s === 'grade' || screen.s === 'stage') && p0 && <GradePick stage={screen.s === 'grade' ? screen.stage : stageOf(vg ?? p0.grade)} who={`${p0.avatar} ${p0.name} · ${GRADE_LABEL[p0.grade]}档案`} current={vg ?? p0.grade} profileGrade={p0.grade} needPin={!__DEV_NO_PIN__ && !!settings.pinHash} onBack={() => setScreen({ s: 'map' })} onPick={g => enterGrade(g)} />}
        {screen.s === 'gate-grade' && p0 && <ParentGate {...gateCommon} purpose={screen.g === p0.grade ? `切换年级需要家长确认（回到${GRADE_LABEL[p0.grade]}）` : `去${GRADE_LABEL[screen.g]}需要家长确认（${p0.name}的档案是${GRADE_LABEL[p0.grade]}）`} onOk={() => enterGrade(screen.g, true)} onCancel={() => setScreen({ s: 'grade', stage: stageOf(vg ?? p0.grade) })} />}
        {screen.s === 'battle' && cfg && char && p && needTutorial && (cfg.battle === 'kinder' ? <KinderTutorial c={char} onDone={finishTutorial} /> : <StdTutorial cfg={cfg} onDone={finishTutorial} onlyCard3={onlyCard3} />)}
        {screen.s === 'battle' && battleCommon && !needTutorial && (cfg!.battle === 'kinder'
          ? <KinderBattle key={screen.nonce} {...battleCommon} title={screen.level.name} demoReward={settings.kinderDemoReward ?? DESIGN.kinderDemoReward} term={screen.level.term} termLit0={screen.termLit0} onTermLit={(t: TermNo, lit: number) => { if (p) saveProgress(p.id, withTermLit(progressRef.current, t, lit)); }} />
          : cfg!.battle === 'full'
          ? <RoundBattle key={screen.nonce} {...battleCommon} title={screen.level.name} wrongHist={wrongKeySet} electives={p0?.electives} prevStem={screen.prevStem} seen={seenKeys} prior={screen.prior} reserve={screen.reserve} adj={screen.adj} wagerOn={settings.hsWager ?? true} lowGrade={p?.grade === '3' || p?.grade === '4'} tips={p0?.tips} onTip={k => { if (pid) patchProfile(pid, x => ({ ...x, tips: { ...x.tips, [k]: true } })); }} onFlag={flagQ} />
          : <StdBattle key={screen.nonce} {...battleCommon} title={screen.level.name} g1NoLimit={settings.g1NoLimit} onFlag={flagQ} />)}
      </Suspense>
      {phonePortrait && (screen.s === 'battle' || screen.s === 'review') && <RotateOverlay kinder={cfg?.band === 'K'} pic={char ? <Sprite c={char} /> : undefined} />}
      {BossLab && <Suspense fallback={null}><BossLab qsOf={labQsOf} onEnsureAll={ensureAllBanks} /></Suspense>}
    </div>
  );
}
