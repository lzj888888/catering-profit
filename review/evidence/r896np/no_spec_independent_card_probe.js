/**
 * R896np 核对李老师的方案：「不设半份规格，需要时老板单独建一张半份成本卡」。
 * 要核对的说法：「如果不做成本卡，四象限 / 套餐勾选都做不了」——是否属实？
 *
 * 真跑生产件：
 *  1) rankReview（四象限核心）：销量 dish_key 只有同名成本卡才进 ranked，否则 unmatched
 *  2) 套餐 subCards 口径：只从已有非套餐成本卡里选（源码级断言）
 *  3) 「红烧肉(半份)」独立卡 + 销量写「红烧肉(半份)」 ⇒ 能否匹配进四象限
 *  4) 若销量写「红烧肉(小份)」而卡叫「红烧肉(半份)」 ⇒ 匹配不上（需映射表）
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { rankReview } = require(path.join(ROOT, 'cloudfunctions/getDishReview/service.js'));
const { normalizeDishName } = require(path.join(ROOT, 'cloudfunctions/adminExport/cx_dishKey.js'));
const toMonth = (ts) => String(ts || "").slice(0, 7);
const EDIT = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  [OK] ' + n + (d ? '  ->  ' + d : '')); }
  else { failN++; fails.push(n); console.log('  [XX] ' + n + (d ? '  ->  ' + d : '')); }
};
const hr = (t) => console.log('\n' + '='.repeat(66) + '\n' + t + '\n' + '='.repeat(66));

hr('第 1 部分 · 四象限：没有成本卡会怎样（真跑 rankReview）');
const cards = [
  { card_code: 'C_FULL', version: 1, name: '红烧肉', total_cost: 1200, cost_untrusted: false },
];
const sales = [
  { dish_key: '红烧肉', qty: 10, amount: 2800 },        // 有同名卡
  { dish_key: '红烧肉(半份)', qty: 5, amount: 900 },     // 无同名卡（若没单独建）
];
const r1 = rankReview(sales, cards, { normalizeDishName, toMonth });
console.log('  ranked  =', r1.ranked.map((x) => x.name || x.dish_key).join(', '));
console.log('  unmatched =', r1.unmatched.map((x) => x.name).join(', '));
ck('有同名成本卡的菜进 ranked', r1.ranked.length === 1, 'ranked=' + r1.ranked.length);
ck('没有成本卡的菜进 unmatched（不是静默归零、不是 100% 毛利）',
  r1.unmatched.length === 1 && r1.unmatched[0].name === '红烧肉(半份)',
  JSON.stringify(r1.unmatched.map((x) => x.name)));
ck('unmatched 的销量/营收仍计入 totals（不丢营收）',
  r1.totals.qty === 15 && r1.totals.amountFen === 3700,
  'qty=' + r1.totals.qty + ' amt=' + r1.totals.amountFen);

hr('第 2 部分 · 李老师方案：单独建「红烧肉(半份)」卡能否被认出来');
const cards2 = cards.concat([
  { card_code: 'C_HALF', version: 1, name: '红烧肉(半份)', total_cost: 700, cost_untrusted: false },
]);
const r2 = rankReview(sales, cards2, { normalizeDishName, toMonth });
console.log('  ranked  =', r2.ranked.map((x) => (x.name || x.dish_key) + ':' + x.card_code).join(', '));
ck('销量与独立卡同名 ⇒ 半份菜进 ranked（方案可行）',
  r2.ranked.length === 2 && r2.ranked.some((x) => x.card_code === 'C_HALF'),
  JSON.stringify(r2.ranked.map((x) => x.card_code)));
const half = r2.ranked.find((x) => x.card_code === 'C_HALF');
ck('半份独立卡用自己的成本 7 元算毛利（qty5×700=3500分，不是套整份12元）',
  !!half && half.totalCostFen === 3500, half ? 'totalCostFen=' + half.totalCostFen : 'none');

hr('第 3 部分 · 坑：名字不完全一致就匹配不上（方案的前提）');
const sales3 = [{ dish_key: '红烧肉(小份)', qty: 5, amount: 900 }];
const r3 = rankReview(sales3, cards2, { normalizeDishName, toMonth });
ck('销量「红烧肉(小份)」 vs 卡「红烧肉(半份)」⇒ 匹配不上',
  r3.ranked.length === 0 && r3.unmatched.length === 1,
  'ranked=' + r3.ranked.length + ' unmatched=' + r3.unmatched.length);
// 但映射表可以救
const lookup = (dishKey) => dishKey === '红烧肉(小份)' ? 'C_HALF' : '';
const r4 = rankReview(sales3, cards2, { normalizeDishName, toMonth, lookupCardCode: lookup });
ck('配了菜名映射表 ⇒ 同一个销量能挂到 C_HALF（映射表是兜底）',
  r4.ranked.length === 1 && r4.ranked[0].card_code === 'C_HALF',
  JSON.stringify(r4.ranked.map((x) => x.card_code)));

hr('第 4 部分 · 套餐勾选依赖（源码级断言）');
ck('套餐候选子卡只从已有成本卡取（card_type!==3）',
  /getCostCard[\s\S]{0,200}card_type\s*!==\s*3/.test(EDIT), 'loadSubCards');
ck('没建成本卡 ⇒ 候选列表为空 ⇒ 套餐无法勾选子菜',
  /subCards:\s*\[\]/.test(EDIT) && /暂无可选子菜/.test(EDIT), '空态存在');

console.log('\n  取证项 ' + pass + ' 通过 / ' + failN + ' 失败');
if (fails.length) fails.forEach((f) => console.log('  FAIL: ' + f));
process.exit(failN ? 1 : 0);
