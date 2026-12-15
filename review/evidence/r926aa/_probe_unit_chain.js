// R926aa 跑数据核实：批量预制（mode B）→ 虚拟半成品原料 → 别的卡引用 → 单位换算全链路
// 全部调用生产模块（validate.js / service.js / utils/units.js / utils/dishTemplates.js），不手写第二套公式
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { validateInput } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'));
const svc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const units = require(path.join(ROOT, 'utils/units.js'));
const T = require(path.join(ROOT, 'utils/dishTemplates.js'));

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
const fmt = (fen) => (fen / 100).toFixed(2) + '元';

// 给模板行按常见价配原料档案（元/斤 → 万分/克 = 元/斤 × 20）
const YUAN_JIN = [
  [/牛油/, 15], [/菜籽油/, 8], [/干辣椒/, 18], [/郫县豆瓣/, 8], [/永川豆豉/, 6], [/干花椒/, 35], [/青花椒/, 40],
  [/姜/, 4], [/蒜/, 5], [/洋葱/, 2.5], [/大葱/, 2.5], [/冰糖/, 6], [/醪糟/, 4], [/高粱白酒/, 12], [/火锅香料/, 25],
  [/番茄/, 3], [/食用油/, 8], [/羊棒骨/, 8], [/羊肉/, 35], [/羊/, 30], [/白芷/, 30], [/水/, 0],
];
function priceYuanJin(name) {
  for (const [re, y] of YUAN_JIN) if (re.test(name)) return y;
  return 5;
}
function buildMats(tpl, prefix) {
  const map = new Map();
  tpl.lines.forEach((l, i) => {
    map.set(prefix + i, {
      material_id: prefix + i, name: l.line_name, purchase_unit: '斤',
      purchase_price: Math.round(priceYuanJin(l.line_name) * 2), // 分/斤
      convert_factor: 500, base_unit: '克', yield_rate: 100,
      net_unit_cost: Math.round(priceYuanJin(l.line_name) * 20), // 万分/克（净料价）
    });
  });
  return map;
}
const cardLinesFromTpl = (tpl, scale, prefix) => tpl.lines.map((l, i) => ({ material_id: prefix + i, qty: l.qty * scale, input_type: 1 }));

// ============ ① 模板自带单位：批量预制模板都有 batch_unit，取斤/毫升 ============
console.log('\n===== ① 模板（批量预制）产出单位 =====');
const tDiliao = T.getTemplate('niuyou_diliao'), tOil = T.getTemplate('huoguo_you'), tDaguo = T.getTemplate('chongqing_daguo');
const tFq = T.getTemplate('fanqie_diliao'), tLajiao = T.getTemplate('zizhi_lajiaoyou'), tFuye = T.getTemplate('fuhe_tiaoweiyou');
ok('批量预制模板（牛油底料/火锅油/番茄底料/辣椒油）都带 batch_unit=斤、mode=B',
  [tDiliao, tOil, tFq, tLajiao].every((t) => t.mode === 'B' && t.batch_unit === '斤' && Number(t.batch_output) > 0),
  [tDiliao, tOil, tFq, tLajiao].map((t) => t.tpl_key + ':' + t.batch_output + t.batch_unit).join(' / '));
ok('毫升类模板（复合调味油）batch_unit=毫升', tFuye.mode === 'B' && tFuye.batch_unit === '毫升', tFuye.batch_output + tFuye.batch_unit);
ok('打锅模板是 mode A（一锅一份，不套批量产出）', tDaguo.mode !== 'B' && tDaguo.dish_name === '重庆火锅打锅');

// ============ ② 用户场景：260 斤自制牛油底料，保存校验 → 快照 → 算成本 ============
console.log('\n===== ② 260 斤牛油底料：validate → 快照 → 算成本 → 虚拟原料 =====');
const scale260 = 26; // 模板 10 斤 × 26 = 260 斤
const preA = 'm260_';
const matsA = buildMats(tDiliao, preA);
const event260 = {
  shop_id: 'shop_demo',
  card: {
    name: '自制牛油底料', mode: 'B', calc_mode: 2,
    lines: cardLinesFromTpl(tDiliao, scale260, preA),
    batch_output: 260, batch_unit: '斤',
    loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [],
  },
  client_request_id: 'cc_probe',
};
const v260 = validateInput(event260);
ok('validate 通过且 batchUnit=斤 / batchOutput=260', v260.error === null && v260.card.mode === 'B' && v260.card.batchUnit === '斤' && v260.card.batchOutput === 260,
  v260.error ? v260.msg : JSON.stringify({ mode: v260.card.mode, batchUnit: v260.card.batchUnit, batchOutput: v260.card.batchOutput }));
const snap260 = svc.buildSnapshotLines(v260.card.lines, matsA);
ok('快照 15 行全部有 net_unit_cost / convert_factor（可算）', snap260.lines.length === 15 && snap260.lines.every((l) => l.net_unit_cost > 0 && l.convert_factor > 0), snap260.lines.length + ' 行（原料 元/斤 convert=500）');
const calc260 = svc.calcCostCard({ mode: 'B', lines: snap260.lines, auxFen: 0, lossPct: 0, batchOutput: 260, priceFen: 0, targetMarginPct: 0 });
const vm260 = svc.virtualMaterialFields(calc260.batch_total_fen, calc260.unit_cost_fen, 260, '斤');
ok('虚拟原料单位=斤（不是份）：purchase_unit=斤、convert_factor=500、base_unit=克',
  vm260.purchase_unit === '斤' && vm260.convert_factor === 500 && vm260.base_unit === '克', JSON.stringify(vm260));
ok('整批成本 → 每斤成本自洽：unit_cost_fen×260 ≈ batch_total_fen', Math.abs(calc260.unit_cost_fen * 260 - calc260.batch_total_fen) <= 260, fmt(calc260.batch_total_fen) + ' ÷ 260斤 = ' + fmt(calc260.unit_cost_fen) + '/斤');
ok('net_unit_cost = 整批成本×100 ÷ 总克数(260×500)（万分/克）',
  vm260.net_unit_cost === Math.round(calc260.batch_total_fen * 100 / (260 * 500)), vm260.net_unit_cost + ' 万分/g = ' + (vm260.net_unit_cost / 10000 * 500).toFixed(2) + '元/斤');

// ============ ③ 另一张卡（打锅）引用虚拟原料 + 单位换算 ============
console.log('\n===== ③ 新卡引用虚拟原料：斤/两/克 换算 =====');
// 虚拟原料进原料库后的档案形态（与 saveCostCard 落 shop_material 字段一致）
const vmMat = {
  material_id: 'vm_diliao_260', name: '自制牛油底料', is_virtual: true,
  purchase_unit: vm260.purchase_unit, purchase_price: vm260.purchase_price,
  convert_factor: vm260.convert_factor, base_unit: vm260.base_unit, yield_rate: 100,
  net_unit_cost: vm260.net_unit_cost,
};
// net 单位=万分之元/克 → 成本(分) = 基准克数 × net ÷ 100
const perJinFen = Math.round(500 * vmMat.net_unit_cost / 100);
const cases = [
  ['1斤', units.toBase(1, '斤'), 500],
  ['10两', units.toBase(10, '两'), 500],
  ['500克', units.toBase(500, '克'), 500],
  ['0.5斤', units.toBase(0.5, '斤'), 250],
  ['1两', units.toBase(1, '两'), 50],
];
for (const [label, baseQty, expBase] of cases) {
  ok('用量 ' + label + ' → 基准克数 ' + expBase, baseQty === expBase, 'toBase=' + baseQty);
  // 按编辑页提交形状：qty 已换算成基准克数（edit.js 提交前 toBase）
  const val = validateInput({ shop_id: 'shop_demo', card: { name: '重庆火锅打锅', mode: 'A', lines: [{ material_id: vmMat.material_id, qty: baseQty, input_type: 1 }], loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } });
  const snap = svc.buildSnapshotLines(val.card.lines, new Map([[vmMat.material_id, vmMat]]));
  const c = svc.calcCostCard({ mode: 'A', lines: snap.lines, auxFen: 0, lossPct: 0, batchOutput: 0, priceFen: 0, targetMarginPct: 0 });
  const expect = Math.round(expBase * vmMat.net_unit_cost / 100);
  ok('  → 成本按克价算：' + label + ' = ' + fmt(c.unit_cost_fen) + '（期望 ' + fmt(expect) + '）', Math.abs(c.unit_cost_fen - expect) <= 1, 'diff=' + (c.unit_cost_fen - expect));
}
ok('1斤 = 10两 = 500克 成本一致', Math.round(500 * vmMat.net_unit_cost / 100) === perJinFen, fmt(perJinFen));
ok('1斤成本 ≈ 整批每斤成本（≤1分舍入差）', Math.abs(perJinFen - calc260.unit_cost_fen) <= 1, fmt(perJinFen) + ' vs ' + fmt(calc260.unit_cost_fen));

// ============ ④ 毫升虚拟原料：复合调味油（2500ml）引用 300ml ============
console.log('\n===== ④ 毫升类：自制复合调味油 2500ml → 引用 300ml =====');
const preB = 'm2500_';
const matsB = buildMats(tFuye, preB);
const evB = { shop_id: 'shop_demo', card: { name: '自制复合调味油', mode: 'B', lines: cardLinesFromTpl(tFuye, 1, preB), batch_output: 2500, batch_unit: '毫升', loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } };
const vB = validateInput(evB);
const snapB = svc.buildSnapshotLines(vB.card.lines, matsB);
const calcB = svc.calcCostCard({ mode: 'B', lines: snapB.lines, auxFen: 0, lossPct: 0, batchOutput: 2500, priceFen: 0, targetMarginPct: 0 });
const vmB = svc.virtualMaterialFields(calcB.batch_total_fen, calcB.unit_cost_fen, 2500, '毫升');
ok('毫升虚拟原料：purchase_unit=毫升、convert=1、base_unit=毫升', vmB.purchase_unit === '毫升' && vmB.convert_factor === 1 && vmB.base_unit === '毫升', JSON.stringify(vmB));
const vmMatB = { material_id: 'vm_you_2500', name: '自制复合调味油', is_virtual: true, purchase_unit: vmB.purchase_unit, purchase_price: vmB.purchase_price, convert_factor: vmB.convert_factor, base_unit: vmB.base_unit, yield_rate: 100, net_unit_cost: vmB.net_unit_cost };
const qB = units.toBase(300, '毫升');
const valB2 = validateInput({ shop_id: 'shop_demo', card: { name: '炒菜', mode: 'A', lines: [{ material_id: vmMatB.material_id, qty: qB, input_type: 1 }], loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } });
const snapB2 = svc.buildSnapshotLines(valB2.card.lines, new Map([[vmMatB.material_id, vmMatB]]));
const calcB2 = svc.calcCostCard({ mode: 'A', lines: snapB2.lines, auxFen: 0, lossPct: 0, batchOutput: 0, priceFen: 0, targetMarginPct: 0 });
const expB2 = Math.round(300 * vmMatB.net_unit_cost / 100);
ok('引用 300ml 成本正确：' + fmt(calcB2.unit_cost_fen) + '（期望 ' + fmt(expB2) + '）', Math.abs(calcB2.unit_cost_fen - expB2) <= 1, '整批 ' + fmt(calcB.batch_total_fen) + '/2500ml');

// ============ ⑤ 旧口径「份」不回归 ============
console.log('\n===== ⑤ 旧口径「份」不变 =====');
const vmFen = svc.virtualMaterialFields(1000, 100, 10, undefined);
ok('缺 batch_unit（旧卡）⇒ purchase_unit=份、net=unitCostFen×100（旧行为）', vmFen.purchase_unit === '份' && vmFen.convert_factor === 1 && vmFen.net_unit_cost === 10000 && vmFen.base_unit === '', JSON.stringify(vmFen));
const valFen = validateInput({ shop_id: 'shop_demo', card: { name: '卤水', mode: 'B', lines: [{ material_id: 'x', qty: 10, input_type: 1 }], batch_output: 10, loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } });
ok('validate 缺 batch_unit 默认回传 batchUnit=份', valFen.error === null && valFen.card.batchUnit === '份', valFen.error || valFen.card.batchUnit);
const bad = validateInput({ shop_id: 'shop_demo', card: { name: 'x', mode: 'B', lines: [{ material_id: 'x', qty: 10, input_type: 1 }], batch_output: 10, batch_unit: '吨', loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } });
ok('非法单位「吨」被拒（INVALID_PARAM）', bad.error === 'INVALID_PARAM', bad.error + ' ' + (bad.msg || ''));

// ============ ⑥ 改价后重算：虚拟原料跟着变，引用成本跟着变 ============
console.log('\n===== ⑥ 改价重存 → 虚拟原料新价 =====');
const matsA2 = new Map(matsA);
const firstKey = [...matsA2.keys()][0];
matsA2.set(firstKey, Object.assign({}, matsA2.get(firstKey), { net_unit_cost: matsA2.get(firstKey).net_unit_cost + 100 })); // 牛油涨价
const snapA2 = svc.buildSnapshotLines(v260.card.lines, matsA2);
const calcA2 = svc.calcCostCard({ mode: 'B', lines: snapA2.lines, auxFen: 0, lossPct: 0, batchOutput: 260, priceFen: 0, targetMarginPct: 0 });
const vmA2 = svc.virtualMaterialFields(calcA2.batch_total_fen, calcA2.unit_cost_fen, 260, '斤');
ok('底料涨价后整批成本上升、虚拟原料 net_unit_cost 上升（引用侧才按新价）',
  calcA2.batch_total_fen > calc260.batch_total_fen && vmA2.net_unit_cost > vm260.net_unit_cost,
  fmt(calc260.batch_total_fen) + '→' + fmt(calcA2.batch_total_fen) + ' / net ' + vm260.net_unit_cost + '→' + vmA2.net_unit_cost);
const newPerJin = Math.round(500 * vmA2.net_unit_cost / 100);
ok('引用 1 斤新成本 = ' + fmt(newPerJin) + '（符合每斤新成本 ' + fmt(calcA2.unit_cost_fen) + '）', Math.abs(newPerJin - calcA2.unit_cost_fen) <= 1);

// ============ ⑦ 260斤 万分级精度：克价不是整数分也能算对 ============
console.log('\n===== ⑦ 克价不足 1 分的精度（防按份取整误差） =====');
const vmA = svc.virtualMaterialFields(300012, 1200, 500, '斤'); // 3000.12元 / 500斤 = 6.00024元/斤 = 0.012元/g = 120 万分/g
ok('500斤/3000.12元 → net=120 万分/g；引用 250g = 3.00 元（=300分）',
  vmA.purchase_unit === '斤' && vmA.net_unit_cost === 120 && Math.round(250 * vmA.net_unit_cost / 100) === 300,
  'net=' + vmA.net_unit_cost + ' 万分/g → 250g=' + fmt(Math.round(250 * vmA.net_unit_cost / 100)));

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
