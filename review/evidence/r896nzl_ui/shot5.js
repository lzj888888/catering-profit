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
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150' }, () => p.recalc());
      return 1;
    });
    await sleep(1600);
    // 选中 8.5 折（自定义档），展开赔赚，填预计流水 12000 / 7 天 / 投入 1000
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ customZhe: '8.5' }, () => {
        p.recalc();
        p.selectRow({ currentTarget: { dataset: { key: 'custom', zhe: 0.85 } } });
      });
      return 1;
    });
    await sleep(1200);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ showEffect: true, expectedRevenueYuan: '12000', days: '7', oneTimeCostYuan: '1000' }, () => p.recalc());
      return 1;
    });
    await sleep(1800);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return {
        sel: p.data.selectedKey, zhe: p.data.selectedZhe,
        eff: p.data.effect && { net: p.data.effect.netText, orig: p.data.effect.originalGross, promo: p.data.effect.promoGross, ok: p.data.effect.ok },
      };
    });
    console.log('selected=' + d.sel + ' zhe=' + d.zhe + ' effect=' + JSON.stringify(d.eff));
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 1000, duration: 0, fail: () => {} }); return 1; });
    await sleep(1200);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '05_赔赚折叠.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
