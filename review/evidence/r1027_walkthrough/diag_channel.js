const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  console.log('connect ok');
  console.log('1+1=', await mp.evaluate(() => 1 + 1).catch(e => 'ERR ' + e.message));
  console.log('sys=', JSON.stringify(await mp.systemInfo().catch(e => 'ERR ' + e.message)));
  console.log('stack before=', await mp.evaluate(() => getCurrentPages().map(p => p.route)).catch(e => 'ERR ' + e.message));
  await mp.evaluate(() => { wx.reLaunch({ url: '/pages/showcase/index', fail: (e) => console.log('RELAUNCH_FAIL', e) }); return 1; });
  for (let i = 0; i < 6; i++) {
    await sleep(1200);
    const st = await mp.evaluate(() => getCurrentPages().map(p => p.route)).catch(e => 'ERR ' + e.message);
    console.log('t+' + ((i + 1) * 1.2) + 's stack=', JSON.stringify(st));
  }
  await mp.screenshot({ path: 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1027_walkthrough/diag_after.png' }).catch(e => console.log('SHOT ERR', e.message));
  await mp.disconnect().catch(() => {});
  process.exit(0);
})();
