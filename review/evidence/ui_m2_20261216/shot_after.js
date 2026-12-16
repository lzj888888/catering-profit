const automator = require('miniprogram-automator');
const OUT = 'review/evidence/ui_m2_20261216';
const WS = 'ws://127.0.0.1:9430';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: WS });
  await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/sandbox/index', fail: () => {} }); return 1; });
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const st = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return p ? { route: p.route, loading: p.data.loading } : { route: 'NONE' };
    }).catch(() => ({ err: 1 }));
    console.log('poll', i, JSON.stringify(st));
    if (st.loading === false && st.route && st.route.indexOf('sandbox/index') >= 0) break;
  }
  await sleep(3000);
  for (let i = 0; i < 4; i++) {
    try { await mp.screenshot({ path: OUT + '/m2_index_after.png' }); console.log('shot OK'); break; }
    catch (e) { await sleep(1500); }
  }
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
