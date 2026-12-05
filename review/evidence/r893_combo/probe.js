// R893 探针：验证套餐建卡时成本固化 + 团购口径场景。全部 require 生产单源。
const co = require('../../../cloudfunctions/saveCostCard/cx_comboDerive.js');
const gr = require('../../../utils/grouponDerive.js');
const amt = require('../../../utils/amountInput.js');

function show(t, o) { console.log('\n=== ' + t + ' ==='); console.log(JSON.stringify(o, null, 2)); }

// A. 套餐建卡：5 个子菜成本，buildComboLines 把每个子菜成本锁进明细行
const sub5 = [
  { card_code:'A', name:'宫保鸡丁', unit_cost_fen:980, quantity:1, version:3 },
  { card_code:'B', name:'米饭',     unit_cost_fen:120, quantity:2, version:1 },
  { card_code:'C', name:'例汤',     unit_cost_fen:200, quantity:1, version:2 },
  { card_code:'D', name:'餐位费',   unit_cost_fen:0,   quantity:1, version:1 },
  { card_code:'E', name:'茶水',     unit_cost_fen:50,  quantity:1, version:1 },
];
show('A 套餐建卡 buildComboLines（5 子菜成本固化）', co.buildComboLines(sub5));

// B. 团购页取的是套餐卡 total_cost_fen（已锁定值）——模拟 65 元团购价 / 6% 佣金 / 推广费 3 元
const comboCost = 1470; // 假设套餐卡落库 total_cost = 14.70
show('B 团购试算（佣金基数=团购价）', gr.calcGrouponOrder({ priceFen:6500, costFen:comboCost, ratePct:6, promoFen:300, dineFen:0 }));

// C. 佣金率误填：0.06 当 6% / 6% 带符号
show('C1 佣金率填 0.06（想表达6%）', gr.calcGrouponOrder({ priceFen:6500, costFen:comboCost, ratePct:0.06, promoFen:0, dineFen:0 }));
show('C2 佣金率填 6（正确）', gr.calcGrouponOrder({ priceFen:6500, costFen:comboCost, ratePct:6, promoFen:0, dineFen:0 }));
show('C3 AmountInput 判 6% / 0.06', { pct6: amt.classifyAmount('6%'), pct006: amt.classifyAmount('0.06') });

// D. 堂食挂牌价对比：填 188 / 不填
show('D1 填堂食挂牌价188', gr.calcGrouponOrder({ priceFen:6500, costFen:comboCost, ratePct:6, promoFen:0, dineFen:18800 }));
show('D2 不填堂食挂牌价', gr.calcGrouponOrder({ priceFen:6500, costFen:comboCost, ratePct:6, promoFen:0, dineFen:0 }));

// E. 子卡引用失效（软删/非本店/引套餐）
show('E judgeComboRef 三种失效', {
  null: co.judgeComboRef({sub_card_ref:'X'}, null),
  deleted: co.judgeComboRef({sub_card_ref:'X'}, {is_deleted:true, card_type:1}),
  nested: co.judgeComboRef({sub_card_ref:'X'}, {is_deleted:false, card_type:3}),
  ok: co.judgeComboRef({sub_card_ref:'X'}, {is_deleted:false, card_type:1, card_code:'X'}),
});

// F. 套餐明细成本 vs 真实成本差额（辅料/损耗）
show('F comboInsight 有辅料损耗', co.comboInsight(sub5, 6500, 2000));
