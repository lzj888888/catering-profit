// tools/check_paste_import_page.js —— R885 · 粘贴导入「页面 handler 真跑」桩守卫
//
// 为什么要有（miniprogram-page-stub L2）：
//   纯函数守卫（check_paste_import）只证明 pasteParser 对；但**页面接没接上**是另一回事：
//   handler 读错事件字段（textarea 是 e.detail.value）、setData 没合并、载荷没带 matrix、
//   确认时仍拦 fileID —— 这些静态 grep 抓不到，只有真跑页面源码才知道。
//   本守卫用 global.Page 桩捕获页面配置、原样 require 生产源码，真跑三个 handler。
//
// 判据组：
//   A 装载与初值
//   B onPasteInput 读 e.detail.value（读错就恒空）
//   C onParsePaste 真跑：解析→校验→造矩阵→喂云函数→预览 setData
//   D onConfirmImport 真跑：粘贴模式不得拦 fileID，载荷带 action/matrix
//   E 堂食确认弹窗（R883 的确认没被粘贴路径绕过）
//   F 变异回灌：把 matrix 从载荷里抹掉必须转红（证明判据有牙）
// 运行：node tools/check_paste_import_page.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const PAGE = path.join(ROOT, 'subpkg', 'biz', 'takeaway', 'index.js');

  let pass = 0, failN = 0;
  const check = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); } else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); } };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ===== 页面桩环境 =====
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData: { shop_id: 'shop_r885' } });

  const TOASTS = [];
  const MODALS = [];
  const LOADINGS = [];
  let modalAnswer = { confirm: true };
  global.wx = {
    getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 800 }),
    showToast: (o) => TOASTS.push(o),
    showModal: (o) => { MODALS.push(o); return o.success && o.success(modalAnswer); },
    showLoading: (o) => LOADINGS.push(o),
    hideLoading() {},
    navigateTo() {}, navigateBack() {}, switchTab() {}, pageScrollTo() {},
    setNavigationBarTitle() {}, reportAnalytics() {}, setClipboardData() {},
  };

  const CALLS = [];
  let cloudAnswer = { code: 'SUCCESS', shape: 'waimai_goods' };
  const apiStub = {
    ensureShop: async () => {},
    toastError: (e) => TOASTS.push({ title: 'ERR:' + (e && e.message) }),
    call: async (name, data) => {
      CALLS.push({ name, data: clone(data || {}) });
      return cloudAnswer;
    },
  };
  const PAGE_HOOKS = {
    '/utils/api.js': apiStub,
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

  function mkPage() {
    const p = Object.assign({}, cfg);
    p.data = clone(cfg.data);
    p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
    return p;
  }

  console.log('\n===== A · 装载与初值 =====');
  check('A1 页面源码可 require（未抄副本）', !!cfg && typeof cfg.onParsePaste === 'function' && typeof cfg.onPasteInput === 'function');
  const p = mkPage();
  check('A2 粘贴态初值干净', p.data.importPasteText === '' && p.data.importPasteMode === false
    && Array.isArray(p.data.importPasteErrors) && p.data.importPasteErrors.length === 0);

  console.log('\n===== B · onPasteInput 读对事件字段 =====');
  p.onPasteInput({ detail: { value: '日期\t商品名称\t销量\t销售额\n2026-12-01\t耙牛肉\t30\t1,280' } });
  check('B1 textarea 值进 importPasteText（读 e.detail.value）',
    p.data.importPasteText.indexOf('耙牛肉') >= 0, p.data.importPasteText.slice(0, 30));

  console.log('\n===== C · onParsePaste 真跑 =====');
  // 补上合计行，验过滤
  p.onPasteInput({ detail: { value: '日期\t商品名称\t销量\t销售额\n2026-12-01\t耙牛肉\t30\t1,280\n2026-12-01\t小面\t60\t300\n\t合计\t90\t1,580' } });
  await0(p.onParsePaste()).then(async () => {
    check('C1 调了云的 importSalesBill', CALLS.length === 1 && CALLS[0].name === 'importSalesBill',
      CALLS.length + ' 次 / ' + (CALLS[0] && CALLS[0].name));
    const req = CALLS[0] && CALLS[0].data || {};
    check('C2 载荷带 action=paste_import', req.action === 'paste_import', String(req.action));
    check('C3 载荷带 matrix（前端没有解析器，必须传矩阵给云）',
      !!req.matrix && Array.isArray(req.matrix.rows) && req.matrix.rows.length === 3,
      req.matrix ? req.matrix.rows.length + ' 行' : '无');
    check('C4 矩阵首行是表头、千分位已清',
      req.matrix && req.matrix.rows[0][0] === '日期' && req.matrix.rows[1][3] === '1280',
      req.matrix ? JSON.stringify(req.matrix.rows[1]) : '-');
    check('C5 合计行没进矩阵', !req.matrix || !req.matrix.rows.some((r) => String(r[1]).indexOf('合计') >= 0));
    check('C6 platform=pos（堂食默认）', req.platform === 'pos', String(req.platform));
    check('C7 预览 setData 落了', !!p.data.importPreview && p.data.importPasteMode === true,
      JSON.stringify(p.data.importPreview));
    // R886：文案由「识别到…跳过」改为「读到…已滤掉」（两家复核 Q4：老板把"跳过"理解成丢数据）
    check('C8 统计文案拼好（wxml 不做函数，且不含易误解的"跳过"）',
      /读到.*道菜/.test(p.data.importPasteStatsText || '') && /已滤掉/.test(p.data.importPasteStatsText || '')
      && !/跳过/.test(p.data.importPasteStatsText || ''),
      p.data.importPasteStatsText);
    check('C9 校验零误报（表头/合计都跳过）', (p.data.importPasteErrors || []).length === 0,
      JSON.stringify(p.data.importPasteErrors));

    console.log('\n===== D · onConfirmImport 粘贴模式 =====');
    CALLS.length = 0;
    modalAnswer = { confirm: true };
    await0(p.onConfirmImport()).then(() => {
      check('D1 粘贴模式没被 fileID 拦（关键分支）',
        !TOASTS.some((t) => /请先选择文件|没有文件/.test(t.title || '')),
        TOASTS.map((t) => t.title).join('|'));
      check('D2 落库载荷带 action/matrix',
        CALLS.length >= 1 && CALLS[CALLS.length - 1].data.action === 'paste_import'
        && !!CALLS[CALLS.length - 1].data.matrix,
        CALLS.length + ' 次');
      check('D3 堂食确认弹窗出现（R883 没被绕过）',
        MODALS.some((m) => /堂食/.test(m.title || '')), MODALS.map((m) => m.title).join('|'));

      console.log('\n===== E · 变异回灌（判据有牙）=====');
      // 直接改页面源码里 paste_import 载荷的 action 名为错误值，重 require 后必须转红
      const fs = require('fs');
      const src = fs.readFileSync(PAGE, 'utf8');
      // ⚠️ 页面里有**两处** paste_import：onParsePaste（confirm:false，预览）和 onConfirmImport（confirm:true，落库）。
      //    这里要变异的是 onParsePaste 那处（E2 跑的是 onParsePaste），锚点必须带 confirm:false 才唯一指到它。
      const ANCHOR = "action: 'paste_import', matrix: { rows }, platform: 'pos', confirm: false";
      check('E0 载荷锚点唯一存在', src.indexOf(ANCHOR) >= 0 && src.indexOf(ANCHOR, src.indexOf(ANCHOR) + 1) < 0);
      const mutSrc = src.replace(ANCHOR, "action: 'WRONG_ACTION', matrix: { rows }, platform: 'pos', confirm: false");
      const dir = path.dirname(PAGE);
      // ⚠️ 变异体 require 依赖时也要装页面钩子 —— 否则 api.js 走真实 wx.cloud，
      //    报 "Cannot read properties of undefined (reading 'callFunction')" 的噪音。
      const fakeRequire = (r) => {
        for (const k of Object.keys(PAGE_HOOKS)) if (r.endsWith(k)) return PAGE_HOOKS[k];
        return require(/^[./]/.test(r) ? path.resolve(dir, r) : r);
      };
      let mutCfg = null;
      const savedPage = global.Page;
      global.Page = (c) => { mutCfg = c; };
      const mod = { exports: {} };
      new Function('module', 'exports', 'require', '__dirname', '__filename', mutSrc)(
        mod, mod.exports, fakeRequire, dir, PAGE);
      global.Page = savedPage;
      check('E1 变异体可装载', !!mutCfg && typeof mutCfg.onParsePaste === 'function');
      const mp = Object.assign({}, mutCfg);
      mp.data = clone(mutCfg.data);
      mp.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
      CALLS.length = 0;
      mp.onPasteInput({ detail: { value: '日期\t商品名称\t销量\t销售额\n2026-12-01\t耙牛肉\t30\t300' } });
      await0(mp.onParsePaste()).then(() => {
        const badReq = CALLS[0] && CALLS[0].data || {};
        check('E2 抹掉正确 action 后 C2 必转红（判据非假绿）', badReq.action !== 'paste_import', String(badReq.action));
        console.log('\n===== R885 粘贴导入页面桩守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
        process.exit(failN ? 1 : 0);
      });
    });
  });

  // 把 async handler 包成"立即执行但不阻塞"的形式，链式 .then（本脚本顺序执行）
  function await0(promise) { return promise && typeof promise.then === 'function' ? promise : Promise.resolve(); }
})();
