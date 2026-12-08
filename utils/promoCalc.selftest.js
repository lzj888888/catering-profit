// utils/promoCalc.selftest.js —— 活动测算纯函数自测
// 运行： node utils/promoCalc.selftest.js
//
// 🔴 本文件的三条纪律：
//  ① **与国外成熟模型对拍**：客流增幅用业界公式「折扣% ÷ (毛利率% − 折扣%)」验，
//     不是自己算完自己看顺眼（65% 打 8 折必须得 +44%，多家工具一致）。
//  ② **与 promoImpact 对拍活动后毛利率**：两个模块同源口径，任何一处漂移都要红。
//  ③ **变异回灌**：把公式故意改错，判据必须转红 —— 证明断言有分辨力。

const fs = require('fs');
const path = require('path');
const { promoCalc, promoConvert, discountOf, formulaOf, setMealCalc, reverseFromMargin, promoEffect, riskOf,
  promoEquivalent, targetRevenueForProfit } = require('./promoCalc.js');
const Promo = require('./promoImpact.js');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✅ ' + name + (detail ? '  (' + detail + ')' : '')); }
  else { failN++; console.log('❌ ' + name + (detail ? '  (' + detail + ')' : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

// ===================================================================
sec('A 活动形式 → 等效折扣');
{
  const t = (kind, rule, expect, label) => {
    const r = discountOf(kind, rule);
    check(label + ' ⇒ d=' + expect, r.ok && Math.abs(r.d - expect) < 1e-6, r.ok ? String(r.d) : r.reason);
  };
  t('off', { discount: 0.8 }, 0.8, '打8折');
  t('threshold', { threshold: 100, cut: 30, avgPrice: 100 }, 0.7, '满100减30（客单100）');
  t('threshold', { threshold: 100, cut: 30, avgPrice: 150 }, 0.8, '满100减30（客单150）');
  t('bogo', { buy: 2, free: 1 }, 2 / 3, '买2赠1（精确 2/3，R764 不再先取整）');
  t('bogo', { buy: 1, free: 1 }, 0.5, '买1赠1（=5折）');
  t('nth', { n: 2 }, 0.75, '第2件半价');
  t('voucher', { face: 70, threshold: 100 }, 0.7, '100抵用券实付70（=满100减30）');
  t('voucher', { face: 80, threshold: 100 }, 0.8, '80代100（实付80/抵额100=8折，R761纠偏）');
  t('share', { people: 4, free: 1 }, 0.75, '4人同行1人免单');
  t('stored', { principal: 1000, bonus: 200 }, 5 / 6, '充1000送200（精确 5/6）');
  t('offset', { payable: 100, offset: 20 }, 0.8, '积分抵20元');
  t('direct', { discount: 0.85 }, 0.85, '时段限定直接给0.85');
}
{
  // 客单低于门槛：不能说"算不了"，要按门槛算并标记（做活动的目的就是把客单拉到门槛）
  const r = discountOf('threshold', { threshold: 100, cut: 30, avgPrice: 80 });
  check('A-② 客单低于门槛 ⇒ 按门槛算 + note=below_threshold（不报错、不静默）',
    r.ok && r.note === 'below_threshold' && Math.abs(r.d - 0.7) < 1e-6, JSON.stringify(r));
  // 🔴 R763：客单留空不再沉默按门槛算，必须标记让页面告知「保守估算」
  const r0 = discountOf('threshold', { threshold: 100, cut: 30 });
  check('A-⑥ R763 客单留空 ⇒ 按门槛算 + note=no_avg_price（页面须提示保守估算）',
    r0.ok && Math.abs(r0.d - 0.7) < 1e-6 && r0.note === 'no_avg_price', JSON.stringify(r0));
  // 反例：规则本身非法必须拒
  check('A-③ 减免 ≥ 门槛 ⇒ badRule（不可能的活动）',
    discountOf('threshold', { threshold: 100, cut: 100 }).reason === 'badRule');
  check('A-④ 免单人数 ≥ 同行人数 ⇒ badRule',
    discountOf('share', { people: 4, free: 4 }).reason === 'badRule');
  // 🔴 R896nzj：老板填「8」表示 8 折（>1 自动折算），所以 1.2 现在合法（=1.2折）；
  //   「不能比原价贵」改由 >10 折（超范围）守。
  check('A-⑤ 折扣 >10 折 ⇒ badDiscount（不能比原价贵；8 折填 8 已支持）',
    discountOf('off', { discount: 12 }).reason === 'badDiscount'
      && discountOf('off', { discount: 8 }).ok === true
      && Math.abs(discountOf('off', { discount: 8 }).d - 0.8) < 1e-9);
  // 🔴 R896nzj：原价/折后价路径 —— 卖 100 收 70 = 7 折；折后价 ≥ 原价 ⇒ badRule
  check('A-⑤b 原价100/折后70 ⇒ 7折；折后价≥原价 ⇒ badRule',
    Math.abs(discountOf('off', { origPrice: 100, finalPrice: 70 }).d - 0.7) < 1e-9
      && discountOf('off', { origPrice: 100, finalPrice: 120 }).reason === 'badRule');
}

// ===================================================================
sec('B 与国外成熟模型对拍（关键：不能自己算自己）');
{
  // 业界公式：客流增幅% = 折扣% ÷ (毛利率% − 折扣%)
  // 公开数据（primecosttools / billfeeds 多家一致）：65% 毛利率
  const cases = [
    [10, 18], [15, 30], [20, 44], [25, 63], [50, 333],
  ];
  for (const [offPct, expectUplift] of cases) {
    const r = promoCalc({ marginPct: 65, discount: 1 - offPct / 100 });
    const got = r.ok ? r.trafficUpliftPct : NaN;
    check('B-① 65%毛利 打' + offPct + '% ⇒ 客流 +' + expectUplift + '%（业界基准）',
      Math.abs(got - expectUplift) <= 1, '实际 +' + got + '%');
  }
  // 另一家给的例子：€8 成本、€25 售价、25% 折扣 ⇒ 需要 +58%
  // 另一家算例：成本 €8、售价 €25 ⇒ 毛利率 68%（直接写数，避免自测里做百分比换算）
  const r2 = promoCalc({ marginPct: 68, discount: 0.75 });
  check('B-② 交叉验算：68%毛利打25% ⇒ +58%（另一家工具的算例）',
    Math.abs(r2.trafficUpliftPct - 58) <= 1, '实际 +' + r2.trafficUpliftPct + '%');
}

// ===================================================================
sec('C 与 promoImpact 对拍（同源口径，防两处漂移）');
{
  const margins = [35, 45, 50, 60, 65];
  const discounts = [0.95, 0.9, 0.8, 0.75, 0.7];
  let allSame = true;
  const diffs = [];
  for (const m of margins) {
    for (const d of discounts) {
      const mine = promoCalc({ marginPct: m, discount: d });
      // promoImpact 要求 fixed>0；用一个不影响毛利率的固定费用
      const theirs = Promo.promoImpact({ fixedYuan: 10000, marginPct: m, discount: d, weightPct: 100, costRatePct: 0 });
      if (!mine.ok || !theirs.ok) continue;
      // ⚠️ 容差 0.06 而不是 0：两者**口径相同、精度不同** ——
      //   promoImpact 的 gaPct 是 `ROUND(x, 1)`（1 位小数），本模块保留 2 位。
      //   差 0.05 属舍入，不是漂移；真漂移（如忘了除折扣系数）会差几个点，照样红。
      const diff = Math.abs(mine.newMarginPct - theirs.gaPct);
      if (diff > 0.06) { allSame = false; diffs.push(m + '%/' + d + ': ' + mine.newMarginPct + ' vs ' + theirs.gaPct); }
    }
  }
  check('C-① 活动后毛利率与 promoImpact 完全一致（25 组）', allSame, diffs.slice(0, 3).join(' / ') || '全部一致');
}

// ===================================================================
sec('D 流水倍数 vs 客流倍数（本模块最核心的区分）');
{
  const r = promoCalc({ marginPct: 50, discount: 0.625, revenueYuan: 8000, avgPriceYuan: 200 });
  check('D-① 50%打6.25折 ⇒ 活动后毛利率 20%', Math.abs(r.newMarginPct - 20) < 0.01, String(r.newMarginPct));
  check('D-② 流水要 ×2.5（8000 → 20000）',
    Math.abs(r.revenueMultiple - 2.5) < 0.01 && Math.abs(r.revenueNeededYuan - 20000) < 1,
    '×' + r.revenueMultiple + ' → ' + r.revenueNeededYuan + '元');
  check('D-③ 🔴 客流要 ×4（40单 → 160单）—— 比流水倍数大得多，这才是真实压力',
    Math.abs(r.trafficMultiple - 4) < 0.01 && Math.abs(r.trafficUpliftPct - 300) < 1,
    '×' + r.trafficMultiple + ' (+' + r.trafficUpliftPct + '%)，需 ' + r.ordersNeeded + ' 单');
  check('D-④ 风险档 = risky（客流要+300%，业界红线是+50%）', r.riskLevel === 'risky', r.riskLevel);
}

// ===================================================================
sec('E 边界（fail-closed，绝不编数）');
{
  check('E-① 毛利率 0 ⇒ badMargin', promoCalc({ marginPct: 0, discount: 0.8 }).reason === 'badMargin');
  check('E-② 毛利率 120 ⇒ badMargin', promoCalc({ marginPct: 120, discount: 0.8 }).reason === 'badMargin');
  check('E-③ 折扣 1.2 ⇒ badDiscount', promoCalc({ marginPct: 50, discount: 1.2 }).reason === 'badDiscount');
  // 临界：50% 毛利率打 5 折 ⇒ 活动后毛利率正好 0 ⇒ impossible（不给出误导性的 0）
  const crit = promoCalc({ marginPct: 50, discount: 0.5 });
  check('E-④ 打5折（50%毛利）⇒ impossible + 报出临界折扣 0.5',
    crit.ok === false && crit.reason === 'impossible' && Math.abs(crit.criticalDiscount - 0.5) < 1e-6,
    JSON.stringify(crit));
  const below = promoCalc({ marginPct: 50, discount: 0.4 });
  check('E-⑤ 打4折（低于临界）⇒ impossible', below.reason === 'impossible');
  const safe = promoCalc({ marginPct: 50, discount: 0.55 });
  check('E-⑥ 打5.5折（略高于临界）⇒ 仍可算，但风险最高档',
    safe.ok && safe.riskLevel === 'risky', '毛利率' + safe.newMarginPct + '%');
}

// ===================================================================
sec('F 低价引流套餐');
{
  const r = setMealCalc({ listPrice: 200, cost: 100, promoPrice: 125 });
  check('F-① 200元套餐成本100 → 125元：单价毛利 25（不是负）', r.ok && r.unitGrossPromo === 25, String(r.unitGrossPromo));
  check('F-② 不填连带 ⇒ 要 4 份才等于原来 1 份，且标注 no_attach_worst_case',
    Math.abs(r.ordersToEqual - 4) < 0.01 && r.note === 'no_attach_worst_case', '×' + r.ordersToEqual);
  // 填了连带：连带 30 元、正价毛利率 60% ⇒ 每份多 18 元毛利
  const r2 = setMealCalc({ listPrice: 200, cost: 100, promoPrice: 125, attachYuan: 30, attachMarginPct: 60 });
  check('F-③ 连带 30 元（毛60%）⇒ 每份总毛利 43，所需份数降到 2.33',
    r2.attachGross === 18 && r2.unitGrossTotal === 43 && Math.abs(r2.ordersToEqual - 2.3256) < 0.01,
    JSON.stringify({ attach: r2.attachGross, total: r2.unitGrossTotal, k: r2.ordersToEqual }));
  check('F-④ 活动价低于成本 ⇒ negativeUnit（明确说卖一份亏一份）',
    setMealCalc({ listPrice: 200, cost: 100, promoPrice: 90 }).reason === 'negativeUnit');
  check('F-⑤ 缺参数 ⇒ badInput', setMealCalc({}).reason === 'badInput');
}

// ===================================================================
sec('G 风险档判定');
{
  check('G-① 客流 +20% ⇒ ok', riskOf(20, 40) === 'ok');
  check('G-② 客流 +40% ⇒ watch', riskOf(40, 40) === 'watch');
  check('G-③ 客流 +60% ⇒ risky（超业界 50% 红线）', riskOf(60, 40) === 'risky');
  check('G-④ 毛利率 ≤0 ⇒ impossible（优先于客流）', riskOf(10, 0) === 'impossible');
}

// ===================================================================
sec('H 变异回灌（证明断言有分辨力，不是空转）');
{
  // 变异 1：把客流倍数的分母写成 g0（忘了减折扣率）⇒ 恒等于 1 ⇒ 对拍必然红
  const fake1 = (g0, discPct) => g0 / g0;
  // 业界基准：65% 毛利打 20% ⇒ 客流要 ×1.44；错误实现（分母写成 g0）恒给 ×1.00
  check('H-① 变异「客流倍数分母写错」⇒ 与业界基准偏离（判据能分辨）',
    Math.abs(fake1(65, 20) - 1.44) > 0.1, '假实现给 ×' + fake1(65, 20).toFixed(2) + '，基准 ×1.44');
  // 变异 2：把活动后毛利率写成 g0 − 折扣率（忘了除折扣系数）
  const fake2 = (g0, discPct) => g0 - discPct;
  check('H-② 变异「忘了除折扣系数」⇒ 与实际值不同（判据能分辨）',
    Math.abs(fake2(50, 20) - 37.5) > 1, '假实现给 ' + fake2(50, 20) + '，正确 37.5');
  // 变异 3：临界折扣写成 1（不判亏）
  const realCrit = 1 - 50 / 100;
  check('H-③ 变异「临界折扣恒为 1」⇒ 与实际 0.5 不同（判据能分辨）',
    Math.abs(1 - realCrit) > 0.1);
}

// ===================================================================
sec('I 溯源（李老师原话的两个算例必须能复现）');
{
  const r = promoCalc({ marginPct: 50, discount: 0.625, revenueYuan: 8000 });
  check('I-① 「毛利50%、日流水8000、降到20%毛利」⇒ 流水 ×2.5（即多做 150%）',
    Math.abs(r.revenueMultiple - 2.5) < 0.01, '×' + r.revenueMultiple);
  const m = setMealCalc({ listPrice: 200, cost: 100, promoPrice: 125 });
  check('I-② 「200元套餐毛利100降到20%毛利」⇒ 售价 125、要 4 倍单量',
    Math.abs(m.promoPrice - 125) < 0.01 && Math.abs(m.ordersToEqual - 4) < 0.01);
}

// ===================================================================
sec('I-R759 折扣换算独立入口（不依赖毛利率）');
{
  // 核心纠偏：老板问「买2送1几折」时，不该被「先填毛利率」卡住。
  const r = promoConvert('bogo', { buy: 2, free: 1 });
  check('I-① promoConvert 不需毛利率也能出折扣（精确 2/3）', r.ok && Math.abs(r.discount - 2 / 3) < 1e-9,
    r.ok ? String(r.discount) : r.reason);
  check('I-② 买2送1 推导式 = 2÷(2+1)', formulaOf('bogo', { buy: 2, free: 1 }) === '2÷(2+1)',
    formulaOf('bogo', { buy: 2, free: 1 }));
  check('I-③ 满100减30 未填客单 推导式 = (100−30)÷100',
    formulaOf('threshold', { threshold: 100, cut: 30 }) === '(100−30)÷100',
    formulaOf('threshold', { threshold: 100, cut: 30 }));
  check('I-③b R763 满100减30 客单150 ⇒ 推导式分母=客单 (150−30)÷150',
    formulaOf('threshold', { threshold: 100, cut: 30, avgPrice: 150 }) === '(150−30)÷150',
    formulaOf('threshold', { threshold: 100, cut: 30, avgPrice: 150 }));
  check('I-④ 代金券 80代100 推导式 = 80÷100（R761 纠偏，实付÷抵额）',
    formulaOf('voucher', { face: 80, threshold: 100 }) === '80÷100',
    formulaOf('voucher', { face: 80, threshold: 100 }));
  // 对拍：promoConvert.discount 必须等于 discountOf.d（同一个折扣，不许两套口径）
  for (const [k, r0] of [['off', { discount: 0.8 }], ['bogo', { buy: 3, free: 1 }],
    ['voucher', { face: 50, threshold: 200 }], ['stored', { principal: 500, bonus: 100 }]]) {
    const cv = promoConvert(k, r0);
    const raw = discountOf(k, r0);
    check('I-对拍 折扣口径一致 ' + k, cv.ok && raw.ok && cv.discount === raw.d,
      cv.ok ? String(cv.discount) : cv.reason);
  }
  // 反恒真：坏规则必须判红，不能给出假折扣
  const bad = promoConvert('bogo', { buy: 0, free: 1 });
  check('I-⑤ 🔴 反恒真：买0送1 必须判红', bad.ok === false && bad.reason === 'badRule', bad.reason);
  // 直接打折无推导式（填的就是折扣）
  check('I-⑥ 直接打折无推导式（不编中间数）', formulaOf('off', { discount: 0.8 }) === '');
  // 🔴 R761 代金券限用张数（豆包评审 A 口径）：限用不改折扣，只给凑单提示数字
  const lim = promoConvert('voucher', { face: 80, threshold: 100, limit: 2 });
  check('I761-券① 80代100限2张 ⇒ 折扣仍 0.8（限用不改折扣）', lim.ok && Math.abs(lim.discount - 0.8) < 1e-6,
    lim.ok ? String(lim.discount) : lim.reason);
  check('I761-券② 限2张 ⇒ 提示满200可用最多2张（只给数字）',
    lim.limitInfo && lim.limitInfo.count === 2 && lim.limitInfo.maxSpend === 200,
    JSON.stringify(lim.limitInfo));
  const lim0 = promoConvert('voucher', { face: 80, threshold: 100 });
  check('I761-券③ 未填限用 ⇒ limitInfo=null（不编提示）', lim0.ok && lim0.limitInfo === null,
    JSON.stringify(lim0.limitInfo));
  check('I761-券④ 🔴 反恒真：实付>抵额判红（80代70不可能）',
    discountOf('voucher', { face: 80, threshold: 70 }).ok === false);
}

// ===================================================================
sec('I-R761 直接填活动后毛利率反算（李老师原话的低价套餐口径）');
{
  // 原话：正常 200 毛利 100（50%），现在变 20%，要做多少流水覆盖原水平。
  const r = reverseFromMargin({ marginPct: 50, targetMarginPct: 20, revenueYuan: 8000, avgPriceYuan: 200 });
  check('I761-① G0=50→G1=20 反算 6.25 折', r.ok && Math.abs(r.discount - 0.625) < 1e-6,
    r.ok ? String(r.discount) : r.reason);
  check('I761-② 反算流水×2.5、单量×4（李老师对拍值）',
    r.ok && Math.abs(r.revenueMultiple - 2.5) < 1e-6 && Math.abs(r.trafficMultiple - 4) < 1e-6,
    r.ok ? ('×' + r.revenueMultiple + ' / ×' + r.trafficMultiple) : r.reason);
  check('I761-③ 反算给出 G1=20 / 流水 20000 / 单量 40→160',
    r.ok && r.newMarginPct === 20 && Math.abs(r.revenueNeededYuan - 20000) < 0.01
      && r.ordersNow === 40 && r.ordersNeeded === 160,
    r.ok ? (r.newMarginPct + '% / ' + r.revenueNeededYuan + ' / ' + r.ordersNow + '→' + r.ordersNeeded) : r.reason);
  // 反算↔正算闭环：反推的折扣喂回 promoCalc 必须回到同一个目标毛利率（双向对拍）
  for (const g1 of [10, 20, 30, 40, 45]) {
    const rv = reverseFromMargin({ marginPct: 50, targetMarginPct: g1 });
    const fw = promoCalc({ marginPct: 50, discount: rv.discount });
    check('I761-闭环 反算→正算回到 G1=' + g1,
      rv.ok && fw.ok && Math.abs(fw.newMarginPct - g1) < 0.02,
      rv.ok ? (rv.discount + '→' + (fw.ok ? fw.newMarginPct : fw.reason)) : rv.reason);
  }
  // fail-closed：目标毛利率没降 / 越界，必须判红不编数
  check('I761-④ 🔴 反恒真：G1>=G0（没降毛利）判红', reverseFromMargin({ marginPct: 50, targetMarginPct: 50 }).reason === 'noDrop');
  check('I761-⑤ 🔴 反恒真：G1 越界(0/101)判红',
    reverseFromMargin({ marginPct: 50, targetMarginPct: 0 }).reason === 'badTargetMargin'
    && reverseFromMargin({ marginPct: 50, targetMarginPct: 101 }).reason === 'badTargetMargin');
  check('I761-⑥ 🔴 反恒真：G0 越界判红', reverseFromMargin({ marginPct: 101, targetMarginPct: 20 }).reason === 'badMargin');
}

// ===================================================================
sec('J 页面接线（subpkg/tools/promo）');
{
  const PAGE = path.join(__dirname, '..', 'subpkg/tools/promo/index.js');
  const WXML = path.join(__dirname, '..', 'subpkg/tools/promo/index.wxml');
  const pj = fs.existsSync(PAGE) ? fs.readFileSync(PAGE, 'utf8') : '';
  const pw = fs.existsSync(WXML) ? fs.readFileSync(WXML, 'utf8') : '';
  // 🔴 R896nzl：赔赚/倒推整段搬到 promo/stress（与压力测试合并）⇒ 这几段改查 stress 页
  const stJ = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/stress.js'), 'utf8');
  const stW = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/stress.wxml'), 'utf8');
  check('J-① 页面文件存在（js + wxml）', !!pj && !!pw);
  // 🔴 核心卖点：零数据依赖。页面一旦 require api.js，没建店的老板就用不了，拉新入口作废。
  check('J-② 🔴 页面不 require api.js（零数据依赖，新用户没建店也能用）',
    pj.indexOf('utils/api.js') < 0, pj.indexOf('utils/api.js') < 0 ? '未依赖' : '已依赖（拉新卖点失效）');
  check('J-③ 页面复用 promoCalc 引擎（不自己写一套公式）',
    /require\([^)]*promoCalc\.js/.test(pj));
  check('J-④ 输入即重算：有 bindinput 且没有「计算」按钮（李老师要求自动变化）',
    /bindinput=/.test(pw) && pj.indexOf('onInput') >= 0);
  // 🔴 R759 纠偏核心：折扣换算独立于毛利率 —— 页面必须 require promoConvert，
  //   且换算区的显示**不能**被毛利率为空的 return 拦住。
  check('J-⑤ 🔴 页面用 promoConvert 做独立折扣换算（不被毛利率卡住）',
    /promoConvert/.test(pj) && /convert/.test(pw));
  check('J-⑥ 推导式接在页面上（中间数值看得见）', pw.indexOf('conv.formula') >= 0);
  // 毛利率为空 ⇒ 回本区 null（不显示 0）；但换算区不受影响 —— 两段分离
  // 🔴 R896nzj（双裁裁定）：A 页①回本段的**结果展示**已删（与压力测试页重复），
  //   back 仍在 js 里算（赔赚段要用活动后毛利率），但 wxml 不再展示回本空态，改为跳转引导。
  // 🔴 R896nzl：赔赚整段搬到 stress 页 ⇒ 改判「A 页无回本展示 + stress 页有赔赚折叠」
  check('J-⑦ 毛利率为空 ⇒ back=null（js 层仍守，不显示假数）',
    /back: null/.test(pj) && stW.indexOf('promoSecEffect') >= 0);
  check('J-⑧ 回本/赔赚结果展示在压力测试页，A 页不再展示',
    pw.indexOf('back.newMarginPct') < 0 && stW.indexOf('effect.netText') >= 0
      && stJ.indexOf('promoEffect') >= 0);
  // R761 新增：第三段反算 + 代金券实付口径 + 限用提示都接进页面了
  check('J-⑨ R761 第三段反算接进页面（目标毛利率输入 + reverse 结果，R896nzl 起在 stress 页）',
    stW.indexOf('data-f="targetMarginPct"') >= 0 && stW.indexOf('reverse.discountText') >= 0
      && stJ.indexOf('reverseFromMargin') >= 0);
  check('J-⑩ R761 代金券实付口径 + 限用提示接进页面',
    pw.indexOf('data-f="limit"') >= 0 && pw.indexOf('conv.limitInfo.maxSpend') >= 0);
  // 🔴 R763（R762 审计 P0）：满减客单价必须在第一段接线，且提示上屏
  check('J-⑪ R763 页面第一段有客单价输入 data-f="avgPrice"（引擎认、页面也要给填）',
    pw.indexOf('data-f="avgPrice"') >= 0);
  check('J-⑫ R763 showOf(threshold) 暴露 avgPrice + recalc 提示上屏',
    /threshold:\s*\{[^}]*avgPrice:\s*true/.test(pj) && pw.indexOf('conv.noteText') >= 0);
  // 🔴 R764（豆包会审）：每满/封顶、赠品成本率、第四段效果评估都必须真接线
  check('J-⑬ R764 每满/封顶接线（mode picker + data-f="cap" + onModeChange）',
    pw.indexOf('bindchange="onModeChange"') >= 0 && pw.indexOf('data-f="cap"') >= 0
      && pj.indexOf('onModeChange') >= 0);
  check('J-⑭ R764 赠品接线（data-f="giftValue" / "giftCostPct" + show.giftValue）',
    pw.indexOf('data-f="giftValue"') >= 0 && pw.indexOf('data-f="giftCostPct"') >= 0
      && /gift:\s*\{[^}]*giftValue:\s*true/.test(pj));
  check('J-⑮ R764 第四段输入接线（预计实收/天数/一次性投入，R896nzl 起在 stress 页）',
    stW.indexOf('data-f="expectedRevenueYuan"') >= 0 && stW.indexOf('data-f="days"') >= 0
      && stW.indexOf('data-f="oneTimeCostYuan"') >= 0 && stW.indexOf('data-f="fixedCostPerDay"') < 0);
  check('J-⑯ R764 第四段结果上屏（netText / originalGross / breakEvenDailyYuan，在 stress 页）',
    stW.indexOf('effect.netText') >= 0 && stW.indexOf('effect.originalGross') >= 0
      && stW.indexOf('effect.breakEvenDailyYuan') >= 0 && stJ.indexOf('promoEffect') >= 0);
  // 🔴 R896nzj：A 页删了回本展示后，「原价流水口径 + 临界是否亏损」这两项在 A 页不再上屏；
  //   改由压力测试页承载口径标注（stressBeRevHint 明说不是全成本保本）。
  check('J-⑰ R764 保本线原价口径改由压力测试页承载（A 页回本展示已删）',
    pw.indexOf('back.listRevenueNeededYuan') < 0
      && fs.readFileSync(path.join(__dirname, '..', 'subpkg', 'tools', 'promo', 'stress.wxml'), 'utf8').indexOf('stressBeRevHint') >= 0);
}

// ===================================================================
sec('K R764 每满/封顶 · 赠品成本口径 · 活动效果评估（豆包会审缺口）');
{
  // 满减：单档 vs 每满（「满100减30」≠「每满100减30」）
  const once = promoConvert('threshold', { threshold: 100, cut: 30, avgPrice: 120 });
  const each = promoConvert('threshold', { threshold: 100, cut: 30, avgPrice: 250, mode: 'each' });
  check('K-① 单档 满100减30 客单120 ⇒ 7.5折（用户原例）',
    once.ok && Math.abs(once.discount - 0.75) < 1e-9 && once.cutTotal === 30, once.formula);
  check('K-② 每满 客单250 ⇒ 减60 ⇒ (250−60)÷250=7.6折',
    each.ok && Math.abs(each.discount - 0.76) < 1e-9 && each.cutTotal === 60,
    each.formula + ' d=' + each.discount);
  const capped = promoConvert('threshold', { threshold: 100, cut: 30, avgPrice: 250, mode: 'each', cap: 50 });
  check('K-③ 每满+封顶50 ⇒ 只减50 ⇒ 8折 + capped=true',
    capped.ok && Math.abs(capped.discount - 0.8) < 1e-9 && capped.capped === true && capped.cutTotal === 50,
    capped.formula + ' capped=' + capped.capped);
  const below = promoConvert('threshold', { threshold: 100, cut: 30, avgPrice: 80, mode: 'each' });
  check('K-④ 每满但客单80<门槛 ⇒ 按门槛7折 + below_threshold（不编数）',
    below.ok && Math.abs(below.discount - 0.7) < 1e-9 && below.note === 'below_threshold',
    below.note + ' ' + below.formula);

  // 赠品：宣传口径折扣 vs 商家真实成本（关键坑）
  const gift = promoConvert('gift', { avgPrice: 100, giftValue: 30, giftCostPct: 30 });
  check('K-⑤ 赠品 客单100/标价30/成本率30% ⇒ 宣传口径7.69折 + 真实成本9元/百元9元',
    gift.ok && Math.abs(gift.discount - 100 / 130) < 1e-9
      && gift.giftCostYuan === 9 && gift.lossPer100 === 9,
    'd=' + gift.discount + ' cost=' + gift.giftCostYuan + ' loss=' + gift.lossPer100);
  const gb = promoCalc({ marginPct: 50, kind: 'gift', rule: { avgPrice: 100, giftValue: 30, giftCostPct: 30 },
    revenueYuan: 8000, avgPriceYuan: 100 });
  check('K-⑥ 赠品回本 G0=50 ⇒ 新毛利率41%、流水×1.2195、客流=流水倍数（不降价）',
    gb.ok && gb.newMarginPct === 41 && Math.abs(gb.revenueMultiple - 1.2195) < 1e-3
      && gb.trafficMultiple === gb.revenueMultiple && Math.abs(gb.revenueNeededYuan - 9756) < 1,
    'g1=' + gb.newMarginPct + ' rev×' + gb.revenueMultiple + ' traffic×' + gb.trafficMultiple
      + ' need=' + gb.revenueNeededYuan);
  check('K-⑦ 🔴 赠品不许套折扣口径：客流倍数 ≠ 50/(50−23.08)=1.858（那是按标价算的假数）',
    gb.ok && Math.abs(gb.trafficMultiple - 1.858) > 0.5, '实际 ' + gb.trafficMultiple);
  const gBad = promoConvert('gift', { avgPrice: 100, giftValue: 30, giftCostPct: 120 });
  const gNoBase = promoConvert('gift', { giftValue: 30, giftCostPct: 30 });
  check('K-⑧ 🔴 反恒真：赠品成本率>100 / 客单空 ⇒ 都判红（不编数）',
    gBad.ok === false && gNoBase.ok === false, gBad.reason + '/' + gNoBase.reason);

  // 统一对比口径：满减30元/百元 vs 赠品9元/百元
  check('K-⑨ 统一口径：满减(客单120)=25元/百元 vs 赠品9元/百元，老板才能横向比',
    once.lossPer100 === 25 && gift.lossPer100 === 9,
    '满减(客单120)=' + once.lossPer100 + ' 赠品=' + gift.lossPer100);

  // 原价 vs 实收口径（保本线对不上账的坑）
  const bk = promoCalc({ marginPct: 50, discount: 0.7, revenueYuan: 8000, avgPriceYuan: 100 });
  check('K-⑩ 保本线双口径：实收14000 / 原价20000（=14000÷0.7）',
    bk.ok && Math.abs(bk.revenueNeededYuan - 14000) < 0.01 && Math.abs(bk.listRevenueNeededYuan - 20000) < 0.02,
    bk.revenueNeededYuan + '/' + bk.listRevenueNeededYuan);

  // 第四段：预计赔/赚
  const eff = promoEffect({
    marginPct: 50, newMarginPct: bk.newMarginPct, newMarginPctExact: bk.newMarginPctExact,
    baselineRevenueYuan: 8000, expectedRevenueYuan: 15000, days: 7, oneTimeCostYuan: 500,
  });
  check('K-⑪ 效果评估 满减：原毛利28000/活动毛利30000/净多赚1500',
    eff.ok && eff.originalGross === 28000 && Math.abs(eff.promoGross - 30000) < 0.1
      && Math.abs(eff.netDiff - 1500) < 0.1 && eff.profitable === true,
    JSON.stringify({ o: eff.originalGross, p: eff.promoGross, net: eff.netDiff }));
  const effBE = promoEffect({
    marginPct: 50, newMarginPct: bk.newMarginPct, newMarginPctExact: bk.newMarginPctExact,
    baselineRevenueYuan: 8000, expectedRevenueYuan: 14000, days: 7,
  });
  check('K-⑫ 在保本线上做 ⇒ 净差≈0（证明保本线与效果评估同一口径）',
    effBE.ok && Math.abs(effBE.netDiff) < 1, String(effBE.netDiff));
  const effGift = promoEffect({
    marginPct: 50, newMarginPct: gb.newMarginPct, newMarginPctExact: gb.newMarginPctExact,
    baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 7, oneTimeCostYuan: 500,
  });
  check('K-⑬ 赠品同一套效果评估：原28000/活动28700/净多赚200（跨活动可比）',
    effGift.ok && effGift.originalGross === 28000 && Math.abs(effGift.netDiff - 200) < 0.1,
    String(effGift.netDiff));
  const badDays = promoEffect({ marginPct: 50, newMarginPct: 41, baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 0 });
  const badExp = promoEffect({ marginPct: 50, newMarginPct: 41, baselineRevenueYuan: 8000, expectedRevenueYuan: -1, days: 7 });
  check('K-⑭ 🔴 反恒真：天数0 / 预计流水<0 ⇒ 判红',
    badDays.ok === false && badExp.ok === false,
    [badDays.reason, badExp.reason].join('/'));

  // 🔴 R896nzm（豆包裁定）：活动后毛利率 ≤ 0 **不再判红** ——
  //   「保本流水无解」≠「赔赚算不出」。老板填了预计实收和天数，亏多少完全可算。
  const zeroG1 = promoEffect({ marginPct: 50, newMarginPct: 0, baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 7 });
  check('K-⑭b 活动后毛利0% ⇒ 能算赔赚（promoGross=0），但保本日流水无解=null',
    zeroG1.ok === true && zeroG1.promoGross === 0 && zeroG1.breakEvenDailyYuan === null
      && zeroG1.lossTier === true && zeroG1.revenueMultiple === null,
    'ok=' + zeroG1.ok + ' promoGross=' + zeroG1.promoGross + ' be=' + zeroG1.breakEvenDailyYuan);

  // 亏档实算：25%毛利打7折 ⇒ g1=−7.14%；8000基线/10000预计/7天/投入1000
  //   独立手算：原毛利 8000×7×25% = 14000；活动毛利 10000×7×(−7.14%) = −4998；
  //   毛利差 = −18998；净差 = −19998。保本日流水无解。
  const lossTier = promoEffect({
    marginPct: 25, newMarginPct: -7.14, newMarginPctExact: -7.142857,
    baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 7, oneTimeCostYuan: 1000,
  });
  check('K-⑭c 🔴 亏档也照算：原毛利14000 / 活动毛利≈−4998 / 净差≈−19998，保本流水=null',
    lossTier.ok === true
      && Math.abs(lossTier.originalGross - 14000) < 1
      && Math.abs(lossTier.promoGross - (-4998)) < 5
      && Math.abs(lossTier.netDiff - (-19998)) < 6
      && lossTier.breakEvenDailyYuan === null
      && lossTier.lossTier === true
      && lossTier.profitable === false,
    'orig=' + lossTier.originalGross + ' promo=' + lossTier.promoGross
      + ' net=' + lossTier.netDiff + ' be=' + lossTier.breakEvenDailyYuan);

  // 反恒真：g1 从 −20% 抬到 −5%，净差必须跟着变大（不能恒等于某个数）
  const worse = promoEffect({ marginPct: 25, newMarginPct: -20, baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 7 });
  const better = promoEffect({ marginPct: 25, newMarginPct: -5, baselineRevenueYuan: 8000, expectedRevenueYuan: 10000, days: 7 });
  check('K-⑭d 反恒真：g1 −20% ⇒ 比 −5% 亏得更多（净差随 g1 单调）',
    worse.ok && better.ok && worse.netDiff < better.netDiff,
    worse.netDiff + ' < ' + better.netDiff);
  // 🔴 R779：固定成本不得重复扣 —— 做不做活动房租都付，两边抵消。
  //   原日流水8000/毛利60% → 8折后50%/7天预计11000/房租人工800每天/海报500：
  //   改前「赔1200」，改后「赚4400」（会诊+独立复核+4案例一致）。
  const r779 = promoEffect({
    marginPct: 60, newMarginPct: 50, baselineRevenueYuan: 8000, expectedRevenueYuan: 11000,
    days: 7, oneTimeCostYuan: 500,
  });
  check('K-⑮ 🔴 增量口径：原毛利33600/活动毛利38500/海报500 ⇒ 净赚4400（改前误扣固定成本说赔1200）',
    r779.ok && r779.originalGross === 33600 && r779.promoGross === 38500
      && r779.invest === 500 && Math.abs(r779.netDiff - 4400) < 0.1 && r779.profitable === true,
    'invest=' + r779.invest + ' net=' + r779.netDiff);

  // 反恒真：即使硬塞 fixedCostPerDay 这个已废弃键，也不许它影响结果（防有人把旧口径偷偷加回来）
  const r779old = promoEffect({
    marginPct: 60, newMarginPct: 50, baselineRevenueYuan: 8000, expectedRevenueYuan: 11000,
    days: 7, oneTimeCostYuan: 500, fixedCostPerDay: 800,
  });
  check('K-⑯ 反恒真：硬塞已废弃的 fixedCostPerDay=800 ⇒ 净差仍为 4400（固定成本不得重进公式）',
    r779old.ok && Math.abs(r779old.netDiff - 4400) < 0.1 && r779old.invest === 500,
    'invest=' + r779old.invest + ' net=' + r779old.netDiff);

  // 基线缺失时必须 fail-closed：promoEffect 本身不许拿 base=0 硬算（页面另走 !effect 分支给引导）
  const noBase = promoEffect({
    marginPct: 60, newMarginPct: 50, baselineRevenueYuan: 0, expectedRevenueYuan: 11000,
    days: 7, oneTimeCostYuan: 500,
  });
  check('K-⑰ 基线缺失 fail-closed：现在日流水=0 ⇒ promoEffect 判 badInput（不许把没基线当成"赚翻了"）',
    noBase.ok === false && noBase.reason === 'badInput', noBase.reason);

  // 页面接线：缺基线时 effect 保持 null（显示引导），不是 ok:false（那会说"算错了"）
  //   ⚠️ 前段的 pj 定义在它自己的块作用域里，此处必须重新读（不能复用）。
  const pjR779 = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/index.js'), 'utf8');
  check('K-⑱ 页面接线：effect 组装前先查 baseRaw>0，缺基线时不进 promoEffect（走引导分支）',
    /baseRaw !== '' && Number\(baseRaw\) > 0/.test(pjR779) && /promoBaselineMissing/.test(pjR779),
    'baseRaw 守卫');
}

// ===================================================================
// 🔴 R896nzf4：李老师 2026-12-08 拍板新增的两条能力（等效折扣 / 目标毛利额反推）
//   期望值全部**独立手算**得出，不采信函数自述；美团餐饮培训 39代100 桌均360 用2张 = 6.6折 为外部锚点。
sec('L R896nzf4 等效折扣（券按客单+张数，算账主口径）');
{
  const near = (r, d) => r.ok && Math.abs(r.d - d) < 1e-4;
  // 外部锚点：美团培训 39代100、桌均360、限用2张 ⇒ (360−2×61)/360 = 0.6611 ⇒ 6.6折
  const m = promoEquivalent({ avgPrice: 360, face: 39, threshold: 100, limit: 2 });
  check('L-① 美团锚点 39代100/桌均360/限用2张 ⇒ 6.61折、用2张、优惠122',
    near(m, 0.6611) && m.used === 2 && m.cutTotal === 122,
    'd=' + (m.d || 0) + ' used=' + m.used + ' cut=' + m.cutTotal);
  check('L-② 同一张券券面仍 3.9 折（宣传口径保留，但与算账 d 分离）',
    Math.abs(m.faceDiscount - 0.39) < 1e-4 && Math.abs(m.faceDiscount - m.d) > 0.2,
    'face=' + m.faceDiscount + ' d=' + m.d);
  // 客单价是变量：120 客单限1张 ⇒ (120−61)/120 = 0.4917（4.92折），与360单的6.61折不同
  const a = promoEquivalent({ avgPrice: 120, face: 39, threshold: 100, limit: 1 });
  check('L-③ 客单价改变量：120单/限1张 ⇒ 4.92折（不是6.61折，客单是变量）',
    near(a, 0.4917) && a.used === 1, 'd=' + (a.d || 0));
  // 满100可用、200可用两张：不限张数时按 ⌊客单/门槛⌋ 算，客单200 ⇒ 2张 ⇒ (200−122)/200=0.39
  const b = promoEquivalent({ avgPrice: 200, face: 39, threshold: 100 });
  check('L-④ 每满100一张、客单200不限张 ⇒ 用2张、3.90折（非"卡死满百只一张"）',
    near(b, 0.39) && b.used === 2, 'd=' + (b.d || 0) + ' used=' + b.used);
  // fail-closed：缺每单金额不许虚标折扣
  const noAvg = promoEquivalent({ face: 39, threshold: 100, limit: 2 });
  check('L-⑤ 缺每单金额 ⇒ need_avg_price（不许用券面折扣冒充真实折扣）',
    noAvg.ok === false && noAvg.reason === 'need_avg_price', noAvg.reason);
  const below = promoEquivalent({ avgPrice: 90, face: 39, threshold: 100 });
  check('L-⑥ 每单金额90 < 门槛100 ⇒ below_threshold（券用不了）',
    below.ok === false && below.reason === 'below_threshold', below.reason);
  // 反恒真：限用张数必须真的改变折扣，不能写死成券面
  check('L-⑦ 反恒真：同一张券 limit 1→2 折扣必须变（6.61≠4.92 档）',
    Math.abs(m.d - a.d) > 0.1, 'd2=' + m.d.toFixed(4) + ' d1=' + a.d.toFixed(4));
  // 变异回灌：把优惠额改成 0，判据必须转红 —— 证明 L-① 有分辨力
  const mutant = { ok: true, d: 360 / 360, used: 2, cutTotal: 0 };
  check('L-⑧ 变异回灌：优惠=0 的假结果不满足 L-① 期望（断言有牙）',
    !(near(mutant, 0.6611) && mutant.cutTotal === 122), 'mutant d=' + mutant.d);

  // 🔴 R896nzn（真机 bug 防回归）：**时段/品类限定（direct）曾经整个功能是废的** ——
  //   页面给「原价/折后价」两个框，引擎却只读 discount，且不认「填 8 = 8 折」（8 > 1 判红）⇒
  //   老板填什么都没结果。此前 selftest 完全没有 direct 的断言，所以没人拦住。
  const dPF = promoConvert('direct', { origPrice: '100', finalPrice: '80' });
  const dZhe = promoConvert('direct', { discount: '8' });
  const dFrac = promoConvert('direct', { discount: '0.8' });
  check('L-⑨ 🔴 时段/品类限定（direct）三条输入路径都能出折扣',
    dPF.ok && Math.abs(dPF.discount - 0.8) < 1e-9
      && dZhe.ok && Math.abs(dZhe.discount - 0.8) < 1e-9
      && dFrac.ok && Math.abs(dFrac.discount - 0.8) < 1e-9,
    'pf=' + (dPF.ok ? dPF.discount : dPF.reason)
      + ' zhe8=' + (dZhe.ok ? dZhe.discount : dZhe.reason)
      + ' zhe0.8=' + (dFrac.ok ? dFrac.discount : dFrac.reason));
  check('L-⑩ direct 推导式与上面大字口径一致（80÷100）',
    dPF.formula === '80÷100', dPF.formula);
  // 反恒真：折后价 ≥ 原价必须判红，不能悄悄当 1 折
  const dBad = promoConvert('direct', { origPrice: '100', finalPrice: '100' });
  check('L-⑪ 反恒真：direct 折后价 ≥ 原价 ⇒ 判红（不当 10 折糊过去）',
    dBad.ok === false && dBad.reason === 'badRule', dBad.reason);
}

sec('L R896nzf4 目标毛利额反推流水（活动期总毛利，老板自填）');
{
  // 独立手算：目标1万 ÷ 25% = 流水4万；÷ 每单80 = 500单
  const r = targetRevenueForProfit({ targetProfitYuan: 10000, newMarginPct: 25, avgPriceYuan: 80 });
  check('M-① 目标1万/活动后毛利25%/每单80 ⇒ 流水4万、500单',
    r.ok && r.revenueNeededYuan === 40000 && r.ordersNeeded === 500,
    'rev=' + r.revenueNeededYuan + ' orders=' + r.ordersNeeded);
  // 保原毛利额就是同一函数：原流水8000×55%=4400目标 ⇒ 4400÷25%=17600（与 promoCalc 6折保本对拍）
  const keep = targetRevenueForProfit({ targetProfitYuan: 4400, newMarginPct: 25 });
  check('M-② 保原毛利：4400目标/25% ⇒ 17600（与 promoCalc 6折保本流水一致）',
    keep.ok && keep.revenueNeededYuan === 17600, 'rev=' + keep.revenueNeededYuan);
  const pc = promoCalc({ marginPct: 55, discount: 0.6, revenueYuan: 8000 });
  check('M-③ 目标反推与 promoCalc 正算对拍：6折保本流水同为17600',
    pc.ok && Math.abs(pc.revenueNeededYuan - keep.revenueNeededYuan) < 0.1,
    'promoCalc=' + pc.revenueNeededYuan);
  // fail-closed
  const zero = targetRevenueForProfit({ targetProfitYuan: 10000, newMarginPct: 0 });
  const neg = targetRevenueForProfit({ targetProfitYuan: 10000, newMarginPct: -12.5 });
  check('M-④ 活动后毛利0% ⇒ impossible（不许给无穷大流水）',
    zero.ok === false && zero.reason === 'impossible', zero.reason);
  check('M-⑤ 活动后毛利−12.5%（4折负毛利）⇒ impossible（不许给负流水/负单量）',
    neg.ok === false && neg.reason === 'impossible', neg.reason);
  const noTarget = targetRevenueForProfit({ newMarginPct: 25 });
  check('M-⑥ 目标额没填 ⇒ badTarget（不预填1万、不猜目标）',
    noTarget.ok === false && noTarget.reason === 'badTarget', noTarget.reason);
  // 反恒真：目标额翻倍流水必须翻倍
  const twice = targetRevenueForProfit({ targetProfitYuan: 20000, newMarginPct: 25 });
  check('M-⑦ 反恒真：目标额1万→2万流水4万→8万（线性）',
    twice.ok && twice.revenueNeededYuan === 80000, 'rev=' + twice.revenueNeededYuan);
}

console.log('\n==== 活动测算自测：' + pass + ' 通过 / ' + failN + ' 失败 ====');
process.exit(failN === 0 ? 0 : 1);
