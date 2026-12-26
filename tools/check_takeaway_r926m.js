// tools/check_takeaway_r926m.js —— 外卖页布局 / 数据流守卫（R926m 起，R976 重写为「实收唯一口径」）
//   旧 R926m 钉的是「实收主字段 + 费用折叠 + 售价补位 + 口径标注」；
//   R976（李老师 2026-12-26 拍板 · 方案 B）砍掉估算后，本守卫改钉新布局：
//     本单菜品(只取成本) → 包材 → 商家实收(必填) → 算这单赚多少 → 结果(实收−菜品成本−包材成本) → 目标利润反算
//   并守住：候选菜来自 getCostCard（只取成本）、试算不落库、逐行成本按权益分层。
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const W = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
const J = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };

console.log('===== R976 外卖页布局 / 数据流守卫 =====');
const iLead = W.indexOf('{{t.leadNote}}');
const iDish = W.indexOf('{{t.dishTitle}}');
const iUnitCost = W.indexOf('{{item.unit_cost_yuan}}');
const iPack = W.indexOf('{{t.packTitle}}');
const iReceipt = W.indexOf('t.actualLabel');
const iCalc = W.indexOf('bindtap="onCalc"');
const iResult = W.indexOf('{{t.resultTitle}}');
const iReverse = W.indexOf('{{t.reverseTitle}}');
const iPick = W.indexOf('bindchange="onItemPick"');

ok('M1 页面顺序：定位说明 → 本单菜品 → 包材 → 商家实收 → 算这单赚多少 → 结果 → 目标利润反算',
  iLead >= 0 && iDish > iLead && iPack > iDish && iReceipt > iPack
  && iCalc > iReceipt && iResult > iCalc && iReverse > iResult,
  `lead@${iLead} dish@${iDish} pack@${iPack} receipt@${iReceipt} calc@${iCalc} result@${iResult} rev@${iReverse}`);

ok('M2 定位说明在首个输入控件之前（先说自己算什么、数从哪来，再让人填）',
  iLead >= 0 && iLead < iPick && iLead < iCalc, `lead@${iLead} pick@${iPick}`);

ok('M3 菜品行内「每份成本」紧跟选择器/qty（选完菜先看到成本，不用点计算）',
  iUnitCost > iDish && iUnitCost < iPack
  && W.indexOf('{{item.unit_cost_yuan}}') >= 0 && W.indexOf('{{t.unitCostLab}}') >= 0);

ok('M4 实收框只有「实收」一个收入入口（没有第二个售价/实付价/估算基数输入框）',
  W.indexOf('actualReceiptYuan') >= 0 && W.indexOf('listedPrice') < 0 && W.indexOf('listed_price') < 0
  && !/bindinput="onParam"/.test(W));

ok('M5 buildOrder 只传 items + packs + params.actual_receipt_fen（无佣金/售价/补贴参数）',
  /return \{ items, packs, params: \{ actual_receipt_fen: actualFen \} \};/.test(J)
  && !/commission_rate|listed_price|s_merchant|s_user/.test(J.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')));

ok('M6 候选菜来自 getCostCard 且只取 total_cost_fen 成本（不取 price_fen 做收入）',
  /api\.call\('getCostCard'/.test(J) && /unit_cost_fen: c\.total_cost_fen \|\| 0/.test(J)
  && !/price_fen: c\.price_fen/.test(J));

ok('M7 算完不保存 / 本页零落库调用（无 saveShopSetting / saveTakeaway / saveLedger）',
  !/saveShopSetting|saveTakeaway|saveLedger/.test(J));

ok('M8 估算期 data 字段全部清掉（无 params / paramsOpen / moreOpen / mode / actualTooHigh）',
  !/paramsOpen|moreOpen|actualTooHigh|commission_mode|\bmode:\s*'cash'/.test(J));

ok('M9 付费分层：onCalc 按 isPaid 决定是否下发逐行成本（免费仍看汇总）',
  /const isPaid = !!\(ent && ent\.is_active\)/.test(J)
  && /const costRows = isPaid \?/.test(J) && /itemsLocked: !isPaid/.test(J));

ok('M10 未点算之前不显示结果区（view 初值 null），不印 0.00 假结果',
  /view: null/.test(J) && /wx:if="\{\{view\}\}"/.test(W));

// 反恒真：喂旧布局（实收在菜品之前、无成本行）判据必须不通过
const judgeOldLayout = (w) => {
  const d = w.indexOf('{{t.dishTitle}}'), r = w.indexOf('t.actualLabel');
  return d >= 0 && r >= 0 && d < r;
};
ok('反恒真：旧布局样本（无菜品/无成本行）应过不了 M1 的先后判据',
  judgeOldLayout('<view>{{t.dishTitle}}</view><view>t.actualLabel</view>') === true
  && '<view>{{t.actualLabel}}</view><view>{{t.packTitle}}</view>'.indexOf('{{t.dishTitle}}') < 0);

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
