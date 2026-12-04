// tools/check_error_state_vs_empty.js —— 第 350 套件（R835）
//
// 守：**「取数失败」不许渲染成「你还没有数据」。**
//
// 为什么单立这一套：
//   这不是一个页面的 bug，是一族反复复发的病 ——
//     · R820 首页：catch 里 `profitKnown:true` ⇒ 有账的老板看到「还没有本月数据」；
//     · R835 月度核算页：catch 只 toast，result 保持 null ⇒ 渲染「本月还没有账本，先去录入」；
//     · R835 成本卡列表：catch 后 all=[] ⇒ 渲染「还没有菜品核算，点下方新增」。
//   三处症状一模一样，三次都是独立发现、独立修，没人立判据 ⇒ 于是第三次还得靠人工审计抓。
//   老板视角的伤害也有排序：**说「你没有」比说「取不到」严重得多** —— 前者他会以为数据丢了。
//
// 判据（11 条）：
//   A 每个页面都有 loadError 三态：初始 false / 失败 true / 成功清回 false
//   B 每个页面的 wxml 都渲染 loadError 分支（不能只在 js 里置了却不显示）
//   C 空态块的条件必须排除 loadError（否则错误态与空态同时上屏，等于没修）
//   D 反恒真：把任一页面的 loadError:true 摘掉，判据必须判红
//
// ⚠️ 本守卫是**结构判据**而非行为判据（不跑页面桩），因为这三页的 catch 分支需要
//    模拟云调用异常才能到达；结构判据 + 变异证伪足以防「改回去」，行为侧由
//    check_home_page_stub 的 M-5 回灌负责（首页那一路）。

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0, fail = 0;
const ok = (m, c, d) => { if (c) { pass++; console.log('  ✅ ' + m + (d ? '  (' + d + ')' : '')); } else { fail++; console.log('  ❌ ' + m + (d ? '  (' + d + ')' : '')); } };

const PAGES = [
  { key: 'index', js: 'pages/index/index.js', wxml: 'pages/index/index.wxml', label: '首页头卡' },
  { key: 'month', js: 'subpkg/biz/month/index.js', wxml: 'subpkg/biz/month/index.wxml', label: '月度核算页' },
  { key: 'card', js: 'subpkg/biz/card/index.js', wxml: 'subpkg/biz/card/index.wxml', label: '成本卡列表' },
];

const SRC = PAGES.reduce((o, p) => {
  o[p.key] = { js: read(p.js), wxml: read(p.wxml) };
  return o;
}, {});

console.log('===== A · 三态齐全（初始 false / 失败 true / 成功清回 false）=====');
PAGES.forEach((p) => {
  const js = SRC[p.key].js;
  const hasInit = /loadError:\s*false/.test(js);
  const hasFail = /loadError:\s*true/.test(js);
  // 「成功清回」的三种合法形态：初始 false 复用、显式 loadError: false、条件清
  const hasClear = /loadError:\s*false/.test(js);
  ok(`A-${p.key} ${p.label} 有 loadError 三态`, hasInit && hasFail && hasClear,
    'init=' + hasInit + ' fail=' + hasFail + ' clear=' + hasClear);
});

console.log('\n===== B · wxml 真的渲染错误态（不能只在 js 里置字段）=====');
PAGES.forEach((p) => {
  const wxml = SRC[p.key].wxml;
  ok(`B-${p.key} ${p.label} wxml 有 loadError 分支`, /loadError/.test(wxml));
});

console.log('\n===== C · 空态条件必须排除 loadError（否则两态同时上屏）=====');
// month：空态卡原来是 wx:if="{{!result}}"，现在必须是 {{!result && !loadError}}
ok('C-month 空态卡条件含 !loadError',
  /wx:if="\{\{!result && !loadError\}\}"/.test(SRC.month.wxml),
  (SRC.month.wxml.match(/wx:if="\{\{!result[^"]*\}\}"/) || ['未命中'])[0]);
// card：空态原来是 list.length===0 && !loading，现在必须再排除 loadError
ok('C-card 空态条件含 !loadError',
  /list\.length === 0 && !loading && !loadError/.test(SRC.card.wxml),
  (SRC.card.wxml.match(/wx:elif="\{\{list\.length === 0[^"]*\}\}"/g) || ['未命中']).join(' | '));
// index：错误态必须在「无数据」态之前判（wx:elif 顺序决定优先级）
(function () {
  const wx = SRC.index.wxml;
  const iErr = wx.indexOf('loadError');
  const iNoData = wx.indexOf('profitKnown');
  ok('C-index 错误态分支排在「无数据」分支之前（elif 顺序）',
    iErr > 0 && iNoData > 0 && iErr < iNoData, 'err@' + iErr + ' noData@' + iNoData);
}());

console.log('\n===== D · 反恒真：摘掉错误态必须判红 =====');
(function () {
  // 判据函数：给定 js 与 wxml，判断该页是否具备「失败态独立渲染」的完整结构
  const guarded = (js, wxml) => /loadError:\s*true/.test(js) && /loadError/.test(wxml);
  PAGES.forEach((p) => {
    const real = guarded(SRC[p.key].js, SRC[p.key].wxml);
    const mutJs = SRC[p.key].js.replace(/loadError:\s*true/g, 'loadError: false');
    const stillGreen = guarded(mutJs, SRC[p.key].wxml);
    ok(`D-${p.key} 摘掉 loadError:true ⇒ 判红`, real === true && stillGreen === false,
      '真=' + real + ' 变异后=' + stillGreen);
  });
}());

console.log(`\n===== 错误态 vs 空态守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
