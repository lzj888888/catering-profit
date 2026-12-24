// cloudfunctions/applyRefund/cx_autoRefund.js —— 自动原路退款协议层（2026-12-24）
//
// 官方口径（微信虚拟支付服务端 API，2026-12-17 版文档）：
//   POST https://api.weixin.qq.com/xpay/query_order?access_token=...&pay_sig=...
//   POST https://api.weixin.qq.com/xpay/refund_order?access_token=...&pay_sig=...
//   pay_sig = HMAC-SHA256(AppKey, uri + '&' + post_body_string) → hex
//   ⚠️ post_body 必须与真正发送的 JSON 字符串逐字一致（键序固定、紧凑序列化）。
//   ⚠️ 不支持云调用；云函数内走 HTTPS 直调。
//   ⚠️ refund_order 只启动退款任务；最终成功以 xpay_refund_notify(RetCode=0) 为准，
//      回调已由 xpayNotify 实现（订单 refunded + 单次额度扣回 + 报告收回）。
//
// 纯函数、零 IO：便于 selftest 用官方示例向量对拍，防止签错真钱接口。
'use strict';

const crypto = require('crypto');

const API_QUERY_ORDER = '/xpay/query_order';
const API_REFUND_ORDER = '/xpay/refund_order';
const IOS_ORDER_TYPES = [7, 8]; // 7=苹果iOS支付 8=苹果iOS退款（不支持开发者主动退）
const REFUND_REASON_USER = '3'; // 意愿问题，用户主动退款
const REQ_FROM_USER = '2';      // 用户自己发起退款流程

/** 官方示例向量：calc_pay_sig('/xpay/query_user_balance', '{"openid": "xxx", "user_ip": "127.0.0.1", "env": 0}', '12345') */
function calcPaySig(appKey, uri, bodyStr) {
  if (!appKey || !uri || typeof bodyStr !== 'string' || !bodyStr) return '';
  return crypto.createHmac('sha256', String(appKey))
    .update(String(uri) + '&' + bodyStr, 'utf8').digest('hex');
}

/** 由我方订单号派生唯一退款单号（[8,32] 位字母数字_-，重复发起同单号幂等） */
function makeRefundOrderId(orderNo) {
  const clean = String(orderNo || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (clean.length < 8) return '';
  return ('RF_' + clean).slice(0, 32);
}

/** 固定键序构造 query_order POST body（与发送字节逐字一致） */
function buildQueryOrderBody(p) {
  const o = p || {};
  const obj = {
    openid: String(o.openid || ''),
    env: Number(o.env || 0),
    order_id: String(o.orderId || ''),
  };
  return JSON.stringify(obj);
}

/** 固定键序构造 refund_order POST body（与发送字节逐字一致、pay_sig 对同一字符串） */
function buildRefundOrderBody(p) {
  const o = p || {};
  const obj = {
    openid: String(o.openid || ''),
    order_id: String(o.orderId || ''),
    refund_order_id: String(o.refundOrderId || ''),
    left_fee: Number(o.leftFee || 0),
    refund_fee: Number(o.refundFee || 0),
    biz_meta: String(o.bizMeta || ''),
    refund_reason: String(o.refundReason || REFUND_REASON_USER),
    req_from: String(o.reqFrom || REQ_FROM_USER),
    env: Number(o.env || 0),
  };
  return JSON.stringify(obj);
}

/**
 * 自动直退准入·前置（调官方 query_order 之前）：只判「判定明确可退 + 未使用 + 凭据齐」。
 * 🔴 2026-12-24 教训：此前把「leftFee / orderType」也放进前置检查，而这两个值要 query_order
 *    之后才拿得到 ⇒ 前置检查恒 false（reason=verdict_not_auto），自动退款永远不可能执行。
 *    leftFee / orderType 的校验必须放在 shouldAutoRefund（查单之后）里。
 */
function shouldAutoRefundPre(verdict, ctx) {
  const v = verdict || {};
  const c = ctx || {};
  return v.refundable === true
    && v.code === 'unused_in_window'
    && v.needManual !== true
    && v.usedCore !== true
    && !!c.openid
    && !!c.appKey
    && !!c.appSecret
    && !!c.appId
    && !!c.refundOrderId;
}

/**
 * 自动直退准入（查单后 · fail-closed）：在 shouldAutoRefundPre 基础上再核「全额可退 + 非 iOS」。
 * 任何一项不确定 ⇒ 返回 false，保持 refund_apply(pending) 转人工。
 */
function shouldAutoRefund(verdict, ctx) {
  const c = ctx || {};
  return shouldAutoRefundPre(verdict, c)
    && !IOS_ORDER_TYPES.includes(Number(c.orderType))
    && Number(c.leftFee) > 0
    && Number(c.leftFee) === Number(c.orderAmount);
}

module.exports = {
  API_QUERY_ORDER, API_REFUND_ORDER, IOS_ORDER_TYPES,
  REFUND_REASON_USER, REQ_FROM_USER,
  calcPaySig, makeRefundOrderId, buildQueryOrderBody, buildRefundOrderBody,
  shouldAutoRefundPre, shouldAutoRefund,
};
