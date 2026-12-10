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
    await mp.reLaunch('/subpkg/biz/month/input?month=2026-11');
    await sleep(4000);
    const cur = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return p ? p.route : 'none';
    });
    console.log('当前页=' + cur);
    const info = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const tw = (p.data.incomeGroups || []).find((g) => g.category === 'takeaway');
      return {
        month: p.data.month,
        twRows: (tw && tw.rows || []).map((r) => ({ sub: r.subItem, amt: r.amountYuan })),
        twItems: tw && tw.items,
        mkByPlat: (p.data.twMkByPlat || []).map((x) => x.platform),
        detailRows: (p.data.takeoutDetailRows || []).map((x) => x.platform),
        track: p.data.takeoutTrack,
      };
    });
    console.log('month=' + info.month + ' track=' + info.track);
    console.log('外卖组 items=' + JSON.stringify(info.twItems));
    console.log('外卖组 rows=' + JSON.stringify(info.twRows));
    console.log('net模式平台(twMkByPlat)=' + JSON.stringify(info.mkByPlat));
    console.log('gross模式平台(detailRows)=' + JSON.stringify(info.detailRows));
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
