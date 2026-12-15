// R926s 自我审计：生产引擎真跑（只 require 生产单源，不抄算法、不手算）
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const T = require(path.join(ROOT, 'utils/takeawayDerive.js'));

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
const L = (over) => Object.assign({ unit_cost_fen: 800, price_fen: 2000, name: '宫保鸡丁', card_type: 1 }, over || {});
const base = () => ({ items: [{ card_id: 'C1', qty: 2 }], packs: [], params: { commission_mode: 'rate', commission_rate: 10, delivery_fee_fen: 300, pack_fee_fen: 200, s_user: { amount_fen: 500, payer: 'merchant' } } });

console.log('===== R926s 引擎真跑 =====');

// ① 实收优先：填实收后忽略逐项扣费（实收 3000 分，成本 800×2=1600 ⇒ 利润 1400）
{
  const o = base(); o.params.actual_receipt_fen = 3000;
  const r = T.calcTakeawayOrder(o, () => L());
  console.log('  实收30元: ' + JSON.stringify(r.cash));
  ok('① 实收优先：利润=实收-成本，逐项扣费不重复', r.cash.is_actual === true && r.cash.profit_fen === 3000 - 1600,
    'profit=' + r.cash.profit_fen + ' 应=1400');
  ok('①b 实收模式 accrual 不可用（两套口径不混）', r.accrual.available === false);
}

// ② 售价覆盖只在未填实收时生效
{
  const a = T.calcTakeawayOrder(base(), () => L());                       // 堂食价 20
  const b = T.calcTakeawayOrder(base(), () => L({ price_fen: 2500 }));    // 外卖实付 25
  console.log('  堂食价20: goods=' + a.cash.goods_total_fen + ' / 售价25: goods=' + b.cash.goods_total_fen);
  ok('② 售价覆盖生效（未填实收时）', b.cash.goods_total_fen === 5000 && b.cash.goods_total_fen > a.cash.goods_total_fen);
  const o = base(); o.params.actual_receipt_fen = 3000;
  const c = T.calcTakeawayOrder(o, () => L({ price_fen: 2500 }));
  ok('②b 填实收后售价不再改变利润', c.cash.profit_fen === 1400, 'profit=' + c.cash.profit_fen);
}

// ③ 负毛利进榜 / 0成本进 noCost / 0销量进 zeroQty
{
  const r = T.calcTakeawayOrder(base(), () => L({ unit_cost_fen: 3000 }));
  ok('③ 负毛利照常算出（不藏）', r.cash.profit_fen < 0, 'profit=' + r.cash.profit_fen);
  const r0 = T.calcTakeawayOrder(base(), () => L({ unit_cost_fen: 0, cost_untrusted: true }));
  console.log('  0成本卡: noCost 行数=' + (r0.noCost || []).length);
  const rz = T.calcTakeawayOrder({ items: [{ card_id: 'C1', qty: 0 }], packs: [], params: {} }, () => L());
  ok('③b 0销量不静默产生伪0%/100%毛利', rz.cash.goods_total_fen === 0 && rz.cash.receipt_rate === null);
}

// ④ fixed 模式保底不生效（红线⑦）
{
  const o = base(); o.params.commission_mode = 'fixed'; o.params.commission_fixed_fen = 500; o.params.commission_min_fen = 900;
  const r = T.calcTakeawayOrder(o, () => L());
  ok('④ fixed 模式保底 min 不生效', r.cash.commission_fen === 500, 'commission=' + r.cash.commission_fen);
}

// ⑤ 佣金基数恒为商品总价（不含打包费）
{
  const r = T.calcTakeawayOrder(base(), () => L());
  ok('⑤ 佣金=商品总价×费率（4000×10%=400，不含打包费200）', r.cash.commission_fen === 400, 'commission=' + r.cash.commission_fen);
}

// ⑥ 推广费在估算模式也扣（R926o 缺口2 的修法依据）
{
  const o = base(); o.params.promo_fen = 200;
  const a = T.calcTakeawayOrder(o, () => L());
  const b = T.calcTakeawayOrder(base(), () => L());
  ok('⑥ 推广费估算模式已扣（marginNoteEstimate 说法成立）', a.cash.receipt_fen === b.cash.receipt_fen - 200,
    a.cash.receipt_fen + ' vs ' + b.cash.receipt_fen);
}

// ⑦ 补贴 fail-closed（承担方未选不计入）
{
  const o = base(); o.params.s_user = { amount_fen: 500, payer: '' }; o.params.s_merchant = { amount_fen: 0, payer: '' };
  const a = T.calcTakeawayOrder(o, () => L());
  const b = T.calcTakeawayOrder(base(), () => L());
  // 未选承担方 ⇒ 500 补贴不计入 ⇒ 到手比"选了商家承担"多 500（fail-closed 方向）
  ok('⑦ 承担方未选 ⇒ 补贴不计入（到手反而多500）', a.cash.receipt_fen === b.cash.receipt_fen + 500,
    a.cash.receipt_fen + ' vs ' + b.cash.receipt_fen + '(选merchant)');
}

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
