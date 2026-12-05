const R = require('../../../cloudfunctions/getCostCard/resolve.js');
const P = (t,o)=>{console.log('\n=== '+t+' ===');console.log(JSON.stringify(o,null,2));};

// 1. assessCardTrust 各形态
P('1 trust 判据', {
  无明细行: R.assessCardTrust({card_code:'A'}, []),
  全零价: R.assessCardTrust({card_code:'B'}, [{quantity:1,net_unit_cost:0}]),
  用量0: R.assessCardTrust({card_code:'C'}, [{quantity:0,net_unit_cost:500}]),
  正常: R.assessCardTrust({card_code:'D'}, [{quantity:1,net_unit_cost:1470}]),
  混合有一行有效: R.assessCardTrust({card_code:'E'}, [{quantity:1,net_unit_cost:0},{quantity:1,net_unit_cost:900}]),
});

// 2. resolveEffectiveCards 取版本最大者（改价后拿新版）
const cards = [
  {_id:'c1', card_code:'A', version:1, total_cost:1470, is_deleted:false},
  {_id:'c2', card_code:'A', version:2, total_cost:2000, is_deleted:false},
  {_id:'c3', card_code:'B', version:1, total_cost:500, is_deleted:false},
];
const eff = R.resolveEffectiveCards(cards, 'shop');
P('2 取生效卡（同 code 取版本最大）', Array.from(eff.entries()).map(([k,v])=>({code:k, version:v.version, cost:v.total_cost})));
