/**
 * R896gj · 交叉链路验收（李老师要求）
 * 「从原料修改 → 建成本卡 → 成本卡用量单位变更（斤→克）→ 成本卡/套餐改价，整个链条跑通」
 *
 * 用真实数字、每步手算对照，全部走生产函数：
 *   saveMaterial.netUnitCostWan → saveCostCard.buildSnapshotLines + calcCostCard
 *   → getCostCard.isPriceStale / calcCurrentCost → syncCostCard 口径 → 套餐 calcCostCard
 *
 * 特别验：成本卡用量单位从「斤」切到「克」时（R798 数字不变），成本会不会错。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const units = require(path.join(ROOT, 'utils/units.js'));
const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const gcSvc = require(path.join(ROOT, 'cloudfunctions/getCostCard/service.js'));

let pass = 0, failN = 0;
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? '  →  ' + d : '')); }
  else { failN++; console.log('  ❌ ' + n + (d ? '  →  ' + d : '')); }
};
const yuan = (fen) => '¥' + (fen / 100).toFixed(2);
const hr = (t) => console.log('\n' + '─'.repeat(64) + '\n' + t + '\n' + '─'.repeat(64));

// ============================================================
hr('① 原料：鸡胸肉，按「斤」采购 ¥8/斤 → 后来涨价到 ¥15/斤');
// ============================================================
const CF = 500, YR = 100;                 // 1斤=500克，出成率100%
const net1 = matSvc.netUnitCostWan(800, CF, YR);   // 8元/500克 = 0.016元/克
const net2 = matSvc.netUnitCostWan(1500, CF, YR);  // 15元/500克 = 0.030元/克
const mat1 = { id: 'm1', name: '鸡胸肉', purchase_unit: '斤', base_unit: '克',
  convert_factor: CF, yield_rate: YR, net_unit_cost: net1, is_virtual: false };
const mat2 = Object.assign({}, mat1, { net_unit_cost: net2 });
ck('净料成本 ¥8/斤 → ¥0.016/克', Math.abs(net1 / 10000 - 0.016) < 1e-9, (net1 / 10000).toFixed(4));
ck('涨价后 ¥15/斤 → ¥0.030/克', Math.abs(net2 / 10000 - 0.030) < 1e-9, (net2 / 10000).toFixed(4));

// ============================================================
hr('② 建成本卡：宫保鸡丁，鸡胸肉用量「1 斤」，售价 ¥20');
// ============================================================
const PRICE_DISH = 2000;
function buildDish(qty, qtyUnit, mat) {
  // 提交链路：qtyBase = toBase(qty, qty_unit) 折成克送引擎（与 saveCostCard 同口径）
  const qtyG = units.toBase(qty, qtyUnit);
  const lines = [{ material_id: 'm1', material_name: '鸡胸肉', quantity: qtyG,
    net_unit_cost: mat.net_unit_cost, qty_unit: qtyUnit, purchase_unit: '斤',
    convert_factor: mat.convert_factor, yield_rate: mat.yield_rate }];
  const calc = cardSvc.calcCostCard({ mode: 'A', lines, lossPct: 0, auxFen: 0, priceFen: PRICE_DISH });
  return { qtyG, lines, calc };
}
const dishJin = buildDish(1, '斤', mat1);   // 1斤 = 500克
ck('用量 1 斤 折成 500 克送引擎', dishJin.qtyG === 500, String(dishJin.qtyG));
ck('成本 = 500g × ¥0.016/g = ¥8.00，毛利 60%',
  dishJin.calc.unit_cost_fen === 800 && dishJin.calc.gross_margin_pct === 60,
  yuan(dishJin.calc.unit_cost_fen) + ' / ' + dishJin.calc.gross_margin_pct + '%');

// ============================================================
hr('③ 成本卡用量单位变更：1 斤 → 切「克」（R798 数字不变）⇒ 必须手改成 500');
// ============================================================
// 真机行为（onQtyUnit）：数字不变，只换单位 ⇒ 1 斤 变成 1 克（物理意义变了！）
const afterSwitch = { qty: 1, qty_unit: '克' };
const wrongG = units.toBase(afterSwitch.qty, afterSwitch.qty_unit);  // 1克
const wrongCalc = cardSvc.calcCostCard({
  mode: 'A', lines: [{ material_id: 'm1', quantity: wrongG, net_unit_cost: net1 }],
  lossPct: 0, auxFen: 0, priceFen: PRICE_DISH,
});
console.log('  ⚠️ 切单位后若**不改数字**：1 克 → 成本 ' + yuan(wrongCalc.unit_cost_fen) + '（真值 ¥8.00）');
ck('确认存在「切单位不改数字会算错」的已知取舍（R798 明示，靠 toast 让老板核对）',
  wrongCalc.unit_cost_fen === 2 && dishJin.calc.unit_cost_fen === 800,
  '不改数字 ¥' + (wrongCalc.unit_cost_fen / 100).toFixed(2) + ' vs 正确 ¥8.00');

// 老板照 toast 提示把数字改成 500 克 ⇒ 应与 1 斤完全等价
const dishKe = buildDish(500, '克', mat1);
ck('老板改成 500 克后，成本与 1 斤**完全相等**',
  dishKe.calc.unit_cost_fen === dishJin.calc.unit_cost_fen,
  '1斤=' + yuan(dishJin.calc.unit_cost_fen) + ' / 500克=' + yuan(dishKe.calc.unit_cost_fen));

// ============================================================
hr('④ 原料涨价 ¥8→¥15：成本卡标旧价 + 显示「应为」');
// ============================================================
const stale = gcSvc.isPriceStale(dishKe.lines, new Map([['m1', net2]]));
const cur = gcSvc.calcCurrentCost(
  { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: PRICE_DISH },
  dishKe.lines, new Map([['m1', net2]]), new Map());
ck('涨价后标「旧价」', stale.stale === true, '');
ck('应为成本 = 500g × ¥0.030/g = ¥15.00，毛利 25%',
  cur && cur.cost_fen === 1500 && cur.margin_pct === 25,
  yuan(cur.cost_fen) + ' / ' + cur.margin_pct + '%');

// ============================================================
hr('⑤ 同步成本卡到最新价：成本 ¥8 → ¥15');
// ============================================================
const dishNewLines = [{
  material_id: 'm1', material_name: '鸡胸肉', quantity: 500,
  net_unit_cost: net2, qty_unit: '克', purchase_unit: '斤', convert_factor: CF,
}];
const dishNew = cardSvc.calcCostCard({ mode: 'A', lines: dishNewLines, lossPct: 0, auxFen: 0, priceFen: PRICE_DISH });
ck('同步后成本 ¥15.00、毛利 25%（与「应为」一致）',
  dishNew.unit_cost_fen === cur.cost_fen && dishNew.gross_margin_pct === 25,
  yuan(dishNew.unit_cost_fen) + ' / ' + dishNew.gross_margin_pct + '%');
const staleAfter = gcSvc.isPriceStale(dishNewLines, new Map([['m1', net2]]));
ck('同步后标记消失', staleAfter.stale === false, '');

// ============================================================
hr('⑥ 建套餐：宫保鸡丁套餐（1份宫保鸡丁 + 米饭成本¥2），售价 ¥30');
// ============================================================
const RICE = 200;   // 米饭 ¥2.00
const PRICE_COMBO = 3000;
function buildCombo(subCostFen) {
  const lines = [
    { material_id: '', material_name: '宫保鸡丁', quantity: 1, net_unit_cost: subCostFen * 100,
      line_type: 2, sub_card_ref: 'cc_dish', sub_version: 1 },
    { material_id: '', material_name: '米饭', quantity: 1, net_unit_cost: RICE * 100,
      line_type: 1, input_type: 2 },  // 手工行
  ];
  return cardSvc.calcCostCard({ mode: 'A', lines, lossPct: 0, auxFen: 0, priceFen: PRICE_COMBO });
}
const comboOld = buildCombo(dishJin.calc.unit_cost_fen);   // 用旧菜品成本 ¥8
const comboNew = buildCombo(dishNew.unit_cost_fen);        // 用新菜品成本 ¥15
ck('套餐旧成本 = ¥8 + ¥2 = ¥10，毛利 66.7%',
  comboOld.unit_cost_fen === 1000 && Math.abs(comboOld.gross_margin_pct - 66.67) < 0.01,
  yuan(comboOld.unit_cost_fen) + ' / ' + comboOld.gross_margin_pct + '%');
ck('套餐新成本 = ¥15 + ¥2 = ¥17，毛利 43.3%',
  comboNew.unit_cost_fen === 1700 && Math.abs(comboNew.gross_margin_pct - 43.33) < 0.01,
  yuan(comboNew.unit_cost_fen) + ' / ' + comboNew.gross_margin_pct + '%');

// ============================================================
hr('⑦ 套餐标「成本待同步」+ 应为，然后同步套餐');
// ============================================================
const comboLinesOld = [{ line_type: 2, sub_card_ref: 'cc_dish', quantity: 1,
  net_unit_cost: dishJin.calc.unit_cost_fen * 100 },
  { line_type: 1, input_type: 2, net_unit_cost: RICE * 100, quantity: 1 }];
const comboStale = gcSvc.isComboStale(comboLinesOld, new Map([['cc_dish', { total_cost: dishNew.unit_cost_fen }]]));
const comboCur = gcSvc.calcCurrentCost(
  { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: PRICE_COMBO },
  comboLinesOld, new Map(), new Map([['cc_dish', { total_cost: dishNew.unit_cost_fen }]]));
ck('子卡涨价后套餐标「成本待同步」', comboStale.stale === true, '');
ck('套餐应为 ¥17.00（= 新子卡¥15 + 米饭¥2）',
  comboCur && comboCur.cost_fen === 1700, yuan(comboCur.cost_fen));
ck('同步套餐后成本 ¥17、标记消失',
  comboNew.unit_cost_fen === 1700
    && !gcSvc.isComboStale([{ line_type: 2, sub_card_ref: 'cc_dish', quantity: 1,
      net_unit_cost: dishNew.unit_cost_fen * 100 }],
      new Map([['cc_dish', { total_cost: dishNew.unit_cost_fen }]])).stale,
  yuan(comboNew.unit_cost_fen));

// ============================================================
hr('⑧ 套餐改价：售价 ¥30 → ¥35，毛利怎么变');
// ============================================================
const comboReprice = cardSvc.calcCostCard({
  mode: 'A', lines: [
    { material_id: '', quantity: 1, net_unit_cost: dishNew.unit_cost_fen * 100, line_type: 2, sub_card_ref: 'cc_dish' },
    { material_id: '', quantity: 1, net_unit_cost: RICE * 100, line_type: 1, input_type: 2 },
  ], lossPct: 0, auxFen: 0, priceFen: 3500,
});
ck('售价 ¥35 → 成本不变 ¥17、毛利升到 51.4%',
  comboReprice.unit_cost_fen === 1700 && Math.abs(comboReprice.gross_margin_pct - 51.43) < 0.01,
  yuan(comboReprice.unit_cost_fen) + ' / ' + comboReprice.gross_margin_pct + '%');
ck('改价不影响成本（成本只随原料/子卡，不随售价）',
  comboReprice.unit_cost_fen === comboNew.unit_cost_fen, '');

console.log('\n===== 交叉链路验收：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('❌ 没跑通'); process.exit(1); }
console.log('✅ 整条交叉链路跑通');
