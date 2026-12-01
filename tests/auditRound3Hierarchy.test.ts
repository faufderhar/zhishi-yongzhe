import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseImage } from '../src/game/shapes';
import { checkClock, DEFAULT_PROFILES } from '../src/state';
import { PLAYABLE_CHARS, resolvePlayableChar } from '../src/game/characters';
import { questionsOfGrade, type BankState } from '../src/bankStore';
import type { GradeKey, Question } from '../src/game/questions';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Audit Round 3 — 安全与输入校验', () => {
  it('parseImage 拦截危险 data: / javascript: URI，仅放行安全栅格图片与常规路径', () => {
    expect(parseImage('javascript:alert(1)')).toEqual({ kind: 'none' });
    expect(parseImage('data:image/svg+xml,<svg onload=alert(1)>')).toEqual({ kind: 'none' });
    expect(parseImage('data:text/html,<script>alert(1)</script>')).toEqual({ kind: 'none' });
    expect(parseImage('data:image/png;base64,iVBORw0KGgo=')).toEqual({
      kind: 'path',
      src: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(parseImage('data:image/webp;base64,UklGRh4=')).toEqual({
      kind: 'path',
      src: 'data:image/webp;base64,UklGRh4=',
    });
    expect(parseImage('https://example.com/a.webp')).toEqual({ kind: 'path', src: 'https://example.com/a.webp' });
    expect(parseImage('images/k/a.webp')).toEqual({ kind: 'path', src: './images/k/a.webp' });
    expect(parseImage('image:shape_circle?color=red')).toEqual({
      kind: 'shape',
      shape: 'circle',
      color: '#e53935',
      known: true,
    });
  });

  it('skillFx.ts 消除 innerHTML 与内联 onerror，改用安全 DOM API', () => {
    const src = read('src/fx/skillFx.ts');
    expect(src).not.toMatch(/\.innerHTML\s*=/);
    expect(src).not.toMatch(/onerror=/);
    expect(src).toMatch(/e\.textContent\s*=\s*text/);
    expect(src).toMatch(/ico\.addEventListener\('error'/);
    expect(src).toMatch(/tagEl\.className\s*=\s*'skill-tag';[\s\S]{0,80}tagEl\.textContent\s*=\s*o\.tag/);
  });
});

describe('Audit Round 3 — 生命周期、守护与资源清理', () => {
  it('App.tsx：多标签/恢复守护、ref 同步、effect 依赖数组、timer 清理与死代码清理', () => {
    const app = read('src/App.tsx');
    expect(app).toMatch(/const clearPin[\s\S]{0,300}if \(!isActiveTab\(\) \|\| isRestoring\(\)\) return;/);
    expect(app).toMatch(/const setProfiles[\s\S]{0,450}if \(!isActiveTab\(\) \|\| isRestoring\(\)\) return;[\s\S]{0,200}deleteProfileData/);
    expect(app).toMatch(/const setUsage[\s\S]{0,160}usageRef\.current = \{ \.\.\.usageRef\.current, \[id\]: u \};/);
    expect(app).toMatch(/useEffect\(\(\) => \{ if \(!pendingStart \|\| !char \|\| screen\.s !== 'map'\) return;[\s\S]{0,120}\}, \[pendingStart, char, screen\.s\]\)/);
    expect(app).toMatch(/cancelDoneT\s*=\s*useRef/);
    expect(app).toMatch(/clearTimeout\(cancelDoneT\.current\)/);
    expect(app).not.toMatch(/\bmaxDay2?\b/);
  });

  it('state.ts：清理 checkClock 死分支并保持回拨锁定/正常推进语义', () => {
    const src = read('src/state.ts');
    expect(src).not.toMatch(/if\s*\(\s*false\s+as\s+boolean\s*\)/);
    const now = 1_700_000_000_000;
    expect(checkClock({ maxSeen: now + 10 * 60_000, locked: false }, now).locked).toBe(true);
    expect(checkClock({ maxSeen: now - 10_000, locked: false }, now)).toEqual({ maxSeen: now, locked: false });
  });

  it('director.ts：float 与 heroSidestep 将节点与动画纳入 fxStops 管理', () => {
    const dir = read('src/fx/director.ts');
    const floatSec = dir.slice(dir.indexOf('float('), dir.indexOf('shakeScreen('));
    const sidestepSec = dir.slice(dir.indexOf('private async heroSidestep('), dir.indexOf('async dodge('));
    expect(floatSec).toContain('this.fxStops.add(stop)');
    expect(floatSec).toContain('this.fxStops.delete(stop)');
    expect(sidestepSec).toContain('this.fxStops.add(stop)');
    expect(sidestepSec).toContain('this.fxStops.delete(stop)');
  });

  it('tts.ts、assets.ts、swUpdate.ts：AudioContext 缓存失效、定时器清理与幂等启动守护', () => {
    const tts = read('src/tts.ts');
    const assets = read('src/fx/assets.ts');
    const sw = read('src/swUpdate.ts');
    expect(tts).toMatch(/if \(bufCtx !== ctx\) \{ bufCache\.clear\(\); bufCtx = ctx; \}/);
    expect(tts).toMatch(/clearSysTimers\(\)/);
    expect(tts).toMatch(/if \(prioTimer !== undefined\) \{ clearTimeout\(prioTimer\); prioTimer = undefined; \}/);
    expect(assets).toMatch(/if \(skillBufCtx !== c\) \{ skillBuf\.clear\(\); skillBufCtx = c; \}/);
    expect(sw).toMatch(/let swStarted = false;[\s\S]{0,120}if \(swStarted\) return;\s*swStarted = true;/);
  });

  it('bankStore.ts：byGrade O(1) 索引与无索引回退兼容', () => {
    const q1 = { key: '1:a', grade: '1' as GradeKey } as Question;
    const q2 = { key: '2:b', grade: '2' as GradeKey } as Question;
    const withIdx = {
      byKey: new Map([[q1.key, q1], [q2.key, q2]]),
      byGrade: new Map<GradeKey, Question[]>([['1', [q1]], ['2', [q2]]]),
      builtin: {},
      importedCount: 0,
      importedInvalid: 0,
    } satisfies BankState;
    expect(questionsOfGrade(withIdx, '1')).toEqual([q1]);
    const withoutIdx = { ...withIdx, byGrade: undefined } satisfies BankState;
    expect(questionsOfGrade(withoutIdx, '2')).toEqual([q2]);
  });
});

describe('UI Hierarchy — 层级规范与组件结构修正', () => {
  const css = read('src/ui/hierarchy.css');

  it('hierarchy.css 在 App.tsx 中位于 app.css 之后引入', () => {
    const app = read('src/App.tsx');
    expect(app).toMatch(/import '\.\/app\.css';\s*import '\.\/ui\/hierarchy\.css';/);
  });

  it('Z-Index 令牌保持严格单调层级顺序，消除所有图层倒挂', () => {
    const getZ = (name: string) => {
      const m = css.match(new RegExp(`--${name}:\\s*(\\d+);`));
      expect(m, `missing --${name}`).not.toBeNull();
      return Number(m![1]);
    };
    const order = [
      'z-base',
      'z-sticky',
      'z-stage-fx',
      'z-popover',
      'z-toast',
      'z-grace',
      'z-flash',
      'z-modal',
      'z-tutorial',
      'z-grace-pop',
      'z-sleepy',
      'z-critical',
      'z-critical-top',
      'z-rotate',
      'z-tab-guard',
    ].map(getZ);
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
    expect(css).toMatch(/\.tab-inactive\s*\{\s*z-index:\s*var\(--z-tab-guard\)/);
    expect(css).toMatch(/\.rotate-overlay\s*\{\s*z-index:\s*var\(--z-rotate\)/);
    expect(css).toMatch(/\.modal-back\s*\{\s*z-index:\s*var\(--z-modal\)/);
    expect(css).toMatch(/\.modal-back\.z-critical-top\s*\{\s*z-index:\s*var\(--z-critical-top\)/);
    expect(css).toMatch(/\.sys-stack\s*\{[\s\S]*z-index:\s*var\(--z-toast\)/);
    expect(css).toMatch(/\.warn-mini\s*\{[\s\S]*z-index:\s*var\(--z-toast\)/);
    expect(css).toMatch(/\.grace-bar,\s*\.grace-icon\s*\{\s*z-index:\s*var\(--z-grace\)/);
  });

  it('修复 electBar(.inflow)、高中精英/Boss、战斗 190px 留白、巩固标签与 Hold 双环', () => {
    expect(css).toMatch(/\.sys-bar\.inflow\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.theme-hs \.level\.elite\s*\{/);
    expect(css).toMatch(/\.theme-hs \.level\.boss\s*\{/);
    expect(css).toMatch(/\.battle\.rounds \.quiz \.qmeta\s*\{[^}]*padding-right:\s*0/);
    expect(css).toMatch(/\.battle \.quiz \.consol-tag\s*\{[^}]*position:\s*static/);
    expect(css).toMatch(/\.hold::after\s*\{\s*display:\s*none;\s*\}/);

    const rb = read('src/ui/RoundBattle.tsx');
    expect(rb).toMatch(/<span className="qmeta-txt">[\s\S]*data-testid="consol-tag"[\s\S]*<\/span>\{tts/);

    const rc = read('src/ui/ResetCancel.tsx');
    expect(rc).not.toMatch(/zIndex:\s*1100/);
    expect(rc).toContain('className="modal-back z-critical-top"');
  });

  it('家长设置层级修复：顶栏置顶、帮助收进弹窗、表格可横向滚动', () => {
    const p = read('src/ui/Parent.tsx');
    const topIdx = p.indexOf('<div className="map-top">');
    const bodyIdx = p.indexOf('<div className="parent-body">');
    const alertsIdx = p.indexOf('<div className="parent-alerts">');
    expect(topIdx).toBeGreaterThan(-1);
    expect(bodyIdx).toBeGreaterThan(topIdx);
    expect(alertsIdx).toBeGreaterThan(bodyIdx);
    expect(p).toMatch(/\{help && <Modal onClose=\{\(\) => setHelp\(false\)\}><div className="parent-help-modal" data-testid="parent-help-pop">/);
    expect(p).toMatch(/<div className="tbl-scroll"><table className="tbl" data-testid="bank-table">/);
    expect(p).toMatch(/<div className="tbl-scroll"><table className="tbl"><thead><tr><th>孩子<\/th>/);
  });

  it('热点计算已记忆化（RoundBattle / Parent / Battle）', () => {
    const rb = read('src/ui/RoundBattle.tsx');
    expect(rb).toContain('const cardViews = useMemo(');
    expect(rb).toMatch(/const qEst = useMemo\([\s\S]*estimateOverflow[\s\S]*estimateInfo/);
    const parent = read('src/ui/Parent.tsx');
    expect(parent).toContain('const pendingVal = useMemo(');
    const battle = read('src/ui/Battle.tsx');
    expect(battle).toContain('const kFit = choices.map(');
  });
});

describe('菜单层级扁平化（主页直达本年级 + 地图单屏换年级）', () => {
  it('App.tsx：pickProfile 直达档案本年级，地图返回回首页并支持按需换年级', () => {
    const app = read('src/App.tsx');
    expect(app).toMatch(/if \(why === 'user'\) \{ enterGrade\(pp\.grade, true, pp\); return; \}/);
    expect(app).not.toMatch(/setViewGrade\(undefined\);\s*setScreen\(\{ s: 'stage' \}\)/);
    expect(app).toMatch(/onSwitchGrade=\{\(\) => setScreen\(\{ s: 'grade', stage: stageOf\(p\.grade\) \}\)\}/);
    expect(app).toMatch(/current=\{vg \?\? p0\.grade\}/);
    expect(app).not.toContain('lastGradeOf(');
  });

  it('Screens.tsx：MapScreen 提供「🎓 换年级」入口按钮', () => {
    const sc = read('src/ui/Screens.tsx');
    expect(sc).toMatch(/onSwitchGrade && <button className="chip" onClick=\{onSwitchGrade\} data-testid="switch-grade">/);
  });

  it('StagePick.tsx：GradePick 为单屏按学段分组的年级切换器', () => {
    const sp = read('src/ui/StagePick.tsx');
    expect(sp).toContain('data-testid="grade-pick"');
    expect(sp).toContain('data-testid="grade-back"');
    expect(sp).toContain('data-testid="grade-home-back"');
    expect(sp).toContain('STAGES.map(st =>');
  });
});

describe('主页小学入口与去重统一角色池', () => {
  it('DEFAULT_PROFILES 包含幼儿园、小学、初中、高中四个默认入口', () => {
    const ps = DEFAULT_PROFILES();
    expect(ps.map(x => [x.id, x.grade, x.name])).toEqual([
      ['kid-k', 'K1', '小班宝贝'],
      ['kid-p', '1', '小学同学'],
      ['kid-7', '7', '初一同学'],
      ['kid-10', '10', '高一同学'],
    ]);
  });

  it('PLAYABLE_CHARS 仅保留 5 位小狗救援队角色，并能兼容映射旧 SCIFI 角色 ID', () => {
    expect(PLAYABLE_CHARS.map(c => c.id)).toEqual(['suansuan', 'momo', 'abei', 'shishi', 'beibei']);
    for (const id of ['asuan', 'xiaomo', 'lexi', 'xiaobai', 'bola']) {
      expect(PLAYABLE_CHARS.some(c => c.id === id)).toBe(false);
    }
    expect(resolvePlayableChar('asuan')?.id).toBe('suansuan');
    expect(resolvePlayableChar('xiaomo')?.id).toBe('momo');
    expect(resolvePlayableChar('lexi')?.id).toBe('abei');
    expect(resolvePlayableChar('xiaobai')?.id).toBe('shishi');
    expect(resolvePlayableChar('bola')?.id).toBe('beibei');
    expect(resolvePlayableChar('unknown')).toBeUndefined();
  });

  it('Screens.tsx 与 App.tsx 统一使用 PLAYABLE_CHARS，不再呈现 SCIFI 角色', () => {
    const sc = read('src/ui/Screens.tsx');
    const app = read('src/App.tsx');
    expect(sc).toContain('const own = PLAYABLE_CHARS;');
    expect(sc).not.toContain('SCIFI');
    expect(app).toContain('const allowedChars = (_g: GradeKey) => PLAYABLE_CHARS;');
    expect(app).not.toContain('SCIFI');
  });
});


