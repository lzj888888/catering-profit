// R1024 真数验证：冒菜一锅汤（mode B）+ 麻辣烫碗底料（mode A）
const { calcCostCard } = require('../../cloudfunctions/calcBom/service');
const { TEMPLATES } = require('../../utils/dishTemplates');
const get = (k) => TEMPLATES.find((t) => t.tpl_key === k);

let pass = 0, bad = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { bad.push(name); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

console.log('===== R1024 冒菜 / 麻辣烫模板真数验证 =====');
const pot = get('maocai_pot'), bowl = get('malatang_bowl');
check('新增 2 道模板归在其他类、无新增分类/页面',
  !!pot && !!bowl && pot.cat === 'other' && bowl.cat === 'other' && TEMPLATES.length === 56,
  'TEMPLATES=' + TEMPLATES.length);

// 示例进价：底料 24 元/kg，红油 18 元/kg，调味 12 元/kg，碗底酱 10 元/kg
const potLines = [
  { quantity: 1000, net_unit_cost: 240 },  // 底料 24 元
  { quantity: 5000, net_unit_cost: 0 },    // 水/高汤 0
  { quantity: 200, net_unit_cost: 180 },   // 红油 3.6 元
  { quantity: 100, net_unit_cost: 120 },   // 调味 1.2 元
];
const p20 = calcCostCard({ mode: 'B', batchOutput: 20, lines: potLines });
const p30 = calcCostCard({ mode: 'B', batchOutput: 30, lines: potLines });
check('冒菜一锅汤整批 28.80 元，出 20 份 = 1.44 元/份，出 30 份 = 0.96 元/份（分母=实际出份数）',
  p20.batch_total_fen === 2880 && p20.unit_cost_fen === 144
  && p30.batch_total_fen === 2880 && p30.unit_cost_fen === 96,
  '20份=' + (p20.unit_cost_fen / 100).toFixed(2) + '元 / 30份=' + (p30.unit_cost_fen / 100).toFixed(2) + '元');

const bowlLines = [
  { quantity: 20, net_unit_cost: 240 },    // 底料 0.48 元
  { quantity: 15, net_unit_cost: 180 },    // 红油 0.27 元
  { quantity: 30, net_unit_cost: 100 },    // 碗底酱 0.30 元
  { quantity: 300, net_unit_cost: 0 },     // 清汤 0
];
const b1 = calcCostCard({ mode: 'A', lines: bowlLines });
check('麻辣烫碗底料每碗 = 0.48 + 0.27 + 0.30 = 1.05 元',
  b1.material_total_fen === 105 && b1.unit_cost_fen === 105,
  (b1.unit_cost_fen / 100).toFixed(2) + '元/碗');

const dishCost = p20.unit_cost_fen + b1.unit_cost_fen + 450; // + 菜品 4.50 元
const price = 2000;
check('一份冒菜（汤底1.44 + 碗底1.05 + 菜品4.50 = 6.99 元）售价 20 元 ⇒ 毛利率 65.05%',
  dishCost === 699 && Math.abs((price - dishCost) / price * 100 - 65.05) < 0.01,
  '成本=' + (dishCost / 100).toFixed(2) + '元 毛利率=' + ((price - dishCost) / price * 100).toFixed(2) + '%');

console.log('\n===== R1024 验证：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) { bad.forEach((b) => console.log('   ❌ ' + b)); process.exit(1); }
