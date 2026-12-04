// tools/check_dishreview_page_r887.js —— R887d · 四象限减负「页面 handler 真跑」桩守卫
//
// 为什么要有（miniprogram-page-stub L2，与 R885b 同族缺口）：
//   R887 落地了三处新交互——noteOpen 折叠默认收起 / toggleNote 折叠开关 / goFillOrder 去补填直达，
//   以及 6 个新术语键的页面注册。此前只有静态 grep 守卫（page_terms/wxml_structure/m3_chain_clarity）
//   和云端算法守卫（dishreview_engine），**没有一条真跑页面源码**：
//     · 折叠条 bindtap 写错 handler 名 ⇒ 静态守卫照过，真机点不动；
//     · toggleNote 写成恒等（不翻转）⇒ 静态守卫照过，真机永远展开不了；
//     · goFillOrder 跳错路径（如跳回本页死循环）⇒ 静态守卫查不到 url；
//     · 术语漏注册 ⇒ wxml 用到的 key 在 t 里是 undefined ⇒ 真机静默空白。
//   本守卫用 global.Page 桩捕获配置、原样 require 生产源码，真跑 handler，杜绝假绿。
//
// 判据组：
//   A 装载与初值（noteOpen 默认收起）
//   B toggleNote 真跑（收起→展开→收起，非恒等）
//   C goFillOrder 真跑（navigateTo 到 M1 月度核算页，非死循环）
//   D R887 新术语已注册且文案正确（防真机静默空白）
//   E 术语双副本逐字节一致
//   F WXML 折叠结构（hidden 而非 wx:if，节点仍在原位；两条 bindtap 都在）
//   G 变异回灌（把两个 handler 换掉必须转红，证明判据有牙）
// 运行：node tools/check_dishreview_page_r887.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const fs = require('fs');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const PAGE = path.join(ROOT, 'pages', 'm3', 'dishreview', 'index.js');
  const WXML = path.join(ROOT, 'pages', 'm3', 'dishreview', 'index.wxml');
  const TERMS_A = path.join(ROOT, 'miniprogram', 'i18n', 'terms.js');
  const TERMS_B = path.join(ROOT, 'specs', 'dev-specs', 'i18n', 'terms.js');

  let pass = 0, failN = 0;
  const check = (n, c, x) => {
    if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); }
    else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); }
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ===== 页面桩环境 =====
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData: { shop_id: 'shop_r887' } });
  const NAVS = [];
  global.wx = {
    getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 800 }),
    showToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
    navigateTo: (o) => NAVS.push(o), navigateBack() {}, switchTab() {}, pageScrollTo() {},
    setNavigationBarTitle() {}, reportAnalytics() {}, setClipboardData() {},
    createSelectorQuery: () => ({ select: () => ({ boundingClientRect() {}, exec() {} }) }),
    nextTick: (f) => f && f(), onNetworkStatusChange() {}, getNetworkType() {},
  };
  // 依赖桩：handler 群只碰 setData / wx.navigateTo，不调云；仍挡住 api/paywall 防意外云调用
  const PAGE_HOOKS = {
    '/utils/api.js': { call: async () => ({}), say() {}, toastError() {}, ensureShop: async () => {} },
    '/utils/paywall.js': { openPaywall() {} },
  };
  const origLoad = Module._load;
  Module._load = function (req, parent) {
    if (parent && parent.filename === PAGE) {
      for (const k of Object.keys(PAGE_HOOKS)) if (req.endsWith(k)) return PAGE_HOOKS[k];
    }
    return origLoad.apply(this, arguments);
  };
  delete require.cache[PAGE];
  require(PAGE);
  Module._load = origLoad;

  function mkPage(c) {
    const p = Object.assign({}, c || cfg);
    p.data = clone(p.data);
    p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
    return p;
  }

  console.log('\n===== A · 装载与初值 =====');
  check('A1 页面源码可 require（未抄副本）', !!cfg && typeof cfg.toggleNote === 'function' && typeof cfg.goFillOrder === 'function');
  const p = mkPage();
  check('A2 noteOpen 默认收起（首屏不显示口径墙）', p.data.noteOpen === false, String(p.data.noteOpen));

  console.log('\n===== B · toggleNote 真跑（收起→展开→收起）=====');
  check('B0 起点收起', p.data.noteOpen === false);
  p.toggleNote();
  check('B1 点一次展开', p.data.noteOpen === true, String(p.data.noteOpen));
  p.toggleNote();
  check('B2 再点一次收起（非恒等/非零 reset）', p.data.noteOpen === false, String(p.data.noteOpen));

  console.log('\n===== C · goFillOrder 真跑 =====');
  NAVS.length = 0;
  p.goFillOrder();
  check('C1 navigateTo 被调用一次', NAVS.length === 1, NAVS.length + ' 次');
  check('C2 跳 M1 月度核算页（非本页死循环）',
    NAVS[0] && NAVS[0].url === '/subpkg/biz/month/index', NAVS[0] && NAVS[0].url);

  console.log('\n===== D · R887 新术语已注册（防真机静默空白）=====');
  const NEED = {
    quadSectionTitle: '菜单分析四象限',
    quadScopeNote: '菜品汇总含堂食+外卖；当前订单数仅统计外卖',
    noteFoldTitle: '这些数字怎么算的？',
    splitFillBtn: '去补填',
    splitOrderLabel: '本月外卖有效订单数（仅外卖）',
    splitNoOrder: '本月还没填外卖有效订单数',
  };
  Object.keys(NEED).forEach((k) => {
    const v = p.data.t[k];
    check('D ' + k + ' 已注册且文案精确', v === NEED[k], JSON.stringify(v));
  });

  console.log('\n===== E · 术语双副本逐字节一致 =====');
  const ta = fs.readFileSync(TERMS_A, 'utf8');
  const tb = fs.readFileSync(TERMS_B, 'utf8');
  check('E1 两份 terms.js 逐字节一致', ta === tb, ta.length + ' vs ' + tb.length + ' 字节');

  console.log('\n===== F · WXML 折叠结构（节点仍在原位）=====');
  const wxml = fs.readFileSync(WXML, 'utf8');
  check('F1 事后复盘口径用 hidden 而非 wx:if（节点仍在 DOM）',
    /hidden="\{\{!noteOpen\}\}"[^>]*>\{\{t\.reviewAfterFact\}\}/.test(wxml)
    || /\{\{t\.reviewAfterFact\}\}[^<]*<\/view>/.test(wxml) && /hidden="\{\{!noteOpen\}\}"/.test(wxml),
    'reviewAfterFact');
  check('F2 折叠条绑定 toggleNote', /bindtap="toggleNote"/.test(wxml));
  check('F3 去补填按钮绑定 goFillOrder', /bindtap="goFillOrder"/.test(wxml));
  check('F4 口径旁注常驻（quadScopeNote 不被 hidden 包）',
    /class="muted scope-note">\{\{t\.quadScopeNote\}\}/.test(wxml));
  check('F5 错账/合规提示未被折叠（外卖毛利警示常驻）',
    wxml.indexOf('reviewTakeawayMarginNote') >= 0
    && !/hidden="\{\{!noteOpen\}\}"[^>]*>\{\{t\.reviewTakeawayMarginNote\}\}/.test(wxml));

  console.log('\n===== G · 变异回灌（判据有牙）=====');
  // 变异体装载：源码字符串替换 handler 主体，new Function 原样跑，依赖用 fakeRequire
  const src = fs.readFileSync(PAGE, 'utf8');
  const dir = path.dirname(PAGE);
  const fakeRequire = (r) => {
    for (const k of Object.keys(PAGE_HOOKS)) if (r.endsWith(k)) return PAGE_HOOKS[k];
    return require(/^[./]/.test(r) ? path.resolve(dir, r) : r);
  };
  function loadMutant(mutSrc) {
    let mutCfg = null;
    const savedPage = global.Page;
    global.Page = (c) => { mutCfg = c; };
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', '__dirname', '__filename', mutSrc)(
      mod, mod.exports, fakeRequire, dir, PAGE);
    global.Page = savedPage;
    return mutCfg;
  }
  // G1: toggleNote 换成恒等（不翻转）⇒ B1 必转红
  const A1 = 'toggleNote() { this.setData({ noteOpen: !this.data.noteOpen }); },';
  const A2 = 'toggleNote() { /* MUTANT: no-op */ },';
  check('G0a toggleNote 锚点唯一', src.indexOf(A1) >= 0 && src.indexOf(A1, src.indexOf(A1) + 1) < 0);
  const mut1 = loadMutant(src.replace(A1, A2));
  check('G0b 变异体可装载', !!mut1 && typeof mut1.toggleNote === 'function');
  const mp1 = mkPage(mut1);
  mp1.toggleNote();
  check('G1 抹掉翻转逻辑后展开断言转红（非假绿）', mp1.data.noteOpen !== true, String(mp1.data.noteOpen));
  // G2: goFillOrder 跳错路径 ⇒ C2 必转红
  const B1 = "wx.navigateTo({ url: '/subpkg/biz/month/index' });";
  const B2 = "wx.navigateTo({ url: '/pages/m3/dishreview/index' });";
  check('G0c goFillOrder 锚点唯一', src.indexOf(B1) >= 0 && src.indexOf(B1, src.indexOf(B1) + 1) < 0);
  const mut2 = loadMutant(src.replace(B1, B2));
  NAVS.length = 0;
  mkPage(mut2).goFillOrder();
  check('G2 跳错路径后跳转断言转红（非假绿）',
    !NAVS[0] || NAVS[0].url !== '/subpkg/biz/month/index', NAVS[0] && NAVS[0].url);

  console.log('\n===== R887d 四象限页面桩守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})();
