// utils/demo/seed.js —— 示范店 canonical seed（R969 三司终裁）
//
// 🔴 这不是 seed_data.js 的搬运：S1/S3/S4 是三份独立验收场景，直接拼成「同一家店」
//    会算出 9,160（月度账）与 13,900（沙盘）两个互相打架的利润（豆包 R969 实锤）。
//    本文件另立一份**同店同账自洽**的示范店数据，所有结果由前端同步的三份生产纯引擎派生，
//    绝不写死任何计算结果。金额一律「分」整数。
//
// 闭合关系（收入 640,000 分 = 6,400 元? 不，64,000 元 = 6,400,000 分）：
//   收入 64,000 元 − 食材 22,000 元 − 费用 32,840 元 = 经营参考利润 9,160 元
//   沙盘：变动率 45%（食材 35% + 营销 10%）× 64,000 = 28,800 = 食材 22,000 + 营销变动 6,800
//         固定成本 = 费用 32,840 − 营销变动 6,800 = 26,040
//         ⇒ 保本 26,040 ÷ 55% = 47,345.45；目标(15,000) = 74,618.18
//   房租改 8,000 → 10,000：固定成本 +2,000 ⇒ 利润 9,160 → 7,160，沙盘同步跟随。
const engineMonthly = require('./engine_monthly');
const engineBom = require('./engine_bom');
const engineSandbox = require('./engine_sandbox');
const comboDerive = require('./combo_derive');

const SEED_VERSION = 'demo_20261225_r969_v1';
const RULES_VERSION = 'cash_v2';

// 收入 10 项（S1 同口径，元→分）
const INCOME_ITEMS = [
  { item_key: 'income_dine_cash', item_name: '现金', amountFen: 800000 },
  { item_key: 'income_dine_wepay', item_name: '微信支付宝', amountFen: 2500000 },
  { item_key: 'income_dine_stored', item_name: '储值消费', amountFen: 500000 },
  { item_key: 'income_dine_groupon', item_name: '团购券核销', amountFen: 300000 },
  { item_key: 'income_dine_credit', item_name: '企业挂账消费', amountFen: 200000 },
  { item_key: 'income_takeaway_goods', item_name: '商品总价', amountFen: 1800000 },
  { item_key: 'income_takeaway_pack', item_name: '打包费', amountFen: 50000 },
  { item_key: 'income_takeaway_subsidy', item_name: '商家活动补贴', amountFen: 150000 },
  { item_key: 'income_other_scrap', item_name: '废品变卖', amountFen: 20000 },
  { item_key: 'income_other_premade', item_name: '预制菜零售', amountFen: 80000 },
];

// 费用四大类 22 项（S1 同口径）；营销变动部分 6,800 元对应沙盘 10% 变动率
const EXPENSE_ITEMS = [
  { item_key: 'expense_store_rent', item_name: '房租', amountFen: 800000 },
  { item_key: 'expense_store_property', item_name: '物业', amountFen: 50000 },
  { item_key: 'expense_store_water', item_name: '水费', amountFen: 20000 },
  { item_key: 'expense_store_electric', item_name: '电费', amountFen: 80000 },
  { item_key: 'expense_store_gas', item_name: '燃气费', amountFen: 60000 },
  { item_key: 'expense_store_trash', item_name: '垃圾清运', amountFen: 10000 },
  { item_key: 'expense_store_broadband', item_name: '宽带', amountFen: 10000 },
  { item_key: 'expense_store_other', item_name: '门店其他', amountFen: 0 },
  { item_key: 'expense_labor_wage', item_name: '工资', amountFen: 1200000 },
  { item_key: 'expense_labor_social', item_name: '社保', amountFen: 150000 },
  { item_key: 'expense_labor_dorm', item_name: '住宿', amountFen: 80000 },
  { item_key: 'expense_labor_meal', item_name: '工作餐', amountFen: 50000 },
  { item_key: 'expense_labor_uniform', item_name: '工服', amountFen: 20000 },
  { item_key: 'expense_labor_other', item_name: '人工其他', amountFen: 0 },
  { item_key: 'expense_market_takeout_commission', item_name: '外卖平台佣金', amountFen: 360000, variable: true },
  { item_key: 'expense_market_takeout_delivery', item_name: '外卖配送费', amountFen: 120000, variable: true },
  { item_key: 'expense_market_takeout_subsidy', item_name: '外卖活动补贴', amountFen: 150000, variable: true },
  { item_key: 'expense_market_takeout_delivery_sub', item_name: '配送服务费', amountFen: 30000, variable: true },
  { item_key: 'expense_market_takeout_promote', item_name: '外卖推广费', amountFen: 44000, variable: false },
  { item_key: 'expense_market_groupbuy_commission', item_name: '团购平台佣金', amountFen: 20000, variable: true },
  { item_key: 'expense_market_other', item_name: '营销其他', amountFen: 0 },
  { item_key: 'expense_other_bookkeeping', item_name: '记账费', amountFen: 30000 },
  { item_key: 'expense_other_misc', item_name: '其他支出', amountFen: 0 },
];

// 原料库 20 条（原 5 条 S3 锚点口径一字不动，新增 15 条真实中餐常用原料让老板可试算）
const MATERIALS = [
  { key: 'chicken', name: '鸡胸肉', unit: '斤', purchase_price_fen: 1500, convert_factor: 500, yield_pct: 90 },
  { key: 'peanut', name: '花生米', unit: '斤', purchase_price_fen: 1000, convert_factor: 500, yield_pct: 100 },
  { key: 'chili', name: '干辣椒', unit: '斤', purchase_price_fen: 2000, convert_factor: 500, yield_pct: 100 },
  { key: 'aromatics', name: '葱姜蒜', unit: '斤', purchase_price_fen: 500, convert_factor: 500, yield_pct: 100 },
  { key: 'oil', name: '调料油', unit: '斤', purchase_price_fen: 1000, convert_factor: 500, yield_pct: 100 },
  // 🔴 R1017：真实川湘小炒店常用原料（价格/换算 realism，供团购套餐与四象限试算）
  { key: 'pork_belly', name: '五花肉', unit: '斤', purchase_price_fen: 2800, convert_factor: 500, yield_pct: 90 },
  { key: 'chicken_leg', name: '鸡腿肉', unit: '斤', purchase_price_fen: 1900, convert_factor: 500, yield_pct: 85 },
  { key: 'fish', name: '巴沙鱼片', unit: '斤', purchase_price_fen: 1600, convert_factor: 500, yield_pct: 90 },
  { key: 'chili_green', name: '青椒', unit: '斤', purchase_price_fen: 600, convert_factor: 500, yield_pct: 85 },
  { key: 'green_bean', name: '四季豆', unit: '斤', purchase_price_fen: 700, convert_factor: 500, yield_pct: 85 },
  { key: 'tomato', name: '番茄', unit: '斤', purchase_price_fen: 450, convert_factor: 500, yield_pct: 90 },
  { key: 'potato', name: '土豆', unit: '斤', purchase_price_fen: 300, convert_factor: 500, yield_pct: 85 },
  { key: 'egg', name: '鸡蛋', unit: '斤', purchase_price_fen: 700, convert_factor: 500, yield_pct: 100 },
  { key: 'tofu', name: '嫩豆腐', unit: '盒', purchase_price_fen: 350, convert_factor: 300, yield_pct: 100 },
  { key: 'rice', name: '大米', unit: '斤', purchase_price_fen: 350, convert_factor: 500, yield_pct: 100 },
  { key: 'douban', name: '郫县豆瓣酱', unit: '桶', purchase_price_fen: 1800, convert_factor: 1000, yield_pct: 100 },
  { key: 'soy', name: '生抽', unit: '桶', purchase_price_fen: 1200, convert_factor: 5000, yield_pct: 100 },
  { key: 'scallion', name: '香葱', unit: '斤', purchase_price_fen: 500, convert_factor: 500, yield_pct: 85 },
  { key: 'soup_base', name: '紫菜蛋花汤料', unit: '包', purchase_price_fen: 400, convert_factor: 200, yield_pct: 100 },
  { key: 'pack_box', name: '打包盒', unit: '个', purchase_price_fen: 60, convert_factor: 1, yield_pct: 100 },
];

// 成本卡 3 张（mode A 单份；quantity 单位 g；净料成本快照由原料库实时派生）
const CARDS = [
  {
    card_code: 'demo_gongbao', name: '宫保鸡丁', category: '热菜',
    loss_pct: 5, aux_fen: 50, price_fen: 2800,
    lines: [
      { material: 'chicken', quantity: 200 },
      { material: 'peanut', quantity: 50 },
      { material: 'chili', quantity: 10 },
      { material: 'aromatics', quantity: 30 },
      { material: 'oil', quantity: 20 },
    ],
  },
  {
    card_code: 'demo_yuxiang', name: '鱼香肉丝', category: '热菜',
    loss_pct: 4, aux_fen: 50, price_fen: 2600,
    lines: [
      { material: 'chicken', quantity: 180 },
      { material: 'chili', quantity: 8 },
      { material: 'aromatics', quantity: 40 },
      { material: 'oil', quantity: 25 },
      { material: 'peanut', quantity: 30 },
    ],
  },
  {
    card_code: 'demo_peanut', name: '凉拌花生米', category: '凉菜',
    loss_pct: 3, aux_fen: 20, price_fen: 1200,
    lines: [
      { material: 'peanut', quantity: 150 },
      { material: 'chili', quantity: 5 },
      { material: 'aromatics', quantity: 20 },
      { material: 'oil', quantity: 15 },
    ],
  },
  // 🔴 R1017：新增 9 张真实川湘菜馆菜品卡（构成团购套餐的子卡，全部引用型可试算）
  {
    card_code: 'demo_huiguo', name: '回锅肉', category: '热菜',
    loss_pct: 5, aux_fen: 40, price_fen: 3400,
    lines: [
      { material: 'pork_belly', quantity: 160 }, { material: 'chili_green', quantity: 60 },
      { material: 'douban', quantity: 20 }, { material: 'aromatics', quantity: 20 }, { material: 'oil', quantity: 15 },
    ],
  },
  {
    card_code: 'demo_nongjia', name: '农家小炒肉', category: '热菜',
    loss_pct: 5, aux_fen: 40, price_fen: 3200,
    lines: [
      { material: 'pork_belly', quantity: 150 }, { material: 'chili_green', quantity: 80 },
      { material: 'douban', quantity: 15 }, { material: 'aromatics', quantity: 20 },
      { material: 'soy', quantity: 10 }, { material: 'oil', quantity: 15 },
    ],
  },
  {
    card_code: 'demo_mapo', name: '麻婆豆腐', category: '热菜',
    loss_pct: 3, aux_fen: 30, price_fen: 2200,
    lines: [
      { material: 'tofu', quantity: 300 }, { material: 'pork_belly', quantity: 40 },
      { material: 'douban', quantity: 25 }, { material: 'chili', quantity: 5 },
      { material: 'aromatics', quantity: 15 }, { material: 'oil', quantity: 15 },
    ],
  },
  {
    card_code: 'demo_siji', name: '干煸四季豆', category: '素菜',
    loss_pct: 4, aux_fen: 25, price_fen: 2200,
    lines: [
      { material: 'green_bean', quantity: 220 }, { material: 'chili', quantity: 8 },
      { material: 'aromatics', quantity: 20 }, { material: 'oil', quantity: 25 },
    ],
  },
  {
    card_code: 'demo_fanqie', name: '番茄炒蛋', category: '素菜',
    loss_pct: 3, aux_fen: 20, price_fen: 2000,
    lines: [
      { material: 'tomato', quantity: 200 }, { material: 'egg', quantity: 120 },
      { material: 'aromatics', quantity: 15 }, { material: 'oil', quantity: 20 },
    ],
  },
  {
    card_code: 'demo_rice', name: '米饭', category: '主食',
    loss_pct: 0, aux_fen: 10, price_fen: 300,
    lines: [{ material: 'rice', quantity: 150 }],
  },
  {
    card_code: 'demo_soup', name: '紫菜蛋花汤', category: '汤类',
    loss_pct: 0, aux_fen: 10, price_fen: 800,
    lines: [
      { material: 'soup_base', quantity: 20 }, { material: 'egg', quantity: 30 },
      { material: 'scallion', quantity: 10 },
    ],
  },
  {
    card_code: 'demo_lajiji', name: '辣子鸡', category: '热菜',
    loss_pct: 6, aux_fen: 50, price_fen: 3800,
    lines: [
      { material: 'chicken_leg', quantity: 220 }, { material: 'chili', quantity: 30 },
      { material: 'peanut', quantity: 30 }, { material: 'aromatics', quantity: 20 }, { material: 'oil', quantity: 30 },
    ],
  },
  {
    card_code: 'demo_shuizhu', name: '水煮鱼片', category: '热菜',
    loss_pct: 5, aux_fen: 50, price_fen: 4800,
    lines: [
      { material: 'fish', quantity: 220 }, { material: 'douban', quantity: 25 },
      { material: 'chili', quantity: 15 }, { material: 'chili_green', quantity: 50 }, { material: 'oil', quantity: 30 },
    ],
  },
];

// 套餐样例（M3.16 引用型成本卡：套餐行喂给同一个 calcCostCard）
// 🔴 R1017：COMBOS[0] 锚点原样不动；新增 3 个点评/抖音常见川湘菜馆**团购套餐**，全部引用子卡构成
const COMBOS = [
  {
    card_code: 'demo_combo_a',
    name: '双拼套餐（宫保鸡丁+凉拌花生米）',
    price_fen: 2400,
    subs: [
      { card_code: 'demo_gongbao', quantity: 1 },
      { card_code: 'demo_peanut', quantity: 1 },
    ],
  },
  {
    card_code: 'demo_groupon_2',
    name: '双人经典川菜套餐（宫保鸡丁+鱼香肉丝+麻婆豆腐+米饭2+紫菜蛋花汤）',
    price_fen: 6800,
    subs: [
      { card_code: 'demo_gongbao', quantity: 1 },
      { card_code: 'demo_yuxiang', quantity: 1 },
      { card_code: 'demo_mapo', quantity: 1 },
      { card_code: 'demo_rice', quantity: 2 },
      { card_code: 'demo_soup', quantity: 1 },
    ],
  },
  {
    card_code: 'demo_groupon_3',
    name: '三人招牌聚餐套餐（回锅肉+农家小炒肉+干煸四季豆+番茄炒蛋+汤+米饭3）',
    price_fen: 9800,
    subs: [
      { card_code: 'demo_huiguo', quantity: 1 },
      { card_code: 'demo_nongjia', quantity: 1 },
      { card_code: 'demo_siji', quantity: 1 },
      { card_code: 'demo_fanqie', quantity: 1 },
      { card_code: 'demo_soup', quantity: 1 },
      { card_code: 'demo_rice', quantity: 3 },
    ],
  },
  {
    card_code: 'demo_groupon_4',
    name: '四人欢聚宴（辣子鸡+水煮鱼片+回锅肉+鱼香肉丝+凉拌花生米+汤+米饭4）',
    price_fen: 15800,
    subs: [
      { card_code: 'demo_lajiji', quantity: 1 },
      { card_code: 'demo_shuizhu', quantity: 1 },
      { card_code: 'demo_huiguo', quantity: 1 },
      { card_code: 'demo_yuxiang', quantity: 1 },
      { card_code: 'demo_peanut', quantity: 1 },
      { card_code: 'demo_soup', quantity: 1 },
      { card_code: 'demo_rice', quantity: 4 },
    ],
  },
];

// 示范店经营补录事实（深度诊断用；与其它样例数据同属一家虚拟店的客观情况，可在补录页改）
const DIAG_FACTS = {
  revenue_trend_feel: 'same',
  rating: 4.6,
  review_trend: 'stable',
  business_district: 'stable',
  lease_months_left: 18,
  renew_increase_pct: 5,
  debt_level: 'none',
  cash_on_hand_fen: 15000000,
  monthly_repay_fen: 0,
  stored_balance_fen: 8000000,
  food_safety_event: false,
  member_ratio_pct: 28,
};

// 🔴 R1017：示范店摊销台账（真实中餐店 3 笔固定资产，月合计 366,667 分 = 3,666.67 元，
//   在「摊销台账 / 新增资产」与月报「摊销来源」可见可改；加摊销后仍为盈利店）
const ASSETS = [
  { id: 'demo_asset_fitout', name: '门店装修（80㎡）', value_fen: 12000000, total_value: 12000000,
    start_month: '2026-02', total_months: 60, mode: 'amort' },
  { id: 'demo_asset_hood', name: '油烟净化与灶具', value_fen: 3600000, total_value: 3600000,
    start_month: '2026-04', total_months: 36, mode: 'amort' },
  { id: 'demo_asset_fridge', name: '冷藏操作台与冰柜', value_fen: 2400000, total_value: 2400000,
    start_month: '2026-05', total_months: 36, mode: 'amort' },
];

// 🔴 R1017：示范店四象限阶段销量样例（堂食 pos + 外卖 meituan，含 1 条未匹配菜演示「不归零」）
const SALES_ROWS = [
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '宫保鸡丁', qty: 42, amount: 117600 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '鱼香肉丝', qty: 36, amount: 93600 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '回锅肉', qty: 30, amount: 102000 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '农家小炒肉', qty: 28, amount: 89600 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '麻婆豆腐', qty: 25, amount: 55000 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '干煸四季豆', qty: 22, amount: 48400 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '番茄炒蛋', qty: 20, amount: 40000 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '辣子鸡', qty: 18, amount: 68400 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '水煮鱼片', qty: 16, amount: 76800 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '凉拌花生米', qty: 24, amount: 28800 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '米饭', qty: 210, amount: 63000 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '紫菜蛋花汤', qty: 40, amount: 32000 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '双人经典川菜套餐', qty: 12, amount: 81600 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '三人招牌聚餐套餐', qty: 6, amount: 58800 },
  { biz_date: '2026-07-01', platform: 'pos', dish_key: '四人欢聚宴', qty: 3, amount: 47400 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '宫保鸡丁', qty: 22, amount: 57200 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '鱼香肉丝', qty: 18, amount: 43200 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '回锅肉', qty: 15, amount: 46500 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '农家小炒肉', qty: 14, amount: 42000 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '麻婆豆腐', qty: 12, amount: 24000 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '干煸四季豆', qty: 10, amount: 20000 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '番茄炒蛋', qty: 9, amount: 16200 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '辣子鸡', qty: 8, amount: 28000 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '水煮鱼片', qty: 7, amount: 31500 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '凉拌花生米', qty: 11, amount: 12100 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '米饭', qty: 95, amount: 28500 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '紫菜蛋花汤', qty: 18, amount: 14400 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '双人经典川菜套餐', qty: 9, amount: 59400 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '三人招牌聚餐套餐', qty: 4, amount: 38400 },
  { biz_date: '2026-07-15', platform: 'meituan', dish_key: '时令青菜', qty: 6, amount: 10800 },
];

const TARGET_PROFIT_FEN = 1500000; // 目标月利润 15,000 元
const VAR_RATE_PCT = 45;            // 综合变动率 45%（食材 35% + 营销 10%）
const RENT_KEY = 'expense_store_rent';
const DIRECT_CONSUME_FEN = 2200000; // 食材耗材消耗 22,000 元

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function createInitialState() {
  const st = {
    isDemo: true,
    source: 'demo',
    demo_version: SEED_VERSION,
    rules_version: RULES_VERSION,
    month: '2026-07',
    shop_name: '示范店 · 川湘小馆（虚拟）',
    shopName: '示范店 · 川湘小馆（虚拟）',
    shopRemark: '',
    // R977：营业面积（㎡，店铺设置）与本月在岗人数 —— 示范店给示例值，让月度结果页能演示坪效/人效
    areaSqm: 80,
    staffCount: 4,
    bizType: 'dining',
    cityTier: 'tier23',
    switches: { inventorySwitchOn: true, amortizeSwitchOn: true },
    takeawayParams: '',
    // R1017：期初 18,000 + 采购 24,000 − 期末 20,000 = 本月实际食材消耗 22,000（与 DIRECT_CONSUME_FEN 同口径）
    inventory: { openingFen: 1800000, purchaseFen: 2400000, closingFen: 2000000 },
    stockTakeDone: true,
    isArchive: false,
    archivedAt: 0,
    monthCleared: false,
    assets: clone(ASSETS),
    incomeItems: clone(INCOME_ITEMS),
    expenseItems: clone(EXPENSE_ITEMS),
    directConsumeFen: DIRECT_CONSUME_FEN,
    materials: clone(MATERIALS),
    cards: clone(CARDS),
    combos: clone(COMBOS),
    salesRows: clone(SALES_ROWS),
    targetProfitFen: TARGET_PROFIT_FEN,
    diagFacts: clone(DIAG_FACTS),
    pinnedCards: null,
    pinnedMaterials: [],
  };
  // 初始卡带净料成本快照（= 保存时点的原料价）：改原料价 ⇒ 卡标「旧价」，点同步才更新（与真店快照隔离同口径）
  for (const c of st.cards) {
    for (const ln of (c.lines || [])) {
      ln.net_wan = netUnitCostWan(st, ln.material);
    }
  }
  return st;
}

function netUnitCostWan(state, materialKey) {
  const m = (state.materials || []).find((x) => x.key === materialKey);
  if (!m) return 0;
  return engineBom.netUnitCostWan(m.purchase_price_fen, m.convert_factor, m.yield_pct);
}

function monthIndex(ym) { const p = String(ym || '').split('-').map(Number); return p[0] * 12 + (p[1] - 1); }
function fmtMonthIdx(idx) {
  const n = Number(idx);
  if (!Number.isFinite(n)) return '';
  const y = Math.floor(n / 12); const m = (n % 12) + 1;
  return y + '-' + (m < 10 ? '0' + m : String(m));
}
function assetValueOf(a) { return Number(a && (a.value_fen != null ? a.value_fen : a.total_value)) || 0; }
function amountForMonth(asset, month) {
  if (!asset || asset.mode === 'lump' || !asset.start_month) return 0;
  const start = monthIndex(asset.start_month);
  const naturalEnd = start + (Number(asset.total_months) || 0) - 1;
  let end = naturalEnd;
  if (asset.terminate_month) { const t = monthIndex(asset.terminate_month); if (t < naturalEnd) end = t; }
  const mi = monthIndex(month);
  if (mi < start || mi > end) return 0;
  const k = mi - start + 1, N = end - start + 1;
  const tv = assetValueOf(asset);
  const base = asset.total_months > 0 ? Math.round(tv / asset.total_months) : 0;
  if (k < N) return base;
  if (end === naturalEnd) return tv - base * (N - 1);
  return base;
}
function disposalLossForMonth(assets, month) {
  let sum = 0;
  for (const a of (assets || [])) {
    if (!a || a.mode === 'lump' || !a.start_month || !a.terminate_month) continue;
    const start = monthIndex(a.start_month);
    const naturalEnd = start + (Number(a.total_months) || 0) - 1;
    const term = monthIndex(a.terminate_month);
    if (term < start || !(term < naturalEnd) || term !== monthIndex(month)) continue;
    const paidPeriods = term - start + 1;
    const base = a.total_months > 0 ? Math.round(a.total_value / a.total_months) : 0;
    const residual = assetValueOf(a) - base * paidPeriods;
    if (residual > 0) sum += residual;
  }
  return sum;
}
function amortOfMonth(state, month) {
  const list = (state.assets || []).filter((a) => a && !a.is_deleted);
  let amort = 0; let lump = 0;
  for (const a of list) {
    if (a.mode === 'lump') { if (a.start_month === month) lump += Number(a.value_fen) || 0; }
    else amort += amountForMonth(a, month);
  }
  return { amortizeFen: amort, lumpSumFen: lump, disposalLossFen: disposalLossForMonth(list, month) };
}
function progressOf(asset, month) {
  const start = monthIndex(asset.start_month);
  const naturalEnd = start + (Number(asset.total_months) || 1) - 1;
  let end = naturalEnd;
  if (asset.terminate_month) { const t = monthIndex(asset.terminate_month); if (t < naturalEnd) end = t; }
  const mi = monthIndex(month);
  const paidMonths = mi < start ? 0 : (Math.min(mi, end) - start + 1);
  let paidFen = 0;
  for (let k = start; k <= Math.min(mi, end); k++) paidFen += amountForMonth(asset, fmtMonthIdx(k));
  const termIdx = asset.terminate_month ? monthIndex(asset.terminate_month) : null;
  const terminated = (termIdx !== null && !Number.isNaN(termIdx) && termIdx <= mi) || (naturalEnd < mi);
  return {
    paid_months: paidMonths,
    total_periods: asset.total_months,
    paid_fen: paidFen,
    remaining_fen: terminated ? 0 : (assetValueOf(asset) - paidFen),
    terminated: terminated,
    end_month: fmtMonthIdx(end),
  };
}

function buildMonthlyInput(state, monthOpt) {
  const inv = state.inventory || {};
  const month = monthOpt || state.month || '2026-07';
  const am = amortOfMonth(state, month);
  return {
    incomeItems: state.incomeItems,
    expenseItems: state.expenseItems,
    directConsumeFen: Number(state.directConsumeFen) || 0,
    amortizeFen: am.amortizeFen + am.disposalLossFen,
    lumpSumFen: am.lumpSumFen,
    inventorySwitchOn: !!(state.switches && state.switches.inventorySwitchOn),
    inventory: { openingFen: Number(inv.openingFen) || 0, purchaseFen: Number(inv.purchaseFen) || 0, closingFen: Number(inv.closingFen) || 0 },
    pendingSettlementFen: 0,
  };
}

function lineWanOf(state, ln) {
  // 快照优先（保存卡/同步时写入 net_wan）；否则实时按当前原料价派生（初始样例卡）
  if (ln && ln.net_wan != null) return Number(ln.net_wan) || 0;
  if (ln && ln.manual) return Number(ln.net_unit_cost) || 0;
  return netUnitCostWan(state, ln && ln.material);
}

function buildCardInput(state, card) {
  return {
    mode: card.mode === 'B' ? 'B' : 'A',
    lossPct: Number(card.loss_pct) || 0,
    auxFen: Number(card.aux_fen) || 0,
    priceFen: Number(card.price_fen) || 0,
    batchOutput: Number(card.batch_output) || 0,
    targetMarginPct: Number(card.target_margin_pct) || 0,
    lines: (card.lines || []).map((ln) => ({
      quantity: Number(ln.quantity) || 0,
      net_unit_cost: lineWanOf(state, ln),
      line_kind: ln.line_kind || 'main',
    })),
  };
}

// 沙盘与月度账同源：固定成本 = 当前总费用 − 营销变动部分；变动率按 45% 锁死
function buildSandboxInput(state) {
  const totalExpense = (state.expenseItems || []).reduce((s, it) => s + (Number(it.amountFen) || 0), 0);
  const variableExpense = (state.expenseItems || []).reduce(
    (s, it) => s + (it.variable ? (Number(it.amountFen) || 0) : 0), 0);
  const fixedFen = Math.max(0, totalExpense - variableExpense);
  return {
    cityTier: 2, bizType: 'chinese',
    buildItems: [],
    fixedItems: [{ key: 'demo_fixed', fen: fixedFen }],
    varItems: [{ key: 'demo_market_var', pct: 10 }],
    grossMarginPct: 100 - VAR_RATE_PCT + 10, // 100 - 55 = 45 ⇒ foodCostPct 35 + platformPct 10 = 45
    targetProfitFen: Number(state.targetProfitFen) || 0,
    expectedRevenueFen: 0,
    validDays: 30,
  };
}

function calcCombos(state, cards) {
  return (state.combos || []).map((cb) => {
    const subs = (cb.subs || []).map((sub) => {
      const c = (state.cards || []).find((x) => x.card_code === sub.card_code) || {};
      const cr = (cards || []).find((x) => x.card_code === sub.card_code) || {};
      return {
        card_code: sub.card_code, name: c.name || '', quantity: Number(sub.quantity) || 0,
        unit_cost_fen: Number(cr.unit_cost_fen) || 0, price_fen: Number(c.price_fen) || 0, version: 1,
      };
    });
    const lines = comboDerive.buildComboLines(subs);
    const r = engineBom.calcCostCard({ mode: 'A', lossPct: 0, auxFen: 0, priceFen: cb.price_fen, lines });
    const insight = comboDerive.comboInsight(subs, cb.price_fen, r.unit_cost_fen);
    return { card_code: cb.card_code, name: cb.name, price_fen: cb.price_fen, subs, insight, ...r };
  });
}

function calcAll(state) {
  const monthly = engineMonthly.calcMonthlyProfit(buildMonthlyInput(state));
  const cards = (state.cards || []).map((c) => {
    const r = engineBom.calcCostCard(buildCardInput(state, c));
    return { card_code: c.card_code, name: c.name, price_fen: c.price_fen, ...r };
  });
  const combos = calcCombos(state, cards);
  const sandbox = engineSandbox.calcSandbox(buildSandboxInput(state));
  return { monthly, cards, combos, sandbox };
}

// 唯一快照锚点：与 R969 终裁 §2 逐项对齐，供门禁锁定，防引擎/样例漂移
const ANCHORS = {
  incomeTotalFen: 6400000,
  expenseTotalFen: 3284000,
  directConsumeFen: 2200000,
  grossProfitFen: 4200000,
  grossMarginRatePct: 65.625,
  operationRefProfitFen: 916000,
  gongbao_unit_cost_fen: 975,
  gongbao_gross_profit_fen: 1825,
  gongbao_gross_margin_pct: 65.18,
  sandbox_fixed_fen: 2604000,
  sandbox_var_pct: 45,
  sandbox_break_even_fen: 4734545,
  sandbox_target_fen: 7461818,
  rentBumpProfitFen: 716000,
  combo_unit_cost_fen: 1377,
  combo_gross_fen: 1023,
  combo_margin_pct: 42.63,
  combo_customer_save_fen: 1600,
  sandboxTargetDailyFen: 248727,
  // 🔴 R1017：加摊销+盘点后示范店仍是盈利店（真实利润 5,493.33 元 > 0）
  amortizeFen: 366667,
  realProfitFen: 549333,
  materialCount: 20,
  cardCount: 12,
  comboCount: 4,
  salesRowsCount: 30,
};

// 引擎快照自检：任一锚点漂移立即返回失败明细，供门禁 fail-closed
function verifyAnchors() {
  const st0 = createInitialState();
  const r = calcAll(st0);
  const actual = {
    incomeTotalFen: r.monthly.incomeTotalFen,
    expenseTotalFen: r.monthly.expenseTotalFen,
    directConsumeFen: r.monthly.directConsumeFen,
    grossProfitFen: r.monthly.grossProfitFen,
    grossMarginRatePct: r.monthly.grossMarginRatePct,
    operationRefProfitFen: r.monthly.operationRefProfitFen,
    gongbao_unit_cost_fen: r.cards[0].unit_cost_fen,
    gongbao_gross_profit_fen: r.cards[0].gross_profit_fen,
    gongbao_gross_margin_pct: r.cards[0].gross_margin_pct,
    sandbox_fixed_fen: r.sandbox.fixed_total_fen,
    sandbox_var_pct: r.sandbox.composite_var_rate_pct,
    sandbox_break_even_fen: r.sandbox.break_even_monthly_fen,
    sandbox_target_fen: r.sandbox.target_monthly_fen,
    sandboxTargetDailyFen: r.sandbox.target_daily_fen,
    combo_unit_cost_fen: r.combos[0].unit_cost_fen,
    combo_gross_fen: r.combos[0].gross_profit_fen,
    combo_margin_pct: r.combos[0].gross_margin_pct,
    combo_customer_save_fen: r.combos[0].insight.customerSaveFen,
    amortizeFen: r.monthly.amortizeFen,
    realProfitFen: r.monthly.totalFactorRealProfitFen,
    materialCount: st0.materials.length,
    cardCount: st0.cards.length,
    comboCount: st0.combos.length,
    salesRowsCount: st0.salesRows.length,
  };
  const st2 = createInitialState();
  st2.expenseItems.find((x) => x.item_key === RENT_KEY).amountFen += 200000;
  actual.rentBumpProfitFen = calcAll(st2).monthly.operationRefProfitFen;
  const bad = [];
  for (const k of Object.keys(ANCHORS)) {
    if (actual[k] !== ANCHORS[k]) bad.push(k + ':' + actual[k] + '≠' + ANCHORS[k]);
  }
  return { ok: bad.length === 0, bad, actual };
}

module.exports = {
  verifyAnchors,
  SEED_VERSION, RULES_VERSION, RENT_KEY, VAR_RATE_PCT, ANCHORS,
  INCOME_ITEMS, EXPENSE_ITEMS, MATERIALS, CARDS, COMBOS, DIAG_FACTS, ASSETS,
  monthIndex, fmtMonthIdx, assetValueOf, amountForMonth, disposalLossForMonth, amortOfMonth, progressOf,
  createInitialState, buildMonthlyInput, buildCardInput, buildSandboxInput,
  netUnitCostWan, calcAll, engineMonthly, engineBom, engineSandbox,
};
