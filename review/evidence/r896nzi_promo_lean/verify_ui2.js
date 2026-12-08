// R896nzi 首屏瘦身回归核验 v2（修正 v1 脚本 bug：没切活动形式就填数）
// 单连接、第一跳直达目标页、写操作只做必要几步、截图在写后 sleep 1.5s。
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
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(3000);
    let st = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { route: p.route, showMore: p.data.showMore };
    });
    ok('U-① 落在 promo/index 页', st.route === 'subpkg/tools/promo/index', st.route);
    ok('U-② 首屏默认折叠', st.showMore === false, 'showMore=' + st.showMore);

    // 切到「满多少减多少」(KINDS[1]=threshold)——v1 漏了这步
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.onKindChange({ detail: { value: '1' } });
      return 1;
    });
    await sleep(600);
    // 一次性填三个数（同一 evaluate 内连调，减少通道往返）
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const set = (f, v) => { const r = Object.assign({}, p.data.rule); r[f] = v; p.setData({ rule: r }, () => p.recalc()); };
      set('threshold', '100'); set('cut', '30'); set('avgPrice', '150');
      return 1;
    });
    await sleep(1200);
    const cv = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { kind: p.data.kind, ok: p.data.conv && p.data.conv.ok,
        text: p.data.conv && p.data.conv.discountText, formula: p.data.conv && p.data.conv.formula };
    });
    ok('U-③ 切到满减 + 填数即出大字折扣（100减30/每单150 ⇒ 8折）',
      cv.kind === 'threshold' && cv.ok === true && cv.text === '8折',
      cv.kind + ' / ' + cv.text + ' / ' + cv.formula);

    await sleep(1500);
    await mp.screenshot({ path: path.join(OUT, '01_首屏_满100减30_8折.png') });
    console.log('  📷 首屏截图已存');

    // 展开（写操作）+ 等待 + 截图；不再做 pageScrollTo，避免连续写污染通道
    await mp.evaluate(() => { const p = getCurrentPages().at(-1); p.toggleMore(); return 1; });
    await sleep(500);
    st = await mp.evaluate(() => ({ showMore: getCurrentPages().at(-1).data.showMore }));
    ok('U-④ toggleMore 后 showMore=true', st.showMore === true);
    await sleep(1500);
    await mp.screenshot({ path: path.join(OUT, '02_展开_更多测算.png') });
    console.log('  📷 展开截图已存');
  } catch (e) { failN++; console.log('❌ 通道异常: ' + (e && e.stack || e)); }
  finally {
    console.log('\n==== 首屏瘦身 UI 回归 v2：' + pass + ' 通过 / ' + failN + ' 失败 ====');
    process.exit(failN === 0 ? 0 : 1);
  }
})();
