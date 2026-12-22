// cloudfunctions/adminRefundMark/service.js —— 批次 6 · 退款标记编排（注入式纯逻辑，可单测）
//
// 「权收数据留」（批次 6 §2.6）：标记退款 → 权益回退至退款生效前状态；订单/数据/记录**不删**。
// 回退策略：优先用该订单发权益时的审计快照（before_expire_at）；缺失则「当前 − 套餐天数」封底 0。
// ⚠️ 不接触 wx-server-sdk；db 操作全部由调用方注入（deps）。
const DAY_MS = 24 * 3600 * 1000;

/**
 * 🔴 R927j（豆包/功夫复核）：**退款按订单级重算权益**（纯函数）——
 *   叠购后只退其中一笔，不能整条覆盖/直接扣天数，否则会抹掉其他有效订单的权益。
 *   🔴 2026-12-22 审计修复（P1 #3）：改为**每笔剩余有效订单的绝对到期** `paid_at + days*DAY_MS`，
 *     取 max —— 绝不再以 now 为基准「重新送整段权益」。
 *     旧口径逐笔 max(now, 当前到期)+days 会把已消费的时间还给用户：
 *       例 1/1、1/20 各买 30 天，4/1 退一笔 ⇒ 旧算法从 now=4/1 起算仍送出 30 天（复活付费）；
 *       新算法对剩余 1/20 那笔取 1/20+30d=2/19（已过期）⇒ newExpireAt 已过期，不再复活。
 *   planDaysOf(planId) 返回该档天数（读不到返回 0 ⇒ 该笔不贡献，不猜）。
 * @param {Array<{plan_id:string, paid_at:number}>} orders 剩余有效订单（已排除本单+退款/待支付）
 * @param {function(string):number} planDaysOf
 * @param {number} now 退款时刻（保留参数兼容旧调用；**不参与计算**，避免复活权益）
 * @returns {number} 新的 expire_at 毫秒（无有效订单 ⇒ 0）
 */
function recomputeExpireAt(orders, planDaysOf, now) {
  let maxExpireAt = 0;
  const list = (orders || []).slice();
  for (const o of list) {
    const days = Number(planDaysOf ? planDaysOf(o.plan_id) : 0) || 0;
    if (!(days > 0)) continue;
    const paidAt = Number(o.paid_at) || 0;
    if (!(paidAt > 0)) continue;
    const absoluteExpireAt = paidAt + days * DAY_MS;
    if (absoluteExpireAt > maxExpireAt) maxExpireAt = absoluteExpireAt;
  }
  return maxExpireAt;
}

/**
 * @param {object} deps {
 *   nowMs, clientRequestId,
 *   readOrder: async (orderNo) => 订单文档|null,
 *   readAuditSnapshot: async (orderNo) => 发权益审计文档|null（after_data.order_no 匹配）,
 *   readPlan: async (planId) => 套餐文档|null,
 *   readEntitlement: async (userId) => 文档|null,
 *   markOrderRefunded: async (orderDocId) => void,
 *   updateEntitlement: async (docId, expireAt, source) => void,
 *   insertRefund: async (doc) => void,
 *   checkIdempotent: async (key) => boolean,
 *   writeAudit: async (p) => void,
 * }
 * @param {object} input { orderId, reason, operatorId, shopId }
 * @returns {Promise<object>} { ok:true, order_id, expire_at_after_refund }
 * @throws {{code:'ORDER_NOT_FOUND'|'REFUND_NOT_ALLOWED'|'ADMIN_OP_IDEMPOTENT'}}
 */
async function refundMark(deps, input) {
  const now = deps.nowMs || Date.now();
  const key = deps.clientRequestId ? `adm_refund_${deps.clientRequestId}` : '';

  if (key && await deps.checkIdempotent(key)) {
    const e = new Error('重复提交');
    e.code = 'ADMIN_OP_IDEMPOTENT';
    throw e;
  }

  // 定位订单
  const order = await deps.readOrder(input.orderId);
  if (!order) {
    const e = new Error('订单不存在');
    e.code = 'ORDER_NOT_FOUND';
    throw e;
  }
  if (order.status === 'refunded') {
    const e = new Error('订单已退款');
    e.code = 'REFUND_NOT_ALLOWED';
    throw e;
  }

  // 查发权益审计快照（before_expire_at）
  const snap = await deps.readAuditSnapshot(input.orderId);
  const snapBefore = snap && snap.after_data && snap.after_data.before_expire_at;

  const userId = order.user_id || '';
  // 🔴 R927g 按店收费：回退的权益 = 订单所属店（order.shop_id）；旧订单无 shop_id 回落 userId
  const entKey = order.shop_id || userId;
  const ent = await deps.readEntitlement(entKey);
  const currentExpireAt = ent ? (ent.expire_at || 0) : 0;
  // 🔴 R928d：单次诊断额度订单 —— 读该档配置一次（判 grants='diag_credit'），下面回退分支复用同一份
  let planDoc = null;
  try { planDoc = deps.readPlan ? await deps.readPlan(order.plan_id) : null; } catch (e) { planDoc = null; }

  // 🔴 R927j：优先「按订单级重算」——读该店未退款有效订单，排除本单后重算 expire_at。
  //   没注入 readPaidOrders（旧调用/旧测试）时回落原「审计快照 / 扣天数」逻辑，保持兼容。
  let refundedExpireAt;
  if (typeof deps.readPaidOrders === 'function' && (order.shop_id || userId)) {
    const paid = await deps.readPaidOrders(order.shop_id || userId);
    const others = (paid || []).filter((o) => (o.order_no || o._id || o.id) !== input.orderId
      && o.status !== 'refunded' && o.status !== 'pending' && o.status !== 'PENDING');
    const daysCache = {};
    const planDaysOf = (pid) => {
      if (!(pid in daysCache)) daysCache[pid] = 0;
      return daysCache[pid];
    };
    // 预读各档天数（异步→同步缓存，供纯函数用）
    for (const o of others) {
      if (o.plan_id in daysCache && daysCache[o.plan_id] > 0) continue;
      try { const pl = await deps.readPlan(o.plan_id); daysCache[o.plan_id] = pl ? (Number(pl.days) || 0) : 0; } catch (e) { daysCache[o.plan_id] = 0; }
    }
    refundedExpireAt = recomputeExpireAt(others, planDaysOf, now);
  } else if (snapBefore !== undefined && snapBefore !== null && Number(snapBefore) >= 0) {
    // 用发放时的精确前值（允许前值=0，表示该订单发放前无权益 → 退回到无权益）
    refundedExpireAt = currentExpireAt >= Number(snapBefore) ? Number(snapBefore) : Math.max(0, currentExpireAt);
  } else {
    const days = planDoc ? (planDoc.days || 30) : 30;
    refundedExpireAt = Math.max(0, currentExpireAt - days * DAY_MS);
  }

  // 🔴 R928d：单次诊断额度退款回收（R927h 豆包复核第 1 条：区分「未用额度」与「已生成报告」）
  //   口径（按店 shop_diagnosis_credit，主键 shop_id）：
  //     · 未用额度（credits_left ≥ 1）⇒ 原子条件扣回 1 次（并发抢扣失败按已用处理，如实记账）；
  //     · 已用（credits_left = 0，即已生成报告/额度已扣）⇒ 没有可扣的未用额度，不扣、记录 used；
  //     · 非单次额度订单（订阅档）⇒ 完全不动额度。
  //   🔴 R928g：报告台账记 `order_no` + 额度行记 `order_nos`/`used_order_nos` ⇒ 按单精确区分：
  //     · 本单已消费（used_order_nos 含本单号，= 已生成报告）⇒ 不扣未用额度，**收回该单对应报告的在线访问**（revoked=true）；
  //     · 本单未消费且 credits_left≥1 ⇒ 原子扣回 1 次，并把本单号从 order_nos 队列移除（防下次消费认领到已退款单）；
  //     · 旧行无队列（升级前数据）⇒ 回落原余额口径，并尝试按单收回（若有报告挂了本单号）。
  let creditReclaimed = 0;
  let creditUsed = false;
  let creditsAfter = null;
  let revokedReports = 0;
  const orderNo = order.order_no || order._id || input.orderId || '';
  const isCreditOrder = !!((planDoc && planDoc.grants === 'diag_credit') || order.grant_kind === 'credit');
  if (isCreditOrder && typeof deps.readCredits === 'function' && typeof deps.deductCredit === 'function') {
    const c = await deps.readCredits(entKey);
    const left = c ? Math.max(0, Number(c.credits_left || 0)) : 0;
    const usedArr = (c && Array.isArray(c.used_order_nos)) ? c.used_order_nos : [];
    const usedByThisOrder = !!(orderNo && usedArr.indexOf(orderNo) >= 0);
    if (usedByThisOrder) {
      // 已用（本单额度已消费 ⇒ 已生成报告）：不扣未用额度；收回该单对应报告访问
      creditUsed = true;
      creditsAfter = left;
      if (typeof deps.revokeReportsByOrder === 'function') {
        revokedReports = Number(await deps.revokeReportsByOrder(entKey, orderNo)) || 0;
      }
    } else if (left >= 1) {
      const okD = await deps.deductCredit(entKey);
      if (okD) {
        creditReclaimed = 1; creditsAfter = left - 1;
        if (typeof deps.releaseCreditOrder === 'function') await deps.releaseCreditOrder(entKey, orderNo);
      } else {
        // 并发被消费/抢扣失败 ⇒ 按已用如实记，并尝试收回对应报告
        creditUsed = true; creditsAfter = 0;
        if (typeof deps.revokeReportsByOrder === 'function') {
          revokedReports = Number(await deps.revokeReportsByOrder(entKey, orderNo)) || 0;
        }
      }
    } else {
      creditUsed = true;
      creditsAfter = 0;
      if (typeof deps.revokeReportsByOrder === 'function') {
        revokedReports = Number(await deps.revokeReportsByOrder(entKey, orderNo)) || 0;
      }
    }
  }

  // 标记订单已退款 + 回收权益（数据保留，不做删除）
  await deps.markOrderRefunded(order._id || order.id);
  if (ent) {
    await deps.updateEntitlement(ent._id || ent.id, refundedExpireAt, ent.source || 'manual');
  }

  // 写 order_refund（第 8 章字段）
  await deps.insertRefund({
    order_id: input.orderId,
    user_id: userId,
    shop_id: order.shop_id || '',
    amount: order.amount != null ? order.amount : 0,
    refund_at: now,
    reason: (input.reason || '').trim(),
    operator: input.operatorId,
  });

  // 留痕（action=ADMIN_REFUND，前后值 + 原因）
  await deps.writeAudit({
    action: 'ADMIN_REFUND',
    operator_type: 'admin',
    operator_id: input.operatorId,
    shop_id: order.shop_id || '',
    before_data: { order_no: input.orderId, expire_at: currentExpireAt, status: order.status },
    after_data: {
      order_no: input.orderId, expire_at: refundedExpireAt, status: 'refunded', refund_at: now,
      // 🔴 R928d：单次额度回收留痕（未用 ⇒ credit_reclaimed=1；已用 ⇒ credit_used=true）
      credit_reclaimed: creditReclaimed, credit_used: creditUsed, credits_left_after: creditsAfter,
      revoked_reports: revokedReports,
    },
    remark: (input.reason || '').trim(),
    idempotency_key: key,
  });

  return {
    ok: true, order_id: input.orderId, expire_at_after_refund: refundedExpireAt,
    credit_reclaimed: creditReclaimed, credit_used: creditUsed, credits_left_after: creditsAfter,
    revoked_reports: revokedReports,
  };
}

module.exports = { refundMark, recomputeExpireAt, DAY_MS };