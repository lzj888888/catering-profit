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
  ['utils/demo/diag/assemble.js', 'cloudfunctions/getDiagnosis/assemble.js'],
  ['utils/demo/diag/actions.js', 'cloudfunctions/getDiagnosis/actions.js'],
  ['utils/demo/diag/brief.js', 'cloudfunctions/getDiagnosis/brief.js'],
  ['utils/demo/diag/cx_diagnosisEngine.js', 'cloudfunctions/getDiagnosis/cx_diagnosisEngine.js'],
  ['utils/demo/diag/cx_indicatorRef.js', 'cloudfunctions/getDiagnosis/cx_indicatorRef.js'],
  ['utils/demo/materialUsage.js', 'cloudfunctions/getDishReview/materialUsage.js'],
];
const same = enginePairs.filter(([a, b]) => read(a) && read(a) === read(b));
judge('E3-②', same.length === 11, '十一份前端引擎/诊断纯函数与生产逐字节一致（' + same.length + '/11）');
judge('E3-③', seed.ANCHORS.sandbox_break_even_fen === 4734545 && seed.ANCHORS.operationRefProfitFen === 916000,
  '月度 9,160 与沙盘 47,345.45 同店同账闭合');

// ===== E4 真页面桩真跑 =====
const nativeST = setTimeout;
let cloudCalls = 0;
const toasts = [];
const modals = [];
let modalConfirm = false;
const storage = {};
const appStub = {
  globalData: { shop_id: 'shop_real_A', role: 'owner', demoMode: false, switches: {} },
  setShopContext(c) { this.globalData.shop_id = c.shop_id; this.globalData.shop_name = c.shop_name; },
};
global.getApp = () => appStub;
global.wx = {
  cloud: { callFunction: (o) => { cloudCalls++; throw new Error('CLOUD_CALLED:' + (o && o.name)); } },
  setNavigationBarTitle: () => {}, showToast: (o) => toasts.push(o && o.title),
  showModal: (o) => { modals.push(String((o && (o.content || o.title)) || '')); const c = modalConfirm; modalConfirm = false; if (o && o.success) o.success({ confirm: c, cancel: !c }); },
  switchTab: () => {}, navigateTo: () => {}, navigateBack: () => {}, stopPullDownRefresh: () => {},
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getStorageSync: (k) => storage[k], setStorageSync: (k, v) => { storage[k] = v; },
  removeStorageSync: (k) => { delete storage[k]; }, getStorageInfoSync: () => ({ keys: Object.keys(storage) }),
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
  judge('E4-①', home.data.hasProfit === true && home.data.refProfit === '5493.33',
    '真实首页（demo）：含 3 笔固定资产摊销后显示 ¥5,493.33 真实利润（盈利店）');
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


// ===== E6 成本卡 / 套餐 / 原料库 / 沙盘（真页面桩真跑）=====
await (async () => {
  const demo = require('../utils/demo/enter.js');
  const demoApi = require('../utils/demo/api.js');
  const baseCloud = cloudCalls;

  // 进入前在「真实店命名空间」与「demo 命名空间」各放一条本地缓存：退出只清 demo 的
  storage['sandbox_draft_shop_shop_real_A'] = { v: 1 };
  storage['sandbox_draft_shop_demo_shop'] = { v: 1 };
  storage['m3_cards_cats_shop_demo_shop'] = ['热菜'];
  demo.enterDemo();

  // ① 成本卡列表（真页面）：16 张（12 单品 + 4 引用型套餐，含 3 个点评/抖音团购套餐），数字来自引擎
  const cardList = mkPage('subpkg/biz/card/index.js');
  cardList.onShow();
  await new Promise((r) => nativeST(r, 400));
  const rows = cardList.data.all || [];
  const gRow = rows.find((c) => c.card_code === 'demo_gongbao');
  const cbRow = rows.find((c) => c.card_code === 'demo_combo_a');
  const grp2 = rows.find((c) => c.card_code === 'demo_groupon_2');
  judge('E6-①', cardList.data.loading === false && cardList.data.loadError === false && rows.length === 16
    && !!gRow && gRow.total_cost === '9.75' && gRow.margin === 65.18
    && !!cbRow && cbRow.card_type === 3 && cbRow.total_cost === '13.77' && cbRow.margin === 42.63
    && !!grp2 && grp2.card_type === 3 && grp2.total_cost === '29.38',
    '真实成本卡列表（demo）：12 单品 + 4 套餐（含双人/三人/四人团购套餐）；宫保 ¥9.75/65.18%、双拼 ¥13.77/42.63%、双人团购 ¥29.38');

  // ② 成本卡编辑页（真页面）：回填 5 行明细 + 试算；改用量/售价保存 ⇒ 本地样例收下
  const ce = mkPage('subpkg/biz/card/edit.js');
  ce.onLoad({ card_code: 'demo_gongbao' });
  await new Promise((r) => nativeST(r, 500));
  const ceOk = ce.data.loading === false && ce.data.loadMissing === false && ce.data.name === '宫保鸡丁'
    && (ce.data.lines || []).length === 5 && ce.data.previewCost === '9.75' && ce.data.priceYuan === '28.00'
    && (ce.data.materials || []).length === 20;
  ce.setData({ priceYuan: '30' });
  ce.data.lines[0].qty = '250';
  await ce.onSave();
  await new Promise((r) => nativeST(r, 250));
  const st1 = store.getState();
  const gCard = st1.cards.find((c) => c.card_code === 'demo_gongbao');
  const receipt = modals.slice(-1)[0] || '';
  judge('E6-②', ceOk && gCard.price_fen === 3000 && gCard.lines[0].quantity === 250
    && /11\.50/.test(receipt) && /18\.50/.test(receipt),
    '真实成本卡编辑（demo）：回填 5 行 + 单份成本 9.75；改售价 30/鸡肉 250g 保存 ⇒ 成本 11.50 毛利 18.50');

  // ③ 套餐编辑页（真页面）：回填 2 子卡行 + 顾客省/毛利
  const cbe = mkPage('subpkg/biz/card/edit.js');
  cbe.onLoad({ card_code: 'demo_combo_a' });
  await new Promise((r) => nativeST(r, 500));
  judge('E6-③', cbe.data.cardType === '3' && (cbe.data.comboLines || []).length === 2
    && !!cbe.data.comboInsight && typeof cbe.data.comboInsight.customer_save_yuan === 'string',
    '真实套餐编辑（demo）：回填 2 个子卡行 + 套餐洞察（顾客省/成本占比）');

  // ④ 原料库列表/编辑 + 改原料价 ⇒ 卡标旧价（真值）⇒ 同步升版
  const ml = mkPage('subpkg/biz/material/index.js');
  ml.onShow();
  await new Promise((r) => nativeST(r, 400));
  const me = mkPage('subpkg/biz/material/edit.js');
  me.onLoad({ id: 'chicken' });
  await new Promise((r) => nativeST(r, 400));
  const matOk = (ml.data.all || []).length === 20 && me.data.name === '鸡胸肉' && me.data.priceYuan === '15.00' && me.data.yield_rate === '90';
  await demoApi.call('saveMaterial', { material: { id: 'chicken', name: '鸡胸肉', brand_spec: '', purchase_unit: '斤', base_unit: '克', entry_qty: 0, entry_unit: '', purchase_price_fen: 2000, convert_factor: 500, yield_rate: 90, category: 'meat', aliases: '[]', remark: '', std_key: '' } });
  let cNow = await demoApi.call('getCostCard', {});
  const staleCard = cNow.list.find((c) => c.card_code === 'demo_gongbao');
  const staleOk = staleCard.price_stale === true && staleCard.total_cost_fen === 1150
    && staleCard.current_cost_fen === 1442 && staleCard.current_margin_pct === 51.93;
  const synced = await demoApi.call('syncCostCard', { card_code: 'demo_gongbao' });
  const cAfter = await demoApi.call('getCostCard', {});
  const freshCard = cAfter.list.find((c) => c.card_code === 'demo_gongbao');
  const vers = await demoApi.call('getCardVersions', { card_code: 'demo_gongbao' });
  judge('E6-④', matOk && staleOk && synced.new_version === 3 && synced.total_cost_fen === 1442
    && freshCard.price_stale === false && vers.list.length >= 3,
    '原料库真页面 5 条 + 改鸡胸肉 15→20：卡标旧价 11.50→应为 14.42（51.93%），同步升版并落版本历史');

  // ⑤ 沙盘真页面：用 getLedger 预填 + calcSandbox 真算（矩阵档也真算）
  const sb = mkPage('subpkg/tools/sandbox/index.js');
  sb.onLoad(); sb.onShow();
  await new Promise((r) => nativeST(r, 1600));
  const sres = sb.data.result || {};
  judge('E6-⑤', sb.data.loading === false && !!sb.data.result && sb.data.marginPct === 65
    && /^3\d{4}\.\d{2}$/.test(String(sres.break_even_monthly || '')) && sres.has_target === false
    && !!sb.data.m1Prefill && sb.data.m1Prefill.items.indexOf('rent') >= 0
    && !!(sb.data.sensCard && sb.data.sensCard.ready),
    '真实沙盘页（demo）：M1 账预填房租/人工/水电 → 引擎算出保本 ' + sres.break_even_monthly + '，毛利率试算卡就绪');

  judge('E6-⑥', cloudCalls === baseCloud, '成本卡/套餐/原料/沙盘全链路新增云调用 = 0');
  // 未接入口：统一「示范店暂不支持该操作」
  let unsupported = '';
  try { await demoApi.call('exportData', { scope: 'm3_cards', format: 'xlsx' }); } catch (e) { unsupported = (e && e.msg) || ''; }
  judge('E6-⑦', unsupported === '示范店暂不支持该操作', '未接接口（导出等）统一提示「示范店暂不支持该操作」');

  // 退出：还原原店 + 清 demo 命名空间草稿，真实店 key 不动
  demo.exitDemo();
  judge('E6-⑧', appStub.globalData.demoMode === false && appStub.globalData.shop_id === 'shop_real_A'
    && !('sandbox_draft_shop_demo_shop' in storage) && !('m3_cards_cats_shop_demo_shop' in storage)
    && ('sandbox_draft_shop_shop_real_A' in storage),
    '退出示范店：还原原 shop_id + 只清 demo_shop 命名空间缓存，真实店缓存不动');
})();


// ===== E7 深度诊断（真报告：本地镜像诊断引擎 + 补录回写 + 真结果页）=====
await (async () => {
  const demo = require('../utils/demo/enter.js');
  const demoApi = require('../utils/demo/api.js');
  const baseCloud = cloudCalls;
  demo.enterDemo();

  const d1 = await demoApi.call('getDiagnosis', { full: true });
  const dg = d1.diagnosis || {};
  judge('E7-①', d1.tier === 'full' && d1.locked === false
    && Array.isArray(dg.metrics) && dg.metrics.length === 11
    && typeof dg.score === 'number' && dg.score > 0
    && d1.derived && d1.derived.month === '2026-07' && d1.derived.monthsUsed === 1
    && cloudCalls === baseCloud,
    '本地诊断引擎（demo）：tier=full、11 项指标、score=' + dg.score + '、覆盖=' + dg.coverage + '、零云调用');

  const dr = mkPage('subpkg/biz/diag/result.js');
  dr.onLoad(); dr.onShow();
  await new Promise((r) => nativeST(r, 600));
  judge('E7-②', dr.data.loading === false && !dr.data.errText && dr.data.locked === false
    && (dr.data.inds || []).length === 11 && !!dr.data.scoreText,
    '真实深度诊断结果页（demo）：渲染 11 项拆解 + 分数 ' + dr.data.scoreText + '，无报错');

  // 补录页写 diag_facts → getShopContext 读回 → 诊断 display 变化
  await demoApi.call('saveShopSetting', { diag_facts: { member_ratio_pct: 35, rating: 4.6, lease_months_left: 18 } });
  const ctx = await demoApi.call('getShopContext', {});
  const d2 = await demoApi.call('getDiagnosis', { full: true });
  judge('E7-③', ctx.diag_facts && ctx.diag_facts.member_ratio_pct === 35
    && d2.display && d2.display.memberRatioPct === 35 && d2.display.memberRatioLevel === 'ok'
    && d2.derived.hasDiagFacts === true,
    '补录 diag_facts 回写会话态：getShopContext 读回 35%，诊断 display 判 ok');

  // 置顶偏好同样真落（saveShopSetting → getShopContext）
  await demoApi.call('saveShopSetting', { pinned_cards: ['demo_combo_a'] });
  const ctx2 = await demoApi.call('getShopContext', {});
  judge('E7-④', Array.isArray(ctx2.pinned_cards) && ctx2.pinned_cards.length === 1 && ctx2.pinned_cards[0] === 'demo_combo_a',
    '置顶卡片偏好（saveShopSetting）在会话态真生效');

  demo.exitDemo();
  judge('E7-⑤', cloudCalls === baseCloud, '诊断链（引擎+页面）云调用新增 = 0');
})();


// ===== E8 其余计算类真页面（行业对照/团购/外卖/促销/矩阵/设置/影响面/订单/切店）=====
await (async () => {
  const demo = require('../utils/demo/enter.js');
  const demoApi = require('../utils/demo/api.js');
  const baseCloud = cloudCalls;
  const toastBase = toasts.length;
  demo.enterDemo();

  // ① 月度结果页行业对照（真页面）：5 项指标 + 三项成本率 + 固定三费 + 房租≈天数
  const res2 = mkPage('subpkg/biz/month/result.js');
  res2.onLoad({ month: '2026-07' });
  res2.onShow();
  await new Promise((r) => nativeST(r, 800));
  judge('E8-①', (res2.data.inds || []).length === 5 && !!(res2.data.threeView && res2.data.threeView.show)
    && !!res2.data.rentDaysText && !!res2.data.scope,
    '真实月度结果页（demo）行业对照：5 项指标 + 三项成本率 + 房租≈' + (res2.data.rentDaysText || '').replace(/[^0-9.]/g, '') + ' 天');

  // ② 团购渠道页（真页面，纯试算）
  const gp = mkPage('subpkg/biz/groupon/index.js');
  gp.onLoad();
  await new Promise((r) => nativeST(r, 500));
  judge('E8-②', gp.data.loading === false && gp.data.loadError === false && (gp.data.dishes || []).length === 16,
    '真实团购渠道页（demo）：候选 16 张卡（12 单品 + 4 引用型套餐含 3 个团购套餐），可试算到手');

  // ③ 外卖每单赚多少（真页面）：R976 只认实收 —— 选宫保鸡丁（只取成本 ¥9.75）+ 实收 26 ⇒ 这单赚 16.25
  const tw2 = mkPage('subpkg/biz/takeaway/index.js');
  tw2.onLoad();
  await new Promise((r) => nativeST(r, 600));
  const gbIdx = (tw2.data.dishes || []).findIndex((d) => d.card_id === 'demo_gongbao');
  tw2.onItemPick({ currentTarget: { dataset: { idx: 0 } }, detail: { value: gbIdx } });
  tw2.onActual({ detail: { value: '26' } });
  await tw2.onCalc();
  judge('E8-③', tw2.data.loading === false && (tw2.data.dishes || []).length === 16
    && tw2.data.hasDish === true && tw2.data.dishCostTotalYuan === '9.75'
    && !!tw2.data.view && tw2.data.view.receipt === '26.00' && tw2.data.view.dish_cost === '9.75'
    && tw2.data.view.profit === '16.25',
    '真实外卖每单赚多少页（demo）：选菜只取成本（宫保鸡丁 ¥9.75）+ 实收 26 ⇒ 这单赚 16.25');

  // ④ 促销 / 涨价压测页（真页面，纯前端本地计算）
  const pr2 = mkPage('subpkg/tools/promo/index.js');
  pr2.onLoad();
  const st2 = mkPage('subpkg/tools/promo/stress.js');
  st2.onLoad({});
  await new Promise((r) => nativeST(r, 250));
  judge('E8-④', typeof pr2.data.marginPct !== 'undefined' && toasts.length === toastBase,
    '真实促销页 / 涨价压测页（demo）：正常打开、无报错提示');

  // ⑤ 场景矩阵页（真页面，matrix 分支真算）
  const mx = mkPage('subpkg/tools/sandbox/matrix.js');
  mx.onLoad({ mode: 'forward' });
  await new Promise((r) => nativeST(r, 500));
  judge('E8-⑤', mx.data.mode === 'forward' && mx.data.loading !== true && toasts.length === toastBase,
    '真实场景矩阵页（demo）：forward 模式打开无报错');

  // ⑥ 店铺设置页（真页面）：改名保存 → getShopContext / getShopList 读回
  const se2 = mkPage('subpkg/tools/shop/setting.js');
  se2.onShow();
  await new Promise((r) => nativeST(r, 300));
  se2.setData({ shopName: '川湘小馆·观音桥店' });
  await se2.onSave();
  await new Promise((r) => nativeST(r, 150));
  const ctxSe = await demoApi.call('getShopContext', {});
  const listSe = await demoApi.call('getShopList', {});
  judge('E8-⑥', se2.data.loading === false && ctxSe.shop_name === '川湘小馆·观音桥店'
    && listSe.list[0].name === '川湘小馆·观音桥店' && toasts.slice(toastBase).indexOf('已保存') >= 0,
    '真实店铺设置页（demo）：改名保存 → 上下文/店铺列表同步读回');

  // ⑦ 原料变动影响面（真页面；先把鸡胸肉改 20）
  await demoApi.call('saveMaterial', { material: { id: 'chicken', name: '鸡胸肉', brand_spec: '', purchase_unit: '斤', base_unit: '克', entry_qty: 0, entry_unit: '', purchase_price_fen: 2000, convert_factor: 500, yield_rate: 90, category: 'meat', aliases: '[]', remark: '', std_key: '' } });
  const im2 = mkPage('subpkg/tools/metrics/impact.js');
  im2.onLoad({ material_id: 'chicken' });
  await new Promise((r) => nativeST(r, 600));
  const aff = im2.data.affected || [];
  const affG = aff.find((a) => a.name === '宫保鸡丁') || {};
  judge('E8-⑦', im2.data.loading === false && aff.length === 2
    && affG.old_cost === '9.75' && affG.new_cost === '12.08' && affG.old_margin === '65.2' && affG.new_margin === '56.9',
    '真实原料影响面页（demo）：鸡胸肉 15→20 ⇒ 宫保 9.75→12.08、毛利 65.2%→56.9%（另 1 道菜）');

  // ⑧ 订单页（空列表不算错）+ 切店页（只有 1 家虚拟店）
  const od2 = mkPage('subpkg/tools/pay/orders.js');
  od2.onShow();
  const sw2 = mkPage('subpkg/tools/shop/switch.js');
  sw2.onShow();
  await new Promise((r) => nativeST(r, 600));
  judge('E8-⑧', od2.data.loading === false && od2.data.loadError === false && (od2.data.orders || []).length === 0
    && sw2.data.loading === false && (sw2.data.list || []).length === 1 && sw2.data.list[0].name === '川湘小馆·观音桥店',
    '真实订单页（demo）空列表无报错；真实切店页（demo）显示唯一虚拟店（随改名同步）');

  // ⑨ 本批页面新增云调用 = 0
  judge('E8-⑨', cloudCalls === baseCloud,
    '行业对照/团购/外卖/促销/矩阵/设置/影响面/订单/切店 全链新增云调用 = 0');

  demo.exitDemo();
})();


// ===== E9 月度子页与成本卡周边（库存盘点/归档清空/摊销台账/版本/导入）=====
await (async () => {
  const demo = require('../utils/demo/enter.js');
  const demoApi = require('../utils/demo/api.js');
  const baseCloud = cloudCalls;
  const toastBase = toasts.length;
  demo.enterDemo();

  // ① 库存盘点页（真页面）：开库存口径 → 填期初/采购/期末 → 倒轧消耗 22,000
  await demoApi.call('saveShopSetting', { switches: { inventory: true } });
  const inv = mkPage('subpkg/biz/month/inventory.js');
  inv.onLoad({ month: '2026-07' });
  inv.onShow();
  await new Promise((r) => nativeST(r, 500));
  await demoApi.call('saveLedger', { month: '2026-07', inventory: { opening_fen: 500000, purchase_fen: 2500000, closing_fen: 800000 }, stock_take_done: true, direct_consume_fen: 0 });
  const inv2 = mkPage('subpkg/biz/month/inventory.js');
  inv2.onLoad({ month: '2026-07' });
  inv2.onShow();
  await new Promise((r) => nativeST(r, 500));
  const lgInv = await demoApi.call('getLedger', { month: '2026-07' });
  judge('E9-①', inv.data.loading === false && inv.data.inventorySwitchOn === true
    && inv2.data.openingYuan === '5000.00' && inv2.data.purchaseYuan === '25000.00' && inv2.data.closingYuan === '8000.00'
    && inv2.data.realConsumeYuan === '22000.00' && lgInv.result.real_consume_fen === 2200000 && lgInv.stock_take_done === true,
    '真实库存盘点页（demo）：5,000+25,000−8,000 ⇒ 倒轧消耗 22,000.00，getLedger 读回一致');

  // ② 月度主页归档 / 取消归档 / 清空（真页面，确认弹窗走确认分支）
  const mi2 = mkPage('subpkg/biz/month/index.js');
  mi2.onShow();
  await new Promise((r) => nativeST(r, 600));
  modalConfirm = true; mi2.onArchive();
  await new Promise((r) => nativeST(r, 400));
  const lgArch = await demoApi.call('getLedger', { month: '2026-07' });
  modalConfirm = true; mi2.onUnarchive();
  await new Promise((r) => nativeST(r, 400));
  const lgUn = await demoApi.call('getLedger', { month: '2026-07' });
  modalConfirm = true; mi2.onClearMonth();
  await new Promise((r) => nativeST(r, 600));
  const lgClr = await demoApi.call('getLedger', { month: '2026-07' });
  judge('E9-②', lgArch.is_archive === true && lgUn.is_archive === false
    && lgClr.account_id === '' && lgClr.result.income_total_fen === 0,
    '真实月度主页（demo）：扎账→已归档、取消扎账→恢复、清空本月→未建档（收入 0）');

  // ③ 摊销台账：初始 3 笔固定资产（月摊 3,666.67），再新增一笔装修 120,000 摊 36 期（2026-05 起）
  //    ⇒ 本月合计摊 7,000.00；参考利润 9,160 不变、真实利润 2,160（仍盈利）
  demo.exitDemo(); demo.enterDemo();
  const ae = mkPage('subpkg/biz/month/assetEdit.js');
  ae.onLoad({ kind: 'amort', month: '2026-07' });
  await new Promise((r) => nativeST(r, 300));
  ae.setData({ name: '门店装修', amountYuan: '120000', startMonth: '2026-05', totalMonths: '36', assetKind: 'decor' });
  await ae.onSave();
  await new Promise((r) => nativeST(r, 300));
  const amPage = mkPage('subpkg/biz/month/amortize.js');
  amPage.onLoad({ month: '2026-07' });
  amPage.onShow();
  await new Promise((r) => nativeST(r, 500));
  const lgAm = await demoApi.call('getLedger', { month: '2026-07' });
  const aNew = (amPage.data.assets || []).find((x) => x.name === '门店装修') || {};
  const aeEdit = mkPage('subpkg/biz/month/assetEdit.js');
  aeEdit.onLoad({ kind: 'amort', month: '2026-07', asset_id: aNew.asset_id });
  await new Promise((r) => nativeST(r, 400));
  judge('E9-③', amPage.data.loading === false && (amPage.data.assets || []).length === 4
    && aNew.name === '门店装修' && aNew.amountYuan === '3333.33' && aNew.paid_months === 3 && aNew.total_periods === 36
    && lgAm.result.operation_ref_profit_fen === 916000 && lgAm.result.total_factor_real_profit_fen === 216000
    && lgAm.result.effective_amortize_fen === 700000
    && aeEdit.data.name === '门店装修' && aeEdit.data.amountYuan === '120000.00' && aeEdit.data.startMonth === '2026-05',
    '真实摊销台账（demo）：初始 3 笔 + 新增装修 12 万/36 期 → 本月摊 7,000.00，参考利润 9,160 不变、真实利润 2,160（仍盈利）');

  // ④ 成本卡版本历史页（真页面）：改价保存后显示 2 版
  await demoApi.call('saveCostCard', { card: { card_code: 'demo_gongbao', name: '宫保鸡丁', category: '热菜', mode: 'A', lines: [{ material_id: 'chicken', qty: 200 }, { material_id: 'peanut', qty: 50 }, { material_id: 'chili', qty: 10 }, { material_id: 'aromatics', qty: 30 }, { material_id: 'oil', qty: 20 }], loss_pct: 5, auxYuan: 0.5, priceYuan: 30, aliases: [], specs: [] } });
  const ver = mkPage('subpkg/biz/card/version.js');
  ver.onLoad({ card_code: 'demo_gongbao' });
  if (ver.onShow) ver.onShow();
  await new Promise((r) => nativeST(r, 500));
  const vl = ver.data.list || [];
  judge('E9-④', ver.data.loading === false && vl.length === 2
    && vl[0].version === 2 && vl[0].total_cost === '9.75' && vl[1].version === 1 && vl[1].total_cost === '9.75',
    '真实成本卡版本页（demo）：改价后 2 个版本（v2 / v1 各 ¥9.75，价格 30 生效）');

  // ⑤ 配方导入页 / 原料选择页 / 月度变更记录页：正常打开、0 云调用
  const toastBase2 = toasts.length;
  const imp = mkPage('subpkg/biz/card/import.js');
  imp.onLoad();
  if (imp.onShow) imp.onShow();
  const pk = mkPage('subpkg/biz/material/pick.js');
  pk.onLoad({ idx: 0 });
  if (pk.onShow) pk.onShow();
  const chg = mkPage('subpkg/biz/month/changes.js');
  chg.onLoad({ month: '2026-07' });
  if (chg.onShow) chg.onShow();
  await new Promise((r) => nativeST(r, 500));
  judge('E9-⑤', toasts.length === toastBase2 && cloudCalls === baseCloud,
    '配方导入页 / 原料选择页 / 月度变更页（demo）：正常打开，无报错提示、新增云调用 = 0');

  demo.exitDemo();
})();


// ===== E10 菜品复盘（🔴 R1017 示范店放开四象限可测：本地样例销量 + 真成本卡，零云调用）=====
await (async () => {
  const demo = require('../utils/demo/enter.js');
  const baseCloud = cloudCalls;
  const tBase = toasts.length;
  demo.enterDemo();
  const dr = mkPage('pages/m3/dishreview/index.js');
  if (dr.onLoad) dr.onLoad({});
  if (dr.onShow) dr.onShow();
  await new Promise((r) => nativeST(r, 800));
  const qt = dr.data.quadrant || {};
  judge('E10-①', dr.data.loading === false && dr.data.empty === false && qt.ok === true
    && dr.data.qtTotal === 15 && (dr.data.unmatched || []).length === 1
    && /2026-07-01 至 2026-07-15/.test(String(dr.data.rangeText || ''))
    && toasts.length === tBase && cloudCalls === baseCloud,
    '真实菜品复盘页（demo）：30 行样例销量 → 四象限 15 道菜（含团购套餐）+ 1 条未匹配单列，零云调用');

  // E10-② R975 最后版统一：同行基准（getLedger.indicators）与深度诊断（11 项）重叠口径同数、同档、同词
  const demoApi2 = require('../utils/demo/api.js');
  const lg9 = await demoApi2.call('getLedger', { month: '2026-07' });
  const dg9 = await demoApi2.call('getDiagnosis', { full: true });
  const gm9 = (lg9.indicators || []).find((x) => x.key === 'grossMargin') || {};
  const rent9 = (lg9.indicators || []).find((x) => x.key === 'rent') || {};
  const labor9 = (lg9.indicators || []).find((x) => x.key === 'labor') || {};
  const dm9 = (k) => (dg9.diagnosis.metrics || []).find((m) => m.key === k) || {};
  judge('E10-②', gm9.lo === 50 && gm9.hi === 55 && gm9.level === 'neutral'
    && rent9.level === 'warn' && labor9.level === 'warn'
    && /偏高/.test(dm9('rent').note || '') && /偏高/.test(dm9('labor').note || '')
    && /50\/55/.test(dm9('grossMargin').basis || '')
    && /参考带 9\.0–12\.0%/.test(dm9('rent').basis || '') && /警戒线 15\.0%/.test(dm9('rent').basis || '')
    && /参考带 17\.0–22\.0%/.test(dm9('labor').basis || '') && /警戒线 25\.0%/.test(dm9('labor').basis || '')
    && !/优秀线/.test(dm9('rent').basis || ''),
    'R975 最后版统一（demo）：同行基准与诊断同源同档 —— 毛利率 50~55 中性；房租 12.5%、人工 23.4% 两侧均判「偏高」');
  // E11-① R977 人效/坪效：面积 80㎡（店铺设置）、在岗 4 人（本月录入）⇒ 坪效 800、人效 16,000
  const res9 = mkPage('subpkg/biz/month/result.js');
  res9.onLoad({ month: '2026-07' });
  res9.onShow();
  await new Promise((r) => nativeST(r, 700));
  judge('E11-①', res9.data.loading === false && res9.data.effView && res9.data.effView.show === true
    && res9.data.effView.pixel === '800' && res9.data.effView.perHead === '16000'
    && lg9.shop_area_sqm === 80 && lg9.staff_count === 4,
    'R977 人效/坪效（demo）：面积 80㎡ × 在岗 4 人 × 收入 64,000 ⇒ 坪效 800 元/㎡·月、人效 16,000 元/人·月');

  // E11-② 缺数不造假：面积清空（店铺设置）⇒ 坪效显示缺数态、人效照常出（不按 0 补）
  await demoApi2.call('saveShopSetting', { area_sqm: null, client_request_id: 'e11_area_null' });
  const res91 = mkPage('subpkg/biz/month/result.js');
  res91.onLoad({ month: '2026-07' });
  res91.onShow();
  await new Promise((r) => nativeST(r, 700));
  judge('E11-②', res91.data.effView && res91.data.effView.show === true && res91.data.effView.needArea === true
    && res91.data.effView.pixel === '' && res91.data.effView.perHead === '16000',
    'R977 缺数态（demo）：清空面积后坪效说「填面积后出」，人效不受影响（不按 0 补）');
  demo.exitDemo();
})();
// ===== DV 真变异回灌四条 =====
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
mutationRed('本地后端偷发云调用', read('utils/demo/api.js'), 'async function call(name, payload) {', "async function call(name, payload) { wx.cloud.callFunction({ name });",
  (t) => !/wx\.cloud|callFunction/.test(t));

// ===== R1017 示范店做厚专项守卫（团购套餐 / 摊销盘点 / 四象限可测）=====
const stR = seed.createInitialState();
const calcR = seed.calcAll(stR);
const groupons = stR.combos.slice(1); // COMBOS[0]=双拼锚点，其余 3 个为点评/抖音团购套餐
judge('R1017-A', stR.materials.length === 20 && stR.cards.length === 12 && stR.combos.length === 4
  && groupons.length === 3 && groupons.every((g) => (g.subs || []).length >= 5
    && g.subs.every((s) => stR.cards.some((c) => c.card_code === s.card_code))),
  '真实川湘菜馆 20 原料 / 12 菜品卡 / 1 双拼 + 3 点评抖音团购套餐（全部引用子卡构成）');
const invR = stR.inventory;
judge('R1017-B', stR.assets.length === 3 && seed.ANCHORS.amortizeFen === 366667
  && (invR.openingFen + invR.purchaseFen - invR.closingFen) === 2200000
  && stR.switches.inventorySwitchOn === true && stR.switches.amortizeSwitchOn === true
  && calcR.monthly.totalFactorRealProfitFen === 549333 && calcR.monthly.totalFactorRealProfitFen > 0,
  '摊销 3 笔（月 3,666.67）+ 盘点倒轧 22,000 + 真实利润 5,493.33 ＞ 0（盈利样板店）');
const demoApiR = require('../utils/demo/api.js');
const drR = await demoApiR.call('getDishReview', { biz_date_from: '2026-07-01', biz_date_to: '2026-07-15' });
const sumRank = (arr) => (arr || []).reduce((s, x) => s + x.totalCostFen, 0);
const platSum = Object.values((drR.takeaway && drR.takeaway.by_platform) || {})
  .reduce((s, p) => s + sumRank(p.ranked), 0);
judge('R1017-C', drR.tier === 'full' && drR.totals.costFen > 0
  && drR.totals.costFen === sumRank(drR.dine_in) + platSum
  && drR.unmatched.length === 1 && drR.unmatched[0].dish_key === '时令青菜'
  && drR.range.days === 2
  && drR.material_usage && drR.material_usage.aligned === true
  && drR.material_usage.rows.length > 5 && drR.material_usage.variance !== null,
  '示范店四象限可测：菜级守恒 + 原料级全桶守恒（' + (drR.material_usage && drR.material_usage.rows.length)
  + ' 种原料）+ 理论vs实际差异 + 1 条未匹配单列');

console.log('\n===== 示范店 1:1 守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);

})().catch((e) => no('E4-X', '真页面桩真跑异常：' + (e && (e.stack || e.message || e))));
