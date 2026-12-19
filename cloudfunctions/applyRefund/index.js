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

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const orderNo = String((event && event.order_no) || '').trim();
  const reason = String((event && event.reason) || '').trim().slice(0, 200);
  if (!orderNo) return fail(ERROR_CODES.INVALID_PARAM, '缺少订单号');

  const r = await db.collection('shop_payment_flow').where({ order_no: orderNo, user_id: userId }).limit(1).get();
  const order = (r && r.data && r.data[0]) || null;
  if (!order) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, '没找到这笔订单');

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

  await db.collection('audit_log').add({
    data: {
      action: 'REFUND_APPLY', operator_type: 'user', operator_id: userId, shop_id: order.shop_id || '',
      before_data: { order_no: orderNo, status: order.status },
      after_data: { order_no: orderNo, amount: order.amount, plan_id: order.plan_id, reason: reason },
      remark: '用户申请退款（7 天内）', created_at: now,
    },
  }).catch(() => {});

  return ok({ applied: true, order_no: orderNo });
};
