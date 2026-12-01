import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { newRound, type RState } from '../src/game/rounds';
import { PUPS, SCIFI } from '../src/game/characters';
import type { Question } from '../src/game/questions';
import { upcomingIntents, perfectWindow, tacticalAdvice, cardTacticalTag, damagePreviewHp } from '../src/game/tactics';
import { SheetPlayer, type Sheet } from '../src/fx/sheets';
import { ParticleLayer } from '../src/fx/particles';
import { setAppReduceMotion } from '../src/fx/motion';
import { audioPrefs, unlockAudio } from '../src/tts';
import { playRageDrum } from '../src/ui/rules';

const asuan = SCIFI.find(c => c.id === 'asuan')!;
const suan = PUPS.find(c => c.id === 'suansuan')!;
const mkQ = (subject: string, difficulty: number): Question => ({
  key: `10:${subject}:${difficulty}`, id: `${subject}-${difficulty}`, status: '已通过',
  subject, grade: '10', gradeNum: 10, volume: '必修一', type: '选择',
  question: '测试题', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }],
  answer: ['A'], difficulty, tags: [], explanation: '', order: 1,
});

const savedGlobals = new Map<string, unknown>();
function stubGlobal(k: string, v: unknown) {
  if (!savedGlobals.has(k)) savedGlobals.set(k, (globalThis as Record<string, unknown>)[k]);
  (globalThis as Record<string, unknown>)[k] = v;
}
afterEach(() => {
  vi.useRealTimers();
  setAppReduceMotion(false);
  audioPrefs.sfx = true;
  for (const [k, v] of savedGlobals) {
    if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
    else (globalThis as Record<string, unknown>)[k] = v;
  }
  savedGlobals.clear();
});

describe('tactics 纯逻辑战术模块', () => {
  it('upcomingIntents：包含当前降级 intentMod、未打断/已打断蓄力与循环回绕', () => {
    const base = newRound('j', 'elite'); // pat: ['atk', 'charge', 'heavy']
    const q0 = upcomingIntents(base, 3);
    expect(q0.map(x => x.intent)).toEqual(['atk', 'charge', 'heavy']);
    expect(q0[2].short).toBe(`💥 ${2 * base.def.atk}`);

    const broken: RState = { ...base, mi: 2, chargeBroken: true };
    const q1 = upcomingIntents(broken, 3);
    expect(q1[0]).toMatchObject({ intent: 'heavy', broken: true, short: `💥 ${base.def.atk}` });
    expect(q1[1].intent).toBe('atk');

    const modded: RState = { ...base, mi: 2, intentMod: 'idle' };
    const q2 = upcomingIntents(modded, 2);
    expect(q2[0]).toMatchObject({ intent: 'idle', down: true });
    expect(q2[1].intent).toBe('atk');
  });

  it('perfectWindow：限时与不限时窗口计算及超时失活', () => {
    expect(perfectWindow(20, 4, true)).toMatchObject({ show: true, active: true, windowSec: 10, leftSec: 6, pct: 0.6 });
    expect(perfectWindow(20, 11, true)).toMatchObject({ show: true, active: false, leftSec: 0, pct: 0 });
    expect(perfectWindow(0, 3, true)).toMatchObject({ show: true, active: true, windowSec: 8, leftSec: 5 });
    expect(perfectWindow(20, 2, false)).toMatchObject({ show: false, active: false, pct: 0 });
  });

  it('tacticalAdvice 与 damagePreviewHp：覆盖蓄力/破盾/弱点/斩杀/阶段线', () => {
    const s = newRound('h', 'boss');
    const qMath = mkQ('数学', 2);
    expect(tacticalAdvice(s, asuan, { side: 'P', question: qMath, estDealt: 39, estOverflow: 0 })?.text).toContain('弱点');
    expect(tacticalAdvice(s, asuan, { side: 'P', question: qMath, estDealt: 999 })?.text).toContain('击败怪物');
    expect(tacticalAdvice(s, asuan, { side: 'P', question: qMath, estDealt: 40, estOverflow: 15 })?.text).toContain('第一阶段线');

    const mCharge = { ...newRound('j', 'elite'), mi: 1 };
    expect(tacticalAdvice(mCharge, suan, { side: 'M' })?.text).toContain('打断蓄力');
    const mShield = { ...newRound('j', 'normal'), mi: 2 };
    expect(tacticalAdvice(mShield, suan, { side: 'M' })?.text).toContain('破盾');
    expect(damagePreviewHp(100, 35)).toBe(65);
    expect(damagePreviewHp(20, 50)).toBe(0);
  });

  it('cardTacticalTag：斩杀、破一阶段、押注封顶预警', () => {
    const sLow = { ...newRound('h', 'normal'), monsterHp: 20 };
    expect(cardTacticalTag(sLow, asuan, mkQ('数学', 2), 'std', false)?.text).toContain('斩杀');

    const sPhase = { ...newRound('h', 'boss'), monsterHp: 140 };
    expect(cardTacticalTag(sPhase, asuan, mkQ('数学', 3), 'heavy', false)?.text).toContain('破一阶段');

    const sCap = { ...newRound('h', 'normal'), combo: 5, focus: 2, monsterHp: 999 };
    expect(cardTacticalTag(sCap, asuan, mkQ('物理', 4), 'heavy', true)?.text).toContain('押注将封顶');
  });
});

describe('动画引擎与音效修复', () => {
  it('SheetPlayer：非循环动画播完停下 rAF；reducedMotion 下循环动画不启动 rAF', () => {
    const cbs = new Map<number, FrameRequestCallback>();
    let seq = 0, now = 0;
    const mkEl = () => ({ className: '', style: {} as Record<string, string>, alt: '', draggable: false, src: '', appendChild() {}, classList: { add() {} } });
    stubGlobal('document', { createElement: mkEl, documentElement: { classList: { toggle() {} } } });
    stubGlobal('performance', { now: () => now });
    stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { const id = ++seq; cbs.set(id, fn); return id; });
    stubGlobal('cancelAnimationFrame', (id: number) => { cbs.delete(id); });

    const player = new SheetPlayer(1);
    const nonLoop: Sheet = { url: 'http://localhost/atk.webp', meta: { image: 'atk.webp', frame_width: 64, frame_height: 64, frame_count: 3, columns: 3, rows: 1, fps: 10, loop: false, anchor: { x: 32, y: 32 } } };
    const seen: number[] = [];
    let resolved = false;
    void player.play(nonLoop, i => seen.push(i)).then(() => { resolved = true; });
    expect(player.running).toBe(true);
    // 推进到超过 3 帧（300ms）
    now = 350;
    const first = [...cbs.entries()][0];
    cbs.delete(first[0]);
    first[1](now);
    expect(player.running).toBe(false);
    expect(cbs.size).toBe(0);
    expect(seen).toEqual([0, 1, 2]);
    return Promise.resolve().then(() => {
      expect(resolved).toBe(true);
      setAppReduceMotion(true);
      const loopSheet: Sheet = { url: 'http://localhost/idle.webp', meta: { ...nonLoop.meta, loop: true } };
      void player.play(loopSheet);
      expect(player.running).toBe(false);
      expect(cbs.size).toBe(0);
    });
  });

  it('ParticleLayer：destroy 清理 trail 定时器且 60/120Hz 阻尼一致', () => {
    vi.useFakeTimers();
    const calls: number[] = [];
    const ctx = {
      setTransform() {}, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
      beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
      ellipse() {}, fillRect() {}, fillText() {}, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    };
    const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: 400, height: 200 }), width: 400, height: 200 } as unknown as HTMLCanvasElement;
    const rafs = new Map<number, FrameRequestCallback>();
    let rid = 0;
    stubGlobal('window', { devicePixelRatio: 1 });
    stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { const id = ++rid; rafs.set(id, fn); return id; });
    stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); });

    const layer = new ParticleLayer(canvas);
    const origBurst = layer.burst.bind(layer);
    layer.burst = (...args) => { calls.push(args[0]); return origBurst(...args); };
    layer.trail(0, 0, 200, 0, { colors: ['#fff'], shapes: ['dot'], count: 10, speed: [10, 20], size: [4, 6], life: [0.5, 0.8] }, 320);
    layer.destroy();
    vi.advanceTimersByTime(1000);
    expect(calls.length).toBe(0);
    expect(rafs.size).toBe(0);

    // Real ParticleLayer 60Hz vs 120Hz damping invariance check via captured rAF ticks
    const stepDampingSpeed = (stepMsList: number[]) => {
      const pts: { x: number; y: number }[] = [];
      let curX = 0, curY = 0;
      const pCtx = {
        ...ctx,
        translate(x: number, y: number) { curX = x; curY = y; },
        arc() { pts.push({ x: curX, y: curY }); },
      };
      const pCanvas = {
        getContext: () => pCtx,
        getBoundingClientRect: () => ({ width: 400, height: 200 }),
        width: 400, height: 200,
      } as unknown as HTMLCanvasElement;
      const rndSpy = vi.spyOn(Math, 'random').mockReturnValue(0.25);
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
      try {
        const pl = new ParticleLayer(pCanvas);
        pl.burst(0, 0, { colors: ['#fff'], shapes: ['dot'], count: 1, speed: [120, 120], size: [4, 4], life: [2, 2], gravity: 0 });
        let t = 1000;
        for (const ms of stepMsList) {
          t += ms;
          const nextCb = [...rafs.values()].pop()!;
          rafs.clear();
          nextCb(t);
        }
        const before = pts[pts.length - 1];
        const probeCb = [...rafs.values()].pop()!;
        rafs.clear();
        probeCb(t + 10);
        const after = pts[pts.length - 1];
        pl.destroy();
        return Math.hypot(after.x - before.x, after.y - before.y);
      } finally {
        rndSpy.mockRestore();
        nowSpy.mockRestore();
      }
    };
    const dispAfter60 = stepDampingSpeed([1000 / 60]);
    const dispAfter120 = stepDampingSpeed([1000 / 120, 1000 / 120]);
    expect(dispAfter120).toBeCloseTo(dispAfter60, 10);
  });

  it('playRageDrum：受 audioPrefs.sfx 控制，复用共享 AudioContext', () => {
    const oscStarts: number[] = [];
    let constructed = 0;
    const fakeCtx = {
      state: 'running', currentTime: 0, destination: {},
      resume: () => Promise.resolve(),
      createBuffer: () => ({}),
      createBufferSource: () => ({ buffer: null, connect() {}, start() {} }),
      createOscillator: () => ({ type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return { connect() {} }; }, start: (t = 0) => oscStarts.push(t), stop() {} }),
      createGain: () => ({ gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }),
    };
    stubGlobal('window', { AudioContext: function FakeAC() { constructed++; return fakeCtx; }, addEventListener() {} });
    unlockAudio();
    audioPrefs.sfx = false;
    playRageDrum();
    expect(oscStarts.length).toBe(0);

    audioPrefs.sfx = true;
    playRageDrum();
    expect(constructed).toBe(1);
    expect(oscStarts).toEqual([0, 0.32]);
  });

  it('RoundBattle 源码防回归：修复幸运闪避死代码并替换 sleep(500) 空窗', () => {
    const rb = readFileSync('src/ui/RoundBattle.tsx', 'utf8');
    expect(rb).toContain("if (o.dodged && o.side === 'P') tip('dodge')");
    expect(rb).not.toContain("if (o.dodged && o.side === 'M') tip('dodge')");
    expect(rb).not.toContain('sleep(500)');
    expect(rb).toContain('d?.dodgeMonster(');
    expect(rb).toContain('d?.breakCharge(');
    expect(rb).toContain('d?.breakShield(');
    expect(rb).toContain('d?.monsterShieldUp(');
    expect(rb).toContain('d?.monsterCharge()');
    expect(rb).toContain('d?.monsterIdleSnooze()');
  });
});
