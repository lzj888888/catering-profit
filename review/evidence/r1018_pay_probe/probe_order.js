// r1018 支付诊断探针：页面上下文真调 payCreateOrder（写一笔 pending 订单，不拉起支付）
// 判读：pay_params 非空 ⇒ 真云签名参数正常，问题在前端/平台侧；pay_params 为空 ⇒ 真云 xpayDiag
const automator = require('miniprogram-automator');
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/plans/index');
    const out = await mp.evaluate(async () => {
      const app = getApp();
      const shopId = (app.globalData && app.globalData.shop_id) || wx.getStorageSync('shop_id') || '';
      const code = await new Promise((resolve) => {
        wx.login({ success: (r) => resolve((r && r.code) || ''), fail: () => resolve('') });
      });
      const r = await wx.cloud.callFunction({
        name: 'payCreateOrder',
        data: { shop_id: shopId, plan_id: 'plan_diag_single', login_code: code },
        env: 'cater-prod-d8ghfpb540d516bed',
      });
      const d = r && r.result;
      return {
        raw_keys: d ? Object.keys(d) : [],
        data_keys: d && d.data ? Object.keys(d.data) : [],
        shop_id: shopId,
        login_code_len: code.length,
        code: d && d.code,
        msg: d && d.msg,
        enable_real_payment: d && d.data && d.data.enable_real_payment,
        has_pay_params: !!(d && d.data && d.data.pay_params),
        pay_diag: d && d.data && d.data.pay_diag,
        order_no: d && d.data && d.data.order_no,
      };
    });
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
