// review/evidence/probe_r914_dishreview_raw.js —— R914 真云探针：getDishReview 原始返回
//
// 判读规则（先记住，别猜）：
//   ① 返回 { code:'SUCCESS', data:{...} }  ⇒ 云函数正常，问题在前端渲染
//   ② 返回 { code:'INVALID_PARAM' }       ⇒ shop_id 没送到（前端文案应为「填写有误」）
//   ③ 返回 { error: '<stack>' } 或 无 code ⇒ 云函数内部抛异常（这才是「系统异常」的唯一来源）
//   ⚠️ 本脚本必须在**页面上下文**里跑（只有页面有真实 OPENID）。
//   ⚠️ 一个连接只做 1 次 evaluate，跑完立即 disconnect（写后读必超时）。
const automator = require('miniprogram-automator');

const PORT = process.argv[2] || '9428';

(async () => {
  const out = { ok: false, port: PORT };
  let mp;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    out.connected = true;

    // 先进 reLaunch 到本页，保证 globalData.shop_id 已由 getShopContext 写入
    await mp.reLaunch('/pages/m3/dishreview/index');

    const raw = await mp.evaluate(async () => {
      const app = getApp();
      const g = (app && app.globalData) || {};
      const shopId = g.shop_id || '';
      const shopLoaded = !!g.shopLoaded;
      // ① 先看前端实际会发出的 body（复刻 utils/api.js::call 的注入逻辑）
      const body = { shop_id: shopId };
      const r1 = await wx.cloud.callFunction({ name: 'getDishReview', data: body });
      return {
        shopLoaded,
        shopId,
        shopName: g.shop_name || '',
        result: r1 && r1.result,
        resultKeys: r1 && r1.result ? Object.keys(r1.result) : null,
      };
    });

    out.probe = raw;
    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
    out.stack = String((e && e.stack) || '').slice(0, 800);
  } finally {
    try { if (mp) await mp.disconnect(); } catch (i) { /* ignore */ }
  }
  console.log(JSON.stringify(out, null, 2));
})();
