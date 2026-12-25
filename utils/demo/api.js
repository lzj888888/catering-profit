// utils/demo/api.js —— R972 示范店「本地样例后端」（demo 模式下的云函数替身）
//
// 由 utils/api.js::call 在 demoMode 为真时调用（在 wx.cloud.callFunction 之前 return）。
// 出参形状对齐 cloudfunctions/<name>/index.js；数字由 utils/demo/seed.js + 生产纯引擎算出。
// 未接的云函数一律抛「示范店暂不支持该操作」，页面按既有 toastError 正常提示。
const store = require('./store');
const seed = require('./seed');

const DEMO_SHOP_ID = 'demo_shop';
const DEMO_SHOP_NAME = '示范店 · 川湘小馆（虚拟）';

function err(msg) {
  const e = { code: 'SYSTEM_ERROR', msg: msg };
  throw e;
}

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

function getLedger(payload) {
  const st = store.getState();
  const m = seed.engineMonthly.calcMonthlyProfit(seed.buildMonthlyInput(st));
  const month = (payload && payload.month) || '2026-07';
  const incomeTotal = m.incomeTotalFen;
  const expenseTotal = m.expenseTotalFen;
  const gm = m.grossMarginRatePct;
  return {
    shop_id: DEMO_SHOP_ID,
    month: month,
    changes: [],
    fixed_items_fen: { rent: 800000, labor: 1500000, utility: 160000 },
    account_id: 'demo_acc_2026_07',
    is_archive: false,
    archived_at: 0,
    switch_source: 'live',
    income_items: itemsOf(st, INC_MAP),
    expense_items: itemsOf(st, EXP_MAP),
    direct_consume_fen: Number(st.directConsumeFen) || 0,
    inventory: { opening_fen: 0, purchase_fen: 0, closing_fen: 0 },
    stock_take_done: false,
    opening_auto: false,
    opening_source_month: '',
    opening_prev_fen: 0,
    amortize_fen: 0,
    disposal_loss_fen: 0,
    amort_extra: { switch_on: true, this_fen: 0, remaining_periods: 0, end_month: '', after_profit_fen: null, profit_basis: 'total_factor' },
    traffic: { this_month: null, old_customer: null, member_sales_fen: null, repeat_rate_pct: null, member_ratio_pct: null, member_ratio_level: 'na' },
    lump_sum_fen: 0,
    effective_lump_sum_fen: 0,
    switches: { inventorySwitchOn: false, amortizeSwitchOn: true },
    result: {
      income_total_fen: incomeTotal,
      expense_total_fen: expenseTotal,
      material_cost_fen: m.materialCostFen,
      gross_profit_fen: m.grossProfitFen,
      gross_margin_pct: gm,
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
    indicators: [],
    three_cost: null,
    fixed_fees: null,
    rent_days_equiv: null,
    indicator_scope: { biz_type: 'chinese', city_tier: 2, is_default_scope: false },
    truncated: false,
    client_request_id: (payload && payload.client_request_id) || '',
  };
}

function getShopContext() {
  const st = store.getState();
  return {
    user_id: 'demo_user',
    shop_id: DEMO_SHOP_ID,
    shop_name: DEMO_SHOP_NAME,
    shop_remark: '',
    no_shop: false,
    switches: { inventorySwitchOn: false, amortizeSwitchOn: true },
    takeaway_params: '',
    menu_dish_count: 3,
    pinned_cards: (st.cards || []).map((c) => c.card_code),
    pinned_materials: [],
    diag_facts: {},
    is_new_shop: false,
    role: 'owner',
    is_member: false,
    client_request_id: '',
  };
}

const handlers = {
  getShopContext: () => getShopContext(),
  getShopList: () => ({ shop_id: DEMO_SHOP_ID, list: [{ shop_id: DEMO_SHOP_ID, name: DEMO_SHOP_NAME, remark: '' }], free_limit: 10, used: 1, is_paid: true, hit_free_limit: false, client_request_id: '' }),
  payQueryEntitlement: () => ({ is_active: true, expire_at: Date.now() + 365 * 86400000, days_left: 365, source: 'demo', plans: [] }),
  getLedger: (p) => getLedger(p),
  getMonthList: (p) => ({ list: [{ month: (p && p.month) || '2026-07' }], truncated: false }),
  getAmortSchedule: () => ({ lumps: [], assets: [], total_amount_fen: 0, amortize_switch_on: true, truncated: false }),
  saveShopSetting: () => ({ ok: true }),
  saveLedger: (p) => {
    store.patch((st) => {
      applyItems(st, p && p.income_items, INC_MAP, false);
      applyItems(st, p && p.expense_items, EXP_MAP, true);
      if (p && typeof p.direct_consume_fen === 'number') {
        st.directConsumeFen = Math.max(0, Math.round(p.direct_consume_fen));
      }
    });
    return { account_id: 'demo_acc_2026_07', month: (p && p.month) || '2026-07', saved: true };
  },
  checkQuota: () => ({ user_id: 'demo_user', scope: 'cost_card', used: (store.getState().cards || []).length, free_limit: 20, hard_limit: 200, hit_free_limit: false, hit_hard_limit: false, client_request_id: '' }),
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

module.exports = { call, DEMO_SHOP_ID, DEMO_SHOP_NAME };
