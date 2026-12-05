// R894b 桩：同一份销量表重复导入（李老师：「导入一次数据，再导入一次」）
// 原样复用 check_import_takeaway_roundtrip.js 的内存库 + common 桩，真跑 importSalesBill.main。
// 判据：同表重导 N 次 ⇒ 库内行数/份数恒等于最后一次（幂等，不翻倍）；换更大区间 ⇒ 覆盖不叠加。
const path = require('path');
const Module = require('module');
const ROOT = path.resolve(__dirname, '../../..');
const FN = path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'index.js');

let pass = 0, failN = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); } else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); } };

const XLSX = (() => {
  const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
  for (const p of [path.join(ROOT, 'node_modules', 'xlsx'), path.join(WS, 'xlsx')]) {
    try { const m = require(p); if (m && m.utils && m.utils.book_new) return m; } catch (e) { /* next */ }
  }
  return null;
})();
const _origLoadTop = Module._load;
Module._load = function (req) { if (req === 'xlsx' && XLSX) return XLSX; return _origLoadTop.apply(this, arguments); };

function makeDb() {
  const store = new Map();
  const coll = {
    doc: (id) => ({
      set: async ({ data }) => { store.set(id, Object.assign({ _id: id }, data)); return { stats: { created: 1 } }; },
      update: async ({ data }) => { const cur = store.get(id) || { _id: id }; store.set(id, Object.assign({}, cur, data)); return { stats: { updated: 1 } }; },
      get: async () => ({ data: store.get(id) || null }),
    }),
    where: (cond) => {
      let lim = 1000;
      const api = {
        field: () => api,
        limit: (n) => { lim = n; return api; },
        get: async () => {
          const out = [];
          for (const v of store.values()) {
            let ok = true;
            for (const k of Object.keys(cond)) {
              const want = cond[k];
              if (want && typeof want === 'object' && want.$in) {
                if ((want.$in || []).indexOf(v[k]) < 0) { ok = false; break; }
              } else if (v[k] !== want) { ok = false; break; }
            }
            if (ok) out.push(v);
            if (out.length >= lim) break;
          }
          return { data: out };
        },
      };
      return api;
    },
    add: async ({ data }) => { const id = 'auto_' + Math.random().toString(36).slice(2); store.set(id, Object.assign({ _id: id }, data)); return { _id: id }; },
  };
  return { store, collection: () => coll, command: { in: (arr) => ({ $in: arr }) } };
}

function makeCommonStub(db) {
  return {
    rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
    resolveAuth: async () => ({ user: { id: 'u_r894' } }),
    assertShopOwner: async () => ({}),
    ERROR_CODES: { INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND', FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR', FORBIDDEN: 'FORBIDDEN' },
    ok: (d) => ({ code: 'SUCCESS', data: d }),
    fail: (code, msg) => ({ code, msg: msg || code }),
    dataAdapter: {
      makeAdapter: () => ({
        listAll: async (name, where) => {
          const out = [];
          for (const v of db.store.values()) {
            if (name === 'shop_cost_card') { if (v.__t !== 'card') continue; }
            else if (name === 'external_sales_daily') { if (v.__t !== 'sale') continue; }
            else continue;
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
    utilTime: { nowUtc: () => '2026-12-05T00:00:00.000Z' },
    dishKey: { normalizeDishName: (n) => (n == null ? '' : String(n).trim().normalize('NFKC')) },
    idempotency: { findPriorResult: async () => null, shopKey: (s, c) => s + '|' + c },
    audit: { writeAudit: async () => {} },
    toMonth: (d) => String(d || '').slice(0, 7),
    hasFeature: async () => true,
  };
}

function fourColTable(rows) {
  const aoa = [['日期', '商品名称', '销量', '销售额']].concat(rows);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
}

let ERR = '';
async function runConfirm(db, b64, platform) {
  const buf = Buffer.from(b64, 'base64');
  const cs = makeCommonStub(db);
  Module._load = function (req, parent) {
    if (req === 'wx-server-sdk') {
      return { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => db, getWXContext: () => ({ openid: 'u_r894' }), downloadFile: async () => ({ fileContent: buf }) };
    }
    if (req === './common' && parent && parent.filename === FN) return cs;
    if (req === 'xlsx' && XLSX) return XLSX;
    return _origLoadTop.apply(this, arguments);
  };
  const saved = require.cache[FN];
  delete require.cache[FN];
  let m = null;
  try { m = require(FN); } catch (e) { m = null; ERR = String(e && e.message).slice(0,300); }
  if (saved) require.cache[FN] = m || saved;
  Module._load = _origLoadTop;
  if (!m) return { code: 'LOAD_FAIL', err: ERR };
  
  if (!m.main) return { code:'NO_MAIN', exports:Object.keys(m||{}).join(',') };
  return m.main({ shop_id: 'shop_r894', fileID: 'cloud://x/sales_bills/shop_r894/a.xlsx', platform, confirm: true });
}

const alive = (db) => Array.from(db.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === false);
const softDeleted = (db) => Array.from(db.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === true);
const qtyOf = (rows) => rows.reduce((s, v) => s + (Number(v.qty) || 0), 0);

(async () => {
  if (!XLSX) { console.log('❌ xlsx 不可用，探针不静默降级'); process.exit(1); }

  console.log('\n===== G 同一份表原样重导 3 次（幂等，不翻倍）=====');
  const db = makeDb();
  const tbl = fourColTable([['2026-09-07', '耙牛肉', 30, 300], ['2026-09-08', '小面', 60, 300]]);
  const r1 = await runConfirm(db, tbl, 'pos');
  const n1 = alive(db).length, q1 = qtyOf(alive(db));
  const r2 = await runConfirm(db, tbl, 'pos');
  const n2 = alive(db).length, q2 = qtyOf(alive(db));
  const r3 = await runConfirm(db, tbl, 'pos');
  const n3 = alive(db).length, q3 = qtyOf(alive(db));
  console.log('  第1次：' + n1 + ' 行 / ' + q1 + ' 份');
  console.log('  第2次：' + n2 + ' 行 / ' + q2 + ' 份');
  console.log('  第3次：' + n3 + ' 行 / ' + q3 + ' 份');
  check('G1 三次导入都成功', [r1, r2, r3].every((r) => r && r.code === 'SUCCESS'), [r1 && r1.code, r2 && r2.code, r3 && r3.code].join('/'));
  check('G2 🔴 同表重导不翻倍（行数恒 2）', n1 === 2 && n2 === 2 && n3 === 2, n1 + '/' + n2 + '/' + n3);
  check('G3 🔴 同表重导不翻倍（份数恒 90）', q1 === 90 && q2 === 90 && q3 === 90, q1 + '/' + q2 + '/' + q3);

  console.log('\n===== H 换成更大区间重导（覆盖，不叠加）=====');
  const month = fourColTable([['2026-09-01', '耙牛肉', 40, 400], ['2026-09-30', '小面', 80, 400]]);
  const r4 = await runConfirm(db, month, 'pos');
  const n4 = alive(db).length, q4 = qtyOf(alive(db));
  console.log('  再导整月：' + n4 + ' 行 / ' + q4 + ' 份');
  check('H1 整月导入成功', r4 && r4.code === 'SUCCESS', r4 && r4.code);
  check('H2 🔴 覆盖后只剩整月 2 行（7 天被软删）', n4 === 2, '实际 ' + n4);
  check('H3 🔴 总份数 = 120 而非 90+120=210', q4 === 120, '实际 ' + q4);
  check('H4 旧行软删留痕（is_deleted=true 存在）', softDeleted(db).length > 0, '软删 ' + softDeleted(db).length + ' 行');

  console.log('\n===== I 覆盖语义：重叠日期才覆盖，不重叠日期保留 =====');
  // 上一组 H 已证「7天→整月」整段覆盖（9/1~9/30 与 9/7~9/8 重叠 ⇒ 旧的被软删）。
  // 本组测反向 + 边界：整月表当前是 9/1、9/30（不重叠），再导 9/7、9/8 ⇒ **应当共存 4 行**，
  //   因为它们是不同日期的真实数据，删掉才是丢数据。
  const r5 = await runConfirm(db, tbl, 'pos');
  const n5 = alive(db).length, q5 = qtyOf(alive(db));
  console.log('  再导 9/7~9/8（与库内 9/1、9/30 不重叠）：' + n5 + ' 行 / ' + q5 + ' 份');
  check('I1 回导成功', r5 && r5.code === 'SUCCESS', r5 && r5.code);
  check('I2 🔴 不重叠日期共存（9/1、9/30、9/7、9/8 共 4 行，不误删）', n5 === 4, '实际 ' + n5);
  check('I3 🔴 总份数 = 40+80+30+60 = 210（不重复计也不丢）', q5 === 210, '实际 ' + q5);

  // 关键：同日期重导不同数值 ⇒ 必须覆盖，不能两份并存
  const sameDay = fourColTable([['2026-09-07', '耙牛肉', 99, 990], ['2026-09-08', '小面', 111, 1110]]);
  const r6 = await runConfirm(db, sameDay, 'pos');
  const n6 = alive(db).length, q6 = qtyOf(alive(db));
  const d7 = Array.from(db.store.values()).filter((v) => v.platform && v.dish_key && v.is_deleted === false && v.biz_date === '2026-09-07');
  console.log('  同日期(9/7、9/8)导新数值后：' + n6 + ' 行 / ' + q6 + ' 份；9/7 存活行数=' + d7.length);
  check('I4 同日重导成功', r6 && r6.code === 'SUCCESS', r6 && r6.code);
  check('I5 🔴 同日不并存（9/7 只剩 1 行，旧的被软删）', d7.length === 1, '实际 ' + d7.length);
  check('I6 🔴 同日取新值（9/7 的 qty=99，不是 30/40）', d7.length === 1 && Number(d7[0].qty) === 99, 'qty=' + (d7[0] && d7[0].qty));
  check('I7 🔴 总数= 9/1的40 + 9/30的80 + 9/7的99 + 9/8的111 = 330', q6 === 330, '实际 ' + q6);

  console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
  process.exit(failN === 0 ? 0 : 1);
})().catch((e) => { console.error('桩异常:', e); process.exit(1); });
