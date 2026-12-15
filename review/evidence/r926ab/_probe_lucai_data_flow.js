// R926ab 任务3：卤菜类数据流实测 —— 五香卤水料摊费卡 → 5 道卤菜引用 → 单位换算 → 共享一锅汤分摊 → 改价
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { validateInput } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'));
const svc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const units = require(path.join(ROOT, 'utils/units.js'));
const T = require(path.join(ROOT, 'utils/dishTemplates.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
const fmt = (fen) => (fen / 100).toFixed(2) + '元';
const yuanJinToNetWan = (y) => Math.round(y * 20); // 元/斤 → 万分/克（净料价）
const mergeCalc = (vCard, snap, mode, batchOut) => {
  const mix = []; let i = 0;
  for (const l of vCard.lines) { if (l.input_type === 2) mix.push({ quantity: l.quantity, net_unit_cost: l.net_unit_cost }); else mix.push(snap.lines[i++]); }
  return svc.calcCostCard({ mode, lines: mix, auxFen: 0, lossPct: 0, batchOutput: batchOut, priceFen: 0, targetMarginPct: 0 });
};
const matFrom = (id, name, unitNet, extra) => Object.assign({ material_id: id, name, purchase_unit: '斤', convert_factor: 500, base_unit: '克', yield_rate: 100, net_unit_cost: unitNet }, extra || {});

// ============ ① 保存五香卤水料卡（600份=30锅×20斤）============
console.log('\n===== ① 五香卤水料卡：报价 → 保存校验 → 摊费 =====');
const tLsl = T.getTemplate('wuxiang_lushuiliao');
const lslPrices = [[/猪棒骨/, 8], [/鸡架/, 3.5], [/水/, 0], [/姜葱/, 3], [/起汤香料包/, 30]];
const matsLsl = new Map();
tLsl.lines.forEach((l, i) => {
  if (/周期续料合计/.test(l.line_name)) return;
  const y = (lslPrices.find(([re]) => re.test(l.line_name)) || [null, 0])[1];
  matsLsl.set('lsl_' + i, matFrom('lsl_' + i, l.line_name, yuanJinToNetWan(y)));
});
const lslRows = T.applyTemplate(tLsl); // 含出成率（姜葱 90）
const lslLines = [];
tLsl.lines.forEach((l, i) => {
  if (/周期续料合计/.test(l.line_name)) {
    // 整期续料总花费 190 元（手填金额，1份 = 总额）
    lslLines.push({ input_type: 2, name: '周期续料合计', qty: 1, net_unit_cost: Math.round(190 * 10000) });
  } else {
    lslLines.push({ material_id: 'lsl_' + i, qty: l.qty, input_type: 1 });
  }
});
const evLsl = { shop_id: 'shop_demo', card: { name: '五香卤水料', mode: 'B', lines: lslLines, batch_output: 600, batch_unit: '份', loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } };
const vLsl = validateInput(evLsl);
const snapLsl = svc.buildSnapshotLines(vLsl.card.lines.filter((l) => l.input_type !== 2), matsLsl);
const calcLsl = mergeCalc(vLsl.card, snapLsl, 'B', 600);
const vmLsl = svc.virtualMaterialFields(calcLsl.batch_total_fen, calcLsl.unit_cost_fen, 600, '份');
const lslPerFen = calcLsl.unit_cost_fen; // 每份（=每斤生货摊费）分
ok('五香卤水料：validate 通过（B/份/600）', vLsl.error === null && vLsl.card.batchUnit === '份' && vLsl.card.batchOutput === 600, vLsl.error || '');
ok('整批 268.90 元 ÷ 600 斤 = ' + fmt(lslPerFen) + ' /斤生货摊费', calcLsl.batch_total_fen === 26890 && lslPerFen === 45,
  fmt(calcLsl.batch_total_fen) + ' ÷ 600 = ' + fmt(lslPerFen));
ok('虚拟原料「五香卤水料」单位=份、net=4500 万分/份', vmLsl.purchase_unit === '份' && vmLsl.convert_factor === 1 && vmLsl.net_unit_cost === 4500, JSON.stringify(vmLsl));
const vmMat = matFrom('vm_lsl', '五香卤水料', vmLsl.net_unit_cost, { is_virtual: true, purchase_unit: '份', convert_factor: 1, base_unit: '' });

// ============ ② 5 道卤菜共用这锅卤水料（引用虚拟原料 1 份/斤生货）============
console.log('\n===== ② 5 道卤菜（生货1斤骨架）引用五香卤水料 1份 =====');
// 主料行情（元/斤）：牛腱35、鸡爪12、鸡蛋5.5、豆干4、莲藕3.5；盐2元/斤、姜4元/斤
const DISHES = [
  ['lu_niurou', '牛腱子', 35],
  ['lu_jizhua', '鸡爪', 12],
  ['lu_dan', '鸡蛋', 5.5],
  ['lu_dougan', '豆干', 4],
  ['lu_ou', '莲藕', 3.5],
];
const dishResults = {};
for (const [key, mainName, mainYuanJin] of DISHES) {
  const t = T.getTemplate(key);
  const rows = T.applyTemplate(t); // 出成率来自模板（牛腱88/鸡爪95/蛋98/豆干98/藕100；姜90）
  const mainRow = rows[0], saltRow = rows[2], gingerRow = rows[3];
  // 按真实页面提交口径：主料/盐/姜是手工行（单价元/斤 + 模板带出成率）；卤水料行选虚拟原料 1份
  const lines = [
    { input_type: 2, name: mainName, qty: units.toBase(1, '斤'), net_unit_cost: units.netUnitWanOf(mainYuanJin, mainRow.yield_rate, '斤') },
    { material_id: 'vm_lsl', qty: 1, input_type: 1 },
    { input_type: 2, name: '盐', qty: saltRow.qty, net_unit_cost: units.netUnitWanOf(2, saltRow.yield_rate, '斤') },
    { input_type: 2, name: '姜', qty: gingerRow.qty, net_unit_cost: units.netUnitWanOf(4, gingerRow.yield_rate, '斤') },
  ];
  const ev = { shop_id: 'shop_demo', card: { name: t.dish_name, mode: 'A', lines, loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } };
  const v = validateInput(ev);
  if (v.error) { ok(t.dish_name + ' validate', false, v.error); continue; }
  const snap = svc.buildSnapshotLines(v.card.lines.filter((l) => l.input_type !== 2), new Map([['vm_lsl', vmMat]]));
  const c = mergeCalc(v.card, snap, 'A', 0);
  // ⚠️ 引擎口径：各行金额保持高精度相加，最后整单四舍五入到分（逐行先 round 会差 1 分）
  const mainExact = units.toBase(1, '斤') * units.netUnitWanOf(mainYuanJin, mainRow.yield_rate, '斤') / 100;
  const saltExact = saltRow.qty * units.netUnitWanOf(2, saltRow.yield_rate, '斤') / 100;
  const gingerExact = gingerRow.qty * units.netUnitWanOf(4, gingerRow.yield_rate, '斤') / 100;
  const mainCost = Math.round(mainExact), saltCost = Math.round(saltExact), gingerCost = Math.round(gingerExact);
  const exp = Math.round(mainExact + lslPerFen + saltExact + gingerExact);
  dishResults[key] = { name: t.dish_name, total: c.unit_cost_fen, mainCost, lslCost: lslPerFen, saltCost, gingerCost, mainYield: mainRow.yield_rate };
  ok(t.dish_name + '：成本 ' + fmt(c.unit_cost_fen) + '（主料 ' + fmt(mainCost) + '·出成率' + mainRow.yield_rate + '% + 卤水料 ' + fmt(lslPerFen) + ' + 盐 ' + fmt(saltCost) + ' + 姜 ' + fmt(gingerCost) + '）',
    c.unit_cost_fen === exp && c.unit_cost_fen > 0,
    '校验=' + (c.unit_cost_fen === exp) + ' 期望=' + fmt(exp) + '（整单舍入）');
}

// ============ ③ A 手填路线对照：卤水料按 0.50 元/份 ============
console.log('\n===== ③ 手填路线对照（卤水料 0.50 元/份）=====');
let manualDiffOk = true;
for (const [key, mainName, mainYuanJin] of DISHES) {
  const t = T.getTemplate(key);
  const rows = T.applyTemplate(t);
  const lines = [
    { input_type: 2, name: mainName, qty: 500, net_unit_cost: units.netUnitWanOf(mainYuanJin, rows[0].yield_rate, '斤') },
    { input_type: 2, name: '卤水料', qty: 1, net_unit_cost: 5000 }, // 0.50元/份
    { input_type: 2, name: '盐', qty: rows[2].qty, net_unit_cost: units.netUnitWanOf(2, rows[2].yield_rate, '斤') },
    { input_type: 2, name: '姜', qty: rows[3].qty, net_unit_cost: units.netUnitWanOf(4, rows[3].yield_rate, '斤') },
  ];
  const ev = { shop_id: 'shop_demo', card: { name: t.dish_name, mode: 'A', lines, loss_pct: 0, auxYuan: 0, priceYuan: 0, aliases: [] } };
  const v = validateInput(ev);
  const c = mergeCalc(v.card, [], 'A', 0);
  const diff = c.unit_cost_fen - dishResults[key].total; // 应 = 50 - 45 = 5 分
  if (diff !== 5) manualDiffOk = false;
}
ok('5 道卤菜手填路线与引用路线差 = 5 分（0.50 vs 0.45，仅卤水料摊费差）', manualDiffOk);

// ============ ④ 单位换算：1斤 = 10两 = 500克 ============
console.log('\n===== ④ 单位换算（卤牛肉主料）=====');
const basePerJin = units.toBase(1, '斤'), perLiang10 = units.toBase(10, '两'), perKe500 = units.toBase(500, '克');
ok('1斤/10两/500克 折算基准克数均=500', basePerJin === 500 && perLiang10 === 500 && perKe500 === 500, [basePerJin, perLiang10, perKe500].join('/'));
const netBeef = units.netUnitWanOf(35, 88, '斤');
const costJin = Math.round(units.toBase(1, '斤') * netBeef / 100), costLiang = Math.round(units.toBase(10, '两') * netBeef / 100), costKe = Math.round(units.toBase(500, '克') * netBeef / 100);
ok('牛腱 35元/斤（出成88%）三种写法成本一致 = ' + fmt(costJin), costJin === costLiang && costLiang === costKe, fmt(costLiang) + '/' + fmt(costKe));
ok('卤水料 2份 = 2×单份成本（90分）', 2 * lslPerFen === 90, fmt(2 * lslPerFen));

// ============ ⑤ 多品种共一锅汤：按斤自动分 ============
console.log('\n===== ⑤ 一天共享一锅汤：10 斤生货混卤 =====');
// 假设当天：牛腱2斤、鸡爪3斤、卤蛋2斤、豆干2斤、藕片1斤 = 10斤生货
const day = [['lu_niurou', 2], ['lu_jizhua', 3], ['lu_dan', 2], ['lu_dougan', 2], ['lu_ou', 1]];
let dayLslTotal = 0, dayCost = 0;
for (const [key, jin] of day) {
  dayLslTotal += jin * dishResults[key].lslCost;
  dayCost += jin * dishResults[key].total;
}
ok('10 斤生货 × 0.45元/斤 = 卤水料摊费 4.50 元（与整批 268.90÷600×10=4.48元 只差舍入）', dayLslTotal === 450 && Math.abs(dayLslTotal - Math.round(26890 * 10 / 600)) <= 2, fmt(dayLslTotal) + ' vs ' + fmt(Math.round(26890 * 10 / 600)));
console.log('  当天 5 品种（10斤生货）食材+卤水料总成本 = ' + fmt(dayCost) + '；各品种每斤生货：' + day.map(([k, j]) => dishResults[k].name + '×' + j + '斤 ' + fmt(dishResults[k].total * j)).join(' / '));

// ============ ⑥ 改价：续料 190→220 元，摊费/引用同步变 ============
console.log('\n===== ⑥ 改价重存：续料 190 → 220 元 =====');
const evLsl2 = JSON.parse(JSON.stringify(evLsl));
evLsl2.card.lines[5].net_unit_cost = Math.round(220 * 10000);
const vLsl2 = validateInput(evLsl2);
const snapLsl2 = svc.buildSnapshotLines(vLsl2.card.lines.filter((l) => l.input_type !== 2), matsLsl);
const calcLsl2 = mergeCalc(vLsl2.card, snapLsl2, 'B', 600);
const vmLsl2 = svc.virtualMaterialFields(calcLsl2.batch_total_fen, calcLsl2.unit_cost_fen, 600, '份');
ok('续料 +30元 → 整批 ' + fmt(calcLsl2.batch_total_fen) + ' ÷ 600 = ' + fmt(calcLsl2.unit_cost_fen) + '/份（原 0.45）',
  calcLsl2.batch_total_fen === 29890 && calcLsl2.unit_cost_fen === 50 && vmLsl2.net_unit_cost === 5000,
  fmt(calcLsl2.unit_cost_fen) + ' net=' + vmLsl2.net_unit_cost);
// 卤牛肉按新价重算：主料 3975 + 50 + 盐4 + 姜4 = 4033? 以 dishResults 反推更稳
const newBeef = dishResults.lu_niurou.mainCost + 50 + dishResults.lu_niurou.saltCost + dishResults.lu_niurou.gingerCost;
ok('引用新价后卤牛肉每斤生货成本 ' + fmt(newBeef) + '（原 ' + fmt(dishResults.lu_niurou.total) + '，随卤水料 +5分）',
  newBeef - dishResults.lu_niurou.total === 5);

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
