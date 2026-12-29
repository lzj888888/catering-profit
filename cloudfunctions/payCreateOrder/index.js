// cloudfunctions/payCreateOrder/index.js —— 批次 5 · 创建支付订单（Controller 层 · 写）
//
// 流程：鉴权中间件（批次 0）→ 校验 → 读 subscription_plan 配置（价格/名/是否一次性，后端下发，前端不硬编码）
//      → Service 生成订单 → 写 shop_payment_flow（status=pending）→ 返回 order_no / pay_params。
//
// ⚠️ 付费弹窗触发边界：本函数**只**被「保存超限 / 导出」两类场景调用（前端 paywall.js 把关），
//   进入页面/录入/试算不触发；M2 永不调用。
// ⚠️ iOS 降级（§2.5）：type='auto_subscribe' 的套餐在 iOS 端**不展示**（前端不传 channel='ios_auto' 即可；
//   本函数对自动订阅套餐在任意 channel 都放行创建——展示层的 iOS 过滤由前端/下单入口完成）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 🔴 R929f（窗口1）：云调用 openapi 权限在本仓部署通道（miniprogram-ci）下不生效（-604100 API not found，
//   官方要求用微信开发者工具上传才更新权限）⇒ 兜底走 HTTPS jscode2session（需云函数环境变量 WX_XPAY_APPSECRET）。
const https = require('https');
function jscode2session(appid, secret, code) {
  return new Promise((resolve, reject) => {
    const qs = '/sns/jscode2session?appid=' + encodeURIComponent(appid || '') + '&secret=' + encodeURIComponent(secret || '')
      + '&js_code=' + encodeURIComponent(code || '') + '&grant_type=authorization_code';
    const req = https.request({ hostname: 'api.weixin.qq.com', path: qs, method: 'GET', timeout: 8000 }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error('jscode2session bad json: ' + String(buf).slice(0, 120))); } });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('jscode2session timeout')));
    req.end();
  });
}

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { createOrder } = require('./service');
const { validateInput } = require('./validate');

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  // 🔴 R927g：按店收费 —— 下单必须校验 shop 归属（权益绑定目标）。
  const owner = await assertShopOwner(db, v.shop_id, userId);
  if (owner.error) return fail(owner.error, owner.msg);

  // ===== 3. 读套餐配置（后端下发价格/名；订阅版 type=auto_subscribe 在 iOS 由展示层过滤）=====
  const planRes = await db.collection('subscription_plan').where({ plan_id: v.plan_id }).limit(1).get();
  const plan = planRes && planRes.data && planRes.data[0];
  if (!plan) return fail(ERROR_CODES.INVALID_PARAM, 'plan_id 不存在');
  if (plan.enabled === false) return fail(ERROR_CODES.FEATURE_LOCKED, '该套餐未开放');

  // ===== 4. Service 生成订单 =====
  const order = createOrder({
    userId,
    planId: plan.plan_id,
    planName: plan.name,
    priceFen: plan.price,
    channel: v.channel,
  });

  // 🔴 R927i（会诊终裁）：真支付参数 —— AppKey/OfferID 走云函数环境变量（缺则保持关闭）；
  //   session_key 优先 cloud.openapi.auth.code2Session({jsCode})（需开 openapi 权限），失败/缺 login_code ⇒ pay_params 仍为 null。
  let payParams = null;
  let enableReal = false;
  // 🔴 R929d（窗口1 诊断）：失败原因落日志（console + 审计），否则 catch 吞掉后前端只看到「功能完善中」
  let payDiag = '';
  try {
    const cfg = common.xpaySign.readConfig();
    const loginCode = (event && (event.login_code || (event.input && event.input.login_code))) || '';
    if (!cfg) payDiag = 'NO_CFG(缺WX_XPAY_OFFER_ID/APPKEY)';
    else if (!loginCode) payDiag = 'NO_LOGIN_CODE';
    else {
      let cs = null;
      try {
        cs = await cloud.openapi.auth.code2Session({ jsCode: loginCode });
      } catch (e1) {
        // 🔴 R929f：openapi 权限不生效时兜底 HTTPS jscode2session（WX_XPAY_APPSECRET）
        const secret = String(process.env.WX_XPAY_APPSECRET || '').trim();
        const appid = ctx.APPID || process.env.WX_XPAY_APPID || '';
        if (!secret || !appid) {
          payDiag = 'OPENAPI_FAIL(' + String((e1 && (e1.errCode || e1.code)) || '') + ')&NO_APPSECRET';
          throw e1;
        }
        const j = await jscode2session(appid, secret, loginCode);
        if (!j || !j.session_key) {
          payDiag = 'JSC2S_FAIL:' + JSON.stringify({ errcode: j && j.errcode, errmsg: j && j.errmsg });
          throw new Error(payDiag);
        }
        cs = { openid: j.openid, sessionKey: j.session_key, unionid: j.unionid };
      }
      const sessionKey = cs && (cs.sessionKey || cs.session_key);
      // 会诊风险 2：code2Session 返回 openid 必须与云调用上下文一致
      const sameOpenid = !cs || !cs.openid || !ctx.OPENID || cs.openid === ctx.OPENID;
      if (!sessionKey) payDiag = 'NO_SESSION_KEY:' + JSON.stringify(cs || {});
      else if (!sameOpenid) payDiag = 'OPENID_MISMATCH';
      if (sessionKey && sameOpenid) {
        const signData = common.xpaySign.buildSignData({
          offerId: cfg.offerId,
          productId: plan.product_id || plan.plan_id,
          goodsPrice: order.amount_fen,
          outTradeNo: order.order_no,
          env: cfg.env,
        });
        payParams = {
          // 🔴 R929a（窗口1 对照官方文档 wx.requestVirtualPayment 纠错）：合法 mode 只有
          //   short_series_goods（道具直购）/ short_series_coin（代币充值）；原 short_series_gp 不是合法值。
          mode: 'short_series_goods',
          signData,
          paySig: common.xpaySign.paySig(cfg.appKey, signData),
          signature: common.xpaySign.signature(sessionKey, signData),
        };
        enableReal = true;
      }
    }
  } catch (e) {
    payParams = null; enableReal = false;
    if (!payDiag) payDiag = 'EXC:' + String((e && (e.errCode || e.code || e.errcode)) || '') + ':' + String((e && (e.errMsg || e.message)) || e || '');
  }
  // 🔴 R1018：诊断码脱敏后随订单返回并落库 —— 此前前端只看到「功能完善中」，
  //   后台日志（个人版常未收集）又拿不到 ⇒ 支付链路故障完全不可观测。
  //   仅保留类别与微信 errcode；绝不回传 AppKey / AppSecret / session_key / errmsg 原文。
  const diagCategory = payDiag
    ? String(payDiag).split(':')[0].split('&')[0].replace(/\([^)]*\)/g, '').slice(0, 32)
    : '';
  const diagCodeMatch = payDiag && String(payDiag).match(/errcode["']?\s*[:=]\s*(-?\d+)/);
  const safeDiag = !enableReal ? (diagCategory || 'PAY_PARAM_NULL') + (diagCodeMatch ? ':' + diagCodeMatch[1] : '') : '';
  if (!enableReal) console.log('[payCreateOrder][xpayDiag]', payDiag, '| openapi?', typeof (cloud.openapi && cloud.openapi.auth && cloud.openapi.auth.code2Session));
  order.enable_real_payment = enableReal;
  order.pay_params = payParams;
  order.pay_diag = safeDiag;

  // ===== 5. 写 shop_payment_flow（status=pending；主体=user_id，shop_id 为下单来源）=====
  const da = makeAdapter(db);
  await da.insert('shop_payment_flow', {
    order_no: order.order_no,
    user_id: order.user_id,
    shop_id: v.shop_id,
    amount: order.amount_fen,
    plan_id: order.plan_id,
    plan_name: order.plan_name,
    status: order.status,
    channel: order.channel,
    pay_diag: safeDiag,
    paid_at: 0,
  });

  return ok({
    shop_id: v.shop_id,
    order_no: order.order_no,
    amount_fen: order.amount_fen,
    plan_id: order.plan_id,
    plan_name: order.plan_name,
    enable_real_payment: order.enable_real_payment,
    pay_params: order.pay_params,
    pay_diag: order.pay_diag,
    status: order.status,
    client_request_id: v.input.client_request_id || '',
  });
};