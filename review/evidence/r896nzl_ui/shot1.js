const automator = require('miniprogram-automator');
const path = require('path');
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
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150', customZhe: '8.5' }, () => p.recalc());
      return 1;
    });
    await sleep(2000);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { n: (p.data.rows || []).length, c: p.data.customRow && p.data.customRow.tier };
    });
    console.log('rows=' + d.n + ' custom=' + d.c);
    const buf = await mp.screenshot();
    require('fs').writeFileSync(path.join(OUT, '01_字号放大_压力测试.png'), buf);
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
