const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUTE = process.env.ROUTE;
const WANT = ROUTE.replace(/^\//, '').split('?')[0];
const OUT = process.env.OUT;
(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9423' });
  try { await mp.navigateTo(ROUTE); console.log('navigateTo returned'); } catch (e) { console.log('navigateTo threw: ' + (e && e.message || e)); }
  await sleep(6000);
  let route = '';
  try { route = String(await mp.evaluate(() => (getCurrentPages().slice(-1)[0] || {}).route || '')); } catch (e) { route = 'READ_FAIL'; }
  console.log('route=' + route + ' want=' + WANT);
  if (route === WANT) {
    await sleep(5000);
    for (let k = 0; k < 3; k++) { try { await mp.screenshot({ path: OUT }); console.log('SHOT_OK'); break; } catch (e) { await sleep(1500); } }
  }
  await mp.disconnect();
})().catch((e) => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
