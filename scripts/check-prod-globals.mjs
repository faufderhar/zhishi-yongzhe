// r16.2 技术QA B3：生产包不能定义 / 赋值任何 window.__zy* 全局（以前 __zyPaused / __zyRestoring / __zyRotate / __zyInactive 能从控制台改，
// 绕过时长限制或 PIN 锁定）。运行时开关都在 src/runtimeFlags.ts 的模块变量里；测试构建的只读快照 __zyTestFlags 只在 __TEST_HOOKS__ 下。
// 规则（从严）：生产 JS / HTML 里出现任何 __zy 开头的名字就失败——不管是 window.__zyX = …、window["__zyX"]、globalThis / self 上的，
// 还是 Object.defineProperty(window, '__zyX')；另外单独标出看起来是「赋值 / 定义」的位置，方便查。CI 部署前跑；本机：node scripts/check-prod-globals.mjs [dist]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const CODE = /\.(js|mjs|cjs|html)$/i;
const GLOBAL_ROOTS = new Set(['window', 'globalThis', 'self', 'top', 'parent']);
const ZY_PROP_RE = /^__zy[\w$]*$/;

export const NAME_RE = /__zy[A-Za-z0-9$][\w$]*/g;   // __zy_pin__ / __zy_rec__ 是 Cache Storage 的键（'./__zy_pin__'），不是全局；但对 window 上 __zy_x 的赋值下面的 AST 检查照样抓
export const ASSIGN_RE = /(?<![.\w$])(?:window|globalThis|self|top|parent)\s*(?:\.\s*(__zy[\w$]*)|\[\s*(['"`])(__zy[\w$]*)\2\s*\])\s*(?:=(?!=)|\+\+|--|(?:[-+*/%&|^]|<<|>>|>>>|\*\*|\|\||&&|\?\?)=)|(?:\+\+|--)\s*(?:window|globalThis|self|top|parent)\s*(?:\.\s*(__zy[\w$]*)|\[\s*(['"`])(__zy[\w$]*)\5\s*\])|(?<![\w$])defineProperty\(\s*(?:window|globalThis|self|top|parent)\s*,\s*(['"`])(__zy[\w$]*)\7/g;

const HTML_NAMED_ENTITIES = Object.assign(Object.create(null), { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', colon: ':' });
const HTML_RAW_CLOSE_RE = {
  script: /<\/script(?=[\s/>])[^>]*>/gi,
  style: /<\/style(?=[\s/>])[^>]*>/gi,
  textarea: /<\/textarea(?=[\s/>])[^>]*>/gi,
  title: /<\/title(?=[\s/>])[^>]*>/gi,
  xmp: /<\/xmp(?=[\s/>])[^>]*>/gi,
  iframe: /<\/iframe(?=[\s/>])[^>]*>/gi,
  noembed: /<\/noembed(?=[\s/>])[^>]*>/gi,
  noframes: /<\/noframes(?=[\s/>])[^>]*>/gi,
  noscript: /<\/noscript(?=[\s/>])[^>]*>/gi,
};

const decodeEntities = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => {
  if (d) {
    const cp = Number(d);
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  }
  if (h) {
    const cp = parseInt(h, 16);
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  }
  return HTML_NAMED_ENTITIES[n.toLowerCase()] ?? m;
});

const unwrap = node => {
  let n = node;
  while (n && ts.isParenthesizedExpression(n)) n = n.expression;
  return n;
};

const staticExprName = node => {
  const n = unwrap(node);
  if (!n) return null;
  if (ts.isStringLiteralLike(n) || ts.isNumericLiteral(n)) return n.text;
  return null;
};

const staticPropName = node => {
  if (!node) return null;
  if (ts.isIdentifier(node) || ts.isNumericLiteral(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return staticExprName(node.expression);
  return null;
};

const isGlobalRoot = node => {
  const n = unwrap(node);
  if (!n) return false;
  if (ts.isIdentifier(n)) return GLOBAL_ROOTS.has(n.text);
  if (ts.isPropertyAccessExpression(n)) return GLOBAL_ROOTS.has(n.name.text) && isGlobalRoot(n.expression);
  if (ts.isElementAccessExpression(n)) {
    const key = staticExprName(n.argumentExpression);
    return key !== null && GLOBAL_ROOTS.has(key) && isGlobalRoot(n.expression);
  }
  if (ts.isConditionalExpression(n)) return isGlobalRoot(n.whenTrue) || isGlobalRoot(n.whenFalse);
  if (ts.isBinaryExpression(n)) {
    const k = n.operatorToken.kind;
    if (
      k === ts.SyntaxKind.BarBarToken ||
      k === ts.SyntaxKind.QuestionQuestionToken ||
      k === ts.SyntaxKind.BarBarEqualsToken ||
      k === ts.SyntaxKind.QuestionQuestionEqualsToken
    ) {
      return isGlobalRoot(n.left) || isGlobalRoot(n.right);
    }
    if (
      k === ts.SyntaxKind.AmpersandAmpersandToken ||
      k === ts.SyntaxKind.CommaToken ||
      k === ts.SyntaxKind.EqualsToken ||
      k === ts.SyntaxKind.AmpersandAmpersandEqualsToken
    ) {
      return isGlobalRoot(n.right);
    }
  }
  return false;
};

const isBuiltInObj = (expr, objName) => {
  const base = unwrap(expr);
  if (!base) return false;
  if (ts.isIdentifier(base)) return base.text === objName;
  if (ts.isPropertyAccessExpression(base)) return base.name.text === objName && isGlobalRoot(base.expression);
  if (ts.isElementAccessExpression(base)) return staticExprName(base.argumentExpression) === objName && isGlobalRoot(base.expression);
  return false;
};

const isMemberCall = (callee, objName, propName) => {
  const c = unwrap(callee);
  if (!c) return false;
  if (ts.isPropertyAccessExpression(c)) {
    if (c.name.text !== propName) return false;
    return !objName || isBuiltInObj(c.expression, objName);
  }
  if (ts.isElementAccessExpression(c)) {
    if (staticExprName(c.argumentExpression) !== propName) return false;
    return !objName || isBuiltInObj(c.expression, objName);
  }
  return false;
};

function scanCodeAssigns(code, fileName) {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const out = [];
  const pushZy = name => {
    if (typeof name === 'string' && ZY_PROP_RE.test(name)) out.push(name);
  };
  const checkAssignTarget = expr => {
    const e = unwrap(expr);
    if (!e) return;
    if (ts.isPropertyAccessExpression(e) && isGlobalRoot(e.expression)) {
      pushZy(e.name.text);
    } else if (ts.isElementAccessExpression(e) && isGlobalRoot(e.expression)) {
      pushZy(staticExprName(e.argumentExpression));
    } else if (ts.isArrayLiteralExpression(e)) {
      for (const el of e.elements) {
        if (ts.isOmittedExpression(el)) continue;
        if (ts.isSpreadElement(el)) checkAssignTarget(el.expression);
        else {
          const u = unwrap(el);
          if (u && ts.isBinaryExpression(u) && u.operatorToken.kind === ts.SyntaxKind.EqualsToken) checkAssignTarget(u.left);
          else checkAssignTarget(el);
        }
      }
    } else if (ts.isObjectLiteralExpression(e)) {
      for (const prop of e.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const init = unwrap(prop.initializer);
          if (init && ts.isBinaryExpression(init) && init.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
            checkAssignTarget(init.left);
          } else {
            checkAssignTarget(prop.initializer);
          }
        } else if (ts.isSpreadAssignment(prop)) {
          checkAssignTarget(prop.expression);
        }
      }
    }
  };
  const collectObjectKeys = expr => {
    const e = unwrap(expr);
    if (!e) return;
    if (ts.isObjectLiteralExpression(e)) {
      for (const prop of e.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
          pushZy(prop.name.text);
        } else if (
          ts.isPropertyAssignment(prop) ||
          ts.isMethodDeclaration(prop) ||
          ts.isGetAccessorDeclaration(prop) ||
          ts.isSetAccessorDeclaration(prop)
        ) {
          pushZy(staticPropName(prop.name));
        } else if (ts.isSpreadAssignment(prop)) {
          collectObjectKeys(prop.expression);
        }
      }
      return;
    }
    if (ts.isConditionalExpression(e)) {
      collectObjectKeys(e.whenTrue);
      collectObjectKeys(e.whenFalse);
      return;
    }
    if (ts.isBinaryExpression(e)) {
      const k = e.operatorToken.kind;
      if (
        k === ts.SyntaxKind.CommaToken ||
        k === ts.SyntaxKind.AmpersandAmpersandToken ||
        k === ts.SyntaxKind.EqualsToken ||
        k === ts.SyntaxKind.AmpersandAmpersandEqualsToken
      ) {
        collectObjectKeys(e.right);
      } else if (
        k === ts.SyntaxKind.BarBarToken ||
        k === ts.SyntaxKind.QuestionQuestionToken ||
        k === ts.SyntaxKind.BarBarEqualsToken ||
        k === ts.SyntaxKind.QuestionQuestionEqualsToken
      ) {
        collectObjectKeys(e.left);
        collectObjectKeys(e.right);
      }
    }
  };
  const visit = node => {
    if (ts.isBinaryExpression(node)) {
      const k = node.operatorToken.kind;
      if (k >= ts.SyntaxKind.FirstAssignment && k <= ts.SyntaxKind.LastAssignment) checkAssignTarget(node.left);
    } else if (
      (ts.isPrefixUnaryExpression(node) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) ||
      ts.isPostfixUnaryExpression(node)
    ) {
      checkAssignTarget(node.operand);
    } else if ((ts.isForInStatement(node) || ts.isForOfStatement(node)) && !ts.isVariableDeclarationList(node.initializer)) {
      checkAssignTarget(node.initializer);
    } else if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      const args = node.arguments;
      if (args.length >= 2 && isGlobalRoot(args[0])) {
        if (
          isMemberCall(callee, 'Object', 'defineProperty') ||
          isMemberCall(callee, 'Reflect', 'defineProperty') ||
          isMemberCall(callee, 'Reflect', 'set') ||
          (ts.isIdentifier(callee) && callee.text === 'defineProperty')
        ) {
          pushZy(staticExprName(args[1]));
        } else if (isMemberCall(callee, 'Object', 'assign')) {
          for (let i = 1; i < args.length; i++) collectObjectKeys(args[i]);
        } else if (isMemberCall(callee, 'Object', 'defineProperties')) {
          collectObjectKeys(args[1]);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function scanHtmlAssigns(source, filePath, depth = 0) {
  const out = [];
  const scanAttrs = attrs => {
    for (const { name, value } of attrs) {
      if (!value) continue;
      const decoded = decodeEntities(value);
      if (/^on[a-z]+$/.test(name)) {
        out.push(...scanCodeAssigns(decoded, `${filePath}.js`));
      } else if (/^\s*javascript:/i.test(decoded)) {
        const jsBody = decoded
          .replace(/^\s*javascript:/i, '')
          .replace(/(?:%[0-9a-f]{2})+/gi, m => {
            try { return decodeURIComponent(m); } catch { return m; }
          });
        out.push(...scanCodeAssigns(jsBody, `${filePath}.js`));
      } else if (name === 'srcdoc' && depth < 4) {
        out.push(...scanHtmlAssigns(decoded, filePath, depth + 1));
      }
    }
  };
  const n = source.length;
  let i = 0;
  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (!/[a-zA-Z]/.test(source[lt + 1] ?? '')) {
      i = lt + 1;
      continue;
    }
    let j = lt + 1;
    while (j < n && !/[\s/>]/.test(source[j])) j++;
    const tag = source.slice(lt + 1, j).toLowerCase();
    const attrs = [];
    while (j < n) {
      while (j < n && (source[j] === '/' || /\s/.test(source[j]))) j++;
      if (j >= n) break;
      if (source[j] === '>') {
        j++;
        break;
      }
      const nameStart = j;
      while (j < n && !/[\s=/>]/.test(source[j])) j++;
      const name = source.slice(nameStart, j).toLowerCase();
      while (j < n && /\s/.test(source[j])) j++;
      let value = '';
      if (j < n && source[j] === '=') {
        j++;
        while (j < n && /\s/.test(source[j])) j++;
        if (j < n && (source[j] === '"' || source[j] === "'")) {
          const q = source[j++];
          const valStart = j;
          const end = source.indexOf(q, j);
          if (end < 0) {
            value = source.slice(valStart);
            j = n;
          } else {
            value = source.slice(valStart, end);
            j = end + 1;
          }
        } else {
          const valStart = j;
          while (j < n && !/[\s>]/.test(source[j])) j++;
          value = source.slice(valStart, j);
        }
      }
      if (name) attrs.push({ name, value });
    }
    scanAttrs(attrs);
    const closeRe = Object.hasOwn(HTML_RAW_CLOSE_RE, tag) ? HTML_RAW_CLOSE_RE[tag] : null;
    if (closeRe) {
      closeRe.lastIndex = j;
      const cm = closeRe.exec(source);
      const bodyEnd = cm ? cm.index : n;
      if (tag === 'script') {
        const typeAttr = attrs.find(a => a.name === 'type');
        const t = decodeEntities(typeAttr?.value ?? '').split(';')[0].trim().toLowerCase();
        if (!t || t === 'module' || t.endsWith('javascript') || t.endsWith('ecmascript')) {
          out.push(...scanCodeAssigns(source.slice(j, bodyEnd), `${filePath}.js`));
        }
      }
      i = cm ? closeRe.lastIndex : n;
    } else {
      i = j;
    }
  }
  return out;
}

function scanAssignsForFile(source, filePath) {
  if (/\.html$/i.test(filePath)) return scanHtmlAssigns(source, filePath);
  return scanCodeAssigns(source, filePath);
}

export function scanGlobals(dir) {
  const hits = [];
  const walk = d => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (CODE.test(n)) {
        const s = readFileSync(p, 'utf8');
        const names = [...new Set(s.match(NAME_RE) ?? [])];
        const assigns = [...new Set(scanAssignsForFile(s, p))];
        if (names.length || assigns.length) hits.push({ file: p, names, assigns });
      }
    }
  };
  walk(dir);
  return hits;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2] || 'dist';
  const hits = scanGlobals(dir);
  if (hits.length) {
    console.error(`生产包 ${dir}/ 里有 window.__zy* 全局：`);
    for (const h of hits) {
      console.error(`  ${h.file}: ${h.names.join(', ')}${h.assigns.length ? `（赋值 / 定义：${h.assigns.join(', ')}）` : ''}`);
    }
    process.exit(1);
  }
  console.log(`check-prod-globals: ${dir}/ 里没有 __zy* 全局`);
}
