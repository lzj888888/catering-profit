const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  for (let i = 1; i <= 4; i++) {
    try {
      const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
      const out = await mp.evaluate(() => String(wx.getStorageSync('__t793') || '(empty)'));
      console.log('try' + i + ' RESULT=' + out);
      await mp.disconnect();
      if (out && out !== '(empty)') return;
    } catch (e) { console.log('try' + i + ' timeout'); }
    await sleep(1500);
  }
  console.log('READ_FAILED');
})();
