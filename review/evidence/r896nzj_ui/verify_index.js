// R896nzj A 页实拍：直接打折改「原价/折后价」⇒ 填 100/70 出 7 折 + 通用保本毛利率 30%
const automator = require('miniprogram-automator');
const path = require('path');

const OUT = path.join(__dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    console.log('CONNECTED');
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(2500);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ kindIndex: 0, kind: 'off', show: p.showOf('off') });
      const r = Object.assign({}, p.data.rule);
      r.origPrice = '100'; r.finalPrice = '70';
      p.setData({ rule: r }, () => p.recalc());
      return 1;
    });
    await sleep(1600);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return {
        conv: p.data.conv,
        hasOrig: !!p.data.show.origPrice,
        hasFinal: !!p.data.show.finalPrice,
      };
    });
    console.log('CONV=' + (d.conv && d.conv.ok ? d.conv.discountText : 'fail')
      + ' | formula=' + (d.conv && d.conv.formula)
      + ' | 保本毛利率=' + (d.conv && d.conv.breakEvenMarginPct)
      + ' | 原价框=' + d.hasOrig + ' 折后价框=' + d.hasFinal);
    await mp.screenshot({ path: path.join(OUT, '03_换算_原价100折后70.png') });
    console.log('SHOT3');
    console.log('ALL_DONE');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
