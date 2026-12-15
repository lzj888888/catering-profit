// R926l 外卖单均：真实场景算账探针（只跑生产单源 utils/takeawayDerive.js）
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const T = require(path.join(ROOT, 'utils/takeawayDerive.js'));

const lookup = (id) => ({ unit_cost_fen: 800, price_fen: 2000, name: '宫保鸡丁' }); // 堂食售价20元、成本8元
const base = {
  items: [{ card_id: 'C1', qty: 1 }],
  packs: [],
  params: {
    commission_mode: 'rate', commission_rate: 20,          // 平台抽佣20%
    delivery_fee_fen: 300,                                  // 配送服务费3元
    pack_fee_fen: 200,                                      // 打包费收2元
    s_user: { amount_fen: 500, payer: 'merchant' },          // 商家承担满减5元
    s_merchant: { amount_fen: 0, payer: 'merchant' },
  },
};

console.log('===== R926l 外卖单均 · 真实场景 =====');
const a = T.calcTakeawayOrder(base, lookup);
console.log('【不填实收】堂食价20元算：');
console.log('  ' + JSON.stringify(a.cash));
console.log('  accrual.available=' + a.accrual.available);

const withReceipt = JSON.parse(JSON.stringify(base));
withReceipt.params.actual_receipt_fen = 2200; // 顾客实付22元（25元标价-5满减+2打包费? 举例）
const b = T.calcTakeawayOrder(withReceipt, lookup);
console.log('【填实收22元】');
console.log('  ' + JSON.stringify(b.cash));
console.log('  accrual.available=' + b.accrual.available + '  receipt_rate=' + b.cash.receipt_rate);

// 老板能不能填出来：逐字段判断数据来源（人判，脚本只列清单）
console.log('\n===== 需老板填写的字段（逐项问：后台读得到吗？） =====');
[
  ['菜品售价 price_fen', '从成本卡自动带出（堂食价），非外卖实付'],
  ['份数 qty', '订单明细有'],
  ['佣金率 commission_rate', '美团/饿了么佣金比例，后台"费率"可见'],
  ['配送服务费 delivery_fee_fen', '账单"配送服务 fee"'],
  ['打包费 pack_fee_fen', '菜单设置的打包费'],
  ['顾客承担配送费 delivery_customer_fen', '订单支付明细'],
  ['商家承担满减 s_user/s_merchant', '竞价/活动后台，活动复杂时难拆'],
  ['推广费 promo_fen', '点金/推广后台，常按天汇总不按单'],
  ['实收 actual_receipt_fen', '账单"商家实收"或银行流水，单单选得到'],
  ['包材成本 pack_cost_fen', '需自己估算/原料卡'],
].forEach(([k, v]) => console.log('  ' + k + ' ← ' + v));
