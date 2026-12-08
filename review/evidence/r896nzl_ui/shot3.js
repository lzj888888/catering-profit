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
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150', customZhe: '8.5' }, () => p.recalc());
      return 1;
    });
    await sleep(2200);
    // 用数字 scrollTop 滚到表格
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 900, duration: 0, fail: () => {} }); return 1; });
    await sleep(1200);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '03_表格全貌.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
