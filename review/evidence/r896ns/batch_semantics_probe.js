// review/evidence/r896ns/batch_semantics_probe.js
// 目的：用生产引擎真跑证明「整锅模式（mode B）下 quantity 是整锅投料量，不是单份量」，
//      而导出卡现在把它当「投料用量」印出来、未标口径 ⇒ 会误导厨房。
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const S = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));

let pass = 0, failN = 0;
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' ｜ ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' ｜ ' + detail : '')); }
}

console.log('=== 整锅 vs 单份 的 quantity / 成本语义 ===');
// 场景：卤一锅，盐 500g（整锅），一锅出 40 份，盐净料单价 1 元/100g ⇒ 万分之元 100
const lines = [
  { quantity: 500, net_unit_cost: 100 },  // 盐 500g/锅
  { quantity: 2000, net_unit_cost: 300 }, // 肉 2000g/锅
];
const A = S.calcCostCard({ mode: 'A', lines, auxFen: 0, lossPct: 0 });
const B = S.calcCostCard({ mode: 'B', lines, auxFen: 0, lossPct: 0, batchOutput: 40 });

console.log('  单份模式(mode A) 单份成本 =', (A.unit_cost_fen / 100).toFixed(2), '元');
console.log('  整锅模式(mode B) batchTotal =', B.batch_total_fen != null ? (B.batch_total_fen / 100).toFixed(2) + ' 元' : 'null',
  '｜摊到单份 =', (B.unit_cost_fen / 100).toFixed(2), '元');

ck('mode B 的 batchTotal 是整锅总额（> 单份×40 的近似）',
  B.batch_total_fen != null && B.batch_total_fen === A.unit_cost_fen,
  'batchTotal=' + B.batch_total_fen + ' A=' + A.unit_cost_fen);
ck('mode B 的单份成本 = 整锅 ÷ 40',
  B.unit_cost_fen === Math.round(B.batch_total_fen / 40),
  B.unit_cost_fen + ' vs ' + Math.round(B.batch_total_fen / 40));

// 关键：引擎回传的 lines 里 quantity 有没有被除
const qB = B.lines && B.lines[0] ? B.lines[0].quantity : null;
console.log('  整锅模式回传 lines[0].quantity =', qB);
ck('【核心】mode B 回传的 quantity 仍是整锅量 500g（未被除以 40）',
  qB === 500,
  'quantity=' + qB + '（若为 12.5 则是单份量）');

// 导出层怎么用它
const R = require(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'));
const built = R.buildRecipeCard({
  card: { name: '卤味（一锅出40份）' },
  lines: [{ material_name: '盐', quantity: 500, net_unit_cost: 100, purchase_price: 100, yield_rate: 100, purchase_unit: '克' }],
  paid: false, stamp: 0, dataDate: '', exportDate: '',
});
const qtyCell = built.body.find((r) => r[0] === '盐');
console.log('  导出卡里盐那一行 =', JSON.stringify(qtyCell));
ck('【核心】导出卡把 500 原样印在「投料用量」列，且表头未标单份/整锅',
  !!qtyCell && qtyCell[2] === 500,
  '用量列=' + (qtyCell ? qtyCell[2] : 'n/a'));
ck('导出表头未标注口径（无"每人份/整锅/一锅出"字样）',
  !/每人份|单份|整锅|一锅出|每份/.test(R.FREE_HEADER.join('|')),
  R.FREE_HEADER.join('|'));

console.log('\n取证项 ' + pass + ' 通过 / ' + failN + ' 失败');
console.log('说明：整锅模式下把整锅量当"投料用量"印给厨房，若不加口径标注，厨师会按一份量理解。');
process.exit(failN ? 1 : 0);
