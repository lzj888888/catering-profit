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
      const cs = await cloud.openapi.auth.code2Session({ jsCode: loginCode });
      const sessionKey = cs && cs.sessionKey;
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
    payDiag = 'EXC:' + String((e && (e.errCode || e.code || e.errcode)) || '') + ':' + String((e && (e.errMsg || e.message)) || e || '');
  }
  if (!enableReal) console.log('[payCreateOrder][xpayDiag]', payDiag, '| openapi?', typeof (cloud.openapi && cloud.openapi.auth && cloud.openapi.auth.code2Session));
  order.enable_real_payment = enableReal;
  order.pay_params = payParams;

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
    status: order.status,
    client_request_id: v.input.client_request_id || '',
  });
};