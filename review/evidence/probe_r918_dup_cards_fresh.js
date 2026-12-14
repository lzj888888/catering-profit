// review/evidence/probe_r918_dup_cards_fresh.js —— 重名成本卡**最新**真云快照（只读）
//
// 为什么不用 R915 的旧快照：那份是 12-12 抓的，之后又建过卡。删卡是不可逆动作
//   （虽是软删可恢复），拿过期清单去删 = 删错卡。
// 只读：调 getCostCard 拿全量卡，不写任何东西。
//
// 🔴 为什么拆成「发起 → 轮询」两步：`callFunction` 直接写在 evaluate 里会
//   `timeout waiting for automator response`（automator 单次 evaluate 有硬超时，
//   而云函数冷启动 + 全量卡读取会超过它）。拆开后每步都短。
// 用法：node review/evidence/probe_r918_dup_cards_fresh.js [port] [out]
const automator = require('miniprogram-automator');
const fs = require('fs');

const PORT = process.argv[2] || '9430';
const OUT = process.argv[3] || 'review/evidence/r918_dup_cards_fresh.json';

(async () => {
  const out = { ok: false, port: PORT, at: new Date().toISOString() };
  let mp;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    out.connected = true;

    // 1) 发起调用，把 promise 挂到 globalData（不 await）
    const meta = await mp.evaluate(() => {
      const app = getApp();
      const g = (app && app.globalData) || {};
      const shopId = g.shop_id || '';
      g.__r918 = { done: false, err: '', result: null };
      wx.cloud.callFunction({ name: 'getCostCard', data: { shop_id: shopId } })
        .then((r) => { g.__r918.result = r && r.result; g.__r918.done = true; })
        .catch((e) => { g.__r918.err = String((e && e.message) || e); g.__r918.done = true; });
      return { shopId, shopName: g.shop_name || '' };
    });
    out.probe = { shopId: meta.shopId, shopName: meta.shopName };

    // 2) 轮询（每次 evaluate 都很短）
    let got = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const st = await mp.evaluate(() => {
        const g = getApp().globalData || {};
        const s = g.__r918 || {};
        return { done: !!s.done, err: s.err || '', result: s.done ? s.result : null };
      });
      if (st.done) { got = st; break; }
    }
    if (!got) { out.error = '轮询 20s 未拿到结果'; }
    else if (got.err) { out.error = got.err; }
    else { out.probe.result = got.result; out.ok = !!(got.result && got.result.code === 'SUCCESS'); }
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    try { if (mp) await mp.disconnect(); } catch (i) { /* ignore */ }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  const list = (out.probe && out.probe.result && out.probe.result.data && out.probe.result.data.list) || [];
  console.log(JSON.stringify({
    ok: out.ok, error: out.error || '', shopId: out.probe && out.probe.shopId,
    shopName: out.probe && out.probe.shopName, cardCount: list.length,
    code: out.probe && out.probe.result && out.probe.result.code,
  }, null, 2));
})();
