// tools/check_m3_dishreview_export.js —— R880 · 四象限导出「页面→云函数」跨月真跑守卫
//
// 为什么要有这条（真事故，不是假想）：
//   R878 落地付费「导出四象限 Excel」时，页面桩只验了 `api.call` 的请求载荷（sheets 长什么样），
//   **没有真跑云函数**。云端 m3_dishreview 分支只设置 sheets、没设置 header/body，
//   而返回处 `count: body.length`（以及 json/csv 的 `body.map`）直接抛 TypeError
//   ⇒ 老板点按钮只看到「系统异常」，而门禁 353/353 全绿。
//   本守卫把「页面造表 → 云函数序列化 → 真 xlsx 读回」整条链跑通，并变动月份两次，
//   验证跨月不串数据；再用变异回灌证明判据有牙。
//
// 判据组：
//   A 页面跨月 load（月份区间/数据刷新/分界线重算/不串月）
//   B 页面导出载荷（scope/月份/表结构/列数）
//   C 云函数真跑（xlsx 二进制 PK 魔数/三张表/逐格守恒/count/跨月文件名）
//   D 变异回灌（抹掉 header/body 赋值必须转红）
// 运行：node tools/check_m3_dishreview_export.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const fs = require('fs');
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const FN = path.join(ROOT, 'cloudfunctions', 'exportData', 'index.js');
  const PAGE = path.join(ROOT, 'pages', 'm3', 'dishreview', 'index.js');

  let pass = 0; let failN = 0;
  function check(name, cond, detail) {
    if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
    else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ===== 真 xlsx 库三级解析（与 check_export_roundtrip 同口径，fail-closed）=====
  function resolveXlsx(cands) {
    for (const c of cands) {
      if (!c || !c.path) continue;
      try {
        const mod = require(c.path);
        if (mod && mod.utils && mod.utils.book_new) return { mod, from: c.label, entry: require.resolve(c.path) };
      } catch (e) { /* 下一个候选 */ }
    }
    return null;
  }
  const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
  const X = resolveXlsx([
    { label: '仓内根', path: path.join(ROOT, 'node_modules', 'xlsx') },
    { label: '仓内 exportData', path: path.join(ROOT, 'cloudfunctions', 'exportData', 'node_modules', 'xlsx') },
    { label: '受管工作区', path: path.join(WS, 'xlsx') },
  ].concat(process.env.B3_XLSX_PATH ? [{ label: 'env B3_XLSX_PATH', path: process.env.B3_XLSX_PATH }] : []));
  console.log('\n===== S · 依赖与扫描面 =====');
  check('S1 真 xlsx 库可解析（不静默降级为假库）', !!X, X ? X.from : '三级全失败');
  if (!X) {
    console.log('\n===== R880 四象限导出跨月真跑守卫结果：' + pass + ' 通过 / ' + (failN + 1) + ' 失败 =====');
    process.exit(1);
  }
  const XLSX = X.mod;

  // ===== 云函数依赖桩（不碰真实数据库）=====
  const TRACE = [];
  const stubCommon = {
    rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
    resolveAuth: async () => ({ user: { id: 'u_r880' } }),
    assertShopOwner: async () => ({}),
    ERROR_CODES: { INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND', FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR' },
    ok: (d) => ({ result: Object.assign({ code: 'SUCCESS' }, d) }),
    fail: (code, msg) => ({ result: { code, msg } }),
    dataAdapter: { makeAdapter: () => ({ get: async () => ({ name: '审计测试店' }) }) },
    utilTime: { nowUtc: () => new Date().toISOString() },
    hasFeature: async () => true,
  };
  const SDK = { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => ({}), getWXContext: () => ({ openid: 'u_r880' }) };
  const origResolve = Module._resolveFilename;
  const origLoad = Module._load;
  function installHooks() {
    Module._resolveFilename = function (request) {
      if (request === 'xlsx') {
        try { return origResolve.apply(this, arguments); } catch (e) { return X.entry; }
      }
      return origResolve.apply(this, arguments);
    };
    Module._load = function (req, parent) {
      if (req === 'wx-server-sdk') return SDK;
      if (req === 'xlsx') return X.mod;
      if (req === './common' && parent && parent.filename === FN) return stubCommon;
      return origLoad.apply(this, arguments);
    };
  }
  function restoreHooks() { Module._resolveFilename = origResolve; Module._load = origLoad; }
  installHooks();
  let E;
  try { E = require(FN); } catch (e) { E = null; }
  restoreHooks();
  check('S2 exportData 模块可加载', !!E && typeof E.main === 'function');

  // ===== A · 页面跨月 load（页面桩真跑源码）=====
  console.log('\n===== A · 页面跨月 load =====');
  const rowOf = (name, qty, cmYuan, month) => ({
    dish_key: name, name: name, category: '热菜', qty: qty,
    amountFen: qty * 5000, totalCostFen: qty * (5000 - cmYuan * 100),
    grossFen: Math.round(qty * cmYuan * 100), marginPct: cmYuan / 50 * 100,
    snapshot_month: month,
  });
  const OCT = ['十月A', '十月B', '十月C', '十月D', '十月E', '十月F'];
  const NOV = ['十一月A', '十一月B', '十一月C', '十一月D', '十一月E', '十一月F'];
  const MOCK = {
    '2026-10': { dine_in: OCT.map((n, i) => rowOf(n, [10, 20, 30, 40, 50, 60][i], [10, 15, 20, 25, 30, 35][i], '2026-10')) },
    '2026-11': { dine_in: NOV.map((n, i) => rowOf(n, [60, 50, 40, 30, 20, 10][i], [30, 26, 22, 18, 14, 10][i], '2026-11')) },
  };
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData: { shop_id: 'shop_r880' } });
  global.wx = {
    getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 800 }),
    showToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
    navigateTo() {}, navigateBack() {}, switchTab() {}, pageScrollTo() {},
    setNavigationBarTitle() {}, reportAnalytics() {}, setClipboardData() {},
  };
  const CALLS = [];
  let EXPORT_PAYLOAD = null;
  const apiStub = {
    ensureShop: async () => {},
    toastError() {},
    call: async (name, data) => {
      CALLS.push({ name, data: clone(data || {}) });
      if (name === 'getDishReview') {
        const key = String((data && data.biz_date_from) || '').slice(0, 7);
        return {
          dine_in: (MOCK[key] || {}).dine_in || [],
          range: { from: data.biz_date_from, to: data.biz_date_to, days: 30, has_interval: true, covered_days: 30 },
          tier: 'full',
        };
      }
      if (name === 'getCostCard') return { list: [] };
      if (name === 'exportData') { EXPORT_PAYLOAD = clone(data); return { code: 'SUCCESS', content: 'AAAA', encoding: 'base64' }; }
      return {};
    },
  };
  const PAGE_HOOKS = {
    '/utils/api.js': apiStub,
    '/utils/paywall.js': { openPaywall() {} },
    '/utils/exportFile.js': { deliver() {} },
  };
  Module._load = function (req, parent) {
    if (parent && parent.filename === PAGE) {
      for (const k of Object.keys(PAGE_HOOKS)) {
        if (req.endsWith(k)) return PAGE_HOOKS[k];
      }
    }
    return origLoad.apply(this, arguments);
  };
  delete require.cache[PAGE];
  require(PAGE);
  Module._load = origLoad;
  check('A0 页面源码可装载（未抄副本）', !!cfg && typeof cfg.load === 'function' && typeof cfg.onMonth === 'function');

  const ui = require(path.join(ROOT, 'utils', 'ui.js'));
  function mkPage() {
    const p = Object.assign({}, cfg);
    p.data = clone(cfg.data);
    p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
    p.loadBills = async () => {};   // 账单是独立读取，与本判据无关
    return p;
  }
  function namesOf(p) { return (p.data.quadrant.allRows || []).map((r) => r.name); }

  (async () => {
    const p = mkPage();
    p.setData({ month: '2026-10' });
    await p.load();
    const octNames = namesOf(p);
    const octAvg = p.data.quadrant.cmAvgFen;
    const octCall = CALLS.filter((x) => x.name === 'getDishReview').slice(-1)[0];
    const octRng = ui.monthRange('2026-10');
    check('A1 十月取数走单月区间（防跨月累计）',
      octCall && octCall.data.biz_date_from === octRng.from && octCall.data.biz_date_to === octRng.to,
      JSON.stringify(octCall && octCall.data));
    check('A2 十月四象限含且仅含十月菜', octNames.length === 6 && OCT.every((n) => octNames.indexOf(n) >= 0),
      octNames.join(','));
    check('A3 十月分界线已算出', Number.isFinite(octAvg) && octAvg > 0, 'cmAvgFen=' + octAvg);

    p.onMonth({ detail: { value: '2026-11' } });
    await p.load();   // onMonth 内部 load 未 await，这里显式等一次保证断言稳定
    const novNames = namesOf(p);
    const novAvg = p.data.quadrant.cmAvgFen;
    const novCall = CALLS.filter((x) => x.name === 'getDishReview').slice(-1)[0];
    const novRng = ui.monthRange('2026-11');
    check('A4 切到十一月后按新区间重新取数（时间值变动生效）',
      novCall && novCall.data.biz_date_from === novRng.from && novCall.data.biz_date_to === novRng.to
      && novCall.data.biz_date_from !== octCall.data.biz_date_from,
      novCall.data.biz_date_from + ' ~ ' + novCall.data.biz_date_to);
    check('A5 十一月四象限含且仅含十一月菜（无跨月串味）',
      novNames.length === 6 && NOV.every((n) => novNames.indexOf(n) >= 0)
      && !novNames.some((n) => OCT.indexOf(n) >= 0), novNames.join(','));
    check('A6 分界线随月份重算（不是沿用上月）',
      Number.isFinite(novAvg) && novAvg !== octAvg, octAvg + ' → ' + novAvg);

    // ===== B · 页面导出载荷 =====
    console.log('\n===== B · 页面导出载荷（当前月=十一月）=====');
    p.data.month = '2026-11';
    await p.onExportQuadrant();
    check('B1 scope/月份正确', !!EXPORT_PAYLOAD && EXPORT_PAYLOAD.scope === 'm3_dishreview'
      && EXPORT_PAYLOAD.month === '2026-11', EXPORT_PAYLOAD && EXPORT_PAYLOAD.scope + '/' + EXPORT_PAYLOAD.month);
    const s1 = EXPORT_PAYLOAD && EXPORT_PAYLOAD.sheets && EXPORT_PAYLOAD.sheets[0];
    const s2 = EXPORT_PAYLOAD && EXPORT_PAYLOAD.sheets && EXPORT_PAYLOAD.sheets[1];
    // R883：表1 改成「四象限分区表」（5 列：区域/菜名/份数/每份毛利/动作），表2 变成「数据明细」（10 列）
    check('B2 表1 是四象限分区表（5 列）且有数据行', !!s1 && s1.header.length === 5 && s1.rows.length > 0,
      s1 ? s1.header.length + '列/' + s1.rows.length + '行' : '无');
    // 区块标题用的是象限的正式名（如「卖得好、每份也留得多」），不是短名 —— 判「有 4 个【】区块」
    const blockHeads = s1 ? s1.rows.filter((r) => String(r[0]).indexOf('【') >= 0) : [];
    check('B2b 表1 含四个象限区块标题', blockHeads.length === 4,
      blockHeads.map((r) => String(r[0]).slice(0, 14)).join(' | '));
    check('B2c 表1 含本月结论与会后行动清单',
      !!s1 && s1.rows.some((r) => String(r[0]).indexOf('本月结论') >= 0)
      && s1.rows.some((r) => String(r[0]).indexOf('会后行动清单') >= 0));
    check('B3 表2 是数据明细 10 列，行数=菜数', !!s2 && s2.header.length === 10 && s2.rows.length === novNames.length,
      s2 ? s2.header.length + '列/' + s2.rows.length + '行' : '无');
    check('B3b 明细每行都带统计月份且是十一月',
      !!s2 && s2.rows.every((r) => r[8] === '2026-11'));
    check('B4 明细菜名只来自十一月（导出不串月）',
      !!s2 && s2.rows.every((r) => NOV.indexOf(r[1]) >= 0),
      s2 ? s2.rows.map((r) => r[1]).join(',') : '无');
    // 表1 里第 2 列（菜名位）可能被结论/表头文字占用才判失败 ⇒ 只判「落在菜名位的值都来自十一月」
    const CELL_TEXTS = ['菜名', '□完成', '（本象限暂无菜品）'];
    const s1Names = s1 ? s1.rows.map((r) => String(r[1] == null ? '' : r[1]))
      .filter((v) => v && CELL_TEXTS.indexOf(v) < 0 && v.indexOf('共 ') !== 0
        && v.indexOf('占位菜') !== 0 && v.indexOf('潜力菜') !== 0 && v.indexOf('数据口径') !== 0) : [];
    check('B5 表1 里的菜名也全部来自十一月', s1Names.length > 0 && s1Names.every((v) => NOV.indexOf(v) >= 0),
      s1Names.join(','));

    // ===== C · 云函数真跑（把页面造的表喂进去，跨月各一次）=====
    console.log('\n===== C · 云函数真跑 + 真 xlsx 读回 =====');
    installHooks();
    async function runCloud(month, sheets) {
      return E.main({ shop_id: 'shop_r880', scope: 'm3_dishreview', format: 'xlsx', month, sheets,
        client_request_id: 'r880_' + month });
    }
    let c10 = null, c11 = null, e10 = null, e11 = null;
    try {
      c10 = await runCloud('2026-10', [Object.assign({}, s1, {
        rows: s1.rows.map((r) => r.map((c) => (typeof c === 'string' ? c.replace('十一月', '十月') : c))),
      })].concat(EXPORT_PAYLOAD.sheets.slice(1)));
      c11 = await runCloud('2026-11', EXPORT_PAYLOAD.sheets);
    } catch (e) { e11 = e; }
    restoreHooks();
    check('C1 十月导出不抛异常且 success（R880 旧版在此崩）',
      !!c10 && c10.result && c10.result.code === 'SUCCESS', e10 ? String(e10.message) : (c10 && c10.result.code));
    check('C2 十一月导出不抛异常且 success（R880 旧版在此崩）',
      !!c11 && c11.result && c11.result.code === 'SUCCESS', e11 ? String(e11.message) : (c11 && c11.result.code));
    check('C3 count = 第一张表行数（旧版 body undefined 必崩）',
      !!c11 && c11.result.count === s1.rows.length, c11 && c11.result.count);
    check('C4 文件名带各自月份（跨月不覆盖）',
      !!c10 && !!c11 && /2026-10/.test(c10.result.filename) && /2026-11/.test(c11.result.filename)
      && c10.result.filename !== c11.result.filename,
      c10 && c10.result.filename + ' | ' + c11 && c11.result.filename);
    const b64 = c11 && c11.result.content;
    check('C5 真 xlsx base64（PK zip 魔数）',
      typeof b64 === 'string' && b64.slice(0, 4) === 'UEsD', b64 ? b64.slice(0, 12) : '无');
    let wb = null;
    try { wb = XLSX.read(b64, { type: 'base64' }); } catch (e) { wb = null; }
    check('C6 至少四张表：四象限分析 / 数据明细 / 未挂卡(可选) / 关于本表',
      !!wb && wb.SheetNames.length >= 3
      && wb.SheetNames[0] === '四象限分析' && wb.SheetNames[1] === '数据明细',
      wb ? wb.SheetNames.join(' / ') : '读回失败');
    if (wb) {
      const back = XLSX.utils.sheet_to_json(wb.Sheets['四象限分析'], { header: 1, blankrows: true });
      check('C7 读回表头逐格守恒', back[0] && s1.header.every((h, i) => String(back[0][i]) === String(h)));
      // 单元格为空的尾部会被 SheetJS 截掉 ⇒ 按「列数不超过表头列数」判
      check('C8 读回数据行数守恒', back.length === s1.rows.length + 1,
        '读回 ' + (back.length - 1) + ' 行 / 期望 ' + s1.rows.length);
      check('C9 读回菜名逐格守恒且是十一月', s1.rows.every((r, i) => {
        const got = back[i + 1] ? back[i + 1][1] : '';
        return String(got == null ? '' : got) === String(r[1] == null ? '' : r[1]);
      }));
    } else {
      check('C7 读回表头逐格守恒', false, '工作簿读回失败');
      check('C8 读回数据行数守恒', false, '工作簿读回失败');
      check('C9 读回菜名逐格守恒且是十一月', false, '工作簿读回失败');
    }

    // ===== D · 变异回灌：把修复抹掉必须转红 =====
    console.log('\n===== D · 变异回灌（证明判据有牙）=====');
    const src = fs.readFileSync(FN, 'utf8');
    const FIX = '    header = s1.header;\n    body = s1.rows;\n';
    check('D0 修复锚点在源码中唯一存在', src.indexOf(FIX) >= 0 && src.indexOf(FIX, src.indexOf(FIX) + 1) < 0);
    const mutant = src.replace(FIX, '');
    let M = null;
    try {
      const mod = { exports: {} };
      const fakeRequire = (req) => {
        if (req === 'wx-server-sdk') return SDK;
        if (req === 'xlsx') return X.mod;
        if (req === './common') return stubCommon;
        if (/^[./]/.test(req)) return require(path.resolve(path.dirname(FN), req));
        return require(req);
      };
      new Function('module', 'exports', 'require', '__dirname', '__filename', mutant)(
        mod, mod.exports, fakeRequire, path.dirname(FN), FN);
      M = mod.exports;
    } catch (e) { M = null; }
    check('D1 变异体仍可加载（只抹修复，不破坏语法）', !!M && typeof M.main === 'function');
    let mutantThrew = false;
    if (M) {
      try { await M.main({ shop_id: 's', scope: 'm3_dishreview', format: 'xlsx', month: '2026-11',
        sheets: EXPORT_PAYLOAD.sheets }); } catch (e) { mutantThrew = true; }
    }
    check('D2 抹掉 header/body 赋值后必崩（守卫非假绿）', mutantThrew,
      mutantThrew ? 'TypeError 如期出现' : '变异体照绿 ⇒ 判据失效');

    console.log('\n===== R880 四象限导出跨月真跑守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
    process.exit(failN ? 1 : 0);
  })().catch((e) => {
    console.log('  ❌ 异步执行异常：' + ((e && e.stack) || e));
    console.log('\n===== R880 四象限导出跨月真跑守卫结果：' + pass + ' 通过 / ' + (failN + 1) + ' 失败 =====');
    process.exit(1);
  });
})();
