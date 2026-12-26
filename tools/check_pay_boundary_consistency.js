#!/usr/bin/env node
// tools/check_pay_boundary_consistency.js —— R939（2026-12-19）：付费边界/文案/标签 ↔ 服务端真实判定 一致性守卫
//   起因：窗口 3 真机实测连出三处「页面说的和代码做的不一致」：
//     ① xpayNotify 有效期累加对 expire_at=0/过期行写成 1970 年（已付不解锁）—— 无回归用例；
//     ② M3 枢纽把 外卖/团购 卡也挂「会员」标（实际外卖算免费/团购永久免费）；
//     ③ 权益清单/付费弹窗写「外卖/团购订单保存与明细」「可建 1 家店铺」「菜品数量有限」等不实口径。
//   判据：把「真修复 + 真收费边界 + 文案」钉在一起，改漂即红。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const read = (rel) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; } };
const sec = (t) => console.log('\n===== ' + t + ' =====');

sec('A · xpayNotify 有效期累加回归（R934b 1970 bug）');
const XN = read('cloudfunctions/xpayNotify/index.js');
check('A-① 增量用 calcNewExpireAt(currentExpireAt, now, days) - currentExpireAt（不再直接 inc(days×ms)）',
  XN.indexOf('calcNewExpireAt(currentExpireAt, now, days)') >= 0
  && XN.indexOf('targetExpireAt - currentExpireAt') >= 0
  && XN.indexOf('expire_at: _.inc(incMs)') >= 0,
  'targetExpireAt/incMs/_.inc(incMs) 在场');
check('A-② 旧的错误写法 spec.update.expire_at.__inc 已清零', XN.indexOf('spec.update.expire_at.__inc') < 0);
check('A-③ 无权益行 insert 必须写 shop_id（原只写 user_id，按店查永远查不到）',
  XN.indexOf('shop_id: shopId,') >= 0 && XN.indexOf("source: 'xpay'") >= 0);
try {
  const svc = require(path.join(ROOT, 'cloudfunctions/xpayNotify/service.js'));
  const NOW = 1797652876052; const DAY = 86400000;
  const c0 = svc.calcNewExpireAt(0, NOW, 31);
  const cExp = svc.calcNewExpireAt(NOW - 5 * DAY, NOW, 31);
  const cAct = svc.calcNewExpireAt(NOW + 10 * DAY, NOW, 31);
  check('A-④ 数学：expire_at=0 ⇒ now+31d；已过期 ⇒ now+31d；有效 ⇒ 现值+31d',
    c0 === NOW + 31 * DAY && cExp === NOW + 31 * DAY && cAct === NOW + 41 * DAY,
    `c0=${c0} cExp=${cExp} cAct=${cAct}`);
  check('A-⑤ 反恒真：错误公式 inc(days×ms) 对 expire_at=0 只得到 31 天毫秒数（1970）≠ 目标到期',
    (0 + 31 * DAY) === 2678400000 && c0 !== 2678400000);
} catch (e) {
  check('A-④ calcNewExpireAt 可加载', false, String(e && e.message));
}

sec('B · M3 收费边界（服务端为准）');
const DR = read('cloudfunctions/getDishReview/index.js');
check('B-① 复盘分层由后端 hasFeature(m3_dishreview) 判 tier（free/full），不信前端',
  /hasFeature\(db,\s*shopId,\s*'m3_dishreview'\)/.test(DR) && /const tier = unlocked \? 'full' : 'free'/.test(DR));
const SC = read('cloudfunctions/saveCostCard/index.js');
check('B-② 成本卡配额：免费 20 道、付费走 isPaid 放行（judgeCardQuota + loadExpireAt）',
  /judgeCardQuota\(limits,\s*activeCount,\s*paid\)/.test(SC) && /loadExpireAt\(db,\s*shopId\)/.test(SC));
const TK = read('subpkg/biz/takeaway/index.js');
check('B-③ 外卖「算」免费：onCalc 内不拦 openPaywall，仅 fetchEntitlement 作分层判据',
  (() => {
    const i = TK.indexOf('async onCalc()');
    if (i < 0) return false;
    // 取到下一个方法边界为止（R976 页面精简后固定 2500 字窗口会越界扫到邻居方法的 openPaywall —— 判据抽取问题，非页面语义）
    const ends = [TK.indexOf('onUnlockItems()', i), TK.indexOf('async onReverse()', i)].filter((x) => x > i);
    const body = TK.slice(i, ends.length ? Math.min.apply(null, ends) : i + 2500);
    return body.indexOf('fetchEntitlement') >= 0 && body.indexOf('openPaywall(') < 0;
  })());
check('B-④ 团购永久免费：groupon 页代码不调 openPaywall（剥注释后）',
  read('subpkg/biz/groupon/index.js').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n').indexOf('openPaywall(') < 0);
const MT = read('cloudfunctions/manageShop/index.js');
check('B-⑤ 多店不收费：manageShop create 固定 isPaid:false（账号级上限 10 家，不看付费）',
  MT.indexOf('decideCreate(') >= 0 && MT.indexOf('isPaid: false') >= 0);

sec('C · 页面标签 / 权益清单 / 弹窗文案 与真实收费点一致');
const HW = read('pages/m3/hub.wxml');
const hubPayCnt = (HW.match(/class="hub-pay"/g) || []).length;
check('C-① 枢纽页只有复盘卡挂「会员」标（外卖/团购不挂）', hubPayCnt === 1 && HW.indexOf('goReview') < HW.indexOf('hub-pay'), `hub-pay 次数=${hubPayCnt}`);
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const PP = TERMS.card.pricingPage;
const paidTxt = (PP.paidItems || []).join('|');
const freeTxt = (PP.freeItems || []).join('|');
check('C-② 权益清单付费项=真实收费点（成本卡>20 / 复盘完整毛利排行 / 外卖逐行成本与目标利润反算），不再写「订单保存」',
  paidTxt.indexOf('成本卡超过 20 道') >= 0 && paidTxt.indexOf('菜品复盘完整毛利排行') >= 0
  && paidTxt.indexOf('外卖逐行成本明细与目标利润反算') >= 0 && paidTxt.indexOf('订单保存') < 0, paidTxt.slice(0, 90));
check('C-③ 免费项写明外卖/团购单笔试算 + 复盘销量前 10 与覆盖率',
  freeTxt.indexOf('外卖/团购单笔试算') >= 0 && freeTxt.indexOf('销量前 10') >= 0);
check('C-④ 锁卡免费行不再写「日均」，统一「盈亏平衡点」',
  TERMS.resultPage.m1LockFree.indexOf('日均') < 0 && TERMS.resultPage.m1LockFree.indexOf('盈亏平衡点') >= 0, TERMS.resultPage.m1LockFree);
check('C-⑤ 锁卡收费项叫「同行基准」（不再叫 同行对照/行业对照）',
  (TERMS.resultPage.m1LockItems || []).join('|').indexOf('同行基准') >= 0);
const PW = TERMS.paywall;
check('C-⑥ saveLimit 文案=成本卡免费 20 道（不再写「1 家店铺」「菜品数量有限」）',
  PW.saveLimit.content.indexOf('20 道') >= 0 && PW.saveLimit.content.indexOf('1 家店铺') < 0);
check('C-⑦ takeaway 文案=试算汇总免费、逐行成本明细与目标利润反算属会员',
  PW.takeaway.content.indexOf('试算和汇总免费看') >= 0 && PW.takeaway.content.indexOf('逐行成本明细') >= 0
  && PW.takeaway.content.indexOf('目标利润反算') >= 0);
check('C-⑧ dishreview 文案=免费销量前 10+覆盖率、完整毛利排行属会员',
  PW.dishreview.content.indexOf('销量前 10') >= 0 && PW.dishreview.content.indexOf('完整毛利排行') >= 0);
check('C-⑨ real_profit 文案按 R931 新边界（参考利润/费用结构/盈亏平衡点免费）',
  PW.real_profit.content.indexOf('盈亏平衡点') >= 0 && PW.real_profit.content.indexOf('参考利润') >= 0);
check('C-⑩ 全站术语零残留：同行对照 / 行业对照 / 保本线 / 保本点',
  ['同行对照', '行业对照', '保本线', '保本点'].every((w) => read('miniprogram/i18n/terms.js').indexOf(w) < 0));
check('C-⑪ 枢纽标签值=「会员」', TERMS.hub.payTag === '会员', TERMS.hub.payTag);

sec('D · R938 新增售后/反馈链路');
const AR = read('cloudfunctions/applyRefund/index.js');
check('D-① applyRefund：限本人订单 + 已支付 + 7 天内 + 未退款/未申请 + 写 refund_apply=pending + 审计 REFUND_APPLY',
  AR.indexOf('order_no: orderNo, user_id: userId') >= 0 && AR.indexOf('7 * DAY_MS') >= 0
  && AR.indexOf("status: 'pending'") >= 0 && AR.indexOf("'REFUND_APPLY'") >= 0);
const SF = read('cloudfunctions/submitFeedback/index.js');
check('D-② submitFeedback：写 audit_log USER_FEEDBACK + 2~500 字校验', SF.indexOf("'USER_FEEDBACK'") >= 0 && SF.indexOf('content.length < 2') >= 0 && SF.indexOf('content.length > 500') >= 0);
check('D-③ 订单页出参带 refund_apply_status（防重复申请按钮）', read('cloudfunctions/payOrderList/service.js').indexOf('refund_apply_status') >= 0);
check('D-④ 订单页有「申请退款」按钮 + 退款规则入口', read('subpkg/tools/pay/orders.wxml').indexOf('bindtap="onRefund"') >= 0 && read('subpkg/tools/pay/orders.wxml').indexOf('goRefundRules') >= 0);

console.log(`\n===== R939 付费边界一致性守卫结果：${pass} 通过 / ${failN} 失败 =====`);
process.exit(failN === 0 ? 0 : 1);
