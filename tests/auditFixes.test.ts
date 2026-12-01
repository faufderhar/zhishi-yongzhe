import 'fake-indexeddb/auto';
const mem = new Map<string, string>();
(globalThis as any).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

import { describe, it, expect, vi, afterEach } from 'vitest';
import { sha256Hex, makePinHash, verifyPin, loadLock, saveLock, nextLock, lockLeft, LK_PIN } from '../src/game/pin';
import { backupVault, mergePin } from '../src/game/backupPin';
import { cleanFlags, cleanSettings, cleanProfiles } from '../src/game/sanitize';
import { mergeBackup } from '../src/game/merge';
import { importAll, exportAll, setKV, getKV, NeedPinError } from '../src/db';
import { cancelBonus, cancelPreview, bonusUsedSec, graceBudgetMs } from '../src/game/playtime';
import { spaceReviews } from '../src/game/adaptive';
import { judge, normalize, parseNum, validateQuestion, NO_VOLUME } from '../src/game/questions';
import { newTier, isConsolidating } from '../src/game/consolidate';
import { drawNext } from '../src/game/draw';
import { migrateVolumes } from '../src/game/volumeMigrate';
import { csvToQuestions } from '../src/game/csv';
import { tacticalAdvice } from '../src/game/tactics';
import { newBattle, resolveWrong } from '../src/game/battle';
import { PUPS, SCIFI } from '../src/game/characters';
import { newRound } from '../src/game/rounds';
import { skillsFor } from '../src/game/skills';
import { setRestoring } from '../src/runtimeFlags';

afterEach(() => {
  setRestoring(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PIN / crypto / lock fixes', () => {
  it('sha256Hex matches FIPS 180-4 vectors and verifies/creates s2: hashes without crypto.subtle', async () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

    const webHash = await makePinHash('1234', 'websalt');
    expect(webHash.startsWith('s2:websalt:')).toBe(true);

    vi.stubGlobal('crypto', undefined);
    expect(await verifyPin('1234', webHash)).toBe(true);
    expect(await verifyPin('9999', webHash)).toBe(false);
    const httpHash = await makePinHash('5678', 'httpsalt');
    expect(httpHash.startsWith('s2:httpsalt:')).toBe(true);
    expect(await verifyPin('5678', httpHash)).toBe(true);
    expect(await verifyPin('0000', httpHash)).toBe(false);
  });

  it('initializes seenAt on empty/legacy lock states so monotonic clock does not treat as cleared', async () => {
    localStorage.removeItem(LK_PIN);
    await setKV(LK_PIN, null);
    const l0 = await loadLock();
    expect(typeof l0.seenAt).toBe('number');
    expect(l0.seenAt ?? 0).toBeGreaterThan(0);

    const now = Date.now();
    const n1 = nextLock({ fails: 4, level: 0, until: 0 }, false, now);
    expect(n1.seenAt).toBe(now);
    await saveLock(n1);
    const re = await loadLock();
    expect(re.level).toBe(1);
    expect(re.fails).toBe(0);
    expect(lockLeft(re, now)).toBeGreaterThan(59e3);
  });
});

describe('Sanitize, backupPin & merge fixes', () => {
  it('sanitizes flags, non-object settings, and electives even without limit', () => {
    expect(cleanFlags({ a: 3.7, b: -1, c: 2e6, d: Infinity, e: 'bad' })).toEqual({ a: 4, b: 0, c: 1e6 });
    expect(cleanSettings(null)).toBeUndefined();
    expect(cleanSettings(['x'])).toBeUndefined();
    const ps = cleanProfiles([
      { id: 'p1', name: '小明', grade: '11', avatar: '🐶', electives: { first: '物理', second: ['化学', '生物'], bad: 1 } },
    ]) as any[];
    expect(ps).toHaveLength(1);
    expect(ps[0].electives).toEqual({ first: '物理', second: ['化学', '生物'] });
    expect(ps[0].limit).toBeUndefined();
  });

  it('mergePin rebuilds non-object settings and syncs recHash / zy.recHash', () => {
    const out1 = mergePin(
      [['settings', 'corrupt'], ['zy.recHash', 'oldrec'], ['profiles', [{ id: 'p1', recHash: 'oldrec' }]]],
      { vault: null },
      { pinHash: 'h2', recHash: 'rec2' },
    );
    const st = out1.kv.find(([k]) => k === 'settings')?.[1] as any;
    expect(st).toMatchObject({ pinHash: 'h2', pinRec: 'rec2' });
    expect(out1.kv.find(([k]) => k === 'zy.recHash')?.[1]).toBe('rec2');
    const ps = out1.kv.find(([k]) => k === 'profiles')?.[1] as any[] | undefined;
    expect(ps?.[0]?.recHash).toBe('rec2');
  });

  it('backupVault discovers recHash and mergeBackup dedups, strips secrets, counts levelsUpdated, prunes termLit & copies rollup', () => {
    expect(backupVault({ rec: 'r1' }, [['settings', { pinHash: 'h1' }]])?.recHash).toBe('r1');
    expect(backupVault({}, [['settings', { pinHash: 'h1' }], ['zy.recHash', 'r2']])?.recHash).toBe('r2');

    const cur = {
      kv: [['profiles', [{ id: 'p0', name: '原', grade: '1', avatar: '🐱', limit: { weekday: 20, weekend: 30 } }]], ['rollup:p0', { right: 1 }]],
      answers: [],
      wrong: [],
      bank: [],
    };
    const bk = {
      kv: [
        ['profiles', [
          { id: 'p1', name: 'A1', grade: 'K1', avatar: '🐶', pinVault: { pinHash: 'secret' }, recHash: 'r' },
          { id: 'p1', name: 'A2', grade: 'K1', avatar: '🐶' },
        ]],
        ['progress:p1', { xp: 10, stars: { L1: 2 }, plays: {}, termLit: { L1: 12, '2': 3 } }],
        ['rollup:p1', { right: 5 }],
      ],
      answers: [
        [1, { id: 'a1', profileId: 'p1', questionId: 'Q1', correct: true, at: 100, subject: '语文' }],
        [2, { id: 'a2', profileId: 'p1', questionId: 'Q1', correct: true, at: 100, subject: '语文' }],
      ],
      wrong: [],
      bank: [{ key: 'B1' }, { key: 'B1' }],
    };
    const { out, summary } = mergeBackup(cur as any, bk as any, '2026-11-29');
    expect(summary.profilesAdded).toBe(1);
    expect(summary.levelsUpdated).toBe(1);
    expect(summary.answersAdded).toBe(1);
    const profiles = out.kv.find(([k]) => k === 'profiles')?.[1] as any[];
    expect(profiles.map(x => x.id)).toEqual(['p0', 'p1']);
    expect(profiles[1].pinVault).toBeUndefined();
    expect(profiles[1].recHash).toBeUndefined();
    const p1Prog = out.kv.find(([k]) => k === 'progress:p1')?.[1] as any;
    expect(p1Prog.termLit).toEqual({ '2': 3 });
    expect(out.kv.some(([k]) => k === 'rollup:p1')).toBe(true);
    expect(out.bank).toHaveLength(1);
  });

  it('importAll does not overwrite with wrong PIN when settings already has a pinHash', async () => {
    const snap = await exportAll();
    const h = await makePinHash('1234', 's1');
    await setKV('settings', { pinHash: h, pinHint: { q: 'q', a: 'a' } });
    const bad = { ...snap, schemaVersion: 1, stores: { ...snap.stores, kv: [['settings', { pinHash: await makePinHash('9999', 's2') }]] } };
    await expect(importAll(bad, { pin: '0000' })).rejects.toBeInstanceOf(NeedPinError);
    expect((await getKV<{ pinHash?: string }>('settings'))?.pinHash).toBe(h);
  });
});

describe('Playtime fixes', () => {
  it('double cancelBonus preserves capAt without leaking and limitSec=0 handles gracefully', () => {
    const u0 = { '2026-11-29': { used: 2000, bonus: 1200 } };
    const u1 = cancelBonus(u0, '2026-11-29', 1800);
    expect(u1['2026-11-29'].bonus).toBe(200);
    const u2 = cancelBonus(u1, '2026-11-29', 1800);
    expect(bonusUsedSec(u2['2026-11-29'], 1800)).toBe(200);

    const pv0 = cancelPreview({ used: 2000, bonus: 600 }, 0);
    expect(pv0.leftAfter).toBe(Infinity);
    const uZero = cancelBonus({ '2026-11-29': { used: 2000, bonus: 600 } }, '2026-11-29', 0);
    expect(uZero['2026-11-29'].capAt).toBeUndefined();
  });

  it('graceBudgetMs uses G / 1000 consistently for custom G', () => {
    expect(graceBudgetMs(120, 100, 60_000)).toBe(40_000);
  });
});

describe('Curriculum, Question, Draw, Volume & CSV fixes', () => {
  it('spaceReviews preserves remaining reviews when nonCount < 2', () => {
    const rev = [{ key: 'r1' }, { key: 'r2' }, { key: 'r3' }];
    const non = [{ key: 'n1' }];
    const out = spaceReviews([...rev, ...non], x => x.key.startsWith('r'));
    expect(out).toHaveLength(4);
    expect(out.filter(x => x.key.startsWith('r'))).toHaveLength(3);
  });

  it('questions: 多选 deduplicates letters & ignores case, parseNum handles NFKC/huge/percent safely', () => {
    const raw = {
      id: 'q1', grade: 4, subject: '数学', textbook: '人教版', unit: 'U1',
      type: '多选', question: '选A和B', options: ['A. 1', 'B. 2', 'C. 3'], answer: 'AAB',
    };
    const q = normalize(raw, 0, '4');
    expect(q.answer).toEqual(['A', 'B']);
    expect(judge(q, ['a', 'b'])).toBe('full');
    expect(judge(q, ['a'])).toBe('partial');

    const badDup = validateQuestion({
      id: 'q2', status: '已通过', grade: 4, subject: '数学', textbook: 't', unit: 'u',
      type: '多选', question: '测试', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }], answer: 'AA', difficulty: 1,
    });
    expect(badDup).toContain('多选题答案应至少 2 个字母');

    const okDup = validateQuestion({
      id: 'q3', status: '已通过', grade: 4, subject: '数学', textbook: 't', unit: 'u',
      type: '多选', question: '测试', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }], answer: 'AAB', difficulty: 1,
    });
    expect(okDup).toEqual([]);

    expect(parseNum('１２．５')).toBe(12.5);
    expect(parseNum('+3.5')).toBe(3.5);
    expect(parseNum('1e309')).toBeNull();
    expect(parseNum('50%')).toBe(0.5);
    expect(parseNum('2 × 10 ^ 3')).toBe(2000);
  });

  it('consolidate clamps newTier(base) and isConsolidating', () => {
    const t = newTier(4);
    expect(t.base).toBe(3);
    expect(t.tier).toBe(3);
    expect(isConsolidating(t)).toBe(false);
  });

  it('drawNext respects o.multi on fresh0 and on repeated used', () => {
    const noMulti = (xs: any[], pk: (ys: any[]) => any) => pk(xs.filter(x => x.type !== '多选'));
    // (a) allowed only has 多选 while fresh0 has a non-multi question filtered out by pred -> prefers multi-filtered fresh0 before dropping multi
    const unused = [
      { key: 'u1', question: 'u1', difficulty: 1, options: ['A.1', 'B.2'], type: '多选', answer: ['A', 'B'], tag: 'ok' },
      { key: 'u2', question: 'u2', difficulty: 1, type: '选择', answer: 'A', tag: 'blocked' },
    ];
    const rFresh = drawNext(unused as any, [], {
      pred: (x: any) => x.tag === 'ok',
      curated: new Set(),
      tier: newTier(1),
      multi: noMulti,
    });
    expect(rFresh.q?.key).toBe('u2');
    expect(rFresh.repeat).toBe(false);

    // (b) unused is exhausted -> repeat from used also respects o.multi
    const used = [
      { key: 'u1', question: 'u1', difficulty: 1, type: '多选' },
      { key: 's1', question: 's1', difficulty: 1, type: '选择' },
    ];
    const rRep = drawNext([], used as any, {
      pred: () => true,
      curated: new Set(),
      tier: newTier(1),
      multi: noMulti,
    });
    expect(rRep.q?.key).toBe('s1');
    expect(rRep.repeat).toBe(true);
  });

  it('migrateVolumes migrates NO_VOLUME via table and avoids Object.prototype collisions', () => {
    expect(migrateVolumes('7', ['constructor'])).toEqual(['constructor']);
    expect(migrateVolumes('7', [NO_VOLUME])).toEqual(['拓展复习（不分册）']);
  });

  it('csvToQuestions does not enter quote mode mid-cell and safely splits empty answer', () => {
    const csv = 'id,grade,subject,textbook,unit,type,question,options,answer\nq1,4,数学,t,u,选择,长度3"4是什么,A.1|B.2,';
    const qs = csvToQuestions(csv);
    expect(qs).toHaveLength(1);
    expect(qs[0].question).toBe('长度3"4是什么');
    expect(qs[0].answer).toBe('');
  });
});

describe('Tactics & Battle & Utility fixes', () => {
  it('tacticalAdvice respects skill cooldown for A13P shield-pierce hint', () => {
    const allChars = [...PUPS, ...SCIFI];
    let hit: { c: any; seg: 'P36' | 'J' | 'H'; kid: string } | null = null;
    for (const seg of ['H', 'J', 'P36'] as const) {
      for (const c of allChars) {
        const k = skillsFor(seg, c.major).find(x => x.type === 'atk' && x.effect === 'A13P');
        if (k) { hit = { c, seg, kid: k.id }; break; }
      }
      if (hit) break;
    }
    expect(hit).not.toBeNull();
    const s = newRound(hit!.seg === 'P36' ? 'p36' : hit!.seg === 'J' ? 'j' : 'h', 'normal');
    s.shield = 10;
    s.sk.cd[hit!.kid] = 0;
    const advReady = tacticalAdvice(s, hit!.c, { side: 'P', ringMust: true });
    expect(advReady?.text).toContain('穿盾');
    s.sk.cd[hit!.kid] = 2;
    const advCd = tacticalAdvice(s, hit!.c, { side: 'P', ringMust: true });
    expect(advCd?.text).not.toContain('穿盾');
    expect(advCd?.text).toContain('先扣护盾');
  });

  it('resolveWrong does not consume usedLexiPassive when combo is 0', () => {
    const c = PUPS.find(x => x.id === 'abei')!;
    const b0 = { ...newBattle('std'), combo: 0, usedLexiPassive: false };
    const [b1] = resolveWrong(b0, c);
    expect(b1.combo).toBe(0);
    expect(b1.usedLexiPassive).toBe(false);
  });
});
