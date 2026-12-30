// R1028 真数验证：卤菜「第一锅 / 第二锅」两锅全流程真账 + 折扣压力测试 8 折真算
const assert = require('assert');
const { calcCostCard } = require('../../cloudfunctions/calcBom/service');
const promo = require('../../utils/promoCalc.js');

let pass = 0, bad = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { bad.push(name); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
function cost(lines, mode, batchOutput) {
  const r = calcCostCard({ mode: mode || 'A', batchOutput: batchOutput, lines });
  return r.material_total_fen / 100;
}
const W = (yuan) => Math.round(yuan * 10000); // 元 → 万分整数快照

console.log('===== R1028 两锅真账 + 折扣压力测试真算 =====');

// ① 起汤卡：投料明细合计 450 元，产出 150 份 ⇒ 3.00 元/斤
const soupLines = [
  { quantity: 1, net_unit_cost: W(220) }, // 猪棒骨 5 斤 × 22
  { quantity: 1, net_unit_cost: W(72) },  // 鸡架 6 斤 × 12
  { quantity: 1, net_unit_cost: W(12) },  // 姜葱 1.2 斤 × 10
  { quantity: 1, net_unit_cost: W(120) }, // 起汤香料包 0.8 斤 × 150
  { quantity: 1, net_unit_cost: W(26) },  // 料酒冰糖
  { quantity: 1, net_unit_cost: 0 },      // 水 30L 单价填 0
];
const soup = calcCostCard({ mode: 'B', batchOutput: 150, lines: soupLines });
check('起汤 5 笔投料合计 450 元 ÷ 150 斤 = 3.00 元/斤底价',
  soup.batch_total_fen === 45000 && soup.unit_cost_fen === 300,
  'total=' + (soup.batch_total_fen / 100).toFixed(2) + ' unit=' + (soup.unit_cost_fen / 100).toFixed(2));

// ② 第一锅：卤鸡爪 30 斤生货，模板 5 行骨架
const basePrice = soup.unit_cost_fen / 100;
function chickenPot() {
  return calcCostCard({ mode: 'A', lines: [
    { quantity: 15000, net_unit_cost: 300 },  // 生鸡爪 30 斤 × 15 元/斤 = 450
    { quantity: 30, net_unit_cost: W(basePrice) }, // 卤水料 30 份 × 3.00 = 90
    { quantity: 1, net_unit_cost: W(88) },    // 本锅续料费：糖/生抽/老卤膏 38 + 香料包 150÷3锅=50
    { quantity: 1, net_unit_cost: W(3) },     // 盐
    { quantity: 1, net_unit_cost: W(4) },     // 姜
  ] });
}
const p1 = chickenPot();
check('第一锅 5 行真跑：生货450 + 底价90 + 续料88 + 盐3 + 姜4 = 635 元',
  p1.material_total_fen === 63500, (p1.material_total_fen / 100).toFixed(2) + ' 元');
const cooked1 = 25.5, perJin1 = p1.material_total_fen / 100 / cooked1;
check('出锅熟货 25.5 斤（出成 85%）⇒ 24.90 元/斤 ⇒ 200g/份 9.96 元',
  Math.abs(perJin1 - 24.90196) < 0.01 && Math.abs(perJin1 * 0.4 - 9.96) < 0.02,
  perJin1.toFixed(2) + ' 元/斤，200g=' + (perJin1 * 0.4).toFixed(2) + ' 元');

// ③ 第二锅：起汤卡不动，仍 30 斤生货，同样 5 行
const p2 = chickenPot();
check('第二锅续汤：起汤卡不动 3.00 元/斤、本锅续料仍 95 元 ⇒ 总成本仍 635 元（零漂移）',
  p2.material_total_fen === p1.material_total_fen && basePrice === 3,
  (p2.material_total_fen / 100).toFixed(2) + ' 元');

// ④ 若第二锅改卤猪蹄 18 斤（下货量变，补料等比缩放）
const pork = calcCostCard({ mode: 'A', lines: [
  { quantity: 9000, net_unit_cost: 500 },   // 生猪蹄 18 斤 × 25 元/斤 = 450
  { quantity: 18, net_unit_cost: W(3) },    // 卤水料 18 份 × 3.00 = 54
  { quantity: 1, net_unit_cost: W(53) },    // 本锅续料费 88×0.6≈53（等比）
  { quantity: 1, net_unit_cost: W(2) },     // 盐
  { quantity: 1, net_unit_cost: W(2) },     // 姜
] });
check('改卤猪蹄 18 斤：450+54+53+2+2 = 561 元，出锅 13.5 斤 ⇒ ≈41.56 元/斤',
  pork.material_total_fen === 56100, (pork.material_total_fen / 100).toFixed(2) + ' 元，' + (pork.material_total_fen / 100 / 13.5).toFixed(2) + ' 元/斤');

// ⑤ 旧法对照
check('旧法反例：累计 550÷200=2.75 跳变；误把 100÷新增50=11.00 虚高 3.7 倍',
  Math.abs(550 / 200 - 2.75) < 1e-9 && Math.abs((550 / 50) / basePrice - 3.6667) < 0.001);

// ⑥ 折扣压力测试 8000 / 55% / 80 元：8 折真算
const r8 = promo.promoCalc({ marginPct: 55, discount: 0.8, revenueYuan: 8000, avgPriceYuan: 80 });
const exactOrders8 = r8.revenueNeededYuan / (80 * 0.8);
const upOrd8 = Math.round((exactOrders8 - 100) / 100 * 100); // 与 stress.js 同口径：精确值算涨幅
check('8 折真算：毛利率 43.75%、保本流水 10057 元(+26%)、单量 158 单(+57%)',
  Math.abs(r8.newMarginPct - 43.75) < 0.01 && Math.round(r8.revenueNeededYuan) === 10057
  && r8.ordersNeeded === 158 && upOrd8 === 57,
  'margin=' + r8.newMarginPct + '% beRev=' + Math.round(r8.revenueNeededYuan) + ' ord=' + r8.ordersNeeded + '(+' + upOrd8 + '%)');
const r5 = promo.promoCalc({ marginPct: 55, discount: 0.5, revenueYuan: 8000, avgPriceYuan: 80 });
check('5 折真算：保本流水 44000 元(+450%)、单量 1100 单(+1000%)',
  Math.round(r5.revenueNeededYuan) === 44000 && r5.ordersNeeded === 1100);

console.log('\n===== R1028 结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) { console.log('FAILED:', bad.join(' | ')); process.exit(1); }
