const automator = require('miniprogram-automator');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    console.log('CONNECTED');
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/stress', fail: () => {} }); return 1; });
    await sleep(3000);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ revenueYuan: '8000', stressMarginPct: '50', avgPriceYuan: '150',
        showReverse: true, targetMarginPct: '20' }, () => p.recalc());
      return 1;
    });
    await sleep(1800);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const r = p.data.reverse;
      return r && { ok: r.ok, disc: r.discountText, rev: r.revenueNeededYuan, ord: r.ordersNeeded, traf: r.trafficUpliftPct };
    });
    console.log('reverse=' + JSON.stringify(d));
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 1400, duration: 0, fail: () => {} }); return 1; });
    await sleep(1200);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '06_倒推折叠.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
