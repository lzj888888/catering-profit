const automator = require('miniprogram-automator');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    console.log('CONNECTED');
    // 页面已在上一次脚本里填好数据，这里只等渲染 + 截图
    await sleep(2000);
    const buf = await mp.screenshot();
    const raw = typeof buf === 'string' ? Buffer.from(buf, 'base64') : buf;
    fs.writeFileSync(path.join(OUT, '09_五列表.png'), raw);
    console.log('SHOT_OK ' + raw.length + ' bytes');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
