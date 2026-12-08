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
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(3000);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ kindIndex: 0, kind: 'off', show: p.showOf('off') });
      const r = Object.assign({}, p.data.rule);
      r.origPrice = '100'; r.finalPrice = '70';
      p.setData({ rule: r }, () => p.recalc());
      return 1;
    });
    await sleep(2000);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '04_换算页字号.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
