// cloudfunctions/applyRefund/index.js —— R938（2026-12-19）：用户申请退款（订单页「申请退款」按钮）
//   规则：本人订单 + 已支付(paid/delivered) + 支付后 7 天内 + 未退款/未退款中 ⇒ 在订单上打 refund_apply(pending)
//   + 写审计 REFUND_APPLY；
//   🔴 2026-12-24 升级「未使用自动直退」：先由 judgeRefund() 判定（7 天内 + 未导出 + 未出诊断报告），
//      明确可退且官方 /xpay/query_order 确认全额可退、非 iOS 时，直接调 /xpay/refund_order 原路退回；
//      判不了 / 接口失败 / iOS 订单一律 fail-closed 保留 refund_apply(pending) 转人工。
//      最终退款成功以 xpay_refund_notify(RetCode=0) 为准，回调自动回收权益（R929h 已验）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const https = require('https');
// 🔴 2026-12-24 真云教训：云函数运行时是 Node 8.9，**没有全局 URL 类**（Node 10 才成全局）。
//    此前 httpsJson 里用了全局 URL 构造器 ⇒ query_fail:URL is not defined ⇒ 自动退款恒转人工。
//    改用 Node 6 起就有的 require('url').parse，并直接取 hostname/path，不用任何新语法。
const urlParse = require('url').parse;

const common = require('./common');
const auto = require('./cx_autoRefund');
const { resolveAuth } = common;
const { ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

const DAY_MS = 24 * 3600 * 1000;

// 🔴 2026-12-22 审计修复（P2）：与同族写接口一致接写限流。
//   store 必须模块级单例（放 main 里每次新桶 ⇒ 计数恒 1 ⇒ 限流恒不触发）。
const RATE_STORE = new Map();
const rateLimitCheck = common.rateLimit.makeRateLimiter(RATE_STORE);

// access_token 模块级缓存（同一实例内复用，减少 HTTPS 次数防 20s 超时）
let TOKEN_CACHE = { token: '', expireAt: 0 };

function httpsJson(method, url, bodyStr, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = urlParse(url);
    const headers = {};
    if (bodyStr) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyStr, 'utf8');
    }
    const ms = timeoutMs || 4500;
    const req = https.request({
      hostname: u.hostname, path: u.path, method, headers,
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); }
        catch (e) { reject(new Error('bad json: ' + String(buf).slice(0, 120))); }
      });
    });
    // 🔴 三司会诊（豆包/功夫一致）：Node 8.9 下 options.timeout 会被静默忽略，
    //    必须显式 req.setTimeout + 监听 'timeout' + abort，才能真正防 20s 平台 kill。
    req.setTimeout(ms, () => { req.abort(); reject(new Error('https_timeout')); });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function getAccessToken(appId, appSecret) {
  if (TOKEN_CACHE.token && Date.now() < TOKEN_CACHE.expireAt - 60000) return TOKEN_CACHE.token;
  const url = 'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid='
    + encodeURIComponent(appId) + '&secret=' + encodeURIComponent(appSecret);
  const j = await httpsJson('GET', url, null, 4500);
  if (!j || !j.access_token) throw new Error('token_fail:' + ((j && j.errcode) || 'unknown'));
  TOKEN_CACHE = { token: j.access_token, expireAt: Date.now() + (Number(j.expires_in) || 7200) * 1000 };
  return TOKEN_CACHE.token;
}

/** 查本单「已使用核心权益」凭证：fail-closed，只要有任何凭证即判已使用 */
async function readUsageEvidence(shopId, orderNo, paidAt) {
  const [repRes, creditRes, auditRes] = await Promise.all([
    db.collection('shop_diagnosis_report').where({ shop_id: shopId, order_no: orderNo }).limit(1).get(),
    db.collection('shop_diagnosis_credit').where({ shop_id: shopId }).limit(1).get(),
    db.collection('audit_log').where({ shop_id: shopId }).orderBy('created_at', 'desc').limit(30).get(),
  ]);
  const rep = (repRes && repRes.data && repRes.data[0]) || null;
  const credit = (creditRes && creditRes.data && creditRes.data[0]) || null;
  const audits = (auditRes && auditRes.data) || [];
  const diagIssued = !!(rep && rep.revoked !== true)
    || !!(credit && Array.isArray(credit.used_order_nos) && credit.used_order_nos.indexOf(orderNo) >= 0);
  const exported = audits.some((a) => (Number(a.created_at) || 0) >= (Number(paidAt) || 0)
    && /EXPORT|导出/i.test(String(a.action || '') + ' ' + String(a.remark || '')));
  return { diagIssued, exported };
}

/**
 * 自动原路退款（fail-closed）：返回 { started, refundOrderId?, refundFee?, reason? }。
 * 任何一步异常都不抛出给前端，只写审计并转人工。
 */
async function tryAutoRefund(order, auth, shopId, orderNo, paidAt, now) {
  const cfg = common.xpaySign.readConfig();
  const appSecret = String(process.env.WX_XPAY_APPSECRET || '').trim();
  const appId = String((ctxAppId() || process.env.WX_XPAY_APPID || '')).trim();
  const refundOrderId = auto.makeRefundOrderId(orderNo);
  const orderAmount = Number(order.amount || 0);

  // 先判定 + 查使用凭证（判不了 / 已使用 / 超窗 ⇒ 直接转人工）
  const ev = await readUsageEvidence(shopId, orderNo, paidAt);
  const verdict = common.judgeRefund({
    paidAtMs: paidAt, nowMs: now,
    exported: ev.exported, diagIssued: ev.diagIssued,
  });
  const basic = { verdict: verdict.code, needManual: true };

  // 🔴 三司会诊（豆包）：后端 kill switch —— 显式把 WX_XPAY_AUTO_REFUND 设为 '0' 即切纯人工，
  //    真云冒烟不过时立即关闭，不让真实用户当探针。默认（未配置）保持开启。
  if (String(process.env.WX_XPAY_AUTO_REFUND || '').trim() === '0') {
    return Object.assign({ started: false, reason: 'auto_refund_disabled_manual' }, basic);
  }

  // 前置准入只判 verdict + 凭据（leftFee/orderType 要 query_order 之后才有）
  const preCtx = {
    openid: auth.openid, appKey: cfg && cfg.appKey, appSecret, appId, refundOrderId,
  };
  if (!auto.shouldAutoRefundPre(verdict, preCtx)) {
    // 🔴 三司会诊（功夫）：区分「判定不可退」与「配置缺失」，避免又出现 ② ③ 同码难查。
    const missing = ['openid', 'appKey', 'appSecret', 'appId', 'refundOrderId']
      .filter((k) => !preCtx[k]).join(',');
    const why = missing ? ('pre_gate_missing:' + missing) : ('pre_gate_verdict:' + verdict.code);
    return Object.assign({ started: false, reason: why }, basic);
  }

  let token = '';
  let qRes = null;
  try {
    token = await getAccessToken(appId, appSecret);
    const qBody = auto.buildQueryOrderBody({ openid: auth.openid, orderId: orderNo, env: cfg.env });
    const qSig = auto.calcPaySig(cfg.appKey, auto.API_QUERY_ORDER, qBody);
    qRes = await httpsJson('POST', 'https://api.weixin.qq.com' + auto.API_QUERY_ORDER
      + '?access_token=' + encodeURIComponent(token) + '&pay_sig=' + qSig, qBody, 4500);
  } catch (e) {
    return Object.assign({ started: false, reason: 'query_fail:' + String(e.message || e).slice(0, 80) }, basic);
  }
  if (!qRes || qRes.errcode !== 0 || !qRes.order) {
    return Object.assign({ started: false, reason: 'query_errcode:' + ((qRes && qRes.errcode) || 'unknown') }, basic);
  }
  const wxOrder = qRes.order;
  // 已在退款中 / 已退款完成 ⇒ 幂等返回，不重复发起
  if (wxOrder.status === 5 || wxOrder.status === 8) {
    return { started: true, already: true, refundOrderId: refundOrderId, verdict: verdict.code, needManual: false };
  }
  if (wxOrder.status !== 4) {
    return Object.assign({ started: false, reason: 'order_status:' + wxOrder.status }, basic);
  }
  if (!auto.shouldAutoRefund(verdict, {
    openid: auth.openid, appKey: cfg.appKey, appSecret, appId, refundOrderId,
    orderAmount, orderType: wxOrder.order_type, leftFee: wxOrder.left_fee,
  })) return Object.assign({ started: false, reason: 'left_fee_or_ios_blocked' }, basic);

  const leftFee = Number(wxOrder.left_fee);
  let rRes = null;
  try {
    const rBody = auto.buildRefundOrderBody({
      openid: auth.openid, orderId: orderNo, refundOrderId: refundOrderId,
      leftFee: leftFee, refundFee: leftFee, env: cfg.env,
    });
    const rSig = auto.calcPaySig(cfg.appKey, auto.API_REFUND_ORDER, rBody);
    rRes = await httpsJson('POST', 'https://api.weixin.qq.com' + auto.API_REFUND_ORDER
      + '?access_token=' + encodeURIComponent(token) + '&pay_sig=' + rSig, rBody, 4500);
  } catch (e) {
    return Object.assign({ started: false, reason: 'refund_fail:' + String(e.message || e).slice(0, 80) }, basic);
  }
  if (!rRes || rRes.errcode !== 0) {
    return Object.assign({ started: false, reason: 'refund_errcode:' + ((rRes && rRes.errcode) || 'unknown') }, basic);
  }
  return {
    started: true, already: false, refundOrderId: rRes.refund_order_id || refundOrderId,
    refundFee: leftFee, verdict: verdict.code, needManual: false,
  };
}

function ctxAppId() {
  try { return cloud.getWXContext().APPID || ''; } catch (e) { return ''; }
}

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
  // 🔴 2026-12-24：已 pending 但尚未发起自动退款的订单（如 443 修复前已提交的申请），
  //   不直接 return already，而是继续走 tryAutoRefund；幂等由官方 query_order(status=5/8)
  //   与固定 refund_order_id 保证，绝不重复退款。已发起 refund_auto 的才直接返回。
  const alreadyPending = !!(order.refund_apply && order.refund_apply.status === 'pending');
  if (alreadyPending && order.refund_auto) {
    return ok({ applied: true, already: true, order_no: orderNo });
  }
  if (!alreadyPending) {
    const upd = await db.collection('shop_payment_flow').where({ _id: order._id, status: order.status }).update({
      data: { refund_apply: { status: 'pending', reason: reason, at: now, user_id: userId } },
    });
    const updated = (upd && (upd.stats ? upd.stats.updated : upd.updated)) || 0;
    if (updated <= 0) return fail(ERROR_CODES.SYSTEM_ERROR, '提交失败，请重试');
  }

  // 🔴 未使用自动直退：判不了 / 已使用 / iOS / 官方接口失败 ⇒ 保留 refund_apply(pending) 转人工
  let autoRes = { started: false, reason: 'skipped' };
  try {
    autoRes = await tryAutoRefund(order, auth, shopId, orderNo, paidAt, now);
  } catch (e) {
    autoRes = { started: false, reason: 'exception:' + String(e.message || e).slice(0, 80) };
  }

  const idempotentResult = Object.assign({ applied: true, order_no: orderNo },
    autoRes.started
      ? { auto_refund_started: true, refund_order_id: autoRes.refundOrderId, refund_fee: autoRes.refundFee }
      : { auto_refund_started: false, need_manual: true });

  if (!autoRes.started) {
    // 🔴 三司会诊 P0（豆包/功夫一致）：fail-closed 不再只写审计 remark，
    //    把机器可读的失败码落到订单本身，CloudBase 控制台直接可查/可筛，客服不用翻审计。
    try {
      await db.collection('shop_payment_flow').where({ _id: order._id, status: order.status }).update({
        data: { refund_fail_reason: { code: String(autoRes.reason || ''), at: now } },
      });
    } catch (e) { /* 审计兜底仍在，不阻断主流程 */ }
  }

  if (autoRes.started) {
    // 启动成功 ⇒ 订单置 refunding，等待 xpay_refund_notify 最终置 refunded 并回收权益
    try {
      await db.collection('shop_payment_flow').where({ _id: order._id, status: order.status }).update({
        data: {
          status: 'refunding',
          refund_auto: { refund_order_id: autoRes.refundOrderId, refund_fee: autoRes.refundFee, at: now },
        },
      });
    } catch (e) { /* 最终状态以 xpay_refund_notify 为准 */ }
  }

  // 🔴 幂等登记：after_data 存首次结果，idempotency_key 与查重键同源（单源 shopKey）。
  //   audit 失败不阻断主流程（与其它用户侧写接口一致），但那样本次就不登记幂等 ⇒ 下次重放行新申请，
  //   由 order.refund_apply.status==='pending' 兜住，不会重复真正退款。
  try {
    await common.audit.writeAudit(db, {
      action: autoRes.started ? 'REFUND_AUTO_STARTED' : 'REFUND_APPLY',
      operator_type: 'user',
      operator_id: userId,
      shop_id: shopId,
      before_data: { order_no: orderNo, status: order.status },
      after_data: idempotentResult,
      remark: autoRes.started
        ? '用户申请退款（未使用，已自动原路退回，待回调确认）'
        : ('用户申请退款（7 天内），转人工核实：' + String(autoRes.reason || '')),
      idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
    });
  } catch (e) { /* 审计失败不阻断主流程 */ }

  return ok(idempotentResult);
};
