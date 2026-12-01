import 'fake-indexeddb/auto';
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage ??= {
  get length() { return mem.size; },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setKV, getKV, importAll, mergeAll, BackupSecretError } from '../src/db';
import { setRestoring, setInactive } from '../src/runtimeFlags';
import { loadLock, saveLock, nextLock, tickActiveLocks, lockLeft, makePinHash, LK_PIN, LK_HINT, LK_IMPORT, PIN_MARK } from '../src/game/pin';
import { cleanKv } from '../src/game/sanitize';
import { readLocal } from '../src/game/pinVault';
import { buildChapters, migrateStars } from '../src/game/levels';
import levelAliases from '../src/game/levelAliases.json';
import { editRev, judge, loadBank, normalize, parseNum, sameAsBuiltin, validateQuestion, type Question } from '../src/game/questions';
import { isPureNumber, numTypeable } from '../src/game/inputKind';
import { toggleMinus, physKey } from '../src/game/keypad';
import { csvToQuestions } from '../src/game/csv';
import { bossWeak, newRound, resolveRound } from '../src/game/rounds';
import { bandConfig } from '../src/game/grades';
import { FOCUS_MAX, SKILL } from '../src/game/balance';
import { cardTacticalTag, upcomingIntents, tacticalAdvice } from '../src/game/tactics';
import { drawNext } from '../src/game/draw';
import { newTier } from '../src/game/consolidate';
import { computeVisibility, isHiddenBy } from '../src/game/visibility';
import { onReviewRight, wrongStale } from '../src/game/wrongbook';
import { termQuestions } from '../src/game/kinderTerm';
import { newBattle, resolveCorrect } from '../src/game/battle';
import { ringTag, newRoll, skillsFor } from '../src/game/skills';
import { PUPS, SCIFI } from '../src/game/characters';
import { cleanSettings, cleanProfiles } from '../src/game/sanitize';
import { cacheVoiceForOffline, voiceStatus } from '../src/offlineCache';
import { isSpeaking, playBuf, playRecorded, setAudioPrefs } from '../src/tts';
import { Tex, mathChunks } from '../src/Tex';
import { ResultScreen } from '../src/ui/Screens';
import { hurtNote } from '../src/ui/RoundBattle';
import { Director } from '../src/fx/director';

const memLevelQ = (id: string, subject: string, volume: string, unit: string, grade = '3'): Question =>
  normalize({ id, grade, subject, volume, unit, type: '选择', status: '已通过', question: `Q ${id}`, options: [{ text: 'A' }, { text: 'B' }], answer: 'A' });

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setAudioPrefs({ tts: true, sfx: true });
  setInactive(false);
  setRestoring(false);
  localStorage.clear();
});

describe('Round 2 regression tests: cross-locale levels & aliases', () => {
  it('buildChapters uses deterministic locale-independent ordering and transitive aliases', () => {
    const qs = [
      memLevelQ('A-001', '科学', '三年级上册', '第1单元', '3'),
      memLevelQ('A-002', '数学', '一年级上册', '第1单元', '1'),
      memLevelQ('A-003', '英语', '一年级上册', '第1单元', '1'),
      memLevelQ('Y1-033', '语文', '一年级上册', '第1单元', '1'),
    ];
    const chs = buildChapters(qs);
    expect(chs.map(c => c.subject)).toEqual(['数学', '语文', '英语', '科学']);
    // levelAliases.json has transitive entries and all 14 |VB| locale aliases
    const expectedVb = [
      '诗词|VB|1:S1-012', '诗词|VB|2:S2-006', '语文|VB|3:Y3-022', '科学|VB|3:K3-027',
      '科学|VB|3:K3-010', '科学|VB|4:K4-021', '科学|VB|4:K4-013', '语文|VB|5:Y5-066',
      '语文|VB|5:Y5-032', '科学|VB|5:K5-035', '科学|VB|5:K5-011', '科学|VB|6:K6-013',
      '科学|VB|6:K6-011', '英语|VB|K1:KE-001',
    ];
    for (const k of expectedVb) {
      expect((levelAliases as Record<string, string[]>)[k]).toBeDefined();
    }
    expect(readFileSync('src/game/levels.ts', 'utf8')).toContain("localeCompare(ck(b), 'en')");

    // Transitive multi-hop star migration via expanded aliases (语文 needs >= SHORT_CN=3 questions)
    const ch1 = buildChapters([
      memLevelQ('Y1-033', '语文', '一年级上册', '第1单元', '1'),
      memLevelQ('Y1-034', '语文', '一年级上册', '第1单元', '1'),
      memLevelQ('Y1-035', '语文', '一年级上册', '第1单元', '1'),
    ]);
    const lv = ch1[0].levels[0];
    expect(lv.aliases).toContain('语文|N|1:Y1-097');
    const migrated = migrateStars([lv], { '语文|N|1:Y1-097': 3 });
    expect(migrated?.[lv.id]).toBe(3);
  });
});

describe('Round 2 regression tests: numeric parsing, inputKind, keypad & CSV', () => {
  it('parseNum & inputKind parity rejects Unicode powers and unparseable forms cleanly', () => {
    expect(parseNum('2³')).toBeNull();
    expect(parseNum('10²')).toBeNull();
    expect(parseNum('2×10³')).toBe(2000);
    expect(parseNum('2×10⁻⁴')).toBeCloseTo(0.0002, 10);
    expect(parseNum('2×100')).toBeNull();
    expect(parseNum('1e2%')).toBeNull();

    expect(isPureNumber('1e+4')).toBe(true);
    expect(numTypeable('1e+4', true)).toBe(false);
    expect(isPureNumber('2³')).toBe(false);
    expect(isPureNumber('2×10³')).toBe(true);
    expect(numTypeable('2×10⁻⁴', true)).toBe(true);
  });

  it('validateQuestion rejects non-finite tolerance', () => {
    const base = { id: 'T-1', grade: 7, subject: '数学', type: '填空', question: '1+1=?', answer: '2' };
    expect(validateQuestion({ ...base, tolerance: 'NaN' })).toContain('tolerance 应为非负数');
    expect(validateQuestion({ ...base, tolerance: Infinity })).toContain('tolerance 应为非负数');
    expect(validateQuestion({ ...base, tolerance: 0 })).toEqual([]);
  });

  it('keypad toggleMinus handles /- and physKey maps E / KeyE', () => {
    expect(toggleMinus('1/-2')).toBe('1/2');
    expect(toggleMinus('1/2')).toBe('-1/2');
    expect(toggleMinus('1e-3')).toBe('1e3');
    expect(physKey({ key: 'E' }, false)).toBe('e');
    expect(physKey({ key: 'Process', code: 'KeyE' }, false)).toBe('e');
  });

  it('csvToQuestions preserves sparse A-F option slots', () => {
    const csv = 'id,subject,grade,type,question,A,B,C,D,E,F,answer\n'
      + 'Q-1,数学,7,选择,选D,甲,乙,,丁,,,D\n'
      + 'Q-2,数学,7,选择,选F,1,,3,,,6,F\n';
    const qs = csvToQuestions(csv);
    expect(qs[0].options).toHaveLength(4);
    expect(qs[0].options[3].text).toBe('丁');
    expect(qs[1].options).toHaveLength(6);
    expect(qs[1].options[5].text).toBe('6');
    expect(qs[1].options.map((o: { text: string }) => o.text)).toEqual(['1', '', '3', '', '', '6']);
  });
});

describe('Round 2 regression tests: pin locks & restoring guard', () => {
  it('tickActiveLocks decrements active lock remain and loadLock skips write-back during restoring', async () => {
    const now = 1_700_000_000_000;
    await saveLock({ fails: 0, level: 1, until: now + 60_000, remain: 60_000, seenAt: now }, LK_PIN);
    await saveLock({ fails: 0, level: 1, until: now + 120_000, remain: 120_000, seenAt: now, long: true }, LK_HINT);

    await tickActiveLocks(1500, now + 1500);
    const pinAfter = await loadLock(LK_PIN);
    const hintAfter = await loadLock(LK_HINT);
    expect(lockLeft(pinAfter, now + 1500)).toBe(58_500);
    expect(lockLeft(hintAfter, now + 1500)).toBe(118_500);

    // During restore, loadLock must not write localStorage back from IDB
    localStorage.removeItem(LK_PIN);
    await setKV(LK_PIN, { fails: 2, level: 1, until: now + 50_000, remain: 50_000, seenAt: now });
    setRestoring(true);
    const loaded = await loadLock(LK_PIN);
    expect(loaded.fails).toBe(2);
    expect(localStorage.getItem(LK_PIN)).toBeNull();
  });
});

describe('Round 2 regression tests: combat & tactics fixes', () => {
  const asuan = SCIFI.find(c => c.id === 'asuan')!;
  const mo = PUPS.find(c => c.id === 'momo')!;

  it('bossWeak ignores leaked first when all:true', () => {
    expect(bossWeak('11', '地理', { all: true, first: '物理' })).toEqual([undefined, undefined]);
  });

  it('takeHurt applies guardMult after HURT_CAP so guard still mitigates capped counter', () => {
    const baseState = { ...newRound('h', 'normal'), side: 'P' as const, playerHp: 200, playerMax: 200, monsterHp: 200 };
    // heavy(1.5) * wager(1.25) * challenge(1.25) = 2.34375 > HURT_CAP(2)
    const [, unguarded] = resolveRound({ ...baseState, guard: false }, asuan, {
      correct: false, subject: '数学', difficulty: 2, card: 'heavy', wager: true, challenge: true, rng: () => 0.99,
    });
    const [, guarded] = resolveRound({ ...baseState, guard: true }, asuan, {
      correct: false, subject: '数学', difficulty: 2, card: 'heavy', wager: true, challenge: true, rng: () => 0.99,
    });
    expect(guarded.guardUsed).toBe(true);
    expect(unguarded.taken).toBe(Math.round(baseState.def.atk * 2));
    expect(guarded.taken).toBe(Math.round(unguarded.taken * SKILL.guardHurt));
  });

  it('tactics handles empty pattern, monsterHp=0 guard, FOCUS_MAX text, and chargeBroken && rage', () => {
    const s = newRound('h', 'boss');
    expect(upcomingIntents({ ...s, pattern: [] }, 3)).toEqual([]);

    expect(tacticalAdvice({ ...s, monsterHp: 0 }, asuan, { side: 'P', estDealt: 10 })).toBeNull();

    const mState = { ...s, side: 'M' as const, pattern: ['atk' as const], mi: 0, perfectOn: true, focus: FOCUS_MAX };
    expect(tacticalAdvice(mState, asuan, { side: 'M' })?.text).toContain('专注已满');

    const rageBroken = { ...s, side: 'M' as const, pattern: ['heavy' as const], mi: 0, chargeBroken: true, rage: true };
    const adv = tacticalAdvice(rageBroken, asuan, { side: 'M' });
    expect(adv?.text).toContain(`${Math.round(s.def.atk * (s.def.rage ?? 1))}`);
  });

  it('battle.ts applies counter damage before passive heal cap', () => {
    const b0 = newBattle('std', 'normal');
    // At full HP on an attack turn, counter damage drops playerHp first, then MoMo语文 passive heals 3 back
    const [b1, res] = resolveCorrect(b0, mo, 'attack', '语文', 2);
    expect(res.taken).toBeGreaterThan(0);
    expect(res.healed).toBe(Math.min(3, res.taken));
    expect(b1.playerHp).toBe(b0.playerMax - res.taken + res.healed);
  });
});

describe('Round 2 regression tests: draw, visibility, wrongbook & kinderTerm', () => {
  it('drawNext with strictPred: true returns undefined rather than violating pred', () => {
    const multiOnly = [normalize({ id: 'M-1', grade: 7, subject: '数学', volume: '七上', unit: 'U', type: '多选', status: '已通过', question: '选AB', options: [{ text: '1' }, { text: '2' }], answer: 'AB' })];
    const r = drawNext(multiOnly, [], {
      pred: q => q.type !== '多选',
      strictPred: true,
      curated: new Set(),
      tier: newTier(2),
      multi: (xs, pk) => pk(xs.filter(q => q.type !== '多选')),
    });
    expect(r.q).toBeUndefined();
    expect(r.repeat).toBe(true);
  });

  it('visibility.isHiddenBy allows parent-imported new volume even when subject auto-hidden', () => {
    const lowQs = Array.from({ length: 3 }, (_, i) => memLevelQ(`T-${i}`, '地理', '内置不足册', '第1节', '7'));
    const vis = computeVisibility(lowQs);
    expect(vis.hiddenSubj.has('7|地理')).toBe(true);
    expect(isHiddenBy(vis, { grade: '7', subject: '地理', volume: '内置不足册' })).toBe(true);
    expect(isHiddenBy(vis, { grade: '7', subject: '地理', volume: '家长新导入册' })).toBe(false);
    // Force-hidden subject still stays hidden
    expect(isHiddenBy(vis, { grade: '11', subject: '物理', volume: '任意册' })).toBe(true);
  });

  it('wrongbook masters at box>=3 and handles case & numeric equivalence in wrongStale', () => {
    expect(onReviewRight({ id: 'p|k', profileId: 'p', qkey: 'k', subject: '数学', box: 3, due: '2026-01-01', wrongCount: 1, lastAnswer: 'A', addedAt: 1, updatedAt: 1 })).toBeNull();

    const fillWord = normalize({ id: 'E-99', grade: 7, subject: '英语', type: '填空', status: '已通过', question: 'apple', options: [], answer: 'Apple' });
    expect(wrongStale({ lastAnswer: 'apple' }, fillWord)).toBe(true);

    const fillNum = normalize({ id: 'M-99', grade: 7, subject: '数学', type: '填空', status: '已通过', question: '0.5=?', options: [], answer: '1/2' });
    expect(wrongStale({ lastAnswer: '0.5' }, fillNum)).toBe(true);
    expect(wrongStale({ lastAnswer: '0.25' }, fillNum)).toBe(false);
  });

  it('kinderTerm.termQuestions filters ok(q) before checking threshold', () => {
    const q1 = memLevelQ('K1-1', '数数', '小班', '上1', 'K1');
    const q2 = { ...memLevelQ('K1-2', '数数', '小班', '上1', 'K1'), type: '判断' as const, options: [], answer: ['对'] };
    const q3 = memLevelQ('K1-3', '数数', '小班', '上2', 'K1');
    const q4 = memLevelQ('K1-4', '数数', '小班', '上3', 'K1'); // 3 units -> ceil(3/2)=2 units in term 1
    const chs = buildChapters([q1, q2, q3, q4]);
    const stars: Record<string, number> = { [chs[0].levels[0].id]: 1 };
    const byKey = new Map([q1, q2, q3, q4].map(q => [q.key, q]));
    // Done level has 2 raw questions (q1 + q2) which matches n=2, but only 1 passes ok(q) (non-判断),
    // so termQuestions must include the unlocked second unit (q3) to reach 2 valid questions.
    const picked = termQuestions(chs, 1, stars, byKey, q => q.type === '选择', 2, () => 0);
    expect(picked.map(q => q.id).sort()).toEqual(['K1-1', 'K1-3']);
  });
});

describe('Round 2 fix regressions: TTS, Battle, Skills, Draw, Questions, CSV, Wrongbook, Tactics, Tex, PIN/DB, OfflineCache & SW', () => {
  it('tts.ts: playRecorded clears isSpeaking on early miss and playBuf detects short-buffer stall promptly', async () => {
    const pauseSpy = vi.fn();
    vi.stubGlobal('Audio', vi.fn().mockImplementation(function MockAudio() {
      return { play: () => new Promise(() => {}), pause: pauseSpy, volume: 1 };
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: { okKey: 'a.mp3' } }) }));

    const first = playRecorded(['okKey']);
    await new Promise(r => setTimeout(r, 10));
    expect(isSpeaking()).toBe(true);

    const ok = await playRecorded(['missing_key'], true);
    expect(ok).toBe(false);
    expect(pauseSpy).toHaveBeenCalled();
    expect(isSpeaking()).toBe(false);
    await first;

    vi.useFakeTimers();
    const events: string[] = [];
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      destination: {} as AudioNode,
      createBufferSource: () => ({ buffer: null, onended: null, connect() { return this; }, start() {}, stop() {} }) as unknown as AudioBufferSourceNode,
      createGain: () => ({ gain: { value: 1 }, connect() { return {}; } }) as unknown as GainNode,
    };
    const p = playBuf(fakeCtx, { duration: 0.1 }, undefined, ev => events.push(ev));
    await vi.advanceTimersByTimeAsync(260);
    expect(await p).toBe(false);
    expect(events).toContain('stalled');
  });

  it('battle.ts: lethal counter damage prevents passive.heal resurrection', () => {
    const mo = PUPS.find(c => c.id === 'momo')!;
    const s0 = { ...newBattle('std', 'normal'), playerHp: 1, monsterAtk: 10, monsterHp: 100 };
    const [s1, res] = resolveCorrect(s0, mo, 'attack', '语文', 1);
    expect(res.taken).toBeGreaterThanOrEqual(1);
    expect(res.healed).toBe(0);
    expect(s1.playerHp).toBe(0);
    expect(s1.over).toBe('lose');
  });

  it('skills.ts: ringTag applies 3-combo bonus on enemy turn', () => {
    const k = newRoll();
    // Energy 3 + base 1 + combo=2 bonus 1 = 5 -> 'must' even when side is 'M'
    expect(ringTag(k, 'J', '数学', 'M', 3, { combo: 2 })).toBe('must');
    expect(ringTag(k, 'J', '数学', 'M', 3, { combo: 1 })).toBe('cap');
  });

  it('draw.ts: bossDraw respects strictPred: true when allowed is empty', () => {
    const multiOnly = [normalize({ id: 'BM-1', grade: 7, subject: '数学', volume: '七上', unit: 'U', type: '多选', status: '已通过', question: 'AB', options: [{ text: '1' }, { text: '2' }], answer: 'AB' })];
    const r = drawNext(multiOnly, [], {
      pred: q => q.type !== '多选',
      strictPred: true,
      curated: new Set(),
      tier: newTier(2),
      multi: (xs, pk) => pk(xs.filter(q => q.type !== '多选')),
      boss: { wrong: new Set(), fresh3Left: 1 },
    });
    expect(r.q).toBeUndefined();
    expect(r.repeat).toBe(true);
  });

  it('questions.ts & inputKind.ts: parseNum/isPureNumber parity, validateQuestion, normalize & editRev optCols', () => {
    expect(parseNum('1 1/2')).toBe(1.5);
    expect(parseNum('1 1 / 2')).toBe(1.5);
    expect(parseNum('1 2')).toBeNull();
    expect(parseNum('1/0')).toBeNull();
    expect(parseNum('1e309')).toBeNull();
    for (const s of ['1 1/2', '1 1 / 2', '1 2', '1/0', '1e309']) {
      expect(isPureNumber(s), s).toBe(parseNum(s) !== null);
    }

    expect(validateQuestion({ id: 'Q-P', grade: 7, subject: '数学', type: '填空', question: 'x=?', answer: '|' })).toContain('答案为空');
    expect(validateQuestion({ id: 'Q-O', grade: 7, subject: '数学', type: '选择', question: 'x=?', options: 'not-array', answer: 'A' })).toContain('options 必须是数组');

    const normBad = normalize({ id: 'Q-N', grade: 7, subject: '数学', type: '填空', question: 'x=?', options: 'bad', answer: '1', time: Infinity, term: '', semester: '上册' });
    expect(normBad.options).toEqual([]);
    expect(normBad.time).toBeUndefined();
    expect(normBad.term).toBe(1);

    const builtin = normalize({ id: 'Q-I', grade: 4, subject: '数学', type: '选择', question: '图', options: [{ text: '一', image: 'a.webp' }, { text: '二', image: 'b.webp' }], answer: 'A' });
    const reimported = normalize({ id: 'Q-I', grade: 4, subject: '数学', type: '选择', question: '图', options: [{ text: '一' }, { text: '二' }], answer: 'A' });
    expect(sameAsBuiltin(builtin, reimported, { id: 'Q-I', grade: 4, subject: '数学', type: '选择', question: '图', A: '一', B: '二', answer: 'A' })).toBe(true);
    expect(editRev(builtin, ['options'], { img: false, aud: false })).toBe(editRev(reimported, ['options'], { img: false, aud: false }));
  });

  it('csv.ts: omits image/audio when columns absent and accepts tags header', () => {
    const csv = 'id,grade,subject,type,question,A,B,answer,tags\nC-1,4,数学,选择,选A,甲,乙,A,易错|基础';
    const [q] = csvToQuestions(csv);
    expect('image' in q.options[0]).toBe(false);
    expect('audio' in q.options[0]).toBe(false);
    expect(q.tags).toEqual(['易错', '基础']);
  });

  it('wrongbook.ts: wrongStale checks judge(q, a) === full including tolerance', () => {
    const tolQ = normalize({ id: 'T-2', grade: 7, subject: '数学', type: '填空', status: '已通过', question: 'pi', options: [], answer: '3.14', tolerance: 0.01 });
    expect(wrongStale({ lastAnswer: '3.145' }, tolQ)).toBe(true);
    expect(wrongStale({ lastAnswer: '3.20' }, tolQ)).toBe(false);
    const hanQ = normalize({ id: 'C-2', grade: 2, subject: '语文', type: '填空', status: '已通过', question: '填写', options: [], answer: '天地' });
    expect(wrongStale({ lastAnswer: '天地' }, hanQ)).toBe(true);
    expect(wrongStale({ lastAnswer: '天' }, hanQ)).toBe(false);
  });

  it('tactics.ts & RoundBattle.tsx: upcomingIntents resets chargeBroken after heavy, cardTacticalTag guards monsterHp<=0, hurtNote prints cap before guard', () => {
    const asuan = SCIFI.find(c => c.id === 'asuan')!;
    const s = { ...newRound('j', 'boss'), side: 'M' as const, pattern: ['heavy' as const, 'idle' as const, 'heavy' as const], mi: 0, chargeBroken: true };
    const up = upcomingIntents(s, 3);
    expect(up[0].broken).toBe(true);
    expect(up[2].broken).toBe(false);

    const dead = { ...newRound('h', 'normal'), monsterHp: 0 };
    expect(cardTacticalTag(dead, asuan, memLevelQ('H-1', '数学', '高一', 'U', '10'), 'heavy', false)).toBeNull();

    const note = hurtNote({
      ok: false, dealt: 0, hits: [], taken: 28, absorbed: 0, healed: 0, skill: null, energyGain: 0, text: '',
      hurtInfo: { base: 20, parts: [['重击卡', 1.5], ['押注', 1.25], ['挑战', 1.25], ['护体', 0.7]] },
    });
    expect(note).toContain('，最多 ×2');
    expect(note.indexOf('，最多 ×2')).toBeLessThan(note.indexOf('护体'));
  });

  it('Tex.tsx: multi-line display math stays in single katex-display and mathChunks skips \\begin{}/\\left', () => {
    const html = renderToStaticMarkup(createElement(Tex, { text: '$$\\ce{A + B = C}$$' }));
    expect(html.match(/class="katex-display"/g)?.length).toBe(1);
    expect(mathChunks('\\begin{cases} x = 1,\\ y = 2 \\end{cases}')).toHaveLength(1);
    expect(mathChunks('\\left(a,\\ b\\right)')).toHaveLength(1);
  });

  it('pin.ts: saveLock and loadLock skip persistence when isInactive() is true', async () => {
    const now = 1_700_000_000_000;
    const lk0 = { fails: 1, level: 0, until: 0, remain: 0, seenAt: now };
    await saveLock(lk0, LK_PIN);
    setInactive(true);
    await saveLock({ fails: 3, level: 1, until: now + 60_000, remain: 60_000, seenAt: now }, LK_PIN);
    setInactive(false);
    expect((await loadLock(LK_PIN)).fails).toBe(1);

    // During inactive tab, loadLock must not write IDB lock back into localStorage
    localStorage.removeItem(LK_PIN);
    await setKV(LK_PIN, { fails: 4, level: 1, until: now + 60_000, remain: 60_000, seenAt: now });
    setInactive(true);
    const loaded = await loadLock(LK_PIN);
    expect(loaded.fails).toBe(4);
    expect(localStorage.getItem(LK_PIN)).toBeNull();
  });

  it('sanitize.ts & db.ts: malformed hints/hashes dropped, clock preserved in importAll/mergeAll, PIN_MARK removed, LK_IMPORT enforced', async () => {
    const cleaned = cleanSettings({ pinHint: { q: 123, a: 'x' }, pinHash: '', pinRec: 99, volume: 0.5 });
    expect(cleaned?.pinHint).toBeUndefined();
    expect(cleaned?.pinHash).toBeUndefined();
    expect(cleaned?.pinRec).toBeUndefined();
    const cleanedProfs = cleanProfiles([{ id: 'p1', name: 'n', grade: '1', char: 'momo', pinHint: { q: '  ', a: 'x' }, pinVault: { pinHash: '', pinHint: { q: 1, a: '2' } } }]);
    expect(cleanedProfs?.[0].pinHint).toBeUndefined();
    expect(cleanedProfs?.[0].pinVault).toBeUndefined();

    // Clear initial settings & set future local clock + PIN_MARK
    const futureClock = { maxSeen: Date.now() + 3_600_000, locked: false };
    await setKV('settings', {});
    await setKV('profiles', []);
    await setKV('clock', futureClock);
    localStorage.setItem(PIN_MARK, '1');

    const emptyBackup = {
      app: 'zhishi-yongzhe',
      format: 1,
      exportedAt: new Date().toISOString(),
      stores: { kv: [['profiles', []], ['settings', {}]], answers: [], wrong: [], bank: [] },
    };
    await importAll(emptyBackup);
    expect((await getKV<{ maxSeen: number }>('clock'))?.maxSeen).toBe(futureClock.maxSeen);
    expect(localStorage.getItem(PIN_MARK)).toBeNull();

    // Preserved across mergeAll when current PIN is present
    const curHash = await makePinHash('1234', 's1');
    await setKV('settings', { pinHash: curHash });
    await setKV('clock', futureClock);
    await mergeAll(emptyBackup, { pin: '1234', today: '2026-12-01' });
    expect((await getKV<{ maxSeen: number }>('clock'))?.maxSeen).toBe(futureClock.maxSeen);

    // LK_IMPORT locked -> importAll with backupSecret rejects with BackupSecretError (clear 15s restoring window set by mergeAll since test doesn't reload)
    setRestoring(false);
    const bakPin = await makePinHash('5678', 's2');
    const pinBackup = { ...emptyBackup, stores: { ...emptyBackup.stores, kv: [['profiles', []], ['settings', { pinHash: bakPin }]] } };
    const now = Date.now();
    await saveLock({ fails: 5, level: 1, until: now + 60_000, remain: 60_000, seenAt: now }, LK_IMPORT);
    await expect(importAll(pinBackup, { backupSecret: '5678' })).rejects.toBeInstanceOf(BackupSecretError);
  });

  it('offlineCache.ts: cacheVoiceForOffline records failed:1 and schedules retry on manifest or cache open failure', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('document', { baseURI: 'https://example.com/' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('net')));
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue({ keys: async () => [], match: async () => undefined, put: async () => {}, delete: async () => true }) });
    const s1 = await cacheVoiceForOffline();
    expect(s1?.state).toBe('failed');
    expect(s1?.failed).toBe(1);
    expect(s1?.retryAt).toBeGreaterThan(Date.now() - 1000);
    expect(voiceStatus()?.state).toBe('failed');

    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: { a: 'a.mp3' } }) }));
    vi.stubGlobal('caches', { open: vi.fn().mockRejectedValue(new Error('quota')) });
    const s2 = await cacheVoiceForOffline();
    expect(s2?.state).toBe('failed');
    expect(s2?.failed).toBe(1);
    expect(s2?.retryAt).toBeGreaterThan(Date.now() - 1000);
  });

  it('vite.config.ts & public/sw-extra.js: SW runtimeCaching route order, non-overlap, keep-list & maxEntries match public/', () => {
    const v = readFileSync('vite.config.ts', 'utf8');
    const m = v.match(/runtimeCaching:\s*(\[[\s\S]*?\])\s*\},\n/);
    expect(m).toBeTruthy();
    const routes = new Function(`return ${m![1]};`)() as { urlPattern: RegExp; options: { cacheName: string; expiration?: { maxEntries?: number } } }[];
    const monIdx = routes.findIndex(r => r.options.cacheName === 'zy-monsters');
    const animIdx = routes.findIndex(r => r.options.cacheName === 'zy-anim');
    expect(monIdx).toBeGreaterThanOrEqual(0);
    expect(animIdx).toBeGreaterThan(monIdx);

    const k2BossSample = 'https://example.com/art/monsters/k2_boss/anim/m1/idle.webp';
    expect(routes[monIdx].urlPattern.test(k2BossSample)).toBe(true);
    expect(routes[animIdx].urlPattern.test(k2BossSample)).toBe(false);

    const swExtra = readFileSync('public/sw-extra.js', 'utf8');
    for (const r of routes) {
      expect(swExtra).toContain(`'${r.options.cacheName}'`);
    }

    const publicFiles: string[] = [];
    const walkPub = (dir: string, prefix = '/') => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walkPub(p, `${prefix}${n}/`);
        else publicFiles.push(`${prefix}${n}`);
      }
    };
    walkPub('public');
    for (const r of routes) {
      const cap = r.options.expiration?.maxEntries;
      if (!cap) continue;
      const cnt = publicFiles.filter(f => r.urlPattern.test(`https://example.com${f}`)).length;
      expect(cap, `${r.options.cacheName} maxEntries (${cap}) vs files (${cnt})`).toBeGreaterThan(cnt);
    }
  });
});

describe('Round 3 fix regressions', () => {
  it('drawNext with noRepeat: true returns undefined instead of repeating used', () => {
    const rev = normalize({ id: 'R-1', grade: 7, subject: '数学', volume: '七上', unit: 'U', type: '选择', status: '已通过', question: 'Q rev', options: [{ text: 'A' }, { text: 'B' }], answer: 'A' });
    const normQ = normalize({ id: 'N-1', grade: 7, subject: '数学', volume: '七上', unit: 'U', type: '选择', status: '已通过', question: 'Q norm', options: [{ text: 'A' }, { text: 'B' }], answer: 'A' });
    const r = drawNext([rev], [normQ], {
      pred: q => q.id !== 'R-1',
      strictPred: true,
      noRepeat: true,
      curated: new Set(),
      tier: newTier(2),
      multi: (xs, pk) => pk(xs),
    });
    expect(r.q).toBeUndefined();
    expect(r.repeat).toBe(false);
  });

  it('judge respects small scientific-notation tolerances without hardcoded 1e-9 floor', () => {
    const smallQ = normalize({ id: 'S-1', grade: 11, subject: '物理', type: '填空', status: '已通过', question: 'e', options: [], answer: ['8×10^-17', '8e-17'], tolerance: 1e-18 });
    expect(judge(smallQ, '0')).toBe('wrong');
    expect(judge(smallQ, '-1e-9')).toBe('wrong');
    expect(judge(smallQ, '1e-10')).toBe('wrong');
    expect(judge(smallQ, '8.05e-17')).toBe('full');

    const medQ = normalize({ id: 'S-2', grade: 11, subject: '物理', type: '填空', status: '已通过', question: 'k', options: [], answer: ['1×10^-8', '1e-8'], tolerance: 1e-10 });
    expect(judge(medQ, '1.1e-8')).toBe('wrong');
    expect(judge(medQ, '1.005e-8')).toBe('full');

    const zeroQ = normalize({ id: 'S-3', grade: 7, subject: '数学', type: '填空', status: '已通过', question: 'z', options: [], answer: '0' });
    expect(judge(zeroQ, '1e-9')).toBe('wrong');
    expect(judge(zeroQ, '0')).toBe('full');

    const decQ = normalize({ id: 'S-4', grade: 7, subject: '数学', type: '填空', status: '已通过', question: 'g', options: [], answer: '9.8', tolerance: 0.1 });
    expect(judge(decQ, '9.9')).toBe('full');
  });

  it('csvToQuestions & sameAsBuiltin preserve omitted tags column and detect cleared cells', () => {
    const builtin = normalize({
      id: 'CSV-1', grade: 4, subject: '数学', type: '填空', status: '已通过',
      question: '1+1=?', answer: '2', difficulty: 4, tolerance: 1, tags: ['口算'],
    });
    const noTagsCsv = 'id,grade,subject,type,question,answer,difficulty,tolerance,status\nCSV-1,4,数学,填空,1+1=?,2,4,1,已通过';
    const [rowNoTags] = csvToQuestions(noTagsCsv);
    expect('tags' in rowNoTags).toBe(false);
    expect(sameAsBuiltin(builtin, normalize(rowNoTags), rowNoTags)).toBe(true);

    const clearedTolCsv = 'id,grade,subject,type,question,answer,difficulty,tolerance,status\nCSV-1,4,数学,填空,1+1=?,2,4,,已通过';
    const [rowClearedTol] = csvToQuestions(clearedTolCsv);
    expect('tolerance' in rowClearedTol).toBe(true);
    expect(sameAsBuiltin(builtin, normalize(rowClearedTol), rowClearedTol)).toBe(false);

    const clearedDiffStatusCsv = 'id,grade,subject,type,question,answer,difficulty,tolerance,status\nCSV-1,4,数学,填空,1+1=?,2,,1,';
    const [rowClearedDS] = csvToQuestions(clearedDiffStatusCsv);
    expect('difficulty' in rowClearedDS).toBe(true);
    expect('status' in rowClearedDS).toBe(true);
    expect(sameAsBuiltin(builtin, normalize(rowClearedDS), rowClearedDS)).toBe(false);
  });

  it('pin.ts saveLock/loadLock still record wrong attempts after system clock rollback', async () => {
    const future = Date.now() + 600_000;
    const rawFutureLock = { fails: 0, level: 0, until: 0, remain: 0, seenAt: future };
    localStorage.setItem(LK_PIN, JSON.stringify(rawFutureLock));
    await setKV(LK_PIN, rawFutureLock);

    const lk = await loadLock(LK_PIN);
    const next = nextLock(lk, false, Date.now());
    await saveLock(next, LK_PIN);

    const reloaded = await loadLock(LK_PIN);
    expect(reloaded.fails).toBe(1);
    expect((reloaded.seenAt ?? 0)).toBeLessThanOrEqual(Date.now());
  });

  it('pinVault.ts readLocal rejects empty hash and sanitizes malformed hint/rec', () => {
    localStorage.setItem('zy.pinBackup', JSON.stringify({ hash: '' }));
    expect(readLocal()).toBeNull();

    localStorage.setItem('zy.pinBackup', JSON.stringify({ hash: 's2:abc:def', hint: { q: '  ', a: 'x' }, rec: 123 }));
    expect(readLocal()).toEqual({ pinHash: 's2:abc:def' });

    localStorage.setItem('zy.pinBackup', JSON.stringify({ hash: 's2:abc:def', hint: { q: 'Q', a: 'H' }, rec: 'r1' }));
    expect(readLocal()).toEqual({ pinHash: 's2:abc:def', pinHint: { q: 'Q', a: 'H' }, recHash: 'r1' });
  });

  it('public/sw-extra.js calls e.stopImmediatePropagation() before respondWith', () => {
    const swExtra = readFileSync('public/sw-extra.js', 'utf8');
    expect(swExtra).toMatch(/e\.stopImmediatePropagation\(\);\s*e\.respondWith\(/);
  });

  it('ResultScreen shows pause-quit screen when kindergarten child quits during grace time', () => {
    const html = renderToStaticMarkup(createElement(ResultScreen, {
      cfg: bandConfig('K1'),
      c: PUPS[0],
      win: false,
      quit: true,
      timeUp: true,
      forcedTimeUp: false,
      stars: 0,
      correct: 1,
      total: 1,
      newlyMastered: 0,
      onAgain: () => {},
      onMap: () => {},
    }));
    expect(html).toContain('先休息一下，下次再来玩！');
    expect(html).not.toContain('变成你的好朋友啦！');
  });

  it('Keypad keyProps does not clear ptrMap on pointerleave/pointercancel', () => {
    const src = readFileSync('src/ui/common.tsx', 'utf8');
    const m = src.match(/const keyProps = [\s\S]*?apply\(f\);[^\n]*\n\s*\}\);/);
    expect(m).toBeTruthy();
    expect(m![0]).not.toMatch(/onPointerLeave|onPointerCancel/);
    expect(m![0]).toContain('onPointerUp');
    expect(m![0]).toContain('Date.now() - at < 1500');
  });

  it('loadBank falls back blank grade cell to file ctxGrade while preserving 0=K1 and rejecting invalid grades', () => {
    const rows = csvToQuestions('id,grade,subject,type,question,A,B,answer\nB-1,,数学,选择,1+1=?,2,3,A\nB-1,,数学,选择,2+2=?,4,5,A');
    const b = loadBank({ questions: rows }, '题库_3年级.csv');
    expect(b.all).toHaveLength(1);
    expect(b.all[0].grade).toBe('3');
    expect(b.bad).toHaveLength(1);
    expect(b.bad[0].errors).toContain('id 重复');

    const k1Bank = loadBank({ questions: [{ id: 'K-Z', grade: 0, subject: '数数', type: '选择', question: '数', options: [{ text: '1' }, { text: '2' }], answer: 'A' }] });
    expect(k1Bank.all[0].grade).toBe('K1');

    const badBank = loadBank({ questions: [{ id: 'X-99', grade: '99', subject: '数学', type: '选择', question: 'q', options: [{ text: '1' }, { text: '2' }], answer: 'A' }] }, '题库_3年级.csv');
    expect(badBank.all).toHaveLength(0);
    expect(badBank.bad).toHaveLength(1);
  });

  it('Director guards playSkill, healHero, playerAttack & monsterAttack after destroy()', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const appends = vi.fn();
    const fakeEl = {
      style: { setProperty: vi.fn(), opacity: '' },
      classList: { add: vi.fn(), remove: vi.fn() },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
      getAnimations: () => [],
      animate: vi.fn(),
      appendChild: appends,
      querySelector: () => null,
    } as unknown as HTMLElement;
    const fakeCanvas = {
      getContext: () => ({ save() {}, restore() {}, setTransform() {}, clearRect() {} }),
      getBoundingClientRect: () => ({ width: 200, height: 100 }),
      width: 200, height: 100,
    } as unknown as HTMLCanvasElement;
    const d = new Director({ stage: fakeEl, shake: fakeEl, hero: fakeEl, monster: fakeEl, flash: fakeEl, canvas: fakeCanvas });
    d.destroy();
    const sk = skillsFor('P36', '数学')[0];
    await d.playSkill(sk);
    d.healHero(5);
    await d.playerAttack({ subject: '数学', major: '数学', dealt: 10, crit: false, dodge: true });
    await d.monsterAttack(5);
    expect(appends).not.toHaveBeenCalled();
    expect(fakeEl.animate).not.toHaveBeenCalled();
  });

  it('src has zero runtime circular imports and pin/sanitize/db load without TDZ', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(n)) files.push(resolve(p));
      }
    };
    walk('src');
    const graph = new Map<string, string[]>();
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      const deps: string[] = [];
      for (const m of s.matchAll(/(?:import|export)\s+(?!type\b)(?:[\s\S]*?from\s+)?["'](\.[^"']+)["']/g)) {
        const base = resolve(dirname(f), m[1]);
        for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
          if (existsSync(base + ext) && statSync(base + ext).isFile()) { deps.push(base + ext); break; }
        }
      }
      graph.set(f, [...new Set(deps)]);
    }
    const rootLen = resolve('.').length + 1;
    const rel = (p: string) => p.slice(rootLen);
    const cycles: string[] = [];
    const state = new Map<string, number>();
    const stack: string[] = [];
    const dfs = (u: string) => {
      state.set(u, 1); stack.push(u);
      for (const v of graph.get(u) ?? []) {
        if (state.get(v) === 1) cycles.push(stack.slice(stack.indexOf(v)).concat(v).map(rel).join(' -> '));
        else if (!state.get(v)) dfs(v);
      }
      stack.pop(); state.set(u, 2);
    };
    for (const f of files) if (!state.get(f)) dfs(f);
    expect(cycles).toEqual([]);

    const cleaned = cleanKv(LK_PIN, { fails: 99, level: 2, until: 1e308, remain: 1e308 }) as { fails: number; remain: number };
    expect(cleaned).toBeDefined();
    expect(cleaned.fails).toBe(4);
    expect(cleaned.remain).toBeLessThanOrEqual(15 * 60_000);
  });
});
