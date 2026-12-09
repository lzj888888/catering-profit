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
    await mp.reLaunch('/subpkg/tools/promo/stress');
    await sleep(3500);
    const cur = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return p ? p.route : 'none';
    });
    console.log('当前页=' + cur);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ revenueYuan: '2000', stressMarginPct: '55', avgPriceYuan: '120', customZhe: '8' }, () => p.recalc());
      return 1;
    });
    await sleep(2500);
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { base: p.data.baseSummary, n: (p.data.rows || []).length, c: p.data.customRow && p.data.customRow.tier };
    });
    console.log('base=' + JSON.stringify(d.base) + ' rows=' + d.n + ' custom=' + d.c);
    // 滚到表格
    await mp.pageScrollTo(760, 0);
    await sleep(1500);
    const buf = await mp.screenshot();
    const raw = typeof buf === 'string' ? Buffer.from(buf, 'base64') : buf;
    fs.writeFileSync(path.join(OUT, '10_表格全貌.png'), raw);
    console.log('SHOT_OK ' + raw.length);
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
