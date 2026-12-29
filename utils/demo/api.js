// utils/demo/api.js —— R972 示范店「本地样例后端」（demo 模式下的云函数替身）
//
// 由 utils/api.js::call 在 demoMode 为真时调用（在 wx.cloud.callFunction 之前 return）。
// 出参形状对齐 cloudfunctions/<name>/index.js；数字由 utils/demo/seed.js + 生产纯引擎算出。
// 未接的云函数一律抛「示范店暂不支持该操作」，页面按既有 toastError 正常提示。
const store = require('./store');
const seed = require('./seed');
// 🔴 R1017：与生产 cloudfunctions/getDishReview/materialUsage.js 逐字节同源镜像
const { expandMaterialUsage } = require('./materialUsage');
const indicatorRef = require('./cx_indicatorRef');
const diagAssemble = require('./diag/assemble.js');
const diagActions = require('./diag/actions.js');

const DEMO_SHOP_ID = 'demo_shop';
const DEMO_SHOP_NAME = '示范店 · 川湘小馆（虚拟）';
const T0 = 1767200000000;
const UPDATED_AT = 1767225600000;

const MAT_CAT = { chicken: 'meat', peanut: 'dry', chili: 'dry', aromatics: 'season', oil: 'season',
  pork_belly: 'meat', chicken_leg: 'meat', fish: 'meat', chili_green: 'veg', green_bean: 'veg',
  tomato: 'veg', potato: 'veg', egg: 'egg', tofu: 'veg', rice: 'staple', douban: 'season',
  soy: 'season', scallion: 'veg', soup_base: 'season', pack_box: 'pack' };

// 会话内版本/方案等「类库表」：仅内存，退出/重新进入归零
let versions = {};
let versionNo = {};
let plans = [];
let seq = 0;

function resetSession() {
  versions = {};
  versionNo = {};
  plans = [];
  seq = 0;
}

function err(msg) {
  const e = { code: 'SYSTEM_ERROR', msg: msg };
  throw e;
}
function invalid(msg) {
  const e = { code: 'INVALID_PARAM', msg: msg };
  throw e;
}

function fenOfYuan(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Number((n * 100).toFixed(10)));
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function amtOf(st, keys) {
  let s = 0;
  for (const k of keys || []) {
    const it = (st.incomeItems || []).concat(st.expenseItems || []).find((x) => x.item_key === k);
    s += Number((it && it.amountFen) || 0);
  }
  return s;
}

// 页面分类字典（与 TERMS.ledger.income / expense 的细项一一对应）
const INC_MAP = [
  { category: 'dine_in', name: '堂食', subs: [
    { sub: '现金收款', keys: ['income_dine_cash'] },
    { sub: '微信扫码收款', keys: ['income_dine_wepay'] },
    { sub: '储值卡消费', keys: ['income_dine_stored'] },
    { sub: '团购/代金券核销', keys: ['income_dine_groupon'] },
    { sub: '个人/单位挂账消费', keys: ['income_dine_credit'] },
  ] },
  { category: 'takeaway', name: '外卖', subs: [
    { sub: '美团外卖', keys: ['income_takeaway_goods', 'income_takeaway_pack', 'income_takeaway_subsidy'] },
  ] },
  { category: 'other', name: '其他业务收入', subs: [
    { sub: '废品变卖', keys: ['income_other_scrap'] },
    { sub: '预制菜零售', keys: ['income_other_premade'] },
  ] },
];
const EXP_MAP = [
  { category: 'operation', name: '运营费用', subs: [
    { sub: '房租', keys: ['expense_store_rent'] },
    { sub: '物业费', keys: ['expense_store_property'] },
    { sub: '水费', keys: ['expense_store_water'] },
    { sub: '电费', keys: ['expense_store_electric'] },
    { sub: '燃气费', keys: ['expense_store_gas'] },
    { sub: '垃圾清运费', keys: ['expense_store_trash'] },
    { sub: '宽带网费', keys: ['expense_store_broadband'] },
    { sub: '包装耗材', keys: ['expense_store_other'] },
  ] },
  { category: 'labor', name: '人工费用', subs: [
    { sub: '工资绩效', keys: ['expense_labor_wage'] },
    { sub: '社保', keys: ['expense_labor_social'] },
    { sub: '员工宿舍', keys: ['expense_labor_dorm'] },
    { sub: '员工餐', keys: ['expense_labor_meal'] },
    { sub: '工装福利', keys: ['expense_labor_uniform'] },
  ] },
  { category: 'marketing', name: '营销费用', subs: [
    { sub: '外卖推广费', keys: ['expense_market_takeout_promote'] },
    { sub: '团购平台佣金', keys: ['expense_market_groupbuy_commission'] },
    { sub: '线上广告推广', keys: [] },
    { sub: '宣传物料印刷', keys: [] },
    { sub: '其他营销费', keys: ['expense_market_takeout_commission', 'expense_market_takeout_delivery', 'expense_market_takeout_subsidy', 'expense_market_takeout_delivery_sub'] },
  ] },
  { category: 'other', name: '其他费用', subs: [
    { sub: '代账费', keys: ['expense_other_bookkeeping'] },
    { sub: '其他杂项', keys: ['expense_other_misc'] },
  ] },
];

function itemsOf(st, map) {
  return map.map((g) => ({
    category: g.category,
    name: g.name,
    sub_items: g.subs.map((s) => ({ sub_item: s.sub, amount_fen: amtOf(st, s.keys) })),
  }));
}

// saveLedger：把页面提交的细项金额按映射写回 seed 结构（保持沙盘变动口径闭合）
function applyItems(st, list, map, isExpense) {
  if (!Array.isArray(list)) return;
  for (const g of list) {
    const def = map.find((x) => x.category === (g && g.category));
    if (!def) continue;
    for (const row of (g && g.sub_items) || []) {
      const sub = def.subs.find((s) => s.sub === (row && row.sub_item));
      if (!sub) continue;
      const fen = Math.max(0, Math.round(Number(row.amount_fen) || 0));
      if (!sub.keys.length) continue;
      const arr = (isExpense ? st.expenseItems : st.incomeItems) || [];
      const first = arr.find((x) => x.item_key === sub.keys[0]);
      if (first) first.amountFen = fen;
      for (let i = 1; i < sub.keys.length; i++) {
        const rest = arr.find((x) => x.item_key === sub.keys[i]);
        if (rest) rest.amountFen = 0;
      }
    }
  }
}

function fixedItemsOf(st) {
  const sumOf = (prefix) => (st.expenseItems || [])
    .filter((x) => String(x.item_key || '').indexOf(prefix) === 0)
    .reduce((s, x) => s + (Number(x.amountFen) || 0), 0);
  const rent = amtOf(st, ['expense_store_rent']);
  const labor = sumOf('expense_labor_'); // 人工总额口径（与录入页人工大类汇总一致）
  const utility = amtOf(st, ['expense_store_water', 'expense_store_electric', 'expense_store_gas']);
  return { rent: rent, labor: labor, utility: utility };
}

function getLedger(payload) {
  const st = store.getState();
  const month = (payload && payload.month) || '2026-07';
  const m = seed.engineMonthly.calcMonthlyProfit(seed.buildMonthlyInput(st, month));
  const amMonth = seed.amortOfMonth(st, month);
  const bizType = st.bizType || 'dining';
  const cityTier = st.cityTier || 'tier23';
  const expSnake = itemsOf(st, EXP_MAP);
  const expCamel = expSnake.map((g) => ({
    category: g.category, name: g.name, amountFen: 0,
    subItems: g.sub_items.map((si) => ({ subItem: si.sub_item, amountFen: si.amount_fen })),
  }));
  const byInd = indicatorRef.sumByTag(expCamel);
  const incomeTotal = m.incomeTotalFen;
  const indicators = indicatorRef.m1IndicatorsOf(indicatorRef.evaluateIndicators({
    bizKey: bizType,
    cityKey: cityTier,
    revenueFen: incomeTotal,
    fixedFen: indicatorRef.toFixedFen(byInd),
    grossMarginPct: incomeTotal > 0 ? m.grossMarginRatePct : null,
    platformPct: (byInd.mkt != null && incomeTotal > 0) ? (byInd.mkt / incomeTotal) * 100 : null,
  }));
  const indByKey = {};
  indicators.forEach((r) => { indByKey[r.key] = r; });
  const pctOfInd = (k) => (indByKey[k] ? indByKey[k].pct : null);
  const threeCost = indicatorRef.threeCostOf(bizType, {
    grossMarginPct: pctOfInd('grossMargin'), rentPct: pctOfInd('rent'), laborPct: pctOfInd('labor'),
  });
  const fixedFees = indicatorRef.fixedFeesOf({
    rentPct: pctOfInd('rent'), laborPct: pctOfInd('labor'), energyPct: pctOfInd('energy'),
  });
  const rentPct = pctOfInd('rent');
  const rentDaysEquiv = (rentPct != null) ? Math.round(rentPct * 30 / 100 * 10 + 1e-9) / 10 : null;
  const indicatorsOut = indicators.map((r) => (r && r.key === 'grossMargin')
    ? Object.assign({}, r, { lo: 50, hi: 55, level: 'neutral', redline: null, redlineHit: false })
    : r);
  const fx = indicatorRef.toFixedFen(byInd);
  return {
    shop_id: DEMO_SHOP_ID,
    month: month,
    changes: [],
    fixed_items_fen: {
      rent: fx.rent != null ? fx.rent : null,
      labor: fx.labor != null ? fx.labor : null,
      utility: fx.utility != null ? fx.utility : null,
    },
    account_id: st.monthCleared ? '' : ('demo_acc_' + month),
    is_archive: !!st.isArchive,
    archived_at: Number(st.archivedAt) || 0,
    switch_source: 'live',
    income_items: itemsOf(st, INC_MAP),
    expense_items: itemsOf(st, EXP_MAP),
    direct_consume_fen: Number(st.directConsumeFen) || 0,
    inventory: {
      opening_fen: Number((st.inventory || {}).openingFen) || 0,
      purchase_fen: Number((st.inventory || {}).purchaseFen) || 0,
      closing_fen: Number((st.inventory || {}).closingFen) || 0,
    },
    stock_take_done: !!st.stockTakeDone,
    opening_auto: false,
    opening_source_month: '',
    opening_prev_fen: 0,
    amortize_fen: m.amortizeFen,
    disposal_loss_fen: amMonth.disposalLossFen,
    amort_extra: { switch_on: true, this_fen: m.effectiveAmortizeFen, remaining_periods: 0, end_month: '', after_profit_fen: null, profit_basis: 'total_factor' },
    traffic: { this_month: null, old_customer: null, member_sales_fen: null, repeat_rate_pct: null, member_ratio_pct: null, member_ratio_level: 'na' },
    staff_count: (Number(st.staffCount) > 0 ? Number(st.staffCount) : null),
    shop_area_sqm: Number(st.areaSqm) > 0 ? Number(st.areaSqm) : 0,
    lump_sum_fen: m.lumpSumFen,
    effective_lump_sum_fen: m.effectiveLumpSumFen,
    switches: { inventorySwitchOn: !!(st.switches && st.switches.inventorySwitchOn), amortizeSwitchOn: true },
    result: {
      income_total_fen: m.incomeTotalFen,
      expense_total_fen: m.expenseTotalFen,
      material_cost_fen: m.materialCostFen,
      gross_profit_fen: m.grossProfitFen,
      gross_margin_pct: m.grossMarginRatePct,
      operation_ref_profit_fen: m.operationRefProfitFen,
      total_factor_real_profit_fen: m.totalFactorRealProfitFen,
      profit_diff_fen: m.profitDiffFen,
      real_consume_fen: m.realConsumeFen,
      effective_amortize_fen: m.effectiveAmortizeFen,
      ref_material_fen: m.refMaterialFen,
      ref_material_source: m.refMaterialSource,
      profit_caliber_version: 1,
    },
    feature_unlocked: { real_profit: true, break_even: true, industry: true },
    indicators: indicatorsOut,
    three_cost: threeCost,
    fixed_fees: fixedFees,
    rent_days_equiv: rentDaysEquiv,
    indicator_scope: { biz_type: bizType, city_tier: cityTier, is_default_scope: false },
    truncated: false,
    client_request_id: (payload && payload.client_request_id) || '',
  };
}

function getAmortSchedule(payload) {
  const st = store.getState();
  const month = (payload && payload.month) || st.month || '2026-07';
  const all = (st.assets || []).filter((x) => x && !x.is_deleted);
  const amortSrc = all.filter((x) => x.mode !== 'lump' && x.start_month);
  const assets = amortSrc.map((x) => {
    const a = Object.assign({}, x, { total_value: x.value_fen });
    const prog = seed.progressOf(a, month);
    return {
      asset_id: x.asset_id, name: x.name || '', value_fen: Number(x.value_fen) || 0,
      start_month: x.start_month, total_months: Number(x.total_months) || 0,
      terminate_month: x.terminate_month || '', group_id: x.group_id || '', batch_seq: x.batch_seq || 1,
      asset_kind: x.asset_kind || '',
      paid_months: prog.paid_months, total_periods: prog.total_periods, paid_fen: prog.paid_fen,
      remaining_fen: prog.remaining_fen, terminated: prog.terminated, end_month: prog.end_month,
    };
  });
  const lumps = all.filter((x) => x.mode === 'lump' && x.start_month === month).map((x) => ({
    item_id: x.asset_id, name: x.name || '', amount_fen: Number(x.value_fen) || 0, month: x.start_month,
  }));
  const details = assets.map((a) => ({
    asset_id: a.asset_id, name: a.name,
    amount_fen: seed.amountForMonth(Object.assign({}, a, { total_value: a.value_fen }), month),
  }));
  const disposal = seed.disposalLossForMonth(all, month);
  const total = details.reduce((s2, x) => s2 + (Number(x.amount_fen) || 0), 0) + disposal;
  return {
    shop_id: DEMO_SHOP_ID, month: month,
    assets: assets,
    lumps: lumps,
    lump_total_fen: lumps.reduce((s2, x) => s2 + (Number(x.amount_fen) || 0), 0),
    is_archive: !!st.isArchive,
    amortize_switch_on: true, switch_source: 'live',
    total_amount_fen: total,
    disposal_loss_fen: disposal,
    recomputed_total_fen: total,
    caliber_drift_fen: 0,
    details: details,
    truncated: false,
    client_request_id: (payload && payload.client_request_id) || '',
  };
}

function saveAsset(payload) {
  const a = (payload && payload.asset) || {};
  const st0 = store.getState();
  if (st0.isArchive) {
    const e = { code: 'ARCHIVED_LOCKED', msg: '已归档的月份不能改摊销台账，请先取消归档' };
    throw e;
  }
  if (a.delete) {
    const id = a.asset_id;
    store.patch((st) => { st.assets = (st.assets || []).filter((x) => x.asset_id !== id); });
    return { shop_id: DEMO_SHOP_ID, asset_id: id, deleted: true, client_request_id: (payload && payload.client_request_id) || '' };
  }
  const valueFen = Math.max(0, Math.round(Number(a.value_fen) || 0));
  let id = a.asset_id || '';
  store.patch((st) => {
    st.assets = st.assets || [];
    if (id) {
      const hit = st.assets.find((x) => x.asset_id === id);
      if (!hit) invalid('资产不存在或已删除');
      hit.name = String(a.name || hit.name || '').trim();
      hit.value_fen = valueFen;
      hit.start_month = a.start_month || hit.start_month;
      hit.total_months = Math.max(1, Number(a.total_months) || hit.total_months || 1);
      hit.mode = a.mode === 'lump' ? 'lump' : 'amort';
      hit.asset_kind = a.asset_kind != null ? a.asset_kind : (hit.asset_kind || '');
      hit.terminate_month = a.terminate_month != null ? a.terminate_month : (hit.terminate_month || '');
      if (a.group_id) { hit.group_id = a.group_id; hit.batch_seq = a.batch_seq || 1; }
    } else {
      id = 'demo_asset_' + Date.now().toString(36) + (++seq);
      st.assets.push({
        asset_id: id, name: String(a.name || '').trim(), value_fen: valueFen,
        start_month: a.start_month || '2026-07', total_months: Math.max(1, Number(a.total_months) || 1),
        mode: a.mode === 'lump' ? 'lump' : 'amort', asset_kind: a.asset_kind || '',
        terminate_month: a.terminate_month || '', group_id: a.group_id || '', batch_seq: a.batch_seq || 1,
      });
    }
  });
  return { shop_id: DEMO_SHOP_ID, asset_id: id, start_month: a.start_month || '', client_request_id: (payload && payload.client_request_id) || '' };
}

function getShopContext() {
  const st = store.getState();
  return {
    user_id: 'demo_user',
    shop_id: DEMO_SHOP_ID,
    shop_name: st.shopName || DEMO_SHOP_NAME,
    shop_remark: st.shopRemark || '',
    shop_area_sqm: Number(st.areaSqm) > 0 ? Number(st.areaSqm) : 0,
    no_shop: false,
    switches: st.switches || { inventorySwitchOn: false, amortizeSwitchOn: true },
    takeaway_params: st.takeawayParams || '',
    biz_type: st.bizType || 'dining',
    city_tier: st.cityTier || 'tier23',
    menu_dish_count: (st.cards || []).length + (st.combos || []).length,
    pinned_cards: Array.isArray(st.pinnedCards) ? st.pinnedCards : (st.cards || []).map((c) => c.card_code),
    pinned_materials: Array.isArray(st.pinnedMaterials) ? st.pinnedMaterials : [],
    diag_facts: (st.diagFacts && typeof st.diagFacts === 'object') ? st.diagFacts : {},
    is_new_shop: false,
    role: 'owner',
    is_member: false,
    client_request_id: '',
  };
}

// ===== 原料库 =====
function materialOut(st, m) {
  const wan = seed.netUnitCostWan(st, m.key);
  return {
    id: m.key,
    name: m.name || '',
    brand_spec: m.brand_spec || '',
    purchase_unit: m.unit || '斤',
    base_unit: '克',
    entry_qty: Number(m.entry_qty) || 0,
    entry_unit: m.entry_unit || '',
    purchase_price_fen: Number(m.purchase_price_fen) || 0,
    convert_factor: Number(m.convert_factor) || 500,
    yield_rate: Number(m.yield_pct) || 100,
    is_virtual: false,
    net_unit_cost: wan,
    unit_cost_fen: Math.round(wan / 100),
    category: m.category || MAT_CAT[m.key] || 'other',
    aliases: m.aliases || '[]',
    remark: m.remark || '',
    std_key: m.std_key || '',
    updated_at: UPDATED_AT,
  };
}

function getMaterial(payload) {
  const st = store.getState();
  const list = (st.materials || []).filter((m) => !m.is_deleted).map((m) => materialOut(st, m));
  return { shop_id: DEMO_SHOP_ID, client_request_id: (payload && payload.client_request_id) || '', list };
}

function saveMaterial(payload) {
  const mat = (payload && payload.material) || {};
  const st = store.getState();
  if (mat._delete) {
    const hit = (st.materials || []).find((m) => m.key === mat.id);
    if (hit) store.patch(() => { hit.is_deleted = true; });
    return { shop_id: DEMO_SHOP_ID, material_id: mat.id || '', id: mat.id || '', deleted: true };
  }
  let id = mat.id || '';
  store.patch((s) => {
    let row = (s.materials || []).find((m) => m.key === id);
    if (!row) {
      if (!id) id = 'demo_mat_' + (++seq);
      row = { key: id, name: '' };
      s.materials.push(row);
    }
    row.name = String(mat.name || row.name || '').trim();
    row.brand_spec = mat.brand_spec || '';
    row.unit = String(mat.purchase_unit || row.unit || '斤').trim();
    row.entry_qty = Number(mat.entry_qty) || 0;
    row.entry_unit = mat.entry_unit || '';
    row.purchase_price_fen = Math.max(0, Math.round(Number(mat.purchase_price_fen) || 0));
    row.convert_factor = Number(mat.convert_factor) > 0 ? Number(mat.convert_factor) : 500;
    row.yield_pct = Number(mat.yield_rate) > 0 && Number(mat.yield_rate) <= 100 ? Number(mat.yield_rate) : 100;
    row.category = mat.category || row.category || 'other';
    row.aliases = mat.aliases || '[]';
    row.remark = mat.remark || '';
    row.std_key = mat.std_key || '';
    row.is_deleted = false;
  });
  return { shop_id: DEMO_SHOP_ID, material_id: id, id: id };
}

// ===== 成本卡 / 套餐 =====
function lineWanOf(st, ln) {
  if (ln && ln.net_wan != null) return Number(ln.net_wan) || 0;
  if (ln && ln.manual) return Number(ln.net_unit_cost) || 0;
  return seed.netUnitCostWan(st, ln && ln.material);
}

function liveCardCalc(st, card) {
  return seed.engineBom.calcCostCard({
    mode: card.mode === 'B' ? 'B' : 'A',
    lossPct: Number(card.loss_pct) || 0,
    auxFen: Number(card.aux_fen) || 0,
    priceFen: Number(card.price_fen) || 0,
    batchOutput: Number(card.batch_output) || 0,
    targetMarginPct: Number(card.target_margin_pct) || 0,
    lines: (card.lines || []).map((ln) => ({
      quantity: Number(ln.quantity) || 0,
      net_unit_cost: ln.manual ? (Number(ln.net_wan) || 0) : seed.netUnitCostWan(st, ln.material),
      line_kind: ln.line_kind || 'main',
    })),
  });
}

function cardStaleInfo(st, card) {
  const names = [];
  let stale = false;
  for (const ln of (card.lines || [])) {
    if (!ln.material || ln.net_wan == null) continue;
    const cur = seed.netUnitCostWan(st, ln.material);
    if (Number(ln.net_wan) !== cur) {
      stale = true;
      const m = (st.materials || []).find((x) => x.key === ln.material);
      names.push(m ? m.name : ln.material);
    }
  }
  return { stale: stale, names: names.slice(0, 3) };
}

function cardOut(st, card, calc) {
  const r = calc || liveCardCalc(st, card);
  const stale = cardStaleInfo(st, card);
  const liveR = stale.stale ? liveCardCalc(st, card) : r;
  const materials = st.materials || [];
  const lines = (card.lines || []).map((ln, i) => {
    const eline = (r.lines || [])[i] || {};
    if (ln.manual) {
      return {
        material_id: '', material_name: ln.name || '', quantity: Number(ln.quantity) || 0,
        net_unit_cost: Number(ln.net_wan) || 0, line_net_cost_fen: Number(eline.line_net_cost_fen) || 0,
        brand_spec: '', purchase_unit: '', purchase_price: 0, convert_factor: 0, yield_rate: Number(ln.manual_yield) || 0,
        input_type: 2, line_type: 1, sub_card_ref: '', sub_version: 0,
        line_kind: ln.line_kind || '', line_kind_source: ln.line_kind_source || '', base_unit: '克', group_name: '',
        price_unit: ln.price_unit || '', manual_price_fen: Number(ln.manual_price_fen) || 0, manual_yield: Number(ln.manual_yield) || 0,
        sort_order: i + 1,
      };
    }
    const m = materials.find((x) => x.key === ln.material) || {};
    return {
      material_id: ln.material || '', material_name: m.name || '', quantity: Number(ln.quantity) || 0,
      net_unit_cost: Number(eline.net_unit_cost) || lineWanOf(st, ln), line_net_cost_fen: Number(eline.line_net_cost_fen) || 0,
      brand_spec: m.brand_spec || '', purchase_unit: m.unit || '', purchase_price: Number(m.purchase_price_fen) || 0,
      convert_factor: Number(m.convert_factor) || 0, yield_rate: Number(m.yield_pct) || 0,
      input_type: 1, line_type: 1, sub_card_ref: '', sub_version: 0,
      line_kind: ln.line_kind || 'main', line_kind_source: ln.line_kind_source || 'auto', base_unit: '克', group_name: '',
      price_unit: '', manual_price_fen: 0, manual_yield: 0,
      sort_order: i + 1,
    };
  });
  const hasValid = lines.some((l) => (Number(l.quantity) || 0) > 0 && (Number(l.net_unit_cost) || 0) > 0);
  const missing = lines.length === 0 ? ['明细行'] : (hasValid ? [] : ['有效用量/成本']);
  return {
    card_code: card.card_code || '',
    version: Number(versionNo[card.card_code]) || 1,
    inputs_ref: { kind: 'cost_card', card_code: card.card_code || '', version: Number(versionNo[card.card_code]) || 1 },
    name: card.name || '',
    category: card.category || '',
    tags: card.tags || '',
    aliases: Array.isArray(card.aliases) ? card.aliases : [],
    card_type: card.card_type === 3 ? 3 : 1,
    calc_mode: card.mode === 'B' ? 'B' : 'A',
    batch_output: card.mode === 'B' ? (Number(card.batch_output) || null) : null,
    batch_unit: card.batch_unit || '份',
    loss_rate: Number(card.loss_pct) || 0,
    aux_fen: Number(card.aux_fen) || 0,
    price_fen: Number(card.price_fen) || 0,
    price_promo_fen: Number(card.price_promo_fen) || 0,
    total_cost_fen: Number(r.unit_cost_fen) || 0,
    material_total_fen: Number(r.material_total_fen) || 0,
    gross_profit_fen: Number(r.gross_profit_fen) || 0,
    gross_margin_pct: Number(r.gross_margin_pct) || 0,
    reverse_price_fen: Number(r.reverse_price_fen) || 0,
    created_at: UPDATED_AT,
    updated_at: UPDATED_AT,
    specs: [],
    read_only: false,
    frozen_at: null,
    prev_total_cost_fen: null,
    lines: lines,
    trustworthy: missing.length === 0,
    missing: missing,
    price_stale: stale.stale,
    stale_names: stale.names,
    combo_stale: false,
    combo_stale_refs: [],
    current_cost_fen: stale.stale ? (Number(liveR.unit_cost_fen) || 0) : null,
    current_margin_pct: stale.stale ? (Number(liveR.gross_margin_pct) || 0) : null,
  };
}

function comboOut(st, combo, calc) {
  const r = calc;
  const subs = r.subs || [];
  const lines = subs.map((s, i) => ({
    material_id: '', material_name: s.name || '', quantity: Number(s.quantity) || 0,
    net_unit_cost: (Number(s.unit_cost_fen) || 0) * 100,
    line_net_cost_fen: (Number(s.unit_cost_fen) || 0) * (Number(s.quantity) || 0),
    brand_spec: '', purchase_unit: '', purchase_price: 0, convert_factor: 0, yield_rate: 100,
    input_type: 1, line_type: 2, sub_card_ref: s.card_code || '', sub_version: 1,
    line_kind: 'main', line_kind_source: 'auto', base_unit: '份', group_name: '',
    price_unit: '', manual_price_fen: 0, manual_yield: 0,
    sort_order: i + 1,
  }));
  return {
    card_code: combo.card_code || '',
    version: Number(versionNo[combo.card_code]) || 1,
    inputs_ref: { kind: 'cost_card', card_code: combo.card_code || '', version: Number(versionNo[combo.card_code]) || 1 },
    name: combo.name || '',
    category: combo.category || '',
    tags: combo.tags || '',
    aliases: Array.isArray(combo.aliases) ? combo.aliases : [],
    card_type: 3,
    calc_mode: 'A',
    batch_output: null,
    batch_unit: '份',
    loss_rate: 0,
    aux_fen: 0,
    price_fen: Number(combo.price_fen) || 0,
    price_promo_fen: 0,
    total_cost_fen: Number(r.unit_cost_fen) || 0,
    material_total_fen: Number(r.material_total_fen) || 0,
    gross_profit_fen: Number(r.gross_profit_fen) || 0,
    gross_margin_pct: Number(r.gross_margin_pct) || 0,
    reverse_price_fen: Number(r.reverse_price_fen) || 0,
    created_at: UPDATED_AT,
    updated_at: UPDATED_AT,
    specs: [],
    read_only: false,
    frozen_at: null,
    prev_total_cost_fen: null,
    lines: lines,
    trustworthy: true,
    missing: [],
    price_stale: false,
    stale_names: [],
    combo_stale: false,
    combo_stale_refs: [],
    current_cost_fen: null,
    current_margin_pct: null,
    combo: r.insight || null,
  };
}

function allCardOutputs(st) {
  const computed = seed.calcAll(st);
  const cards = (st.cards || []).map((c) => cardOut(st, c, computed.cards.find((x) => x.card_code === c.card_code)));
  const combos = (st.combos || []).map((cb) => comboOut(st, cb, computed.combos.find((x) => x.card_code === cb.card_code)));
  return cards.concat(combos);
}

function getCostCard(payload) {
  const st = store.getState();
  const all = allCardOutputs(st);
  const want = payload && payload.card_code;
  const list = want ? all.filter((c) => c.card_code === want) : all;
  return { shop_id: DEMO_SHOP_ID, truncated: false, card_access: null, client_request_id: (payload && payload.client_request_id) || '', list: list };
}

function ensureVersionSnapshot(st, cardCode) {
  if (!versions[cardCode]) {
    const out = allCardOutputs(st).find((c) => c.card_code === cardCode);
    if (!out) return null;
    versions[cardCode] = [out];
    versionNo[cardCode] = out.version || 1;
  }
  return versions[cardCode];
}

function saveCostCard(payload) {
  const input = (payload && payload.card) || {};
  const st = store.getState();
  if (input.card_code) ensureVersionSnapshot(st, input.card_code);
  const isCombo = input.card_type === 3 || Number(input.card_type) === 3;
  let code = input.card_code || '';
  if (!code) {
    seq += 1;
    code = (isCombo ? 'demo_combo_' : 'demo_card_') + Date.now().toString(36) + seq;
  }
  const lossPct = Math.max(0, Math.min(99.9, Number(input.loss_pct) || 0));
  const auxFen = fenOfYuan(input.auxYuan);
  const priceFen = fenOfYuan(input.priceYuan);
  const promoFen = fenOfYuan(input.activity_price_yuan);
  const mode = input.mode === 'B' ? 'B' : 'A';
  const batchOutput = mode === 'B' ? (Number(input.batch_output) || 0) : 0;

  store.patch((s) => {
    if (isCombo) {
      let cb = (s.combos || []).find((x) => x.card_code === code);
      if (!cb) {
        cb = { card_code: code, name: input.name || '', price_fen: priceFen, subs: [] };
        s.combos.push(cb);
      }
      cb.name = String(input.name || cb.name || '').trim();
      cb.price_fen = priceFen;
      cb.category = input.category || '';
      cb.tags = input.tags || '';
      cb.aliases = Array.isArray(input.aliases) ? input.aliases : [];
      if (cb.name !== code) cb.code = code;
      const subs = [];
      for (const ln of (input.lines || [])) {
        const ref = ln && (ln.sub_card_ref || ln.card_code);
        const qty = Number(ln && (ln.qty != null ? ln.qty : ln.quantity)) || 0;
        if (ref && qty > 0) subs.push({ card_code: ref, quantity: qty });
      }
      cb.subs = subs;
      return;
    }
    let card = (s.cards || []).find((x) => x.card_code === code);
    if (!card) {
      card = { card_code: code, name: input.name || '', category: '', tags: '', loss_pct: 0, aux_fen: 0, price_fen: 0, lines: [] };
      s.cards.push(card);
    }
    card.name = String(input.name || card.name || '').trim();
    card.category = String(input.category || '').trim();
    card.tags = input.tags || '';
    card.aliases = Array.isArray(input.aliases) ? input.aliases : [];
    card.loss_pct = lossPct;
    card.aux_fen = auxFen;
    card.price_fen = priceFen;
    card.price_promo_fen = promoFen;
    card.mode = mode;
    card.batch_output = batchOutput;
    card.batch_unit = input.batch_unit || '份';
    const lines = [];
    for (const ln of (input.lines || [])) {
      if (!ln) continue;
      const qty = Number(ln.qty != null ? ln.qty : ln.quantity) || 0;
      if (!(qty > 0)) continue;
      if (Number(ln.input_type) === 2) {
        lines.push({
          manual: true, name: String(ln.name || ln.material_name || '').trim(), quantity: qty,
          net_wan: Number(ln.net_unit_cost) || 0, net_unit_cost: Number(ln.net_unit_cost) || 0,
          price_unit: ln.price_unit || '克', manual_price_fen: Number(ln.manual_price_fen) || 0,
          manual_yield: Number(ln.manual_yield) || 100,
          line_kind: ln.line_kind || '', line_kind_source: ln.line_kind_source || '',
        });
      } else if (ln.material_id) {
        const raw = s.materials.find((m) => m.key === ln.material_id);
        if (!raw) continue;
        lines.push({
          material: ln.material_id, quantity: qty,
          net_wan: seed.netUnitCostWan(s, ln.material_id),
          line_kind: ln.line_kind || '', line_kind_source: ln.line_kind_source || '',
        });
      }
    }
    card.lines = lines;
  });

  const st2 = store.getState();
  const computed = seed.calcAll(st2);
  let outCard;
  if (isCombo) {
    const cb = st2.combos.find((x) => x.card_code === code);
    outCard = comboOut(st2, cb, computed.combos.find((x) => x.card_code === code));
  } else {
    const card = st2.cards.find((x) => x.card_code === code);
    outCard = cardOut(st2, card, computed.cards.find((x) => x.card_code === code));
  }
  const prevVer = Number(versionNo[code]) || 1;
  const nextVer = prevVer + 1;
  versionNo[code] = nextVer;
  outCard.version = nextVer;
  outCard.inputs_ref = { kind: 'cost_card', card_code: code, version: nextVer };
  outCard.prev_total_cost_fen = prevVer > 0 ? null : null;
  if (!versions[code]) versions[code] = [];
  versions[code].push(clone(outCard));
  const stCount = (st2.cards || []).length + (st2.combos || []).length;
  return {
    shop_id: DEMO_SHOP_ID,
    card_code: code,
    version: nextVer,
    inputs_ref: { kind: 'cost_card', card_code: code, version: nextVer },
    card_row_id: 'demo_row_' + code,
    total_cost_fen: outCard.total_cost_fen,
    material_total_fen: outCard.material_total_fen,
    gross_profit_fen: outCard.gross_profit_fen,
    gross_margin_pct: outCard.gross_margin_pct,
    reverse_price_fen: outCard.reverse_price_fen,
    lines: outCard.lines,
    virtual_material_id: '',
    dependent_cards: [],
    client_request_id: (payload && payload.client_request_id) || '',
    quota: { used: stCount, limit: 20, remain: Math.max(0, 20 - stCount), is_paid: true },
    alias_conflicts: [],
  };
}

function getCardVersions(payload) {
  const st = store.getState();
  const code = (payload && payload.card_code) || '';
  if (!code) invalid('card_code 必填');
  ensureVersionSnapshot(st, code);
  const list = (versions[code] || []).slice().sort((a, b) => (b.version || 0) - (a.version || 0));
  return { shop_id: DEMO_SHOP_ID, card_code: code, list: list };
}

function calcBom(payload) {
  const src = payload && payload.input ? payload.input : (payload || {});
  const lines = Array.isArray(src.lines) ? src.lines : [];
  const mode = src.mode;
  if (mode !== 'A' && mode !== 'B') invalid('card.mode 必须是 "A" 或 "B"');
  const cLines = lines.map((ln) => ({
    quantity: Math.max(0, Math.round(Number(ln.quantity) || 0)),
    net_unit_cost: Math.max(0, Number(ln.net_unit_cost) || 0),
    line_kind: ln.line_kind || 'main',
  }));
  const auxFen = Number.isFinite(Number(src.aux_fen)) ? Number(src.aux_fen) : fenOfYuan(src.auxYuan);
  const priceFen = Number.isFinite(Number(src.price_fen)) ? Number(src.price_fen) : fenOfYuan(src.priceYuan);
  const lossPct = Number(src.loss_pct) || 0;
  const batchOutput = mode === 'B' ? (Number(src.batch_output) || 0) : 0;
  if (mode === 'B' && !(batchOutput > 0)) invalid('模式 B 必须提供 batch_output（>0 的整数份数）');
  const r = seed.engineBom.calcCostCard({
    mode: mode, lossPct: lossPct, auxFen: Math.max(0, auxFen), priceFen: Math.max(0, priceFen),
    batchOutput: batchOutput, targetMarginPct: Number(src.target_margin_pct) || 0, lines: cLines,
  });
  return {
    shop_id: DEMO_SHOP_ID,
    client_request_id: src.client_request_id || '',
    material_total_fen: r.material_total_fen,
    unit_cost_fen: r.unit_cost_fen,
    batch_total_fen: r.batch_total_fen,
    gross_profit_fen: r.gross_profit_fen,
    gross_margin_pct: r.gross_margin_pct,
    reverse_price_fen: r.reverse_price_fen,
    lines: r.lines,
    spec_results: [],
  };
}

function syncCostCard(payload) {
  // R973：原料变动影响面（dry_run 只读预览，不写库不改卡）
  if (payload && payload.dry_run) {
    const st0 = store.getState();
    const mid = payload.material_id;
    const mat = (st0.materials || []).find((m) => m.key === mid);
    const computed0 = seed.calcAll(st0);
    const affected = [];
    for (const card of (st0.cards || [])) {
      if (!(card.lines || []).some((l) => l.material === mid)) continue;
      const oldC = computed0.cards.find((x) => x.card_code === card.card_code) || {};
      const liveC = liveCardCalc(st0, card);
      const oldM = Number(card.price_fen) > 0 ? Number(oldC.gross_margin_pct) : null;
      const newM = Number(card.price_fen) > 0 ? Number(liveC.gross_margin_pct) : null;
      affected.push({
        card_code: card.card_code, name: card.name || '', price_fen: Number(card.price_fen) || 0,
        old_total_cost_fen: Number(oldC.unit_cost_fen) || 0,
        new_total_cost_fen: Number(liveC.unit_cost_fen) || 0,
        old_gross_margin_pct: oldM, new_gross_margin_pct: newM,
        below_band: false, band_floor_pct: 0, is_semi: false,
      });
    }
    return {
      shop_id: DEMO_SHOP_ID, dry_run: true,
      material_id: mat ? mat.key : mid,
      material_name: mat ? (mat.name || '') : '',
      affected: affected,
      client_request_id: (payload && payload.client_request_id) || '',
    };
  }
  const code = payload && payload.card_code;
  if (!code) invalid('card_code 必填');
  const st = store.getState();
  const card = (st.cards || []).find((x) => x.card_code === code);
  if (!card) err('成本卡不存在');
  ensureVersionSnapshot(st, code);
  const calcNow = seed.engineBom.calcCostCard(Object.assign({}, seed.buildCardInput(st, card), {
    lines: card.lines.map((ln) => ({ quantity: Number(ln.quantity) || 0, net_unit_cost: ln.manual ? (Number(ln.net_wan) || 0) : seed.netUnitCostWan(st, ln.material), line_kind: ln.line_kind || 'main' })),
  }));
  const oldCalc = seed.engineBom.calcCostCard(seed.buildCardInput(st, card));
  const oldVer = Number(versionNo[code]) || 1;
  const same = Number(calcNow.unit_cost_fen) === Number(oldCalc.unit_cost_fen);
  if (same) {
    const outUn = { shop_id: DEMO_SHOP_ID, card_code: code, unchanged: true, dependent_cards: [], total_cost_fen: oldCalc.unit_cost_fen, gross_profit_fen: oldCalc.gross_profit_fen, gross_margin_pct: oldCalc.gross_margin_pct, lines: [], new_version: oldVer, old_version: oldVer };
    return outUn;
  }
  store.patch(() => {
    for (const ln of card.lines) {
      if (ln.manual || !ln.material) continue;
      ln.net_wan = seed.netUnitCostWan(st, ln.material);
    }
  });
  const st2 = store.getState();
  const card2 = st2.cards.find((x) => x.card_code === code);
  const computed = seed.calcAll(st2);
  const outCard = cardOut(st2, card2, computed.cards.find((x) => x.card_code === code));
  const nextVer = oldVer + 1;
  versionNo[code] = nextVer;
  outCard.version = nextVer;
  outCard.inputs_ref = { kind: 'cost_card', card_code: code, version: nextVer };
  if (!versions[code]) versions[code] = [];
  versions[code].push(clone(outCard));
  return {
    shop_id: DEMO_SHOP_ID, card_code: code, dependent_cards: [],
    new_version: nextVer, old_version: oldVer,
    total_cost_fen: outCard.total_cost_fen, material_total_fen: outCard.material_total_fen,
    gross_profit_fen: outCard.gross_profit_fen, gross_margin_pct: outCard.gross_margin_pct,
    reverse_price_fen: outCard.reverse_price_fen, lines: outCard.lines, virtual_material_id: '',
    client_request_id: (payload && payload.client_request_id) || '',
  };
}

// ===== 经营盈亏沙盘（M2 引擎）=====
function sandboxCleanOf(src) {
  const p = src || {};
  const mode = (p.mode === undefined || p.mode === null) ? 'forward' : p.mode;
  if (mode !== 'forward' && mode !== 'reverse') invalid("mode 必须是 'forward' 或 'reverse'");
  const clean = {
    mode: mode,
    cityTier: p.city_tier,
    bizType: p.biz_type,
    buildItems: Array.isArray(p.build_items) ? p.build_items : [],
    fixedItems: p.fixed_items,
    varItems: p.var_items,
    grossMarginPct: p.gross_margin_pct,
    targetProfitFen: p.target_profit_fen,
    expectedRevenueFen: p.expected_revenue_fen,
    validDays: p.valid_days,
  };
  if (mode === 'reverse') {
    clean.rev_price_fen = p.rev_price_fen;
    clean.seats = p.seats;
    clean.open_days = p.open_days;
    clean.target_rent_rate = p.target_rent_rate;
    clean.pixel_eff_fen = p.pixel_eff_fen;
  }
  return clean;
}

function checkSandboxClean(c) {
  if (!c || typeof c !== 'object') invalid('参数必须是对象');
  if (indicatorRef.CITY_KEYS.indexOf(c.cityTier) < 0) invalid('cityTier 必须是 ' + indicatorRef.CITY_KEYS.join('|') + ' 之一');
  if (indicatorRef.BIZ_KEYS.indexOf(c.bizType) < 0) invalid('bizType 必须是 ' + indicatorRef.BIZ_KEYS.join('|') + ' 之一');
  const gm = Number(c.grossMarginPct);
  if (!Number.isFinite(gm) || gm < 0 || gm > 100) invalid('gross_margin_pct 必须在 0~100');
  if (!Array.isArray(c.fixedItems)) invalid('fixed_items 必须是数组');
  for (const it of c.fixedItems) {
    if (!it || typeof it.key !== 'string' || !Number.isFinite(Number(it.fen)) || Number(it.fen) < 0) invalid('fixed_items 的金额必须是非负数（分）');
  }
  for (const it of (c.varItems || [])) {
    if (!it || !Number.isFinite(Number(it.pct)) || Number(it.pct) < 0 || Number(it.pct) > 100) invalid('var_items 的比例必须在 0~100');
  }
  for (const it of (c.buildItems || [])) {
    if (!it || !Number.isFinite(Number(it.fen)) || Number(it.fen) < 0) invalid('build_items 的金额必须是非负数（分）');
  }
  if (!Number.isFinite(Number(c.targetProfitFen)) || Number(c.targetProfitFen) < 0) invalid('target_profit_fen 不能为负');
}

function calcSandbox(payload) {
  const p = payload || {};
  if (p.action === 'matrix') {
    const arr = Array.isArray(p.clean_array) ? p.clean_array : [];
    if (!arr.length || arr.length > 1000) invalid('matrix.clean_array 需 1~1000 个 clean 参数');
    // 矩阵分支的每一行已是 clean（camelCase），逐行真算；非法行给 null 并记录原因
    const rows = arr.map((c, i) => {
      try {
        checkSandboxClean(c);
        return seed.engineSandbox.calcSandbox(c);
      } catch (e) {
        return null;
      }
    });
    return {
      client_request_id: p.client_request_id || '',
      engine_version: seed.engineSandbox.ENGINE_VERSION || 'm2-1.2.0',
      bands_version: indicatorRef.BANDS_VERSION,
      rows: rows,
      rejected: [],
    };
  }
  const clean = sandboxCleanOf(p);
  checkSandboxClean(clean);
  const r = seed.engineSandbox.calcSandbox(clean);
  const out = Object.assign({ shop_id: DEMO_SHOP_ID, client_request_id: p.client_request_id || '' }, r);
  if (clean.mode === 'reverse') out.reverse = seed.engineSandbox.calcSandboxReverse(clean);
  out.engine_version = seed.engineSandbox.ENGINE_VERSION || 'm2-1.2.0';
  out.bands_version = indicatorRef.BANDS_VERSION;
  return out;
}

function savePlan(payload) {
  const plan = (payload && payload.plan) || {};
  const name = String(plan.name || '').trim();
  if (!name) invalid('方案名必填');
  const paramJson = plan.param_json || {};
  const clean = sandboxCleanOf(paramJson);
  checkSandboxClean(clean);
  const snapshot = seed.engineSandbox.calcSandbox(clean);
  if (clean.mode === 'reverse') snapshot.reverse = seed.engineSandbox.calcSandboxReverse(clean);
  let id = plan.sandbox_id || '';
  if (!id) { seq += 1; id = 'demo_plan_' + seq; }
  const rec = {
    sandbox_id: id, sandbox_type: plan.sandbox_type || 'site_sim', name: name,
    param_json: paramJson, result_snapshot_json: snapshot,
    engine_version: seed.engineSandbox.ENGINE_VERSION || 'm2-1.2.0', updated_at: Date.now(),
  };
  const idx = plans.findIndex((x) => x.sandbox_id === id);
  if (idx >= 0) plans[idx] = rec; else plans.push(rec);
  return { plan_id: id, sandbox_id: id, version: 1 };
}

function getPlan() {
  return { list: clone(plans) };
}

// ===== 菜品复盘：🔴 R1017 示范店放开四象限可测（本地样例销量 + 真成本卡价格，零云调用）=====
//   口径与 cloudfunctions/getDishReview/service.js::rankReview 对齐：
//   单品总物料成本 = 销售份数 × 卡内单份标准成本；未匹配/0成本/0销量单列不归零。
function normDishName(s) {
  let x = String(s == null ? '' : s).trim();
  try { x = x.normalize('NFKC'); } catch (e) { /* 老运行时忽略 */ }
  return x;
}
function localRank(sales, cards) {
  const byName = new Map();
  for (const c of (cards || [])) {
    const n = normDishName(c.name);
    if (n && !byName.has(n)) byName.set(n, c);
  }
  const agg = new Map();
  for (const s of (sales || [])) {
    const k = normDishName(s.dish_key);
    if (!k) continue;
    const a = agg.get(k) || { qty: 0, amountFen: 0 };
    a.qty += Number(s.qty) || 0;
    a.amountFen += Number(s.amount) || 0;
    agg.set(k, a);
  }
  const ranked = [], unmatched = [], noCost = [], zeroQty = [];
  for (const [k, a] of agg) {
    const card = byName.get(k);
    if (!card) { unmatched.push({ dish_key: k, name: k, qty: a.qty, amountFen: a.amountFen, suggest: null }); continue; }
    const unitCostFen = Number(card.total_cost) || 0;
    if (!(unitCostFen > 0)) { noCost.push({ dish_key: k, name: card.name, qty: a.qty, amountFen: a.amountFen, card_code: card.card_code }); continue; }
    if (!(a.qty > 0)) { zeroQty.push({ dish_key: k, name: card.name, qty: a.qty, amountFen: a.amountFen, card_code: card.card_code }); continue; }
    const totalCostFen = Math.round(a.qty * unitCostFen);
    const grossFen = a.amountFen - totalCostFen;
    ranked.push({
      dish_key: k, name: card.name, card_code: card.card_code, qty: a.qty, amountFen: a.amountFen,
      totalCostFen, grossFen, marginPct: a.amountFen > 0 ? Math.round((grossFen / a.amountFen) * 10000) / 100 : 0,
      category: card.category || '', snapshot_month: '2026-07',
    });
  }
  ranked.sort((x, y) => y.grossFen - x.grossFen);
  const totals = {
    qty: ranked.reduce((s, x) => s + x.qty, 0) + unmatched.reduce((s, x) => s + x.qty, 0),
    amountFen: ranked.reduce((s, x) => s + x.amountFen, 0) + unmatched.reduce((s, x) => s + x.amountFen, 0),
    costFen: ranked.reduce((s, x) => s + x.totalCostFen, 0),
    grossFen: ranked.reduce((s, x) => s + x.grossFen, 0),
    dishCount: ranked.length, unmatchedCount: unmatched.length, noCostCount: noCost.length,
  };
  return { ranked, unmatched, noCost, zeroQty, totals };
}
function getDishReview(payload) {
  const st = store.getState();
  const p = payload || {};
  const from = p.biz_date_from || '';
  const to = p.biz_date_to || '';
  const rows = (st.salesRows || []).filter((r) => (!from || r.biz_date >= from) && (!to || r.biz_date <= to));
  const calc = seed.calcAll(st);
  const cards = (calc.cards || []).map((c) => {
    const src = (st.cards || []).find((x) => x.card_code === c.card_code) || {};
    return { card_code: c.card_code, name: src.name || '', category: src.category || '', total_cost: c.unit_cost_fen };
  });
  // 团购套餐也作为可匹配菜品卡参与复盘（引用子卡的真实套餐成本）；销售表常用短名亦注册
  for (const cb of (calc.combos || [])) {
    const full = String(cb.name || '').trim();
    const short = full.replace(/[（(][^）)]*[）)]/g, '').trim();
    if (short) cards.push({ card_code: cb.card_code, name: short, category: '套餐', total_cost: cb.unit_cost_fen });
    cards.push({ card_code: cb.card_code, name: full, category: '套餐', total_cost: cb.unit_cost_fen });
  }
  const dineIn = rows.filter((r) => !r.platform || r.platform === 'pos');
  const dine = localRank(dineIn, cards);
  const byPlatform = {};
  const takeTotals = { qty: 0, amountFen: 0, costFen: 0, grossFen: 0, dishCount: 0, unmatchedCount: 0, noCostCount: 0 };
  const extNames = Array.from(new Set(rows.map((r) => r.platform).filter((x) => x && x !== 'pos')));
  for (const plat of extNames) {
    const r = localRank(rows.filter((x) => x.platform === plat), cards);
    byPlatform[plat] = { ranked: r.ranked, unmatched: r.unmatched, noCost: r.noCost, totals: r.totals };
    takeTotals.qty += r.totals.qty; takeTotals.amountFen += r.totals.amountFen;
    takeTotals.costFen += r.totals.costFen; takeTotals.grossFen += r.totals.grossFen;
    takeTotals.dishCount += r.totals.dishCount; takeTotals.unmatchedCount += r.totals.unmatchedCount;
    takeTotals.noCostCount += r.totals.noCostCount;
  }
  const totals = {
    qty: dine.totals.qty + takeTotals.qty, amountFen: dine.totals.amountFen + takeTotals.amountFen,
    costFen: dine.totals.costFen + takeTotals.costFen, grossFen: dine.totals.grossFen + takeTotals.grossFen,
    dishCount: dine.totals.dishCount + takeTotals.dishCount,
    unmatchedCount: dine.totals.unmatchedCount + takeTotals.unmatchedCount,
    noCostCount: dine.totals.noCostCount + takeTotals.noCostCount,
  };
  const dates = Array.from(new Set(rows.map((r) => r.biz_date))).sort();
  const matchedAmt = totals.amountFen - dine.unmatched.concat(...Object.values(byPlatform).map((x) => x.unmatched))
    .reduce((s, x) => s + x.amountFen, 0);
  // 🔴 R1017：示范店本地展开到真实原料（与生产同一纯函数），让「原料明细与理论vs实际」当场可测
  const cardsByCodeVersion = new Map();
  const latestByCode = new Map();
  const linesByRowId = new Map();
  (st.cards || []).forEach((c, idx) => {
    const rowId = 'demo_row_' + idx + '_' + c.card_code;
    const cost = (calc.cards || []).find((x) => x.card_code === c.card_code) || {};
    const doc = Object.assign({}, c, { _id: rowId, total_cost: Number(cost.unit_cost_fen) || 0,
      version: (st.versions && st.versions[c.card_code]) || 1 });
    cardsByCodeVersion.set(String(c.card_code) + '#' + doc.version, doc);
    latestByCode.set(String(c.card_code), doc);
    linesByRowId.set(rowId, (c.lines || []).map((ln) => ({
      line_type: 1, input_type: 1, material_id: ln.material,
      material_name: (((st.materials || []).find((m) => m.key === ln.material)) || {}).name || ln.material,
      quantity: Number(ln.quantity) || 0, net_unit_cost: Number(ln.net_wan) || 0,
    })));
  });
  (calc.combos || []).forEach((cb, idx) => {
    const rowId = 'demo_combo_row_' + idx + '_' + cb.card_code;
    const doc = { card_code: cb.card_code, _id: rowId, version: 1, aux_fen: 0,
      total_cost: Number(cb.unit_cost_fen) || 0 };
    cardsByCodeVersion.set(String(cb.card_code) + '#1', doc);
    latestByCode.set(String(cb.card_code), doc);
    linesByRowId.set(rowId, (cb.subs || []).map((s) => {
      const sub = (calc.cards || []).find((x) => x.card_code === s.card_code) || {};
      return { line_type: 2, input_type: 1, sub_card_ref: s.card_code, sub_version: 1,
        quantity: Number(s.quantity) || 0, net_unit_cost: Math.round((Number(sub.unit_cost_fen) || 0) * 1e2) };
    }));
  });
  const materialsById = new Map((st.materials || []).map((m) => [m.key, { material_id: m.key, name: m.name, is_virtual: false }]));
  const allRanked = dine.ranked.concat(...Object.values(byPlatform).map((x) => x.ranked || []));
  const inv = st.inventory || {};
  const actualConsumeFen = (st.switches && st.switches.inventorySwitchOn)
    ? ((Number(inv.openingFen) || 0) + (Number(inv.purchaseFen) || 0) - (Number(inv.closingFen) || 0)) : null;
  const materialUsage = expandMaterialUsage(allRanked, {
    cardsByCodeVersion, latestByCode, linesByRowId, materialsById,
    costTotalFen: totals.costFen, actualConsumeFen,
    periodMatch: false, // 示范店销量样例只覆盖阶段日期，整月盘点数不可直接相减
  });
  return {
    material_usage: materialUsage,
    material_usage_status: 'ready',
    shop_id: DEMO_SHOP_ID, tier: 'full',
    mapping: [],
    range: { from: dates[0] || '', to: dates[dates.length - 1] || '', days: dates.length,
      covered_days: dates.length, has_interval: dates.length > 1, has_unknown: false },
    dine_in: dine.ranked,
    takeaway: extNames.length ? { by_platform: byPlatform, totals: takeTotals } : null,
    unmatched: dine.unmatched.concat(...Object.values(byPlatform).map((x) => x.unmatched)),
    no_cost: dine.noCost.concat(...Object.values(byPlatform).map((x) => x.noCost)),
    dup_names: [], zero_qty: dine.zeroQty,
    totals,
    coverageA: { pct: totals.amountFen > 0 ? Math.round((matchedAmt / totals.amountFen) * 10000) / 100 : 0 },
    coverageC: { pct: 0, madeRevenueFen: totals.amountFen, buffetRevenueFen: 0, retailRevenueFen: 0, matchedMadeRevenueFen: matchedAmt },
    buffet: {
      revenueFen: 0, meals: 0, perCapitaPriceFen: 0, perCapitaCostFen: null, grossMarginPct: null,
      benchCostLowFen: 0, benchCostMidFen: 0, benchCostHighFen: 0,
      actualRatePct: null, actualFlagCode: '', actualRateText: '',
    },
    truncated: false,
    client_request_id: p.client_request_id || '',
  };
}

// ===== 深度诊断（真报告：本地镜像 assemble + 诊断引擎 + 处方层，零云调用）=====
function getDiagnosis(payload) {
  const st = store.getState();
  const m = seed.calcAll(st).monthly;
  const acc = {
    month: st.month || '2026-07',
    income_total_fen: m.incomeTotalFen,
    expense_total_fen: m.expenseTotalFen,
    gross_margin_pct: m.grossMarginRatePct,
    total_factor_real_profit_fen: m.totalFactorRealProfitFen,
    operation_ref_profit_fen: m.operationRefProfitFen,
    direct_consume_fen: m.directConsumeFen,
    fixed_items_fen: fixedItemsOf(st),
    income_items: itemsOf(st, INC_MAP),
    expense_items: itemsOf(st, EXP_MAP),
  };
  const df = (st.diagFacts && typeof st.diagFacts === 'object') ? st.diagFacts : {};
  const shop = { biz_type: 'dining', city_tier: 'tier23', diag_facts: df };
  const out = diagAssemble.assemble({ shop: shop, accounts: [acc] });
  const plan = diagActions.buildActions({ diagnosis: out.diagnosis, derived: out.derived, input: out.input });
  const mrRaw = df.member_ratio_pct;
  const mrPct = (mrRaw === null || mrRaw === undefined || mrRaw === '') ? null : Number(mrRaw);
  const mrOk = Number.isFinite(mrPct) ? mrPct : null;
  const displayObj = {
    memberRatioPct: mrOk,
    memberRatioLevel: (indicatorRef.memberRatioOf(mrOk) || {}).level || 'na',
  };
  return {
    shop_id: DEMO_SHOP_ID,
    client_request_id: (payload && payload.client_request_id) || '',
    tier: 'full',
    locked: false,
    diagnosis: out.diagnosis,
    derived: out.derived,
    basis: out.basis,
    plan: plan,
    display: displayObj,
    elapsedMs: 1,
  };
}

const handlers = {
  getShopContext: () => getShopContext(),
  getShopList: () => {
    const s0 = store.getState();
    return { shop_id: DEMO_SHOP_ID, list: [{ shop_id: DEMO_SHOP_ID, name: s0.shopName || DEMO_SHOP_NAME, remark: s0.shopRemark || '' }], free_limit: 10, used: 1, is_paid: true, hit_free_limit: false, client_request_id: '' };
  },
  payOrderList: () => ({ shop_id: DEMO_SHOP_ID, list: [], truncated: false }),
  manageShop: (p) => {
    const op = (p && p.op) || '';
    if (op === 'stats') return { shop_id: (p && p.target_shop_id) || DEMO_SHOP_ID, months: 1, truncated: false };
    if (op === 'reset') { store.reset(); resetSession(); return { shop_id: (p && p.target_shop_id) || DEMO_SHOP_ID, months: 1 }; }
    if (op === 'rename') {
      const nm = String((p && p.name) || '').trim();
      if (!nm) invalid('店名必填');
      store.patch((s) => { s.shopName = nm; });
      return { shop_id: (p && p.target_shop_id) || DEMO_SHOP_ID, name: nm };
    }
    err('示范店只有这一家虚拟店，暂不支持该操作');
  },
  payQueryEntitlement: () => ({ is_active: true, expire_at: Date.now() + 365 * 86400000, days_left: 365, source: 'demo', plans: [] }),
  getLedger: (p) => getLedger(p),
  getMonthList: () => ({ list: store.getState().monthCleared ? [] : [{ month: store.getState().month || '2026-07' }], truncated: false }),
  getAmortSchedule: (p) => getAmortSchedule(p),
  saveAsset: (p) => saveAsset(p),
  saveShopSetting: (p) => {
    store.patch((s) => {
      if (p && p.diag_facts && typeof p.diag_facts === 'object' && !Array.isArray(p.diag_facts)) {
        if (!s.diagFacts || typeof s.diagFacts !== 'object') s.diagFacts = {};
        Object.keys(p.diag_facts).forEach((k) => {
          const v = p.diag_facts[k];
          if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') s.diagFacts[k] = v;
        });
      }
      if (p && Array.isArray(p.pinned_cards)) s.pinnedCards = p.pinned_cards.slice(0, 50);
      if (p && Array.isArray(p.pinned_materials)) s.pinnedMaterials = p.pinned_materials.slice(0, 50);
      if (p && typeof p.name === 'string' && p.name.trim()) s.shopName = p.name.trim();
      if (p && typeof p.remark === 'string') s.shopRemark = p.remark;
      if (p && p.area_sqm !== undefined) {
        const a = p.area_sqm;
        s.areaSqm = (a === null || a === '') ? 0 : (Number(a) > 0 ? Math.round(Number(a) * 10) / 10 : 0);
      }
      if (p && typeof p.takeaway_params === 'string') s.takeawayParams = p.takeaway_params.slice(0, 2000);
      if (p && p.switches && typeof p.switches === 'object') {
        if (typeof p.switches.inventory === 'boolean') s.switches.inventorySwitchOn = p.switches.inventory;
        if (typeof p.switches.inventorySwitchOn === 'boolean') s.switches.inventorySwitchOn = p.switches.inventorySwitchOn;
        if (typeof p.switches.amortize === 'boolean') s.switches.amortizeSwitchOn = p.switches.amortize;
      }
      if (p && typeof p.biz_type === 'string' && indicatorRef.BIZ_KEYS.indexOf(p.biz_type) >= 0) s.bizType = p.biz_type;
      if (p && typeof p.city_tier === 'string' && indicatorRef.CITY_KEYS.indexOf(p.city_tier) >= 0) s.cityTier = p.city_tier;
    });
    return { ok: true, shop_id: DEMO_SHOP_ID };
  },
  saveLedger: (p) => {
    const st0 = store.getState();
    if (st0.isArchive && !(p && p.archive_override)) {
      const e = { code: 'ARCHIVED_LOCKED', msg: '已归档的月份不能修改，请先取消归档' };
      throw e;
    }
    store.patch((st) => {
      applyItems(st, p && p.income_items, INC_MAP, false);
      applyItems(st, p && p.expense_items, EXP_MAP, true);
      if (p && typeof p.direct_consume_fen === 'number') {
        st.directConsumeFen = Math.max(0, Math.round(p.direct_consume_fen));
      }
      if (p && p.inventory && typeof p.inventory === 'object') {
        const inv = st.inventory || {};
        if (typeof p.inventory.opening_fen === 'number') inv.openingFen = Math.max(0, Math.round(p.inventory.opening_fen));
        if (typeof p.inventory.purchase_fen === 'number') inv.purchaseFen = Math.max(0, Math.round(p.inventory.purchase_fen));
        if (typeof p.inventory.closing_fen === 'number') inv.closingFen = Math.max(0, Math.round(p.inventory.closing_fen));
        st.inventory = inv;
      }
      if (p && typeof p.stock_take_done === 'boolean') st.stockTakeDone = p.stock_take_done;
      if (p && p.staff_count !== undefined) {
        const sc = p.staff_count;
        st.staffCount = (sc === null || sc === '') ? 0 : (Number(sc) > 0 ? Math.round(Number(sc)) : 0);
      }
      st.monthCleared = false;
    });
    return { account_id: 'demo_acc_' + ((p && p.month) || '2026-07'), month: (p && p.month) || '2026-07', saved: true };
  },
  archiveMonth: (p) => {
    const month = (p && p.month) || '2026-07';
    const val = !!(p && p.archive);
    store.patch((s) => {
      s.isArchive = val;
      s.archivedAt = val ? Date.now() : 0;
    });
    return { shop_id: DEMO_SHOP_ID, month: month, is_archive: val, archived: val, need_resave: false, client_request_id: (p && p.client_request_id) || '' };
  },
  clearMonth: (p) => {
    const st0 = store.getState();
    if (st0.isArchive) {
      const e = { code: 'ARCHIVED_LOCKED', msg: '已归档的月份不能清空，请先取消归档' };
      throw e;
    }
    store.patch((s) => {
      for (const it of (s.incomeItems || [])) it.amountFen = 0;
      for (const it of (s.expenseItems || [])) it.amountFen = 0;
      s.directConsumeFen = 0;
      s.inventory = { openingFen: 0, purchaseFen: 0, closingFen: 0 };
      s.stockTakeDone = false;
      s.monthCleared = true;
    });
    return { shop_id: DEMO_SHOP_ID, month: (p && p.month) || '2026-07', cleared: true, client_request_id: (p && p.client_request_id) || '' };
  },
  checkQuota: () => {
    const n = (store.getState().cards || []).length + (store.getState().combos || []).length;
    return { user_id: 'demo_user', scope: 'cost_card', used: n, free_limit: 20, hard_limit: 200, hit_free_limit: false, hit_hard_limit: false, client_request_id: '' };
  },
  getMaterial: (p) => getMaterial(p),
  saveMaterial: (p) => saveMaterial(p),
  getCostCard: (p) => getCostCard(p),
  saveCostCard: (p) => saveCostCard(p),
  getCardVersions: (p) => getCardVersions(p),
  calcBom: (p) => calcBom(p),
  syncCostCard: (p) => syncCostCard(p),
  calcSandbox: (p) => calcSandbox(p),
  savePlan: (p) => savePlan(p),
  getPlan: () => getPlan(),
  getDiagnosis: (p) => getDiagnosis(p),
  getDishReview: (p) => getDishReview(p),
};

async function call(name, payload) {
  const fn = handlers[name];
  if (!fn) err('示范店暂不支持该操作');
  try {
    return fn(payload || {});
  } catch (e) {
    if (e && e.code) throw e;
    err('示范店暂不支持该操作');
  }
}

module.exports = { call, resetSession, DEMO_SHOP_ID, DEMO_SHOP_NAME };
