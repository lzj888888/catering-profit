// 一次连接内做完：导航 → 等 → 滚动 → 截图（断开后页面会重置回首页，必须同连接）
const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r789_density/diag_list.png';
const WANT = 'subpkg/biz/diag/result';
(async () => {
  for (let i = 1; i <= 3; i++) {
    const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
    try { await mp.navigateTo('/subpkg/biz/diag/result'); } catch (e) { /* 吞 */ }
    await sleep(7000);
    let route = '';
    try { route = String(await mp.evaluate(() => (getCurrentPages().slice(-1)[0] || {}).route || '')); } catch (e) { route = 'READ_FAIL'; }
    console.log('try' + i + ' route=' + route);
    if (route === WANT) {
      await sleep(2500);
      try { await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 430, duration: 0 }); return 'ok'; }); } catch (e) { console.log('scroll threw'); }
      await sleep(1500);
      for (let k = 0; k < 3; k++) { try { await mp.screenshot({ path: OUT }); console.log('SHOT_OK'); break; } catch (e) { await sleep(1200); } }
      await mp.disconnect();
      return;
    }
    await mp.disconnect();
    await sleep(1500);
  }
  console.log('NOT_REACHED');
})().catch((e) => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
