// R1019 showcase 页「信 + 适合谁」视觉走查（一个连接只做一件事）
const automator = require('miniprogram-automator');
const D = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe';
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/showcase/index');
    await new Promise((r) => setTimeout(r, 1200));
    const d = await mp.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0];
      return { cap: p.data.fit.cap, items: p.data.fit.items.length, letterParas: p.data.letter.paras.length };
    });
    await mp.screenshot({ path: D + '/92_showcase_v2_top.png' });
    console.log('SHOWCASE', JSON.stringify(d));
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
