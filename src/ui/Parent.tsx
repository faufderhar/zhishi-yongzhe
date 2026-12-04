import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { backupVault } from '../game/backupPin';
import { ALL_SUBJECTS, ELECTIVE_FIRST, ELECTIVE_SECOND, electivesValid, isAllSubjects, needsElectives, electivesLabel, ELECT_UPGRADE_HINT, type Electives } from '../game/electives';
import { logReload } from '../swUpdate';
import { ReduceToggle } from './Battle';
import { prefetchAll } from '../fx/sheets';
import { offlineStatus, onOffline, voiceStatus, onVoiceStatus, cacheVoiceForOffline } from '../offlineCache';
import { BANK_VER, BANK_RELEASE, questionsOfGrade, type BankState, type SupRow } from '../bankStore';
import { VERSION_LABEL } from '../version';
import { useInstallPrompt, isStandalone, isIOS, IosSteps, promptInstall } from './Screens';
import { toggleVol as toggleVolS, toggleAllVols, volsValid, learnedCount } from '../game/volumes';
import { AVATARS, effLimit, MIN_LIMIT, newProfile, repairProfile, type Profile, type Settings } from '../state';
import { STAR_RULES_K, starRulesFor, STAR_NOTE } from '../game/levels';
import { K_NOSTAR_TEXT, K_AGAIN_TEXT, validPin, remainingSec, limitMinutes, addBonus, cancelBonus, bonusUsedSec, cancelPreview, bonusAllSpent, splitUsed, fmtMS, effBonus, SPENT_LINE, cancelLeftLine, fmtDur, type Usage, type DayUsage } from '../game/playtime';
import { Modal, PinPad, HoldButton, downloadFile, fmtMin, NameCount, NAME_MAX, pasteTooLong } from './common';
import { GRADE_LABEL, loadBank, countStatuses, isPlayableStatus, qRev, sameAsBuiltin, exportQuestion, type Bank, type GradeKey, type Question } from '../game/questions';
import { csvToQuestions, toCSV } from '../game/csv';
import { PROFILE_GRADES, bandConfig, bandOf } from '../game/grades';
import { dayStr, type WrongEntry } from '../game/wrongbook';
import { mergeAll, mergePreview, exportAll, importAll, putImported, clearImported, validateBackup, currentPin, backupSecretOk, checkPinSaved, getKVStrict, setKV, getKV, answersOf, wrongOf, rollupOf, rollupAdd, type AnswerRecord, type Rollup } from '../db';
import { logErr } from '../navLog';
import { sizeIssue, encodingIssue, countIssue, totalIssue, yieldFrame, IMPORT_MAX_BYTES, IMPORT_MAX_QUESTIONS, STEM_MAX } from '../game/importCheck';
import { isHiddenBy } from '../game/visibility';
import { ResetWhy, EMPTY_LOCK, fmtLock, lockFailMsg, useLockState, verifyWithLock, verifyCurrentPin, verifyRecCode, readBackupFile } from './ResetCancel';
import { DESIGN } from '../game/config';
import { noZhVoice } from '../tts';
import { nextLock24, LK_REC, makePinHash, verifyPin, loadLock, saveLock, nextLock, tickLock, lockLeft, LK_HINT, LK_PIN, LK_IMPORT, markPinSet, pinWasSet, HINT_QUESTIONS, hintQText, normAnswer, type LockState } from '../game/pin';
import { pendingDays, pendingWaitedMs, PEND_DAYS, newPending, hintCandidates, answerVariants, readLocal, readCache, makeRecoveryCode, normCode, fmtDay } from '../game/pinVault';
import type { Skills } from '../game/adaptive';
import { isRestoring } from '../runtimeFlags';
import { isActiveTab } from '../tabGuard';

declare const __BUILD__: string; declare const __BUILD_TIME__: string;
const NO_AUTO = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const;
const NO_AUTO_PW = { autoComplete: 'new-password', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const;
const DRAFT_KEY = 'zy-draft-profile', BACKUP_SAVED = 'zy-backup-saved', PIN_LOCK_TXT = (s: number) => `密码错误次数过多，请 ${s} 秒后再试`;
const KEEP_BASE = '今天已经玩了多久（按这台平板记的）、防改时间记录（游戏自己用来发现平板时间被往回调，家长不用管）';
type SetProps = { settings: Settings; setSettings: (s: Settings) => void };
const CSV_COLS = ['id', 'status', 'subject', 'grade', 'textbook', 'unit', 'volume', 'type', 'question', 'tts_text', 'A', 'B', 'C', 'D', 'E', 'F', 'answer', 'tolerance', 'explanation', 'difficulty', 'tag', 'time', 'source', 'template', 'visual'];
const HELP_ITEMS: ReactNode[] = [
  <><b>清除浏览器数据（历史记录、网站数据、缓存）会把孩子的进度、错题本和设置一起删掉</b>，家长密码也可能跟着丢。请定期在「备份/恢复」里导出备份文件。</>,
  '设置密码时给的 8 位恢复码请抄下或拍照保存：忘记密码时输入恢复码能马上重设（找回问题要等 72 小时）。可以在「🔑 密码」里重新生成恢复码（旧的作废）。',
  '忘记密码时：①有恢复码 → 马上重设（新密码和找回问题一起提交后，旧恢复码才作废并发新码）；②记得找回问题答案 → 只能提交 72 小时延时重设申请，到期后再答一次才能设新密码；③密码、找回问题、恢复码都忘了 → 在「备份/恢复」导入以前导出的备份，输入备份时的家长密码或那时的恢复码；④这些都没有 → 只能清除浏览器数据重新开始（进度会清掉）。',
  '旧的预设找回问题（小名 / 宠物 / 生日）孩子可能知道答案，已失效：家长页顶部会一直提示，点「现在更换」换个新问题；换之前忘记密码只能用恢复码或备份。',
  '找回问题、恢复码连续错 5 次会锁 24 小时；导入备份时输错备份密码 / 恢复码也计入同一个锁。24 小时锁定只按游戏开着的时间算；72 小时延时重设：联网时按网络时间计算（网络时间和平板时间差 10 分钟以上会取消申请）；不联网时，关掉游戏的时间只有在上一次打开满 5 分钟时才算，每次关闭最多算 12 小时；另外要在至少 3 个不同的日子打开过游戏、游戏开着的时间一共满 30 分钟才生效；时钟往回调会取消申请，调快平板时间无效，换时区不算回调。取消申请要输入家长密码或恢复码；取消框单独计数（连错 5 次只锁取消框 24 小时，不影响用恢复码重设）。',
  '恢复码显示后请再输入一遍确认已抄好（可以「稍后」）；没确认时家长页会提醒。「重新生成恢复码」要先输入现在的家长密码，旧码立即作废。',
  'iPad「添加到主屏幕」的 App 与 Safari 里的数据是分开的。',
];
const TIME_RULES = ['每天的上限在「孩子档案 → 编辑」里改。', '计时：选了孩子之后的游戏时间（地图、关卡、结算页、错题复习）。', '不计时：家长页、密码页、选孩子页。', '2 分钟没操作，或切到后台：暂停计时。', '关卡进行中时间到了：让孩子打完这一关。', '每天 0:00 重新计时。'];
const INSTALL_STEPS = ['电脑 Chrome / Edge：地址栏右侧的「安装」图标（⊕ 或小电脑），或菜单 ⋮ → 「投放、保存和分享」→「安装页面…」。', '安卓 Chrome：菜单 ⋮ → 「添加到主屏幕」/「安装应用」。', 'iPad / iPhone Safari：顶部「分享」⬆ → 「添加到主屏幕」。'];
const BANK_TOGGLES: { key: keyof Settings; label: string; def?: boolean; testid?: string }[] = [
  { key: 'includePending', label: '也出「待审核 / 需家长确认」的题（停用的题永远不出）', testid: 'toggle-pending' },
  { key: 'g1NoLimit', label: '1–2 年级不限时' }, { key: 'hsWager', label: '高一战斗开启「押注」开关', def: true, testid: 'hs-wager' },
  { key: 'lenientTime', label: '时限宽松（所有答题时限 ×1.5）', testid: 'lenient-time' },
  { key: 'kinderDemoReward', label: '小班看演示学会的题也给⭐（不算「自己答对」）', def: DESIGN.kinderDemoReward, testid: 'toggle-demo-reward' },
  { key: 'sfx', label: '音效', def: true }, { key: 'tts', label: '朗读', def: true },
];
const TABS: [Tab, string][] = [['profiles', '👪 孩子档案'], ['report', '📊 学习报告'], ['bank', '📚 题库'], ['time', '⏳ 时长'], ['backup', '💾 备份/恢复'], ['pin', '🔑 密码']];
const buildDate = () => { try { return new Date(__BUILD_TIME__).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { return ''; } };
const readDraft = (matchId?: string) => { try { const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null'); return d && (matchId ? d.id === matchId : typeof d.id === 'string') ? repairProfile(d) : null; } catch { return null; } };
const Txt = ({ className = 'name-input', ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...NO_AUTO} className={className} {...p} />;
const PwIn = ({ className = 'name-input', ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...NO_AUTO_PW} className={className} type="password" inputMode="numeric" {...p} />;
const PadBox = ({ cls = '', testid, children }: { cls?: string; testid?: string; children: ReactNode }) => <div className="center-screen"><div className={`pinpad ${cls}`.trim()} data-testid={testid}>{children}</div></div>;
const BackupFileBtn = ({ cls, btnId, fileId, onData, onErr }: { cls: string; btnId?: string; fileId?: string; onData: (d: any) => void; onErr: (m: string) => void }) => {
  const ref = useRef<HTMLInputElement>(null);
  return <><input ref={ref} type="file" accept=".json,application/json" hidden data-testid={fileId} onChange={async e => { await readBackupFile(e.target.files?.[0], onData, onErr); e.target.value = ''; }} />
    <button className={cls} data-testid={btnId} onClick={() => ref.current?.click()}>📂 从备份恢复</button></>;
};
function RestoreModal({ title, whenId, exportedAt, onClose, busy, err, errId, goId, goDisabled, onGo, boxId, extraBtn, afterErr, children }: {
  title: string; whenId: string; exportedAt: unknown; onClose: () => void; busy: boolean; err?: string; errId: string;
  goId: string; goDisabled: boolean; onGo: () => void; boxId?: string; extraBtn?: ReactNode; afterErr?: ReactNode; children: ReactNode;
}) {
  const inner = <><h2>{title}</h2><p data-testid={whenId}>备份时间：{fmtBackupTime(exportedAt)}</p>{children}{err && <p className="warn" data-testid={errId}>{err}</p>}{afterErr}
    <div className="row gap16"><button className="btn ghost" disabled={busy} onClick={onClose}>取消</button>{extraBtn}<button className="btn danger" data-testid={goId} disabled={goDisabled} onClick={onGo}>覆盖恢复</button></div></>;
  return <Modal onClose={onClose}>{boxId ? <div data-testid={boxId}>{inner}</div> : inner}</Modal>;
}
function HintAnswerFields({ q, setQ, a, setA, a1Id, confirm, mismatch, misId }: {
  q: string; setQ: (q: string) => void; a: string; setA: (a: string) => void; a1Id: string; confirm?: ReactNode; mismatch?: boolean; misId?: string;
}) {
  return <><HintQ q={q} setQ={setQ} /><Txt data-testid={a1Id} placeholder="答案" value={a} onChange={e => setA(e.target.value)} />{confirm}{mismatch && <p className="warn" data-testid={misId}>两次输入的答案不一样，请检查</p>}</>;
}
function useBusy() {
  const ref = useRef(false);
  return async (fn: () => Promise<void>) => { if (ref.current) return; ref.current = true; try { await fn(); } finally { ref.current = false; } };
}
async function verifyBackupKey(data: any, sec: string, setLk: (n: LockState) => void): Promise<string | null> {
  const r = await verifyWithLock(LK_IMPORT, true, setLk, () => backupSecretOk(data, sec));
  if (!r.locked && r.ok) return null;
  return r.locked || lockLeft(r.lock) > 0 ? '备份密码 / 恢复码连续错 5 次，已锁定 24 小时' : `备份时的家长密码 / 恢复码不对，还可以试 ${5 - r.lock.fails} 次`;
}
const finishReload = (snap: unknown, name: string, logKind: string, from: 'parent' | 'gate', reloading: { current: boolean }, setMsg: (s: string) => void, setErr?: (s: string) => void, txt = '已恢复，正在重新打开…') => {
  reloading.current = true; downloadFile(`${name}_${dayStr()}.json`, JSON.stringify(snap)); logReload(logKind, from);
  setTimeout(() => location.reload(), 800); setMsg(txt); setErr?.(txt);
};
export function OfflineReady() {
  const [s, setS] = useState(offlineStatus()); useEffect(() => onOffline(setS), []);
  const ready = !!s && s.total > 0 && s.done >= s.total && s.failed === 0;
  return <p className="hint" data-testid="offline-ready" data-ready={ready ? '1' : '0'}>
    {ready ? '✅ 离线就绪：怪物动画、技能特效和音效都已缓存' : s ? `⏳ 离线素材缓存中 ${s.done}/${s.total}${s.failed ? `（${s.failed} 个暂未下载，联网后自动重试）` : ''}` : '⏳ 联网时会在后台缓存离线素材'}
    <br /><details className="tech-info"><summary>技术信息</summary><b data-testid="version-label">版本 {VERSION_LABEL}</b><br /><span data-testid="build-info">题库 {BANK_RELEASE} · {BANK_VER} · 构建 {typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'} · {typeof __BUILD_TIME__ === 'string' ? buildDate() : ''}</span></details></p>;
}
export function VoiceOffline() {
  const [s, setS] = useState(voiceStatus()), [busy, setBusy] = useState(false); useEffect(() => onVoiceStatus(setS), []);
  const ready = !!s && s.total > 0 && s.done >= s.total && s.failed === 0;
  const state = !s ? 'none' : ready ? 'done' : s.state === 'running' || (s.done < s.total && !s.failed) ? 'running' : 'failed';
  const pct = s && s.total ? Math.floor(((s.ok ?? Math.max(0, s.done - s.failed)) / s.total) * 100) : 0;
  return <p className="hint" data-testid="voice-offline" data-ready={ready ? '1' : '0'} data-state={state}>
    {state === 'done' ? '✅ 小班录音已下载，断网也能听' : state === 'running' ? <>⏳ 小班录音正在下载…已下载 <span data-testid="voice-offline-pct">{pct}%</span>（请保持联网）</> : state === 'failed' ? <>⚠️ 小班录音还差一点没下载完（已下载 <span data-testid="voice-offline-pct">{pct}%</span>），联网后会自动补全</> : '小班录音：有小班档案时，联网后会自动下载'}
    {!ready && state !== 'running' && <> <button className="chip" data-testid="voice-offline-dl" disabled={busy} onClick={() => { setBusy(true); void cacheVoiceForOffline().catch(() => {}).finally(() => setBusy(false)); }}>{state === 'failed' ? '⟳ 现在重试' : '⬇ 现在下载（约 27MB）'}</button></>}</p>;
}
function PrefetchAnim() {
  const [p, setP] = useState(''), [busy, setBusy] = useState(false);
  return <button className="chip" data-testid="prefetch-anim" disabled={busy} onClick={() => { setBusy(true); setP('0%'); void prefetchAll((d, t) => setP(Math.round((t > 0 ? d / t : 0) * 100) + '%')).then(() => setP('已完成，可离线使用'), () => setP('下载失败，请联网重试')).finally(() => setBusy(false)); }}>⬇ 预下载战斗动画（约 2.5MB）{p && ' · ' + p}</button>;
}

/** 家长密码门（首次设置 / 验证 / 找回问题 / 恢复码 / 延时重设） */
export function ParentGate({ onRecConfirmed, allHints, settings, onSetPin, onOk, onCancel, purpose, onRestorePin, hasProgress, onRequestReset, initialMode }: {
  onRecConfirmed?: () => void; initialMode?: 'forgot' | 'rec'; allHints?: string[]; settings: Settings;
  onSetPin: (h: string, hint?: { q: string; a: string }, rec?: string) => void; onOk: () => void; onCancel: () => void;
  purpose?: string; onRestorePin?: (h: string, hint?: { q: string; a: string }, rec?: string) => void; hasProgress?: boolean; onRequestReset?: () => void;
}) {
  const [first, setFirst] = useState<string>(), [err, setErr] = useState<string>(), [rerr, setRerr] = useState<string>();
  const [lock, setLock] = useState<LockState>(EMPTY_LOCK), [hlock, setHlock] = useState<LockState>(EMPTY_LOCK), [rlock, setRlock] = useState<LockState>(EMPTY_LOCK);
  const [mode, setMode] = useState<'pin' | 'hint' | 'forgot' | 'lost' | 'code' | 'rec' | 'reset' | 'recset' | 'verify'>(initialMode === 'forgot' ? (settings.pinHint ? 'forgot' : settings.pinRec ? 'rec' : 'reset') : initialMode ?? 'pin');
  const [rc, setRc] = useState(''), [code, setCode] = useState(''), [pend, setPend] = useState<string>(), [hq, setHq] = useState(''), [ha, setHa] = useState(''), [ha2, setHa2] = useState('');
  const [np1, setNp1] = useState(''), [np2, setNp2] = useState(''), [resetting, setResetting] = useState(false), [selfErr, setSelfErr] = useState<string>();
  const vTry = useRef(0), saving = useRef(false), run = useBusy();
  const reloadLocks = () => { void loadLock().then(setLock); void loadLock(LK_HINT).then(setHlock); void loadLock(LK_REC).then(setRlock); };
  const clearPinLk = async () => { const z = nextLock(await loadLock(LK_PIN), true, Date.now()); setLock(z); await saveLock(z); };
  useEffect(() => {
    reloadLocks();
    void (!settings.pinHash && (async () => {
      let st: { pinHash?: string; pinHint?: { q: string; a: string }; pinRec?: string } | undefined;
      for (let i = 0; i < 3; i++) { try { st = await getKVStrict('settings'); break; } catch { await new Promise(r => setTimeout(r, 300)); if (i === 2) return; } }
      if (st?.pinHash) { onRestorePin?.(st.pinHash, st.pinHint, st.pinRec); return; }
      const bk = readLocal() ?? await readCache(); if (bk) { onRestorePin?.(bk.pinHash, bk.pinHint, bk.recHash); return; }
      if (hasProgress && !settings.pinResetDoneAt && await pinWasSet()) setMode('lost');
    })());
    const t = setInterval(() => { if (isRestoring()) reloadLocks(); }, 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(reloadLocks, [mode]);
  const locked = lockLeft(lock) > 0, hlocked = lockLeft(hlock) > 0, rlocked = lockLeft(rlock) > 0;
  const lockMsg = locked ? <LockLeft lk={lock} k={LK_PIN} onEnd={setLock} text={x => `密码错太多次了，请 ${fmtLock(x)}后再试${settings.pinHint && !hlocked ? '。可以等待，或用找回问题' : ''}`} /> : undefined;
  const hlockMsg = hlocked ? <LockLeft lk={hlock} k={LK_HINT} onEnd={setHlock} text={x => `找回问题连续答错 5 次，已锁定，请 ${fmtLock(x)}后再试`} /> : undefined;
  const rlockMsg = rlocked ? <LockLeft lk={rlock} k={LK_REC} onEnd={setRlock} text={x => `恢复码连续错 5 次，已锁定，请 ${fmtLock(x)}后再试`} /> : undefined;
  const checkHint = async (ans: string) => { const cands = hintCandidates(settings, readLocal()?.pinHint, (await readCache())?.pinHint, ...(allHints ?? []).map(a => ({ a }))); for (const h of cands) for (const v of answerVariants(ans)) if (await verifyPin(v, h)) return true; return false; };
  const recBox = (inline: boolean) => <div className={inline ? 'p-card' : ''} data-testid={inline ? 'forgot-rec-box' : undefined}>{inline && <b>有恢复码？</b>}
    <Txt data-testid="rec-input" placeholder="8 位恢复码" value={rc} disabled={rlocked} maxLength={12} onChange={e => setRc(e.target.value)} /><CodeCount v={rc} />
    {(rlockMsg || rerr) && <p className="warn" data-testid="rec-msg">{rlockMsg ?? rerr}</p>}
    <button className="btn" data-testid="rec-ok" disabled={rlocked || normCode(rc).length !== 8} onClick={() => void run(async () => {
      const curR = await loadLock(LK_REC); if (lockLeft(curR) > 0) { setRlock(curR); return; }
      const ok = await verifyRecCode(rc, settings.pinRec), n = nextLock24(curR, ok, Date.now()); setRlock(n); await saveLock(n, LK_REC);
      if (ok) { await clearPinLk(); setResetting(true); setMode('recset'); setNp1(''); setNp2(''); setHq(''); setHa(''); setHa2(''); setErr(undefined); setRerr(undefined); setRc(''); }
      else setRerr(lockFailMsg(n, '恢复码'));
    })}>用恢复码重设</button></div>;
  const finishSet = async (pin: string, hint?: { q: string; a: string }) => {
    if (saving.current) return false; saving.current = true;
    try {
      const c = makeRecoveryCode(), z = nextLock(lock, true, Date.now()), zh = nextLock24(hlock, true, Date.now());
      setLock(z); await saveLock(z); setHlock(zh); await saveLock(zh, LK_HINT);
      setSelfErr(undefined); onSetPin(await makePinHash(pin), hint, await makePinHash(c));
      const chk = await checkPinSaved(pin);
      if (!chk.ok) { logErr('pin-selfcheck', chk.bad.join(',')); setSelfErr('新密码没有存好（存下来的和刚输入的对不上），请再点一次「确定」重试；如果一直这样，请先导出备份再刷新页面。'); return false; }
      markPinSet(); setCode(c); setMode('code'); return true;
    } finally { saving.current = false; }
  };
  const selfBox = selfErr ? <p className="warn" data-testid="pin-selfcheck">{selfErr}</p> : null;
  const resetBox = <div className="p-card" data-testid="reset-box"><b>没有恢复码？</b><p className="hint" data-testid="reset-box-text">约 3 天后答对找回问题即可重设。等待期间每次打开游戏都会提醒；不是你申请的，输入家长密码就能取消。时长限制照常生效。</p>
    {settings.pinReset ? <><ResetWhy open testid="reset-rules" /><p data-testid="reset-pending">{settings.pinReset.ready ? '申请已到期：请回答找回问题或输入恢复码来设新密码。两样都没有，只能导入备份文件或清除浏览器数据（会清掉进度），见 ❓ 说明。' : '已申请：约 3 天后到期（规则见上）；到期后还要答对找回问题或输入恢复码。'}</p>
      <p className="big-rule" data-testid="reset-progress">已等 {Math.min(72, Math.floor(pendingWaitedMs(settings.pinReset) / 3600e3))} 小时（满 72 小时）<br />已打开 {Math.min(PEND_DAYS, pendingDays(settings.pinReset))}/{PEND_DAYS} 天</p></>
      : <button className="btn ghost" data-testid="reset-request" onClick={() => onRequestReset?.()}>申请重设密码（约 3 天后到期）</button>}</div>;
  const goBack = () => initialMode ? onCancel() : setMode('pin');
  const makeHint = async () => ({ q: hintQText(hq), a: await makePinHash(normAnswer(ha)) });
  if (mode === 'code') return <PadBox><h2>请记下恢复码</h2>
    <p>忘记密码时，用这个恢复码可以马上重设密码。<b>只显示这一次</b>，请抄在纸上或拍照保存，别让孩子看到。</p>
    <div className="rec-code" data-testid="rec-code">{code.slice(0, 4)} {code.slice(4)}</div>
    <RecTypeBack code={code} onConfirmed={() => { onRecConfirmed?.(); setCode(''); setErr(undefined); setMode('verify'); }} onLater={() => { setCode(''); setErr(undefined); setMode('verify'); }} /></PadBox>;
  if (mode === 'verify') return <div className="center-screen" data-testid="pin-verify"><PinPad title="再输一次刚设的密码试试" hint="确认记住了（这一步输错不计次数）" error={err} onSubmit={async p => {
    const st = await getKV<{ pinHash?: string }>('settings'); if (await verifyPin(p, st?.pinHash ?? settings.pinHash)) { setErr(undefined); onOk(); return; }
    vTry.current++; setErr(`和刚才设置的密码不一样（设置时可能按错了）。可以再试一次，或点「重新设置」。`); }}
    extra={<button className="link-btn" data-testid="pin-verify-reset" onClick={() => { setErr(undefined); setFirst(undefined); setHa(''); setHa2(''); setResetting(true); setMode('pin'); }}>重新设置</button>} /></div>;
  if (mode === 'rec') return <PadBox><h2>用恢复码重设密码</h2><p>输入设置密码时记下的 8 位恢复码（不分大小写）。</p>{recBox(false)}<button className="btn ghost" onClick={() => { if (initialMode === 'rec') { onCancel(); return; } setRerr(undefined); setMode(settings.pinHash ? 'forgot' : 'lost'); }}>返回</button>{resetBox}</PadBox>;
  if (mode === 'lost') return <PadBox testid="pin-lost"><h2>家长密码数据不见了</h2>
    <p>这台平板上有孩子的档案，但所有家长密码副本都没有了（通常是浏览器数据被部分清理）。为了不让孩子直接设新密码，不能马上重设。</p>
    <div className="row gap16">{settings.pinRec && <button className="btn" data-testid="lost-rec" onClick={() => { setHa(''); setErr(undefined); setMode('rec'); }}>用恢复码重设</button>}<button className="btn ghost" onClick={onCancel}>返回</button></div>{resetBox}</PadBox>;
  if (mode === 'hint' && pend) return <PadBox><h2>设置找回问题（必填）</h2><p className="hint" data-testid="hint-advice">别选孩子也知道答案的问题，比如家人生日。</p>
    <HintAnswerFields q={hq} setQ={setHq} a={ha} setA={setHa} a1Id="hint-answer" misId="hint-mismatch" mismatch={!!ha2 && normAnswer(ha2) !== normAnswer(ha)} confirm={<Txt data-testid="hint-answer2" placeholder="再输一次答案" value={ha2} onChange={e => setHa2(e.target.value)} />} />
    <button className="btn" data-testid="hint-ok" disabled={!hq.trim() || !normAnswer(ha) || normAnswer(ha2) !== normAnswer(ha)} onClick={async () => finishSet(pend, await makeHint())}>完成</button>{selfBox}</PadBox>;
  if (mode === 'recset') {
    const okPin = /^\d{4}$/.test(np1) && np1 === np2;
    return <PadBox cls="wide-panel" testid="recset"><h2>设新密码</h2>
      <label className="col gap8">新的 4 位家长密码<PwIn maxLength={4} data-testid="recset-pin1" value={np1} onChange={e => setNp1(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="col gap8">再输一次<PwIn maxLength={4} data-testid="recset-pin2" value={np2} onChange={e => setNp2(e.target.value.replace(/\D/g, ''))} /></label>
      {np2.length === 4 && np1 !== np2 && <p className="warn" data-testid="recset-mismatch">两次输入的密码不一样</p>}
      <b>找回问题</b>
      <HintAnswerFields q={hq} setQ={setHq} a={ha} setA={setHa} a1Id="recset-answer" misId="recset-answer-mismatch" mismatch={!!ha2 && normAnswer(ha2) !== normAnswer(ha)} confirm={<Txt data-testid="recset-answer2" placeholder="再输一次答案" value={ha2} onChange={e => setHa2(e.target.value)} />} />
      <div className="row gap16"><button className="btn" data-testid="recset-ok" disabled={!okPin || !hq.trim() || !normAnswer(ha) || normAnswer(ha2) !== normAnswer(ha)} onClick={async () => { if (await finishSet(np1, await makeHint())) setResetting(false); }}>确定（旧恢复码作废）</button>
        <button className="btn ghost" onClick={() => { setResetting(false); setMode(settings.pinHint ? 'forgot' : 'rec'); }}>取消</button></div>{selfBox}
      {!(okPin && hq.trim() && normAnswer(ha) && normAnswer(ha2) === normAnswer(ha)) && <p className="hint" data-testid="recset-why">还差：{[!/^\d{4}$/.test(np1) && '4 位新密码', /^\d{4}$/.test(np1) && np1 !== np2 && '再输一次相同的密码', !hq.trim() && '选或写一个找回问题', !normAnswer(ha) && '找回问题的答案', !!normAnswer(ha) && normAnswer(ha2) !== normAnswer(ha) && '再输一次相同的答案'].filter(Boolean).join('、')}</p>}</PadBox>;
  }
  if (mode === 'forgot' && settings.pinHint && OLD_HINT_QUESTIONS.includes(settings.pinHint.q)) return <PadBox cls="wide-panel" testid="forgot-old-hint"><h2>忘记密码</h2><p className="big-rule">原来的找回问题（{settings.pinHint.q}）孩子可能知道答案，已经不能用来找回。</p><p>请用恢复码重设，或从备份恢复。</p>{recBox(true)}<GateRestore /><button className="btn ghost" onClick={onCancel}>返回</button></PadBox>;
  if (mode === 'forgot' && settings.pinHint) {
    const pr = settings.pinReset, waitedH = pr ? Math.min(72, Math.floor(pendingWaitedMs(pr) / 3600e3)) : 0, daysN = pr ? Math.min(PEND_DAYS, pendingDays(pr)) : 0;
    return <PadBox cls="wide-panel forgot-page" testid="forgot-page"><h2>忘记家长密码了？选一种办法：</h2>
      <ol className="forgot-opts">
        <li data-testid="forgot-opt-rec"><p>① 我有恢复码：输入设置密码时保存的 8 位恢复码，马上设新密码。</p>{settings.pinRec ? recBox(false) : <p className="hint">这台平板还没有恢复码。</p>}</li>
        <li data-testid="forgot-opt-backup"><p>② 我有备份文件：从备份恢复。</p><ul className="forgot-backup-notes"><li data-testid="forgot-backup-pin">家长密码：会变回<b>备份时的</b>密码（不是现在的）。</li><li data-testid="forgot-backup-today">今天已经玩的时长：保留<b>这台平板</b>记的，不会被备份改掉。</li></ul><GateRestore /></li>
        <li data-testid="forgot-opt-reset"><p>③ 什么都没有：点「申请重设」。约 3 天后回到这里，答对找回问题，就能设新密码。等这几天，是为了防止孩子自己重设密码。</p>
          {pr && <div data-testid="reset-progress"><label className="pbar-row">已等 {waitedH} 小时 / 72<progress data-testid="reset-bar-hours" max={72} value={waitedH} /></label><label className="pbar-row">已打开 {daysN} / 3 天<progress data-testid="reset-bar-days" max={3} value={daysN} /></label></div>}
          {!pr && <button className="btn ghost" data-testid="reset-request" onClick={() => onRequestReset?.()}>申请重设</button>}
          {pr?.ready && <><p data-testid="forgot-q">{hintQText(settings.pinHint.q)}</p><Txt data-testid="forgot-answer" value={ha} disabled={hlocked} onChange={e => setHa(e.target.value)} />
            <button className="btn" data-testid="forgot-ok" disabled={hlocked || !ha} onClick={() => void run(async () => {
              const r = await verifyWithLock(LK_HINT, true, setHlock, () => checkHint(ha)); if (r.locked) return;
              if (r.ok) { await clearPinLk(); setResetting(true); setMode('pin'); setFirst(undefined); setErr(undefined); } else setErr(lockFailMsg(r.lock, '答案'));
            })}>确定</button></>}
          {(hlockMsg || err) && <p className="err-dark" data-testid="forgot-msg">{hlockMsg ?? err}</p>}</li>
      </ol><ResetWhy /><button className="btn ghost" onClick={goBack}>返回</button></PadBox>;
  }
  if (mode === 'reset') return <PadBox><h2>忘记密码</h2>{resetBox}<button className="btn ghost" onClick={goBack}>返回</button></PadBox>;
  const sub = purpose ? <p className="parent-hint">{purpose}</p> : null;
  if (!settings.pinHash || resetting) return <div className="center-screen">{sub}<PinPad title={first ? '再输入一次确认' : resetting ? '设置新的家长密码' : '请爸爸妈妈来设置家长密码'} hint="请输入 4–6 位数字" error={err} onCancel={onCancel} onSubmit={p => {
    if (!validPin(p)) { setErr('请输入 4–6 位数字'); return; }
    if (!first) { setFirst(p); setErr(undefined); return; }
    if (p !== first) { setFirst(undefined); setErr('两次不一致，请重新设置'); return; }
    setPend(p); setMode('hint');
  }} /></div>;
  const openForgot = () => { setHa(''); setErr(undefined); setMode(settings.pinHint ? 'forgot' : settings.pinRec ? 'rec' : 'reset'); };
  return <div className="center-screen">{sub}<PinPad title="输入家长密码" hint="请输入 4–6 位数字" error={lockMsg ?? err} disabled={locked} onCancel={onCancel}
    extra={<><button className="link-btn" data-testid="forgot" onPointerUp={e => { if (e.pointerType !== 'mouse') { e.preventDefault(); openForgot(); } }} onClick={openForgot}>忘记密码</button><GateRestore /></>}
    onSubmit={p => { if (!locked) void run(async () => {
      const r = await verifyWithLock(LK_PIN, false, setLock, () => verifyCurrentPin(p, settings.pinHash)); if (r.locked) return;
      if (r.ok) { if (!settings.pinHash!.startsWith('s2:') && crypto?.subtle) onSetPin(await makePinHash(p), settings.pinHint); onOk(); } else setErr(lockFailMsg(r.lock, '密码'));
    }); }} /></div>;
}

type Tab = 'report' | 'profiles' | 'bank' | 'time' | 'backup' | 'pin';
export interface ParentProps {
  settings: Settings; setSettings: (s: Settings) => void; profiles: Profile[]; setProfiles: (p: Profile[]) => void;
  bank: BankState; reloadBank: () => Promise<void>; usage: Record<string, Usage>; setUsage: (pid: string, u: Usage) => void;
  skills: Record<string, Skills>; flags: Record<string, number>; clockLocked?: boolean; unlockClock?: () => void;
  resetTiming?: () => void; remainingOf?: (id: string) => number; onClose: () => void; initialTab?: Tab; currentPid?: string;
}
export const PARENT_IDLE_MS = 5 * 60e3, PARENT_WARN_MS = 30e3;
export function ParentSettings(props: ParentProps) {
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'profiles'), [warn, setWarn] = useState(0), [help, setHelp] = useState(false), [hintNow, setHintNow] = useState(false);
  useEffect(() => {
    const ms = (__TEST_HOOKS__ && (window as unknown as { __zyParentIdleMs?: number }).__zyParentIdleMs) || PARENT_IDLE_MS;
    let last = Date.now(); const poke = () => { last = Date.now(); setWarn(0); };
    const ev = ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart'] as const; ev.forEach(e => window.addEventListener(e, poke, true));
    const iv = setInterval(() => { if (!isActiveTab()) { last = Date.now(); return; } const idle = Date.now() - last; if (idle >= ms) props.onClose(); else if (idle >= ms - Math.min(PARENT_WARN_MS, ms / 2)) setWarn(Math.ceil((ms - idle) / 1000)); }, 500);
    return () => { clearInterval(iv); ev.forEach(e => window.removeEventListener(e, poke, true)); };
  }, []);
  useEffect(() => { const s0 = props.settings; if (!s0.restoredFromAt) return; props.setSettings(s0.restoredSeen ? { ...s0, restoredFromAt: undefined, restoredSeen: undefined } : { ...s0, restoredSeen: true }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const oldHint = !!props.settings.pinHint && OLD_HINT_QUESTIONS.includes(props.settings.pinHint.q);
  const clearRestored = () => props.setSettings({ ...props.settings, restoredFromAt: undefined, restoredSeen: undefined });
  const restoredDay = props.settings.restoredFromAt ? (() => { const d = new Date(props.settings.restoredFromAt!); return isNaN(+d) ? '一份' : `${d.getMonth() + 1}月${d.getDate()}日的`; })() : '';
  return <div className="parent">
    <div className="map-top">
      <button className="back-inline labeled" data-testid="parent-close" onClick={props.onClose} aria-label="退出家长设置">← <small>返回</small></button>
      <h2>家长设置</h2><button className="chip" data-testid="parent-help" aria-label="帮助" onClick={() => setHelp(h => !h)}>❓</button><span className="grow" />
      {TABS.map(([k, l]) => <button key={k} className={`chip ${tab === k ? 'on' : ''}`} data-testid={'ptab-' + k} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    {warn > 0 && <div className="yellow-bar parent-idle-bar" data-testid="idle-warn">家长设置很久没有操作了，{warn} 秒后自动退出（没保存的档案会留着草稿）。点任意处继续。</div>}
    {help && <Modal onClose={() => setHelp(false)}><div className="parent-help-modal" data-testid="parent-help-pop"><h2>❓ 家长帮助</h2><ul className="hint parent-help-list">{HELP_ITEMS.map((t, i) => <li key={i}>{t}</li>)}</ul><button className="btn" onClick={() => setHelp(false)}>关闭</button></div></Modal>}
    <div className="parent-body">
      <div className="parent-alerts">
        {props.settings.restoredFromAt && <div className="yellow-bar" data-testid="restored-from">✅ 已从{restoredDay}备份恢复，家长密码已变成备份时的密码。<button className="chip" data-testid="restored-ok" onClick={clearRestored}>知道了</button><button className="chip bar-x" data-testid="restored-close" aria-label="关闭" onClick={clearRestored}>✕</button></div>}
        {props.profiles.filter(x => x.volNotice?.length).map(x => <div key={x.id} className="yellow-bar" data-testid="vol-new-notice">📚 {x.name}：题库新增了：{x.volNotice!.join('、')}，已自动勾上，不需要可以去掉（孩子档案 → 编辑 → 已学册别）<button className="chip" data-testid="vol-new-close" aria-label="知道了" onClick={() => props.setProfiles(props.profiles.map(y => y.id === x.id ? (({ volNotice: _n, ...r }) => r)(y) : y))}>✕</button></div>)}
        {oldHint && <div className="yellow-bar" data-testid="old-hint-prompt">🔑 你的找回问题已失效，忘记密码时只能用恢复码或备份 <button className="chip" data-testid="old-hint-now" onClick={() => setHintNow(true)}>现在更换</button></div>}
        {oldHint && hintNow && <HintEdit settings={props.settings} setSettings={s2 => { props.setSettings(s2); setHintNow(false); }} forced />}
        {props.settings.pinResetDoneAt && <div className="yellow-bar" data-testid="pin-reset-notice">🔑 家长密码于 {fmtDay(props.settings.pinResetDoneAt)} 被重设过。如果不是你操作的，请检查孩子的时长和设置。<button className="chip" data-testid="pin-reset-ack" onClick={() => props.setSettings({ ...props.settings, pinResetDoneAt: undefined })}>知道了</button></div>}
        <RecGen prompt settings={props.settings} setSettings={props.setSettings} /><ParentAlerts goBackup={() => setTab('backup')} />
      </div>
      {tab === 'profiles' && <><div className="p-card" data-testid="overview-offline"><OfflineReady /><VoiceOffline /></div><ProfilesTab {...props} /></>}
      {tab === 'report' && <ReportTab {...props} />}{tab === 'bank' && <BankTab {...props} />}{tab === 'time' && <TimeTab {...props} />}{tab === 'backup' && <BackupTab />}{tab === 'pin' && <PinTab {...props} />}
    </div></div>;
}
export const fmtBackupTime = (iso: unknown) => { const d = new Date(typeof iso === 'string' || typeof iso === 'number' ? iso : NaN); if (isNaN(+d)) return '未知时间'; const p2 = (n: number) => String(n).padStart(2, '0'); return `${d.getMonth() + 1}月${d.getDate()}日 ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
function ParentAlerts({ goBackup }: { goBackup: () => void }) {
  const [usage, setUsage] = useState<number>(), [last, setLast] = useState<number | null | undefined>(), [nag, setNag] = useState(false);
  useEffect(() => {
    void navigator.storage?.estimate?.().then(e => { if (e.quota) setUsage((e.usage ?? 0) / e.quota); }).catch(() => {});
    void getKV<number>('lastBackupAt').then(t => { setLast(t ?? null); if (!t || Date.now() - t > 14 * 864e5) void getKV<number>('backupSnoozeUntil').then(u => setNag(!(u && Date.now() < u))); });
    const f = () => { void getKV<number>('lastBackupAt').then(t => { setLast(t ?? null); if (t) setNag(false); }); };
    window.addEventListener(BACKUP_SAVED, f); return () => window.removeEventListener(BACKUP_SAVED, f);
  }, []);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const snooze = (go?: boolean) => { setNag(false); void setKV('backupSnoozeUntil', Date.now() + 7 * 864e5); if (go) goBackup(); };
  return <>
    {usage !== undefined && usage > 0.8 && <div className="yellow-bar">保存失败风险：平板存储空间快满了（已用 {Math.round(usage * 100)}%），请导出备份</div>}
    <p className="hint backup-age" data-testid="backup-age">上次备份：{last === undefined ? '…' : days === null ? '从未备份' : `${days === 0 ? '今天' : `${days} 天前`}（${fmtBackupTime(last)}）`}</p>
    {nag && <Modal onClose={() => snooze()}><h2>该备份啦</h2><p>{days === null ? '这台平板还没有备份过。' : `已经 ${days} 天没有备份了。`}清理浏览器或换平板时，没有备份会丢失进度。</p>
      <div className="row gap16"><button className="btn" onClick={() => snooze(true)}>立即备份</button><button className="btn ghost" onClick={() => snooze()}>稍后</button></div></Modal>}</>;
}
function ProfilesTab({ profiles, setProfiles, bank, skills, usage, setUsage }: ParentProps) {
  const [edit, setEdit] = useState<Profile | null>(() => readDraft()), [delId, setDelId] = useState<string>();
  const dp = delId ? profiles.find(x => x.id === delId) : undefined;
  const save = (p: Profile) => { setProfiles(profiles.some(x => x.id === p.id) ? profiles.map(x => x.id === p.id ? p : x) : [...profiles, p]); setEdit(null); };
  return <div className="profiles-wrap"><div className="row gap16 wrap profiles-grid">
    {profiles.map(p => <div key={p.id} className="p-card"><span className="big-emoji">{p.avatar}</span><b>{p.name}</b>
      <small>{GRADE_LABEL[p.grade]} · {p.volumes ? (learnedCount(p.volumes) ? `已选：${p.volumes.join('、')}` : '未选册别') : '全部册别'}</small>
      {needsElectives(p.grade) && <small data-testid={'el-label-' + p.id}>选科：{electivesLabel(p.electives)}</small>}
      <small>每日 上学日 {effLimit(p).weekday || '不限'} / 周末 {effLimit(p).weekend || '不限'} 分钟</small>
      {skills[p.id] && <small>难度：{Object.entries(skills[p.id]).map(([s, v]) => `${s}${v.level}`).join(' · ') || '还没开始答题'}</small>}
      <div className="row gap16"><button className="chip" data-testid={'edit-' + p.id} onClick={() => setEdit(p)}>编辑</button><button className="chip" data-testid={'del-' + p.id} onClick={() => setDelId(p.id)}>删除</button></div></div>)}
    {profiles.length < DESIGN.maxProfiles && <button className="p-card add" data-testid="add-profile" onClick={() => setEdit(newProfile('新同学', '1', '👧'))}>＋ 添加孩子</button>}
  </div>
    {dp && <Modal onClose={() => setDelId(undefined)}><h2>删除{dp.name}的档案吗？</h2><p>进度、错题和记录都会删掉，不能恢复。</p>
      <div className="row gap16"><button className="btn cancel-btn" data-testid="del-cancel" onClick={() => setDelId(undefined)}>取消，不删除</button>
        <HoldButton className="btn danger" label="长按 1.5 秒删除" testid="del-confirm" ms={1500} shortHint="按住不放就能删除" onDone={() => { setProfiles(profiles.filter(x => x.id !== delId)); setDelId(undefined); }}>长按删除</HoldButton></div></Modal>}
    {edit && <ProfileEditor p={edit} bank={bank} onSave={save} onCancel={() => setEdit(null)} day={usage[edit.id]?.[dayStr()]} onCancelBonus={lim => setUsage(edit.id, cancelBonus(usage[edit.id] ?? {}, dayStr(), lim))} />}</div>;
}
function ProfileEditor({ p, bank, onSave, onCancel, day, onCancelBonus }: { p: Profile; bank: BankState; onSave: (p: Profile) => void; onCancel: () => void; day?: DayUsage; onCancelBonus?: (limitSec: number) => void }) {
  const bonusSec = day?.bonus ?? 0, [nameCut, setNameCut] = useState(false), [askCancel, setAskCancel] = useState(false), [f, setF0] = useState<Profile>(() => readDraft(p.id) ?? p);
  const setF = (x: Profile) => { setF0(x); try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(x)); } catch { /* */ } };
  const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* */ } };
  const vols = useMemo(() => { const m = new Map<string, number>(); for (const q of questionsOfGrade(bank, f.grade)) m.set(q.volume, (m.get(q.volume) ?? 0) + 1); return [...m]; }, [bank, f.grade]);
  const setGrade = (g: GradeKey) => { const d = bandConfig(g).dailyMinutes; setF({ ...f, ...(needsElectives(g) && !f.electives ? { electives: { ...ALL_SUBJECTS } } : {}), grade: g, volumes: null, limit: { weekday: Math.max(MIN_LIMIT, d.weekday), weekend: Math.max(MIN_LIMIT, d.weekend) }, unlimited: { weekday: d.weekday <= 0, weekend: d.weekend <= 0 } }); };
  const toggleVol = (v: string) => setF({ ...f, volumes: toggleVolS(f.volumes, v, vols.map(x => x[0])) });
  const step = (k: 'weekday' | 'weekend', d: number) => setF({ ...f, limit: { ...f.limit, [k]: Math.min(240, Math.max(MIN_LIMIT, f.limit[k] + d)) } });
  const setUnl = (k: 'weekday' | 'weekend', on: boolean) => { if (on && !confirm(`确定${k === 'weekday' ? '上学日' : '周末'}不限时长吗？孩子可以一直玩。`)) return; setF({ ...f, unlimited: { ...f.unlimited, [k]: on } }); };
  const lim = bonusSec > 0 ? limitMinutes(effLimit(f), new Date()) * 60 : 0, savedLim = bonusSec > 0 ? limitMinutes(effLimit(p), new Date()) * 60 : 0;
  const bu = bonusSec > 0 ? bonusUsedSec(day, lim) : 0, bLeft = bonusSec - bu, bPv = bonusSec > 0 ? cancelPreview(day, lim) : null;
  return <Modal onClose={() => { clearDraft(); onCancel(); }}><div className="editor" data-testid="profile-editor">
    <h2>编辑档案</h2>
    <label>名字 <input {...NO_AUTO} data-testid="profile-name" value={f.name} maxLength={NAME_MAX} onPaste={e => setNameCut(pasteTooLong(e))} onChange={e => setF({ ...f, name: e.target.value })} /></label><NameCount v={f.name} cut={nameCut} testid="profile-name-count" />
    <div className="row gap16 wrap avatars">{AVATARS.map(a => <button key={a} className={`chip ${a === f.avatar ? 'on' : ''}`} onClick={() => setF({ ...f, avatar: a })}>{a}</button>)}</div>
    <div><b>年级</b><div className="row gap16 wrap">{PROFILE_GRADES.map(g => <button key={g} className={`chip ${g === f.grade ? 'on' : ''}`} data-testid={'grade-' + g} onClick={() => setGrade(g)}>{GRADE_LABEL[g]}</button>)}</div></div>
    {needsElectives(f.grade) && !needsElectives(p.grade) && !p.electives && <p className="hint" data-testid="elect-upgrade-hint">{ELECT_UPGRADE_HINT}</p>}
    {needsElectives(f.grade) && <ElectivesPicker e={f.electives} onChange={e => setF({ ...f, electives: e })} />}
    <div><b>已学册别</b>（只从勾选的册别出题）<VolChips vols={vols} volumes={f.volumes} onVol={toggleVol} onAll={() => setF({ ...f, volumes: toggleAllVols(f.volumes) })} />
      {!volsValid(f.volumes) && <p className="warn-text" data-testid="vol-none">⚠ 至少要选一册才能保存（点〔全部册别〕可以全选）</p>}</div>
    <div className="row gap16 wrap"><b>每日时长（分钟，最少 5）</b>
      {(['weekday', 'weekend'] as const).map(k => <span key={k} className="stepper" data-testid={'limit-' + k}>{k === 'weekday' ? '上学日' : '周末'}
        <button className="chip" data-testid={`limit-${k}-minus`} disabled={!!f.unlimited?.[k] || f.limit[k] <= MIN_LIMIT} onClick={() => step(k, -5)}>−5</button>
        <b data-testid={`limit-${k}-val`}>{f.unlimited?.[k] ? '不限' : Math.max(MIN_LIMIT, f.limit[k])}</b>
        <button className="chip" data-testid={`limit-${k}-plus`} disabled={!!f.unlimited?.[k]} onClick={() => step(k, 5)}>＋5</button>
        <label className={`chip unl-box ${f.unlimited?.[k] ? 'checked' : ''}`}><input type="checkbox" data-testid={`limit-${k}-unl`} checked={!!f.unlimited?.[k]} onChange={e => setUnl(k, e.target.checked)} /> 不限时长</label></span>)}</div>
    {bonusSec > 0 && <><p className="hint" data-testid="bonus-note">{bonusAllSpent(day) ? <span data-testid="bonus-spent-line">{SPENT_LINE(Math.min(bonusSec, day?.spent ?? bonusSec))}（不能再取消）。</span> : <>今天的临时加时 {fmtMS(bonusSec)}{bu > 0 ? <>，<span data-testid="bonus-note-used">加时已用 {fmtMS(bu)}</span></> : null}（只在今天有效，会加在每日上限之外）。{bLeft > 0 ? <button className="chip" data-testid="bonus-cancel" onClick={() => setAskCancel(true)}>取消今天没用的加时 {fmtMS(bLeft)}</button> : <span data-testid="bonus-all-used">已经全部用掉，没有可以取消的。</span>}</>}</p>
      {askCancel && bLeft > 0 && bPv && <div className="p-card warn-box" data-testid="bonus-cancel-confirm"><b>取消没用的加时？</b><p className="hint" data-testid="bonus-cancel-text">会取消 {fmtMS(bLeft)} 临时加时。取消后今天还能玩 <b data-testid="bonus-cancel-left">{Number.isFinite(bPv.leftAfter) ? fmtMS(bPv.leftAfter) : '不限'}</b>{Number.isFinite(bPv.leftAfter) && bPv.leftAfter >= 60 ? `（约 ${Math.floor(bPv.leftAfter / 60)} 分钟）` : ''}（按这里现在的每日上限计算{lim !== savedLim ? '；每日上限改动需点下方「保存」后生效' : ''}）。</p>
        <div className="row gap16"><button className="btn" data-testid="bonus-cancel-ok" onClick={() => { setAskCancel(false); onCancelBonus?.(lim); }}>确定取消</button><button className="btn ghost" data-testid="bonus-cancel-no" onClick={() => setAskCancel(false)}>算了</button></div></div>}</>}
    <div className="row gap16 wrap"><button className="chip" data-testid="reset-tips" disabled={!f.tips || !Object.keys(f.tips).length} onClick={() => setF({ ...f, tips: {} })}>💡 重置提示（首次提示再弹一次）</button></div>
    <div className="row gap16"><button className="btn ghost" onClick={() => { clearDraft(); onCancel(); }}>取消</button>
      <button className="btn" data-testid="profile-save" disabled={!f.name.trim() || !volsValid(f.volumes) || (needsElectives(f.grade) && !electivesValid(f.electives))} onClick={() => { clearDraft(); const { volsKnown: _k, ...g } = f; onSave(f.volumes ? { ...g, volsKnown: vols.map(x => x[0]) } : g); }}>保存</button></div>
  </div></Modal>;
}
export function ElectivesPicker({ e, onChange }: { e?: Electives; onChange: (e: Electives) => void }) {
  const all = isAllSubjects(e) && !(e && e.all !== true), second = e?.second ?? [];
  const toggle2 = (x: string) => onChange({ first: e?.first, second: second.includes(x) ? second.filter(y => y !== x) : second.length >= 2 ? second : [...second, x] });
  return <div data-testid="electives"><b>选科</b>（江苏 3+1+2；语数英、诗词都在）
    <div className="row gap16 wrap"><button className={`chip ${all ? 'on' : ''}`} data-testid="el-all" onClick={() => onChange({ ...ALL_SUBJECTS })}>还没选科（全科）</button><button className={`chip ${!all ? 'on' : ''}`} data-testid="el-picked" onClick={() => { if (all) onChange({ first: undefined, second: [] }); }}>已选科</button></div>
    {all ? <p className="hint" data-testid="el-all-hint">所有科目都能玩；Boss 没有弱点加成。以后随时可以在这里改。</p> : <>
      <div className="row gap16 wrap">首选（二选一）{ELECTIVE_FIRST.map(x => <button key={x} className={`chip ${e?.first === x ? 'on' : ''}`} data-testid={'el-first-' + x} onClick={() => onChange({ first: x, second })}>{x}</button>)}</div>
      <div className="row gap16 wrap">再选（四选二）{ELECTIVE_SECOND.map(x => <button key={x} className={`chip ${second.includes(x) ? 'on' : ''}`} data-testid={'el-second-' + x} disabled={!second.includes(x) && second.length >= 2} onClick={() => toggle2(x)}>{x}</button>)}</div>
      {!electivesValid(e) && <p className="warn-text" data-testid="el-invalid">⚠ 已选科要选首选 1 门、再选 2 门才能保存（还没定可以点〔还没选科（全科）〕）</p>}
      <p className="hint">Boss 弱点按选的科目来；所有科目仍都能玩。</p></>}</div>;
}
const SUP_SHOW = 5;
export function SupersededNote({ n, list }: { n: number; list: SupRow[] }) {
  const row = (r: SupRow) => <li key={r.grade + ':' + r.id} data-testid={'sup-' + r.id}><code>{r.id}</code> {GRADE_LABEL[r.grade as GradeKey] ?? r.grade} {r.subject}：{r.stem}</li>;
  return <div className="hint" data-testid="import-superseded">
    <p>内置题已更新：有 {n} 道导入题和内置题同号，内置题在导入之后更新过，现在用内置的新版：</p>
    <ul data-testid="sup-list">{list.slice(0, SUP_SHOW).map(row)}</ul>
    {list.length > SUP_SHOW && <details data-testid="sup-more"><summary>还有 {list.length - SUP_SHOW} 道（点开看全部）</summary><ul>{list.slice(SUP_SHOW).map(row)}</ul></details>}
    <p data-testid="sup-reimport">如果这些题是你改过的：用上面的「导入题库」重新导入你导出的题目文件，就会再用你改的版本。（「恢复备份」不行：备份里记的还是旧版本。）</p></div>;
}
interface Preview { file: string; bank: Bank; isNew: number; isUpd: number; same: number; raw: any[]; hidden: number; playable: number; over: string | null }
export const hiddenCount = (bank: Pick<BankState, 'vis'>, qs: Question[]) => bank.vis ? qs.filter(q => q.status !== '停用' && isHiddenBy(bank.vis!, q)).length : 0;
export const IMPORT_CANCELLED = '未导入：预览已关闭，没有导入任何题。';
export const importFailMsg = (why: string) => `导入失败：${why}。没有导入任何题。`;
export const IMPORT_SAVE_FAILED = '保存失败：题目没能存进这台设备（可能是存储空间不足，或浏览器在隐私 / 无痕模式）。这次没有导入任何题，请清理空间或换普通窗口后再试。';
export function questionList(raw: unknown): { list: any[] } | { error: string } {
  if (Array.isArray(raw)) return { list: raw };
  if (raw && typeof raw === 'object' && 'questions' in raw) { const q = (raw as { questions: unknown }).questions; return Array.isArray(q) ? { list: q } : { error: '文件格式不对：questions 应该是题目列表（数组）' }; }
  return { error: '文件格式不对：找不到题目列表（应为题目数组，或带 questions 数组的对象）' };
}
export function importCounts(bank: Pick<BankState, 'vis'>, b: Pick<Bank, 'all'>, same: Set<number>) {
  return { playable: b.all.filter(q => isPlayableStatus(q.status) && !(bank.vis && isHiddenBy(bank.vis, q))).length, hidden: hiddenCount(bank, b.all.filter(q => !same.has(q.order))) };
}
export function importResultMsg(n: { saved: number; isNew: number; isUpd: number; same: number; bad: number; playable: number; hidden: number }) {
  return `已导入 ${n.saved} 题（新增 ${n.isNew}，更新 ${n.isUpd}；可玩 ${n.playable} 题${n.hidden ? `，另有 ${n.hidden} 题属于游戏里暂时隐藏的科目 / 册别，会被隐藏、先玩不到` : ''}${n.same ? `；${n.same} 题和内置题一样，不另存，仍用内置题` : ''}），错误 ${n.bad} 行未导入。`;
}
const builtinIdxCache = new WeakMap<Bank, Map<string, Question>>();
const builtinKeyMap = (x: Bank) => { let m = builtinIdxCache.get(x); if (!m) { m = new Map(x.all.map(q => [q.key, q])); builtinIdxCache.set(x, m); } return m; };
export function classifyImport(bank: Pick<BankState, 'builtin' | 'byKey'>, b: Bank, raw: unknown[]) {
  const builtinBy = new Map<string, Question>(), same = new Set<number>(); let isUpd = 0, isNew = 0;
  for (const q of b.all) {
    const gb = bank.builtin[q.grade], bq = gb ? builtinKeyMap(gb).get(q.key) : undefined;
    if (bq) { builtinBy.set(q.key, bq); if (sameAsBuiltin(bq, q, raw[q.order])) { same.add(q.order); continue; } }
    if (bank.byKey.has(q.key)) isUpd++; else isNew++;
  }
  return { builtinBy, same, isUpd, isNew };
}
const IssueList = ({ title, cls = '', list, max, more }: { title: string; cls?: string; list: { row: number; id: string; errors: string[] }[]; max: number; more?: boolean }) =>
  list.length ? <div className={`issues ${cls}`.trim()}><b>{title}</b>{list.slice(0, max).map((x, i) => <div key={more ? i : x.row}>第 {x.row} 行（{x.id}）：{x.errors.join('；')}</div>)}{more && list.length > max && <div>……共 {list.length} 条</div>}</div> : null;

function BankTab({ settings, setSettings, bank, reloadBank, flags, profiles }: ParentProps) {
  const fileRef = useRef<HTMLInputElement>(null), msgRef = useRef<HTMLParagraphElement>(null), run = useBusy();
  const [pv, setPv] = useState<Preview | null>(null), [msg, setMsg] = useState<string>(), [busy, setBusy] = useState<string>();
  const bankRows = useMemo(() => Object.entries(bank.builtin).map(([g, b]) => {
    const qs = questionsOfGrade(bank, g as GradeKey);
    return [g, b, bank.importedCount === 0 && qs.length === b.all.length ? b.counts : countStatuses(qs)] as const;
  }), [bank]);
  useEffect(() => { if (!msg) return; const id = requestAnimationFrame(() => msgRef.current?.scrollIntoView?.({ block: 'nearest' })); return () => cancelAnimationFrame(id); }, [msg, busy, pv, bank]);
  const onFile = async (f: File) => {
    setMsg(undefined); setPv(null);
    const big = sizeIssue(f.size); if (big) { setMsg(big); return; }
    setBusy(`正在读取 ${f.name}（${(f.size / 1024).toFixed(0)} KB）…`); await yieldFrame();
    try {
      let text: string;
      try { text = await f.text(); } catch (e) { setMsg(importFailMsg(`文件读不出来（${(e as Error)?.message || e}）`)); return; }
      const enc = encodingIssue(text, f.name); if (enc) { setMsg(enc); return; }
      setBusy('正在解析…'); await yieldFrame();
      let raw: any;
      try { raw = /\.csv$/i.test(f.name) ? { questions: csvToQuestions(text) } : JSON.parse(text); }
      catch (e) { setMsg(importFailMsg(`文件解析失败（${(e as Error)?.message || e}）`)); return; }
      const ql = questionList(raw); if ('error' in ql) { setMsg(importFailMsg(ql.error)); return; }
      const list = ql.list; if (!list.length) { setMsg(importFailMsg('文件里没有题目')); return; }
      const many = countIssue(list.length); if (many) { setMsg(many); return; }
      setBusy(`正在检查 ${list.length} 题…`); await yieldFrame();
      const b = loadBank(raw, f.name), cls = classifyImport(bank, b, list);
      setPv({ file: f.name, bank: b, isNew: cls.isNew, isUpd: cls.isUpd, same: cls.same.size, raw: list, ...importCounts(bank, b, cls.same), over: totalIssue(bank.importedCount, cls.isNew) });
    } catch (e) { setPv(null); setMsg(importFailMsg(`检查题目时出错（${(e as Error)?.message || e}）`)); } finally { setBusy(undefined); }
  };
  const doImport = () => { if (pv) void run(async () => {
    setBusy('正在导入…');
    try {
      const over = totalIssue(bank.importedCount, pv.isNew); if (over) { setMsg(over); setPv(null); return; }
      const bad = new Set(pv.bank.bad.map(x => x.row - 1)), cls = classifyImport(bank, pv.bank, pv.raw), byOrder = new Map(pv.bank.all.map(x => [x.order, x]));
      const good = pv.raw.flatMap((r, i) => {
        if (bad.has(i) || cls.same.has(i)) return [];
        const q = byOrder.get(i); if (!q) return []; const bq = cls.builtinBy.get(q.key);
        return [{ ...r, grade: q.grade, key: q.key, status: q.status, game_ready: q.status === '已通过' || q.status === 'AI初审通过', ...(bq ? { base_rev: qRev(bq) } : {}) }];
      });
      if (!(await putImported(good))) { setPv(null); setMsg(IMPORT_SAVE_FAILED); return; }
      const n = importCounts(bank, pv.bank, cls.same);
      setMsg(importResultMsg({ saved: good.length, isNew: pv.isNew, isUpd: pv.isUpd, same: cls.same.size, bad: pv.bank.bad.length, ...n }));
      setPv(null); await reloadBank();
    } catch (e) { setPv(null); setMsg(importFailMsg(`保存失败（${(e as Error)?.message || e}）`)); } finally { setBusy(undefined); }
  }); };
  const exportGrade = (g: string, fmt: 'json' | 'csv') => {
    const qs = questionsOfGrade(bank, g as GradeKey);
    if (fmt === 'json') downloadFile(`题库导出_${GRADE_LABEL[g]}.json`, JSON.stringify({ bank_name: `导出-${GRADE_LABEL[g]}`, version: 'export', questions: qs.map(exportQuestion) }, null, 1));
    else downloadFile(`题库导出_${GRADE_LABEL[g]}.csv`, toCSV(CSV_COLS, qs.map(q => ({ ...q, ...Object.fromEntries(q.options.map(o => [o.key, o.text])), answer: q.type === '填空' ? q.answer.join('|') : q.answer.join(''), tag: q.tags.join('|'), visual: q.visual ? JSON.stringify(q.visual) : '' }))), 'text/csv');
  };
  const flagged = useMemo(() => Object.entries(flags).sort((a, b) => b[1] - a[1]).slice(0, 10), [flags]);
  return <div className="col gap16">
    <div className="parent-section bank-toggles"><div className="row gap16 wrap">
      {BANK_TOGGLES.map(t => <label key={t.key} className="toggle"><input type="checkbox" data-testid={t.testid} checked={Boolean(settings[t.key] ?? t.def)} onChange={e => setSettings({ ...settings, [t.key]: e.target.checked })} /> {t.label}</label>)}
      <label className="toggle">音量 <input type="range" min={0} max={1} step={0.1} value={settings.volume ?? 0.8} onChange={e => setSettings({ ...settings, volume: Number(e.target.value) })} /></label>
      {noZhVoice() && <p className="hint">这台平板没有中文语音，可在系统设置 → 辅助功能 → 朗读内容 / 文字转语音 里下载。</p>}
      {!('wakeLock' in navigator) && <p className="hint">这台平板不支持「战斗中保持亮屏」，建议把自动锁屏设为 5 分钟以上。</p>}
      <button className="btn ghost" data-testid="replay-tutorial" onClick={() => setSettings({ ...settings, tutorialReplay: Object.fromEntries(profiles.map(p => [p.id, true])) })}>🔁 重新播放新手引导（所有孩子下次进战斗时）</button>
    </div></div>
    <div className="tbl-scroll"><table className="tbl" data-testid="bank-table">
      <thead><tr><th>年级</th><th>总题</th><th>可玩</th><th>待家长确认</th><th>待审核</th><th>停用</th><th>提示/错误</th><th>导出</th></tr></thead>
      <tbody>{bankRows.map(([g, b, merged]) => <tr key={g}><td>{GRADE_LABEL[g]}</td><td>{merged.total}</td><td><b>{merged.playable}</b></td><td>{merged.pendingParent}</td><td>{merged.pending}</td><td>{merged.disabled}</td>
        <td>{b.warnings.length ? `⚠ ${b.warnings.length}` : '—'} / {b.bad.length ? `✘ ${b.bad.length}` : '—'}</td>
        <td><button className="chip sm" onClick={() => exportGrade(g, 'json')}>JSON</button><button className="chip sm" onClick={() => exportGrade(g, 'csv')}>CSV</button></td></tr>)}</tbody>
    </table></div>
    <div className="parent-section bank-actions"><div className="row gap16 wrap">
      <input ref={fileRef} type="file" accept=".json,.csv,application/json,text/csv" hidden data-testid="import-file" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <button className="btn" data-testid="import-pick" disabled={!!busy} onClick={() => { setMsg(undefined); fileRef.current?.click(); }}>📥 导入题库（JSON / CSV）</button>
      {busy && <p className="note" data-testid="import-busy" role="status"><span className="spin" aria-hidden="true">⏳</span> {busy}</p>}
      <button className="btn ghost" disabled={!bank.importedCount || !!busy} onClick={() => { if (confirm(`确定要清除已导入的 ${bank.importedCount} 道题并恢复内置题库吗？`)) void run(async () => { setBusy('正在清除…'); try { if (!(await clearImported())) { setMsg('清除失败：无法写入本机存储，请稍后再试'); return; } await reloadBank(); setMsg('已清除导入的题，恢复内置题库'); } finally { setBusy(undefined); } }); }}>清除已导入（{bank.importedCount}）</button>
      {(bank.importedSuperseded ?? 0) > 0 && <SupersededNote n={bank.importedSuperseded!} list={bank.importedSupersededList ?? []} />}
      {bank.importedInvalid > 0 && <p className="warn" data-testid="import-invalid">有 {bank.importedInvalid} 道导入题格式不对，已暂停使用（请修改后重新导入）。</p>}
    </div></div>
    {msg && <p className="note" data-testid="import-msg" role="status" ref={msgRef}>{msg}</p>}
    {flagged.length > 0 && <div><b>孩子标记「这题有错」：</b>{flagged.map(([k, n]) => <span key={k} className="tag">{k} ×{n}</span>)}</div>}
    <p className="hint">导入规则：相同 年级+id 覆盖更新；以 status 为准重新计算 game_ready；年级取文件内 grade 字段或文件名，不看 id 前缀。xlsx 请先另存为 CSV（UTF-8）。一次最多 {IMPORT_MAX_BYTES / 1024 / 1024} MB / {IMPORT_MAX_QUESTIONS} 题，题干最多 {STEM_MAX} 字。</p>
    {pv && <Modal><div className="editor" data-testid="import-preview">
      <h2>导入预览：{pv.file}</h2><p>年级：{pv.bank.grade ? GRADE_LABEL[pv.bank.grade] : '按每题 grade'} · 共 {pv.bank.all.length + pv.bank.bad.length} 行</p>
      <div className="row gap16 wrap preview-counts"><span className="tag big">新增 {pv.isNew}</span><span className="tag big" data-testid="pv-upd">更新 {pv.isUpd}</span>{pv.same > 0 && <span className="tag big" data-testid="pv-same">和内置题一样 {pv.same}（不另存）</span>}{pv.hidden > 0 && <span className="tag big warn" data-testid="pv-hidden" title="属于游戏里暂时隐藏的科目 / 册别（如初二生物、高二物理），导入后先玩不到">会被隐藏 {pv.hidden} 题</span>}<span className="tag big bad">错误 {pv.bank.bad.length}</span></div>
      <div className="row gap16 wrap preview-counts"><span className="tag big ok" data-testid="pv-playable">可玩 {pv.playable}{pv.hidden > 0 && <small>（另 {pv.hidden} 题暂时隐藏）</small>}</span><span className="tag big">待家长确认 {pv.bank.counts.pendingParent}</span><span className="tag big">待审核 {pv.bank.counts.pending}</span><span className="tag big">停用 {pv.bank.counts.disabled}</span></div>
      <IssueList title="错误（不会导入）：" list={pv.bank.bad} max={15} /><IssueList title="提示：" cls="warnbox" list={pv.bank.warnings} max={10} more />
      <div className="row gap16"><button className="btn ghost" data-testid="import-cancel" onClick={() => { setPv(null); setMsg(IMPORT_CANCELLED); }} disabled={!!busy}>取消，修改后重新导入</button>
        {pv.over && <p className="warn" data-testid="pv-over">{pv.over}</p>}<button className="btn" data-testid="import-confirm" disabled={!pv.bank.all.length || !!pv.over} aria-disabled={!!busy} onClick={doImport}>只导入正确的 {pv.bank.all.length} 题</button></div>
    </div></Modal>}
  </div>;
}

/** 时长表独立叶组件：1Hz 刷新隔离在此，不重绘下方动画与离线卡片 */
function TimeTable({ profiles, usage, setUsage, clockLocked, unlockClock, remainingOf }: Pick<ParentProps, 'profiles' | 'usage' | 'setUsage' | 'clockLocked' | 'unlockClock' | 'remainingOf'>) {
  const today = dayStr(), [cc, setCc] = useState<{ pid: string; lim: number } | null>(null);
  const [, setTick] = useState(0); useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  const now = new Date(), ccInfo = cc ? cancelPreview((usage[cc.pid] ?? {})[today], cc.lim) : null, ccName = cc ? profiles.find(x => x.id === cc.pid)?.name ?? '' : '';
  return <>
    <div className="tbl-scroll"><table className="tbl"><thead><tr><th>孩子</th><th>今日已玩</th><th>今日剩余</th><th>每日上限（上学日/周末）</th><th>临时加时</th></tr></thead>
      <tbody>{profiles.map(p => {
        const u = usage[p.id] ?? {}, r = u[today] ?? { used: 0, bonus: 0 }, lim = effLimit(p), m = limitMinutes(lim, now);
        const base = m ? m * 60 + effBonus(r, m * 60) : Infinity, sp = splitUsed(r.used, base, r.wrap), bu = bonusUsedSec(r, m * 60);
        const cancelled = bonusAllSpent(r), v = remainingOf ? remainingOf(p.id) : remainingSec(lim, u, today);
        return <tr key={p.id}>
          <td>{p.avatar} {p.name}</td>
          <td><span data-testid={'used-' + p.id}>已用 {fmtMS(sp.play)}{sp.wrap > 0 ? <> + 收尾 {fmtMS(sp.wrap)}</> : null}</span>{bu > 0 ? <small className="hint" data-testid={'bonus-used-' + p.id}>（其中加时已用 {fmtMS(bu)}）</small> : null}{sp.over > 0 ? <small className="hint" data-testid={'over-' + p.id}>（比现在的上限多玩了 {fmtMS(sp.over)}：上限是后来改小的）</small> : null} <small className="hint" data-testid={'idle-note-' + p.id}>（2 分钟没操作会暂停计时）</small>
            {m ? <div><small data-testid={'limit-today-' + p.id}>今天上限 {cancelled ? fmtDur(m * 60) : fmtDur(base)}{!cancelled && r.bonus > 0 ? `（含加时 ${fmtDur(r.bonus)}）` : ''}</small>{cancelled ? <div><small data-testid={'bonus-spent-' + p.id}>{SPENT_LINE(Math.min(r.bonus, r.spent ?? r.bonus))}</small></div> : null}{sp.wrap > 0 ? <small className="hint" data-testid={'wrap-note-' + p.id}> · 收尾最多 3:00，不算进上限</small> : null}</div> : null}</td>
          <td data-testid={'left-' + p.id} data-left-sec={Number.isFinite(v) ? v : -1}>{Number.isFinite(v) ? fmtMS(v) : fmtMin(v)}{clockLocked ? '（时间锁定中）' : ''}{(() => { const t = !clockLocked && m ? cancelLeftLine(r, m * 60, v) : null; return t ? <div><small className="hint" data-testid={'left-why-' + p.id}>{t}</small></div> : null; })()}</td>
          <td data-testid={'limit-cfg-' + p.id}>{lim.weekday ? fmtMS(lim.weekday * 60) : '不限'} / {lim.weekend ? fmtMS(lim.weekend * 60) : '不限'}</td>
          <td><button className="chip" data-testid={'bonus-' + p.id} onClick={() => { if (clockLocked) unlockClock?.(); setUsage(p.id, addBonus(u, today, 600)); }}>＋10 分钟</button>{m && sp.wrap > 0 ? <small className="warn" data-testid={'bonus-over-' + p.id}> 已超出 {fmtMS(sp.wrap)}（关卡收尾时间，最多 3 分钟），加的时间先抵掉超出的部分</small> : null}
            <span className="bonus-slot">{r.bonus > 0 && <> <small data-testid={'bonus-now-' + p.id}>{cancelled ? SPENT_LINE(Math.min(r.bonus, r.spent ?? r.bonus)) : <>今天已加 {r.bonus % 60 ? fmtMS(r.bonus) : `${r.bonus / 60} 分钟`}{bu > 0 ? `，已用 ${fmtMS(bu)}` : ''}</>}</small> {r.bonus - bu > 0 ? <button className="chip" data-testid={'bonus-cancel-' + p.id} onClick={() => setCc({ pid: p.id, lim: m * 60 })}>取消没用的 {fmtMS(r.bonus - bu)}</button> : cancelled ? null : <small className="hint">（已全部用掉，不能取消）</small>}</>}</span></td>
        </tr>;
      })}</tbody></table></div>
    {cc && ccInfo && <Modal onClose={() => setCc(null)}><div className="col gap16" data-testid="bonus-cancel-confirm"><h2>取消{ccName}没用的加时？</h2>
      <p data-testid="bonus-cancel-text">会取消 {fmtMS(ccInfo.cancel)} 临时加时（已经用掉的部分会留下）。<br />取消后{ccName}今天还能玩 <b data-testid="bonus-cancel-left">{Number.isFinite(ccInfo.leftAfter) ? fmtMS(ccInfo.leftAfter) : '不限'}</b>{Number.isFinite(ccInfo.leftAfter) && ccInfo.leftAfter >= 60 ? `（约 ${Math.floor(ccInfo.leftAfter / 60)} 分钟）` : ''}。</p>
      <div className="row gap16"><button className="btn" data-testid="bonus-cancel-ok" onClick={() => { const c = cc; setCc(null); setUsage(c.pid, cancelBonus(usage[c.pid] ?? {}, today, c.lim)); }}>确定取消</button><button className="btn ghost" data-testid="bonus-cancel-no" onClick={() => setCc(null)}>算了</button></div></div></Modal>}</>;
}
function TimeTab({ profiles, usage, setUsage, clockLocked, unlockClock, resetTiming, remainingOf }: ParentProps) {
  return <div className="col gap16">
    {clockLocked && <div className="p-card wide"><b>⏰ 时间锁定中</b><p className="hint">检测到平板时间被调回，今天按「已用完」处理。确认时间正确后可解除。</p><button className="btn" data-testid="unlock-clock" onClick={unlockClock}>解除时间锁定</button></div>}
    <TimeTable profiles={profiles} usage={usage} setUsage={setUsage} clockLocked={clockLocked} unlockClock={unlockClock} remainingOf={remainingOf} />
    {resetTiming && <div className="p-card wide" data-testid="reset-timing-box"><b>计时出错了？</b><p className="hint">把今天所有孩子的已玩时长和临时加时清零，并把时间基准重置为现在（解除时间锁定，删掉「今天之后」的时长记录）。</p><button className="btn ghost" data-testid="reset-timing" onClick={() => { if (confirm('把今天的计时清零并重置时间基准？')) resetTiming(); }}>重置今天的计时</button></div>}
    <div className="p-card"><b>动画</b> <ReduceToggle /><p className="hint">系统开启「减弱动态效果」时也会自动减少动画。</p><PrefetchAnim /><p className="hint">动画素材平时在第一次进入战斗时下载；联网空闲时也会按孩子的年级和学科在后台缓存。</p><OfflineReady /><VoiceOffline /></div>
    <ul className="hint time-rules" data-testid="time-rules">{TIME_RULES.map(t => <li key={t}>{t}</li>)}</ul>
  </div>;
}

function BackupTab() {
  const reloading = useRef(false), [msg, setMsg] = useState<string>(), [modalErr, setModalErr] = useState<string>(), [pending, setPending] = useState<any>(null);
  const [needPin, setNeedPin] = useState(false), [rpin, setRpin] = useState(''), [bsec, setBsec] = useState(''), [busy, setBusy] = useState(false);
  const [mSum, setMSum] = useState<{ profilesAdded: number; levelsUpdated: number; wrongAdded: number; answersAdded: number } | null>(null);
  const impLk = useLockState(LK_IMPORT), pinLk = useLockState(LK_PIN);
  const pendingVal = useMemo(() => (pending ? validateBackup(pending) : null), [pending]);
  const pendingHasVault = useMemo(() => (pending && pendingVal ? !!backupVault(pending, pendingVal.clean.kv as [string, unknown][]) : false), [pending, pendingVal]);
  useEffect(() => { if (pending) { setRpin(''); setBsec(''); setMSum(null); setModalErr(undefined); void currentPin().then(c => setNeedPin(!!c.vault)); } }, [pending]);
  const closePending = () => { if (busy || reloading.current) return; setPending(null); setMSum(null); setBsec(''); setRpin(''); setModalErr(undefined); };
  const checkPin = async (showLeft: boolean) => {
    const r = await verifyWithLock(LK_PIN, false, pinLk.set, () => verifyCurrentPin(rpin));
    if (r.locked || !r.ok) { setModalErr(r.locked || lockLeft(r.lock) > 0 ? '家长密码连错多次，已锁定' : showLeft ? `现在的家长密码不对，还可以试 ${5 - r.lock.fails} 次` : '现在的家长密码不对'); return false; }
    return true;
  };
  const act = async (fn: () => Promise<void>, clearMerge?: boolean) => {
    if (busy || reloading.current) return; setBusy(true); setModalErr(undefined);
    try { await fn(); } catch (e) { setModalErr((e as Error).message); if (clearMerge) setMSum(null); } finally { if (!reloading.current) setBusy(false); }
  };
  const doOverwrite = () => void act(async () => {
    const useB = needPin && (!rpin || pinLk.left > 0) && !!bsec; let fallback = false;
    if (useB) { const e = await verifyBackupKey(pending, bsec, impLk.set); if (e) { setModalErr(e); return; } }
    else if (needPin && rpin) {
      const plk = await loadLock(LK_PIN); if (lockLeft(plk) > 0) { pinLk.set(plk); setModalErr('家长密码连错多次，已锁定'); return; }
      const rOk = await verifyCurrentPin(rpin);
      if (!rOk) {
        if (!bsec && !(await verifyBackupKey(pending, rpin, impLk.set))) fallback = true;
        if (!fallback) { const np = nextLock(plk, false, Date.now()); pinLk.set(np); await saveLock(np, LK_PIN); setModalErr(lockLeft(np) > 0 ? '家长密码连错多次，已锁定' : `现在的家长密码不对，还可以试 ${5 - np.fails} 次`); return; }
      } else { const np = nextLock(plk, true, Date.now()); pinLk.set(np); await saveLock(np, LK_PIN); }
    }
    finishReload(await importAll(pending, (useB || fallback) ? { backupSecret: useB ? bsec : rpin } : { pin: rpin }), '知识勇者_恢复前快照', 'import-restore', 'parent', reloading, setMsg, setModalErr);
  });
  return <div className="col gap16">
    <p>备份包含：孩子档案、星星和进度、错题本、答题记录、难度等级、时长记录、家长导入的题、设置（含家长密码）。</p>
    <div className="row gap16">
      <button className="btn" data-testid="backup-export" onClick={async () => { try { downloadFile(`知识勇者备份_${dayStr()}.json`, JSON.stringify(await exportAll())); void setKV('lastBackupAt', Date.now()).then(() => window.dispatchEvent(new Event(BACKUP_SAVED))); setMsg('已导出备份文件'); } catch (er) { setMsg('导出失败：' + ((er as Error)?.message || er)); } }}>💾 导出备份</button>
      <BackupFileBtn cls="btn ghost" onData={d => { setPending(d); setMsg(undefined); }} onErr={setMsg} />
    </div>
    {msg && <p className="note">{msg}</p>}
    {pending && pendingVal && <RestoreModal title="用备份恢复？" whenId="restore-when" exportedAt={pending.exportedAt} onClose={closePending} busy={busy} err={modalErr} errId="restore-err"
      goId="restore-go" goDisabled={busy || (needPin && (!rpin || pinLk.left > 0) && (!bsec || impLk.left > 0))} onGo={doOverwrite}
      extraBtn={needPin && <button className="btn" data-testid="merge-go" disabled={rpin.length < 4 || busy || pinLk.left > 0} title={rpin.length >= 4 ? '' : '先输入现在的家长密码'} onClick={() => void act(async () => { if (await checkPin(true)) setMSum(await mergePreview(pending, dayStr())); })}>合并…</button>}
      afterErr={<>{mSum && <div className="p-card wide-panel" data-testid="merge-summary"><b>合并预览</b><p>新增孩子档案 {mSum.profilesAdded} 个 · 更新关卡星星 {mSum.levelsUpdated} 关 · 新增错题 {mSum.wrongAdded} 条 · 新增答题记录 {mSum.answersAdded} 条。</p><p className="hint">家长密码、时长设置和今天已用时长保持本机不变。合并前会自动保存当前数据的快照，之后可以「撤销」一次。</p>
        <div className="row gap16"><button className="btn ghost" data-testid="merge-cancel" disabled={busy} onClick={() => setMSum(null)}>取消</button>
          <button className="btn" data-testid="merge-confirm" disabled={busy} onClick={() => void act(async () => { if (!(await checkPin(false))) { setMSum(null); return; } const r = await mergeAll(pending, { pin: rpin, today: dayStr() }); finishReload(r.snapshot, '知识勇者_合并前快照', 'import-merge', 'parent', reloading, setMsg, setModalErr, '已合并，正在重新打开…'); }, true)}>确定合并</button></div></div>}
        <div className="hint restore-when-use" data-testid="restore-when-use">{needPin && <p data-testid="when-merge"><b>合并：</b>这台平板上的进度也想留着，把备份里的加进来时用（要现在的密码）。</p>}<p data-testid="when-overwrite"><b>覆盖恢复：</b>换了新平板或数据丢了，想整个回到备份那天时用。</p></div></>}>
      <p className="hint" data-testid="restore-preview">备份内容：孩子档案 {pendingVal.preview.profiles} 个 · 设置/进度 {pendingVal.preview.kv} 项 · 答题记录 {pendingVal.preview.answers} 条 · 错题 {pendingVal.preview.wrong} 条 · 导入题 {pendingVal.preview.bank} 道{pendingVal.preview.skipped ? ` · 跳过损坏行 ${pendingVal.preview.skipped}` : ''}。恢复前会自动下载一份当前数据的快照。</p>
      <p className="hint" data-testid="restore-pin-note">{needPin ? '验证：下面两个框填一个就行——记得现在的密码填上面；忘了现在的密码，填下面（备份时的密码或那时的恢复码）。' : '这台平板还没有家长密码。'}</p>
      <div className="hint restore-list" data-testid="restore-replace">
        <p data-testid="restore-will-replace"><b>会被替换：</b>档案、星星和进度、错题和答题记录、导入的题、时长设置和以前的时长记录、其他设置{pendingHasVault ? '、家长密码和恢复码（换成备份时的，重设申请也取消）' : ''}。</p>
        <p data-testid="restore-will-keep"><b>会保留：</b>{KEEP_BASE}{pendingHasVault ? '' : '、现在的家长密码和恢复码（备份里没有密码）'}。</p></div>
      {needPin && <label className="row gap8" data-testid="restore-pin-label">现在的家长密码（这台平板现在用的） <PwIn className="" data-testid="restore-pin" disabled={pinLk.left > 0} value={rpin} onChange={e => setRpin(e.target.value)} /></label>}
      {needPin && pinLk.left > 0 && <p className="warn" data-testid="restore-pin-lock">家长密码已锁定，请 {Math.ceil(pinLk.left / 1000)} 秒后再试</p>}
      {needPin && <div className="p-card restore-alt" data-testid="restore-alt"><b>忘了现在的密码？</b><p className="hint">填<b>备份时</b>的家长密码，或那时的 8 位恢复码。</p><p className="hint">连续错 5 次锁 24 小时。</p>
        <Txt className="name-input restore-bsec" data-testid="restore-bsec" disabled={impLk.left > 0} placeholder="备份时的密码或恢复码" value={bsec} onChange={e => setBsec(e.target.value)} />
        {impLk.left > 0 && <p className="warn" data-testid="restore-lock">错太多次了，请 {Math.ceil(impLk.left / 3600e3)} 小时后再试</p>}</div>}
    </RestoreModal>}
    <UndoRestore /><p className="hint">iPad：「添加到主屏幕」的 App 与 Safari 的数据是分开的，换设备或清理浏览器前请先导出备份。</p><InstallHelp />
  </div>;
}
function UndoRestore() {
  const [snap, setSnap] = useState<any>(), [busy, setBusy] = useState(false);
  useEffect(() => { void getKV('snapshot:last').then(setSnap); }, []);
  if (!snap) return null;
  const d = new Date(snap.exportedAt ?? ''), at = isNaN(+d) ? '上一次' : d.toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return <button className="btn ghost" data-testid="undo-restore" disabled={busy} onClick={async () => { if (busy || !confirm('撤销上一次恢复，回到恢复前的数据？')) return; setBusy(true); try { await importAll(snap, { trusted: true }); await setKV('snapshot:last', undefined); logReload('undo-restore', 'parent'); location.reload(); } catch { setBusy(false); } }}>↩ 撤销恢复 / 合并（回到 {at} 的数据）</button>;
}

function PinTab({ settings, setSettings }: ParentProps) {
  const [step, setStep] = useState<'menu' | 'old' | 'new' | 'confirm' | 'verify' | 'done'>('menu'), [n1, setN1] = useState(''), [err, setErr] = useState<string>();
  const [plk, setPlk] = useState<LockState>(EMPTY_LOCK), [forgot, setForgot] = useState<'forgot' | 'rec'>(), [viaChange, setViaChange] = useState(false);
  const vTry = useRef(0), padRef = useRef<HTMLDivElement>(null), run = useBusy(), latestS = useRef(settings); latestS.current = settings;
  useEffect(() => { if (step !== 'menu' && step !== 'done') padRef.current?.scrollIntoView?.({ block: 'start' }); }, [step]);
  useEffect(() => { void loadLock(LK_PIN).then(setPlk); }, [step, forgot]);
  const pleft = lockLeft(plk);
  const plockMsg = step === 'old' && pleft > 0 ? <LockLeft lk={plk} k={LK_PIN} onEnd={n => { setPlk(n); setErr(undefined); }} text={PIN_LOCK_TXT} /> : undefined;
  const toggles = <div className="p-card"><label className="toggle"><input type="checkbox" data-testid="switch-nopin" checked={!!settings.switchNoPin} onChange={e => setSettings({ ...settings, switchNoPin: e.target.checked })} /> 切换档案 / 切换年级不用密码（默认关：每次换另一个孩子的档案或换年级都要家长密码，防止换档案躲时长）</label></div>;
  if (__DEV_NO_PIN__) return <div className="p-card" data-testid="dev-no-pin"><p className="hint">本地开发服务已关闭家长密码（已自动清除浏览器内保存的家长密码，正式构建仍启用家长密码保护）。</p></div>;
  if (forgot) return <ParentGate settings={settings} initialMode={forgot} onRequestReset={() => setSettings({ ...latestS.current, pinReset: newPending(Date.now()) })} onRecConfirmed={() => setSettings({ ...latestS.current, recConfirmed: true })}
    onSetPin={(h, hint, rec) => { if (h) setSettings({ ...latestS.current, pinHash: h, pinHint: hint ?? latestS.current.pinHint, pinRec: rec ?? latestS.current.pinRec, ...(rec ? { recConfirmed: false } : {}), ...(rec && latestS.current.pinReset ? { pinReset: undefined, pinResetDoneAt: Date.now() } : {}) }); }}
    onOk={() => { setViaChange(false); setForgot(undefined); setStep('done'); }} onCancel={() => setForgot(undefined)} />;
  const changeBtn = <button className="btn" data-testid="pintab-change" onClick={() => { setStep('old'); setErr(undefined); setN1(''); vTry.current = 0; }}>修改家长密码…</button>;
  if (step === 'done') return <div className="col gap16 pin-tab-body"><p className="note" data-testid="pintab-done">✔ 密码已修改</p><RecGen settings={settings} setSettings={setSettings} afterChange={viaChange} />{changeBtn}{toggles}<HintEdit settings={settings} setSettings={setSettings} /></div>;
  if (step === 'verify') return <div className="pintab-pad" ref={padRef} data-testid="pintab-verify"><PinPad title="再输一次刚设的密码试试" hint="确认记住了（这一步输错不计次数）" error={err} onSubmit={async p => {
    const st = await getKV<{ pinHash?: string }>('settings'); if (await verifyPin(p, st?.pinHash ?? latestS.current.pinHash)) { setErr(undefined); setViaChange(true); setStep('done'); return; }
    vTry.current++; setErr(`和刚才设置的密码不一样（设置时可能按错了）。可以再试一次，或点「重新设置」。`); }}
    extra={<button className="link-btn" data-testid="pintab-verify-reset" onClick={() => { setErr(undefined); setN1(''); setStep('new'); }}>重新设置</button>} /></div>;
  if (step !== 'menu') return <div className="pintab-pad" ref={padRef}><button className="chip" data-testid="pintab-close" aria-label="关闭" onClick={() => { setStep('menu'); setErr(undefined); setN1(''); }}>✕ 不改了</button>
    <PinPad title={step === 'old' ? '输入旧密码' : step === 'new' ? '输入新密码' : '再输入一次新密码'} hint="请输入 4–6 位数字" error={plockMsg ?? err} disabled={step === 'old' && pleft > 0} onSubmit={submitPin} /></div>;
  return <div className="col gap16 pin-tab-body">{toggles}<HintEdit settings={settings} setSettings={setSettings} /><RecGen settings={settings} setSettings={setSettings} />
    <div className="row gap16"><button className="link-btn" data-testid="pintab-forgot" onPointerUp={e => { if (e.pointerType !== 'mouse') { e.preventDefault(); setViaChange(false); setForgot('forgot'); } }} onClick={() => { setViaChange(false); setForgot('forgot'); }}>忘记密码</button>
      {settings.pinRec && <button className="link-btn" data-testid="pintab-rec" onClick={() => { setViaChange(false); setForgot('rec'); }}>用恢复码</button>}</div>{changeBtn}</div>;
  async function submitPin(p: string) {
    await run(async () => {
      if (step === 'old') {
        const r = await verifyWithLock(LK_PIN, false, setPlk, () => verifyCurrentPin(p, latestS.current.pinHash)); if (r.locked) return;
        if (r.ok) { setStep('new'); setErr(undefined); } else setErr(lockFailMsg(r.lock, '旧密码')); return;
      }
      if (step === 'new') { if (!validPin(p)) { setErr('4–6 位数字'); return; } setN1(p); setStep('confirm'); setErr(undefined); return; }
      if (p !== n1) { setErr('两次不一致'); setStep('new'); return; }
      setSettings({ ...latestS.current, pinHash: await makePinHash(p) }); markPinSet();
      const chk = await checkPinSaved(p); if (!chk.ok) { logErr('pin-selfcheck', chk.bad.join(',')); setErr('新密码没有存好（存下来的和刚输入的对不上），请重新输入新密码；如果一直这样，请先导出备份再刷新页面。'); setStep('new'); return; }
      vTry.current = 0; setErr(undefined); setStep('verify');
    });
  }
}

const OLD_HINT_QUESTIONS = ['孩子的小名是？', '家里宠物/玩偶的名字是？', '孩子的生日（如 0612）是？'];
function HintQ({ q, setQ }: { q: string; setQ: (q: string) => void }) {
  const [own, setOwn] = useState(!!q && !HINT_QUESTIONS.includes(q));
  return <div className="col gap8">{HINT_QUESTIONS.map(x => <label key={x} className="toggle-line"><input type="radio" checked={!own && q === x} onChange={() => { setOwn(false); setQ(x); }} /> {x}</label>)}
    <label className="toggle-line"><input type="radio" data-testid="hint-own" checked={own} onChange={() => { setOwn(true); setQ(''); }} /> 自己写问题</label>
    {own && <Txt data-testid="hint-own-q" placeholder="写一个孩子不知道答案的问题" value={q} maxLength={40} onChange={e => setQ(e.target.value)} />}</div>;
}
function HintEdit({ settings, setSettings, forced }: SetProps & { forced?: boolean }) {
  const [open, setOpen] = useState(!!forced), [q, setQ] = useState(''), [a, setA] = useState(''), [done, setDone] = useState(false);
  if (!open) return <div className="p-card"><b>找回问题</b><p className="hint">{done ? '✔ 找回问题已修改。' : settings.pinHint ? `现在的问题：${hintQText(settings.pinHint.q)}（答案只存了指纹）` : '还没有找回问题。'}</p><button className="btn ghost" data-testid="hint-edit" onClick={() => { setOpen(true); setQ(''); setA(''); }}>修改找回问题</button></div>;
  return <div className="p-card wide-panel" data-testid="hint-edit-box"><b>修改找回问题</b><p className="hint">别选孩子也知道答案的问题。</p><HintAnswerFields q={q} setQ={setQ} a={a} setA={setA} a1Id="hint-edit-answer" />
    <div className="row gap16"><button className="btn" data-testid="hint-edit-ok" disabled={!q.trim() || !normAnswer(a)} onClick={async () => { setSettings({ ...settings, pinHint: { q: hintQText(q), a: await makePinHash(normAnswer(a)) } }); setOpen(false); setDone(true); }}>保存</button><button className="btn ghost" onClick={() => setOpen(false)}>取消</button></div></div>;
}
function RecTypeBack({ code, onConfirmed, onLater, doneId = 'rec-done' }: { code: string; onConfirmed: () => void; onLater: () => void; doneId?: string }) {
  const [v, setV] = useState(''), ok = normCode(v) === code;
  return <div className="rec-typeback" data-testid="rec-typeback"><p className="hint">抄好后，请把恢复码再输入一遍确认：</p>
    <Txt data-testid="rec-type" placeholder="再输入一遍 8 位恢复码" value={v} maxLength={12} onChange={e => setV(e.target.value)} /><CodeCount v={v} />
    {v && !ok && normCode(v).length >= 8 && <p className="warn">和上面的不一样，请对照再输一遍</p>}
    <div className="row gap16"><button className="btn" data-testid="rec-type-ok" disabled={!ok} onClick={onConfirmed}>确认已抄好</button><button className="btn ghost" data-testid={doneId} onClick={onLater}>稍后</button></div></div>;
}
export function RecGen({ settings, setSettings, prompt, afterChange }: SetProps & { prompt?: boolean; afterChange?: boolean }) {
  const [code, setCode] = useState(''), [kept, setKept] = useState(false), [ask, setAsk] = useState(false), [pin, setPin] = useState(''), [pinErr, setPinErr] = useState<string>(), [busy, setBusy] = useState(false);
  const [plk, setPlk] = useState<LockState>(EMPTY_LOCK);
  useEffect(() => { if (ask) void loadLock(LK_PIN).then(setPlk); }, [ask]);
  const pleft = lockLeft(plk);
  if (code) return <div className="p-card" data-testid="recgen-code"><b>新的恢复码（只显示这一次）</b><div className="rec-code" data-testid="rec-code">{code.slice(0, 4)} {code.slice(4)}</div><p className="hint">请抄在纸上或拍照保存，别让孩子看到。旧的恢复码已作废。</p>
    <RecTypeBack code={code} doneId="recgen-done" onConfirmed={() => { setSettings({ ...settings, recConfirmed: true }); setCode(''); }} onLater={() => setCode('')} /></div>;
  const gen = async () => { const c = makeRecoveryCode(); setSettings({ ...settings, pinRec: await makePinHash(c), recPrompted: true, recConfirmed: false }); setCode(c); setPin(''); setPinErr(undefined); setKept(true); };
  if (afterChange && settings.pinRec && !kept) return <div className="p-card rec-after" data-testid="rec-after-change"><p>原来的恢复码仍然有效。如果担心恢复码被别人看到过，可以重新生成。</p>
    <div className="row gap16"><button className="btn" data-testid="rec-keep" autoFocus onClick={() => setKept(true)}>保留</button><button className="btn ghost" data-testid="rec-regen" onClick={() => void gen()}>重新生成</button></div></div>;
  if (prompt) return settings.pinHash && !settings.pinRec && !settings.recPrompted ? <div className="yellow-bar" data-testid="recgen-prompt">🔑 你的家长密码是在有「恢复码」之前设置的。生成一个恢复码，忘记密码时能马上重设。<button className="chip" data-testid="recgen-now" onClick={gen}>现在生成</button><button className="chip" data-testid="recgen-later" onClick={() => setSettings({ ...settings, recPrompted: true })}>以后再说</button></div> : null;
  return <div className="p-card"><b>恢复码</b><p className="hint">{settings.pinRec ? '已设置恢复码（只存了指纹，原文看不到）。忘了或丢了可以重新生成，旧的会作废。' : '还没有恢复码。'}</p>
    {!!settings.pinRec && !settings.recConfirmed && !ask && <p className="warn" data-testid="rec-unconfirmed">⚠ 恢复码还没有确认抄好。找不到的话请重新生成一个并抄下来（要先输入现在的家长密码）。</p>}
    {ask ? <div className="row gap16 wrap" data-testid="recgen-ask"><span className="warn">重新生成：旧的恢复码会立刻作废。请先输入现在的家长密码：</span>
      <PwIn data-testid="recgen-pin" disabled={pleft > 0} value={pin} maxLength={6} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setPinErr(undefined); }} />
      <button className="btn danger" data-testid="recgen-confirm" disabled={pin.length < 4 || pleft > 0 || busy} onClick={async () => {
        if (busy) return; setBusy(true); setPinErr(undefined);
        try {
          const r = await verifyWithLock(LK_PIN, false, setPlk, () => verifyCurrentPin(pin, settings.pinHash)); if (r.locked) return;
          if (!r.ok) { setPin(''); setPinErr(lockFailMsg(r.lock, '密码')); return; }
          setAsk(false); await gen();
        } finally { setBusy(false); }
      }}>确定重新生成</button><button className="btn ghost" data-testid="recgen-cancel" onClick={() => { setAsk(false); setPin(''); setPinErr(undefined); }}>取消</button>
      {pleft > 0 ? <p className="warn"><LockLeft lk={plk} k={LK_PIN} onEnd={n => { setPlk(n); setPinErr(undefined); }} text={PIN_LOCK_TXT} /></p> : pinErr && <p className="warn">{pinErr}</p>}</div>
      : <button className="btn ghost" data-testid="recgen" onClick={() => settings.pinRec ? setAsk(true) : void gen()}>{settings.pinRec ? '重新生成恢复码' : '生成恢复码'}</button>}</div>;
}

const ReportTbl = ({ head, rows, testid }: { head: string[]; rows: (string | number)[][]; testid?: string }) =>
  <table className="report-table" data-testid={testid}><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>;
function ReportTab({ profiles, bank, currentPid }: ParentProps) {
  const [pid, setPid] = useState((currentPid && profiles.some(x => x.id === currentPid) ? currentPid : undefined) ?? profiles[0]?.id);
  const [data, setData] = useState<{ a: AnswerRecord[]; w: WrongEntry[]; ru: Rollup }>();
  useEffect(() => { if (!pid) return; let dead = false; setData(undefined); void Promise.all([answersOf(pid), wrongOf(pid), rollupOf(pid)]).then(([a, w, ru]) => { if (!dead) setData({ a, w, ru }); }); return () => { dead = true; }; }, [pid]);
  const pct = (a: number, b: number) => b ? Math.round(a / b * 100) + '%' : '—';
  const sum = useMemo(() => {
    if (!data) return null;
    const since = Date.now() - 7 * 864e5, today = dayStr();
    const by = new Map<string, { n: number; ok: number; n7: number; ok7: number }>(), units = new Map<string, { n: number; ok: number }>();
    let okTotal = 0, n7 = 0, due = 0, box3 = 0;
    for (const r of data.a) {
      const q = bank.byKey.get(r.questionId), sub = r.subject ?? q?.subject ?? '其他';
      if (r.correct) okTotal++; if (r.at >= since) n7++;
      const e = by.get(sub) ?? { n: 0, ok: 0, n7: 0, ok7: 0 }; e.n++; if (r.correct) e.ok++; if (r.at >= since) { e.n7++; if (r.correct) e.ok7++; } by.set(sub, e);
      const u = q ? `${sub} · ${q.unit ?? q.tags?.[0] ?? ''}` : ''; if (u) { const x = units.get(u) ?? { n: 0, ok: 0 }; x.n++; if (r.correct) x.ok++; units.set(u, x); }
    }
    for (const e of data.w) { if (e.due <= today) due++; if (e.box === 3) box3++; }
    const weak = [...units].filter(([, x]) => x.n >= 3 && x.ok / x.n < 0.8).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n).slice(0, 5);
    const m = rollupAdd(data.ru, data.a, r => bank.byKey.get(r.questionId)?.subject ?? '其他');
    const monthly = Object.keys(m).sort().reverse().flatMap(mo => Object.entries(m[mo]).map(([sub, e]) => [mo, sub, e.n, pct(e.ok, e.n)]));
    return { okTotal, n7, byRows: [...by].map(([s, e]) => [s, e.n, pct(e.ok, e.n), pct(e.ok7, e.n7)]), weak, due, box3, monthly };
  }, [data, bank]);
  if (!profiles.length) return <p>还没有孩子档案。</p>;
  const g = profiles.find(x => x.id === pid)?.grade, b = g && !g.startsWith('K') ? bandOf(g) : null;
  return <div className="col gap16" data-testid="report">
    <div className="row gap16 wrap">{profiles.map(p => <button key={p.id} className={`chip ${p.id === pid ? 'on' : ''}`} data-testid={'report-' + p.id} onClick={() => setPid(p.id)}>{p.avatar} {p.name}</button>)}</div>
    {!data || !sum ? <p>加载中…</p> : <>
      <p>累计答题 {data.a.length} 题 · 正确率 {pct(sum.okTotal, data.a.length)} · 近 7 天 {sum.n7} 题</p>
      <ReportTbl head={['科目', '答题', '正确率', '近 7 天正确率']} rows={sum.byRows} />
      {sum.weak.length > 0 && <><h3>需要加强（至少 3 题）</h3><ul>{sum.weak.map(([u, x]) => <li key={u}>{u}：{pct(x.ok, x.n)}（{x.n} 题）</li>)}</ul></>}
      <h3>错题本</h3><p data-testid="report-wrong">共 {data.w.length} 题 · 今天待复习 {sum.due} · 已掌握中（第 3 盒）{sum.box3}</p>
      <h3>月度汇总</h3>{sum.monthly.length ? <ReportTbl testid="report-monthly" head={['月份', '科目', '答题', '正确率']} rows={sum.monthly} /> : <p>暂无</p>}
      <p className="hint">答题明细保留 180 天，更早的按月份×科目汇总保存。</p>
      {g?.startsWith('K') && <div className="p-card" data-testid="report-star-rules-k"><b>⭐ {GRADE_LABEL[g].replace('幼儿园', '')}的星星怎么得</b>
        <p className="hint">{STAR_RULES_K.replace(/　/g, '；')}（「第一次就答对」= 这道题第一次就点对；点错后再试对的、看了示范的不算）。</p>
        <p className="hint">同一关每天从第 3 次起不再加星，地图上保留这一关的最佳星星（只升不降）。这时结算页只说一句「{K_NOSTAR_TEXT}」，不写规则；同一关第 2 次玩完照常加星，结算页说「{K_AGAIN_TEXT}」。</p></div>}
      {b && <div className="p-card" data-testid="report-star-rules"><b>⭐ 星星怎么得</b>
        {b === 'J' ? <><p className="hint">普通关：{starRulesFor(b, 'normal')}</p><p className="hint">精英 / Boss 关：{starRulesFor(b, 'boss')}</p></> : <p className="hint">{starRulesFor(b)}</p>}
        <p className="hint">{STAR_NOTE}</p></div>}</>}</div>;
}
function InstallHelp() {
  const dp = useInstallPrompt(), [msg, setMsg] = useState('');
  return <div className="p-card" data-testid="install-help"><b>📲 安装到主屏幕 / 桌面</b>
    {isStandalone() ? <p>✅ 已经是安装后的 App 模式。</p> : <>
      {isIOS() ? <p data-testid="install-help-ios"><IosSteps /></p>
        : dp ? <button className="btn" data-testid="install-now" onClick={() => { void promptInstall().then(ok => setMsg(ok ? '✅ 已安装' : '没有安装。可以再点一次，或按下面的步骤手动安装。')); }}>现在安装</button>
        : <p className="hint" data-testid="install-no-prompt">浏览器现在没有提供一键安装（例如刚取消过，或已经装过），请按下面的步骤手动安装：</p>}
      {msg && <p className="hint" data-testid="install-msg">{msg}</p>}
      <ul className="hint">{INSTALL_STEPS.map(t => <li key={t}>{t}</li>)}</ul></>}</div>;
}

export function GateRestore() {
  const reloading = useRef(false), [data, setData] = useState<any>(null), [sec, setSec] = useState(''), [msg, setMsg] = useState<string>(), [busy, setBusy] = useState(false);
  const impLk = useLockState(LK_IMPORT);
  return <div className="gate-restore">
    <BackupFileBtn cls="link-btn" btnId="gate-restore" fileId="gate-restore-file" onData={d => { setData(d); setMsg(undefined); }} onErr={setMsg} />
    <p className="gate-restore-note" data-testid="gate-restore-note">忘了密码也能用：选备份文件，输入备份时的家长密码或恢复码，用备份覆盖这台设备的数据。</p>
    {msg && !data && <p className="warn" data-testid="gate-restore-msg">{msg}</p>}
    {data && <RestoreModal title="从备份恢复（覆盖）" whenId="gate-restore-when" boxId="gate-restore-box" exportedAt={data.exportedAt} busy={busy} err={msg} errId="gate-restore-msg"
      onClose={() => { if (!busy && !reloading.current) setData(null); }} goId="gate-restore-go" goDisabled={!sec || impLk.left > 0 || busy} onGo={async () => {
        if (busy || reloading.current) return; setBusy(true);
        try {
          const e = await verifyBackupKey(data, sec, impLk.set); if (e) { setMsg(e); return; }
          finishReload(await importAll(data, { backupSecret: sec }), '知识勇者_恢复前快照', 'import-restore', 'gate', reloading, setMsg);
        } catch (er) { setMsg((er as Error).message); } finally { if (!reloading.current) setBusy(false); }
      }}>
      <p><b>会被替换：</b>档案、星星和进度、错题和答题记录、导入的题、时长设置和以前的时长记录、其他设置、家长密码和恢复码（换成备份时的）。<br /><b>会保留：</b>{KEEP_BASE}。</p>
      <p className="hint">这里只能整份恢复；「合并」要先在家长页里输入现在的家长密码。</p>
      <Txt className="name-input restore-bsec" data-testid="gate-restore-sec" disabled={impLk.left > 0} placeholder="备份时的密码或恢复码" value={sec} onChange={e => setSec(e.target.value)} />
      {impLk.left > 0 && <p className="warn" data-testid="gate-restore-lock">错太多次了，请 {Math.ceil(impLk.left / 3600e3)} 小时后再试（只算游戏开着的时间）</p>}
    </RestoreModal>}
  </div>;
}
export function CodeCount({ v }: { v: string }) {
  const c = normCode(v); if (!v) return null;
  return <small className="hint code-count" data-testid="rec-count">已输入 {Math.min(c.length, 8)}/8 位{c ? `：${c.slice(0, 4)} ${c.slice(4, 8)}`.trimEnd() : ''}{c.length < 8 ? `，还差 ${8 - c.length} 位` : c.length > 8 ? `（多了 ${c.length - 8} 位）` : ''}</small>;
}
function LockLeft({ lk, k, onEnd, text }: { lk: LockState; k: string; onEnd: (n: LockState) => void; text: (sec: number) => string }) {
  const [l, setL] = useState(lk), lRef = useRef(lk), end = useRef(onEnd); end.current = onEnd;
  useEffect(() => { setL(lk); lRef.current = lk; }, [lk]);
  useEffect(() => {
    let alive = true, ready = false, last = performance.now();
    void loadLock(k).then(x => { if (!alive) return; ready = true; const now = Date.now(); if (lockLeft(x, now) < lockLeft(lRef.current, now)) { lRef.current = x; setL(x); if (!lockLeft(x, now)) end.current(x); } });
    const t = setInterval(() => {
      const p = performance.now(), dt = p - last; last = p;
      if (!ready || isRestoring() || !isActiveTab() || document.visibilityState !== 'visible') return;
      const cur = lRef.current; if (!lockLeft(cur)) return;
      const n = tickLock(cur, dt, Date.now()); lRef.current = n; setL(n); void saveLock(n, k); if (!lockLeft(n)) end.current(n);
    }, 1000);
    return () => { alive = false; clearInterval(t); };
  }, [k]);
  return <span data-testid={'lock-left-' + k}>{text(Math.ceil(lockLeft(l) / 1000))}</span>;
}
export function VolChips({ vols, volumes, onVol, onAll }: { vols: [string, number][]; volumes: string[] | null; onVol: (v: string) => void; onAll: () => void }) {
  const all = !volumes;
  return <div className="row gap16 wrap vol-chips">
    <button className={`chip vol-all-chip ${all ? 'on' : ''}`} data-testid="vol-all" aria-pressed={all} onClick={onAll}>{all ? '✓ ' : ''}全部册别</button>
    <span className="vol-sep" aria-hidden="true" />
    {vols.map(([v, n]) => { const on = all || volumes.includes(v); return <button key={v} className={`chip ${all ? 'in-all' : on ? 'on' : ''}`} data-testid={'vol-' + v} aria-pressed={on} onClick={() => onVol(v)}>{v}（{n}）{all && <small className="in-all-tag">含在全部里</small>}</button>; })}
    {all && <small className="hint" data-testid="volnote-all">现在是〔全部册别〕：以后题库新增的册别也会自动出题。点某一册 = 去掉这一册。</small>}
  </div>;
}
