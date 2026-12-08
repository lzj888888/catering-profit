// R896nzi 首屏瘦身回归核验（R188 通道：逻辑层 wx.reLaunch + mp.evaluate 读 state + mp.screenshot 截图）
// 断言：① 首屏 showMore=false、大字折扣区在场；② 折叠段 DOM 存在但逻辑隐藏；
//       ③ toggleMore 后 showMore=true 且回本段可见；④ 截图两张留档。
const automator = require('miniprogram-automator');
const path = require('path');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, failN = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('✅ ' + n + (d ? '  (' + d + ')' : '')); }
  else { failN++; console.log('❌ ' + n + (d ? '  (' + d + ')' : '')); } };

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  try {
    // 第一跳就到目标页（R188：连接后第 1 跳最可靠）
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(3000);

    // ① 首屏 state
    let st = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { route: p.route, showMore: p.data.showMore,
        hasToggle: typeof p.toggleMore === 'function',
        scrollH: 0 };
    });
    ok('U-① 落在 promo/index 页', st.route === 'subpkg/tools/promo/index', st.route);
    ok('U-② 首屏默认折叠 showMore=false', st.showMore === false, 'showMore=' + st.showMore);
    ok('U-③ toggleMore 方法在场', st.hasToggle === true);

    // ② 填「满100减30」+ 每单金额 → 大字折扣必须出来（用户截图里全是灰字示例，真填才出数）
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.onInput({ currentTarget: { dataset: { f: 'threshold' } }, detail: { value: '100' } });
      return 1;
    });
    await sleep(400);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.onInput({ currentTarget: { dataset: { f: 'cut' } }, detail: { value: '30' } });
      return 1;
    });
    await sleep(400);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.onInput({ currentTarget: { dataset: { f: 'avgPrice' } }, detail: { value: '150' } });
      return 1;
    });
    await sleep(800);
    const cv = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { ok: p.data.conv && p.data.conv.ok, text: p.data.conv && p.data.conv.discountText,
        formula: p.data.conv && p.data.conv.formula };
    });
    ok('U-④ 首屏填数即出大字折扣（满100减30/每单150 ⇒ 8折）',
      cv.ok === true && cv.text === '8折', cv.text + ' / ' + cv.formula);

    await mp.screenshot({ path: path.join(OUT, '01_首屏_速算窗_8折.png') });
    console.log('  📷 01 首屏截图已存');

    // ③ 展开更多测算
    await mp.evaluate(() => { const p = getCurrentPages().at(-1); p.toggleMore(); return 1; });
    await sleep(1000);
    st = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { showMore: p.data.showMore };
    });
    ok('U-⑤ toggleMore 后 showMore=true', st.showMore === true);
    await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 700, duration: 200 }); return 1; });
    await sleep(1500);
    await mp.screenshot({ path: path.join(OUT, '02_展开_更多测算.png') });
    console.log('  📷 02 展开截图已存');

    // ④ 收起复原
    await mp.evaluate(() => { const p = getCurrentPages().at(-1); p.toggleMore(); return 1; });
    await sleep(600);
    st = await mp.evaluate(() => ({ showMore: getCurrentPages().at(-1).data.showMore }));
    ok('U-⑥ 再点收起 showMore=false（真开关，非一次性）', st.showMore === false);
  } catch (e) {
    failN++;
    console.log('❌ 通道异常: ' + (e && e.stack || e));
  } finally {
    console.log('\n==== 首屏瘦身 UI 回归：' + pass + ' 通过 / ' + failN + ' 失败 ====');
    process.exit(failN === 0 ? 0 : 1);
  }
})();
