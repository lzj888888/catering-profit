// R896nzj 语义审计第三轮：10 种活动形式的等效折扣语义 + 重复档位 + 文案口径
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

const EMPTY_RULE = {
  discount: '', origPrice: '', finalPrice: '', threshold: '', cut: '', avgPrice: '', cap: '', mode: 'once',
  giftValue: '', giftCostPct: '', buy: '', free: '', n: '', face: '', limit: '', people: '',
  principal: '', bonus: '', payable: '', offset: '',
};

function conv(kind, rule) {
  const p = stubPage('subpkg/tools/promo/index.js');
  p.data.kind = kind;
  p.data.show = p.showOf(kind);
  p.data.rule = Object.assign({}, EMPTY_RULE, rule);
  p.recalc();
  return { conv: p.data.conv, equiv: p.data.equiv, data: p.data };
}

// ============================================================
sec('L 10 种活动形式：等效折扣语义逐个手算对拍');
// ============================================================
{
  const cases = [
    { kind: 'off', rule: { origPrice: '100', finalPrice: '70' }, expect: 0.7,
      formula: '70÷100', note: '直接打折（原价/折后价）' },
    { kind: 'threshold', rule: { threshold: '100', cut: '30', avgPrice: '150' }, expect: 0.8,
      formula: '(150−30)÷150', note: '满减单档' },
    { kind: 'threshold', rule: { threshold: '100', cut: '30', avgPrice: '250', mode: 'each', cap: '60' }, expect: (250 - 60) / 250,
      formula: '(250−60)÷250', note: '满减每满+封顶' },
    { kind: 'gift', rule: { avgPrice: '100', giftValue: '30', giftCostPct: '30' }, expect: 100 / 130,
      formula: '100÷(100+30)', note: '送赠品（宣传口径按标价）' },
    { kind: 'bogo', rule: { buy: '2', free: '1' }, expect: 2 / 3, formula: '2÷(2+1)', note: '买2赠1' },
    { kind: 'nth', rule: { n: '3' }, expect: (2 + 0.5) / 3, formula: '(3−1+0.5)÷3', note: '第3件半价' },
    { kind: 'voucher', rule: { face: '80', threshold: '100' }, expect: 0.8, formula: '80÷100', note: '80代100（券面）' },
    { kind: 'share', rule: { people: '4', free: '1' }, expect: (4 - 1) / 4, formula: '(4−1)÷4', note: '4人同行免1人' },
    { kind: 'stored', rule: { principal: '1000', bonus: '200' }, expect: 1000 / 1200, formula: '1000÷(1000+200)', note: '储值1000送200' },
    { kind: 'offset', rule: { payable: '100', offset: '20' }, expect: 0.8, formula: '(100−20)÷100', note: '积分抵20' },
  ];
  for (const c of cases) {
    const r = conv(c.kind, c.rule);
    const cv = r.conv;
    ok('L-① ' + c.note + ' ⇒ ' + r2(c.expect * 10) + ' 折（独立手算 ' + c.formula + '）',
      cv && cv.ok && Math.abs(parseFloat(cv.discountText) - c.expect * 10) < 0.02,
      cv && (cv.ok ? cv.discountText : 'fail'));
    // 推导式也要对（页面显示给老板看的中间过程）
    if (cv && cv.ok) {
      ok('L-② ' + c.note + ' 推导式 = ' + c.formula,
        (cv.formula || '').replace(/\s/g, '') === c.formula.replace(/\s/g, ''),
        cv.formula || '(空)');
    }
  }
}

// ============================================================
sec('M 赠品语义陷阱：宣传口径按标价，算账口径按成本 —— 两者必须分开');
// ============================================================
{
  // 送标价30、成本率30% ⇒ 成本9元。宣传口径 d=100/130=7.69折，但真实让利只有9元
  const r = conv('gift', { avgPrice: '100', giftValue: '30', giftCostPct: '30' });
  ok('M-① 赠品宣传折扣 = 7.69折（按标价30算）',
    r.conv && Math.abs(parseFloat(r.conv.discountText) - 7.69) < 0.05, r.conv && r.conv.discountText);
  // lossPer100 应该按成本 9 元，不是标价 30 元
  ok('M-② 赠品「每百元让利」按成本 9 元（不是标价 30 元）',
    r.conv && Math.abs(r.conv.lossPer100 - 9) < 0.5, r.conv && r.conv.lossPer100);
  ok('M-③ 赠品 noteText 明说「按标价算是宣传口径」（不让老板被标价骗）',
    r.conv && /宣传口径/.test(r.conv.noteText || ''), r.conv && (r.conv.noteText || '').slice(0, 40));
}

// ============================================================
sec('N 满减语义：客单价 < 门槛时必须提示「按门槛保守估算」');
// ============================================================
{
  const r1 = conv('threshold', { threshold: '100', cut: '30', avgPrice: '80' });
  ok('N-① 客单80 < 门槛100 ⇒ 提示「按门槛算」且标记 note',
    r1.conv && r1.conv.note === 'below_threshold' && /门槛/.test(r1.conv.noteText || ''),
    r1.conv && r1.conv.note);

  const r2_ = conv('threshold', { threshold: '100', cut: '30', avgPrice: '' });
  ok('N-② 客单留空 ⇒ 提示「按门槛保守估算」（不冒充真实折扣）',
    r2_.conv && r2_.conv.note === 'no_avg_price' && /保守/.test(r2_.conv.noteText || ''),
    r2_.conv && r2_.conv.noteText);

  const r3 = conv('threshold', { threshold: '100', cut: '30', avgPrice: '150' });
  ok('N-③ 客单150 > 门槛 ⇒ 无提示（真实折扣，不用保守口径）',
    r3.conv && !r3.conv.note, r3.conv && (r3.conv.note || '无'));
}

// ============================================================
sec('O 压力测试：自定义折扣与固定档重复时的语义');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  p.data.revenueYuan = '8000'; p.data.stressMarginPct = '55'; p.data.avgPriceYuan = '80';
  p.data.customZhe = '7';  // 与固定档 7 折重复
  p.recalc();
  const fixedQ7 = (p.data.rows || []).find((r) => r.key === 'q7');
  const custom = p.data.customRow;
  ok('O-① 自定义填 7（与固定档重复）⇒ 两行都在，数字一致',
    fixedQ7 && custom && fixedQ7.newMargin === custom.newMargin,
    fixedQ7 && custom && fixedQ7.newMargin + ' vs ' + custom.newMargin);
  ok('O-② 自定义行标 isCustom=true（老板知道是自己填的那行）', custom && custom.isCustom === true);

  // 自定义填 10 折（不打折）⇒ 应显示「10折」而不是「现在」
  p.data.customZhe = '10';
  p.recalc();
  ok('O-③ 自定义填10折 ⇒ 显示「10折」（不回落成「现在」）',
    p.data.customRow && p.data.customRow.tier === '10折', p.data.customRow && p.data.customRow.tier);
  // 10 折的折后毛利应 = 现在毛利率
  ok('O-④ 自定义10折折后毛利 = 现在毛利率55%（不打折）',
    p.data.customRow && Math.abs(parseFloat(p.data.customRow.newMargin) - 55) < 0.05,
    p.data.customRow && p.data.customRow.newMargin);
}

// ============================================================
sec('P 压力测试：档位集合的语义完整性');
// ============================================================
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  const margins = [20, 25, 33.33, 40, 50, 55, 65, 80, 99.9];
  let bad = [];
  for (const g0 of margins) {
    p.data.revenueYuan = '10000'; p.data.stressMarginPct = String(g0); p.data.avgPriceYuan = '100';
    p.data.customZhe = ''; p.data.targetProfitYuan = '';
    p.recalc();
    const rows = p.data.rows || [];
    // 必须包含：现在 + 4 个固定档 + 临界档（临界=0 时不插）
    const hasBase = rows.some((r) => r.isBase);
    const hasFixed = ['q7', 'q6', 'q5', 'q4'].every((k) => rows.some((r) => r.key === k));
    const crit = 1 - g0 / 100;
    const needCrit = crit > 0 && crit < 1;
    const hasCrit = rows.some((r) => r.isCritical);
    if (!hasBase || !hasFixed || (needCrit && !hasCrit)) {
      bad.push(g0 + '% base=' + hasBase + ' fixed=' + hasFixed + ' crit=' + hasCrit);
    }
  }
  ok('P-① 9 组毛利率：现在+4固定档+临界档（临界>0时）全齐', bad.length === 0, bad.join(' | ') || '全齐');

  // 档位必须严格降序，且无重复
  let sortBad = [];
  for (const g0 of margins) {
    p.data.stressMarginPct = String(g0);
    p.recalc();
    const tiers = (p.data.rows || []).map((r) => r.tier === '现在' ? 10 : parseFloat(r.tier));
    for (let i = 1; i < tiers.length; i++) {
      if (tiers[i] > tiers[i - 1]) sortBad.push(g0 + '% 第' + i + '档乱序');
    }
    if (new Set(tiers).size !== tiers.length) sortBad.push(g0 + '% 有重复档');
  }
  ok('P-② 档位严格降序且无重复', sortBad.length === 0, sortBad.join(' | ') || '全通过');
}

// ============================================================
sec('Q 文案禁用词与口径一致性（最终把关）');
// ============================================================
{
  const T = require(path.join(__dirname, '..', '..', '..', 'miniprogram/i18n/terms.js')).TERMS.card;
  // 「保本」这个词不能单独用（会让人以为覆盖房租人工）
  ok('Q-① 列名不再用裸「保本流水」（改成「要卖流水」）',
    T.stressColBeRev === '要卖流水', T.stressColBeRev);
  ok('Q-② 口径说明讲清「不是覆盖房租人工的全成本保本」',
    /不是覆盖房租人工/.test(T.stressBeRevHint), T.stressBeRevHint.slice(0, 30));
  ok('Q-③ 口径说明讲清「要卖几单」按折后每单算（防止老板自己除错）',
    /折后每单/.test(T.stressBeRevHint), T.stressBeRevHint.slice(-30));
  ok('Q-④ 临界档判据文案是「刚好打平」不是「卖越多亏越多」',
    T.stressBreakEven === '刚好打平' && T.stressImpossible === '卖越多亏越多',
    T.stressBreakEven + ' / ' + T.stressImpossible);
  ok('Q-⑤ 直接打折输入标签不再诱导填 0.8',
    !/0\.8/.test(T.promoParamDiscount) && /8 折填 8/.test(T.promoParamDiscount), T.promoParamDiscount);
}

console.log('\n==== 形式语义审计汇总：' + pass + ' 通过 / ' + failN + ' 失败 ====');
if (failN > 0) { console.log('\n失败清单:'); fails.forEach((f) => console.log('  - ' + f)); }
process.exit(failN === 0 ? 0 : 1);
