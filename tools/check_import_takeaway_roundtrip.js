// tools/check_import_takeaway_roundtrip.js —— R883 · 导入→覆盖→四象限 全链路真跑守卫
//
// 为什么要有这条（李老师本轮定调 + 真跑过的缺口）：
//   ① 4 列简化表（日期/商品名称/销量/销售额）表头与外卖形态 C 完全同构
//      ⇒ R883 之前 picker 只给 taobao/other ⇒ 这类表**永远进不了堂食四象限**。
//   ② 同月换区间（先 7 天、再整月）会**叠加**（真跑 3行/35份 → 6行/175份），四象限销量翻倍。
//   ③ 合计行（表底「合计 1200 份」）会被当成一道菜进榜。
//   ④ 菜名与成本卡对不上（宫保鸡丁 vs 宫保鸡丁盖饭）会静默算成两道菜。
//   本守卫用**内存库**真跑 importSalesBill.main，逐条钉死上面四件事。
//
// 判据组：
//   A 合计行判据（纯函数，含不误杀「合计套餐」）
//   B 区间重叠判据（纯函数，含边界/跨月/空值）
//   C 4 列表以 pos 导入 → 落 pos → 进堂食四象限（真跑 main + 内存库）
//   D 覆盖：先 7 天再整月 → 库内不翻倍（真跑 main + 内存库）
//   E 不同月并存：9 月与 10 月互不覆盖
//   F 外卖选 taobao → 进外卖榜、不进堂食
//   G 菜名匹配体检：命中/未命中/无卡三种
//   H 变异回灌：抹掉合计行过滤 / 区间清理，判据必须转红
// 运行：node tools/check_import_takeaway_roundtrip.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const FN = path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'index.js');
  const SVC = path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'service.js');
  const DSI = path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'dsi1.js');
  const GSVC = path.join(ROOT, 'cloudfunctions', 'getDishReview', 'service.js');

  let pass = 0; let failN = 0;
  function check(name, cond, detail) {
    if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
    else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
  }

  // ================= xlsx 兜底（门禁环境没有 NODE_PATH，与 R880 守卫同款三级解析）=================
  // 🔴 必须在 require service.js **之前**装好 —— service.js 顶层就有 `require('xlsx')`。
  const XLSX_LIB = (() => {
    const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
    for (const p of [
      path.join(ROOT, 'node_modules', 'xlsx'),
      path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'node_modules', 'xlsx'),
      path.join(WS, 'xlsx'),
    ].concat(process.env.B3_XLSX_PATH ? [process.env.B3_XLSX_PATH] : [])) {
      try { const m = require(p); if (m && m.utils && m.utils.book_new) return m; } catch (e) { /* next */ }
    }
    return null;
  })();
  // 全局 xlsx 拦截（裸 require('xlsx') 一律命中受管工作区那份）
  const _origLoadTop = Module._load;
  Module._load = function (req) {
    if (req === 'xlsx' && XLSX_LIB) return XLSX_LIB;
    return _origLoadTop.apply(this, arguments);
  };

  const S = require(SVC);
  const D = require(DSI);
  const G = require(GSVC);

  // ================= A · 合计行判据 =================
  console.log('\n===== A · 合计行判据（不误杀真实菜名）=====');
  check('A1 「合计/小计/总计」都判为合计行',
    S.isTotalRow('合计') && S.isTotalRow('小计') && S.isTotalRow('总计'));
  check('A2 「合计（12项）」「合计(12)」也判为合计行',
    S.isTotalRow('合计（12项）') && S.isTotalRow('合计(12)'));
  check('A3 首尾空格不影响（"  合计  "）', S.isTotalRow('  合计  '));
  check('A4 🔴 不误杀真实菜名「合计套餐」', S.isTotalRow('合计套餐') === false);
  check('A5 普通菜名/空值/undefined 都不算', !S.isTotalRow('红烧肉') && !S.isTotalRow('') && !S.isTotalRow(null));

  // ================= B · 区间重叠判据 =================
  console.log('\n===== B · 区间重叠判据 =====');
  check('B1 7天 ⊂ 整月 ⇒ 重叠', S.rangesOverlap('2026-09-07', '2026-09-13', '2026-09-01', '2026-09-30') === true);
  check('B2 9月 vs 10月 ⇒ 不重叠', S.rangesOverlap('2026-09-01', '2026-09-30', '2026-10-01', '2026-10-31') === false);
  check('B3 边界相接（9/15）⇒ 重叠', S.rangesOverlap('2026-09-01', '2026-09-15', '2026-09-15', '2026-09-30') === true);
  check('B4 相邻不交（9/10 vs 9/11）⇒ 不重叠', S.rangesOverlap('2026-09-01', '2026-09-10', '2026-09-11', '2026-09-20') === false);
  check('B5 空值 ⇒ 不重叠（宁可少提示，不可误报）', S.rangesOverlap('', '', '2026-09-01', '2026-09-30') === false);

  // ================= 内存库桩 =================
  function makeDb() {
    const store = new Map();   // _id -> doc
    const coll = {
      doc: (id) => ({
        set: async ({ data }) => { store.set(id, Object.assign({ _id: id }, data)); return { stats: { created: 1 } }; },
        update: async ({ data }) => {
          const cur = store.get(id) || { _id: id };
          store.set(id, Object.assign({}, cur, data));
          return { stats: { updated: 1 } };
        },
        get: async () => ({ data: store.get(id) || null }),
      }),
      where: (cond) => {
        let lim = 1000;
        let sk = 0;
        const api = {
          field: () => api,
          skip: (n) => { sk = n; return api; },
          limit: (n) => { lim = n; return api; },
          get: async () => {
            const out = [];
            let skipped = 0;
            for (const v of store.values()) {
              let ok = true;
              for (const k of Object.keys(cond)) {
                const want = cond[k];
                if (want && typeof want === 'object' && want.$in) {
                  if ((want.$in || []).indexOf(v[k]) < 0) { ok = false; break; }
                } else if (v[k] !== want) { ok = false; break; }
              }
              if (!ok) continue;
              if (skipped < sk) { skipped++; continue; }
              out.push(v);
              if (out.length >= lim) break;
            }
            return { data: out };
          },
        };
        return api;
      },
      add: async ({ data }) => {
        const id = 'auto_' + Math.random().toString(36).slice(2);
        store.set(id, Object.assign({ _id: id }, data));
        return { _id: id };
      },
    };
    return {
      store,
      collection: () => coll,
      command: { in: (arr) => ({ $in: arr }) },
    };
  }

  // common 桩（导入云函数依赖）
  // 🔴 R917：`buildDishCardIndex` / `matchDishName` 必须接**真实单源**，不许在桩里重实现。
  //   为什么：本轮抓到的 P0 正是「同一逻辑两份内联实现 ⇒ 静默分叉」。
  //   桩的职责是替换**外部依赖**（db / wx-server-sdk / 鉴权），不是重写业务逻辑 ——
  //   桩里再抄一份索引算法，就等于给这条病留了第三个温床（改了单源，守卫仍然绿）。
  //   注：`common/dishCardIndex.js` + `common/dishKey.js` 都是纯函数层（零外部 require），
  //   在 node 里直接 require 是安全的。
  const REAL_DCI = require(path.join(ROOT, 'cloudfunctions', 'common', 'dishCardIndex.js'));
  const REAL_DK = require(path.join(ROOT, 'cloudfunctions', 'common', 'dishKey.js'));

  function makeCommonStub(db) {
    return {
      rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
      resolveAuth: async () => ({ user: { id: 'u_r883' } }),
      assertShopOwner: async () => ({}),
      ERROR_CODES: {
        INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
        FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR', FORBIDDEN: 'FORBIDDEN',
      },
      ok: (d) => ({ code: 'SUCCESS', data: d }),
      fail: (code, msg) => ({ code, msg: msg || code }),
      dataAdapter: {
        makeAdapter: () => ({
          listAll: async (name, where) => {
            const out = [];
            for (const v of db.store.values()) {
              if (name === 'shop_cost_card') {
                if (v.__t !== 'card') continue;
              } else if (name === 'external_sales_daily') {
                // R984：真实云端写入的销量行没有 __t 标记 —— 按业务字段识别（平台 + dish_key 存在）
                if (!(v.platform && v.dish_key !== undefined)) continue;
              } else { continue; }
              let ok = true;
              for (const k of Object.keys(where || {})) if (v[k] !== where[k]) { ok = false; break; }
              if (ok) out.push(v);
            }
            return { data: out };
          },
          get: async () => ({ name: '审计测试店' }),
          list: async () => ({ data: [] }),
        }),
      },
      utilTime: { nowUtc: () => '2026-12-04T00:00:00.000Z' },
      dishKey: REAL_DK,                        // ← 真实归一单源，不重写
      buildDishCardIndex: REAL_DCI.buildDishCardIndex,   // ← 真实索引单源
      matchDishName: REAL_DCI.matchDishName,
      parseAliases: REAL_DCI.parseAliases,
      idempotency: {
        findPriorResult: async () => null,
        shopKey: (s, c) => s + '|' + c,
      },
      audit: { writeAudit: async () => {} },
      toMonth: (d) => String(d || '').slice(0, 7),
      hasFeature: async () => true,
    };
  }

  const SDK = { init() {}, DYNAMIC_CURRENT_ENV: 'x', getWXContext: () => ({ openid: 'u_r883' }) };
  let CUR_DB = null;
  const origLoad = Module._load;
  let E = null;

  function loadImporter(db) {
    CUR_DB = db;
    const commonStub = makeCommonStub(db);
    Module._load = function (req, parent) {
      if (req === 'wx-server-sdk') {
        return Object.assign({}, SDK, { database: () => db });
      }
      if (req === './common' && parent && parent.filename === FN) return commonStub;
      return origLoad.apply(this, arguments);
    };
    const savedCache = require.cache[FN];
    delete require.cache[FN];
    let mod = null;
    try { mod = require(FN); } catch (e) { mod = null; }
    if (savedCache) require.cache[FN] = mod || savedCache;
    Module._load = origLoad;
    return mod;
  }

  // ================= C · 4 列表以 pos 导入 =================
  console.log('\n===== C · 4 列表选堂食 → 落 pos → 进四象限 =====');
  // 造 xlsx 内容：4 列
  const XLSX_MAKER = (() => {
    const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
    for (const p of [path.join(ROOT, 'node_modules', 'xlsx'), path.join(WS, 'xlsx')]) {
      try { const m = require(p); if (m && m.utils && m.utils.book_new) return m; } catch (e) { /* next */ }
    }
    return null;
  })();
  check('C0 真 xlsx 库可用（探针不静默降级）', !!XLSX_MAKER);

  function fourColTable(rows) {
    const aoa = [['日期', '商品名称', '销量', '销售额']].concat(rows);
    const ws = XLSX_MAKER.utils.aoa_to_sheet(aoa);
    const wb = XLSX_MAKER.utils.book_new();
    XLSX_MAKER.utils.book_append_sheet(wb, ws, 'Sheet1');
    return XLSX_MAKER.write(wb, { type: 'base64', bookType: 'xlsx' });
  }

  async function runImport(db, b64, platform) {
    const mod = loadImporter(db);
    if (!mod) return { code: 'LOAD_FAIL' };
    // bufferToMatrix 走 cloud.downloadFile：这里直接替换 SDK 的 downloadFile 返回 buffer
    const buf = Buffer.from(b64, 'base64');
    const dbWithFile = db;
    // 重新注入 downloadFile
    const commonStub = makeCommonStub(dbWithFile);
    Module._load = function (req, parent) {
      if (req === 'wx-server-sdk') {
        return {
          init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => dbWithFile,
          getWXContext: () => ({ openid: 'u_r883' }),
          downloadFile: async () => ({ fileContent: buf }),
        };
      }
      if (req === './common' && parent && parent.filename === FN) return commonStub;
      return origLoad.apply(this, arguments);
    };
    const saved = require.cache[FN];
    delete require.cache[FN];
    let m2 = null;
    try { m2 = require(FN); } catch (e) { m2 = null; }
    if (saved) require.cache[FN] = m2 || saved;
    Module._load = origLoad;
    if (!m2) return { code: 'LOAD_FAIL' };
    return m2.main({
      shop_id: 'shop_r883', fileID: 'cloud://x/sales_bills/shop_r883/a.xlsx',
      platform: platform, confirm: false,
    });
  }

  async function main() {
    const db = makeDb();
    const b64 = fourColTable([
      ['2026-09-07', '耙牛肉', 30, 300],
      ['2026-09-07', '小面', 60, 300],
      ['', '合计', 90, 600],
    ]);
    const r = await runImport(db, b64, 'pos');
    check('C1 4 列表选堂食 → 预览成功（非 fail）', !!r && r.code === 'SUCCESS',
      r ? (r.code + ' ' + (r.msg || '')) : 'null');
    if (r && r.code === 'SUCCESS' && r.data) {
      check('C2 预览回 platform=pos', r.data.platform === 'pos', String(r.data.platform));
      check('C3 预览识别为形态 C（表头同构，不改判据）', r.data.shape === 'waimai_goods', String(r.data.shape));
      check('C4 预览带 cardCheck（菜名匹配体检）', !!r.data.cardCheck,
        r.data.cardCheck ? ('总' + r.data.cardCheck.total + '/缺' + r.data.cardCheck.missing.length) : '无');
      check('C5 预览带 existing 字段（覆盖体检；首次为空）', r.data.existing === null || r.data.existing === undefined,
        JSON.stringify(r.data.existing));
      const groups = (r.data.preview && r.data.preview.groups) || [];
      const names = [];
      groups.forEach((g) => (g.rows || []).forEach((x) => names.push(x.dishKey)));
      check('C6 🔴 合计行被过滤（不出现「合计」这道菜）', names.indexOf('合计') < 0, names.join(','));
      check('C7 两道真菜都在', names.indexOf('耙牛肉') >= 0 && names.indexOf('小面') >= 0, names.join(','));
    }

    // ===== D · 覆盖：先 7 天再整月 =====
    console.log('\n===== D · 覆盖：先导 7 天、再导整月 ⇒ 不翻倍 =====');
    const db2 = makeDb();
    // 第一次：7 天（逐日 9/7~9/13，用简化两行数据代表）
    const b7 = fourColTable([
      ['2026-09-07', '耙牛肉', 30, 300],
      ['2026-09-13', '小面', 60, 300],
    ]);
    const r7pre = await runImport(db2, b7, 'pos');
    // 正式落库（confirm=true 需再走一次，这里直接调 confirm）
    async function runConfirm(d, b64c, platform) {
      const mod = loadImporter(d);
      if (!mod) return { code: 'LOAD_FAIL' };
      const buf = Buffer.from(b64c, 'base64');
      const cs = makeCommonStub(d);
      Module._load = function (req, parent) {
        if (req === 'wx-server-sdk') {
          return {
            init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => d,
            getWXContext: () => ({ openid: 'u_r883' }),
            downloadFile: async () => ({ fileContent: buf }),
          };
        }
        if (req === './common' && parent && parent.filename === FN) return cs;
        return origLoad.apply(this, arguments);
      };
      const saved = require.cache[FN];
      delete require.cache[FN];
      let m2 = null;
      try { m2 = require(FN); } catch (e) { m2 = null; }
      if (saved) require.cache[FN] = m2 || saved;
      Module._load = origLoad;
      if (!m2) return { code: 'LOAD_FAIL' };
      return m2.main({ shop_id: 'shop_r883', fileID: 'cloud://x/sales_bills/shop_r883/a.xlsx', platform, confirm: true });
    }
    const c7 = await runConfirm(db2, b7, 'pos');
    const alive = () => Array.from(db2.store.values()).filter((v) => v.__t === 'sale' && v.is_deleted === false);
    // 注意：内存库里 sale 文档由 set 写入，无 __t 标记 ⇒ 用 platform+biz_date 判
    const aliveSales = () => Array.from(db2.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === false);
    const n7 = aliveSales().length;
    const q7 = aliveSales().reduce((s, v) => s + (Number(v.qty) || 0), 0);
    console.log('  导 7 天后：' + n7 + ' 行 / ' + q7 + ' 份');
    // 第二次：整月（同两菜，日期 9/1 与 9/30）
    const bMonth = fourColTable([
      ['2026-09-01', '耙牛肉', 40, 400],
      ['2026-09-30', '小面', 80, 400],
    ]);
    const cm = await runConfirm(db2, bMonth, 'pos');
    const n2 = aliveSales().length;
    const q2 = aliveSales().reduce((s, v) => s + (Number(v.qty) || 0), 0);
    console.log('  再导整月后：' + n2 + ' 行 / ' + q2 + ' 份');
    check('D1 两次导入都成功', c7 && c7.code === 'SUCCESS' && cm && cm.code === 'SUCCESS',
      (c7 && c7.code) + ' / ' + (cm && cm.code));
    check('D2 🔴 库内不翻倍（覆盖掉 7 天，只剩整月 2 行）', n2 === 2, '实际 ' + n2 + ' 行');
    check('D3 🔴 总份数 = 整月的 120，不是 7天+整月 的 210', q2 === 120, '实际 ' + q2 + ' 份');
    check('D4 旧行是软删（is_deleted=true），不是物理删除',
      Array.from(db2.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === true).length > 0);

    // ===== E · 不同月并存 =====
    console.log('\n===== E · 9 月与 10 月互不覆盖 =====');
    const db3 = makeDb();
    const sep = fourColTable([['2026-09-15', '九月菜', 10, 100]]);
    const oct = fourColTable([['2026-10-15', '十月菜', 20, 200]]);
    await runConfirm(db3, sep, 'pos');
    await runConfirm(db3, oct, 'pos');
    const rows3 = Array.from(db3.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === false);
    const months = Array.from(new Set(rows3.map((v) => String(v.biz_date || '').slice(0, 7))));
    check('E1 九月与十月两份数据并存（互不覆盖）', rows3.length === 2, '实际 ' + rows3.length + ' 行');
    check('E2 月份集合 = {2026-09, 2026-10}', months.sort().join(',') === '2026-09,2026-10', months.join(','));

    // ===== F · 外卖选 taobao =====
    console.log('\n===== F · 外卖选 taobao → 进外卖榜、不进堂食 =====');
    const db4 = makeDb();
    const tk = fourColTable([['2026-09-07', '外卖菜', 30, 300]]);
    const ctk = await runConfirm(db4, tk, 'taobao');
    const rows4 = Array.from(db4.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === false);
    const plat4 = Array.from(new Set(rows4.map((v) => v.platform)));
    check('F1 落库平台是 taobao（不是 pos）', plat4.length === 1 && plat4[0] === 'taobao', plat4.join(','));
    const sp = G.splitSales(rows4.map((v) => ({ platform: v.platform, dish_key: v.dish_key, qty: v.qty, amount: v.amount })));
    check('F2 外卖数据进外卖榜、堂食 0 行', sp.dineIn.length === 0 && sp.takeaway.length === 1,
      '堂食' + sp.dineIn.length + '/外卖' + sp.takeaway.length);

    // ===== G · 菜名匹配体检 =====
    console.log('\n===== G · 菜名匹配体检 =====');
    const db5 = makeDb();
    // 放两张成本卡
    db5.store.set('card1', { __t: 'card', shop_id: 'shop_r883', card_code: 'C1', name: '耙牛肉', version: 1, total_cost: 500, is_deleted: false });
    db5.store.set('card2', { __t: 'card', shop_id: 'shop_r883', card_code: 'C2', name: '小面', version: 1, total_cost: 200, is_deleted: false });
    const b5 = fourColTable([
      ['2026-09-07', '耙牛肉', 30, 300],
      ['2026-09-07', '宫保鸡丁盖饭', 10, 100],
    ]);
    const r5 = await runImport(db5, b5, 'pos');
    if (r5 && r5.code === 'SUCCESS' && r5.data && r5.data.cardCheck) {
      const cc = r5.data.cardCheck;
      check('G1 命中 1 道（耙牛肉有卡）', cc.matched === 1, 'matched=' + cc.matched);
      check('G2 🔴 未命中 1 道，且点名「宫保鸡丁盖饭」',
        cc.missing.length === 1 && cc.missing[0] === '宫保鸡丁盖饭', JSON.stringify(cc.missing));
      check('G3 没卡场景标记 false（有卡时不误报）', cc.noCard === false);
    } else {
      check('G1 命中 1 道（耙牛肉有卡）', false, '预览未返回 cardCheck');
      check('G2 🔴 未命中 1 道，且点名「宫保鸡丁盖饭」', false, '-');
      check('G3 没卡场景标记 false（有卡时不误报）', false, '-');
    }
    // 无卡场景
    const db6 = makeDb();
    const r6 = await runImport(db6, b5, 'pos');
    if (r6 && r6.code === 'SUCCESS' && r6.data && r6.data.cardCheck) {
      check('G4 一张卡都没有 ⇒ noCard=true（前端提示「先建卡」）', r6.data.cardCheck.noCard === true);
    } else {
      check('G4 一张卡都没有 ⇒ noCard=true（前端提示「先建卡」）', false, '无 cardCheck');
    }

    // ===== H · 变异回灌 =====
    console.log('\n===== H · 变异回灌（证明判据有牙）=====');
    const fs = require('fs');
    const svcSrc = fs.readFileSync(SVC, 'utf8');
    const ANCHOR_TOTAL = "    if (isTotalRow(name0)) continue;\n";
    check('H0 合计行过滤锚点存在', svcSrc.indexOf(ANCHOR_TOTAL) >= 0);
    // 抹掉合计行过滤，重跑「带合计行的表」应该多出一道「合计」
    const mutated = svcSrc.replace(ANCHOR_TOTAL, '');
    // ⚠️ 变异体必须写在 service.js **同目录** —— 它 require('./dsi1')、'./cx_dishKey' 等相对依赖，
    //   放到 _probe_tmp 下会解析失败 ⇒ 变异体加载不了，H1 就假绿（这正是本轮差点踩的坑）。
    const tmpSvc = path.join(path.dirname(SVC), '_r883_mutant_service.js');
    fs.writeFileSync(tmpSvc, mutated, 'utf8');
    let mutOk = false;
    let mutErr = '';
    try {
      const MS = require(tmpSvc);
      const p = MS.parseDishSalesC([['日期', '商品名称', '销量', '销售额'],
        ['2026-09-07', '耙牛肉', 30, 300], ['2026-09-07', '合计', 30, 300]], { platform: 'pos' });
      const ks = [];
      p.groups.forEach((g) => g.rows.forEach((x) => ks.push(x.dishKey)));
      mutOk = ks.indexOf('合计') >= 0;
      mutErr = '变异体解析出: ' + ks.join(',');
    } catch (e) { mutOk = false; mutErr = '变异体加载/执行失败: ' + (e && e.message); }
    try { delete require.cache[require.resolve(tmpSvc)]; } catch (e) { /* ignore */ }
    try { fs.unlinkSync(tmpSvc); } catch (e) { /* ignore */ }
    check('H1 🔴 抹掉合计行过滤后，「合计」会变成一道菜（判据有牙）', mutOk === true, mutErr);

    // ================= K · R984：堂食汇总 + 外卖逐日 并存（不互删）· 同类型反复导不翻倍 =================
    console.log('\n===== K · R984：堂食汇总 + 外卖逐日 并存/反复导（不混不丢）=====');
    function xlsxB64(aoa) {
      const ws = XLSX_MAKER.utils.aoa_to_sheet(aoa);
      const wb = XLSX_MAKER.utils.book_new();
      XLSX_MAKER.utils.book_append_sheet(wb, ws, 'Sheet1');
      return XLSX_MAKER.write(wb, { type: 'base64', bookType: 'xlsx' });
    }
    async function runPayload(db, payload) {
      const mod = loadImporter(db);
      if (!mod) return { code: 'LOAD_FAIL' };
      return mod.main(Object.assign({ shop_id: 'shop_r984' }, payload));
    }
    // 美团堂食《菜品销售统计》形态 A 最小真表：R2 参数（含销售方式+日期区间）/ R3 表头 / R5 起数据 / 合计行
    function summaryTable(from, to, items) {
      const aoa = [
        ['菜品销售统计', '', '', '', '', '', '', '', ''],
        ['营业日期：【' + from + ' 至 ' + to + '】', '销售方式：堂食', '', '', '', '', '', '', ''],
        ['菜品名称', '销售数量', '', '销售额(元)', '', '菜品收入(元)', '', '菜品优惠(元)', ''],
        // R4 二级表头（形态 A 固定结构：数据从 R5 起，index 4）
        ['', '', '', '销售额构成', '', '菜品收入构成', '', '菜品优惠构成', ''],
      ];
      items.forEach((it) => aoa.push([it[0], it[1], '', it[2], '', it[2], '', 0, '']));
      aoa.push(['合计', '', '', '', '', '', '', '', '']);
      return xlsxB64(aoa);
    }
    function dailyTable(rows) {
      return xlsxB64([['日期', '商品名称', '销量', '销售额']].concat(rows));
    }
    const aliveOf = (db) => Array.from(db.store.values()).filter((v) => v.platform && v.dish_key !== undefined && v.is_deleted === false);

    const dbK = makeDb();
    const sumB64 = summaryTable('2026-09-07', '2026-09-13', [['耙牛肉', 30, 300], ['小面', 60, 300]]);
    const pk = await runPayload(dbK, { fileBase64: sumB64, platform: 'pos', confirm: false });
    check('K1 堂食汇总表预览：形态 A / kind=summary / 区间 7 天 / periodMissing=false',
      pk && pk.code === 'SUCCESS' && pk.data.shape === 'dish_sales' && pk.data.kind === 'summary'
      && pk.data.periodMissing === false && pk.data.days === 7,
      pk && pk.data ? ('shape=' + pk.data.shape + ' kind=' + pk.data.kind + ' days=' + pk.data.days) : ('code=' + (pk && pk.code)));
    const ck1 = await runPayload(dbK, { fileBase64: sumB64, platform: 'pos', confirm: true });
    check('K2 堂食汇总落库 2 行（kind=summary, granularity=interval, period 9/7~9/13）',
      ck1 && ck1.code === 'SUCCESS' && ck1.data.written === 2
      && aliveOf(dbK).length === 2
      && aliveOf(dbK).every((v) => v.kind === 'summary' && v.granularity === 'interval' && v.period_from === '2026-09-07' && v.period_to === '2026-09-13'),
      JSON.stringify(aliveOf(dbK).map((v) => [v.kind, v.granularity, v.period_from, v.period_to])));

    // 再导外卖/通用逐日表（9/10、9/12、9/13 —— 与堂食汇总的 9/7~9/13 重叠）
    const dailyB64 = dailyTable([
      ['2026-09-10', '耙牛肉', 10, 120],
      ['2026-09-12', '耙牛肉', 12, 144],
      ['2026-09-13', '小面', 20, 100],
    ]);
    const pd = await runPayload(dbK, { fileBase64: dailyB64, platform: 'pos', confirm: false });
    check('K3 逐日表预览：不删堂食汇总 —— existing.rows=0 且 otherRows=2（同类才替换）',
      pd && pd.code === 'SUCCESS' && pd.data.kind === 'daily' && pd.data.periodMissing === false
      && pd.data.existing && Number(pd.data.existing.rows) === 0 && Number(pd.data.existing.otherRows) === 2,
      pd && pd.data ? JSON.stringify(pd.data.existing) : ('code=' + (pd && pd.code)));
    const cd1 = await runPayload(dbK, { fileBase64: dailyB64, platform: 'pos', confirm: true });
    const alive1 = aliveOf(dbK);
    check('K4 导完外卖逐日：库里 5 行（堂食汇总 2 + 逐日 3，汇总没被误删）',
      cd1 && cd1.code === 'SUCCESS' && cd1.data.written === 3 && alive1.length === 5
      && alive1.filter((v) => v.kind === 'summary').length === 2 && alive1.filter((v) => v.kind === 'daily').length === 3,
      'alive=' + alive1.length + ' kinds=' + JSON.stringify(alive1.map((v) => v.kind)));
    const qtyAfter1 = alive1.reduce((s2, v) => s2 + (Number(v.qty) || 0), 0);
    check('K4b 份数合计 = 堂食汇总 90 + 逐日 42 = 132（同一池子一起算）', qtyAfter1 === 132, 'qty=' + qtyAfter1);

    // 同一张逐日表再导一次：只替换 daily，不累加、不碰 summary
    const cd2 = await runPayload(dbK, { fileBase64: dailyB64, platform: 'pos', confirm: true });
    const alive2 = aliveOf(dbK);
    const qtyAfter2 = alive2.reduce((s2, v) => s2 + (Number(v.qty) || 0), 0);
    check('K5 同一张逐日表重导：库内仍 5 行（summary2+daily3）、份数仍 132（不翻倍）',
      cd2 && cd2.code === 'SUCCESS' && alive2.length === 5
      && alive2.filter((v) => v.kind === 'daily').length === 3
      && alive2.filter((v) => v.kind === 'summary').length === 2
      && qtyAfter2 === 132,
      'alive=' + alive2.length + ' qty=' + qtyAfter2);

    // 换一张不同的逐日表（只导 9/12、9/13 两天）：overlap 的 daily 旧行被替换，summary 不动，9/10 旧 daily 被清
    const dailyB64b = dailyTable([
      ['2026-09-12', '耙牛肉', 15, 180],
      ['2026-09-13', '小面', 25, 125],
    ]);
    const cd3 = await runPayload(dbK, { fileBase64: dailyB64b, platform: 'pos', confirm: true });
    const alive3 = aliveOf(dbK);
    const dailyAlive3 = alive3.filter((v) => v.kind === 'daily');
    check('K6 换第二张逐日表（9/12~9/13）：重叠两天被替换（9/12 份数 12→15）、9/10 旧行保留、summary 2 行仍在',
      cd3 && cd3.code === 'SUCCESS' && alive3.length === 5 && dailyAlive3.length === 3
      && alive3.filter((v) => v.kind === 'summary').length === 2
      && dailyAlive3.filter((v) => v.biz_date === '2026-09-12').every((v) => Number(v.qty) === 15)
      && dailyAlive3.map((v) => v.biz_date).sort().join(',') === '2026-09-10,2026-09-12,2026-09-13',
      'alive=' + alive3.length + ' daily=' + JSON.stringify(dailyAlive3.map((v) => [v.biz_date, v.qty])));

    // ================= L · 部分重叠：整段替换更宽的旧数据要如实报 partial =================
    console.log('\n===== L · R984：部分重叠（旧范围更宽）可被预览发现 =====');
    const dbL = makeDb();
    const sepMonth = summaryTable('2026-09-01', '2026-09-30', [['耙牛肉', 100, 1000], ['小面', 200, 1000]]);
    await runPayload(dbL, { fileBase64: sepMonth, platform: 'pos', confirm: true });
    const sepHalf = summaryTable('2026-09-15', '2026-09-30', [['耙牛肉', 60, 600]]);
    const pL = await runPayload(dbL, { fileBase64: sepHalf, platform: 'pos', confirm: false });
    check('L1 旧 9/1~9/30、新 9/15~9/30 ⇒ existing.partial=true（导入会整段替换、丢范围外天数）',
      pL && pL.code === 'SUCCESS' && pL.data.existing && pL.data.existing.partial === true
      && pL.data.existing.from === '2026-09-01' && pL.data.existing.to === '2026-09-30',
      pL && pL.data ? JSON.stringify(pL.data.existing) : '-');
    // 反向：旧 7 天 ⊂ 新整月 ⇒ partial=false（整段替换是升级、不丢数据）
    const dbL2 = makeDb();
    await runPayload(dbL2, { fileBase64: summaryTable('2026-09-07', '2026-09-13', [['耙牛肉', 30, 300]]), platform: 'pos', confirm: true });
    const pL2 = await runPayload(dbL2, { fileBase64: summaryTable('2026-09-01', '2026-09-30', [['耙牛肉', 120, 1200]]), platform: 'pos', confirm: false });
    check('L2 旧 7 天 ⊂ 新整月 ⇒ partial=false（只提示替换，不报丢数据）',
      pL2 && pL2.code === 'SUCCESS' && pL2.data.existing && pL2.data.existing.partial === false
      && pL2.data.existing.rows === 1, pL2 && pL2.data ? JSON.stringify(pL2.data.existing) : '-');

    // ================= M · 无日期表：手选时段（不猜不拒收）+ 列名别名 =================
    console.log('\n===== M · R984：无日期表 → 手选时段；别名 品项名称/销售数量/销售金额 =====');
    const dbM = makeDb();
    const noDateB64 = xlsxB64([
      ['品项名称', '销售数量', '销售金额'],
      ['宫保鸡丁', 20, 400],
      ['鱼香肉丝', 15, 300],
    ]);
    const pm0 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: false });
    check('M1 无日期表仍能识别（别名命中）：periodMissing=true，行数 2，days=0 不瞎猜',
      pm0 && pm0.code === 'SUCCESS' && pm0.data.periodMissing === true
      && pm0.data.preview && pm0.data.preview.totals && pm0.data.preview.totals.qty === 35
      && pm0.data.days === 0,
      pm0 && pm0.data ? JSON.stringify({ pm: pm0.data.periodMissing, days: pm0.data.days, totals: pm0.data.preview && pm0.data.preview.totals }) : ('code=' + (pm0 && pm0.code) + ' ' + (pm0 && pm0.msg)));
    const cm0 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: true });
    check('M2 没手选时段直接确认 ⇒ 明确拦住（fail，不落库）',
      cm0 && cm0.code !== 'SUCCESS' && /选一下|没有日期/.test(String(cm0.msg || '')) && aliveOf(dbM).length === 0,
      'code=' + (cm0 && cm0.code) + ' msg=' + (cm0 && cm0.msg));
    const pm1 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: false, manualFrom: '2026-09-01', manualTo: '2026-09-30' });
    check('M3 带手选时段重预览：manualApplied=true，days=30，period 9/1~9/30，无旧数据 existing=null',
      pm1 && pm1.code === 'SUCCESS' && pm1.data.manualApplied === true && pm1.data.days === 30
      && pm1.data.preview && pm1.data.preview.periodFrom === '2026-09-01' && pm1.data.preview.periodTo === '2026-09-30'
      && !pm1.data.existing,
      pm1 && pm1.data ? JSON.stringify({ ma: pm1.data.manualApplied, days: pm1.data.days, ex: pm1.data.existing }) : '-');
    const cm1 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: true, manualFrom: '2026-09-01', manualTo: '2026-09-30' });
    const aliveM = aliveOf(dbM);
    check('M4 手选时段确认落库：2 行、kind=summary、interval、period 9/1~9/30、biz_date=9/30',
      cm1 && cm1.code === 'SUCCESS' && cm1.data.written === 2 && aliveM.length === 2
      && aliveM.every((v) => v.kind === 'summary' && v.granularity === 'interval' && v.period_from === '2026-09-01' && v.period_to === '2026-09-30' && v.biz_date === '2026-09-30'),
      JSON.stringify(aliveM.map((v) => [v.kind, v.granularity, v.period_from, v.period_to, v.biz_date])));
    // 同表再导一次（同手选时段）⇒ 覆盖不翻倍
    await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: true, manualFrom: '2026-09-01', manualTo: '2026-09-30' });
    check('M5 无日期表重导（同手选时段）⇒ 仍 2 行，不翻倍', aliveOf(dbM).length === 2, 'alive=' + aliveOf(dbM).length);
    // 手选与堂食汇总同期的无日期表（kind=summary）⇒ 覆盖同类型
    const pM6 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: false, manualFrom: '2026-09-01', manualTo: '2026-09-30' });
    check('M6 手选时段重预览能看见同类旧数据（existing.rows=2）', pM6 && pM6.data && pM6.data.existing && pM6.data.existing.rows === 2,
      pM6 && pM6.data ? JSON.stringify(pM6.data.existing) : '-');
    // 非法手选：起晚于止 ⇒ validate 拒绝（fail）
    const pM7 = await runPayload(dbM, { fileBase64: noDateB64, platform: 'pos', confirm: false, manualFrom: '2026-09-30', manualTo: '2026-09-01' });
    check('M7 手选时段起晚于止 ⇒ 校验拒绝', pM7 && pM7.code !== 'SUCCESS' && /开始日期不能晚于结束日期/.test(String(pM7.msg || '')),
      'code=' + (pM7 && pM7.code) + ' msg=' + (pM7 && pM7.msg));

    // ================= N · 无日期 + 逐日表：手选单日 vs 多日 kind 判定 =================
    console.log('\n===== N · R984：无日期表手选单日 ⇒ daily；跨多日 ⇒ summary =====');
    const dbN = makeDb();
    const n1 = await runPayload(dbN, { fileBase64: noDateB64, platform: 'pos', confirm: true, manualFrom: '2026-09-15', manualTo: '2026-09-15' });
    check('N1 手选同一天 ⇒ daily（granularity=daily，period=当天）',
      n1 && n1.code === 'SUCCESS' && aliveOf(dbN).length === 2
      && aliveOf(dbN).every((v) => v.kind === 'daily' && v.granularity === 'daily' && v.period_from === '2026-09-15' && v.period_to === '2026-09-15'),
      JSON.stringify(aliveOf(dbN).map((v) => [v.kind, v.granularity, v.period_from, v.period_to])));

    // ================= O · R985：265 行美团汇总表串行写导致 20s 云函数超时 → 限流并发 =================
    console.log('\n===== O · R985：大表写/删并发（避免 20s 超时）=====');
    const idxSrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/index.js'), 'utf8');
    check('O1 云端 16 路限流并发池 poolMap 覆盖 A/C/DSI1 三处写循环与两处软删循环',
      /async function poolMap\(items, limit, worker\)/.test(idxSrc)
      && (idxSrc.match(/await poolMap\(/g) || []).length >= 5
      && !/for \(let seq = 0; seq < parsed\.rows\.length; seq\+\+\)/.test(idxSrc)
      && !/for \(let seq = 0; seq < g\.rows\.length; seq\+\+\)/.test(idxSrc),
      'poolMap calls=' + (idxSrc.match(/await poolMap\(/g) || []).length);
    // 实跑：265 行形态 A + 每次写库 40ms 延迟，串行需 10.6s+，并发 16 路应 ~1s 完成
    const items265 = [];
    for (let i = 0; i < 265; i++) items265.push(['菜品' + i, 1, 10]);
    const bigB64 = summaryTable('2026-09-07', '2026-09-13', items265);
    const dbO = makeDb();
    let peakO = 0, curO = 0;
    // 注入延迟与并发观测（包装 collection().doc().set）
    const realCollection = dbO.collection;
    dbO.collection = function () {
      const c = realCollection.call(this);
      return Object.assign({}, c, {
        doc: (id) => {
          const d = c.doc(id);
          return Object.assign({}, d, {
            set: async (arg) => {
              curO++; peakO = Math.max(peakO, curO);
              await new Promise((r) => setTimeout(r, 40));
              try { return await d.set(arg); } finally { curO--; }
            },
          });
        },
      });
    };
    const t0O = Date.now();
    const rO = await runPayload(dbO, { fileBase64: bigB64, platform: 'pos', confirm: true });
    const costO = Date.now() - t0O;
    check('O2 265 行真实汇总表 + 每行 40ms 写延迟：峰值并发 ≥4、总耗时 <8s（串行需 >10s）',
      rO && rO.code === 'SUCCESS' && rO.data.written === 265 && peakO >= 4 && costO < 8000,
      'written=' + (rO && rO.data && rO.data.written) + ' peak=' + peakO + ' cost=' + costO + 'ms');

    console.log('\n===== R883 导入/覆盖 全链路守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
    process.exit(failN ? 1 : 0);
  }

  main().catch((e) => {
    console.error('异步异常：' + (e && e.stack || e));
    process.exit(1);
  });
})();
