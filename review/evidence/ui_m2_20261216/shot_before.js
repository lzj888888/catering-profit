const automator = require('miniprogram-automator');
const fs = require('fs');
const OUT = process.argv[2] || 'review/evidence/ui_m2_20261216';
const WS = process.argv[3] || 'ws://127.0.0.1:9430';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: WS });
  const shots = [
    ['m2_index', '/subpkg/tools/sandbox/index'],
    ['m2_matrix', '/subpkg/tools/sandbox/matrix'],
  ];
  const report = {};
  for (const [name, url] of shots) {
    let route = 'NA';
    try {
      await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, url);
    } catch (e) { /* 握手超时吞掉，下面轮询 */ }
    for (let i = 0; i < 12; i++) {
      await sleep(1500);
      try {
        route = await mp.evaluate(() => {
          const ps = getCurrentPages();
          return ps.length ? ps[ps.length - 1].route : 'NONE';
        });
      } catch (e) { route = 'ERR'; }
      if (route && route.indexOf(url.replace(/^\//, '').replace('subpkg/tools/', '')) >= 0) break;
    }
    await sleep(2500);
    let shot = 'FAIL';
    for (let i = 0; i < 4; i++) {
      try { await mp.screenshot({ path: OUT + '/' + name + '_before.png' }); shot = 'OK'; break; }
      catch (e) { await sleep(1200); }
    }
    report[name] = { route, shot };
    console.log(name, JSON.stringify(report[name]));
  }
  fs.writeFileSync(OUT + '/before_report.json', JSON.stringify(report, null, 2));
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
