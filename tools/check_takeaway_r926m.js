// R926m（三司一致方案）守卫：钉住"实收主字段 + 费用折叠 + 售价补位 + 口径标注"
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const W = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
const J = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };

console.log('===== R926m 外卖单均方案守卫 =====');
const iReceipt = W.indexOf('t.actualLabel');
const iParamsFold = W.indexOf('t.paramsFoldTitle');
const iDishInput = W.indexOf('t.dishTitle');

ok('M1 实收主字段在平台参数折叠之前（老板先看到唯一准确数）',
  iReceipt >= 0 && iParamsFold >= 0 && iReceipt < iParamsFold && iDishInput < iReceipt,
  '实收@' + iReceipt + ' 折叠@' + iParamsFold);
ok('M2 逐项费用默认收起（paramsOpen:false + 折叠开关 + more-body 门）',
  /paramsOpen:[ ]*false/.test(J) && W.indexOf('bindtap="onToggleParamsFold"') >= 0
  && W.indexOf('wx:if="{{paramsOpen}}"') >= 0);
ok('M3 利润走实收路径（buildOrder 传 actual_receipt_fen 且引擎零改动）',
  J.indexOf('actual_receipt_fen: fen(p.actual_receipt_yuan)') >= 0
  && !/grossFen[ ]*\/\s*qty/.test(J));
ok('M4 实收校验只提示不硬拦（actualTooHigh 只驱动 warn，不拦 onCalc）',
  W.indexOf('wx:if="{{actualTooHigh}}"') >= 0
  && /checkActualTooHigh\(\)/.test(J)
  && !/actualTooHigh[\s\S]{0,100}return/.test(J.slice(J.indexOf('async onCalc'))));
ok('M4b 比较基数不含配送费（只取 price_fen×qty + pack_fee）',
  /goods \+= .*price_fen.*qty/.test(J) && /const base = goods \+ fen\(p\.pack_fee_yuan\)/.test(J));
ok('M5 外卖实付价录入（可选 + 实收优先）',
  W.indexOf('t.listedPriceLabel') >= 0
  && /listed_price_yuan: p\.actual_receipt_yuan \? '' : p\.listed_price_yuan/.test(J)
  && /price_fen: lp > 0 \? lp : d\.price_fen/.test(J));
ok('M5b 实收已填时售价框不显示（两个收入基数不并存）',
  /wx:if="\{\{!params\.actual_receipt_yuan\}\}"/.test(W));
ok('M6 口径标注 + 估算标记都在结果区',
  W.indexOf('t.marginNote') >= 0 && W.indexOf('t.estimateNote') >= 0
  && W.indexOf('t.estimateNote') > W.indexOf('t.receiptRate'));
ok('M7 算完不保存：本页无 save/落库调用',
  !/api\.call\(['"]saveTakeaway/.test(J));

// 反恒真：喂旧模板（实收在参数后、无折叠）必须判不通过
const judgeOldLayout = (w) => {
  const r = w.indexOf('t.actualLabel'), f = w.indexOf('t.paramsFoldTitle');
  return r >= 0 && f >= 0 && r < f;
};
ok('反恒真：实收在参数之后的旧布局 ⇒ 判据必须不通过',
  judgeOldLayout('<view>t.paramsFoldTitle</view><view>t.actualLabel</view>') === false);

// 🔴 R926s（自我审计真缺口）：lookup 必须与 buildOrder 同源——实收已填时忽略售价框，
//   否则逐行毛利 lines 按旧售价虚高（顶层利润对、付费档明细错）。
const iLook = J.indexOf('lookup(id) {');
const lookBody = iLook >= 0 ? J.slice(iLook, J.indexOf('async onCalc', iLook)) : '';
ok('🔴 R926s lookup 实收优先（售价不覆盖成本卡价）',
  /prm\.actual_receipt_yuan\s*\?\s*0/.test(lookBody) && /listed_price_yuan/.test(lookBody),
  'lookup 内判实收优先');
ok('反恒真：lookup 不含实收优先 ⇒ 判据不通过',
  !(/prm\.actual_receipt_yuan\s*\?\s*0/.test("const lp = Math.round(listed_price_yuan);")));

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
