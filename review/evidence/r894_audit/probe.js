// R894 团购交叉审计探针：全部 require 生产单源
const svc = require('../../../cloudfunctions/getCostCard/service.js');
const { calcGrouponOrder } = require('../../../utils/grouponDerive.js');
const P = (t, o) => { console.log('\n=== ' + t + ' ==='); console.log(JSON.stringify(o, null, 2)); };

// A. 正常卡：成本 1470 分，团购价 65 元 6%
const normal = svc.cardToOutput({ card_code:'A', version:1, name:'套餐A', card_type:3, total_cost:1470, price_list:8800 });
P('A 正常套餐卡 → 团购 65元/6%', {
  out_总成本: normal.total_cost_fen,
  团购: calcGrouponOrder({ priceFen:6500, costFen:normal.total_cost_fen, ratePct:6, promoFen:0, dineFen:0 }),
});

// B. 零价卡（有行原料没填价 ⇒ total_cost 可能为 0 或偏低）
const zero = svc.cardToOutput({ card_code:'Z', version:1, name:'零价卡', card_type:1, total_cost:0, price_list:5000 });
P('B 零价卡(total_cost=0) → 团购 50元/6%', {
  out_总成本: zero.total_cost_fen,
  trust: svc.assessCardTrust ? svc.assessCardTrust({card_code:'Z',version:1,total_cost:0}, [{net_unit_cost:0, quantity:1}]) : 'assessCardTrust 未导出',
  团购: calcGrouponOrder({ priceFen:5000, costFen:zero.total_cost_fen, ratePct:6, promoFen:0, dineFen:0 }),
});

// C. 边界：团购价 0 / 佣金率超大 / 推广费超额 / 成本>到手
P('C1 团购价0', calcGrouponOrder({ priceFen:0, costFen:1470, ratePct:6, promoFen:0, dineFen:0 }));
P('C2 费率100%', calcGrouponOrder({ priceFen:6500, costFen:1470, ratePct:100, promoFen:0, dineFen:0 }));
P('C3 推广费>团购价', calcGrouponOrder({ priceFen:6500, costFen:1470, ratePct:6, promoFen:8000, dineFen:0 }));
P('C4 成本>到手', calcGrouponOrder({ priceFen:6500, costFen:7000, ratePct:6, promoFen:0, dineFen:0 }));

// D. 版本：卡改价后 total_cost 变，团购页拿最新版
P('D 同卡 v1成本1470 vs v2成本2000，同团购65/6%', {
  v1: calcGrouponOrder({ priceFen:6500, costFen:1470, ratePct:6, promoFen:0, dineFen:0 }).profitFen,
  v2: calcGrouponOrder({ priceFen:6500, costFen:2000, ratePct:6, promoFen:0, dineFen:0 }).profitFen,
  差: 2000 - 1470,
});
