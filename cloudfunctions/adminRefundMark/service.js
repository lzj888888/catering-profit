// cloudfunctions/adminRefundMark/service.js —— 批次 6 · 退款标记编排（注入式纯逻辑，可单测）
//
// 「权收数据留」（批次 6 §2.6）：标记退款 → 权益回退至退款生效前状态；订单/数据/记录**不删**。
// 回退策略：优先用该订单发权益时的审计快照（before_expire_at）；缺失则「当前 − 套餐天数」封底 0。
// ⚠️ 不接触 wx-server-sdk；db 操作全部由调用方注入（deps）。
const DAY_MS = 24 * 3600 * 1000;

/**
 * 🔴 R927j（豆包/功夫复核）：**退款按订单级重算权益**（纯函数）——
 *   叠购后只退其中一笔，不能整条覆盖/直接扣天数，否则会抹掉其他有效订单的权益。
 *   口径：把该店「未退款的有效订单」按 paid_at 升序串起来，逐笔 max(now, 当前到期) + days 累加；
 *   planDaysOf(planId) 返回该档天数（读不到返回 0 ⇒ 该笔不贡献，不猜）。
 * @param {Array<{plan_id:string, paid_at:number}>} orders
 * @param {function(string):number} planDaysOf
 * @param {number} now 退款时刻（重算基准：已过去的时间不再给）
 * @returns {number} 新的 expire_at 毫秒
 */
function recomputeExpireAt(orders, planDaysOf, now) {
  const base = Number(now) || Date.now();
  const list = (orders || []).slice().sort((a, b) => (Number(a.paid_at) || 0) - (Number(b.paid_at) || 0));
  let t = base;
  for (const o of list) {
    const days = Number(planDaysOf ? planDaysOf(o.plan_id) : 0) || 0;
    if (!(days > 0)) continue;
    const p = Number(o.paid_at) || 0;
    if (p > t) t = p;
    t += days * DAY_MS;
  }
  return t;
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
  const ent = await deps.readEntitlement(order.shop_id || userId);
  const currentExpireAt = ent ? (ent.expire_at || 0) : 0;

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
    const plan = await deps.readPlan(order.plan_id);
    const days = plan ? (plan.days || 30) : 30;
    refundedExpireAt = Math.max(0, currentExpireAt - days * DAY_MS);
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
    after_data: { order_no: input.orderId, expire_at: refundedExpireAt, status: 'refunded', refund_at: now },
    remark: (input.reason || '').trim(),
    idempotency_key: key,
  });

  return { ok: true, order_id: input.orderId, expire_at_after_refund: refundedExpireAt };
}

module.exports = { refundMark, recomputeExpireAt, DAY_MS };