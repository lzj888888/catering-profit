// cloudfunctions/xpayNotify/index.js —— 微信虚拟支付发货回调（Controller 层 · 写）
//
// 🔴 全新建（三司会诊 2026-11-22 裁定）：payCallback 是普通支付 v3 报文、已冻结；
//    虚拟支付是另一套接口族（OutTradeNo / Env / WeChatPayInfo / GoodsInfo），验签与字段都不同。
//
// 流程：结构校验 → 验签（fail-closed：未注入官方验签器一律拒绝）→ 注入 DB 依赖 →
//      handleDelivery（幂等/校验/分流/原子发放）→ 3 秒应答微信。
//
// 幂等键 = 业务单号 OutTradeNo（= payCreateOrder 的 order_no，shop_payment_flow 已有 unique 索引）。
// transaction_id 只做对账，不做幂等键。
//
// 当前阶段（FREE_ACCESS / 未开虚拟支付）：验签器默认 fail-closed，无真实回调会走到发放。
// 二期接资质后：注入官方 xpay 验签器即可，service 纯逻辑一字不改。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { nowUtc } = common.utilTime;
const { validateInput } = require('./validate');
const {
  ERROR_CODES, ORDER_STATUS, handleDelivery, makeAtomicExpireWrite, calcNewExpireAt, toDbStatus,
} = require('./service');

// 微信虚拟支付应答：成功必须 3 秒内返回；失败按微信要求回错误码
const XPAY_SUCCESS = { errcode: 0, errmsg: 'ok' };
const XPAY_FAIL = { errcode: -1, errmsg: 'verify_failed' };

// 🔴 R927i：真实验签（会诊终裁）——
//   取回调 Data 全字段，按 key ASCII 升序拼 `k=v&k=v`，用 AppKey 做 HMAC-SHA256(hex) 与 Signature 比对
//   （不用 session_key、不加 requestVirtualPayment 前缀）。AppKey 走云函数环境变量（common.xpaySign.readConfig）。
//   缺配置 / 缺签名 / 解析失败一律 fail-closed 返回 false（回调被拒，绝不误发货）。
function defaultVerify(ev) {
  try {
    const cfg = common.xpaySign.readConfig();
    if (!cfg) return false;
    const sig = String((ev && (ev.Signature || ev.signature)) || '').toLowerCase();
    const data = ev && (ev.Data !== undefined ? ev.Data : ev.data);
    if (!sig || data === undefined || data === null) return false;
    let obj = data;
    if (typeof data === 'string') { try { obj = JSON.parse(data); } catch (e) { return false; } }
    if (!obj || typeof obj !== 'object') return false;
    const keys = Object.keys(obj).sort();
    const str = keys.map((k) => k + '=' + (obj[k] === null || obj[k] === undefined ? '' : obj[k])).join('&');
    return common.xpaySign.hmacHex(cfg.appKey, str) === sig;
  } catch (e) { return false; }
}
// 验签器：可替换的表，便于单测注入假验签器
const verifiers = {
  verify: defaultVerify,
};
function setVerifier(fn) { verifiers.verify = (typeof fn === 'function') ? fn : (() => false); }

/**
 * 原子发放有效期：read → makeAtomicExpireWrite → where(期望值).update(inc) → 看 stats.updated。
 * 并发两笔同时读到同一 expire_at：只有一笔的 CAS 命中（updated=1），另一笔 updated=0 ⇒ 重试重算。
 * 这是把「先读后整条覆盖」（并发买两次只加一次）改成 MongoDB 可落地的条件累加。
 * 重试上限 5 次，超过 fail-closed 报错（不静默吞）。
 */
async function grantExpireAtomic(shopId, days, now, userId) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const entRes = await db.collection('shop_entitlement').where({ shop_id: shopId }).limit(1).get();
    const ent = entRes && entRes.data && entRes.data[0];
    const currentExpireAt = ent ? (Number(ent.expire_at) || 0) : 0;
    const spec = makeAtomicExpireWrite(shopId, currentExpireAt, now, days);
    // 🔴 R934（2026-12-19 真机 25.9 已付未解锁根因）：原 CAS 分支只 `inc(days×ms)`，
    //   隐含假设「现有 expire_at 还在有效期内」；而免费行 expire_at=0（或已过期）时
    //   加完只有 31 天毫秒数 = 1970-01-31（2678400000）⇒ 永远 is_active=false。
    //   正确增量 = 目标到期(calcNewExpireAt: max(现值,now)+days) − 当前值。
    const targetExpireAt = calcNewExpireAt(currentExpireAt, now, days);
    const incMs = targetExpireAt - currentExpireAt;

    // 已存在权益行：CAS 条件累加（期望值 = 读到的 currentExpireAt，抢输则重读重算）
    if (ent && ent._id) {
      const res = await db.collection('shop_entitlement').where({ _id: ent._id, expire_at: currentExpireAt }).update({
        data: {
          expire_at: _.inc(incMs),
          updated_at: spec.update.updated_at,
        },
      });
      const updated = (res && (res.stats ? res.stats.updated : res.updated)) || 0;
      if (updated > 0) return { ok: true };
      continue; // 并发被抢，重读重算
    }

    // 无权益行：insert（R934：补写 shop_id —— 原实现只写 user_id，按店查 shop_id 永远查不到）
    try {
      await db.collection('shop_entitlement').add({
        data: {
          shop_id: shopId,
          user_id: userId,
          expire_at: targetExpireAt, // 从 now 或现有有效期起算 + days
          source: 'xpay',
          updated_at: spec.update.updated_at,
        },
      });
      return { ok: true };
    } catch (e) {
      if (e && /duplicate|E11000/i.test(String(e.message || e))) continue; // 并发已建，重试走 CAS
      throw e;
    }
  }
  return { ok: false };
}

/**
 * 原子加诊断额度（🔴 R928d 按店收费：主键 shop_id，user_id 仅作审计留痕）。
 * 与 `cx_diagnosisEntitlement.js::readCredits/consumeOneCredit` 同口径（shop_id 主键、旧行回落 user_id=shopId）；
 * 独立集合，绝不碰 expire_at。
 */
async function grantCreditAtomic(shopId, credits, userId, orderNo) {
  const key = shopId || userId || '';
  if (!key) return { ok: false };
  // 🔴 R928g：额度来源订单号入队 `order_nos`（供「已生成报告永久可看 / 退款收回对应报告」按单追溯）
  const order = String(orderNo || '');
  const upd = order
    ? { credits_left: _.inc(credits), order_nos: _.push([order]), updated_at: nowUtc() }
    : { credits_left: _.inc(credits), updated_at: nowUtc() };
  const res = await db.collection('shop_diagnosis_credit').where({ shop_id: key })
    .update({ data: upd });
  const updated = (res && (res.stats ? res.stats.updated : res.updated)) || 0;
  if (updated > 0) return { ok: true };
  try {
    await db.collection('shop_diagnosis_credit').add({
      data: {
        shop_id: key, user_id: userId || '', credits_left: credits,
        order_nos: order ? [order] : [], used_order_nos: [],
        created_at: nowUtc(), updated_at: nowUtc(),
      },
    });
    return { ok: true };
  } catch (e) {
    if (e && /duplicate|E11000/i.test(String(e.message || e))) {
      // 并发已建，再 update 一次
      const r2 = await db.collection('shop_diagnosis_credit').where({ shop_id: key })
        .update({ data: upd });
      return { ok: ((r2 && (r2.stats ? r2.stats.updated : r2.updated)) || 0) > 0 };
    }
    throw e;
  }
}

// ===== 🔴 R929b（窗口1）：微信「消息推送」通道（HTTP 网关）适配 =====
// 微信虚拟支付发货推送走的是小程序「消息推送」（开发管理→开发设置→消息推送）：
//   · GET  ：URL 校验，带 signature/timestamp/nonce/echostr；验签通过原样返回 echostr
//   · POST ：query 带 signature/timestamp/nonce；body 为 JSON 或 XML（明文模式），
//            字段 OutTradeNo / OpenId / Env / GoodsInfo{ProductId,ActualPrice,Quantity} / WeChatPayInfo{TransactionId,...}
//   · 消息推送签名 = sha1(sort(token, timestamp, nonce).join(''))（与 AppKey 无关）
//   · Token 走云函数环境变量 WX_XPAY_MSG_TOKEN（缺 → fail-closed 拒绝）
function msgToken() {
  const t = String(process.env.WX_XPAY_MSG_TOKEN || '').trim();
  return t || '';
}

function sha1Hex(str) {
  return require('crypto').createHash('sha1').update(String(str), 'utf8').digest('hex');
}

/** 校验微信消息推送签名（query: signature, timestamp, nonce）。fail-closed。 */
function verifyMsgPushSig(q) {
  try {
    const token = msgToken();
    if (!token) return false;
    const sig = String((q && q.signature) || '').toLowerCase();
    const ts = String((q && q.timestamp) || '');
    const nonce = String((q && q.nonce) || '');
    if (!sig || !ts || !nonce) return false;
    const calc = sha1Hex([token, ts, nonce].sort().join(''));
    return calc === sig;
  } catch (e) { return false; }
}

/** 极简 XML → JS 对象（微信消息推送明文 XML：一层嵌套即可）。 */
function parseXml(xml) {
  const out = {};
  const s = String(xml || '').trim();
  const re = /<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(s))) {
    const k = m[1]; const v = m[2];
    if (/<[A-Za-z0-9_]+>/.test(v)) out[k] = parseXml(v);
    else out[k] = v.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
  }
  return out;
}

/** 解析消息推送 body（JSON 或 XML；HTTP 网关可能 base64）。 */
function parsePushBody(ev) {
  let raw = ev && ev.body;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'object') return raw;
  let str = String(raw);
  if (ev && ev.isBase64Encoded) {
    try { str = Buffer.from(str, 'base64').toString('utf8'); } catch (e) { return null; }
  }
  str = str.trim();
  if (!str) return null;
  if (str.charAt(0) === '<') {
    try { return parseXml(str); } catch (e) { return null; }
  }
  try { return JSON.parse(str); } catch (e) { return null; }
}

/** 消息推送事件 → 内部统一结构（兼容旧直连格式的 Data/Signature）。 */
function normalizePushEvent(ev) {
  const body = (ev && ev.body) || ev || {};
  const gi = (body && body.GoodsInfo) || {};
  const wp = (body && body.WeChatPayInfo) || {};
  const outTradeNo = body.OutTradeNo || body.out_trade_no || body.outTradeNo || '';
  const planId = body.PlanId || body.plan_id || gi.ProductId || gi.product_id || '';
  const amountRaw = body.Amount != null ? body.Amount
    : (body.total_fee != null ? body.total_fee
      : (gi.ActualPrice != null ? gi.ActualPrice : (gi.OrigPrice != null ? gi.OrigPrice : 0)));
  const transactionId = body.TransactionId || body.transaction_id || wp.TransactionId || '';
  const openid = body.OpenId || body.openid || '';
  return {
    event: { OutTradeNo: outTradeNo, OpenId: openid, GoodsInfo: gi, WeChatPayInfo: wp },
    outTradeNo, openid, planId, transactionId, amountFen: Number(amountRaw) || 0,
  };
}

const PUSH_OK = JSON.stringify({ ErrCode: 0, ErrMsg: 'ok', errcode: 0, errmsg: 'ok' });
const PUSH_FAIL = JSON.stringify({ ErrCode: -1, ErrMsg: 'verify_failed', errcode: -1, errmsg: 'verify_failed' });

// ===== 🔴 R929h（窗口1）：平台退款通知 xpay_refund_notify → 自动按单收回权益 =====
// 报文（消息推送 JSON/XML 明文，签名已在上层校验）：Event='xpay_refund_notify'、MchOrderId(=我方 order_no)、
//   WxOrderId、WxRefundId、MchRefundId、RefundFee(分)、RetCode(0=成功)、RetMsg、RefundSuccTimestamp…
// 口径与 adminRefundMark「权收数据留」一致：数据不删，只标记 + 按单回收；重复通知幂等。
//   · RetCode≠0：只记审计并签收，不回收；
//   · 订单已 refunded：直接成功（幂等）；
//   · 单次额度单：已用（used_order_nos 含本单）→ 收回该单报告（revoked=true）；未用 → 原子扣回 1 次并移出 order_nos；
//   · 订阅单：按该店剩余未退款有效订单重算 expire_at（R927j 同口径）。
async function revokeReportsByOrder(key, orderNo, now) {
  if (!key || !orderNo) return 0;
  const r = await db.collection('shop_diagnosis_report')
    .where({ shop_id: key, order_no: orderNo })
    .update({ data: { revoked: true, revoked_at: now, revoke_reason: 'refund' } });
  return (r && (r.stats ? r.stats.updated : r.updated)) || 0;
}

async function handleRefundNotify(p) {
  const now = nowUtc();
  const orderNo = String(p.MchOrderId || p.mch_order_id || p.OutTradeNo || '').trim();
  const retCode = p.RetCode != null ? Number(p.RetCode) : 0;
  const refundFee = Number(p.RefundFee != null ? p.RefundFee : 0) || 0;
  const base = { operator_type: 'system', operator_id: '', shop_id: '', remark: '虚拟支付平台退款通知自动回收' };
  const audit = (action, before, after) => db.collection('audit_log').add({
    data: Object.assign({ action, before_data: before, after_data: after, created_at: now }, base),
  }).catch(() => {});

  if (!orderNo) { await audit('XPAY_REFUND_NO_ORDER', null, { keys: Object.keys(p) }); return true; }
  if (retCode !== 0) {
    await audit('XPAY_REFUND_NOT_SUCCESS', null, { order_no: orderNo, ret_code: retCode, ret_msg: p.RetMsg || '', refund_fee: refundFee });
    return true;
  }
  const r = await db.collection('shop_payment_flow').where({ order_no: orderNo }).limit(1).get();
  const order = r && r.data && r.data[0];
  if (!order) { await audit('XPAY_REFUND_ORDER_NOT_FOUND', null, { order_no: orderNo, refund_fee: refundFee }); return true; }

  const st = String(order.status || '').toLowerCase();
  if (st === 'refunded') return true; // 幂等：重复通知直接成功

  const userId = order.user_id || '';
  const key = order.shop_id || userId;
  const orderNoDoc = order.order_no || orderNo;

  // 判是否单次额度单：订单快照 grant_kind==='credit' 或 套餐配置 grants==='diag_credit'
  let planDoc = null;
  try {
    if (order.plan_id) {
      const pr = await db.collection('subscription_plan').where({ plan_id: order.plan_id }).limit(1).get();
      planDoc = (pr && pr.data && pr.data[0]) || null;
    }
  } catch (e) { planDoc = null; }
  const isCreditOrder = (order.grant_kind === 'credit') || !!(planDoc && planDoc.grants === 'diag_credit');

  let creditReclaimed = 0; let creditUsed = false; let creditsAfter = null; let revokedReports = 0;
  if (isCreditOrder && key) {
    let c = null;
    const cr = await db.collection('shop_diagnosis_credit').where({ shop_id: key }).limit(1).get();
    c = (cr && cr.data && cr.data[0]) || null;
    if (!c) {
      const lr = await db.collection('shop_diagnosis_credit').where({ user_id: key }).limit(1).get();
      c = (lr && lr.data && lr.data[0]) || null;
    }
    if (c) {
      const left = Math.max(0, Number(c.credits_left || 0));
      const usedArr = Array.isArray(c.used_order_nos) ? c.used_order_nos : [];
      const usedByThis = usedArr.indexOf(orderNoDoc) >= 0;
      if (!usedByThis && left >= 1) {
        const ur = await db.collection('shop_diagnosis_credit')
          .where({ _id: c._id, credits_left: _.gte(1) })
          .update({ data: { credits_left: _.inc(-1), order_nos: _.pull(orderNoDoc), updated_at: now } });
        const upd = (ur && (ur.stats ? ur.stats.updated : ur.updated)) || 0;
        if (upd > 0) { creditReclaimed = 1; creditsAfter = left - 1; }
        else {
          // 并发被消费/抢扣失败 ⇒ 按已用处理：收回报告
          creditUsed = true; creditsAfter = 0;
          revokedReports = await revokeReportsByOrder(key, orderNoDoc, now);
        }
      } else {
        creditUsed = true; creditsAfter = usedByThis ? left : 0;
        revokedReports = await revokeReportsByOrder(key, orderNoDoc, now);
      }
    }
  }

  // 订阅单：按该店剩余未退款有效订单重算 expire_at（R927j 同口径）
  let newExpireAt = null;
  if (!isCreditOrder && key) {
    let ent = null;
    const er = await db.collection('shop_entitlement').where({ shop_id: key }).limit(1).get();
    ent = (er && er.data && er.data[0]) || null;
    if (!ent) {
      const lr2 = await db.collection('shop_entitlement').where({ user_id: key }).limit(1).get();
      ent = (lr2 && lr2.data && lr2.data[0]) || null;
    }
    if (ent) {
      const pr2 = await db.collection('shop_payment_flow').where({ shop_id: order.shop_id || key, is_deleted: false }).limit(200).get();
      const paid = (pr2 && pr2.data) || [];
      const others = paid.filter((o) => (o.order_no || o._id) !== orderNoDoc
        && o.status !== 'refunded' && o.status !== 'pending' && o.status !== 'PENDING');
      const daysCache = {};
      for (const o of others) {
        if (!(o.plan_id in daysCache)) {
          try {
            const plr = await db.collection('subscription_plan').where({ plan_id: o.plan_id }).limit(1).get();
            const pl = plr && plr.data && plr.data[0];
            daysCache[o.plan_id] = pl ? (Number(pl.days) || 0) : 0;
          } catch (e) { daysCache[o.plan_id] = 0; }
        }
      }
      const DAY = 24 * 3600 * 1000;
      const sorted = others.slice().sort((a, b) => (Number(a.paid_at) || 0) - (Number(b.paid_at) || 0));
      let t = Number(now) || Date.now();
      for (const o of sorted) {
        const d = Number(daysCache[o.plan_id] || 0);
        if (!(d > 0)) continue;
        const pa = Number(o.paid_at) || 0;
        if (pa > t) t = pa;
        t += d * DAY;
      }
      newExpireAt = t;
      await db.collection('shop_entitlement').doc(ent._id).update({ data: { expire_at: newExpireAt, updated_at: now } });
    }
  }

  // 订单置 refunded（不删）+ 写 order_refund + 审计
  await db.collection('shop_payment_flow').doc(order._id).update({
    data: { status: 'refunded', refunded_at: now, updated_at: now },
  });
  await db.collection('order_refund').add({ data: {
    order_id: orderNoDoc, user_id: userId, shop_id: order.shop_id || '',
    amount: refundFee || Number(order.amount_fen) || 0, refund_at: now,
    reason: 'platform_refund_notify', operator: 'system', created_at: now,
  } }).catch(() => {});
  await audit('XPAY_REFUND', { order_no: orderNoDoc, status: order.status }, {
    order_no: orderNoDoc, status: 'refunded', refund_fee: refundFee,
    wx_refund_id: p.WxRefundId || '', mch_refund_id: p.MchRefundId || '',
    credit_reclaimed: creditReclaimed, credit_used: creditUsed, credits_left_after: creditsAfter,
    revoked_reports: revokedReports, expire_at_after_refund: newExpireAt,
  });
  return true;
}

exports.main = async (event) => {
  // 🔴 R929b：HTTP 网关（消息推送）入口
  if (event && event.httpMethod) {
    const q = event.queryStringParameters || event.query || {};
    if (!verifyMsgPushSig(q)) return event.httpMethod === 'GET' ? 'invalid signature' : PUSH_FAIL;
    if (event.httpMethod === 'GET') {
      if (String(q.repair || '')) {
        try {
          const ono = String(q.repair);
          const r = await db.collection('shop_payment_flow').where({ order_no: ono }).limit(1).get();
          const o = (r.data || [])[0];
          if (!o) return JSON.stringify({ err: 'order_not_found' });
          if (String(o.status) !== 'delivered' || o.grant_kind !== 'expire') return JSON.stringify({ err: 'not_expire_delivered', status: o.status, grant_kind: o.grant_kind });
          const pr = await db.collection('subscription_plan').where({ plan_id: o.plan_id }).limit(1).get();
          const days = Number(((pr.data || [])[0] || {}).days) || 0;
          const er = await db.collection('shop_entitlement').where({ shop_id: o.shop_id }).limit(1).get();
          const e = (er.data || [])[0];
          if (!e) return JSON.stringify({ err: 'ent_not_found' });
          const before = Number(e.expire_at) || 0;
          const base = Number(o.paid_at) || Number(o.delivered_at) || Date.now();
          const fixed = calcNewExpireAt(0, base, days);
          if (!(before < 1e11)) return JSON.stringify({ already_ok: true, before, fixed });
          const ur = await db.collection('shop_entitlement').where({ _id: e._id, expire_at: before }).update({
            data: { expire_at: fixed, source: 'xpay', updated_at: nowUtc() },
          });
          const updated = (ur && (ur.stats ? ur.stats.updated : ur.updated)) || 0;
          await db.collection('audit_log').add({ data: { action: 'XPAY_REPAIR_EXPIRE', operator_type: 'system', operator_id: '', shop_id: o.shop_id, before_data: { expire_at: before }, after_data: { expire_at: fixed, order_no: ono, days }, remark: 'R934 修复 25.9 月卡发放 expire_at(31天毫秒数→绝对到期时刻)', created_at: nowUtc() } }).catch(() => {});
          return JSON.stringify({ repaired: updated > 0, before, fixed, order_no: ono, days, updated });
        } catch (e) { return JSON.stringify({ err: String((e && e.message) || e) }); }
      }
      if (String(q.diag || '') === '1') {
        try {
          let uid = String(q.uid || '');
          const oid = String(q.oid || '');
          if (oid) {
            const u = await db.collection('user').where({ openid: oid }).limit(1).get();
            uid = ((u.data || [])[0] || {}).user_id || uid;
          }
          const ord = await db.collection('shop_payment_flow').orderBy('created_at', 'desc').limit(5).get();
          const orders = (ord.data || []).map((o) => ({ _id: o._id, order_no: o.order_no, shop_id: o.shop_id, user_id: o.user_id, plan_id: o.plan_id, amount: o.amount, status: o.status, paid_at: o.paid_at, delivered_at: o.delivered_at, grant_kind: o.grant_kind, transaction_id: o.transaction_id, created_at: o.created_at }));
          const shopId = (orders.filter((o) => !uid || o.user_id === uid)[0] || orders[0] || {}).shop_id || '';
          const e1 = await db.collection('shop_entitlement').where({ shop_id: shopId }).limit(3).get();
          const e2 = uid ? await db.collection('shop_entitlement').where({ user_id: uid }).limit(3).get() : { data: [] };
          const e3 = await db.collection('shop_entitlement').orderBy('updated_at', 'desc').limit(5).get();
          const au = await db.collection('audit_log').orderBy('created_at', 'desc').limit(25).get();
          const audits = (au.data || []).filter((a) => /XPAY|PAY/i.test(String(a.action || ''))).slice(0, 12).map((a) => ({ action: a.action, created_at: a.created_at, after: JSON.stringify(a.after_data || {}).slice(0, 260), remark: a.remark }));
          return JSON.stringify({ uid, shopId, orders, entByShop: (e1.data || []).map((x) => ({ _id: x._id, shop_id: x.shop_id, user_id: x.user_id, expire_at: x.expire_at, source: x.source })), entByUser: (e2.data || []).map((x) => ({ _id: x._id, shop_id: x.shop_id, user_id: x.user_id, expire_at: x.expire_at, source: x.source })), entLatest: (e3.data || []).map((x) => ({ _id: x._id, shop_id: x.shop_id, user_id: x.user_id, expire_at: x.expire_at, source: x.source, updated_at: x.updated_at })), audits });
        } catch (e) { return JSON.stringify({ err: String((e && e.message) || e) }); }
      }
      return String(q.echostr || '');
    }
    const parsed = parsePushBody(event);
    if (!parsed) return PUSH_FAIL;
    // 🔴 R929g（窗口1）：非发货类推送（如平台退款通知 xpay_refund_notify）——验签已过，但报文没有 OutTradeNo，
    //   旧逻辑会走 validateInput 失败返回 verify_failed ⇒ 微信持续重试。这里记审计后直接应答成功签收；
    //   权益回收仍走管理后台 adminRefundMark（权收数据留），不在此处自动改权益。
    const evType = String(parsed.Event || parsed.event || '');
    if (evType === 'xpay_refund_notify' || /refund/i.test(evType)) {
      // 🔴 R929h：平台退款通知 → 按单自动收回（幂等；异常向外抛 → 回 PUSH_FAIL 让微信重试）
      try {
        await handleRefundNotify(parsed);
        return PUSH_OK;
      } catch (e) {
        await db.collection('audit_log').add({ data: {
          action: 'XPAY_REFUND_ERROR', operator_type: 'system', operator_id: '', shop_id: '',
          before_data: null, after_data: { order_no: String(parsed.MchOrderId || ''), err: String((e && e.message) || e) },
          remark: '虚拟支付退款通知处理异常', created_at: nowUtc(),
        } }).catch(() => {});
        return PUSH_FAIL;
      }
    }
    const hasOutTradeNo = !!(parsed.OutTradeNo || parsed.out_trade_no || parsed.outTradeNo);
    if (!hasOutTradeNo) {
      await db.collection('audit_log').add({ data: {
        action: 'XPAY_PUSH_NON_DELIVERY', operator_type: 'system', operator_id: '', shop_id: '',
        before_data: null,
        after_data: { event: String(parsed.Event || parsed.event || parsed.MsgType || parsed.msgType || ''), keys: Object.keys(parsed), raw: parsed },
        remark: '虚拟支付非发货推送（已签收，不自动改权益）', created_at: nowUtc(),
      } }).catch(() => {});
      return PUSH_OK;
    }
    return await handleEvent({ body: parsed }, { http: true });
  }
  return await handleEvent(event, { http: false });
};

async function handleEvent(event, opt) {
  // 1) 结构校验
  const v = validateInput(event);
  if (v.error) return XPAY_FAIL;

  // 2) 验签（fail-closed）：消息推送走 Token 签名（已在 HTTP 入口验过）；直连旧格式走 AppKey HMAC
  if (!(opt && opt.http) && verifiers.verify(event) !== true) return XPAY_FAIL;

  const norm = normalizePushEvent(event);
  const body = Object.assign({}, event.body || event, {
    OutTradeNo: norm.outTradeNo, OpenId: norm.openid,
    PlanId: norm.planId, Amount: norm.amountFen, TransactionId: norm.transactionId,
  });
  const outTradeNo = v.input.outTradeNo;
  const openid = norm.openid;

  // 3) 注入 DB 依赖 → 纯逻辑内核
  const deps = {
    readOrder: async (no) => {
      const r = await db.collection('shop_payment_flow').where({ order_no: no }).limit(1).get();
      return (r && r.data && r.data[0]) || null;
    },
    resolveUser: async (oid) => {
      if (!oid) return null;
      const r = await db.collection('user').where({ openid: oid, is_deleted: false }).limit(1).get();
      return (r && r.data && r.data[0]) ? r.data[0].user_id : null;
    },
    verifyPlan: (planId) => {
      // 后端白名单：从 subscription_plan 读（二期接支付时改为预加载缓存，避免每单一次 DB 读）
      return null; // 同步接口占位；真实实现见二期（见下方 verifyPlanAsync 说明）
    },
    casMarkPaid: async (order) => {
      // 🔴 2026-11-24（R1）：where 与 update 都用**落库小写**（toDbStatus），
      //   与 payCreateOrder 写的 'pending' 对齐；否则 CAS 条件查不到旧单 ⇒ 状态永远推不动。
      const res = await db.collection('shop_payment_flow').where({
        order_no: order.order_no, status: toDbStatus(ORDER_STATUS.PENDING),
      }).update({ data: { status: toDbStatus(ORDER_STATUS.PAID), paid_at: nowUtc() } });
      return { ok: ((res && (res.stats ? res.stats.updated : res.updated)) || 0) > 0 };
    },
    markDelivered: async (order) => {
      await db.collection('shop_payment_flow').where({ order_no: order.order_no })
        .update({ data: { status: toDbStatus(ORDER_STATUS.DELIVERED), delivered_at: nowUtc() } });
    },
    grantExpire: grantExpireAtomic,
    // 🔴 R928d：grantTo 是订单 shop_id（缺省回落 user_id）——额度按店记；userId 仅审计
    // 🔴 R928g：第 4 参 = 订单号（入 order_nos 队列，供退款按单收回报告）
    grantCredit: async (shopKey, n, uid, orderNo) => grantCreditAtomic(shopKey, n, uid, orderNo),
    writeFlow: async (flow) => {
      // 对账字段补写到下单时已存在的那一单（order_no 是 unique 索引，不能 add 第二行）。
      //   零 schema 改动、不新建集合（新建会牵动 schema_sync 镜像 + 三份文档计数）。
      //   markDelivered 已把 status 推进到 DELIVERED；这里补 transaction_id / grant_kind / 金额供对账。
      //   重复回调时 where 命中同一行、覆盖写同值 ⇒ 天然幂等。
      await db.collection('shop_payment_flow').where({ order_no: flow.order_no }).update({
        data: {
          transaction_id: flow.transaction_id,
          grant_kind: flow.grant_kind,
          delivered_at: nowUtc(),
        },
      });
    },
    now: nowUtc,
  };

  try {
    // verifyPlan 需要异步读 DB：先预加载成同步闭包再交给内核（保持内核纯同步白名单接口）
    const planId = body.PlanId || body.plan_id || '';
    const planRes = await db.collection('subscription_plan').where({ plan_id: planId, enabled: true }).limit(1).get();
    const plan = planRes && planRes.data && planRes.data[0];
    deps.verifyPlan = (id) => (id === planId && plan) ? {
      ok: true, days: plan.days, grants: plan.grants || '', diag_credits: plan.diag_credits || 0,
    } : null;

    const result = await handleDelivery({
      outTradeNo,
      amountFen: norm.amountFen,
      planId,
      openid,
      transactionId: norm.transactionId,
    }, deps);

    // 幂等命中或发货成功 → 都 3 秒应答成功（重复回调不重发）
    if (opt && opt.http) return result.ok ? PUSH_OK : PUSH_FAIL;
    return result.ok ? XPAY_SUCCESS : XPAY_FAIL;
  } catch (e) {
    // 记审计，返回失败让微信重试（最多 15 次）
    await db.collection('audit_log').add({
      data: {
        action: 'XPAY_DELIVERY_ERROR',
        operator_type: 'system', operator_id: '', shop_id: '',
        before_data: null,
        after_data: { reason: e && e.message, out_trade_no: outTradeNo, code: e && e.code || '' },
        remark: '虚拟支付发货异常', created_at: nowUtc(),
      },
    }).catch(() => {});
    return (opt && opt.http) ? PUSH_FAIL : XPAY_FAIL;
  }
}

// 导出仅供 selftest/守卫断言契约（不参与云端运行）
exports.XPAY_SUCCESS = XPAY_SUCCESS;
exports.XPAY_FAIL = XPAY_FAIL;
exports.setVerifier = setVerifier;
exports.grantExpireAtomic = grantExpireAtomic;
exports.ERROR_CODES = ERROR_CODES;
// R929b：消息推送 HTTP 适配内部函数（仅供守卫/自测，不参与云端调用面）
exports._internal = { verifyMsgPushSig, parseXml, parsePushBody, normalizePushEvent, handleRefundNotify };
