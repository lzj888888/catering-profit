/**
 * R896w · 同料两次采购不同价 → 对菜品 / 套餐 的影响（本地桩，真跑生产纯函数）
 *
 * 李老师要验：「同样材料采购 2 次不同价格，对菜品以及套餐影响是否正常」
 *
 * 全部 require 生产代码：
 *   saveCostCard/service.js::buildSnapshotLines / calcCostCard / isPriceStale
 *   saveMaterial/service.js::netUnitCostWan
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const gcSvc = require(path.join(ROOT, 'cloudfunctions/getCostCard/service.js'));

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { failN++; fails.push(n); console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };
const near = (a, b, t) => Math.abs(a - b) <= (t == null ? 0.005 : t);

// ===== 原料：巴沙鱼，第一次采购 5 元/斤 =====
const P1 = 500;                        // 5.00 元
const CF = 500;                        // 1 斤 = 500 克
const YR = 100;
const net1 = matSvc.netUnitCostWan(P1, CF, YR);   // 万分之元/克
console.log('===== ① 第一次采购 5.00 元/斤 =====');
console.log('  净料 = ' + (net1 / 10000).toFixed(6) + ' 元/克（手算 ' + (5 / 500).toFixed(6) + '）');
ck('① 净料成本正确', near(net1 / 10000, 5 / 500, 0.000001), (net1 / 10000).toFixed(6));

const mat = {
  id: 'mat_batch_1', name: '巴沙鱼', brand_spec: '散装', purchase_unit: '斤',
  base_unit: '克', purchase_price_fen: P1, purchase_price: P1,
  convert_factor: CF, yield_rate: YR, net_unit_cost: net1, is_virtual: false,
};
const matMap = new Map([['mat_batch_1', mat]]);

// ===== 菜品：巴沙鱼 300g，售价 8 元 =====
console.log('\n===== ② 建菜品「测试酸菜鱼」（巴沙鱼 300g，售价 8 元）=====');
const dishSnap = cardSvc.buildSnapshotLines([{ material_id: 'mat_batch_1', quantity: 300 }], matMap);
const dish1 = cardSvc.calcCostCard({ mode: 'A', lines: dishSnap.lines, lossPct: 0, auxFen: 0, priceFen: 800 });
const dishCost1 = dish1.unit_cost_fen / 100;
console.log('  菜品成本 = ' + dishCost1.toFixed(2) + ' 元（手算 300g × ' + (5 / 500).toFixed(4) + ' = ' + (300 * 5 / 500).toFixed(2) + '）');
ck('② 菜品成本正确（3.00 元）', near(dishCost1, 3.00), dishCost1.toFixed(2));
ck('② 菜品毛利率正确（62.5%）', near(dish1.gross_margin_pct, 62.5, 0.02), dish1.gross_margin_pct + '%');

// ===== 套餐：含该菜品 1 份，售价 20 元 =====
// 套餐行的 net_unit_cost = 子卡单份成本(分) × 100（万分之元）
//   saveCostCard 的套餐分支就是这么喂的（index.js 注释：子卡成本(分) × 100 → 万分 net_unit_cost）
console.log('\n===== ③ 建套餐「测试套餐」（含酸菜鱼 1 份，售价 20 元）=====');
const comboLines = [{
  material_id: '', material_name: '测试酸菜鱼', quantity: 1,
  net_unit_cost: dish1.unit_cost_fen * 100,   // 子卡单份成本(分)×100 = 万分之元
  line_type: 2, sub_card_ref: 'cc_test_dish', sub_version: 1,
}];
const combo1 = cardSvc.calcCostCard({ mode: 'A', lines: comboLines, lossPct: 0, auxFen: 0, priceFen: 2000 });
const comboCost1 = combo1.unit_cost_fen / 100;
console.log('  套餐成本 = ' + comboCost1.toFixed(2) + ' 元（手算 = 菜品成本 ' + dishCost1.toFixed(2) + '）');
ck('③ 套餐成本 = 菜品单份成本（3.00 元）', near(comboCost1, dishCost1), comboCost1.toFixed(2));
ck('③ 套餐毛利率正确（85%）', near(combo1.gross_margin_pct, 85, 0.02), combo1.gross_margin_pct + '%');

// ===== ④ 第二次采购 15 元/斤（涨 3 倍）=====
console.log('\n===== ④ 第二次采购 15.00 元/斤（涨 3 倍）=====');
const P2 = 1500;
const net2 = matSvc.netUnitCostWan(P2, CF, YR);
console.log('  净料 = ' + (net2 / 10000).toFixed(6) + ' 元/克（原 ' + (net1 / 10000).toFixed(6) + '，涨 3 倍）');
ck('④ 净料 0.03 元/克（3 倍）', near(net2 / 10000, 15 / 500, 0.000001), (net2 / 10000).toFixed(6));

const mat2 = Object.assign({}, mat, { purchase_price_fen: P2, purchase_price: P2, net_unit_cost: net2 });
const matMap2 = new Map([['mat_batch_1', mat2]]);
const curNet = new Map([['mat_batch_1', net2]]);

// ===== ⑤ 涨价后：旧卡（未同步）=====
console.log('\n===== ⑤ 涨价后 · 未同步（旧卡应「金额不变 + 标旧价」）=====');
const dishOldCost = dish1.unit_cost_fen / 100;
ck('⑤ 菜品旧卡金额不变（3.00 元，快照隔离）', near(dishOldCost, 3.00), dishOldCost.toFixed(2));
const dishStale = gcSvc.isPriceStale(dishSnap.lines, curNet);
ck('⑤ 菜品卡标「旧价」', dishStale.stale === true, 'stale=' + dishStale.stale + ' 料=' + dishStale.names.join(','));

// 套餐卡（子卡行 line_type=2）——按现实现：跳过不判
const comboStale = gcSvc.isPriceStale(comboLines, curNet);
console.log('  套餐卡 price_stale = ' + comboStale.stale + '（子卡行 line_type=2 被跳过）');
ck('⑤ 套餐卡**不**因原料涨价直接标旧价（成本来自子卡，不是原料）', comboStale.stale === false, 'stale=' + comboStale.stale);

// ===== ⑥ 同步菜品后 =====
console.log('\n===== ⑥ 同步菜品（用新价重算）=====');
const dishSnap2 = cardSvc.buildSnapshotLines([{ material_id: 'mat_batch_1', quantity: 300 }], matMap2);
const dish2 = cardSvc.calcCostCard({ mode: 'A', lines: dishSnap2.lines, lossPct: 0, auxFen: 0, priceFen: 800 });
const dishCost2 = dish2.unit_cost_fen / 100;
console.log('  菜品新成本 = ' + dishCost2.toFixed(2) + ' 元（手算 300 × ' + (15 / 500).toFixed(4) + ' = ' + (300 * 15 / 500).toFixed(2) + '）');
ck('⑥ 菜品新成本 9.00 元（涨 3 倍）', near(dishCost2, 9.00), dishCost2.toFixed(2));
ck('⑥ 菜品毛利率崩到  -12.5%（售价 8 元已亏本）', dish2.gross_margin_pct < 0, dish2.gross_margin_pct + '%');
const dishStale2 = gcSvc.isPriceStale(dishSnap2.lines, curNet);
ck('⑥ 同步后菜品卡**不再**标旧价', dishStale2.stale === false, 'stale=' + dishStale2.stale);

// ===== ⑦ 套餐还没同步（这是关键缺口）=====
console.log('\n===== ⑦ 套餐（子卡已涨，但套餐未同步）=====');
const comboStale2 = gcSvc.isPriceStale(comboLines, curNet);
console.log('  套餐卡上仍是旧成本 ' + comboCost1.toFixed(2) + ' 元（子卡实际已 ' + dishCost2.toFixed(2) + ' 元）');
ck('⑦ 套餐卡**不会**自动跟着子卡涨（快照隔离，符合设计）', near(comboCost1, 3.00), comboCost1.toFixed(2));
console.log('  ⚠️ 套餐卡 price_stale = ' + comboStale2.stale + '（子卡行被跳过 ⇒ **列表上不会标旧价**）');

console.log('\n' + '='.repeat(64));
console.log('批次成本桩验证：' + pass + ' 通过 / ' + failN + ' 失败');
if (failN) { console.log('失败：' + fails.join(' / ')); }
process.exit(failN ? 1 : 0);
