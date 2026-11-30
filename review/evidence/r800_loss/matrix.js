// R800 数据审计矩阵：真跑引擎，覆盖换算 × 出成率 × 损耗率的边界组合
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { netUnitCostWan } = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const { calcCostCard } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

console.log('=== 1. 出成率边界（越界/缺失必须夹紧为100，不许 Infinity/NaN）===');
for (const [label, yr, expect] of [['100%', 100, 100], ['0%', 0, 100], ['150%', 150, 100], ['缺失', undefined, 100], ['负数', -5, 100]]) {
  const v = netUnitCostWan(10000, 1000, yr);
  const base = netUnitCostWan(10000, 1000, 100);
  ok('出成率' + label + ' ⇒ 与100%同值（夹紧，不崩）', v === base, v + ' vs ' + base);
}
console.log('\n=== 2. 换算系数边界（<=0 夹紧为1）===');
for (const [label, cf] of [['0', 0], ['负数', -5], ['缺失', undefined]]) {
  const v = netUnitCostWan(10000, cf, 100);
  const base = netUnitCostWan(10000, 1, 100);
  ok('系数' + label + ' ⇒ 与1同值', v === base, v + ' vs ' + base);
}
console.log('\n=== 3. 制作损耗率边界（validate 限 [0,100)）===');
for (const [label, lp] of [['0%', 0], ['2%', 2], ['99%', 99]]) {
  const r = calcCostCard({ mode: 'A', lossPct: lp, lines: [{ quantity: 100, net_unit_cost: 125 }] });
  ok('损耗率' + label + ' ⇒ 成本有限且为正', Number.isFinite(r.unit_cost_fen) && r.unit_cost_fen > 0, r.unit_cost_fen + ' 分');
}
console.log('\n=== 4. 三族换算：斤/个/千克 → 净料成本是否对得上 ===');
const cases = [
  { n: '件¥200/20斤(10000克)', price: 20000, cf: 10000, yr: 100, expect: 200 },
  { n: '件¥30/200个', price: 3000, cf: 200, yr: 100, expect: 1500 },
  { n: '斤¥5/80%', price: 500, cf: 500, yr: 80, expect: 125 },
];
for (const c of cases) {
  const v = netUnitCostWan(c.price, c.cf, c.yr);
  ok(c.n + ' ⇒ ' + c.expect, v === c.expect, String(v));
}
console.log('\n=== 5. 金额精度：半步不能少进1分 ===');
const half = calcCostCard({ mode: 'A', lossPct: 0, lines: [{ quantity: 0.1, net_unit_cost: 14500 }] });
ok('0.1 × 1.45元 = 14.5分 ⇒ round=15（不是14）', half.unit_cost_fen === 15, String(half.unit_cost_fen));
console.log('\n===== R800 数据矩阵：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
