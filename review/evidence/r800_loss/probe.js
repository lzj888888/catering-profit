// R800：核实「出成率」与「损耗率」是否重复扣 —— 真跑服务端 calcCostCard + 前端净料公式
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { netUnitCostWan } = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const { calcCostCard } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

console.log('=== 场景：原料青菜 ¥5/斤，出成率 80%；1斤=500克 ===');
// 净料成本 = 5元 ÷ 500克 ÷ 80% = 0.0125元/克（wan=125）
const nuc = netUnitCostWan(500, 500, 80);
ok('① 原料层净料成本 = 125 万分之元/克（¥0.0125/克）', nuc === 125, String(nuc));

console.log('\n=== 成本卡：用量 100 克，损耗率 2% ===');
const r = calcCostCard({ mode: 'A', lossPct: 2, auxFen: 0, lines: [
  { quantity: 100, net_unit_cost: nuc },
] });
console.log('  引擎出参：' + JSON.stringify({ materialTotalFen: r.material_total_fen, totalCostFen: r.unit_cost_fen, gross: r.gross_margin_pct }));

// 手算：100克 × 0.0125 = 1.25元；再 ÷(1-2%) = 1.2755元 ⇒ round = 128 分
const matFen = Math.round(100 * (nuc / 10000) * 100);
const withLoss = Math.round((100 * (nuc / 10000)) / (1 - 0.02) * 100);
ok('② 明细成本（未含制作损耗）= 125 分', r.material_total_fen === matFen, r.material_total_fen + ' vs ' + matFen);
ok('③ 含 2% 制作损耗后总成本 = 128 分（不是 125）', r.unit_cost_fen === withLoss, r.unit_cost_fen + ' vs ' + withLoss);

console.log('\n=== 口径辨析 ===');
ok('④ 出成率(80%)作用于「原料层」：毛料→净料，只算一次', nuc === 125);
ok('⑤ 损耗率(2%)作用于「成本卡层」：净料→成品，是另一阶段，不是重复扣', r.unit_cost_fen > r.material_total_fen);

console.log('\n=== 反证：若把损耗率也填成 80%（两层都按 80%）会怎样 ===');
const r2 = calcCostCard({ mode: 'A', lossPct: 80, lines: [{ quantity: 100, net_unit_cost: nuc }] });
ok('⑥ 卡层 80% 会把成本放大 5 倍（125分→625分）—— 这才是真正的重复/误填', r2.unit_cost_fen === 625, String(r2.unit_cost_fen));

console.log('\n===== R800 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
