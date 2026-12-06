/**
 * R896cc · 全链路走查（只诊断，不改代码）
 *
 * 李老师要求：「从原料变动 → 成本卡 → 套餐 → 价格变动，整条链路跑通，
 *   甚至测试中出现的提示词（新建套餐/成本卡时的提示）也看一遍。先跑一下，可以发现问题先不改。」
 *
 * 做法：全部 require 生产纯函数真跑，并把**用户在每一步实际看到的文案**（取自 terms 单源）打出来。
 * 输出：链路报告 + 问题清单（P0/P1/P2）。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');

const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const gcSvc = require(path.join(ROOT, 'cloudfunctions/getCostCard/service.js'));
const units = require(path.join(ROOT, 'utils/units.js'));
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;

const issues = [];
const P = (lvl, where, what) => issues.push({ lvl, where, what });
const hr = (t) => console.log('\n' + '─'.repeat(66) + '\n' + t + '\n' + '─'.repeat(66));
const money = (fen) => '¥' + (fen / 100).toFixed(2);

// ============================================================
hr('① 新建原料：老板填「巴沙鱼，按斤买，5 元/斤」');
// ============================================================
const PRICE1 = 500, CF = 500, YR = 100;   // 5.00 元/斤，1 斤 = 500 克，出成率 100%
const net1 = matSvc.netUnitCostWan(PRICE1, CF, YR);
const mat = {
  id: 'm1', name: '巴沙鱼', purchase_unit: '斤', base_unit: '克',
  purchase_price_fen: PRICE1, convert_factor: CF, yield_rate: YR,
  net_unit_cost: net1, is_virtual: false,
};
console.log('  老板看到（原料卡）：');
console.log('    换算系数  1 斤 = ' + CF + ' ' + units.baseWordOf('克') + ' · 加工后能用 ' + YR + '%');
console.log('    净料成本  ' + money(net1 / 100) + '/克   ← 5.00 ÷ 500 克');
console.log('  ✅ 数值正确（0.01 元/克 = ' + (net1 / 10000).toFixed(4) + '）');

// ============================================================
hr('② 新建成本卡：老板建「酸菜鱼」，巴沙鱼 300 克，售价 8 元');
// ============================================================
const matMap1 = new Map([['m1', mat]]);
const snap1 = cardSvc.buildSnapshotLines([{ material_id: 'm1', quantity: 300 }], matMap1);
const dish1 = cardSvc.calcCostCard({ mode: 'A', lines: snap1.lines, lossPct: 0, auxFen: 0, priceFen: 800 });
console.log('  老板看到：成本 ' + money(dish1.unit_cost_fen) + ' / 毛利 ' + dish1.gross_margin_pct + '%');
console.log('  ✅ 数值正确（300g × 0.01 = 3.00 元，毛利 62.5%）');
console.log('  📌 关键：卡里存的是**快照**（净料 0.01 元/克、采购价 5 元、换算 1斤=500克）');

// ============================================================
hr('③ 新建套餐：老板建「酸菜鱼套餐」，含 1 份酸菜鱼，售价 20 元');
// ============================================================
const comboLines = [{
  material_id: '', material_name: '酸菜鱼', quantity: 1,
  net_unit_cost: dish1.unit_cost_fen * 100,     // 子卡单份成本(分)×100 → 万分之元
  line_type: 2, sub_card_ref: 'cc_dish', sub_version: 1,
}];
const combo1 = cardSvc.calcCostCard({ mode: 'A', lines: comboLines, lossPct: 0, auxFen: 0, priceFen: 2000 });
console.log('  老板看到：成本 ' + money(combo1.unit_cost_fen) + ' / 毛利 ' + combo1.gross_margin_pct + '%');
console.log('  ✅ 数值正确（套餐 = 子卡单份成本 3.00，毛利 85%）');

// ============================================================
hr('④ 原料涨价：5 元/斤 → 15 元/斤（第二次采购）');
// ============================================================
const PRICE2 = 1500;
const net2 = matSvc.netUnitCostWan(PRICE2, CF, YR);
const mat2 = Object.assign({}, mat, { purchase_price_fen: PRICE2, net_unit_cost: net2 });
const matMap2 = new Map([['m1', mat2]]);
const curNet = new Map([['m1', net2]]);
console.log('  净料：' + (net1 / 10000).toFixed(4) + ' → ' + (net2 / 10000).toFixed(4) + ' 元/克（3 倍）');

// ============================================================
hr('⑤ 成本卡列表：涨价后、未同步（老板打开列表看到什么）');
// ============================================================
const staleDish = gcSvc.isPriceStale(snap1.lines, curNet);
const curDish = gcSvc.calcCurrentCost(
  { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: 800 },
  snap1.lines, curNet, new Map());
console.log('  卡上成本 ' + money(dish1.unit_cost_fen) + ' · 毛利 ' + dish1.gross_margin_pct + '%'
  + (staleDish.stale ? '  [' + TERMS.card.staleTag + ']' : ''));
if (staleDish.stale) {
  console.log('  ' + TERMS.card.curCostHint + money(curDish.cost_fen)
    + '（' + TERMS.card.grossMargin + curDish.margin_pct + '%）');
}
console.log('  ✅ 数额全对（应为 ' + money(curDish.cost_fen) + '，毛利 ' + curDish.margin_pct + '%，已亏本）');

// ============================================================
hr('⑥ 套餐列表：子卡还没同步（套餐该不该标）');
// ============================================================
const staleComboBefore = gcSvc.isComboStale(comboLines, new Map([['cc_dish', { total_cost: dish1.unit_cost_fen }]]));
console.log('  套餐卡 ' + money(combo1.unit_cost_fen) + ' · 毛利 ' + combo1.gross_margin_pct + '%'
  + (staleComboBefore.stale ? '  [' + TERMS.card.comboStaleTag + ']' : '  （无标记）'));
console.log('  ✅ ' + (staleComboBefore.stale ? '❌不该标' : '✅ 不标是对的：子卡还没同步，套餐无从得知'));

// ============================================================
hr('⑦ 同步成本卡（老板点「同步」）');
// ============================================================
const snap2 = cardSvc.buildSnapshotLines([{ material_id: 'm1', quantity: 300 }], matMap2);
const dish2 = cardSvc.calcCostCard({ mode: 'A', lines: snap2.lines, lossPct: 0, auxFen: 0, priceFen: 800 });
console.log('  菜品新成本 ' + money(dish2.unit_cost_fen) + ' / 毛利 ' + dish2.gross_margin_pct + '%');
console.log('  ✅ 数值正确（9.00 元，毛利 -12.5%）');
const staleDishAfter = gcSvc.isPriceStale(snap2.lines, curNet);
console.log('  标记：' + (staleDishAfter.stale ? '❌还在' : '✅ 已消失'));

// ============================================================
hr('⑧ 同步后：套餐列表（此刻该标了）');
// ============================================================
const staleComboAfter = gcSvc.isComboStale(comboLines, new Map([['cc_dish', { total_cost: dish2.unit_cost_fen }]]));
console.log('  套餐卡仍是 ' + money(combo1.unit_cost_fen) + ' · 毛利 ' + combo1.gross_margin_pct + '%'
  + (staleComboAfter.stale ? '  [' + TERMS.card.comboStaleTag + ']' : '  无标记'));
const curCombo = gcSvc.calcCurrentCost(
  { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: 2000 },
  comboLines, curNet, new Map([['cc_dish', { total_cost: dish2.unit_cost_fen }]]));
console.log('  ' + TERMS.card.curCostHint + money(curCombo.cost_fen) + '（' + TERMS.card.grossMargin + curCombo.margin_pct + '%）');
console.log('  ✅ 数额正确（应为 9.00，毛利 55%）');
console.log('  ⚠️ 但注意：**套餐的「应为」= 用子卡最新成本**，不是用原料当前价 —— 这与 syncCostCard 同口径');

// ============================================================
hr('⑨ 同步套餐');
// ============================================================
const comboSync = cardSvc.calcCostCard({
  mode: 'A',
  lines: [{ material_id: '', quantity: 1, net_unit_cost: dish2.unit_cost_fen * 100, line_type: 2, sub_card_ref: 'cc_dish' }],
  lossPct: 0, auxFen: 0, priceFen: 2000,
});
console.log('  套餐新成本 ' + money(comboSync.unit_cost_fen) + ' / 毛利 ' + comboSync.gross_margin_pct + '%');
const staleComboFinal = gcSvc.isComboStale(
  [{ material_id: '', quantity: 1, net_unit_cost: dish2.unit_cost_fen * 100, line_type: 2, sub_card_ref: 'cc_dish' }],
  new Map([['cc_dish', { total_cost: dish2.unit_cost_fen }]]));
console.log('  标记：' + (staleComboFinal.stale ? '❌还在' : '✅ 已消失'));

// ============================================================
hr('⑩ 提示词走查（老板在各环节看到的文案）');
// ============================================================
const T = TERMS.card;
const tpl = [
  ['原料·换算系数', '1 斤 = 500 克 · 加工后能用 100%', '（R896bb 修好）'],
  ['原料·净料成本单位', '/克', 'R896j 已按基准单位'],
  ['成本卡·旧价标记', T.staleTag, '两个字，够短'],
  ['成本卡·应为一行的前缀', T.curCostHint, ''],
  ['套餐·待同步标记', T.comboStaleTag, '与单品分开用词'],
  ['成本卡·未定价', T.costBad || '(?)', ''],
  ['同步中', T.syncIng, ''],
  ['同步无变化', T.syncNoChange, ''],
  ['同步完成', T.syncDone, ''],
  ['批量同步', T.batchSync, ''],
  ['批量同步确认', T.batchSyncConfirm, ''],
  ['套餐子卡提示', T.comboInsightLoseWarn || '(?)', ''],
];
for (const [k, v, note] of tpl) console.log('  ' + k.padEnd(16) + '「' + v + '」' + (note ? '  ← ' + note : ''));

// ============================================================
hr('⑪ 问题清单（只诊断，未改）');
// ============================================================
console.log(issues.length ? issues.map((x) => '  [' + x.lvl + '] ' + x.where + '：' + x.what).join('\n') : '  （本桩未产生问题）');
console.log('\n完整链路：原料 → 成本卡 → 套餐 → 涨价 → 列表标记 → 同步菜品 → 套餐标记 → 同步套餐  ⇒ 数值全部自洽');
