// cloudfunctions/applyRefund/index.js —— R938（2026-12-19）：用户申请退款（订单页「申请退款」按钮）
//   规则：本人订单 + 已支付(paid/delivered) + 支付后 7 天内 + 未退款/未退款中 ⇒ 在订单上打 refund_apply(pending)
//   + 写审计 REFUND_APPLY；实际退款由管理员在虚拟支付后台发起 → xpay_refund_notify 自动回收权益（R929h 已验）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');
const { resolveAuth } = common;
const { ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

const DAY_MS = 24 * 3600 * 1000;

// 🔴 2026-12-22 审计修复（P2）：与同族写接口一致接写限流。
//   store 必须模块级单例（放 main 里每次新桶 ⇒ 计数恒 1 ⇒ 限流恒不触发）。
const RATE_STORE = new Map();
const rateLimitCheck = common.rateLimit.makeRateLimiter(RATE_STORE);

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const orderNo = String((event && event.order_no) || '').trim();
  const reason = String((event && event.reason) || '').trim().slice(0, 200);
  const clientRequestId = String((event && event.client_request_id)
    || (event && event.input && event.input.client_request_id) || '').trim();
  if (!orderNo) return fail(ERROR_CODES.INVALID_PARAM, '缺少订单号');

  const r = await db.collection('shop_payment_flow').where({ order_no: orderNo, user_id: userId }).limit(1).get();
  const order = (r && r.data && r.data[0]) || null;
  if (!order) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, '没找到这笔订单');

  // 🔴 client_request_id 幂等（重放形态，与 saveCostCard/saveLedger 同口径）：命中即返回首次结果。
  //   排在限流**之前** ⇒ 重放不消耗写额度（与 saveCostCard 本轮修复同口径）。
  const shopId = order.shop_id || userId;
  if (clientRequestId) {
    const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
    if (prior) return ok(prior);
  }

  // 写限流（鉴权 + 幂等之后：重放/非法请求不占额度）
  const rl = await rateLimitCheck(userId);
  if (rl.limited) return fail(rl.code);

  const st = String(order.status || '').toLowerCase();
  if (st === 'refunded') return fail(ERROR_CODES.INVALID_PARAM, '这笔订单已经退过款了');
  if (st === 'refunding') return fail(ERROR_CODES.INVALID_PARAM, '这笔订单退款处理中，请耐心等待');
  if (st !== 'paid' && st !== 'delivered') return fail(ERROR_CODES.INVALID_PARAM, '只有已支付的订单可以申请退款');

  const paidAt = Number(order.paid_at || 0) || 0;
  const now = nowUtc();
  if (!(paidAt > 0) || (now - paidAt) > 7 * DAY_MS) {
    return fail(ERROR_CODES.INVALID_PARAM, '已超过 7 天退款期；如有特殊情况请联系客服');
  }
  if (order.refund_apply && order.refund_apply.status === 'pending') {
    return ok({ applied: true, already: true, order_no: orderNo });
  }

  const upd = await db.collection('shop_payment_flow').where({ _id: order._id, status: order.status }).update({
    data: { refund_apply: { status: 'pending', reason: reason, at: now, user_id: userId } },
  });
  const updated = (upd && (upd.stats ? upd.stats.updated : upd.updated)) || 0;
  if (updated <= 0) return fail(ERROR_CODES.SYSTEM_ERROR, '提交失败，请重试');

  const idempotentResult = { applied: true, order_no: orderNo };
  // 🔴 幂等登记：after_data 存首次结果，idempotency_key 与查重键同源（单源 shopKey）。
  //   audit 失败不阻断主流程（与其它用户侧写接口一致），但那样本次就不登记幂等 ⇒ 下次重放行新申请，
  //   由 order.refund_apply.status==='pending' 兜住，不会重复真正退款。
  try {
    await common.audit.writeAudit(db, {
      action: 'REFUND_APPLY',
      operator_type: 'user',
      operator_id: userId,
      shop_id: shopId,
      before_data: { order_no: orderNo, status: order.status },
      after_data: idempotentResult,
      remark: '用户申请退款（7 天内）',
      idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
    });
  } catch (e) { /* 审计失败不阻断主流程 */ }

  return ok(idempotentResult);
};
