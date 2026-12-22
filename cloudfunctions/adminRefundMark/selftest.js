// cloudfunctions/adminRefundMark/selftest.js —— 批次 6 · 退款标记自测（权收数据留）
// 运行： node cloudfunctions/adminRefundMark/selftest.js
// 覆盖验收 7（标记退款 → 权益回收、数据保留、order_refund 有记录）。
const { refundMark, recomputeExpireAt } = require('./service');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}

const NOW = Date.UTC(2026, 8, 15, 12, 0, 0);
const DAY = 24 * 3600 * 1000;

(async () => {
  // 假 DB：订单已支付，发权益时 before=0（新用户 +31 天）
  let order = {
    _id: 'ord_1', order_no: 'MO123', user_id: 'u1', shop_id: 's1',
    amount: 2590, plan_id: 'plan_basic_month', plan_name: '真实利润·月',
    status: 'paid', channel: 'manual', paid_at: NOW,
  };
  let entitlement = { _id: 'ent_1', user_id: 'u1', expire_at: NOW + 31 * DAY, source: 'manual' };
  let refunds = [];
  let audits = [];
  let idemKeys = [];
  const plans = [{ plan_id: 'plan_basic_month', days: 31 }];

  const deps = {
    nowMs: NOW,
    clientRequestId: 'req_ref_001',
    readOrder: async () => order,
    readAuditSnapshot: async () => ({ after_data: { order_no: 'MO123', before_expire_at: 0 } }),
    readPlan: async (id) => plans.find((p) => p.plan_id === id) || null,
    readEntitlement: async () => entitlement,
    markOrderRefunded: async () => { order.status = 'refunded'; },
    updateEntitlement: async (id, expireAt, source) => { entitlement.expire_at = expireAt; entitlement.source = source; },
    insertRefund: async (doc) => { refunds.push(doc); },
    checkIdempotent: async (key) => idemKeys.indexOf(key) >= 0,
    writeAudit: async (p) => { audits.push(p); idemKeys.push(p.idempotency_key || ''); },
  };

  const r = await refundMark(deps, { orderId: 'MO123', reason: '用户申请退款', operatorId: 'adm_op' });

  // 1) 权益回收：退款生效前的状态 = 发权益前（0）→ 回退至 0
  check('退款后 expire_at 回退至发权益前状态(0)', r.expire_at_after_refund === 0 && entitlement.expire_at === 0, `=${entitlement.expire_at}`);
  // 2) 订单状态标记 refunded（数据保留，不删）
  check('订单标记 refunded（不删除）', order.status === 'refunded' && !!order.order_no && !!order.user_id);
  // 3) order_refund 有记录（第 8 章字段）
  check('order_refund 写入（order_id/user_id/amount/reason/operator）',
    refunds.length === 1 && refunds[0].order_id === 'MO123' && refunds[0].user_id === 'u1' && refunds[0].amount === 2590 && refunds[0].operator === 'adm_op');
  check('refund_at 服务端 UTC', refunds[0].refund_at === NOW);
  // 4) 审计 action=ADMIN_REFUND 前后值
  check('审计 action=ADMIN_REFUND + 前后值', audits[0].action === 'ADMIN_REFUND' && audits[0].before_data.expire_at === NOW + 31 * DAY && audits[0].after_data.expire_at === 0 && audits[0].after_data.status === 'refunded');
  check('退款原因入审计', audits[0].remark === '用户申请退款' && audits[0].operator_id === 'adm_op');

  // 幂等：重复提交
  const beforeRefunds = refunds.length;
  let threw = false;
  try { await refundMark(deps, { orderId: 'MO123', reason: 'dup', operatorId: 'adm_op' }); } catch (e) { threw = e.code === 'ADMIN_OP_IDEMPOTENT'; }
  check('重复退款 → ADMIN_OP_IDEMPOTENT', threw);
  check('重复退款不重复写 refund', refunds.length === beforeRefunds);

  // 已退款订单再退 → REFUND_NOT_ALLOWED
  let denied = false;
  try { await refundMark(Object.assign({}, deps, { clientRequestId: 'req_ref_002' }), { orderId: 'MO123', reason: 'again', operatorId: 'adm_op' }); } catch (e) { denied = e.code === 'REFUND_NOT_ALLOWED'; }
  check('已退款订单再退 → REFUND_NOT_ALLOWED', denied);

  // 订单不存在 → ORDER_NOT_FOUND
  let notFound = false;
  try {
    await refundMark(Object.assign({}, deps, { clientRequestId: 'req_ref_003', readOrder: async () => null }), { orderId: 'NOPE', reason: 'x', operatorId: 'adm_op' });
  } catch (e) { notFound = e.code === 'ORDER_NOT_FOUND'; }
  check('订单不存在 → ORDER_NOT_FOUND', notFound);

  // ===== 🔴 R928d：单次诊断额度订单退款回收（区分未用额度 / 已生成报告）=====
  function mkCreditDeps(o) {
    const st = {
      order: { _id: 'ord_c', order_no: o.orderNo, user_id: 'u1', shop_id: 's1', amount: 1990,
        plan_id: 'plan_diag_single', plan_name: '单次经营体检报告', status: 'paid', channel: 'manual', paid_at: NOW },
      ent: { _id: 'ent_c', shop_id: 's1', expire_at: o.expireAt || 0, source: 'manual' },
      credits: { _id: 'cr_1', shop_id: 's1', credits_left: o.left },
      audits: [], calls: { deduct: 0, readCredits: 0 },
    };
    const d = {
      nowMs: NOW,
      clientRequestId: 'req_' + o.orderNo,
      readOrder: async () => st.order,
      readAuditSnapshot: async () => null,
      readPlan: async (id) => (id === 'plan_diag_single' ? { plan_id: id, days: 0, grants: 'diag_credit', diag_credits: 1 } : null),
      readEntitlement: async () => st.ent,
      readPaidOrders: async () => [st.order],
      readCredits: async (key) => { st.calls.readCredits++; return key === 's1' ? st.credits : null; },
      deductCredit: async (key) => {
        st.calls.deduct++;
        if (key === 's1' && st.credits.credits_left >= 1) { st.credits.credits_left -= 1; return true; }
        return false;
      },
      markOrderRefunded: async () => { st.order.status = 'refunded'; },
      updateEntitlement: async () => {},
      insertRefund: async () => {},
      checkIdempotent: async () => false,
      writeAudit: async (p) => { st.audits.push(p); },
    };
    return { d, st };
  }

  // ① 未用额度（credits_left=1）⇒ 按店扣回 1 次，留痕 reclaimed=1
  const A = mkCreditDeps({ orderNo: 'DIAG_UNUSED', left: 1 });
  const rA = await refundMark(A.d, { orderId: 'DIAG_UNUSED', reason: '未使用申请退款', operatorId: 'adm_op' });
  check('R928d-① 单次额度订单·未用（credits_left=1）⇒ 扣回 1 次、余额归 0、reclaimed=1/used=false',
    rA.credit_reclaimed === 1 && rA.credit_used === false && rA.credits_left_after === 0
    && A.st.credits.credits_left === 0 && A.st.calls.deduct === 1,
    JSON.stringify({ reclaimed: rA.credit_reclaimed, used: rA.credit_used, left: A.st.credits.credits_left }));
  check('R928d-② 回收留痕进 ADMIN_REFUND 审计 after_data（reclaimed/used/left）',
    A.st.audits.length === 1 && A.st.audits[0].after_data.credit_reclaimed === 1
    && A.st.audits[0].after_data.credit_used === false && A.st.audits[0].after_data.credits_left_after === 0);

  // ② 已生成报告（额度已扣 ⇒ credits_left=0）⇒ 无未用额度可扣，不扣、记 used=true
  const B = mkCreditDeps({ orderNo: 'DIAG_USED', left: 0 });
  const rB = await refundMark(B.d, { orderId: 'DIAG_USED', reason: '已生成报告后退款', operatorId: 'adm_op' });
  check('R928d-③ 单次额度订单·已用（credits_left=0，已生成报告）⇒ 不扣额度、reclaimed=0/used=true',
    rB.credit_reclaimed === 0 && rB.credit_used === true && rB.credits_left_after === 0
    && B.st.calls.deduct === 0 && B.st.credits.credits_left === 0,
    JSON.stringify({ reclaimed: rB.credit_reclaimed, used: rB.credit_used, deductCalls: B.st.calls.deduct }));

  // ③ 并发抢扣失败（读时还有 1，扣时已被消费）⇒ 如实按已用记，不虚报扣回
  const C = mkCreditDeps({ orderNo: 'DIAG_RACE', left: 1 });
  C.d.deductCredit = async () => { C.st.calls.deduct++; return false; };
  const rC = await refundMark(C.d, { orderId: 'DIAG_RACE', reason: '并发边界', operatorId: 'adm_op' });
  check('R928d-④ 并发抢扣失败（条件更新 0 行）⇒ 不虚报：reclaimed=0/used=true',
    rC.credit_reclaimed === 0 && rC.credit_used === true && rC.credits_left_after === 0);

  // ④ 订阅档订单退款不碰额度（回归）
  const subCalls = { readCredits: 0, deduct: 0 };
  const rSub = await refundMark(Object.assign({}, deps, {
    clientRequestId: 'req_sub_credit_probe',
    readOrder: async () => ({ _id: 'ord_s', order_no: 'MO_SUB', user_id: 'u1', shop_id: 's1', amount: 2590,
      plan_id: 'plan_basic_month', status: 'paid', paid_at: NOW }),
    readAuditSnapshot: async () => ({ after_data: { before_expire_at: 0 } }),
    readEntitlement: async () => ({ _id: 'ent_s', shop_id: 's1', expire_at: NOW + 31 * DAY, source: 'manual' }),
    readCredits: async () => { subCalls.readCredits++; return null; },
    deductCredit: async () => { subCalls.deduct++; return true; },
    markOrderRefunded: async () => {}, updateEntitlement: async () => {}, insertRefund: async () => {},
    checkIdempotent: async () => false, writeAudit: async () => {},
  }), { orderId: 'MO_SUB', reason: '订阅退款', operatorId: 'adm_op' });
  check('R928d-⑤ 订阅档订单退款完全不碰单次额度（readCredits/deductCredit 均 0 次，reclaimed=0）',
    subCalls.readCredits === 0 && subCalls.deduct === 0 && rSub.credit_reclaimed === 0,
    JSON.stringify(subCalls));

  // ===== 🔴 2026-12-22 审计 P1 #3：退款重算不得「退款反而复活/延长付费」=====
  //   场景：1/1、1/20 各买 30 天，4/1 退其中一笔 ⇒ 剩余那笔的绝对到期 = 1/20+30d（已过期）。
  console.log('===== 退款重算 · 绝对到期（不复活付费）=====');
  {
    const d1 = Date.UTC(2026, 0, 1);
    const d20 = Date.UTC(2026, 0, 20);
    const apr1 = Date.UTC(2026, 3, 1);
    const days30 = () => 30;
    const expected = d20 + 30 * DAY; // 1/20 那笔的绝对到期（4/1 时已过期）
    // 退掉 1/1 那笔，剩 1/20 那笔；now=4/1 不应把已消费时间还回来
    const r1 = recomputeExpireAt([{ plan_id: 'p', paid_at: d20 }], days30, apr1);
    check('审计#3 退一笔后 newExpireAt = 剩余订单绝对到期(paid_at+30d)，不按 now 重送',
      r1 === expected, `got=${new Date(r1).toISOString()} expected=${new Date(expected).toISOString()}`);
    check('审计#3 4/1 退款时该权益已过期（newExpireAt <= 1/20+30d < 4/1）',
      r1 <= d20 + 30 * DAY && r1 < apr1, `expire=${new Date(r1).toISOString()}`);
    // 两笔都在：取绝对到期 max（1/20+30d > 1/1+30d）
    const r2 = recomputeExpireAt([{ plan_id: 'p', paid_at: d1 }, { plan_id: 'p', paid_at: d20 }], days30, apr1);
    check('审计#3 多笔取绝对到期 max（不累加、不按 now 起算）', r2 === expected, `got=${new Date(r2).toISOString()}`);
    // 无剩余有效订单 ⇒ 0（彻底回收，非 now+30d）
    const r3 = recomputeExpireAt([], days30, apr1);
    check('审计#3 无剩余订单 ⇒ expire_at=0（不复活）', r3 === 0, `got=${r3}`);
    // planDaysOf 读不到天数(0) ⇒ 该笔不贡献
    const r4 = recomputeExpireAt([{ plan_id: 'unknown', paid_at: d20 }], () => 0, apr1);
    check('审计#3 套餐天数读不到 ⇒ 该笔不贡献（不猜）', r4 === 0, `got=${r4}`);
  }

  console.log(`\n==== adminRefundMark 批次 6 自测结果：${pass} 通过 / ${failN} 失败 ====`);
  process.exit(failN === 0 ? 0 : 1);
})();