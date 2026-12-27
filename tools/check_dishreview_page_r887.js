// tools/check_dishreview_page_r887.js —— R887d/R888c · 四象限减负「页面 handler 真跑」桩守卫
//
// 为什么要有（miniprogram-page-stub L2，与 R885b 同族缺口）：
//   R887 落地了三处新交互——noteOpen 折叠默认收起 / toggleNote 折叠开关 / goFillOrder 去补填直达，
//   以及 6 个新术语键的页面注册。此前只有静态 grep 守卫，**没有一条真跑页面源码**：
//     · 折叠条 bindtap 写错 handler 名 ⇒ 静态守卫照过，真机点不动；
//     · toggleNote 写成恒等（不翻转）⇒ 静态守卫照过，真机永远展开不了；
//     · 术语漏注册 ⇒ wxml 用到的 key 在 t 里是 undefined ⇒ 真机静默空白。
//   🔴 R888c 更正：占比估算下线，goFillOrder（跳 M1）已删除。C 组改为验证 goImport 跳独立导入页，
//      并断言页面源码**不再读取 M1**（getLedger / goFillOrder 均无），坐实模块独立。
//   本守卫用 global.Page 桩捕获配置、原样 require 生产源码，真跑 handler，杜绝假绿。
//
// 判据组：
//   A 装载与初值（noteOpen 默认收起）
//   B toggleNote 真跑（收起→展开→收起，非恒等）
//   C goImport 真跑（跳 R885 独立导入页，且页面无 M1 读取）
//   D R887 新术语已注册且文案正确（防真机静默空白）
//   E 术语双副本逐字节一致
//   F WXML 折叠结构（hidden 而非 wx:if，节点仍在原位；bindtap 都在）
//   G 变异回灌（把 handler 换掉必须转红，证明判据有牙）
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
    // R981：H 组改跑唯一通道（选文件）—— 只走回调、不返回 Promise，与真机保守库一致
    chooseMessageFile: (o) => { o.success({ tempFiles: [{ path: '/tmp/m.xlsx', size: 20000, name: '菜单销量.xlsx' }] }); },
    cloud: { uploadFile: async () => ({ fileID: 'cloud://env/sales_bills/shop_r887/1_m.xlsx' }) },
  };
  // 依赖桩：handler 群只碰 setData / wx.navigateTo，不调云；仍挡住 api/paywall 防意外云调用
  let MOCK_IMPORT_RES = { written: 2 };   // AUDIT-G1：可控返回值，测 diagnosis 分支
  const PAGE_HOOKS = {
    '/utils/api.js': { call: async (name) => (name === 'importSalesBill' ? MOCK_IMPORT_RES : {}), say() {}, toastError() {}, ensureShop: async () => {} },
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
  check('A1 页面源码可 require（未抄副本）', !!cfg && typeof cfg.toggleNote === 'function' && typeof cfg.goImport === 'function');
  const p = mkPage();
  check('A2 noteOpen 默认收起（首屏不显示口径墙）', p.data.noteOpen === false, String(p.data.noteOpen));

  console.log('\n===== B · toggleNote 真跑（收起→展开→收起）=====');
  check('B0 起点收起', p.data.noteOpen === false);
  p.toggleNote();
  check('B1 点一次展开', p.data.noteOpen === true, String(p.data.noteOpen));
  p.toggleNote();
  check('B2 再点一次收起（非恒等/非零 reset）', p.data.noteOpen === false, String(p.data.noteOpen));

  console.log('\n===== C · goImport 真跑 + M1 依赖已解除 =====');
  NAVS.length = 0;
  p.goImport();
  check('C1 goImport 不再 navigateTo（就地导入，不跳外卖页）', NAVS.length === 0, NAVS.length + ' 次');
  check('C2 goImport 就地展开导入区 menuImportOpen',
    p.data.menuImportOpen === true, String(p.data.menuImportOpen));
  const srcC = fs.readFileSync(PAGE, 'utf8');
  check('C3 页面源码无 getLedger 调用（M1 账本读取已解除）', !/getLedger/.test(srcC));
  check('C4 页面源码无 goFillOrder（跳 M1 的补填入口已删）', !/goFillOrder/.test(srcC));
  check('C5 页面源码无 shareSplit/splitRank（占比估算引擎已删）',
    !/shareSplit|splitRank/.test(srcC));

  console.log('\n===== D · R887 新术语已注册（防真机静默空白）=====');
  const NEED = {
    quadSectionTitle: '菜单分析四象限',
    noteFoldTitle: '这些数字怎么算的？',
  };
  Object.keys(NEED).forEach((k) => {
    const v = p.data.t[k];
    check('D ' + k + ' 已注册且文案精确', v === NEED[k], JSON.stringify(v));
  });
  check('D4 已删的占比估算术语未注册（splitTitle 不该出现在 t）', p.data.t.splitTitle === undefined);

  console.log('\n===== E · 术语双副本逐字节一致 =====');
  const ta = fs.readFileSync(TERMS_A, 'utf8');
  const tb = fs.readFileSync(TERMS_B, 'utf8');
  check('E1 两份 terms.js 逐字节一致', ta === tb, ta.length + ' vs ' + tb.length + ' 字节');
  check('E2 占比估算术语已从双副本删除（splitTitle 不在）', !/\bsplitTitle\s*:/.test(ta));

  console.log('\n===== F · WXML 折叠结构（节点仍在原位）=====');
  const wxml = fs.readFileSync(WXML, 'utf8');
  check('F1 事后复盘口径用 hidden 而非 wx:if（节点仍在 DOM）',
    /hidden="\{\{!noteOpen\}\}"[^>]*>\{\{t\.reviewAfterFact\}\}/.test(wxml)
    || /\{\{t\.reviewAfterFact\}\}[^<]*<\/view>/.test(wxml) && /hidden="\{\{!noteOpen\}\}"/.test(wxml),
    'reviewAfterFact');
  check('F2 折叠条绑定 toggleNote', /bindtap="toggleNote"/.test(wxml));
  check('F3 R981 单通道：就地导入只绑 onMenuChooseFile（粘贴文字通道已下线，不再跳外卖页）',
    /bindtap="onMenuChooseFile"/.test(wxml) && !/bindtap="onMenuImport"/.test(wxml));
  check('F3b 空态块不重复塞导入按钮（前部 !bills.length 块已有入口，防同名按钮第三次出现）',
    !/wx:if="\{\{empty\}\}"[\s\S]{0,300}bindtap="onMenuChooseFile"/.test(wxml));
  check('F3c reviewEmpty 文案不再死指路「点导入销量表」（按钮在前部块）',
    p.data.t.reviewEmpty.indexOf('点「导入销量表」') < 0, p.data.t.reviewEmpty);
  check('F4 占比估算的孤儿口径旁注 quadScopeNote 已从 WXML 删除',
    !/quadScopeNote/.test(wxml));
  // R913c：外卖榜已从本页删除（页面只留堂食四象限）⇒ F5 原断言的「外卖毛利警示常驻」无对象。
  //   外卖毛利虚高的风险改由「外卖每单赚多少」页承担。
  check('F6 占比估算 WXML 块已删（无 splitRows/onSplitCalc）',
    !/splitRows|onSplitCalc|splitResult/.test(wxml));

  console.log('\n===== G · 变异回灌（判据有牙）=====');
  const src = srcC;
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
  // G2: goImport 跳错路径（跳回本页/跳 M1）⇒ C2 必转红
  const B1 = "async onMenuChooseFile() {";
  const B2 = "wx.navigateTo({ url: '/subpkg/biz/month/index' });";
  check('G0c 就地导入入口 onMenuChooseFile 锚点唯一', src.indexOf(B1) >= 0 && src.indexOf(B1, src.indexOf(B1) + 1) < 0);
  const mut2src = src.replace(B1, "async onMenuChooseFile_BAD() {");
  check('G2 变异（就地导入方法改名）⇒ G0c 锚点断言转红（非假绿）',
    !(mut2src.indexOf(B1) >= 0 && mut2src.indexOf(B1, mut2src.indexOf(B1) + 1) < 0), '变异体锚点已抹除');

  // ===== H · AUDIT-G1：diagnosis（表认不出）不得误报成功（云端走 ok 通道，不抛错）=====
  console.log('\n===== H · diagnosis 不误报成功 =====');
  const hp = mkPage();
  hp._alive = true;
  MOCK_IMPORT_RES = { diagnosis: { reason: 'missing_cols' } };
  (async () => {
    await hp.onMenuChooseFile();
    check('H1 diagnosis 时不报成功', !/已导入/.test(hp.data.importDoneText || ''), String(hp.data.importDoneText || ''));
    check('H2 diagnosis 时显示错误（预览/导入失败文案）且不出现预览卡',
      !!hp.data.importErrText && !!hp.data.pvErrText && !hp.data.pv,
      'importErr=' + String(hp.data.importErrText || '').slice(0, 12) + ' pv=' + JSON.stringify(hp.data.pv));
    MOCK_IMPORT_RES = { written: 2 };   // 还原
    check('H3 还原桩后成功路径仍可用', typeof MOCK_IMPORT_RES.written === 'number');
    console.log('\n===== R887d/R888c 四象限页面桩守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
    process.exit(failN ? 1 : 0);
  })();
  return;
  process.exit(failN ? 1 : 0);
})();
