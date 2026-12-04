export const IMPORT_MAX_BYTES = 8 * 1024 * 1024, IMPORT_MAX_QUESTIONS = 6000, IMPORT_MAX_TOTAL = 20000;
export const STEM_MAX = 600, OPTION_MAX = 200;
const mb = (n: number) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
export const totalIssue = (have: number, add: number): string | null =>
  have + add > IMPORT_MAX_TOTAL ? `已导入 ${have} 题，再加 ${add} 题会超过上限 ${IMPORT_MAX_TOTAL} 题（题太多会让进关变慢）。请先「清除已导入」或少导入一些。` : null;
export const sizeIssue = (size: number): string | null =>
  size > IMPORT_MAX_BYTES ? `文件太大（${mb(size)} MB），一次最多导入 ${mb(IMPORT_MAX_BYTES)} MB / ${IMPORT_MAX_QUESTIONS} 题。请按年级或科目拆成几个文件分别导入。` : null;
export function encodingIssue(text: string, name = ''): string | null {
  if (!text.includes('\uFFFD')) return null;
  const n = text.split('\uFFFD').length - 1;
  return /\.csv$/i.test(name)
    ? `这个 CSV 不是 UTF-8 编码（有 ${n} 处乱码，常见于 Excel 直接保存的 GBK 文件）。请在 Excel 里「另存为 → CSV UTF-8（逗号分隔）」后重新导入。`
    : `这个文件不是 UTF-8 编码（有 ${n} 处乱码）。请用 UTF-8 重新保存后再导入。`;
}
export const countIssue = (n: number): string | null =>
  n > IMPORT_MAX_QUESTIONS ? `文件里有 ${n} 题，一次最多导入 ${IMPORT_MAX_QUESTIONS} 题。请按年级或科目拆成几个文件分别导入。` : null;
export const yieldFrame = () => new Promise<void>(r => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 0)));
