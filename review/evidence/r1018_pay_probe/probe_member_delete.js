// R1018 只读判据：对不存在的假成员发 delete ⇒ 新代码返回 RESOURCE_NOT_FOUND，旧代码返回 INVALID_PARAM
// 不写任何业务数据（findIndex<0 即 return，不触发 update）
const automator = require('miniprogram-automator');
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/mine/index');
    const out = await mp.evaluate(async () => {
      const app = getApp();
      const shopId = (app.globalData && app.globalData.shop_id) || wx.getStorageSync('shop_id') || '';
      const r = await wx.cloud.callFunction({
        name: 'memberManage',
        data: { action: 'delete', member_user_id: 'zz_probe_not_exist_r1018', shop_id: shopId },
      });
      return { shop_id: shopId, result: r && r.result };
    });
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
