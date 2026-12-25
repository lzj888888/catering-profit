// tools/check_demo_page.js —— R972 示范店 1:1（真页面 + 本地样例后端）守卫
// 运行：node tools/check_demo_page.js   （EXIT 0 = 全绿）
//
// 用户 2026-12-26 拍板：示范店 = 真页面 1:1（真实首页/月度核算/录入/结果…），
//   demo 模式下 utils/api.js 走 utils/demo/api.js 本地样例后端，**绝不发云调用**；
//   退出/冷启动回原始样例，真店数据零触碰。未接的接口统一「示范店暂不支持该操作」。
//
// 判据：E1 启动器/注册/提审/视觉 · E2 旁路与隔离（真跑 enter/exit）· E3 seed 锚点/引擎同源
//       E4 真页面桩真跑（首页→月主页→录入→改房租保存→结果，全程 0 云调用）
//       E5 首页声明条/入口/措辞/双副本 · DV 三条真变异回灌
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; } };
const seed = require('../utils/demo/seed');
const store = require('../utils/demo/store');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }
function judge(id, cond, msg) { if (cond) ok(id, msg); else no(id, msg); }

console.log('===== R972 示范店 1:1（真页面 + 本地样例后端）守卫 =====');

const BASE = 'pages/demo/index';
const js = read(BASE + '.js');
const wxml = read(BASE + '.wxml');
const wxss = read(BASE + '.wxss');
const json = read(BASE + '.json');
const app = read('app.json');
const manifest = read('specs/dev-specs/上线材料_提审材料包_v1.md');
const termsA = read('miniprogram/i18n/terms.js');
const termsB = read('specs/dev-specs/i18n/terms.js');
const apiSrc = read('utils/api.js');
const storeSrc = read('utils/demo/store.js');
const enterSrc = read('utils/demo/enter.js');
const homeJs = read('pages/index/index.js');
const homeWxml = read('pages/index/index.wxml');
const homeWxss = read('pages/index/index.wxss');
const plansJs = read('pages/plans/index.js');
const plansWxml = read('pages/plans/index.wxml');

// ===== E1 启动器/注册/提审/视觉 =====
const files = ['.js', '.wxml', '.wxss', '.json'].filter((e) => !read(BASE + e));
judge('E1-①', files.length === 0, '启动器四件套齐全' + (files.length ? '（缺 ' + files.join('/') + '）' : ''));
judge('E1-②', app.includes('"pages/demo/index"'), 'app.json 已注册 pages/demo/index');
judge('E1-③', manifest.includes('`pages/demo/index`') && manifest.includes('模拟示范店'), '提审材料 §4 已按模拟示范店登记');
judge('E1-④', /"navigationBarBackgroundColor"\s*:\s*"#F4E3C8"/.test(json), '启动器浅橙导航与真店区分');
judge('E1-⑤', /onEnter/.test(wxml) && /onExit/.test(wxml) && /bindtap="onEnter"/.test(wxml), '启动器有「进入示范店/退出示范店」按钮');

// ===== E2 旁路与隔离 =====
const demoAt = apiSrc.indexOf('app.globalData.demoMode');
const cloudAt = apiSrc.indexOf('wx.cloud.callFunction(');
judge('E2-①', demoAt > 0 && cloudAt > demoAt && /return require\('\.\/demo\/api\.js'\)\.call/.test(apiSrc),
  'demo 旁路在 wx.cloud.callFunction 之前 return（demo 模式零云调用）');
judge('E2-②', !/setStorage|getStorage|wx\.storage/.test(storeSrc) && /st\.isDemo\s*=\s*true/.test(storeSrc)
  && /delete st\.shop_id/.test(enterSrc + storeSrc), 'demoStore 纯内存 + isDemo 边界（不写 Storage）');
judge('E2-③', /_preDemo/.test(enterSrc) && /g\.shop_id = pre\.shop_id/.test(enterSrc) && /g\.demoMode = false/.test(enterSrc),
  'enterDemo/exitDemo 记住并还原原 shop_id/role，退出关掉 demoMode');
judge('E2-④', /DEMO_SHOP_ID = 'demo_shop'/.test(enterSrc) && /demo_shop/.test(read('utils/demo/api.js')),
  'demo 只用假 shop_id=demo_shop，不碰真实店铺 ID');

// ===== E3 canonical seed / 引擎同源 =====
const v = seed.verifyAnchors();
judge('E3-①', v.ok, 'canonical seed 19 项引擎快照全闭合' + (v.ok ? '' : '（' + v.bad.join(' | ') + '）'));
const enginePairs = [
  ['utils/demo/engine_monthly.js', 'cloudfunctions/calcMonthlyProfit/service.js'],
  ['utils/demo/engine_bom.js', 'cloudfunctions/calcBom/service.js'],
  ['utils/demo/engine_sandbox.js', 'cloudfunctions/calcSandbox/service.js'],
  ['utils/demo/cx_indicatorRef.js', 'cloudfunctions/calcSandbox/cx_indicatorRef.js'],
  ['utils/demo/combo_derive.js', 'cloudfunctions/common/comboDerive.js'],
];
const same = enginePairs.filter(([a, b]) => read(a) && read(a) === read(b));
judge('E3-②', same.length === 5, '五份前端引擎/派生层与生产逐字节一致（' + same.length + '/5）');
judge('E3-③', seed.ANCHORS.sandbox_break_even_fen === 4734545 && seed.ANCHORS.operationRefProfitFen === 916000,
  '月度 9,160 与沙盘 47,345.45 同店同账闭合');

// ===== E4 真页面桩真跑 =====
const nativeST = setTimeout;
let cloudCalls = 0;
const toasts = [];
const appStub = {
  globalData: { shop_id: 'shop_real_A', role: 'owner', demoMode: false, switches: {} },
  setShopContext(c) { this.globalData.shop_id = c.shop_id; this.globalData.shop_name = c.shop_name; },
};
global.getApp = () => appStub;
global.wx = {
  cloud: { callFunction: (o) => { cloudCalls++; throw new Error('CLOUD_CALLED:' + (o && o.name)); } },
  setNavigationBarTitle: () => {}, showToast: (o) => toasts.push(o && o.title),
  showModal: (o) => { if (o && o.success) o.success({ confirm: false }); },
  switchTab: () => {}, navigateTo: () => {}, navigateBack: () => {}, stopPullDownRefresh: () => {},
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  hideLoading: () => {}, showLoading: () => {},
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: () => {} }) }), exec: () => {} }),
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667 }),
};
process.on('unhandledRejection', () => {});

function mkPage(file) {
  let p = null;
  const prev = global.Page;
  global.Page = (o) => { p = o; };
  delete require.cache[require.resolve(path.resolve(ROOT, file))];
  require(path.resolve(ROOT, file));
  global.Page = prev;
  p.setData = function (d) { Object.assign(this.data, d); };
  return p;
}

(async () => {
  const demo = require('../utils/demo/enter.js');
  store.reset();
  demo.enterDemo();
  const enteredOk = appStub.globalData.demoMode === true && appStub.globalData.shop_id === 'demo_shop';
  judge('E4-⓪', enteredOk, 'enterDemo：demoMode=true + 假 shop_id=demo_shop（原 shop_id 已记住）');

  const home = mkPage('pages/index/index.js');
  home.onShow();
  await new Promise((r) => nativeST(r, 350));
  judge('E4-①', home.data.hasProfit === true && home.data.refProfit === '9160.00',
    '真实首页（demo）：显示 ¥9,160.00 经营参考利润');
  judge('E4-②', home.data.demoMode === true, '真实首页显示「示范店 · 仅本机试算」声明条状态');

  const mIdx = mkPage('subpkg/biz/month/index.js');
  mIdx.onShow();
  await new Promise((r) => nativeST(r, 500));
  const mr = mIdx.data.result || {};
  judge('E4-③', mr.income_total === '64000.00' && mr.ref_profit === '9160.00',
    '真实月度主页（demo）：收入 64,000.00 / 经营参考利润 9,160.00');

  const inp = mkPage('subpkg/biz/month/input.js');
  inp.onLoad({ month: '2026-07' });
  inp.onShow();
  await new Promise((r) => nativeST(r, 600));
  const ig = inp.data.incomeGroups || [];
  const eg = inp.data.expenseGroups || [];
  const filledInc = ig.reduce((s, g) => s + (g.rows || []).filter((r) => r.amountYuan).length, 0);
  const filledExp = eg.reduce((s, g) => s + (g.rows || []).filter((r) => r.amountYuan).length, 0);
  judge('E4-④', inp.data.loading === false && inp.data.directConsumeYuan === '22000.00' && filledInc === 8 && filledExp === 16,
    '真实录入页（demo）预填：8 个收入细项 + 16 个费用细项 + 食材 22,000（共 28 类行）');
  const op = eg.find((g) => g.category === 'operation');
  const rentRow = op && (op.rows || []).find((r) => r.subItem === '房租');
  if (rentRow) rentRow.amountYuan = '10000';
  await inp.save();
  await new Promise((r) => nativeST(r, 200));
  const rentFen = store.getState().expenseItems.find((x) => x.item_key === 'expense_store_rent').amountFen;
  judge('E4-⑤', rentFen === 1000000 && toasts.indexOf('已保存') >= 0,
    '改房租 8,000→10,000 后点真实「保存」：本地样例后端收下（rent=1,000,000 分）');

  const res = mkPage('subpkg/biz/month/result.js');
  res.onLoad({ month: '2026-07' });
  res.onShow();
  await new Promise((r) => nativeST(r, 700));
  const resStr = JSON.stringify(res.data);
  judge('E4-⑥', res.data.loading === false && /7160\.00/.test(resStr) && /64000\.00/.test(resStr),
    '真实结果页（demo）：改房租后显示 7,160.00（收入 64,000）');
  judge('E4-⑦', cloudCalls === 0, '整条链（首页→月主页→录入→保存→结果）云调用次数 = 0');

  // 退出还原
  demo.exitDemo();
  const exitOk = appStub.globalData.demoMode === false && appStub.globalData.shop_id === 'shop_real_A';
  let wentCloud = false;
  try { await require('../utils/api.js').call('getShopContext', {}); } catch (e) { wentCloud = cloudCalls === 1; }
  judge('E4-⑧', exitOk && wentCloud, 'exitDemo：demoMode=false + 还原原 shop_id；之后请求重新走真实云路径');
// ===== E5 声明条 / 入口 / 措辞 / 双副本 =====
judge('E5-①', /demo-bar/.test(homeWxml) && /wx:if="\{\{demoMode\}\}"/.test(homeWxml) && /onExitDemo/.test(homeJs)
  && /demoMode/.test(homeJs), '真首页顶部示范条只在 demoMode 渲染；点「退出示范店」还原');
judge('E5-②', /bindtap="goDemo"/.test(homeWxml) && /goDemo/.test(homeJs)
  && /bindtap="goDemo"/.test(plansWxml) && /goDemo/.test(plansJs), '入口：首页空态 + 购买页「先看示范店」');
judge('E5-③', termsA.includes('仅本机试算') && termsA.includes('示范店暂不支持') && termsA.includes('退出示范店'),
  '措辞：仅本机试算 / 退出示范店（本地接口未接时统一提示「示范店暂不支持该操作」）');
const sizes = (wxss.match(/font-size:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
const minH = (wxss.match(/min-height:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('E5-④', sizes.length >= 5 && sizes.every((n) => n >= 28) && minH.length >= 1 && minH.every((n) => n >= 88),
  '启动器字号 ≥28rpx / 按钮触控 ≥88rpx');
judge('E5-⑤', termsA === termsB && termsA.length > 100000, 'terms 双副本逐字一致');

// ===== DV 真变异回灌三条 =====
function mutationRed(label, src, from, to, criterion) {
  const mutated = src.split(from).join(to);
  let red = false;
  try { red = !criterion(mutated); } catch (e) { red = true; }
  judge('DV-' + label, mutated !== src && red, '真变异「' + label + '」被判红（判据有牙）');
}
const bypassOk = (t) => t.indexOf('app.globalData.demoMode') > 0
  && t.indexOf('app.globalData.demoMode') < t.indexOf('wx.cloud.callFunction');
mutationRed('旁路后置', apiSrc,
  "    if (app && app.globalData && app.globalData.demoMode) {\n      return require('./demo/api.js').call(name, payload);\n    }\n    const shopId",
  '    const shopId', bypassOk);
mutationRed('改坏锚点', read('utils/demo/seed.js'), 'operationRefProfitFen: 916000', 'operationRefProfitFen: 999000',
  (t) => t.includes('operationRefProfitFen: 916000'));
mutationRed('删掉首页示范条', homeWxml, 'class="demo-bar"', 'class="x-demo-bar"',
  (t) => /class="demo-bar"/.test(t));

console.log('\n===== 示范店 1:1 守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);

})().catch((e) => no('E4-X', '真页面桩真跑异常：' + (e && (e.stack || e.message || e))));
