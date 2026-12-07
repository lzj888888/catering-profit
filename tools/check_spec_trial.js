// tools/check_spec_trial.js
// R896ny · 规格试算三个 bug（李老师真机报的）
//
// 钉住三件事（真跑 handler，不是读源码猜）：
//   ① 「填入规格售价」必须真的把建议价写进规格售价框
//      改前根因：calcSpecs 的 byKey 只拷了格式化字符串 suggestYuan，没拷原始 reverse_price_fen，
//      而 useSpecSuggest 读的正是原始字段 ⇒ 恒 undefined ⇒ 静默 return（点了没反应）
//   ② 改「目标毛利率」必须让规格结果失效（否则界面显示按旧毛利率算的过期数）
//   ③ 空明细点「规格试算」必须给提示（改前静默返回 = 点了没反应）
'use strict';
const path = require('path');
const Module = require('module');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };

const store = {};
const toasts = [];
let pageDef = null;
global.wx = {
  getStorageSync: (k) => store[k] || '', setStorageSync: (k, v) => { store[k] = v; }, removeStorageSync: (k) => { delete store[k]; },
  getSystemInfoSync: () => ({ windowWidth: 375, statusBarHeight: 20 }), getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  showToast: (o) => toasts.push(o && o.title), showModal: (o) => { if (o && o.success) o.success({ confirm: true }); },
  navigateTo: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {}, stopPullDownRefresh: () => {},
  getFileSystemManager: () => ({ writeFile: () => {}, readFile: () => {} }), env: { USER_DATA_PATH: '/tmp' },
};
global.getApp = () => ({ globalData: { shop_id: 's1', shopLoaded: true }, on: () => {} });
global.Page = (d) => { pageDef = d; };
global.Component = () => {};
global.getCurrentPages = () => [{ route: 'subpkg/biz/card/edit' }];
const origLoad = Module._load;
Module._load = function (req) {
  try { return origLoad.apply(this, arguments); } catch (e) {
    if (/^\.\.\/|^\.\//.test(req) || /^utils|^miniprogram/.test(req)) return new Proxy({}, { get: () => () => ({}) });
    throw e;
  }
};
try { require(path.join(ROOT, 'subpkg/biz/card/edit.js')); } catch (e) { console.log('  require: ' + e.message); } finally { Module._load = origLoad; }
chk('① 取到 Page 定义', !!pageDef && typeof pageDef.useSpecSuggest === 'function');
if (!pageDef || !pageDef.useSpecSuggest) process.exit(1);

const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;

function mkCtx(data) {
  const ctx = { data: Object.assign({ specRows: [], targetMargin: 60, lines: [], cardType: '1', calcMode: 'A', auxYuan: 0, batchOutput: 0 }, data) };
  ctx.setData = function (p) { Object.assign(this.data, p); };
  return ctx;
}

// ===== ① 填入规格售价 真跑 =====
console.log('\n=== ① 点「填入规格售价」真的写进售价框 ===');
// 模拟一次试算后的 specRows（result 里**按修复后**含 reverse_price_fen）
const rows = [{
  spec_key: 'per100g', name: '每100克', enabled: true, portionG: 500, priceYuan: '',
  result: { spec_key: 'per100g', price_fen: 0, unit_cost_fen: 30000, needPortion: false, costYuan: '3.00', marginPct: null, suggestYuan: '7.24', reverse_price_fen: 724 },
}];
const c1 = mkCtx({ specRows: JSON.parse(JSON.stringify(rows)) });
pageDef.useSpecSuggest.call(c1, { currentTarget: { dataset: { spec: 'per100g' } } });
chk('① 回填后该规格售价 = 7.24', String(c1.data.specRows[0].priceYuan) === '7.24', c1.data.specRows[0].priceYuan);

// 负向对照：要是 result 里**没有** reverse_price_fen（改前的真实现），必须回填不了
const rowsOld = JSON.parse(JSON.stringify(rows));
delete rowsOld[0].result.reverse_price_fen;
const c2 = mkCtx({ specRows: rowsOld });
pageDef.useSpecSuggest.call(c2, { currentTarget: { dataset: { spec: 'per100g' } } });
chk('① 负向对照：result 缺 reverse_price_fen 时**确实**一动不动（证明确实是那个漏字段导致点不动）',
  c2.data.specRows[0].priceYuan === '', JSON.stringify(c2.data.specRows[0].priceYuan));

// ===== ② 改目标毛利率 ⇒ 规格结果失效 =====
console.log('\n=== ② 改目标毛利率后规格旧结果失效 ===');
const c3 = mkCtx({ targetMargin: 60, specRows: JSON.parse(JSON.stringify(rows)) });
chk('② 改之前有 result', !!c3.data.specRows[0].result);
pageDef.onTargetMargin.call(c3, { detail: { value: '20' } });
chk('② 改成 20% 后 targetMargin 已更新', String(c3.data.targetMargin) === '20', c3.data.targetMargin);
chk('② 改成 20% 后该规格 result 被清空（不再显示按 60% 算的过期数）',
  c3.data.specRows[0].result === null, JSON.stringify(c3.data.specRows[0].result));
chk('② 清空不影响已填的规格售价与克重',
  c3.data.specRows[0].portionG === 500 && c3.data.specRows[0].priceYuan === '', 'g=' + c3.data.specRows[0].portionG);

// ===== ③ 空明细点试算必须有提示 =====
console.log('\n=== ③ 空明细点「规格试算」给提示 ===');
const c4 = mkCtx({ specRows: [{ spec_key: 'per100g', enabled: true, portionG: '', priceYuan: '' }], lines: [] });
c4.buildCalcLines = () => [];
const tBefore = toasts.length;
Promise.resolve(pageDef.calcSpecs.call(c4)).then(() => {
  chk('③ 空明细 ⇒ 弹出提示（不是静默）', toasts.length > tBefore, toasts[toasts.length - 1] || '');

  // ===== ④ 文案 =====
  console.log('\n=== ④ 文案点名毛利率来源 ===');
  chk('④ 规格区说明了「建议价用的是上面目标毛利率」', /目标毛利率/.test(TERMS.card.specMarginSourceTip || ''), TERMS.card.specMarginSourceTip);
  chk('④ 回填按钮名对得上「规格售价」这一格', /规格售价/.test(TERMS.card.specApplyBtn || ''), TERMS.card.specApplyBtn);

  // ===== ⑤ 防恒真 =====
  console.log('\n=== ⑤ 反恒真 ===');
  const SRC = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  chk('⑤ byKey 里确实拷了 reverse_price_fen（否则 ① 又会退化）',
    /reverse_price_fen:\s*s\.reverse_price_fen/.test(SRC));
  chk('⑤ onTargetMargin 里确实清了 specRows 的 result',
    /onTargetMargin[\s\S]{0,700}?specRows[\s\S]{0,200}?result:\s*null/.test(SRC));
  chk('⑤ calcSpecs 里有空明细提示（needLineForCalc）',
    /async calcSpecs[\s\S]{0,600}?needLineForCalc/.test(SRC));

// ===== ⑦ R896nzb 文案口径（豆包+功夫一致）=====
console.log('\n=== ⑦ 两个毛利率 / 克重说明 / 元后缀 ===');
chk('⑦ 标签不再叫容易误解的「规格毛利率」', /当前毛利率/.test(TERMS.card.specMarginLabel || ''), TERMS.card.specMarginLabel);
chk('⑦ 标签点名口径「按…售价」', /售价/.test(TERMS.card.specMarginLabel || ''), TERMS.card.specMarginLabel);
chk('⑦ 建议价改名「目标价」并点名按目标毛利率反推', /目标价/.test(TERMS.card.specSuggestLabel || '') && /反推/.test(TERMS.card.specSuggestLabel || ''), TERMS.card.specSuggestLabel);
chk('⑦ 说明「填进去就相等」（消除两个毛利率的困惑）', /填入规格售价/.test(TERMS.card.specSuggestNote || '') && /目标值/.test(TERMS.card.specSuggestNote || ''), TERMS.card.specSuggestNote);
chk('⑦ 克重提示说清任意克数都能填（102/230/580）', /230/.test(TERMS.card.specPortionHint || '') && /580/.test(TERMS.card.specPortionHint || ''), TERMS.card.specPortionHint);
const WXMLZ = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
chk('⑦ 调料分摊输入框后带静态「元」（在 input 标签外面）',
  /bindinput="onAux"[\s\S]{0,120}?\/>\s*<text class="unit-suffix">元<\/text>/.test(WXMLZ));

  console.log('\n===== 规格试算守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
});
