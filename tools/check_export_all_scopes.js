// tools/check_export_all_scopes.js —— R881 · 五个导出 scope「云端 main 真跑」守卫
//
// 为什么要有这条（R880 事故的同类盲区，不是假想）：
//   R879 只扫调用点；R880 真跑抓到 m3_dishreview sheets-only 分支漏设 header/body，
//   修好后只给那一个 scope 加了守卫。其余四个 scope 当时的「闭环」证据是：
//     · check_export_roundtrip D 段：抄一份表头/AOA 直接调 E.xlsxBase64 —— 验的是 SheetJS 序列化；
//     · check_export_delivery E7：真跑 buildMonthlySheets 纯函数 —— 验的是造表，不是 main。
//   两者都**没有跑 exportData.main 的 scope 分支**，所以与 R880 修复前同一类 P0 若出现在
//   m1_report / m3_cards / m2_matrix / m2_compare，门禁照样全绿。
//   本守卫把「造真实形态数据 → 云函数 main 真跑 → 真 xlsx 读回逐格守恒」推广到全部五 scope，
//   并变动月份（10/11 月台账不同）、切换付费开关、验归属 fail-closed，最后变异回灌证明判据有牙。
//
// 判据组：
//   S 依赖与扫描面 / A m1_report 跨月真跑 / B m3_cards 版本取最新 / C m2 免费双 scope
//   D 付费墙与归属 / E 三格式通道 / F 变异回灌
// 运行：node tools/check_export_all_scopes.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const fs = require('fs');
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const FN = path.join(ROOT, 'cloudfunctions', 'exportData', 'index.js');

  let pass = 0; let failN = 0;
  function check(name, cond, detail) {
    if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
    else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
  }

  // ===== 真 xlsx 库三级解析（与 R880 同口径，fail-closed，不许假库）=====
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
    console.log('\n===== R881 全 scope 真跑守卫结果：' + pass + ' 通过 / ' + (failN + 1) + ' 失败 =====');
    process.exit(1);
  }
  const XLSX = X.mod;

  function readB64(b64) {
    const wb = XLSX.read(b64, { type: 'base64' });
    const sheets = {};
    wb.SheetNames.forEach((n) => {
      sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: true, defval: '' });
    });
    return { names: wb.SheetNames, sheets };
  }

  // ===== 造数据：两个月台账 + 版本化成本卡 + 两店方案 =====
  const rowOf = (month, income, expense, consume) => ({
    shop_id: 's1', month,
    income_total_fen: income, expense_total_fen: expense,
    direct_consume_fen: consume, real_consume_fen: consume,
    income_items: [{ name: '堂食', amount_fen: income }],
    expense_items: [{ name: '房租', amount_fen: expense }],
    gross_profit_fen: income - consume, gross_margin_pct: Math.round((income - consume) / income * 10000) / 100,
    is_archive: false,
  });
  const DB = {
    shop: [{ _id: 's1', name: '审计测试店' }],
    shop_monthly_account: [
      rowOf('2026-10', 100000, 30000, 20000),
      rowOf('2026-11', 150000, 45000, 30000),
    ],
    shop_amortize: [
      { shop_id: 's1', name: '装修', total_value: 120000, start_month: '2026-10', total_months: 12, mode: 'amort' },
      { shop_id: 's1', name: '设备一次性', total_value: 36000, start_month: '2026-11', total_months: 0, mode: 'lump' },
    ],
    shop_cost_card: [
      { shop_id: 's1', card_code: 'P1', name: '耙牛肉', version: 1, total_cost: 2000, price_list: 6800, gross_margin_pct: 70.59, calc_mode: 1 },
      { shop_id: 's1', card_code: 'P1', name: '耙牛肉', version: 2, total_cost: 2450, price_list: 6800, gross_margin_pct: 63.97, calc_mode: 1 },
      { shop_id: 's1', card_code: 'P2', name: '小面', version: 1, total_cost: 320, price_list: 1200, gross_margin_pct: 73.33, calc_mode: 2 },
    ],
    shop_sandbox: [
      { shop_id: 's1', sandbox_id: 'plan1', name: '本店方案' },
      { shop_id: 's2', sandbox_id: 'plan_other', name: '别人方案' },
    ],
  };
  let FEATURE_ON = true;
  const filtered = (coll, q) => (DB[coll] || []).filter((r) => Object.keys(q || {}).every((k) => r[k] === q[k]));
  const da = {
    get: async (coll, id) => (DB[coll] || []).find((r) => r._id === id) || { name: '审计测试店' },
    list: async (coll, q) => ({ data: filtered(coll, q) }),
    listAll: async (coll, q) => ({ data: filtered(coll, q) }),
  };
  const stubCommon = {
    rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
    resolveAuth: async () => ({ user: { id: 'u_r881' } }),
    assertShopOwner: async (db, shopId) => (shopId === 's1' ? {} : { error: 'NO_PERMISSION', msg: '无权访问该店' }),
    ERROR_CODES: {
      INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
      FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR', NO_PERMISSION: 'NO_PERMISSION',
    },
    ok: (d) => ({ result: Object.assign({ code: 'SUCCESS' }, d) }),
    fail: (code, msg) => ({ result: { code, msg } }),
    dataAdapter: { makeAdapter: () => da },
    utilTime: { nowUtc: () => '2026-12-04T12:00:00.000Z' },
    hasFeature: async () => FEATURE_ON,
  };
  const SDK = {
    init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => ({}),
    getWXContext: () => ({ openid: 'u_r881' }),
  };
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
  let E = null;
  try { delete require.cache[FN]; E = require(FN); } catch (e) { E = null; }
  restoreHooks();
  check('S2 exportData 模块可加载（真跑 main，不是抄副本）', !!E && typeof E.main === 'function');
  if (!E) {
    console.log('\n===== R881 全 scope 真跑守卫结果：' + pass + ' 通过 / ' + (failN + 1) + ' 失败 =====');
    process.exit(1);
  }
  async function call(input) {
    installHooks();
    try { return await E.main(input); } catch (e) { return { thrown: (e && e.message) || String(e) }; }
    finally { restoreHooks(); }
  }
  const R = (x) => (x && x.result) || {};

  (async () => {
    // ===== A · m1_report 跨月真跑 =====
    console.log('\n===== A · m1_report 跨月真跑 =====');
    const a10 = await call({ shop_id: 's1', scope: 'm1_report', format: 'xlsx', month: '2026-10' });
    const a11 = await call({ shop_id: 's1', scope: 'm1_report', format: 'xlsx', month: '2026-11' });
    check('A1 十月不抛异常且 success（云函数 main 真跑）', R(a10).code === 'SUCCESS', a10.thrown || R(a10).code);
    check('A2 十一月不抛异常且 success', R(a11).code === 'SUCCESS', a11.thrown || R(a11).code);
    const w10 = R(a10).content ? readB64(R(a10).content) : null;
    const w11 = R(a11).content ? readB64(R(a11).content) : null;
    check('A3 十月五张表齐（利润/明细/摊销/口径/关于）', !!w10 && w10.names.length === 5,
      w10 ? w10.names.join(' / ') : '无产物');
    check('A4 利润表首行 = 营业收入 1000 元（真读回，不是读快照）',
      !!w10 && w10.sheets['利润表'][1][0] === '营业收入' && w10.sheets['利润表'][1][1] === 1000,
      w10 ? JSON.stringify(w10.sheets['利润表'][1]) : '无');
    check('A5 十一月利润表营业收入 1500 元（月份变动真的换了数据）',
      !!w11 && w11.sheets['利润表'][1][1] === 1500,
      w11 ? JSON.stringify(w11.sheets['利润表'][1]) : '无');
    check('A6 跨月文件名不同且各自带月份',
      R(a10).filename !== R(a11).filename && /2026-10/.test(R(a10).filename || '') && /2026-11/.test(R(a11).filename || ''),
      R(a10).filename + ' | ' + R(a11).filename);
    check('A7 两月都有「关于本表」署名页（付费件也带溯源）',
      !!w10 && !!w11 && w10.names.indexOf('关于本表') >= 0 && w11.names.indexOf('关于本表') >= 0);
    check('A8 空月份 fail-closed（不生成全 0 假报表）',
      R(await call({ shop_id: 's1', scope: 'm1_report', format: 'xlsx', month: '2026-09' })).code === 'RESOURCE_NOT_FOUND');

    // ===== B · m3_cards 版本取最新 =====
    console.log('\n===== B · m3_cards 版本取最新真跑 =====');
    const b = await call({ shop_id: 's1', scope: 'm3_cards', format: 'xlsx', month: '2026-11' });
    check('B1 m3_cards 不抛异常且 success', R(b).code === 'SUCCESS', b.thrown || R(b).code);
    const wb = R(b).content ? readB64(R(b).content) : null;
    const cardRows = wb && wb.sheets['菜品成本卡'];
    check('B2 表名 = 菜品成本卡 + 关于本表',
      !!wb && wb.names.length === 2 && wb.names[0] === '菜品成本卡' && wb.names[1] === '关于本表',
      wb ? wb.names.join(' / ') : '无');
    check('B3 同 card_code 只出最新版本（2 行而非 3 行）',
      !!cardRows && cardRows.length === 3, cardRows ? (cardRows.length - 1) + ' 行数据' : '无');
    const p1 = cardRows && cardRows.slice(1).find((r) => r[1] === '耙牛肉');
    check('B4 最新版本成本 24.5 元（不是旧版 20 元）', !!p1 && p1[2] === 2 && p1[3] === 24.5,
      p1 ? JSON.stringify(p1) : '无');
    check('B5 count = 去重后行数', R(b).count === 2, R(b).count);

    // ===== C · m2 免费双 scope 真跑 =====
    console.log('\n===== C · m2 免费双 scope 真跑 =====');
    const TABLE = { header: ['维度', '保本营业额(元)', '毛利率%'], rows: [['保守', 18444.44, 55], ['中性', 25000, 55]] };
    const cm = await call({ export_type: 'm2_matrix', shop_name: '选址测算', table: TABLE, format: 'xlsx' });
    const cc = await call({ shop_id: 's1', export_type: 'm2_compare', plan_ids: ['plan1'], table: TABLE, format: 'xlsx' });
    check('C1 m2_matrix 不抛异常且 success（无需店铺）', R(cm).code === 'SUCCESS', cm.thrown || R(cm).code);
    check('C2 m2_compare 不抛异常且 success', R(cc).code === 'SUCCESS', cc.thrown || R(cc).code);
    const wm = R(cm).content ? readB64(R(cm).content) : null;
    const wc = R(cc).content ? readB64(R(cc).content) : null;
    check('C3 场景矩阵读回逐格守恒（数字+文本混合）',
      !!wm && wm.names[0] === '场景矩阵' && String(wm.sheets['场景矩阵'][1][1]) === '18444.44');
    check('C4 方案对比读回逐格守恒',
      !!wc && wc.names[0] === '方案对比' && String(wc.sheets['方案对比'][1][0]) === '保守'
        && String(wc.sheets['方案对比'][1][1]) === '18444.44',
      wc ? JSON.stringify(wc.sheets['方案对比'][1]) : '无');
    check('C5 两者都带署名页',
      !!wm && !!wc && wm.names.indexOf('关于本表') >= 0 && wc.names.indexOf('关于本表') >= 0);

    // ===== D · 付费墙与归属 =====
    console.log('\n===== D · 付费墙 / 归属校验 =====');
    FEATURE_ON = false;
    const dMatrix = await call({ export_type: 'm2_matrix', shop_name: '选址测算', table: TABLE, format: 'xlsx' });
    const dCompare = await call({ shop_id: 's1', export_type: 'm2_compare', plan_ids: ['plan1'], table: TABLE, format: 'xlsx' });
    const dM1 = await call({ shop_id: 's1', scope: 'm1_report', format: 'xlsx', month: '2026-10' });
    const dM3 = await call({ shop_id: 's1', scope: 'm3_cards', format: 'xlsx' });
    const dQuad = await call({ shop_id: 's1', scope: 'm3_dishreview', format: 'xlsx', month: '2026-11',
      sheets: [{ header: ['菜名'], rows: [['小面']] }] });
    FEATURE_ON = true;
    check('D1 m2_matrix 免费：关付费仍 SUCCESS', R(dMatrix).code === 'SUCCESS', R(dMatrix).code);
    check('D2 m2_compare 免费：关付费仍 SUCCESS', R(dCompare).code === 'SUCCESS', R(dCompare).code);
    check('D3 m1_report 付费：关付费 FEATURE_LOCKED', R(dM1).code === 'FEATURE_LOCKED', R(dM1).code);
    check('D4 m3_cards 付费：关付费 FEATURE_LOCKED', R(dM3).code === 'FEATURE_LOCKED', R(dM3).code);
    check('D5 m3_dishreview 付费：关付费 FEATURE_LOCKED', R(dQuad).code === 'FEATURE_LOCKED', R(dQuad).code);
    const foreign = await call({ shop_id: 's1', export_type: 'm2_compare', plan_ids: ['plan_other'], table: TABLE, format: 'xlsx' });
    check('D6 免费也不等于可导别人方案：归属校验 fail-closed',
      R(foreign).code === 'RESOURCE_NOT_FOUND', R(foreign).code);

    // ===== E · 三格式通道 =====
    console.log('\n===== E · xlsx / json / excel 三通道 =====');
    const j = await call({ shop_id: 's1', scope: 'm1_report', format: 'json', month: '2026-10' });
    const csv = await call({ shop_id: 's1', scope: 'm1_report', format: 'excel', month: '2026-10' });
    check('E1 json 通道不抛异常且返回数组', R(j).code === 'SUCCESS' && Array.isArray(R(j).content),
      j.thrown || (Array.isArray(R(j).content) ? R(j).content.length + ' 条' : R(j).code));
    check('E2 json 通道 count = 数组长度（旧版缺 body 必崩在此）',
      R(j).count === (R(j).content || []).length, R(j).count);
    check('E3 json 文件名后缀 .json', /\.json$/.test(R(j).filename || ''), R(j).filename);
    check('E4 excel 通道带 BOM 且后缀 .csv',
      typeof R(csv).content === 'string' && R(csv).content.charCodeAt(0) === 0xFEFF && /\.csv$/.test(R(csv).filename || ''));
    check('E5 五 scope 的 xlsx 产物均为 PK zip（无静默回退 CSV）',
      [a10, a11, b, cm, cc].every((r) => typeof R(r).content === 'string' && R(r).content.slice(0, 4) === 'UEsD'));

    // ===== F · 变异回灌：证明判据不是假绿 =====
    console.log('\n===== F · 变异回灌（把 m2_matrix 的 body 赋值抹掉必须崩）=====');
    const src = fs.readFileSync(FN, 'utf8');
    const FIX = "    body = table.rows || [];\n";
    check('F0 变异锚点在源码中至少两处（m2_matrix / m2_compare）',
      src.indexOf(FIX) >= 0 && src.indexOf(FIX, src.indexOf(FIX) + 1) >= 0);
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
    check('F1 变异体仍可加载（只抹一行，不破坏语法）', !!M && typeof M.main === 'function');
    let mutantThrew = false;
    if (M) {
      try {
        await M.main({ export_type: 'm2_matrix', shop_name: '选址测算', table: TABLE, format: 'xlsx' });
      } catch (e) { mutantThrew = true; }
    }
    check('F2 抹掉 body 后 m2_matrix 真跑必崩（守卫非假绿）', mutantThrew,
      mutantThrew ? 'TypeError 如期出现' : '变异体照绿 ⇒ 判据失效');

    console.log('\n===== R881 全 scope 真跑守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
    process.exit(failN ? 1 : 0);
  })().catch((e) => {
    console.log('  ❌ 异步执行异常：' + ((e && e.stack) || e));
    console.log('\n===== R881 全 scope 真跑守卫结果：' + pass + ' 通过 / ' + (failN + 1) + ' 失败 =====');
    process.exit(1);
  });
})();
