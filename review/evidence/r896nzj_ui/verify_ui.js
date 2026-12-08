// R896nzj 模拟器实拍：验证 7 项改动在真渲染下的表现
// 用 evaluate 在页面上下文直接操作 Page 实例（上轮 R896nzi 验证过的方式）
const automator = require('miniprogram-automator');
const path = require('path');

const OUT = path.join(__dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
    console.log('CONNECTED');

    // ===== 1. 压力测试页：25% 毛利 =====
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/stress', fail: () => {} }); return 1; });
    await sleep(2200);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150' }, () => p.recalc());
      return 1;
    });
    await sleep(1400);

    const d1 = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { rows: p.data.rows, criticalText: p.data.criticalText, ready: p.data.ready };
    });
    console.log('ROWS=' + (d1.rows || []).length + ' ready=' + d1.ready);
    (d1.rows || []).forEach((r) => console.log('  ' + r.tier + ' | 毛利=' + r.newMargin
      + ' | 保本=' + (r.beRev === undefined ? '—' : r.beRev)
      + ' | 判定=' + r.verdict + ' | crit=' + !!r.isCritical));
    console.log('criticalText=' + d1.criticalText);
    await mp.screenshot({ path: path.join(OUT, '01_压力测试_25毛利_临界档.png') });
    console.log('SHOT1');

    // 自定义 8.5 折
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ customZhe: '8.5' }, () => p.recalc());
      return 1;
    });
    await sleep(1200);
    const d2 = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const c = p.data.customRow;
      return { tier: c && c.tier, margin: c && c.newMargin, bad: p.data.customBad };
    });
    console.log('CUSTOM=' + d2.tier + '/' + d2.margin + ' bad=' + d2.bad);
    await mp.screenshot({ path: path.join(OUT, '02_压力测试_自定义85折.png') });
    console.log('SHOT2');

    // ===== 2. 换算页：直接打折 原价/折后价 =====
    await mp.evaluate(() => { wx.reLaunch({ url: '/subpkg/tools/promo/index', fail: () => {} }); return 1; });
    await sleep(2200);
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.setData({ kindIndex: 0, kind: 'off', show: p.showOf('off') });
      const r = Object.assign({}, p.data.rule);
      r.origPrice = '100'; r.finalPrice = '70';
      p.setData({ rule: r }, () => p.recalc());
      return 1;
    });
    await sleep(1400);
    const d3 = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      return { conv: p.data.conv, show: p.data.show };
    });
    console.log('CONV=' + (d3.conv && d3.conv.ok ? d3.conv.discountText : 'fail')
      + ' | formula=' + (d3.conv && d3.conv.formula)
      + ' | 保本毛利率=' + (d3.conv && d3.conv.breakEvenMarginPct));
    await mp.screenshot({ path: path.join(OUT, '03_换算_原价100折后70.png') });
    console.log('SHOT3');

    console.log('ALL_DONE');
  } catch (e) {
    console.log('ERR=' + (e && e.message));
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (e) {} }
  }
})();
