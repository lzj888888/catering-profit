// tools/check_r921_shared_rules.js —— R921 守卫：共享判定单源 + 两个筛选 + allItems 不许复活
//
// 为什么要有这个守卫（三司会诊两家共同要求）：
//   豆包：「把'是否低于阈值''是否样本不足'写成一个共用函数，导出和页面筛选都调用它。
//          否则两处口径迟早不一致。」
//   功夫：「短标签和页面上的文案用同一个常量，避免两处措辞漂移。」
//   ⇒ 「两家都要求同一件事」正是最该被机器钉住的东西 —— 靠人记会漂。
//
// 本守卫钉四件事：
//   ① 判定逻辑只在 utils/dishReviewRules.js 一处，页面/导出**不得**另写一套
//   ② 页面筛选必须调 isLowMarginRow（不是自己写 `marginPct < th`）
//   ③ allItems 死数据不得复活（wxml 引用 0 次）
//   ④ 「低于阈值」必须严格小于（等于不算）—— 两家都明确要求的边界
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripComments = (s) => String(s || '')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

console.log('============ R921 共享判定单源守卫 ============');

// ===== A. 单源模块存在且导出必需符号 =====
const rulesPath = 'utils/dishReviewRules.js';
const rulesSrc = fs.existsSync(path.join(ROOT, rulesPath)) ? rd(rulesPath) : '';
check('A-① 共享判定模块存在', rulesSrc.length > 500, rulesSrc.length + ' 字符');
const needExports = ['judgeLowMargin', 'isLowMarginRow', 'actionLabel', 'belowText', 'marginPctOf', 'STATE'];
check('A-② 必需导出符号齐（判据不靠猜）',
  needExports.every((k) => new RegExp('\\b' + k + '\\b').test(rulesSrc)),
  needExports.join(', '));

// ===== B. 「低于阈值」必须严格小于 =====
//   两家都明确要求：等于阈值不算低于。
const judgeBody = (() => {
  const s = stripComments(rulesSrc);
  const i = s.indexOf('function judgeLowMargin');
  return i >= 0 ? s.slice(i, i + 1800) : '';
})();
check('B-① judgeLowMargin 函数体可定位（防扫空恒绿）', judgeBody.length > 200, judgeBody.length + ' 字符');
check('B-② 🔴 「低于」用严格小于 `mp < th`（等于不算 —— 两家都要求的边界）',
  /mp\s*<\s*th\b/.test(judgeBody) && !/mp\s*<=\s*th\b/.test(judgeBody),
  /mp\s*<=\s*th\b/.test(judgeBody) ? '发现 <=（等于会被算成低于）' : '严格小于');

// ===== C. 页面不得另写一套判定 =====
const pageSrc = rd('pages/m3/dishreview/index.js');
const pageNoCmt = stripComments(pageSrc);
check('C-① 页面已 require 共享判定模块',
  /require\(['"][^'"]*dishReviewRules\.js['"]\)/.test(pageSrc));
// 页面筛选必须调 isLowMarginRow
check('C-② 🔴 页面筛选调用 isLowMarginRow（不得自己写 marginPct < 阈值）',
  /Rules\.isLowMarginRow\s*\(/.test(pageNoCmt));
// 导出两列必须调共享判定
check('C-③ 🔴 导出调用 judgeLowMargin / belowText / actionLabel',
  /Rules\.judgeLowMargin\s*\(/.test(pageNoCmt)
  && /Rules\.belowText\s*\(/.test(pageNoCmt)
  && /Rules\.actionLabel\s*\(/.test(pageNoCmt));
// 反向腿：页面里不得出现"自己写一套低毛利判定"的形态
//   （裸比较 `marginPct < th` 只允许出现在 markRows 的 belowOf 里做**标红**，
//    那是显示层，不是"是否低毛利"的判定 —— 两者语义不同，不冲突）
const bareCmp = (pageNoCmt.match(/marginPct\s*<\s*(th|thForExport|th1)\b/g) || []).length;
check('C-④ 反向腿：不得新增裸 `marginPct < 阈值` 判定（标红用 belowOf 除外）',
  bareCmp === 0, '命中 ' + bareCmp + ' 处');

// ===== D. allItems 死数据不得复活 =====
const wxmlNoCmt = stripComments(rd('pages/m3/dishreview/index.wxml'));
check('D-① 🔴 wxml 里 allItems 引用必须为 0（它是死数据，两家都要求删）',
  (wxmlNoCmt.match(/allItems/g) || []).length === 0,
  'wxml 命中 ' + (wxmlNoCmt.match(/allItems/g) || []).length);
check('D-② 🔴 页面 js 里不得再**产出** allItems 字段',
  !/allItems\s*:/.test(pageNoCmt),
  /allItems\s*:/.test(pageNoCmt) ? '仍有产出点' : '已清');

// ===== E. 两个筛选都在，且没有做两家反对的筛选 =====
check('E-① 按象限筛选存在（onFilterQuad）', /onFilterQuad\s*\(/.test(pageNoCmt));
check('E-② 只看低于阈值筛选存在（onFilterLow）', /onFilterLow\s*\(/.test(pageNoCmt));
check('E-③ 清除筛选存在（onClearQtFilter）', /onClearQtFilter\s*\(/.test(pageNoCmt));
check('E-④ 带象限预设跳转（gotoQuadTable 读 dataset.qk）',
  /gotoQuadTable\s*\([\s\S]{0,400}?dataset[\s\S]{0,80}?qk/.test(pageNoCmt));
// 两家都反对：毛利率区间筛选
check('E-⑤ 反向腿：不得出现毛利率区间筛选（两家都反对）',
  !/marginRange|marginMin|marginMax|毛利率区间/.test(pageNoCmt),
  '未发现区间筛选取值');

// ===== F. 自失效护栏 =====
check('F-① 扫描面非空（防扫空恒绿）',
  pageNoCmt.length > 5000 && rulesSrc.length > 500,
  'page=' + pageNoCmt.length + ' rules=' + rulesSrc.length);

console.log('\n===== R921 共享判定单源守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
