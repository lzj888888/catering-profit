const automator = require('miniprogram-automator');
const fs = require('fs');
const OUT = 'review/evidence/ui_m2_20261216';
const WS = 'ws://127.0.0.1:9430';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: WS });
  await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/sandbox/index', fail: () => {} }); return 1; });
  for (let i = 0; i < 20; i++) {
    await sleep(2000);
    const st = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      if (!p) return { route: 'NONE' };
      return { route: p.route, loading: p.data.loading, island: p.data.island, keys: Object.keys(p.data).length };
    }).catch((e) => ({ err: String(e).slice(0, 80) }));
    console.log(i, JSON.stringify(st));
    if (st && st.loading === false) break;
  }
  await sleep(1500);
  for (let i = 0; i < 4; i++) {
    try { await mp.screenshot({ path: OUT + '/m2_index_before2.png' }); console.log('shot OK'); break; }
    catch (e) { await sleep(1500); }
  }
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
