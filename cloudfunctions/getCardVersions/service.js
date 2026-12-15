// cloudfunctions/getCardVersions/service.js —— 批次 4 · M3 成本卡版本历史出参映射（纯函数）
// 与 getCostCard/service.js 同口径：DB 成本卡/明细行 doc → 出参（snake_case，金额均为整数「分」）。
const { ERROR_CODES } = require('./common');
const { specsFromJson } = require('./common');

// 成本卡版本行（shop_cost_card）doc → 出参条目（不含明细，明细另行装配）
function cardToOut(doc) {
  return {
    card_code: doc.card_code || '',
    version: doc.version || 1,
    // 🔴 R387：与 getCostCard.cardToOutput **逐字段一致**（selftest 会逐项比对 22 项）。
    //   多副本不同步的代价：版本历史页拿不到 inputs_ref，AI/客服引用这一版时说不出是哪张卡哪一版。
    inputs_ref: { kind: 'cost_card', card_code: doc.card_code || '', version: doc.version || 1 },
    name: doc.name || '',
    category: doc.category || '',
    tags: doc.tags || '',
    // 🔴 R917：别名（与 getCostCard.cardToOutput **必须逐字段同口径** —— selftest doc0-3 会逐字段比对，
    //   少一个就判红）。版本历史页也要能看到当时填的别名，否则回滚到一个旧版本后别名"看不见"。
    aliases: (() => {
      const { parseAliases } = require('./cx_dishCardIndex');
      return parseAliases(doc.aliases, '');
    })(),
    // M3.16（批次 C）：卡片类型（与 getCostCard.cardToOutput 同字段集；存量卡缺字段 ⇒ 1）
    card_type: doc.card_type === 3 ? 3 : 1,
    calc_mode: doc.calc_mode === 2 ? 'B' : 'A',
    batch_output: doc.batch_output != null ? doc.batch_output : null,
    batch_unit: doc.batch_unit || '份',
    loss_rate: doc.loss_rate != null ? doc.loss_rate : 0,
    aux_fen: doc.aux_cost != null ? doc.aux_cost : 0,
    price_fen: doc.price_list != null ? doc.price_list : 0,
    price_promo_fen: doc.price_promo != null ? doc.price_promo : 0,
    total_cost_fen: doc.total_cost != null ? doc.total_cost : 0,
    material_total_fen: doc.material_total_fen != null ? doc.material_total_fen : 0,
    gross_profit_fen: doc.gross_profit_fen != null ? doc.gross_profit_fen : 0,
    gross_margin_pct: doc.gross_margin_pct != null ? doc.gross_margin_pct : 0,
    reverse_price_fen: doc.reverse_price_fen != null ? doc.reverse_price_fen : 0,
    created_at: doc.created_at != null ? doc.created_at : 0,
    // round156：与 getCostCard.cardToOutput **同字段集**（本文件跨函数逐字段断言守着）——
    //   列表排序键（「最近编辑在前」）。存量卡缺 updated_at ⇒ 退回 created_at（fail-soft）。
    updated_at: doc.updated_at != null ? doc.updated_at : (doc.created_at != null ? doc.created_at : 0),
    // M3.15（R150）：多规格定义快照（与 getCostCard.cardToOutput **同字段集**；
    //   本文件与本字段由 getCardVersions/selftest.js 的「逐字段 ≡ getCostCard」断言守着）
    specs: specsFromJson(doc.specs_json),
    lines: [],
  };
}

// 明细行（shop_cost_card_line）doc → 出参（含净料单位成本快照）
function lineToOut(doc) {
  return {
    material_id: doc.material_id || '',
    material_name: doc.material_name || '',
    quantity: doc.quantity != null ? doc.quantity : 0,
    net_unit_cost: doc.net_unit_cost != null ? doc.net_unit_cost : 0, // 万分快照
    line_net_cost_fen: doc.line_net_cost != null ? doc.line_net_cost : 0,
    // 任务1（S0）：快照 5 字段出参（与 getCostCard.lineToOutput 同字段集，fail-soft 缺省）
    brand_spec: doc.brand_spec || '',
    purchase_unit: doc.purchase_unit || '',
    purchase_price: doc.purchase_price != null ? doc.purchase_price : 0,
    convert_factor: doc.convert_factor != null ? doc.convert_factor : 0,
    yield_rate: doc.yield_rate != null ? doc.yield_rate : 0,
    // M3.14（R150）：组件分类 + 分组名（与 getCostCard.lineToOutput 同字段集）
    input_type: doc.input_type === 2 ? 2 : 1,
    line_kind: doc.line_kind || 'main',
    group_name: doc.group_name || '',
    // M3.16（批次 C）：套餐子卡行出参（与 getCostCard.lineToOutput 同字段集）
    line_type: doc.line_type === 2 ? 2 : 1,
    sub_card_ref: doc.sub_card_ref || '',
    sub_version: doc.sub_version != null ? doc.sub_version : 0,
    // 🔴 R640c：与 getCostCard.lineToOutput 同字段集（这里的自测逐字段比对，漏一个就报）
    price_unit: doc.price_unit || '',
    manual_price_fen: doc.manual_price_fen != null ? doc.manual_price_fen : 0,
    manual_yield: doc.manual_yield != null ? doc.manual_yield : 0,
  };
}

module.exports = { cardToOut, lineToOut, ERROR_CODES };