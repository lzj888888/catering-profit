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
      p.setData({ revenueYuan: '2000', stressMarginPct: '55', avgPriceYuan: '120', customZhe: '8' }, () => p.recalc());
      return 1;
    });
    await sleep(2200);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return {
        base: p.data.baseSummary,
        rows: (p.data.rows || []).map(r => ({ t: r.tier, p100: r.per100, be: r.beRev, ru: r.revUp, ou: r.ordUp, o: r.orders })),
        c: p.data.customRow && { t: p.data.customRow.tier, p100: p.data.customRow.per100, be: p.data.customRow.beRev, ru: p.data.customRow.revUp, ou: p.data.customRow.ordUp, o: p.data.customRow.orders },
      };
    });
    console.log('base=' + JSON.stringify(d.base));
    d.rows.forEach(r => console.log('  ' + String(r.t).padEnd(6) + ' 每100赚' + String(r.p100).padStart(6) + '  要卖' + String(r.be).padStart(7) + '  营业额+' + r.ru + '%  单量+' + r.ou + '%'));
    if (d.c) console.log('  自定义 ' + JSON.stringify(d.c));
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 760, duration: 0, fail: () => {} }); return 1; });
    await sleep(1400);
    const buf = await mp.screenshot();
    fs.writeFileSync(path.join(OUT, '09_五列表.png'), Buffer.from(buf, 'base64'));
    console.log('SHOT_OK');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
