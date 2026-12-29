// R1019-v3 两处截图：① 信件眉标竖条+金句 ② 05 卡（各用一个独立连接）
const automator = require('miniprogram-automator');
const D = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe';
(async () => {
  for (const shot of [
    { scroll: 720, path: D + '/100_showcase_v3_letter.png' },
    { scroll: 1650, path: D + '/101_showcase_v3_fit05.png' },
  ]) {
    const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    try {
      await mp.reLaunch('/pages/showcase/index');
      await new Promise((r) => setTimeout(r, 800));
      await mp.evaluate((y) => { wx.pageScrollTo({ scrollTop: y, duration: 0 }); }, shot.scroll);
      await new Promise((r) => setTimeout(r, 800));
      await mp.screenshot({ path: shot.path });
      console.log('SHOT', shot.path);
    } finally {
      await mp.disconnect();
    }
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
