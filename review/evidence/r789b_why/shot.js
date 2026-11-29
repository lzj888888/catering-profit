// 同连接内：进诊断页 → 点开「为什么这么判」（直接 setData，避免元素 tap 后的读超时）→ 截图
const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r789b_why/why_open.png';
const WANT = 'subpkg/biz/diag/result';
(async () => {
  for (let i = 1; i <= 4; i++) {
    const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
    try { await mp.navigateTo('/subpkg/biz/diag/result'); } catch (e) { /* 吞 */ }
    await sleep(7000);
    let route = '';
    try { route = String(await mp.evaluate(() => (getCurrentPages().slice(-1)[0] || {}).route || '')); } catch (e) { route = 'READ_FAIL'; }
    console.log('try' + i + ' route=' + route);
    if (route === WANT) {
      await sleep(2500);
      try { await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 300, duration: 0 }); return 'ok'; }); } catch (e) { console.log('scroll threw'); }
      await sleep(1200);
      try {
        const r = await mp.evaluate(() => {
          const p = getCurrentPages().slice(-1)[0];
          p.setData({ planWhyOpen: true });
          return String((p.data.planActions || []).length);
        });
        console.log('actions=' + r);
      } catch (e) { console.log('setData threw'); }
      await sleep(1500);
      try { await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 380, duration: 0 }); return 'ok'; }); } catch (e) { }
      await sleep(1200);
      for (let k = 0; k < 3; k++) { try { await mp.screenshot({ path: OUT }); console.log('SHOT_OK'); break; } catch (e) { await sleep(1200); } }
      await mp.disconnect();
      return;
    }
    await mp.disconnect();
    await sleep(1500);
  }
  console.log('NOT_REACHED');
})().catch((e) => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
