// R1019 「适合谁」信息卡滚动截图
const automator = require('miniprogram-automator');
const D = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe';
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/showcase/index');
    await new Promise((r) => setTimeout(r, 800));
    await mp.evaluate(() => {
      wx.pageScrollTo({ scrollTop: 920, duration: 0 });
    });
    await new Promise((r) => setTimeout(r, 900));
    await mp.screenshot({ path: D + '/93_showcase_v2_fit.png' });
    console.log('SHOT OK');
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
