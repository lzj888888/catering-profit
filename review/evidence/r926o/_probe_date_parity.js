// R926o 前后端日期归一逐条对拍（生产单源真跑）
// 前端 utils/pasteParser.js::normDate vs 云端 cloudfunctions/importSalesBill/service.js::normalizeDate
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const FE = require(path.join(ROOT, 'utils/pasteParser.js')).normDate;

// 云端 service.js 依赖 wx-server-sdk 无法直接 require ⇒ 从源码抽出 normalizeDate + isDateRangeLike 原文执行（engine-truth-audit 进阶A法）
const SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/service.js'), 'utf8');
function extractFn(name) {
  const re = new RegExp('function ' + name + '\\([^)]*\\)[\\s\\S]*?\\n}');
  const m = SRC.match(re);
  if (!m) throw new Error('抽不到云端函数 ' + name);
  return m[0];
}
const srcRange = extractFn('isDateRangeLike');
const srcNorm = extractFn('normalizeDate');
const srcConst = SRC.match(/const RANGE_LINK = [^;]+;/)[0];
const BE = new Function(srcConst + '\n' + srcRange + '\n' + srcNorm + '\nreturn normalizeDate;')();

const CASES = [
  '20260910', '2026-09-10', '2026/9/1', '2026.09.10', '2026091', '202609101',
  '2026-13-40', '2026-02-30', '', '  2026-09-10  ', 'abc', '2026-09-10 12:00',
  '2026-06-12~2026-07-15', '6月12日-7月15日', '20260910abc', '2026-1-1',
];
console.log('===== R926o 前后端日期对拍 =====');
let diff = 0;
CASES.forEach((v) => {
  const a = FE(v), b = BE(v);
  const same = a === b;
  if (!same) diff++;
  console.log('  ' + (same ? '✅' : '❌') + ' ' + JSON.stringify(v).padEnd(24) + ' 前端=' + JSON.stringify(a).padEnd(22) + ' 云端=' + JSON.stringify(b));
});
console.log('\n不一致 ' + diff + ' / ' + CASES.length);
console.log('\n===== 结论：' + (diff === 0 ? '同源' : '❌ 有差异，需修') + ' =====');
process.exit(diff === 0 ? 0 : 1);
