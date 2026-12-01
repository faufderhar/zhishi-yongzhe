// r16.2 技术QA B3：window.__zyPaused / __zyRestoring（还有 __zyRotate / __zyInactive）改成模块内变量；CI 查生产包里任何 window.__zy* 全局
import { it, expect } from 'vitest';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
// @ts-expect-error 纯 JS 脚本
import { scanGlobals } from '../scripts/check-prod-globals.mjs';
import * as RF from '../src/runtimeFlags';
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });
it('扫描：赋值 / 方括号 / defineProperty / 只是读取都报；干净的包不报', () => {
  const d = mkdtempSync(join(tmpdir(), 'zyglob-'));
  try {
    mkdirSync(join(d, 'assets'));
    const f = join(d, 'assets', 'a.js');
    for (const [src, assigns] of [['x=1;window.__zyPaused=1', ['__zyPaused']], ['window["__zyRestoring"]=!0', ['__zyRestoring']], ['Object.defineProperty(window,"__zyFoo",{get(){}})', ['__zyFoo']], ['globalThis.__zyBar+=1', ['__zyBar']], ['if(window.__zyRotate)f()', []]] as const) {
      writeFileSync(f, src); const h = scanGlobals(d); expect(h.length, src).toBe(1); expect(h[0].assigns, src).toEqual(assigns); expect(h[0].names.length, src).toBeGreaterThan(0);
    }
    writeFileSync(f, 'const zyVoice="zy-voice";window.zyTab=1;var __z=1;caches.match("./__zy_pin__")'); expect(scanGlobals(d)).toEqual([]);   // Cache Storage 键不是全局
    writeFileSync(f, 'window.__zy_x=1'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, __zy_x: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(globalThis, foo, { "__zy_y": 2 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_y']);
    writeFileSync(f, 'Object.assign(window, { a: {}, re: /\\)/, __zy_x: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, /* ) */ __zy_x: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, // )\n __zy_x: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: `${`a)`}`, __zy_x: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.defineProperties(window, { __zy_x: { value: 1 } })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.defineProperty(top, "__zy_x", { value: 1 })'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: /"/ }); caches.match("./__zy_pin__"); const s = "x)";'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(parent.cfg, { key: "./__zy_pin__" })'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(parent.style, /* don\'t */ { color: "red" }); caches.match("./__zy_pin__"); const s = ")";'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: x / 2, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.defineProperties(window, { a: { value: 10 / 2 }, __zy_x: { value: 1 } });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: 1 / 2, __zy_x: 1, c: 3 / 4 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, f() { g()\nreturn/)/ }, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: /a/ / 2, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: obj.return / 2, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { ratio: a / b }); caches.match("./__zy_pin__");'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: x++ / 2, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { a: {}, b: x-- / 2, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(parent, { ratio: i++ / n }); caches.match("./__zy_pin__");'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(window, { /* ./__zy_pin__ */ a: 1 });'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(parent, { re: /__zy_pin__/ });'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(window, { a: {}, f() { if (a) /)/.test(x); }, __zy_x: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, 'Object.assign(window, { f() { if (a) /"/.test(x); } }); caches.match("./__zy_pin__"); const s = "x)";'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, '/* window.__zy_x = 1 */ caches.match("./__zy_pin__")'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Reflect.defineProperty(window, "__zy_r", { value: 1 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_r']);
    writeFileSync(f, 'const __zy_pin__ = "./__zy_pin__"; parent[__zy_pin__] = 1;'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'const __zy_k = "safe"; Object.assign(parent, { [__zy_k]: 1 });'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'const __zy_k = "safe"; Object.defineProperty(parent, __zy_k, { value: 1 });'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'const self = "child"; parent[self].__zy_x = 1;'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'const assign = "other"; Object[assign](window, { __zy_x: 1 });'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'Object.assign(window, { ["__zy_c"]: 1, [`__zy_t`]: 2 });'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_c', '__zy_t']);
    writeFileSync(f, '(typeof window !== "undefined" ? window : globalThis).__zy_x = 1;'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, '(globalThis || window).__zy_x = 1;'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(f, '(window && localObj).__zy_x = 1;'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, '[window.__zy_a] = [1]; ({ a: window.__zy_b } = obj); ([, ...window.__zy_c] = arr); ({ ...window.__zy_d } = obj);'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_a', '__zy_b', '__zy_c', '__zy_d']);
    writeFileSync(f, 'for (window.__zy_i of [1]) {} for (window.__zy_k in obj) {}'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_i', '__zy_k']);
    writeFileSync(f, 'window.Object.defineProperty(window, "__zy_d", { value: 1 }); globalThis.Object.assign(globalThis, tmp = { __zy_a: 1 }); self.Reflect.set(self, "__zy_s", 1);'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_d', '__zy_a', '__zy_s']);
    writeFileSync(f, 'Object.assign(window, { __zy_x: 1 } && {});'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(f, 'x=1');
    const html = join(d, 'index.html');
    writeFileSync(html, '<script data-type="inline">window.__zy_x = 1</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<script type=" text/javascript; charset=utf-8 ">window.__zy_x = 1</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<script type="application/ld+json">{"x":"window.__zy_x = 1"}</script>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<script type="text/plain">window.__zy_x = 1</script>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<!-- window.__zy_x = 1 --><!-- <script>window.__zy_x = 1</script> -->'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<!-- <script> example -->\n<script>Object.assign(window, { __zy_x: 1 })</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<script data-label="a>b">Object.assign(window, { __zy_x: 1 })</script ><script>window.__zy_y = 2</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x', '__zy_y']);
    writeFileSync(html, '<body onload="Object.assign(window, { __zy_a: 1 }); window.__zy_b ??= 2; ++window.__zy_c">'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_a', '__zy_b', '__zy_c']);
    writeFileSync(html, '<a href="javascript:window[&quot;__zy_u&quot;]=1">go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_u']);
    writeFileSync(html, '<iframe srcdoc="<script>window.__zy_s = 1</script>"></iframe>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_s']);
    writeFileSync(html, '<iframe srcdoc="&lt;script&gt;window.__zy_s = 1&lt;/script&gt;"></iframe>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_s']);
    writeFileSync(html, '<script src="./app.js" onload="window.__zy_a = 1"></script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_a']);
    writeFileSync(html, '<script src="./app.js" onerror="window.__zy_e = 1"></script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_e']);
    writeFileSync(html, '<script type="application/ld+json" onload="window.__zy_a = 1">{}</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_a']);
    writeFileSync(html, '<div data-doc="<script>window.__zy_x = 1</script>"></div>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<textarea><script>window.__zy_x = 1</script></textarea>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<style>/* <script>window.__zy_x = 1</script> */</style>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<div data-x="<script>"></div><script>window.__zy_x = 1</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<input value="<!--"><script>window.__zy_x = 1</script><!-- end -->'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<div data-a="<!--" onclick="window.__zy_x = 1"></div><!-- end -->'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<textarea><!--</textarea><script>window.__zy_x = 1</script><!-- end -->'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<script-loader></script-loader><script>window.__zy_x = 1</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<body onload=window.__zy_x=1>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<a href=javascript:window.__zy_x=1>go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<div title=it\'s onclick="window.__zy_x = 1"></div>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<noscript><iframe src="https://example.com/ns.html" height="0" width="0" /></noscript><script>window.__zy_x = 1</script>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<noscript><script>window.__zy_x = 1</script></noscript>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<a href="javascript:window.__zy_x%20=%201">go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<a href="javascript:window[%22__zy_u%22]=1">go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_u']);
    writeFileSync(html, '<a href="javascript:a%2==0&&(window[%22__zy_m%22]=1)">go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_m']);
    writeFileSync(html, '<a href="javascript:void(\'%FF\');window[%22__zy_n%22]=1">go</a>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_n']);
    writeFileSync(html, '<iframe srcdoc="<body onload=a&constructor;window.__zy_x=1>"></iframe>'); expect(scanGlobals(d)[0]?.assigns).toEqual(['__zy_x']);
    writeFileSync(html, '<script>my_parent.__zy_x = 1</script>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(html, '<div>my_parent.__zy_x = 1</div>'); expect(scanGlobals(d)).toEqual([]);
    writeFileSync(join(d, 'x.png'), '__zyPaused'); expect(scanGlobals(d)).toEqual([]);   // 只看代码文件
  } finally { rmSync(d, { recursive: true, force: true }); }
});
it('CI：check-prod-hooks 之后跑 check-prod-globals', () => {
  const y = readFileSync('.github/workflows/deploy.yml', 'utf8');
  expect(y).toMatch(/- run: node scripts\/check-prod-hooks\.mjs dist\n(?:\s*#.*\n)?\s+- run: node scripts\/check-prod-globals\.mjs dist\n/);
  expect(y.indexOf('check-prod-globals')).toBeLessThan(y.indexOf('upload-pages-artifact'));
});
it('源码：没有 __zyPaused / __zyRestoring / __zyRotate / __zyInactive 读写（注释除外）；其他 window.__zy* 是否只在测试构建，由生产包检查守着（下面 + CI）', () => {
  const bad: string[] = [];
  for (const p of walk('src')) { const code = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (/__zy(Paused|Restoring|Rotate|Inactive)\b/.test(code)) bad.push(p); }
  expect(bad).toEqual([]);
});
it('runtimeFlags：开关是模块变量；恢复期 15 秒后自动结束', async () => {
  const { vi } = await import('vitest'); vi.useFakeTimers();
  RF.setBattlePaused(true); expect(RF.battlePaused()).toBe(true); RF.setBattlePaused(false); expect(RF.battlePaused()).toBe(false);
  RF.setRotateLock(true); expect(RF.rotateLock()).toBe(true); RF.setRotateLock(false);
  RF.beginRestoring(15e3); expect(RF.isRestoring()).toBe(true); vi.advanceTimersByTime(14_999); expect(RF.isRestoring()).toBe(true); vi.advanceTimersByTime(2); expect(RF.isRestoring()).toBe(false);
  expect((globalThis as any).__zyPaused).toBeUndefined(); expect((globalThis as any).__zyRestoring).toBeUndefined();
  vi.useRealTimers();
});
