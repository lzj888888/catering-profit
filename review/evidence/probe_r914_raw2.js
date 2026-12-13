// review/evidence/probe_r914_raw2.js —— 轻量真云探针（不 reLaunch，避免触发重编译超时）
//
// 为什么去掉 reLaunch：本机 automator 通道在页面重载后会重启 appservice ⇒ 下一次调用必 timeout
//   （见 miniprogram-cloud-probe 技能 §2.2「写后读必超时」）。本次只需 globalData 里的 shop_id，
//   任何已加载页面都有 ⇒ 直接读当前页上下文即可。
const automator = require('miniprogram-automator');
const fs = require('fs');

const PORT = process.argv[2] || '9420';
const OUT = process.argv[3] || 'review/evidence/r914_dishreview_raw.json';

(async () => {
  const out = { ok: false, port: PORT };
  let mp;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    out.connected = true;
    const probe = await mp.evaluate(async () => {
      const app = getApp();
      const g = (app && app.globalData) || {};
      const shopId = g.shop_id || '';
      const r1 = await wx.cloud.callFunction({ name: 'getDishReview', data: { shop_id: shopId } });
      return { shopLoaded: !!g.shopLoaded, shopId, shopName: g.shop_name || '', result: r1 && r1.result };
    });
    out.probe = probe;
    out.ok = !!(probe && probe.result && probe.result.code === 'SUCCESS');
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    try { if (mp) await mp.disconnect(); } catch (i) { /* ignore */ }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log(JSON.stringify({ ok: out.ok, error: out.error || '', shopId: out.probe && out.probe.shopId,
    code: out.probe && out.probe.result && out.probe.result.code,
    dataLen: out.probe && out.probe.result && out.probe.result.data ? JSON.stringify(out.probe.result.data).length : 0 }, null, 2));
})();
