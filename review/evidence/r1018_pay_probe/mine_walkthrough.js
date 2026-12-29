// R1018 我的页单独走查（一个连接只做一件事）
const automator = require('miniprogram-automator');
const D = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe';
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    await mp.reLaunch('/pages/mine/index');
    await new Promise((r) => setTimeout(r, 1500));
    const mine = await mp.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0];
      return {
        memberText: p.data.memberText, memberSub: p.data.memberSub,
        memberValue: p.data.t.memberValue, members: p.data.members.length,
        deleteBtn: p.data.t.memberRole.deleteBtn,
      };
    });
    await mp.screenshot({ path: D + '/21_mine_r1018.png' });
    console.log('MINE', JSON.stringify(mine));
  } finally {
    await mp.disconnect();
  }
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
