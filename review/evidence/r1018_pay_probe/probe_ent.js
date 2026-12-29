// r1018 只读探针：页面上下文读本店权益与套餐（不写库）
const automator = require('miniprogram-automator');
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/plans/index');
    const out = await mp.evaluate(async () => {
      const app = getApp();
      const shopId = (app.globalData && app.globalData.shop_id) || wx.getStorageSync('shop_id') || '';
      const r = await wx.cloud.callFunction({ name: 'payQueryEntitlement', data: { shop_id: shopId } });
      return { shop_id: shopId, result: r && r.result };
    });
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
