// R896nzl 字号放大实拍：B 页 25% 毛利 + 自定义档；A 页直接打折
const automator = require('miniprogram-automator');
const path = require('path');
const OUT = path.join(__dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    console.log('CONNECTED');

    // B 页
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/stress', fail: () => {} }); return 1; });
    await sleep(2400);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150', customZhe: '8.5' }, () => p.recalc());
      return 1;
    });
    await sleep(1500);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { rows: (p.data.rows || []).length, custom: p.data.customRow && p.data.customRow.tier };
    });
    console.log('B页 rows=' + d.rows + ' custom=' + d.custom);
    await mp.screenshot({ path: path.join(OUT, '01_字号放大_压力测试.png') });
    console.log('SHOT1');

    // A 页
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(2400);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ kindIndex: 0, kind: 'off', show: p.showOf('off') });
      const r = Object.assign({}, p.data.rule);
      r.origPrice = '100'; r.finalPrice = '70';
      p.setData({ rule: r }, () => p.recalc());
      return 1;
    });
    await sleep(1500);
    const d2 = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return p.data.conv && p.data.conv.discountText;
    });
    console.log('A页 conv=' + d2);
    await mp.screenshot({ path: path.join(OUT, '02_字号放大_换算页.png') });
    console.log('SHOT2');
    console.log('ALL_DONE');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
