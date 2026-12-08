// R896nzj 语义审计第二轮：跨页互逆 + 边界 + 文案与公式匹配
const path = require('path');

let pass = 0, failN = 0;
const fails = [];
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('✅ ' + name + (detail ? '  (' + detail + ')' : '')); }
  else { failN++; fails.push(name + ' :: ' + (detail || '')); console.log('❌ ' + name + (detail ? '  (' + detail + ')' : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');
const r2 = (n) => Math.round(n * 100) / 100;

function stubPage(rel) {
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.wx = { navigateTo() {}, hideKeyboard() {}, pageScrollTo() {} };
  const full = path.join(__dirname, '..', '..', '..', rel);
  delete require.cache[require.resolve(full)];
  require(full);
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
  return p;
}

// ============================================================
sec('G 跨页互逆：A 页「通用保本毛利率」↔ B 页「临界折扣」必须互为逆运算');
// ============================================================
{
  const discounts = ['9', '8.5', '8', '7.5', '7', '6', '5', '4', '3'];
  let bad = [];
  for (const z of discounts) {
    // A 页：填折扣 ⇒ 出通用保本毛利率
    const a = stubPage('subpkg/tools/promo/index.js');
    a.data.kind = 'off'; a.data.show = a.showOf('off');
    a.data.rule = Object.assign({}, a.data.rule, { discount: z });
    a.recalc();
    const be = a.data.conv && a.data.conv.breakEvenMarginPct;
    // B 页：填这个毛利率 ⇒ 临界折扣应回到同一个数
    const b = stubPage('subpkg/tools/promo/stress.js');
    b.data.revenueYuan = '10000'; b.data.stressMarginPct = String(be); b.data.avgPriceYuan = '50';
    b.recalc();
    const critTier = (b.data.rows || []).find((r) => r.isCritical);
    const critZhe = critTier ? parseFloat(critTier.tier) : NaN;
    if (Math.abs(critZhe - parseFloat(z)) > 0.02) {
      bad.push(z + '折 ⇒ A保本毛利' + be + '% ⇒ B临界' + (critTier && critTier.tier));
    }
  }
  ok('G-① A「保本毛利率」与 B「临界折扣」互为逆运算（9 个折扣全覆盖）', bad.length === 0,
    bad.join(' | ') || '全一致');
}

// ============================================================
sec('H 边界值：毛利率 / 流水 / 每单金额 的极端输入');
// ============================================================
{
  const cases = [
    // 🔴 审计自纠：毛利率 100% 合法（成本为0）⇒ 任何折扣毛利都还是 100%，5 档全安全，
    //   ready=true 是对的（临界折扣=0 无意义，所以不插临界档）。原断言期望 false 是我算错。
    { g0: '100', rev: '10000', price: '50', expectReady: true, note: '毛利率100%（成本0，全安全）' },
    { g0: '99.9', rev: '10000', price: '50', expectReady: true, note: '毛利率99.9%（临界0.01折）' },
    { g0: '0.1', rev: '10000', price: '50', expectReady: true, note: '毛利率0.1%（临界9.99折）' },
    { g0: '101', rev: '10000', price: '50', expectReady: false, note: '毛利率>100% 非法' },
    { g0: '50', rev: '0', price: '50', expectReady: false, note: '流水0' },
    { g0: '50', rev: '10000', price: '0', expectReady: false, note: '每单0' },
    { g0: '50', rev: '-100', price: '50', expectReady: false, note: '负流水' },
  ];
  for (const c of cases) {
    const p = stubPage('subpkg/tools/promo/stress.js');
    p.data.revenueYuan = c.rev; p.data.stressMarginPct = c.g0; p.data.avgPriceYuan = c.price;
    p.recalc();
    ok('H-① ' + c.note + ' ⇒ ready=' + c.expectReady + '（不崩、不编数）',
      p.data.ready === c.expectReady, 'ready=' + p.data.ready + ' rows=' + (p.data.rows || []).length);
  }

  // 毛利率 99.9% ⇒ 临界 0.1 折，档位里 7/6/5/4 全安全，且不出现负毛利
  const p2 = stubPage('subpkg/tools/promo/stress.js');
  p2.data.revenueYuan = '10000'; p2.data.stressMarginPct = '99.9'; p2.data.avgPriceYuan = '50';
  p2.recalc();
  const negRows = (p2.data.rows || []).filter((r) => parseFloat(r.newMargin) < 0);
  ok('H-② 毛利率99.9% ⇒ 无负毛利档（7/6/5/4 都安全）', negRows.length === 0,
    negRows.map((r) => r.tier).join(',') || '无');
  // 毛利率 99.9% ⇒ 临界系数 0.001 = **0.01 折**（不是 0.1 折 —— 审计自纠：1折=0.1系数）
  ok('H-③ 毛利率99.9% ⇒ 临界档 0.01折 存在（临界系数0.001）',
    (p2.data.rows || []).some((r) => r.isCritical && r.tier === '0.01折'),
    (p2.data.rows || []).map((r) => r.tier).join(','));
  // 语义闭环：毛利率 99.9% 时打 0.01 折，折后毛利应恰好 0
  const m001 = (99.9 - (1 - 0.001) * 100) / 0.001;
  ok('H-④ 语义闭环：99.9%毛利打0.01折 ⇒ 折后毛利恰好 0（实算 ' + r2(m001) + '%）',
    Math.abs(m001) < 0.01, r2(m001) + '%');
}

// ============================================================
sec('I 文案与公式匹配：页面上的说明句必须和真实算法一致');
// ============================================================
{
  const T = require(path.join(__dirname, '..', '..', '..', 'miniprogram/i18n/terms.js')).TERMS.card;

  // I-1 毛利率提示的例子：卖20元、成本8元 ⇒ 60%
  const m = (20 - 8) / 20 * 100;
  ok('I-① 文案「卖20元成本8元⇒60%」实算 ' + m + '%（文案与公式一致）',
    Math.abs(m - 60) < 0.01 && /卖 20 元、成本 8 元 ⇒ 60%/.test(T.stressMarginHint), T.stressMarginHint);

  // I-2 「要卖流水」= 保住原毛利额 ⇒ 用实际数字验证这个定义
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = '10000'; p.data.stressMarginPct = '50'; p.data.avgPriceYuan = '100';
  p.recalc();
  const q7 = (p.data.rows || []).find((r) => r.key === 'q7');
  // 50%毛利、7折 ⇒ g1=(50-30)/0.7=28.571% ⇒ 保本流水=原毛利5000÷28.571%=17500
  const expectBe = 5000 / ((50 - 30) / 0.7 / 100);
  ok('I-② 「要卖流水」确实=原毛利额5000÷折后毛利率' + r2((50 - 30) / 0.7) + '% = ' + r2(expectBe),
    q7 && Math.abs(q7.beRev - expectBe) < 2, q7 && q7.beRev);
  // 验证语义：卖到这个流水时，毛利额恰好回到 5000
  const marginAtBe = q7.beRev * ((50 - 30) / 0.7) / 100;
  ok('I-③ 语义闭环：卖到该流水时毛利额恰好回到 5000（实算 ' + r2(marginAtBe) + '）',
    Math.abs(marginAtBe - 5000) < 5, '实算=' + r2(marginAtBe));

  // I-④ 「临界折扣」文案说「低于它每卖一单亏一单」⇒ 验证临界下一档毛利必为负
  const critZhe = 1 - 50 / 100; // 0.5
  const below = (50 - (1 - (critZhe - 0.01)) * 100) / (critZhe - 0.01);
  ok('I-④ 文案「低于临界每卖一单亏一单」成立（临界下 0.01 档毛利=' + r2(below) + '%）',
    below < 0, r2(below) + '%');
}

// ============================================================
sec('J 赔赚段语义：活动期总账只算增量成本');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/index.js');
  p.data.kind = 'threshold'; p.data.show = p.showOf('threshold');
  p.data.rule = Object.assign({}, p.data.rule, { threshold: '100', cut: '30', avgPrice: '150' });
  p.data.marginPct = '50'; p.data.revenueYuan = '8000'; p.data.avgPriceYuan = '150';
  p.data.expectedRevenueYuan = '10000'; p.data.days = '7'; p.data.oneTimeCostYuan = '1000';
  p.recalc();
  const ef = p.data.effect;
  // 独立手算：原毛利 8000×7×50% = 28000；活动后毛利 10000×7×g1/100；g1=(50-20)/0.8=37.5%
  const g1 = (50 - 20) / 0.8;
  const expectOriginal = 8000 * 7 * 0.5;
  const expectPromo = 10000 * 7 * g1 / 100;
  const expectNet = expectPromo - expectOriginal - 1000;
  ok('J-① 赔赚：不做毛利 ' + r2(expectOriginal) + '（独立手算）',
    ef && ef.ok && Math.abs(ef.originalGross - expectOriginal) < 1, ef && ef.originalGross);
  ok('J-② 赔赚：做活动毛利 ' + r2(expectPromo) + '（独立手算，g1=' + r2(g1) + '%）',
    ef && Math.abs(ef.promoGross - expectPromo) < 1, ef && ef.promoGross);
  ok('J-③ 赔赚：净差 ' + r2(expectNet) + ' = 活动后毛利 − 原毛利 − 一次性投入1000',
    ef && Math.abs(ef.netDiff - expectNet) < 1, ef && ef.netDiff);
  // 语义：一次性投入只扣一次，不按天扣
  const efNoInvest = (() => {
    p.data.oneTimeCostYuan = '0'; p.recalc(); return p.data.effect;
  })();
  ok('J-④ 一次性投入填0 ⇒ 净差恰好比填1000时多1000（只扣一次，不按天扣）',
    Math.abs((efNoInvest.netDiff - ef.netDiff) - 1000) < 0.5,
    '差=' + r2(efNoInvest.netDiff - ef.netDiff));
}

// ============================================================
sec('K 语义陷阱：同一数字在不同口径下不能混用');
// ============================================================
{
  // K-1 「每单金额」在 B 页是原价口径（满减门槛按它算），不是实收口径
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = '8000'; p.data.stressMarginPct = '50'; p.data.avgPriceYuan = '100';
  p.recalc();
  const now = (p.data.rows || []).find((r) => r.isBase);
  ok('K-① 「现在」行要卖几单 = 现在流水 ÷ 每单金额（8000÷100=80）',
    now && Math.abs(now.orders - 80) < 1, now && now.orders);
  // 现在行的要卖流水应 = 现在流水（不打折，保本=现状）
  ok('K-② 「现在」行要卖流水 = 现在流水（不打折时保本就是现状）',
    now && Math.abs(now.beRev - 8000) < 1, now && now.beRev);

  // K-③ 打折后：要卖流水变大、要卖几单也变大，但「每单实收」变小
  const q7 = (p.data.rows || []).find((r) => r.key === 'q7');
  const perOrderAtQ7 = q7.beRev / q7.orders;
  ok('K-③ 7折时每单实收 = ' + r2(perOrderAtQ7) + ' 元（≈100×0.7=70，不是100）',
    Math.abs(perOrderAtQ7 - 70) < 1.5, r2(perOrderAtQ7));
  ok('K-④ 7折要卖流水 17500 > 现在 8000（语义：打折后要多卖才回到原毛利）',
    q7 && q7.beRev > 8000, q7 && q7.beRev);
}

console.log('\n==== 语义审计汇总：' + pass + ' 通过 / ' + failN + ' 失败 ====');
if (failN > 0) { console.log('\n失败清单:'); fails.forEach((f) => console.log('  - ' + f)); }
process.exit(failN === 0 ? 0 : 1);
