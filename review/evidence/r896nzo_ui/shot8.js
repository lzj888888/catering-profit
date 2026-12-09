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
      p.onKindChange({ detail: { value: '9' } });   // 时段/品类限定
      const r = Object.assign({}, p.data.rule);
      r.origPrice = '100'; r.finalPrice = '80';
      p.setData({ rule: r }, () => p.recalc());
      return 1;
    });
    await sleep(1800);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { kind: p.data.kind, conv: p.data.conv && p.data.conv.discountText, formula: p.data.conv && p.data.conv.formula,
        hint: p.data.t.promoDirectPartialHint };
    });
    console.log('kind=' + d.kind + ' conv=' + d.conv + ' formula=' + d.formula);
    console.log('hint=' + (d.hint || '').slice(0, 30));
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '08_时段品类限定_提示.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
