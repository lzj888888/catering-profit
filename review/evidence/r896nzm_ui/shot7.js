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
    // 模拟从换算页带 7 折过来
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/stress?zhe=0.7', fail: () => {} }); return 1; });
    await sleep(3000);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      // 25% 毛利下 7 折是亏档
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150',
        showEffect: true, expectedRevenueYuan: '10000', days: '7', oneTimeCostYuan: '1000' }, () => p.recalc());
      return 1;
    });
    await sleep(2200);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const e = p.data.effect;
      return { sel: p.data.selectedKey, zhe: p.data.selectedZhe,
        ok: e && e.ok, loss: e && e.lossTier, net: e && e.netDiff, be: e && e.breakEvenDailyYuan,
        gross: e && e.grossDiff, orig: e && e.originalGross, promo: e && e.promoGross };
    });
    console.log('selected=' + d.sel + ' zhe=' + d.zhe + ' ok=' + d.ok + ' lossTier=' + d.loss
      + ' net=' + d.net + ' be=' + d.be + ' grossDiff=' + d.gross);
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 1100, duration: 0, fail: () => {} }); return 1; });
    await sleep(1300);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '07_亏档赔赚.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
