// R926ab 跑数据核实：卤菜模板 A（卤水料按每斤生货摊）+ B（五香卤水料摊费卡→虚拟原料→卤菜引用）
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { validateInput } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'));
const svc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const T = require(path.join(ROOT, 'utils/dishTemplates.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
const fmt = (fen) => (fen / 100).toFixed(2) + '元';
const yuanJinToNetWan = (y) => Math.round(y * 20); // 元/斤 → 万分/克（净料价）
// 手工行：净料单位成本（万分之元/基准单位）= 元/基准单位 × 10000
const manualYuan = (name, qty, yuanPerBase) => ({ input_type: 2, name, qty, net_unit_cost: Math.round(yuanPerBase * 10000) });
const mergeCalc = (vCard, snap, mode, batchOut) => {
  const mix = []; let i = 0;
  for (const l of vCard.lines) { if (l.input_type === 2) mix.push({ quantity: l.quantity, net_unit_cost: l.net_unit_cost }); else mix.push(snap.lines[i++]); }
  return svc.calcCostCard({ mode, lines: mix, auxFen: 0, lossPct: 0, batchOutput: batchOut, priceFen: 0, targetMarginPct: 0 });
};

console.log('\n===== ① A：5 道卤菜模板骨架 =====');
for (const k of ['lu_niurou', 'lu_jizhua', 'lu_dan', 'lu_dougan', 'lu_ou']) {
  const t = T.getTemplate(k);
  const names = t.lines.map((l) => l.line_name);
  const luLine = t.lines.filter((l) => /卤水料（每斤生货摊/.test(l.line_name));
  const hasMain = t.lines.some((l) => Number(l.qty) === 500 && l.unit === '克' && /生货1斤/.test(l.line_name));
  const hasSalt = t.lines.some((l) => /^盐/.test(l.line_name));
  const hasGinger = t.lines.some((l) => /^姜$/.test(l.line_name));
  const noOpt = !names.some((n) => /酱油|老抽|生抽|糖色|冰糖/.test(n));
  const noOld = !names.some((n) => /^老汤|^卤料包/.test(n));
  ok(t.dish_name + '：' + t.lines.length + ' 行（主料500g生货1斤 + 卤水料1份 + 盐 + 姜；无老汤ml/卤料包g、无可选调味）',
    hasMain && luLine.length === 1 && Number(luLine[0].qty) === 1 && luLine[0].unit === '份' && hasSalt && hasGinger && noOpt && noOld,
    t.lines.map((l) => l.qty + l.unit).join(' / '));
}

console.log('\n===== ② A 手填路线：卤牛肉 卤水料按每斤生货摊 0.5 元 =====');
const matsA = new Map([['m_beef', { material_id: 'm_beef', name: '牛腱子', purchase_unit: '斤', convert_factor: 500, yield_rate: 100, net_unit_cost: yuanJinToNetWan(35), base_unit: '克' }]]);
const evA = {
  shop_id: 'shop_demo',
  card: {
    name: '卤牛肉', mode: 'A',
    lines: [
      { material_id: 'm_beef', qty: 500, input_type: 1 },
      manualYuan('卤水料', 1, 0.5),     // 0.50 元/份（=每斤生货摊）
      manualYuan('盐', 10, 0.004),      // 2元/斤 = 0.004元/g
      manualYuan('姜', 10, 0.008),      // 4元/斤 = 0.008元/g
    ],
    loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [],
  },
};
const vA = validateInput(evA);
ok('validate 通过（手工行 卤水料 1份 等）', vA.error === null, vA.error || (vA.card.lines.length + ' 行'));
const snapA = svc.buildSnapshotLines(vA.card.lines.filter((l) => l.input_type !== 2), matsA);
const calcA = mergeCalc(vA.card, snapA, 'A', 0);
ok('手填路线成本正确：35.62元（牛肉35 + 卤水料0.50 + 盐0.04 + 姜0.08）', calcA.unit_cost_fen === 3562, fmt(calcA.unit_cost_fen));

console.log('\n===== ③ B 路线：五香卤水料摊费卡（600份 = 30锅×20斤，1份=1斤生货摊费）=====');
const tLsl = T.getTemplate('wuxiang_lushuiliao');
ok('模板：mode B、batch_unit=份、batch_output=600、6 行', tLsl.mode === 'B' && tLsl.batch_unit === '份' && tLsl.batch_output === 600 && tLsl.lines.length === 6,
  tLsl.lines.map((l) => l.line_name).join(' / '));
const priceMap = [[/猪棒骨/, 8], [/鸡架/, 3.5], [/水/, 0], [/姜葱/, 3], [/起汤香料包/, 30]];
const matsB = new Map();
tLsl.lines.forEach((l, i) => {
  if (/周期续料合计/.test(l.line_name)) return;
  const y = (priceMap.find(([re]) => re.test(l.line_name)) || [null, 0])[1];
  matsB.set('lsl_' + i, { material_id: 'lsl_' + i, name: l.line_name, purchase_unit: '斤', convert_factor: 500, yield_rate: 100, net_unit_cost: yuanJinToNetWan(y), base_unit: '克' });
});
const evB = {
  shop_id: 'shop_demo',
  card: {
    name: '五香卤水料', mode: 'B',
    lines: [
      ...tLsl.lines.slice(0, 5).map((l, i) => ({ material_id: 'lsl_' + i, qty: l.qty, input_type: 1 })),
      manualYuan('周期续料合计', 1, 190), // 整期续料总计 190 元（填总价）
    ],
    batch_output: 600, batch_unit: '份', loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [],
  },
};
const vB = validateInput(evB);
ok('validate 通过（batchUnit=份、batchOutput=600）', vB.error === null && vB.card.batchUnit === '份' && vB.card.batchOutput === 600, vB.error || '');
const snapB = svc.buildSnapshotLines(vB.card.lines.filter((l) => l.input_type !== 2), matsB);
const calcB = mergeCalc(vB.card, snapB, 'B', 600);
const vmLsl = svc.virtualMaterialFields(calcB.batch_total_fen, calcB.unit_cost_fen, 600, '份');
ok('整批 268.90 元 ÷ 600 斤 = 0.45 元/斤生货摊费', calcB.batch_total_fen === 26890 && calcB.unit_cost_fen === 45,
  fmt(calcB.batch_total_fen) + ' ÷ 600 = ' + fmt(calcB.unit_cost_fen));
ok('虚拟原料「五香卤水料」：purchase_unit=份、net=4500 万分/份', vmLsl.purchase_unit === '份' && vmLsl.net_unit_cost === 4500, JSON.stringify(vmLsl));

console.log('\n===== ④ B→卤菜引用：卤牛肉的「卤水料」行选虚拟原料 1 份 =====');
const vmMat = { material_id: 'vm_lsl', name: '五香卤水料', is_virtual: true, purchase_unit: vmLsl.purchase_unit, purchase_price: vmLsl.purchase_price, convert_factor: 1, base_unit: '', yield_rate: 100, net_unit_cost: vmLsl.net_unit_cost };
const evC = {
  shop_id: 'shop_demo',
  card: {
    name: '卤牛肉', mode: 'A',
    lines: [
      { material_id: 'm_beef', qty: 500, input_type: 1 },
      { material_id: 'vm_lsl', qty: 1, input_type: 1 },
      manualYuan('盐', 10, 0.004), manualYuan('姜', 10, 0.008),
    ],
    loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [],
  },
};
const vC = validateInput(evC);
const snapC = svc.buildSnapshotLines(vC.card.lines.filter((l) => l.input_type !== 2), new Map([...matsA, [vmMat.material_id, vmMat]]));
const calcC = mergeCalc(vC.card, snapC, 'A', 0);
// 期望 3500 + 45 + 4 + 8 = 3557 分 = 35.57元
ok('引用五香卤水料 1份：成本 35.57元（比手填 0.5元/份 的 35.62 元差 5 分）', calcC.unit_cost_fen === 3557, fmt(calcC.unit_cost_fen));
ok('两条路线成本差 = 卤水料摊费差（0.50 vs 0.45）仅 5 分，引用链路通', Math.abs(calcC.unit_cost_fen - calcA.unit_cost_fen) === 5);

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
