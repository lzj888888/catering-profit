// R893 探针2：套餐 total_cost 的真实生成（5 子菜 → 引擎） + 团购拿到的是什么
const { calcCostCard } = require('../../../cloudfunctions/calcBom/service.js');
const co = require('../../../cloudfunctions/saveCostCard/cx_comboDerive.js');

const subs = [
  {card_code:'A',name:'宫保鸡丁',unit_cost_fen:980,quantity:1,version:3},
  {card_code:'B',name:'米饭',unit_cost_fen:120,quantity:2,version:1},
  {card_code:'C',name:'例汤',unit_cost_fen:200,quantity:1,version:2},
  {card_code:'D',name:'餐位费',unit_cost_fen:0,quantity:1,version:1},
  {card_code:'E',name:'茶水',unit_cost_fen:50,quantity:1,version:1},
];
const lines = co.buildComboLines(subs);
const raw = calcCostCard({mode:'A', lines, lossPct:0, auxFen:0, priceFen:6500});
console.log('5 子菜明细和(分) =', subs.reduce((s,x)=>s+x.unit_cost_fen*x.quantity,0));
console.log('引擎 unit_cost_fen(分) =', raw.unit_cost_fen, ' = 落库 total_cost → 团购成本入参');
console.log('加 5% 损耗 + 50分辅料:');
const loss = calcCostCard({mode:'A', lines, lossPct:5, auxFen:50, priceFen:6500});
console.log('  unit_cost_fen =', loss.unit_cost_fen, ' 明细和 =', loss.material_total_fen, ' 差 =', loss.unit_cost_fen-loss.material_total_fen);
console.log('→ 团购页 index.js:91 取 c.total_cost_fen || 0，拿到的是上面的 unit_cost_fen（已锁版本/已含损耗辅料）');
