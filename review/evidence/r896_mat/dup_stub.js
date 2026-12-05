// R896 桩：原料批量「导两次」是否会重复建档（李老师问：再次/多次导入有没有影响）
// 真跑生产 saveMaterial.main（内存库），验证幂等键是否跨批次唯一
const path = require('path');
const Module = require('module');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../../..');
const FN = path.join(ROOT, 'cloudfunctions', 'saveMaterial', 'index.js');
const batch = require(path.join(ROOT, 'utils', 'materialBatch.js'));

let pass = 0, failN = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); } else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); } };

let seqGlobal = 0;
const IDEM = new Map();   // 模块级：模拟真实幂等表（跨调用共享）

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
        field: () => api, limit: (n) => { lim = n; return api; },
        get: async () => {
          const out = [];
          for (const v of store.values()) {
            let ok = true;
            for (const k of Object.keys(cond)) {
              const w = cond[k];
              if (w && typeof w === 'object' && w.$in) { if ((w.$in || []).indexOf(v[k]) < 0) { ok = false; break; } }
              else if (v[k] !== w) { ok = false; break; }
            }
            if (ok) out.push(v);
            if (out.length >= lim) break;
          }
          return { data: out };
        },
      };
      return api;
    },
    add: async ({ data }) => { const id = 'auto_' + (++seqGlobal); store.set(id, Object.assign({ _id: id }, data)); return { _id: id }; },
  };
  return { store, collection: () => coll, command: { in: (a) => ({ $in: a }) } };
}

function makeCommon(db) {
  const idem = IDEM;
  return {
    rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
    resolveAuth: async () => ({ user: { id: 'u_r896' } }),
    assertShopOwner: async () => ({}),
    ERROR_CODES: { INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND', FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR', FORBIDDEN: 'FORBIDDEN' },
    ok: (d) => ({ code: 'SUCCESS', data: d }),
    fail: (c, m) => ({ code: c, msg: m || c }),
    dataAdapter: {
      makeAdapter: () => ({
        get: async () => null,
        insert: async (name, doc) => { const id = doc._id || doc.id || ('ins_' + (++seqGlobal)); db.store.set(id, Object.assign({ _id: id }, doc)); return { _id: id }; },
        update: async () => ({}),
        softDelete: async () => ({}),
        listAll: async () => ({ data: [] }),
      }),
    },
    utilTime: { nowUtc: () => '2026-12-05T00:00:00.000Z' },
    genId: (p) => p + (++seqGlobal),
    idempotency: {
      findPriorResult: async (db2, shopId, key) => (key ? (idem.get(shopId + '|' + key) || null) : null),
      shopKey: (s, k) => s + '|' + k,
    },
    // 真实实现：幂等登记写 audit（含 idempotency_key + after_data），findPriorResult 再查回。
    audit: { writeAudit: async (db2, rec) => { if (rec && rec.idempotency_key) idem.set(rec.idempotency_key, rec.after_data || null); } },
  };
}

const origLoad = Module._load;
function callSave(db, material, clientRequestId) {
  const cs = makeCommon(db);
  Module._load = function (req, parent) {
    if (req === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => db, getWXContext: () => ({ openid: 'u_r896' }) };
    if (req === './common' && parent && parent.filename === FN) return cs;
    return origLoad.apply(this, arguments);
  };
  delete require.cache[FN];
  let m = null;
  try { m = require(FN); } catch (e) { m = null; console.log('   [require err]', String(e && e.message).slice(0, 160)); }
  Module._load = origLoad;
  if (!m) return Promise.resolve({ code: 'LOAD_FAIL' });
  return m.main({ shop_id: 'shop_r896', material, client_request_id: clientRequestId });
}

function countMats(db, name) {
  let n = 0;
  for (const v of db.store.values()) if (v && v.name === name && !v.is_deleted) n++;
  return n;
}

(async () => {
  console.log('\n===== A 同一份表导三次（页面每次点导入都换幂等键）=====');
  const db = makeDb();
  const parsed = batch.parsePaste('巴沙鱼\t箱装\t件\t195\t24000\t95', '斤', '');
  const mat = parsed.rows[0].row;
  console.log('  解析出: name=' + mat.name + ' unit=' + mat.purchase_unit + ' conv=' + mat.convert_factor);

  // 🔴 R896 修复后：页面用**内容指纹**当幂等键（不再是 Date.now）——这里按真实实现模拟
  const fp = batch.materialFingerprint(mat);
  console.log('  内容指纹 = ' + fp);
  const r1 = await callSave(db, mat, 'matb_' + fp);
  const n1 = countMats(db, '巴沙鱼');
  const r2 = await callSave(db, mat, 'matb_' + fp);
  const n2 = countMats(db, '巴沙鱼');
  const r3 = await callSave(db, mat, 'matb_' + fp);
  const n3 = countMats(db, '巴沙鱼');
  console.log('  三次导入后同名原料条数: ' + n1 + ' / ' + n2 + ' / ' + n3);
  check('A1 三次导入都成功', [r1, r2, r3].every((r) => r && r.code === 'SUCCESS'), [r1 && r1.code, r2 && r2.code, r3 && r3.code].join('/'));
  check('A2 🔴 同表导两次不重复建档', n2 === 1, '库内 ' + n2 + ' 条');
  check('A3 🔴 三次后仍 1 条', n3 === 1, '库内 ' + n3 + ' 条');

  console.log('\n===== B 同一幂等键重放 =====');
  const db2 = makeDb();
  await callSave(db2, mat, 'same_key');
  await callSave(db2, mat, 'same_key');
  const nb = countMats(db2, '巴沙鱼');
  console.log('  同键两次: 库内 ' + nb + ' 条');
  check('B1 同幂等键重放不重复', nb === 1, '库内 ' + nb + ' 条');

  console.log('\n===== C 页面幂等键生成方式（静态核对）=====');
  const pageSrc = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'material', 'batch.js'), 'utf8');
  check('C1 幂等键含 Date.now()（每次点导入都变 ⇒ 跨批次不幂等）',
    /client_request_id: 'matb_'/.test(pageSrc) && /stamp/.test(pageSrc),
    (pageSrc.match(/client_request_id: 'matb_'[^,]*/) || [''])[0]);

  console.log('\n===== D 批内同名行（同一份表里出现两次）=====');
  const db3 = makeDb();
  const dup2 = batch.parsePaste('龙利鱼\t箱装\t件\t180\t20000\t95\n龙利鱼\t箱装\t件\t180\t20000\t95', '斤', '');
  console.log('  批内解析行数=' + dup2.rows.length);
  for (const r of dup2.rows) await callSave(db3, r.row, 'matb_' + r.fingerprint);
  const nd = countMats(db3, '龙利鱼');
  console.log('  批内两行同名导完: 库内 ' + nd + ' 条');
  check('D1 批内两行内容完全相同 ⇒ 指纹相同 ⇒ 幂等只建 1 条', nd === 1, '库内 ' + nd + ' 条');

  console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
  process.exit(failN === 0 ? 0 : 1);
})().catch((e) => { console.error('桩异常:', e && e.stack ? e.stack.slice(0, 400) : e); process.exit(1); });
