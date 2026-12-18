#!/usr/bin/env node
// tools/check_m1_locked_derived.js —— M1 结果页「锁定态派生降级」守卫（R928c）
//
// 为什么立：
//   R927g 服务端白名单把未付费的真实利润/真实消耗/摊销额/摊完后利润置 null。
//   但结果页大量派生展示用 `null || 0` 取数 —— 锁定了却还算出「亏损 0 元」「全 0 趋势柱」
//   「摊完后利润 ¥0.00」「分享卡说本月赚 ¥0」这类**假数据**，零报错、界面看着正常。
//   本守卫用页面桩真跑 result.js（locked getLedger 喂进去），把这些派生面逐一钉死。
//
// 判据：
//   A 纯函数 buildTrend：任一月真实利润为 null ⇒ 整卡不出（[]）；数据齐全 ⇒ 正常出（反恒真）
//   B 页面 load() 真跑（桩云函数回 locked getLedger）：结论带/利润卡金额行/摊销摊完后利润/分享/趋势/异常 全部降级
//   C 对照真跑（unlocked）：同一份数据解锁时这些面照常出（证明不是恒空）
//   D wxml 静态兜底：trend/anom/利润卡解释行/展开块/摊销摊完后行 均带 realLocked 门
//
// 运行：node tools/check_m1_locked_derived.js

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAGE_JS = path.join(ROOT, 'subpkg/biz/month/result.js');
const PAGE_WXML = path.join(ROOT, 'subpkg/biz/month/result.wxml');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

function makePage(calls) {
  const NOOP = function () {};
  global.Page = function (c) { global.__cfg = c; };
  global.getApp = function () { return { globalData: { shop_id: 'shop_probe' } }; };
  global.wx = {
    showToast: NOOP, showModal: NOOP, navigateTo: NOOP, redirectTo: NOOP, switchTab: NOOP, reLaunch: NOOP,
    getStorageSync: function () { return ''; }, setStorageSync: NOOP, removeStorageSync: NOOP,
    showLoading: NOOP, hideLoading: NOOP, stopPullDownRefresh: NOOP,
    getSystemInfoSync: function () { return {}; },
    getAccountInfoSync: function () { return { miniProgram: { envVersion: 'develop' } }; },
    onNetworkStatusChange: NOOP, setNavigationBarTitle: NOOP,
    cloud: {
      callFunction: async function (arg) {
        const name = arg && arg.name;
        if (calls) calls.push(name);
        if (name === 'getLedger') {
          return { result: { code: 'SUCCESS', data: makeLedger(calls && calls._locked) } };
        }
        if (name === 'payQueryEntitlement') return { result: { code: 'SUCCESS', data: {} } };
        if (name === 'getMonthList') return { result: { code: 'SUCCESS', data: { list: [] } } };
        return { result: { code: 'SUCCESS', data: {} } };
      },
    },
  };
  delete require.cache[require.resolve(PAGE_JS)];
  require(PAGE_JS);
  const cfg = global.__cfg;
  const inst = {
    data: JSON.parse(JSON.stringify(cfg.data)),
    setData(o) { Object.assign(this.data, o); },
  };
  Object.keys(cfg).forEach((k) => { if (typeof cfg[k] === 'function') inst[k] = cfg[k].bind(inst); });
  return inst;
}

function makeLedger(locked) {
  const res = {
    income_total_fen: 10000000, expense_total_fen: 3000000, material_cost_fen: 3000000,
    gross_profit_fen: 4000000, gross_margin_pct: 60,
    operation_ref_profit_fen: 2000000,
    total_factor_real_profit_fen: locked ? null : -2000000,
    profit_diff_fen: locked ? null : -4000000,
    real_consume_fen: locked ? null : 3000000,
    effective_amortize_fen: locked ? null : 500000,
    ref_material_fen: 3000000, ref_material_source: 'direct', profit_caliber_version: 2,
  };
  return {
    shop_id: 'shop_probe', month: '2026-11', account_id: 'acc1', is_archive: false,
    income_items: [{ category: 'dine_in', name: '堂食', amount_fen: 10000000, sub_items: [] }],
    expense_items: [
      { category: 'rent', name: '房租', amount_fen: 2000000, sub_items: [] },
      { category: 'labor', name: '工资', amount_fen: 1000000, sub_items: [] },
    ],
    fixed_items_fen: { rent: 2000000, labor: 1000000, utility: null },
    indicators: [], indicator_scope: {}, three_cost: null,
    switches: { inventorySwitchOn: false, amortizeSwitchOn: true },
    amort_extra: {
      switch_on: true, this_fen: locked ? null : 500000, remaining_periods: 10, end_month: '2027-09',
      after_profit_fen: locked ? null : -1500000, profit_basis: 'total_factor',
    },
    effective_lump_sum_fen: 0, lump_sum_fen: 0, direct_consume_fen: 0,
    stock_take_done: false, traffic: {},
    result: res,
    // 🔴 R930：判定层（保本点/行业对照）与真实利润同锁；未解锁时服务端不下发行业数据
    feature_unlocked: { real_profit: !locked, break_even: !locked, industry: !locked },
  };
}

(async () => {
  console.log('[R928c] M1 结果页锁定态派生降级守卫');

  sec('A · buildTrend：null 利润 ⇒ 整卡不出（不补 0 成假柱）；数据齐全 ⇒ 正常出');
  const callsA = []; callsA._locked = false;
  const instA = makePage(callsA);
  const mixed = [
    { account_id: 'a', month: '2026-10', result: { total_factor_real_profit_fen: -1000000 } },
    { account_id: 'b', month: '2026-11', result: { total_factor_real_profit_fen: null } },
  ];
  const tNull = instA.buildTrend(mixed);
  check('A-① 🔴 任一月真实利润为 null ⇒ buildTrend 返回 []（fail-closed，不出全 0 平线）',
    Array.isArray(tNull) && tNull.length === 0, JSON.stringify(tNull));
  const okSnaps = [
    { account_id: 'a', month: '2026-10', result: { total_factor_real_profit_fen: -1000000 } },
    { account_id: 'b', month: '2026-11', result: { total_factor_real_profit_fen: 2000000 } },
  ];
  const tOk = instA.buildTrend(okSnaps);
  check('A-② 反恒真：真实利润齐全 ⇒ 正常出 2 根柱（证明 A-① 不是恒空）',
    Array.isArray(tOk) && tOk.length === 2 && tOk[1].up === true && tOk[0].up === false,
    JSON.stringify(tOk.map((x) => [x.month, x.up])));

  sec('B · 页面 load() 真跑（locked getLedger）：派生面全部降级');
  const callsB = []; callsB._locked = true;
  const instB = makePage(callsB);
  instB.data.month = '2026-11';
  await instB.load();
  const dB = instB.data;
  check('B-① 锁定标记生效：r.realLocked=true，真实利润不渲染（r.trueProfit 为空串，非 0.00）',
    dB.r && dB.r.realLocked === true && dB.r.trueProfit === '', JSON.stringify({ locked: dB.r && dB.r.realLocked, tp: dB.r && dB.r.trueProfit }));
  check('B-② 🔴 顶部结论带不出（bandClass/bandText 空）—— null 不能当 0 判「亏损」',
    dB.bandClass === '' && dB.bandText === '', JSON.stringify({ c: dB.bandClass, t: dB.bandText }));
  check('B-③ 🔴 利润卡解释行隐藏（摊销金额/一次算清/倒轧库存/不盘点提示 全空）',
    dB.r.amortText === '' && dB.r.lumpText === '' && dB.r.profitBasis === '' && dB.r.noStockTakeTip === '',
    JSON.stringify({ a: dB.r.amortText, l: dB.r.lumpText, b: dB.r.profitBasis }));
  check('B-④ 🔴 摊销卡：摊完后月利润为空（不显示 ¥0.00）；还剩几期/摊完月 仍保留（免费信息）',
    dB.amortView && dB.amortView.afterFen === '' && dB.amortView.remain === 10 && dB.amortView.endMonth === '2027-09',
    JSON.stringify({ after: dB.amortView && dB.amortView.afterFen, remain: dB.amortView && dB.amortView.remain }));
  check('B-⑤ 🔴 分享卡不带假利润（shareFacts.profitFen === undefined）',
    dB.shareFacts && dB.shareFacts.profitFen === undefined, JSON.stringify({ pf: dB.shareFacts && dB.shareFacts.profitFen }));
  check('B-⑥ 🔴 趋势与异常清单不加载（trend=[]、anom.has=false，且没为历史月多调 getLedger）',
    Array.isArray(dB.trend) && dB.trend.length === 0 && dB.anom && dB.anom.has === false
    && callsB.filter((n) => n === 'getLedger').length === 1,
    'getLedger 调用次数=' + callsB.filter((n) => n === 'getLedger').length + ' trend=' + (dB.trend || []).length);
  check('B-⑦ 免费内容仍在：参考利润/收入/毛利/费用结构 照常装配（判定层除外）',
    dB.r.refProfit && dB.r.income && dB.r.grossProfit && dB.r.expense,
    JSON.stringify({ ref: dB.r.refProfit, inc: dB.r.income, gp: dB.r.grossProfit }));
  // 🔴 R930：判定层锁定（保本点 / 行业对照 / 三项成本率）—— 不跑保本计算、不出行业对照、给权益清单锁定卡
  check('B-⑧ 🔴 R930 判定层锁定：judgeLocked=true、be.locked=true（无保本数）、inds 空、threeView 不显示',
    dB.judgeLocked === true && dB.be && dB.be.locked === true && dB.be.ok !== true
    && Array.isArray(dB.inds) && dB.inds.length === 0 && dB.threeView && dB.threeView.show === false,
    JSON.stringify({ jl: dB.judgeLocked, be: dB.be, inds: (dB.inds || []).length, tv: dB.threeView && dB.threeView.show }));
  check('B-⑨ 🔴 R930 锁定卡权益清单：标题/引导/4 条权益/免费说明/CTA 齐备（文案来自 terms 单源）',
    dB.m1Lock && dB.m1Lock.title && dB.m1Lock.lead && Array.isArray(dB.m1Lock.items) && dB.m1Lock.items.length === 4
    && dB.m1Lock.free && dB.m1Lock.cta,
    JSON.stringify({ items: dB.m1Lock && dB.m1Lock.items && dB.m1Lock.items.length, cta: dB.m1Lock && dB.m1Lock.cta }));
  check('B-⑩ 🔴 R930 锁定态不带出保本数：shareFacts.breakEvenFen undefined、_beRaw 为空对象',
    dB.shareFacts && dB.shareFacts.breakEvenFen === undefined && instB._beRaw && Object.keys(instB._beRaw).length === 0,
    JSON.stringify({ beFen: dB.shareFacts && dB.shareFacts.breakEvenFen, raw: instB._beRaw }));

  sec('C · 对照真跑（unlocked getLedger）：同一份数据解锁时这些面照常出');
  const callsC = []; callsC._locked = false;
  const instC = makePage(callsC);
  instC.data.month = '2026-11';
  await instC.load();
  const dC = instC.data;
  check('C-① 解锁态：结论带/真实利润/摊销摊完后利润/分享利润 都正常（非恒空）',
    dC.r.realLocked === false && dC.r.trueProfit !== '' && dC.bandClass !== '' && dC.amortView.afterFen !== ''
    && dC.shareFacts.profitFen === -2000000,
    JSON.stringify({ tp: dC.r.trueProfit, band: dC.bandClass, after: dC.amortView.afterFen, pf: dC.shareFacts.profitFen }));
  check('C-③ 反恒真：解锁态 judgeLocked=false、保本线照常算出（be.ok=true）',
    dC.judgeLocked === false && dC.be && dC.be.ok === true,
    JSON.stringify({ jl: dC.judgeLocked, beOk: dC.be && dC.be.ok }));
  check('C-② 解锁态：loadChecklist 照常执行（会去取历史月 getMonthList）',
    callsC.indexOf('getMonthList') >= 0, 'calls=' + callsC.join(','));

  sec('D · wxml 静态兜底（防将来有人只改 js 忘了模板）');
  const WX = fs.readFileSync(PAGE_WXML, 'utf8');
  const RJS = fs.readFileSync(PAGE_JS, 'utf8');
  check('D-① 锁定态清空趋势/异常（js：load 不调 loadChecklist + loadChecklist 自带 real_profit 早退；wxml 条件保持原样）',
    /if \(!realLocked\) this\.loadChecklist\(d\);/.test(RJS)
    && /feature_unlocked\.real_profit === false\) \{[\s\S]{0,120}?trend: \[\]/.test(RJS)
    && /wx:if="\{\{trend\.length\}\}"/.test(WX) && /wx:if="\{\{anom\.has\}\}"/.test(WX));
  check('D-② 利润卡解释行（摊销/一次算清/倒轧库存/不盘点提示）整块包在 !r.realLocked 内',
    /<block wx:if="\{\{!r\.realLocked\}\}">[\s\S]{0,900}?r\.amortText[\s\S]{0,900}?r\.noStockTakeTip/.test(WX));
  check('D-③ 利润拆解展开块与摊销「摊完后利润」行均带 realLocked/afterFen 门',
    /wx:if="\{\{profitCalcOpen && !r\.realLocked\}\}"/.test(WX)
    && /wx:if="\{\{amortView\.afterFen\}\}"[\s\S]{0,300}?amortAfterLbl/.test(WX));
  check('D-④ R930 判定层锁定卡在 wxml 存在且带权益清单循环 + 收费说明入口（judgeLocked 门）',
    /wx:if="\{\{judgeLocked\}\}"/.test(WX) && /wx:for="\{\{m1Lock\.items\}\}"/.test(WX)
    && /bindtap="goPricing"\>\{\{m1Lock\.cta\}\}/.test(WX));

  console.log('\n===== R928c M1 锁定态派生降级守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('守卫异常：', (e && e.stack) || e); process.exit(1); });
