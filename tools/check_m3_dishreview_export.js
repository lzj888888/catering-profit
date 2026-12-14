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
    // 🔴 R916：表1 改成「四象限逐菜分析表」（7 列：菜名/角色/现状诊断/建议动作/调整原因/执行人/完成日期），
    //   两家会诊定稿（豆包议题C）。旧的 5 列结构（区域/菜名/份数/每份毛利/建议动作）已作废：
    //   它把「处境·动作·原因」压成一列，且同格 20 道菜共用一句格级文案 ⇒ 打印出来没法照做。
    // 🔴 R921（三司会诊两家都要求「表 1 也要能看到低毛利」）：7 列 → **8 列**，
    //   在「角色」后插入「食材毛利率」。**只加一列而不是两列**（两家原建议两列）：
    //   R916 把这 7 列按 A4 横向 ≈270mm 定死，再加两列会把长文本列压到 30mm 以下、打印频繁折行。
    //   ⇒ 折成一列合并显示（`25.0% ⚠低于30%` / `样本不足` / `缺成本卡`），信息不减、只占一列。
    // 🔴 R924（李老师：「处理意见有一个地方集中表述就可以」）：8 列 → **6 列**。
    //   动作与原因本是**象限级**文案（同格每道完全一样，实测鸡肋菜 6 道重复 5 遍），
    //   改成每格**合并一行**「处理方案 / 为什么这样做」，逐菜行只留逐菜数据 ⇒ 去掉那两列。
    // 🔴 R926（李老师：「表一 执行人 完成日期 这两列可以不要」+「低于30%那列字数长有点遮挡」）：
    //   ① 去掉执行人/完成日期 ⇒ 6 列 → **4 列**（省下 22 宽给现状诊断）
    //   ② 阈值从**每格**移到**列名**写一次（`食材毛利率（⚠=低于30%）`），格内只 `18.18% ⚠`
    //      —— 原「⚠低于30%」15 宽塞 12 宽列被遮挡。
    check('B2 表1 是四象限逐菜分析表（4 列）且有数据行',
      !!s1 && s1.header.length === 4 && s1.rows.length > 0,
      s1 ? s1.header.length + '列/' + s1.rows.length + '行' : '无');
    // R926：第 3 列列名带阈值（`食材毛利率（⚠=低于30%）`）—— 阈值**整表只出现一次**
    check('B2a 表1 四列且阈值只写在列名里（菜名/角色/食材毛利率（⚠=低于X%）/现状诊断）',
      !!s1 && s1.header[0] === '菜名' && s1.header[1] === '角色'
      && s1.header[2] === '食材毛利率（⚠=低于30%）' && s1.header[3] === '现状诊断',
      s1 ? s1.header.join('|') : '无');
    // R926 反向腿：格子里**不得**再重复阈值（否则又变长、又被遮挡）
    // ⚠️ 表头行自己的第 3 列就含「低于30%」（那是**唯一允许**的一处）⇒ 必须排除表头（r[0]==='菜名'），
    //    否则判据恒红（本轮实测撞到）。
    const dupTh = s1 ? s1.rows.filter((r) => String(r[0]) !== '菜名'
      && /低于\d+%/.test(String(r[2] || ''))) : [];
    check('B2a-② 毛利率格里不再重复「低于X%」（只留 `18.18% ⚠`，阈值只在列名）',
      dupTh.length === 0, dupTh.length ? (dupTh.length + ' 行仍重复') : '格内已无重复阈值');
    // 区块标题用的是象限的正式名（R916 起为台柱子/忙活菜/潜力菜/鸡肋菜），不是旧长句 —— 判「有 4 个【】区块」
    const blockHeads = s1 ? s1.rows.filter((r) => String(r[0]).indexOf('【') >= 0) : [];
    check('B2b 表1 含四个象限区块标题', blockHeads.length === 4,
      blockHeads.map((r) => String(r[0]).slice(0, 14)).join(' | '));
    // 🔴 R916：旧的「会后行动清单」已合并进表1 的「执行人/完成日期」两列（会诊要求这两列恒留空、开会手写），
    //   独立清单块已删 ⇒ 判据只判「本月结论」在，且必须**不再**出现独立清单块（防重复给两份待办）。
    check('B2c 表1 含本月结论（会场行动清单已并入执行人/完成日期两列）',
      !!s1 && s1.rows.some((r) => String(r[0]).indexOf('本月结论') >= 0)
      && !s1.rows.some((r) => String(r[0]).indexOf('会后行动清单') >= 0));
    // 🔴 R916b：四个象限里**每格有菜的都必须给处理意见**。
    //   这条是自我复核发现的真缺陷：focusPool（cut10+potential3+traffic2）不含 star
    //   ⇒ 台柱子格只剩一行「本格另有 N 道未逐条给建议」，最挣钱的格反而一句意见都没有。
    const ROLE_NAMES = ['台柱子', '忙活菜', '潜力菜', '鸡肋菜'];
    const emptyAdvice = ROLE_NAMES.filter((role) => {
      const i = s1 ? s1.rows.findIndex((r) => String(r[0]).indexOf('【' + role) === 0) : -1;
      if (i < 0) return false;
      let j = i + 1;
      while (j < s1.rows.length && String(s1.rows[j][0] || '').indexOf('【') !== 0
        && String(s1.rows[j][0] || '') !== '') j++;
      const seg = s1.rows.slice(i + 1, j);
      // 空象限（只有一行「（本象限暂无菜品）」）不算"没意见" —— 没菜本来就没意见可给
      if (seg.length === 1 && /本象限暂无菜品/.test(String(seg[0][0] || ''))) return false;
      // 🔴 R924：动作/原因改为**每格合并一行**（不再占独立列）⇒ 判据改成
      //   「这段里必须同时出现『处理方案：』和『为什么这样做：』两行，且都有实质内容」。
      //   （原判据看第 4 列文本长度，现在那列已不存在 —— 不改编据就等于恒假。）
      const hasAct = seg.some((r) => /^处理方案：/.test(String(r[0] || '')) && String(r[0]).length > 8);
      const hasWhy = seg.some((r) => /^为什么这样做：/.test(String(r[0] || '')) && String(r[0]).length > 8);
      return !(hasAct && hasWhy);
    });
    check('B2d 每格有菜的象限都给了处理意见（不许只有数量、没有结论）',
      emptyAdvice.length === 0, emptyAdvice.length ? '没意见：' + emptyAdvice.join('、') : '四格都有');
    // 🔴 R916c：执行人 / 完成日期两列**系统恒留空**（会诊死口径：严禁预填）
    // 🔴 R924：8 列 → 6 列 ⇒ 执行人/完成日期由 6/7 移到 **4/5**
    // ⚠️ 表头行自己第 4/5 列就是列名「执行人 / 完成日期」⇒ 必须排除，
    //    否则判据恒红（本轮实测撞到）。
    // 🔴 R926：这两列已被**删掉**（李老师不要）⇒ 判据翻向：不许再出现第 5/6 列有值，
    //   也不许表头里残留列名（防"删了表头没删数据"这种半删）。
    const ghost = s1 ? s1.rows.filter((r) => String(r[0]) !== '菜名'
      && (String(r[4] || '') !== '' || String(r[5] || '') !== '')).length : -1;
    check('B2e 执行人/完成日期两列已彻底移除（第 5/6 列不得有任何值）', ghost === 0,
      ghost ? ('仍有 ' + ghost + ' 行带第5/6列值') : '已移除');
    check('B3 表2 是数据明细 12 列（R921 加毛利率+低毛利关注两列），行数=菜数', !!s2 && s2.header.length === 12 && s2.rows.length === novNames.length,
      s2 ? s2.header.length + '列/' + s2.rows.length + '行' : '无');
    check('B3b 明细每行都带统计月份且是十一月',
      // R921：统计月份列由 8 后移到 10（插入两列后）
      !!s2 && s2.rows.every((r) => r[10] === '2026-11'));
    check('B4 明细菜名只来自十一月（导出不串月）',
      !!s2 && s2.rows.every((r) => NOV.indexOf(r[1]) >= 0),
      s2 ? s2.rows.map((r) => r[1]).join(',') : '无');
    // 🔴 R924：表1 改 6 列 + 说明行合并后，**不再靠"第 1 列像不像菜名"来猜**。
    //   新版判据用结构判：**逐菜行 = 第 2 列（角色）非空** 的行；
    //   抬头/区块头/处理方案/统计句这些说明行的第 2 列必然是空的。
    //   ⇒ 比原来的"一长串 not-startswith 黑名单"更稳（新增说明行不会误判成菜名）。
    const s1Names = s1 ? s1.rows
      .filter((r) => String(r[1] == null ? '' : r[1]) !== '')
      .map((r) => String(r[0] == null ? '' : r[0]))
      .filter((v) => v && v !== '菜名') : [];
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
      // 🔴 R924：表1 现在**自带表头行**（headerInRows）⇒ 表头在 rows 里的 headerRow 那行，
      //   不在第 0 行。判据按 headerRow 定位，否则恒假（本轮实测撞到）。
      const hRow = Number.isFinite(Number(s1.headerRow)) ? Number(s1.headerRow) : 0;
      check('C7 读回表头逐格守恒', back[hRow] && s1.header.every((h, i) => String(back[hRow][i]) === String(h)),
        '表头在第 ' + (hRow + 1) + ' 行');
      // 单元格为空的尾部会被 SheetJS 截掉 ⇒ 按「列数不超过表头列数」判
      // R924：表1 自带表头（headerInRows）⇒ 云端不再额外插一行，读回行数应**等于** rows.length。
      //   原判据写死 +1（旧行为），改后必红。
      const expectRows = s1.headerInRows ? s1.rows.length : s1.rows.length + 1;
      check('C8 读回数据行数守恒', back.length === expectRows,
        '读回 ' + back.length + ' 行 / 期望 ' + expectRows);
      // 逐行比对偏移同样随 headerInRows 变
      const off = s1.headerInRows ? 0 : 1;
      check('C9 读回菜名逐格守恒且是十一月', s1.rows.every((r, i) => {
        const got = back[i + off] ? back[i + off][1] : '';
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
