// review/evidence/r896ns/two_template_consistency.js
// 审计项：同一张卡，克数表(template=gram) 与 成本卡(template=cost) 的
//   「行集合 + 用量数值」必须完全一致（两张纸不能对不上，否则厨房按错的量做菜）。
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const R = require(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'));

let pass = 0, failN = 0;
const ck = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' · ' + d : '')); } else { failN++; console.log('  ❌ ' + n + (d ? ' · ' + d : '')); } };

const CASES = [
  {
    key: '宫保鸡丁（单份）', calc_mode: 1,
    lines: [
      { material_name: '鸡腿肉', quantity: 180, purchase_unit: '斤', base_unit: '克', purchase_price: 1600, yield_rate: 95, net_unit_cost: 337 },
      { material_name: '花生米', quantity: 30, purchase_unit: '斤', base_unit: '克', purchase_price: 800, yield_rate: 100, net_unit_cost: 160 },
      { material_name: '干辣椒', quantity: 5, purchase_unit: '斤', base_unit: '克', purchase_price: 2000, yield_rate: 100, net_unit_cost: 400 },
      { material_name: '生抽', quantity: 15, purchase_unit: '瓶', base_unit: '毫升', purchase_price: 1200, yield_rate: 100, net_unit_cost: 240 },
      { material_name: '食用油', quantity: 30, purchase_unit: '桶', base_unit: '毫升', purchase_price: 8000, yield_rate: 100, net_unit_cost: 1600 },
    ],
  },
  {
    key: '猪肉炖粉条（整锅出6份）', calc_mode: 2, batch_output: 6,
    lines: [
      { material_name: '五花肉', quantity: 1500, purchase_unit: '斤', base_unit: '克', purchase_price: 1400, yield_rate: 95, net_unit_cost: 295 },
      { material_name: '粉条', quantity: 500, purchase_unit: '袋', base_unit: '克', purchase_price: 600, yield_rate: 100, net_unit_cost: 120 },
      { material_name: '大酱', quantity: 100, purchase_unit: '袋', base_unit: '克', purchase_price: 400, yield_rate: 100, net_unit_cost: 80 },
      { material_name: '盐', quantity: 15, purchase_unit: '袋', base_unit: '克', purchase_price: 200, yield_rate: 100, net_unit_cost: 4 },
    ],
  },
];

for (const c of CASES) {
  const card = { name: c.key, calc_mode: c.calc_mode, batch_output: c.batch_output,
    price_list: 3800, total_cost: 1100, gross_margin_pct: 71 };
  const cost = R.buildRecipeCard({ card, lines: c.lines, paid: true, stamp: 0, dataDate: '', exportDate: '' });
  const gram = R.buildGramCard({ card, lines: c.lines, dataDate: '', exportDate: '' });
  const cRows = cost.body.filter((r) => String(r[0]).charAt(0) !== '【');
  const gRows = gram.body.filter((r) => String(r[0]).charAt(0) !== '【');
  const strip = (s) => String(s).replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();

  ck(c.key + ' · 行数一致', cRows.length === gRows.length, cRows.length + ' vs ' + gRows.length);
  // 名称集合一致
  const cNames = cRows.map((r) => strip(r[0])).sort().join('|');
  const gNames = gRows.map((r) => strip(r[0])).sort().join('|');
  ck(c.key + ' · 行集合一致（不增不减不重命名）', cNames === gNames, cNames === gNames ? '' : (cNames + ' ≠ ' + gNames));
  // 用量逐个一致
  const cQty = cRows.map((r) => strip(r[0]) + '=' + Number(r[2])).sort().join(',');
  const gQty = gRows.map((r) => strip(r[0]) + '=' + Number(r[1])).sort().join(',');
  ck(c.key + ' · 用量数值逐个一致（同源，不各算一套）', cQty === gQty, cQty === gQty ? '' : (cQty + ' ≠ ' + gQty));
  // 整锅卡：两模板都不得把整锅量摊成单份
  if (c.calc_mode === 2) {
    const out = c.batch_output || 1;
    const anyDivided = gRows.some((r) => c.lines.every((l) => Math.abs(Number(r[1]) - l.quantity / out) < 0.001));
    ck(c.key + ' · 两模板都没把整锅量摊成单份', !anyDivided);
    ck(c.key + ' · 成本卡也未标错口径（仍写"投料用量"不写"每份"）',
      !/每份用量/.test(JSON.stringify(cost.summary)) && !/每份/.test(R.buildRecipeSheets(cost, { card, paid: true })[0].rows.join('|')));
  }
}

console.log('\n结果：' + pass + ' 通过 / ' + failN + ' 失败');
process.exit(failN ? 1 : 0);
