// cloudfunctions/common/xpaySign.js —— 微信虚拟支付签名（R927g · 真支付批次）
//
// 🔴 设计约束：
//   · AppKey / OfferID **绝不写进仓库** —— 一律从云函数环境变量读：
//       WX_XPAY_OFFER_ID   虚拟支付 OfferID
//       WX_XPAY_APPKEY     现网 AppKey（仅服务端持有）
//       WX_XPAY_ENV        0=现网 1=沙箱（默认 0）
//   · 纯函数、零 IO：便于 selftest 用自造密钥对拍；配了缺哪个就 fail-closed（返回 error，不猜）。
//   · signData 必须是**紧凑 JSON 字符串**（键序固定按官方字段顺序），前端只透传不改写。
//
// 签名口径（按微信小程序虚拟支付「道具直购」文档）：
//   paySig    = HMAC-SHA256(AppKey, 'requestVirtualPayment' + '&' + signDataString) → hex
//   signature = HMAC-SHA256(session_key, signDataString)                             → hex
//   🔴 R929a（窗口1 对照官方文档「签名详解」纠错）：wx API 的 uri 固定为 requestVirtualPayment，
//     拼接公式是 uri + '&' + signData（此前漏了 '&' ⇒ 真机会 -15006 paySig 错误）。
//   ⚠️ 首次真机联调若报签名错，优先核对这两条口径与文档是否一致（在 B 号窗口 1 验证）。
'use strict';

const crypto = require('crypto');

/** 从环境变量读配置（缺项返回 null，由调用方 fail-closed） */
function readConfig(env) {
  const e = env || process.env || {};
  const offerId = String(e.WX_XPAY_OFFER_ID || '').trim();
  const appKey = String(e.WX_XPAY_APPKEY || '').trim();
  const envNum = e.WX_XPAY_ENV === undefined || e.WX_XPAY_ENV === '' ? 0 : Number(e.WX_XPAY_ENV);
  if (!offerId || !appKey) return null;
  return { offerId, appKey, env: (envNum === 1 ? 1 : 0) };
}

function hmacHex(key, data) {
  return crypto.createHmac('sha256', String(key)).update(String(data), 'utf8').digest('hex');
}

/**
 * 构造 signData 紧凑 JSON（键序固定：offerId,buyQuantity,env,currencyType,productId,goodsPrice,outTradeNo,attach）。
 * @param {{offerId:string, productId:string, goodsPrice:number, outTradeNo:string, env?:number, buyQuantity?:number, currencyType?:string, attach?:string}} p
 * @returns {string}
 */
function buildSignData(p) {
  const o = p || {};
  const obj = {
    offerId: String(o.offerId || ''),
    buyQuantity: Number(o.buyQuantity || 1),
    env: Number(o.env || 0),
    currencyType: String(o.currencyType || 'CNY'),
    productId: String(o.productId || ''),
    goodsPrice: Number(o.goodsPrice || 0),
    outTradeNo: String(o.outTradeNo || ''),
  };
  if (o.attach !== undefined && o.attach !== null && o.attach !== '') obj.attach = String(o.attach);
  return JSON.stringify(obj);
}

/** paySig = HMAC-SHA256(AppKey, 'requestVirtualPayment' + '&' + signData)（官方「签名详解」：uri + '&' + signData） */
function paySig(appKey, signDataStr) {
  return hmacHex(appKey, 'requestVirtualPayment&' + String(signDataStr || ''));
}

/** signature = HMAC-SHA256(session_key, signData)（session_key 来自 wx.login code → code2Session） */
function signature(sessionKey, signDataStr) {
  return hmacHex(sessionKey, String(signDataStr || ''));
}

module.exports = { readConfig, buildSignData, paySig, signature, hmacHex };
