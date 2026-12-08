// R896nzj 独立审计：多组数据 + 语义匹配（不采信页面自述，全部独立手算对拍）
//
// 审计三个层面：
//   A. 数字对不对 —— 折后毛利 / 要卖流水 / 要卖几单，全部独立公式重算
//   B. 语义对不对 —— verdict 文案与数字是否一致（「刚好打平」是否真 0、「卖越多亏越多」是否真负、
//                    「较安全」是否真安全）
//   C. 边界与异常 —— 非整除毛利率、临界档与固定档重合、自定义折扣越界、折后价≥原价
const path = require('path');
const fs = require('fs');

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

// 独立手算：折后毛利率（不调内核）
function calcNewMargin(g0, d) { return (g0 - (1 - d) * 100) / d; }

// ============================================================
sec('A 压力测试：8 组不同毛利率 × 数字与语义双重对拍');
// ============================================================
const CASES = [
  { g0: 20, rev: 6000, price: 30, note: '低毛利快餐（临界8折）' },
  { g0: 25, rev: 8000, price: 150, note: '李老师截图案例（临界7.5折）' },
  { g0: 33.33, rev: 12000, price: 66, note: '非整除（临界6.667折）' },
  { g0: 40, rev: 9000, price: 45, note: '临界6折=固定档重合' },
  { g0: 50, rev: 20000, price: 100, note: '临界5折=固定档重合' },
  { g0: 55, rev: 8000, price: 80, note: '原守卫基准（临界4.5折）' },
  { g0: 65, rev: 30000, price: 120, note: '高毛利火锅（临界3.5折）' },
  { g0: 80, rev: 50000, price: 200, note: '极高毛利（临界2折）' },
];

for (const c of CASES) {
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = String(c.rev);
  p.data.stressMarginPct = String(c.g0);
  p.data.avgPriceYuan = String(c.price);
  p.data.targetProfitYuan = '';
  p.data.customZhe = '';
  p.recalc();
  const d = p.data;
  const crit = 1 - c.g0 / 100;
  const rows = d.rows || [];
  console.log('\n--- 毛利率 ' + c.g0 + '% / 流水 ' + c.rev + ' / 每单 ' + c.price + ' 【' + c.note + '】');
  console.log('    临界折扣应 = ' + r2(crit * 10) + ' 折；实际档位: ' + rows.map((r) => r.tier).join(' / '));

  // A1 档位排序：降序，第一行是「现在」
  const desc = rows.every((r, i) => i === 0 || parseFloat(rows[i - 1].tier) >= parseFloat(r.tier) || rows[i - 1].tier === '现在');
  ok('A-' + c.g0 + '-① 档位降序且首行「现在」', rows[0] && rows[0].tier === '现在' && desc,
    rows.map((r) => r.tier).join(','));

  // A2 临界档必须存在且唯一
  const crits = rows.filter((r) => r.isCritical);
  ok('A-' + c.g0 + '-② 临界档存在且唯一', crits.length === 1,
    '数量=' + crits.length + (crits[0] ? ' 档=' + crits[0].tier : ''));

  // A3 临界档的折后毛利必须 ≈ 0（独立手算对拍）
  const expectCritMargin = calcNewMargin(c.g0, crit);
  ok('A-' + c.g0 + '-③ 临界档折后毛利 ≈0%（独立手算 ' + r2(expectCritMargin) + '%）',
    crits[0] && Math.abs(parseFloat(crits[0].newMargin) - expectCritMargin) < 0.01,
    crits[0] && crits[0].newMargin);

  // A4 每一档的折后毛利都要与独立手算一致
  //   注：临界档标签是「6.67折」这种四舍五入值，反推 d 会丢精度 ⇒ 临界档用精确 crit
  let marginBad = 0;
  for (const r of rows) {
    if (r.tier === '现在') continue;
    const d0 = r.isCritical ? crit : parseFloat(r.tier) / 10;
    const expect = calcNewMargin(c.g0, d0);
    const actual = parseFloat(r.newMargin);
    if (Math.abs(actual - expect) > 0.02) { marginBad++; console.log('    ⚠️ ' + r.tier + ' 期望' + r2(expect) + '% 实际' + actual + '%'); }
  }
  ok('A-' + c.g0 + '-④ 全部档位折后毛利与独立手算一致（容差0.02pp）', marginBad === 0, '不一致=' + marginBad);

  // A5 语义：verdict 与数字必须一致
  let semBad = [];
  for (const r of rows) {
    const m = parseFloat(r.newMargin);
    if (Math.abs(m) < 0.005) {
      if (r.verdict !== d.t.stressBreakEven) semBad.push(r.tier + ' 毛利0却判「' + r.verdict + '」');
    } else if (m < 0) {
      if (r.verdict !== d.t.stressImpossible) semBad.push(r.tier + ' 毛利负却判「' + r.verdict + '」');
    } else if (m <= 10) {
      if (r.verdict !== d.t.stressDanger) semBad.push(r.tier + ' 毛利' + m + '%却判「' + r.verdict + '」');
    }
  }
  ok('A-' + c.g0 + '-⑤ 语义匹配：0%⇒刚好打平 / 负⇒卖越多亏越多 / ≤10%⇒很危险',
    semBad.length === 0, semBad.join(' | ') || '全一致');

  // A6 「要卖流水」语义：必须 = 原毛利额 ÷ 新毛利率（独立手算）
  const originalGross = r2(c.rev * c.g0 / 100);
  let beBad = [];
  for (const r of rows) {
    if (r.tier === '现在' || r.impossible) continue;
    const d0 = parseFloat(r.tier) / 10;
    const g1 = calcNewMargin(c.g0, d0);
    const expectBe = originalGross / (g1 / 100);
    const actualBe = r.beRev;
    // 容差：金额四舍五入 + 内核 round4 精度
    if (Math.abs(actualBe - expectBe) > Math.max(2, expectBe * 0.001)) {
      beBad.push(r.tier + ' 期望' + r2(expectBe) + ' 实际' + actualBe);
    }
  }
  ok('A-' + c.g0 + '-⑥ 「要卖流水」= 原毛利额(' + originalGross + ') ÷ 新毛利率（独立手算）',
    beBad.length === 0, beBad.join(' | ') || '全一致');

  // A7 「要卖几单」= 要卖流水（实收）÷ **折后每单实收**（不是原价每单）
  //   内核口径：现在单量 × 客流倍数 ≡ 实收流水 ÷ (每单金额 × 折扣系数)
  let orderBad = [];
  for (const r of rows) {
    if (r.tier === '现在' || r.impossible || r.orders === undefined) continue;
    const d0 = r.isCritical ? crit : parseFloat(r.tier) / 10;
    const expectOrders = r.beRev / (c.price * d0);
    if (Math.abs(r.orders - expectOrders) > 1.5) {
      orderBad.push(r.tier + ' 期望' + Math.round(expectOrders) + ' 实际' + r.orders);
    }
  }
  ok('A-' + c.g0 + '-⑦ 「要卖几单」= 要卖流水 ÷ 折后每单实收（内核口径）', orderBad.length === 0,
    orderBad.join(' | ') || '全一致');

  // A7b 语义反向验证：若按「原价每单」去除，单量一定更少 ⇒ 证明两列口径确实不同，
  //   页面必须靠口径说明讲清（否则老板自己一除就发现对不上）
  const firstSafe = rows.find((r) => !r.impossible && r.tier !== '现在');
  if (firstSafe) {
    const d0 = firstSafe.isCritical ? crit : parseFloat(firstSafe.tier) / 10;
    const byListPrice = firstSafe.beRev / c.price;
    ok('A-' + c.g0 + '-⑦b 「÷原价每单」与「÷折后每单」确实不同（口径必须讲清）',
      Math.abs(byListPrice - firstSafe.orders) > 0.5,
      '原价口径=' + Math.round(byListPrice) + ' 页面=' + firstSafe.orders);
  }

  // A8 负毛利档不许给保本流水/单量（无解必须留空，不能编数）
  const negWithBe = rows.filter((r) => parseFloat(r.newMargin) < 0 && r.beRev !== undefined);
  ok('A-' + c.g0 + '-⑧ 负毛利档不编保本流水（无解必须留空）', negWithBe.length === 0,
    negWithBe.map((r) => r.tier).join(',') || '全留空');
}

// ============================================================
sec('B 压力测试：自定义折扣边界与异常');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = '8000'; p.data.stressMarginPct = '55'; p.data.avgPriceYuan = '80';
  p.data.targetProfitYuan = '';

  const cases = [
    { v: '8.5', expectOk: true, expectTier: '8.5折', note: '正常小数' },
    { v: '8', expectOk: true, expectTier: '8折', note: '整数' },
    { v: '0.5', expectOk: true, expectTier: '0.5折', note: '极小值（0.5折）' },
    { v: '10', expectOk: true, expectTier: '10折', note: '上限10折（应显示10折，不是回落成「现在」）' },
    { v: '10.5', expectOk: false, note: '超上限' },
    { v: '0', expectOk: false, note: '零' },
    { v: '-3', expectOk: false, note: '负数' },
    { v: 'abc', expectOk: false, note: '非数字' },
  ];
  for (const c of cases) {
    p.data.customZhe = c.v;
    p.recalc();
    const cr = p.data.customRow;
    const bad = p.data.customBad;
    if (c.expectOk) {
      ok('B-① 自定义 "' + c.v + '" ⇒ 出档 ' + c.expectTier + '（' + c.note + '）',
        cr && cr.tier === c.expectTier && !bad, cr ? cr.tier + ' bad=' + bad : 'null');
    } else {
      ok('B-② 自定义 "' + c.v + '" ⇒ customBad（' + c.note + '，不静默当0）',
        bad === true && !cr, 'bad=' + bad + ' row=' + (cr ? cr.tier : 'null'));
    }
  }

  // 自定义折扣的折后毛利必须与独立手算一致
  p.data.customZhe = '7.3';
  p.recalc();
  const expect = calcNewMargin(55, 0.73);
  ok('B-③ 自定义 7.3 折折后毛利与独立手算一致（' + r2(expect) + '%）',
    p.data.customRow && Math.abs(parseFloat(p.data.customRow.newMargin) - expect) < 0.02,
    p.data.customRow && p.data.customRow.newMargin);
}

// ============================================================
sec('C 压力测试：目标毛利额填了之后的语义');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = '8000'; p.data.stressMarginPct = '55'; p.data.avgPriceYuan = '80';
  p.data.targetProfitYuan = '20000';   // 想赚 2 万
  p.recalc();
  const q6 = p.data.rows.find((r) => r.key === 'q6');
  // 独立手算：6折 g1=25%，目标2万 ⇒ 流水 = 20000/0.25 = 80000
  ok('C-① 目标2万/6折 ⇒ 目标流水 80000（独立手算 20000÷25%）',
    q6 && Math.abs(q6.targetRev - 80000) < 0.5, q6 && q6.targetRev);
  ok('C-② 目标单量 = 80000÷80 = 1000 单',
    q6 && Math.abs(q6.targetOrders - 1000) < 1, q6 && q6.targetOrders);
  ok('C-③ targetIsKeep=false（填了目标就不再是「保原利润」）', q6 && q6.targetIsKeep === false);

  // 目标留空 ⇒ 目标流水必须 = 保本流水（同源）
  p.data.targetProfitYuan = '';
  p.recalc();
  const q6b = p.data.rows.find((r) => r.key === 'q6');
  ok('C-④ 目标留空 ⇒ 目标流水 ≡ 保本流水（同源逐分相等）',
    q6b && q6b.targetRev === q6b.beRev && q6b.targetIsKeep === true,
    q6b && q6b.targetRev + ' vs ' + q6b.beRev);
}

// ============================================================
sec('D 换算页：各种活动形式 × 等效折扣（独立手算）');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/index.js');

  const convCases = [
    { kind: 'off', rule: { origPrice: '100', finalPrice: '70' }, expect: 0.7, label: '原价100/折后70' },
    { kind: 'off', rule: { origPrice: '128', finalPrice: '100' }, expect: 100 / 128, label: '原价128/折后100' },
    { kind: 'off', rule: { discount: '8' }, expect: 0.8, label: '折叠填8（8折）' },
    { kind: 'off', rule: { discount: '0.8' }, expect: 0.8, label: '折叠填0.8（兼容旧口径）' },
    { kind: 'threshold', rule: { threshold: '100', cut: '30', avgPrice: '150' }, expect: 0.8, label: '满100减30/每单150' },
    { kind: 'threshold', rule: { threshold: '100', cut: '30', avgPrice: '100' }, expect: 0.7, label: '满100减30/每单100' },
    { kind: 'bogo', rule: { buy: '2', free: '1' }, expect: 2 / 3, label: '买2赠1' },
    { kind: 'nth', rule: { n: '2' }, expect: 0.75, label: '第2件半价' },
    { kind: 'voucher', rule: { face: '80', threshold: '100' }, expect: 0.8, label: '80代100（券面）' },
  ];
  for (const c of convCases) {
    p.data.kind = c.kind;
    p.data.show = p.showOf(c.kind);
    p.data.rule = Object.assign({ discount: '', origPrice: '', finalPrice: '', threshold: '', cut: '', avgPrice: '', cap: '', mode: 'once', giftValue: '', giftCostPct: '', buy: '', free: '', n: '', face: '', limit: '', people: '', principal: '', bonus: '', payable: '', offset: '' }, c.rule);
    p.recalc();
    const cv = p.data.conv;
    ok('D-① ' + c.label + ' ⇒ ' + r2(c.expect * 10) + ' 折（独立手算）',
      cv && cv.ok && Math.abs(parseFloat(cv.discountText) - c.expect * 10) < 0.02,
      cv && (cv.ok ? cv.discountText : 'fail'));
  }

  // 折后价 ≥ 原价 ⇒ 专门提示
  p.data.kind = 'off'; p.data.show = p.showOf('off');
  p.data.rule = Object.assign({}, p.data.rule, { origPrice: '100', finalPrice: '100' });
  p.recalc();
  ok('D-② 折后价=原价 ⇒ 拒绝 + 专门文案（不是通用「填得不对」）',
    p.data.conv && !p.data.conv.ok && /低于原价/.test(p.data.conv.errText || ''),
    p.data.conv && p.data.conv.errText);

  // 通用保本毛利率语义：毛利率 = 该值时，折后毛利必须恰好 0
  p.data.rule = Object.assign({}, p.data.rule, { origPrice: '100', finalPrice: '70' });
  p.recalc();
  const be = p.data.conv.breakEvenMarginPct;
  const checkZero = calcNewMargin(be, 0.7);
  ok('D-③ 通用保本毛利率语义自洽：毛利率=' + be + '% 时打7折折后毛利恰好 0（实算 ' + r2(checkZero) + '%）',
    Math.abs(checkZero) < 0.01 && Math.abs(be - 30) < 0.01, 'be=' + be + ' 实算=' + r2(checkZero));

  // 低于保本毛利率 ⇒ 折后毛利为负
  const below = calcNewMargin(be - 1, 0.7);
  ok('D-④ 毛利率比保本线低 1pp ⇒ 折后毛利转负（文案「高于这个数才不亏」成立）', below < 0, '实算=' + r2(below) + '%');
}

// ============================================================
sec('E 券类语义：缺每单金额必须两段断路（不能拿券面折扣冒充）');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/index.js');
  p.data.kind = 'voucher';
  p.data.show = p.showOf('voucher');
  p.data.rule = Object.assign({}, p.data.rule, { face: '39', threshold: '100', limit: '2', avgPrice: '' });
  p.recalc();
  ok('E-① 券缺每单金额 ⇒ equiv.ok=false（need_avg_price），不给假折扣',
    p.data.equiv && p.data.equiv.ok === false && p.data.equiv.reason === 'need_avg_price',
    p.data.equiv && p.data.equiv.reason);
  ok('E-② 券缺每单金额 ⇒ back 必须为空（不回落券面 3.9 折给反向结论）',
    p.data.back === null, 'back=' + JSON.stringify(p.data.back));

  // 填了每单金额 + 用券张数 ⇒ 真实等效折扣
  p.data.rule = Object.assign({}, p.data.rule, { avgPrice: '360' });
  p.recalc();
  // 独立手算：39代100、每单360、限2张 ⇒ 用 2 张 = 花78抵200 ⇒ 实付 360-200+78=238 ⇒ 238/360=6.61折
  const expectEquiv = (360 - 200 + 78) / 360;
  ok('E-③ 39代100/每单360/限2张 ⇒ 等效 ' + r2(expectEquiv * 10) + ' 折（独立手算）',
    p.data.equiv && p.data.equiv.ok && Math.abs(p.data.equiv.d - expectEquiv) < 0.005,
    p.data.equiv && (p.data.equiv.d * 10).toFixed(2) + '折');
}

// ============================================================
sec('F 语义文案一致性：页面显示的文字与数据分支是否匹配');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  // 低毛利 25% ⇒ 7/6/5/4 全负 ⇒ 每档 verdict 必须是「卖越多亏越多」，不能有「较安全」
  p.data.revenueYuan = '8000'; p.data.stressMarginPct = '25'; p.data.avgPriceYuan = '150';
  p.recalc();
  const safeRows = p.data.rows.filter((r) => r.verdict === p.data.t.stressSafe && parseFloat(r.newMargin) < 10);
  ok('F-① 25%毛利下不存在「较安全」的负毛利/薄利档（语义不打架）', safeRows.length === 0,
    safeRows.map((r) => r.tier + '=' + r.newMargin).join(',') || '无');

  // 高毛利 80% ⇒ 7/6/5/4 全安全 ⇒ 必须有「较安全」，且临界档仍标保本线
  p.data.stressMarginPct = '80';
  p.recalc();
  const safeCount = p.data.rows.filter((r) => r.verdict === p.data.t.stressSafe).length;
  ok('F-② 80%毛利下多数档判「较安全」（不是恒红）', safeCount >= 3, '较安全档数=' + safeCount);

  // 临界档在极高毛利下仍要存在（2折），且不与固定档重复
  const crits = p.data.rows.filter((r) => r.isCritical);
  ok('F-③ 80%毛利临界档 2折 存在且唯一', crits.length === 1 && crits[0].tier === '2折',
    crits.length + ' 档=' + (crits[0] && crits[0].tier));

  // 无重复档位
  const tiers = p.data.rows.map((r) => r.tier);
  ok('F-④ 档位无重复（临界与固定档重合时不插两次）',
    new Set(tiers).size === tiers.length, tiers.join(','));
}

console.log('\n==== 审计汇总：' + pass + ' 通过 / ' + failN + ' 失败 ====');
if (failN > 0) { console.log('\n失败清单:'); fails.forEach((f) => console.log('  - ' + f)); }
process.exit(failN === 0 ? 0 : 1);
