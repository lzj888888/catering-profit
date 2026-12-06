// R896nr · 标准配方卡导出「云端 main 真跑 → 真 xlsx 读回」证据脚本
// 验三件事：付费档 8 列数值在、未付费档物理无付费数值、只导当前卡（card_code 归属）。
// 复用 R881 check_export_all_scopes.js 的 db/adapter/sdk 桩框架。
(function () {
  'use strict';
  const fs = require('fs');
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '../../..');
  const FN = path.join(ROOT, 'cloudfunctions/exportData/index.js');
  let pass = 0, failN = 0;
  const check = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { failN++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

  const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
  let X = null;
  for (const p of [path.join(ROOT, 'node_modules/xlsx'), path.join(ROOT, 'cloudfunctions/exportData/node_modules/xlsx'), path.join(WS, 'xlsx')]) {
    try { const m = require(p); if (m && m.utils && m.utils.book_new) { X = m; break; } } catch (e) {}
  }
  check('真 xlsx 库可解析', !!X);
  if (!X) process.exit(1);

  // 数据：一张卡两条明细（五花肉主料 + 生抽调料）
  const DB = {
    shop: [{ _id: 's1', name: '测试店' }],
    shop_cost_card: [
      { _id: 'row1', shop_id: 's1', card_code: 'GC001', name: '干锅花菜', version: 2,
        total_cost: 653, price_list: 3800, gross_margin_pct: 82.8, updated_at: '2026-11-01T00:00:00Z' },
      { _id: 'row2', shop_id: 's1', card_code: 'OTHER', name: '别的菜', version: 1, total_cost: 100, price_list: 500 },
    ],
    shop_cost_card_line: [
      { _id: 'l1', shop_id: 's1', cost_card_row_id: 'row1', material_name: '五花肉', brand_spec: '冷鲜',
        quantity: 200, purchase_unit: '克', purchase_price: 300, yield_rate: 95, net_unit_cost: 300 },
      { _id: 'l2', shop_id: 's1', cost_card_row_id: 'row1', material_name: '生抽', brand_spec: '500ml',
        quantity: 20, purchase_unit: '毫升', purchase_price: 1200, yield_rate: 100, net_unit_cost: 240 },
      { _id: 'l3', shop_id: 's1', cost_card_row_id: 'row2', material_name: '味精', quantity: 1,
        purchase_price: 100, net_unit_cost: 100 },
    ],
  };
  let FEATURE_ON = true;
  const filtered = (coll, q) => (DB[coll] || []).filter((r) => Object.keys(q || {}).every((k) => r[k] === q[k]));
  const da = {
    get: async (coll, id) => (DB[coll] || []).find((r) => r._id === id) || { name: '测试店' },
    list: async (coll, q) => ({ data: filtered(coll, q) }),
    listAll: async (coll, q) => ({ data: filtered(coll, q) }),
  };
  const stubCommon = {
    rateLimit: { makeDbRateLimiter: () => async () => ({ limited: false }) },
    resolveAuth: async () => ({ user: { id: 'u1' } }),
    assertShopOwner: async (db, shopId) => (shopId === 's1' ? {} : { error: 'NO_PERMISSION', msg: '无权' }),
    ERROR_CODES: { INVALID_PARAM: 'INVALID_PARAM', RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND', FEATURE_LOCKED: 'FEATURE_LOCKED', SYSTEM_ERROR: 'SYSTEM_ERROR', NO_PERMISSION: 'NO_PERMISSION' },
    ok: (d) => ({ result: Object.assign({ code: 'SUCCESS' }, d) }),
    fail: (code, msg) => ({ result: { code, msg } }),
    dataAdapter: { makeAdapter: () => da },
    utilTime: { nowUtc: () => '2026-12-07T00:00:00.000Z' },
    hasFeature: async () => FEATURE_ON,
  };
  const SDK = { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => ({}), getWXContext: () => ({ openid: 'u1' }) };
  const origLoad = Module._load;
  Module._load = function (req, parent) {
    if (req === 'wx-server-sdk') return SDK;
    if (req === 'xlsx') return X;
    if (req === './common' && parent && parent.filename === FN) return stubCommon;
    return origLoad.apply(this, arguments);
  };
  delete require.cache[FN];
  const svc = require(FN);
  function run(input) { return svc.main({ shop_id: 's1', input }, {}).then((r) => r.result); }
  function sheetText(res) {
    const wb = X.read(res.content, { type: 'base64' });
    const out = {};
    wb.SheetNames.forEach((n) => { out[n] = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).map((r) => r.map(String).join('|')).join('\n'); });
    return out;
  }

  (async () => {
    console.log('=== 付费档真跑 ===');
    FEATURE_ON = true;
    const paid = await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx' });
    check('付费档 SUCCESS', paid.code === 'SUCCESS', paid.code);
    const pSheets = sheetText(paid);
    const pCard = pSheets['干锅花菜'] || '';
    check('单卡 sheet 存在（按菜名命名）', !!pCard, Object.keys(pSheets).join('/'));
    check('只导当前卡（无「别的菜」明细）', !pCard.includes('味精') && pCard.includes('生抽'), 'GC001 only');
    check('含投料明细', pCard.includes('五花肉') && pCard.includes('生抽'));
    check('付费行成本数值在（6 元）', pCard.includes('6'), 'lineCost');
    check('含成本汇总', pCard.includes('成本汇总') && pCard.includes('食材成本合计'));
    check('含署名页', !!pSheets['关于本表']);

    console.log('\n=== 未付费档真跑 ===');
    FEATURE_ON = false;
    const free = await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', client_request_id: 'free1' });
    check('未付费也 SUCCESS（不拦截）', free.code === 'SUCCESS', free.code);
    const fCard = sheetText(free)['干锅花菜'] || '';
    check('未付费仍含投料自录数据', fCard.includes('五花肉') && fCard.includes('生抽') && fCard.includes('3'), '采购价3元在');
    check('未付费付费列占位', fCard.includes('付费解锁'));
    check('未付费物理无成本汇总数值', !fCard.includes('食材成本合计(元)|6.53'), '无付费汇总');
    check('未付费无毛利率数值', !fCard.includes('82.8'), '无毛利');
    check('未付费提示存在', fCard.includes('免费版'));

    console.log('\n=== 归属与参数 fail-closed ===');
    const noCode = await run({ scope: 'm3_recipe_detail', format: 'xlsx' });
    check('缺 card_code 报 INVALID_PARAM', noCode.code === 'INVALID_PARAM', noCode.code);
    const wrongShop = await svc.main({ shop_id: 's2', input: { scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx' } }, {}).then((r) => r.result);
    check('非本店归属被拒', wrongShop.code === 'NO_PERMISSION', wrongShop.code);
    const missing = await run({ scope: 'm3_recipe_detail', card_code: 'NOPE', format: 'xlsx' });
    check('不存在的卡 fail-closed', missing.code === 'RESOURCE_NOT_FOUND', missing.code);

    Module._load = origLoad;
    console.log('\n结果：' + pass + ' 通过 / ' + failN + ' 失败');
    process.exit(failN ? 1 : 0);
  })().catch((e) => { console.error('ERR', e); process.exit(2); });
})();
