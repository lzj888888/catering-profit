// R896ns · 克数表导出「云端 main 真跑 → 真 xlsx 读回」证据脚本
// 验四件事：
//   ① gram 模板产出**零价格**（不许出现采购单价/净料单价/行成本/毛利率字样与数值）
//   ② 口径标注（单份=每份用量 / 整锅=整锅投料量（一锅出 N 份））—— 防厨房投错料
//   ③ 单位按族（克/毫升/个），不得把「鸡蛋 2 个」印成「2 g」
//   ④ 手选分类优先（line_kind_source=manual 的「葱=调料」不得被按名猜成辅料）
//   ⑤ cost 模板行为不变（仍含价、仍分档）——复用同一入口不回归
(function () {
  'use strict';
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

  const DB = {
    shop: [{ _id: 's1', name: '测试店' }],
    shop_cost_card: [
      { _id: 'A1', shop_id: 's1', card_code: 'GC001', name: '鱼香肉丝', version: 1, calc_mode: 1,
        total_cost: 900, price_list: 3800, gross_margin_pct: 76.3, updated_at: '2026-11-01T00:00:00Z' },
      { _id: 'B1', shop_id: 's1', card_code: 'GC002', name: '卤味一锅', version: 1, calc_mode: 2, batch_output: 40,
        total_cost: 163, price_list: 1000, gross_margin_pct: 83.7, updated_at: '2026-11-01T00:00:00Z' },
          { _id: 'L1', shop_id: 's1', card_code: 'LEGACY', name: '老卡', version: 1, calc_mode: 1,
        total_cost: 100, price_list: 500, gross_margin_pct: 80, updated_at: '2026-11-01T00:00:00Z' },
    ],
    shop_material: [
      { _id: 'mat_soy', shop_id: 's1', name: '老生抽', base_unit: '毫升', purchase_unit: '瓶' },
    ],
    shop_cost_card_line: [
      { _id: 'l1', shop_id: 's1', cost_card_row_id: 'A1', material_name: '猪里脊', brand_spec: '冷鲜',
        quantity: 150, purchase_unit: '斤', base_unit: '克', purchase_price: 3000, yield_rate: 100, net_unit_cost: 600,
        line_kind: 'main', line_kind_source: 'auto' },
      { _id: 'l2', shop_id: 's1', cost_card_row_id: 'A1', material_name: '生抽', brand_spec: '500ml',
        quantity: 15, purchase_unit: '瓶', base_unit: '毫升', purchase_price: 1200, yield_rate: 100, net_unit_cost: 240,
        line_kind: 'season', line_kind_source: 'auto' },
      { _id: 'l3', shop_id: 's1', cost_card_row_id: 'A1', material_name: '鸡蛋',
        quantity: 2, purchase_unit: '个', base_unit: '个', purchase_price: 90, yield_rate: 100, net_unit_cost: 90,
        line_kind: 'main', line_kind_source: 'auto' },
      { _id: 'l4', shop_id: 's1', cost_card_row_id: 'A1', material_name: '葱',
        quantity: 5, purchase_unit: '克', base_unit: '克', purchase_price: 800, yield_rate: 100, net_unit_cost: 8,
        line_kind: 'season', line_kind_source: 'manual' },
      { _id: 'l6', shop_id: 's1', cost_card_row_id: 'L1', material_id: 'mat_soy', material_name: '老生抽',
        quantity: 15, purchase_unit: '瓶', base_unit: '', purchase_price: 1200, yield_rate: 100, net_unit_cost: 240,
        line_kind: 'season', line_kind_source: 'auto' },
      { _id: 'l5', shop_id: 's1', cost_card_row_id: 'B1', material_name: '盐',
        quantity: 500, purchase_unit: '克', base_unit: '克', purchase_price: 200, yield_rate: 100, net_unit_cost: 2,
        line_kind: 'season', line_kind_source: 'auto' },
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
  const svc = require(FN);

  const run = (input, shopId) => svc.main({ shop_id: shopId || 's1', input }, {});
  const readSheet = (res) => {
    if (!res || !res.result || res.result.code !== 'SUCCESS') return null;
    const buf = Buffer.from(res.result.content || '', 'base64');
    const wb = X.read(buf, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return { aoa: X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }), names: wb.SheetNames };
  };
  const flat = (aoa) => aoa.map((r) => r.join('|')).join('\n');

  (async () => {
    console.log('===== ① 单份卡 · 克数表（template=gram） =====');
    const g1 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', template: 'gram' }));
    check('gram 单份卡导出成功', !!g1, g1 ? g1.names.join(',') : 'FAIL');
    if (g1) {
      console.log(g1.aoa.map((r) => r.slice(0, 3).join(' | ')).join('\n'));
      const t = flat(g1.aoa);
      check('① 零价格：无「采购单价」/「净料单价」/「该行成本」/「毛利率」字样',
        !/采购单价|净料单价|该行成本|毛利率|净料率/.test(t));
      check('① 零价格：无金额数值列（不出现 30|3 元 这类 6 位小数快照）', !/\d\.\d{4,}/.test(t));
      check('② 单份口径标注为「每份用量」', /每份用量/.test(t));
      check('③ 猪里脊 150 克（base_unit=克）', /猪里脊（冷鲜）\|\s*150\|\s*克/.test(t), '');
      check('③ 生抽 15 毫升（不被印成「个」）', /生抽（500ml）\|\s*15\|\s*毫升/.test(t));
      check('③ 鸡蛋 2 个（不被印成「克」）', /鸡蛋\|\s*2\|\s*个/.test(t));
      check('④ 手选「葱=调料」被尊重（葱出现在【调料】段）', (() => {
        const idx = g1.aoa.findIndex((r) => String(r[0]).indexOf('【调料】') === 0);
        const y = g1.aoa.findIndex((r) => r[0] === '葱');
        return idx >= 0 && y > idx;
      })());
      check('③ 表头无硬编码 (g/ml)', !/\(g\/ml\)/.test(g1.aoa[0].join('|')));
      check('克数表 sheet 名含「克数表」', /克数表/.test(g1.names.join(',')));
    }

    console.log('\n===== ② 整锅卡 · 克数表（calc_mode=2, batch_output=40） =====');
    const g2 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC002', format: 'xlsx', template: 'gram' }));
    check('gram 整锅卡导出成功', !!g2);
    if (g2) {
      console.log(g2.aoa.map((r) => r.slice(0, 3).join(' | ')).join('\n'));
      const t2 = flat(g2.aoa);
      check('② 整锅口径标注「整锅投料量（一锅出 40 份）」', /整锅投料量（一锅出 40 份）/.test(t2));
      check('② 盐仍是 500 克（**未**被除成 12.5 的单份量）', /盐\|\s*500\|\s*克/.test(t2));
      check('② 不出现「每份用量」（整锅卡不得标成单份）', !/每份用量/.test(t2));
      check('② 零价格', !/采购单价|净料单价|该行成本|毛利率/.test(t2));
    }

    console.log('\n===== ③ cost 模板不回归（仍含价、仍分档） =====');
    FEATURE_ON = true;
    const c1 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', template: 'cost' }));
    check('cost 付费档导出成功', !!c1);
    if (c1) {
      const tc = flat(c1.aoa);
      check('③ cost 档仍含「采购单价」列', /采购单价/.test(tc));
      check('③ cost 档仍含「该行成本」列', /该行成本/.test(tc));
    }
    FEATURE_ON = false;
    const c2 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', template: 'cost' }));
    check('cost 未付费档导出成功', !!c2);
    if (c2) {
      const tc2 = flat(c2.aoa);
      check('③ cost 未付费仍写「付费解锁」占位', /付费解锁/.test(tc2));
    }
    FEATURE_ON = true;

    console.log('\n===== ④ 缺省 template 必须等价于 cost（旧入口不破坏） =====');
    const c3 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx' }));
    check('缺省 template 导出成功', !!c3);
    if (c3) check('④ 缺省 = cost（含采购单价）', /采购单价/.test(flat(c3.aoa)));

    console.log('\n===== ⑤ gram 免费（未付费也能导且内容完整） =====');
    FEATURE_ON = false;
    const g3 = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', template: 'gram' }));
    check('未付费仍能导克数表', !!g3);
    if (g3) {
      const t3 = flat(g3.aoa);
      check('⑤ 未付费克数表仍含全部原料克数（不写「付费解锁」）',
        /猪里脊/.test(t3) && /150/.test(t3) && !/付费解锁/.test(t3));
    }
    FEATURE_ON = true;

    console.log('\n===== ⑤b 老卡缺 base_unit 现查档案补齐（审计发现） =====');
    const gLegacy = readSheet(await run({ scope: 'm3_recipe_detail', card_code: 'LEGACY', format: 'xlsx', template: 'gram' }));
    check('老卡导出成功', !!gLegacy);
    if (gLegacy) {
      const tl = flat(gLegacy.aoa);
      console.log(gLegacy.aoa.map((r) => r.slice(0, 3).join(' | ')).join('\n'));
      check('⑤b 老生抽 15 毫升（现查档案补齐，不回落成「个」）', /老生抽\|\s*15\|\s*毫升/.test(tl), '');
    }

    console.log('\n===== ⑥ 跨店 fail-closed（不泄漏他人卡） =====');
    const denied = await run({ scope: 'm3_recipe_detail', card_code: 'GC001', format: 'xlsx', template: 'gram' }, 's_other');
    check('⑥ 非本店 card_code 被拒', denied && denied.result.code !== 'SUCCESS', denied ? denied.result.code : 'null');

    console.log('\n取证项 ' + pass + ' 通过 / ' + failN + ' 失败');
    process.exit(failN ? 1 : 0);
  })().catch((e) => { console.error('ERR', e && e.stack || e); process.exit(2); });
})();
