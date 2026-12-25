// tools/check_demo_page.js —— R971 模拟示范店（整店形态 + 四块真交互）守卫
// 运行：node tools/check_demo_page.js   （EXIT 0 = 全绿）
//
// 背景（李老师 2026-12-26）：示范店要像「一家真实店铺的首页」——上面有本月利润、
//   下面三张模块卡都在，点进去能改能算；含 M3 套餐计算、成本卡、原料库数据；
//   给未付款老板看「能带给他什么」；渐进导览（箭头/红框）提示重点；不做免费/会员两套对照。
//
// 判据：
//   D1 四件套 + 注册 + 提审材料 + 浅橙导航 + 整店骨架（hero/模块卡/仿底栏）
//   D2 隔离性：零云调用/零存储/纯内存 demoStore/边界/仅 owner 可进/购买页入口
//   D3 canonical seed 19 项快照 + 五份引擎逐字节同源 + 套餐口径
//   D4 页面桩真跑：首页真数、4 张卡（含套餐）、改房租、改套餐价、改原料、算结果
//   D5 回退：全局恢复（真跑）、字段级↺、去真店、边界
//   D6 措辞与视觉红线（仅本机试算 / 字号 / 触控 / 输入属性）
//   D7 双副本 terms + 首页三圆未破 + 导览渐进可跳过
//   DV 三条真变异回灌
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
};
const seed = require('../utils/demo/seed');
const store = require('../utils/demo/store');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }
function judge(id, cond, msg) { if (cond) ok(id, msg); else no(id, msg); }

console.log('===== R971 模拟示范店（整店形态）守卫 =====');

const BASE = 'pages/demo/index';
const js = read(BASE + '.js');
const wxml = read(BASE + '.wxml');
const wxss = read(BASE + '.wxss');
const json = read(BASE + '.json');
const app = read('app.json');
const manifest = read('specs/dev-specs/上线材料_提审材料包_v1.md');
const termsA = read('miniprogram/i18n/terms.js');
const termsB = read('specs/dev-specs/i18n/terms.js');
const homeJs = read('pages/index/index.js');
const homeWxml = read('pages/index/index.wxml');
const storeSrc = read('utils/demo/store.js');
const plansJs = read('pages/plans/index.js');
const plansWxml = read('pages/plans/index.wxml');

// ===== D1 文件与整店骨架 =====
const files = ['.js', '.wxml', '.wxss', '.json'].filter((e) => !read(BASE + e));
judge('D1-①', files.length === 0, '四件套齐全' + (files.length ? '（缺 ' + files.join('/') + '）' : ''));
judge('D1-②', app.includes('"pages/demo/index"'), 'app.json 已注册 pages/demo/index');
judge('D1-③', manifest.includes('`pages/demo/index`') && manifest.includes('模拟示范店'), '提审材料 §4 已按模拟示范店登记');
judge('D1-④', /"navigationBarBackgroundColor"\s*:\s*"#F4E3C8"/.test(json), '浅橙导航与真店 #FFFDF8 视觉隔离');
judge('D1-⑤', /class="hero dm-hero/.test(wxml) && /class="mod main/.test(wxml) && /class="mod-row"/.test(wxml)
  && /class="dm-tabbar"/.test(wxml), '首页照真实店铺骨架：深蓝 hero + 一大两小模块卡 + 仿底栏');

// ===== D2 隔离性与入口 =====
const forbidden = [/\bapi\.call\s*\(/, /\bwx\.request\s*\(/, /\bwx\.cloud\b/, /\bcloud\.database\b/,
  /require\([^)]*cloudfunctions/, /wx\.setStorage/, /wx\.getStorage/, /\bdb\.collection\b/];
const hit = forbidden.filter((re) => re.test(js) || re.test(storeSrc));
judge('D2-①', hit.length === 0, '页面与 demoStore 零云调用/零网络请求/零本地存储（命中 ' + hit.length + '）');
judge('D2-②', !/setStorage|getStorage|wx\.storage/.test(storeSrc) && /let sessionState = null/.test(storeSrc),
  'demoStore 纯内存会话态（冷启动天然回原始样例）');
judge('D2-③', /st\.isDemo\s*=\s*true/.test(storeSrc) && /delete st\.shop_id/.test(storeSrc)
  && /delete st\.user_id/.test(storeSrc) && /checkBoundary/.test(storeSrc),
  'demoStore 强制 isDemo 边界并禁真实 shop_id/user_id');
judge('D2-④', /isClerk/.test(homeWxml) && /role === 'cost_clerk'/.test(js),
  '首页入口对成本录入员隐藏，demo 页对员工直接分流回 M3');
judge('D2-⑤', /goDemo\s*\(\s*\)\s*\{\s*wx\.navigateTo\(\{\s*url:\s*'\/pages\/demo\/index'/.test(plansJs)
  && /bindtap="goDemo"/.test(plansWxml) && /demoLink/.test(termsA),
  '购买页有「先看示范店」入口（未付款老板可先逛再决定）');

// ===== D3 canonical seed + 引擎同源 + 套餐 =====
const v = seed.verifyAnchors();
judge('D3-①', v.ok, 'canonical seed 19 项引擎快照全闭合' + (v.ok ? '' : '（' + v.bad.join(' | ') + '）'));
const enginePairs = [
  ['utils/demo/engine_monthly.js', 'cloudfunctions/calcMonthlyProfit/service.js'],
  ['utils/demo/engine_bom.js', 'cloudfunctions/calcBom/service.js'],
  ['utils/demo/engine_sandbox.js', 'cloudfunctions/calcSandbox/service.js'],
  ['utils/demo/cx_indicatorRef.js', 'cloudfunctions/calcSandbox/cx_indicatorRef.js'],
  ['utils/demo/combo_derive.js', 'cloudfunctions/common/comboDerive.js'],
];
const same = enginePairs.filter(([a, b]) => read(a) && read(a) === read(b));
judge('D3-②', same.length === 5, '五份前端引擎/派生层与生产逐字节一致（' + same.length + '/5，防双轨漂移）');
judge('D3-③', seed.ANCHORS.sandbox_break_even_fen === 4734545 && seed.ANCHORS.operationRefProfitFen === 916000,
  '沙盘 47,345.45 与月度账 9,160 同店同账闭合');
judge('D3-④', seed.ANCHORS.combo_unit_cost_fen === 1377 && seed.ANCHORS.combo_gross_fen === 1023
  && seed.ANCHORS.combo_margin_pct === 42.63 && seed.ANCHORS.combo_customer_save_fen === 1600,
  '套餐 13.77 / 10.23 / 42.63% / 顾客省 16 元 与子菜单点价同口径');

// ===== D4 页面桩真跑 =====
let page = null;
const toasts = [];
let navUrl = '';
const sandboxCtx = {
  console, Math, Number, String, JSON, Array, Object, Date,
  require: (p) => require(path.resolve(ROOT, 'pages/demo', p)),
  getApp: () => ({ globalData: { role: 'owner' } }),
  Page: (o) => { page = o; },
  wx: {
    showToast: (x) => toasts.push(x.title),
    showModal: (o) => { if (o && o.success) o.success({ confirm: true }); },
    switchTab: (o) => { navUrl = (o && o.url) || ''; },
    navigateTo: (o) => { navUrl = (o && o.url) || ''; },
  },
};
vm.createContext(sandboxCtx);
try {
  vm.runInContext(js, sandboxCtx, { filename: BASE + '.js' });
  page.setData = function (d) { Object.assign(this.data, d); };
  page.onLoad();
  const guideAtLoad = page.data.guideStep;
  judge('D4-①', page.data.res.profitYuan === '9160' && page.data.res.incomeYuan === '64000'
    && page.data.res.costYuan === '54840' && page.data.res.gmText === '65.63',
    '首页 hero 初始真数：利润 9,160 / 收入 64,000 / 总成本 54,840 / 毛利率 65.63%');
  judge('D4-②', page.data.incomeRows.length === 10 && page.data.expenseGroups.reduce((s, g) => s + g.rows.length, 0) === 23
    && page.data.materialRows.length === 5 && page.data.cardList.length === 4,
    '预填 10 收入 + 23 费用 + 5 原料 + 4 张卡（3 单品 + 1 套餐）');
  judge('D4-③', page.data.curCard.unitCostYuan === '9.75' && page.data.curCard.marginText === '65.18',
    '宫保鸡丁 9.75 / 65.18%（真引擎）');
  judge('D4-④', page.data.comboView.costYuan === '13.77' && page.data.comboView.grossYuan === '10.23'
    && page.data.comboView.marginText === '42.63' && page.data.comboView.insightText.indexOf('顾客省 16 元') >= 0,
    '套餐 13.77 / 10.23 / 42.63% / 顾客省 16 元（真引擎 + 套餐派生层）');
  page.goMonth();
  page.onAmount({ detail: { value: '10000' }, currentTarget: { dataset: { section: 'expenseItems', key: seed.RENT_KEY } } });
  judge('D4-⑤', page.data.res.profitYuan === '7160' && page.data.res.diffYuan === '2000'
    && page.data.res.breakEvenYuan === '50981.82' && page.data.modified === true,
    '改房租 8,000→10,000：利润 9,160→7,160（−2,000），保本同步 50,981.82');
  page.onCalc();
  judge('D4-⑥', page.data.view === 'result' && toasts.indexOf('已在本机试算，未上传') >= 0,
    '点「保存并看结果」→ 结果页 +「已在本机试算，未上传」');
  page.goCombo();
  page.onComboPrice({ detail: { value: '26' }, currentTarget: { dataset: { code: 'demo_combo_a' } } });
  judge('D4-⑦', page.data.comboView.grossYuan === '12.23' && page.data.comboView.marginText === '47.04'
    && page.data.comboView.insightText.indexOf('顾客省 14 元') >= 0,
    '改套餐售价 24→26：毛利 12.23、毛利率 47.04%、顾客省 14 元');
  page.goCards();
  page.onPickCard({ currentTarget: { dataset: { code: 'demo_gongbao' } } });
  page.onMaterialPrice({ detail: { value: '20' }, currentTarget: { dataset: { key: 'chicken' } } });
  judge('D4-⑧', page.data.curCard.unitCostYuan === '12.08' && page.data.curCard.marginText === '56.86'
    && page.data.comboView.costYuan === '16.1' && page.data.comboView.marginText === '38.08',
    '鸡胸肉 15→20：宫保 12.08/56.86%，套餐成本 16.1/38.08% 自动联动');
  judge('D4-⑨', guideAtLoad === 1 && page.data.guideStep === 0,
    '首次进入渐进导览（加载即第 1 步），点模块后自动收起不遮挡');
  page.goHome();
  page.onReset();
  judge('D4-⑩', page.data.res.profitYuan === '9160' && page.data.comboView.costYuan === '13.77'
    && page.data.modified === false && toasts.indexOf('已恢复初始示范数据') >= 0,
    '全局恢复真跑：利润回 9,160、套餐成本回 13.77、提示「已恢复初始示范数据」');
  page.onTrial();
  judge('D4-⑪', navUrl === '/pages/plans/index', '「先体验 14 天」→ 购买页 /pages/plans/index');
} catch (e) {
  no('D4-X', '页面桩真跑异常：' + (e && e.message));
}

// ===== D5 回退策略 =====
store.reset();
store.setItemAmount('expenseItems', seed.RENT_KEY, 1000000);
const rentChanged = store.getState().expenseItems.find((x) => x.item_key === seed.RENT_KEY).amountFen;
const rentRestored = store.restoreField('expenseItems', seed.RENT_KEY)
  && store.getState().expenseItems.find((x) => x.item_key === seed.RENT_KEY).amountFen === 800000;
judge('D5-①', rentChanged === 1000000 && rentRestored && /onRestoreField/.test(js) && /onRestoreField/.test(wxml),
  '字段级「↺」恢复单字段示范值（真跑 10,000→8,000）');
judge('D5-②', /wx\.showModal/.test(js) && /store\.reset\(\)/.test(js), '「恢复示范数据」带二次确认');
judge('D5-③', /onStart\(\)/.test(js) && /store\.reset\(\)/.test(js.slice(js.indexOf('onStart()') - 1))
  && /wx\.switchTab\(\{\s*url:\s*'\/pages\/index\/index'/.test(js.slice(js.indexOf('onStart()') - 1)),
  '「照着填我的店」结束 demo 会话并回首页，示范数不带入真店');
judge('D5-④', store.checkBoundary().ok, '会话态边界自检通过（无真实商户字段）');

// ===== D6 措辞与视觉红线 =====
judge('D6-①', termsA.includes('仅本机试算') && !termsA.includes('试玩不保存'),
  '措辞统一「仅本机试算」，无旧「试玩不保存」');
const sizes = (wxss.match(/font-size:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('D6-②', sizes.length >= 12 && sizes.every((n) => n >= 28), '字号全部 ≥28rpx（共 ' + sizes.length + ' 处）');
const minH = (wxss.match(/min-height:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('D6-③', minH.length >= 8 && minH.every((n) => n >= 88), '触控区全部 ≥88rpx（共 ' + minH.length + ' 处）');
const inputs = (wxml.match(/<input\b/g) || []).length;
const inputOk = inputs >= 8 && (wxml.match(/adjust-position="\{\{true\}\}"/g) || []).length === inputs
  && (wxml.match(/cursor-spacing="20"/g) || []).length === inputs
  && (wxml.match(/type="digit"/g) || []).length === inputs;
judge('D6-④', inputOk, '全部 ' + inputs + ' 个数字输入含 digit + adjust-position + cursor-spacing');

// ===== D7 双副本 + 首页入口 + 导览 =====
judge('D7-①', termsA === termsB && termsA.length > 100000, 'terms 双副本逐字一致');
judge('D7-②', /goDemo/.test(homeJs) && /bindtap="goDemo"/.test(homeWxml)
  && (homeWxml.match(/class="quick-item"/g) || []).length === 3,
  '首页示范店入口在位且三圆守卫未破');
judge('D7-③', /onGuideNext/.test(js) && /onGuideSkip/.test(wxml) && /guideStep === 1/.test(wxml)
  && /dm-hi/.test(wxss), '首次渐进导览 3 步（红框高亮 + 可跳过 + 可重看）');

// ===== DV 真变异回灌三条 =====
function mutationRed(label, src, from, to, criterion) {
  const mutated = src.split(from).join(to);
  let red = false;
  try { red = !criterion(mutated); } catch (e) { red = true; }
  judge('DV-' + label, mutated !== src && red, '真变异「' + label + '」被判红（判据有牙）');
}
mutationRed('改坏锚点', read('utils/demo/seed.js'), 'operationRefProfitFen: 916000', 'operationRefProfitFen: 999000',
  (t) => {
    const c = { require, module: { exports: {} }, exports: {}, Math, Number, String, JSON, Object, Array };
    vm.createContext(c);
    vm.runInContext(t, c, { filename: 'seed_mutated.js' });
    return c.module.exports.verifyAnchors().ok;
  });
mutationRed('注入云调用', js, 'store.reset();', "api.call('getLedger', {}); store.reset();",
  (t) => forbidden.every((re) => !re.test(t)));
mutationRed('删掉首页 hero', wxml, 'class="hero dm-hero', 'class="x-hero',
  (t) => /class="hero dm-hero/.test(t));

console.log('\n===== 模拟示范店守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
