// cloudfunctions/calcSandbox/selftest.js —— M2 开店测算自测（S4 锚点）· v2
// 运行： node cloudfunctions/calcSandbox/selftest.js
// 判据：金额一律「分」整数 ===（无 ±0.01 容差），并做 ±1 分变异回验（判据有鉴别力）。
//
// v2（2026-09-23）：契约由「4 金额 + 3 变效率」改为结构化清单 ⇒ 本自测同步重写。
//   ⚠️ 标准工况**可手算**，任何人拿计算器都能复现（这是 S4 锚点的意义）。
const { calcSandbox, calcSandboxReverse } = require('./service');
const { validateInput } = require('./validate');   // round114：入参契约此前零自测覆盖
const { indicatorRef } = require('./common');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}
function assertFen(actual, expected) { return Number.isInteger(actual) && actual === expected; }
function backcheckFen(name, actual, expected) {
  const discrim = !assertFen(actual, expected + 1) && !assertFen(actual, expected - 1);
  if (discrim) pass++; else failN++;
  console.log(`🔍 [变异回验] ${name}：期望±1分均判红，±1 分鉴别力 = ${discrim ? '✅' : '❌'}`);
  return discrim;
}

// ============ 标准工况（正餐 · 二三线）============
// 建店投入：装修 360,000 元 / 3 年 → 10,000 元/月；加盟 180,000 元 / 3 年 → 5,000 元/月；
//          设备 120,000 元 / 5 年 → 2,000 元/月 ⇒ 合计投入 660,000 元，月摊销 17,000 元
// 每月固定：房租 12,000 + 人工 7,000 + 管理 2,000 = 21,000 元
// ⇒ 固定成本合计 = 21,000 + 17,000 = 38,000 元
// 菜品毛利率 65% ⇒ 食材成本率 35%；外卖佣金 15% ⇒ 综合变动成本率 50%，边际贡献率 0.5
// ⇒ 保本月营业额 = 38,000 ÷ 0.5 = 76,000 元；目标利润 15,000 元 ⇒ 目标月营收 = 106,000 元
const base = {
  cityTier: 'tier23', bizType: 'dining',
  buildItems: [
    { key: 'decor', fen: 36000000, years: 3 },
    { key: 'franchise', fen: 18000000, years: 3 },
    { key: 'equip', fen: 12000000, years: 5 },
  ],
  fixedItems: [
    { key: 'rent', fen: 1200000 },
    { key: 'labor', fen: 700000 },
    { key: 'manage', fen: 200000 },
  ],
  varItems: [{ key: 'takeawayComm', pct: 15 }],
  grossMarginPct: 65,
  targetProfitFen: 1500000,
};
const r = calcSandbox(base);

console.log('===== A 投入与固定成本 =====');
check('A1 建店总投入 = 660,000（66000000分）', r.build_total_fen === 66000000, `=${r.build_total_fen}分`);
check('A2 月摊销 = 17,000（1700000分）', r.build_amort_monthly_fen === 1700000, `=${r.build_amort_monthly_fen}分`);
check('A3 不含摊销固定 = 21,000（2100000分）', r.fixed_ex_amort_fen === 2100000, `=${r.fixed_ex_amort_fen}分`);
check('A4 固定成本合计 = 38,000（3800000分）', r.fixed_total_fen === 3800000, `=${r.fixed_total_fen}分`);
backcheckFen('固定成本合计', r.fixed_total_fen, 3800000);

console.log('\n===== B 变动成本率与边际贡献 =====');
check('B1 食材成本率 = 100 − 65 = 35%', r.food_cost_pct === 35, `=${r.food_cost_pct}%`);
check('B2 挂钩费率合计 = 15%', r.platform_pct === 15, `=${r.platform_pct}%`);
check('B3 综合变动成本率 = 35 + 15 = 50%', r.composite_var_rate_pct === 50, `=${r.composite_var_rate_pct}%`);
check('B4 边际贡献率 = 0.5', r.margin_rate_ratio === 0.5, `=${r.margin_rate_ratio}`);
check('B5 红警 = false', r.red_alert === false);

console.log('\n===== C 四个核心结果 =====');
check('C1 🏆 保本月营业额 = 76,000（7600000分）', r.break_even_monthly_fen === 7600000, `=${r.break_even_monthly_fen}分`);
backcheckFen('保本月营业额', r.break_even_monthly_fen, 7600000);
check('C2 🏆 保本日均 = 2,533.33（253333分）', r.break_even_daily_fen === 253333, `=${r.break_even_daily_fen}分`);
backcheckFen('保本日均', r.break_even_daily_fen, 253333);
check('C3 🏆 目标利润月营收 = 106,000（10600000分）', r.target_monthly_fen === 10600000, `=${r.target_monthly_fen}分`);
backcheckFen('目标利润月营收', r.target_monthly_fen, 10600000);
check('C4 目标利润日均 = 3,533.33（353333分）', r.target_daily_fen === 353333, `=${r.target_daily_fen}分`);
check('C5 回本周期 = 660,000 ÷ 15,000 = 44 月', r.payback_months === 44, `=${r.payback_months}月`);

console.log('\n===== D 餐饮指标对照（分母=保本营业额 76,000）=====');
const ib = r.indicators_at_breakeven;
// 🔴 R944-2b：新增 promo（推广/广告费占比）⇒ 指标 6→7 条
check('D1 指标条数 = 7（毛利率/房租/人工/能耗/管理/平台/推广）', ib.length === 7, `=${ib.length}`);
const pick = (k) => ib.filter((x) => x.key === k)[0] || {};
const irent = pick('rent'), ilabor = pick('labor'), igm = pick('grossMargin'), imkt = pick('mkt'), ienergy = pick('energy');
check('D2 房租占比 = 12,000 ÷ 76,000 = 15.8%', irent.pct === 15.8, `=${irent.pct}%`);
// A16（2026-11-05）：dining.rent 由 [8,15] 校准为 [9,15]（lo 抬到合理下限 9）
// 🔴 R952：dining.rent 9–12；15.8% 超带上限 25% 外 ⇒ bad
check('D3 房租参考带（正餐·二三线）= 9%~12%', irent.lo === 9 && irent.hi === 12, `=${irent.lo}%~${irent.hi}%`);
check('D4 房租 15.8% 超带上限 12% 的 25% 以上 ⇒ level=bad', irent.level === 'bad', `=${irent.level}`);
check('D5 房租命中 M1.6 警戒线 15%（15.8 > 15）', irent.redline === 15 && irent.redlineHit === true, `警戒线=${irent.redline} 命中=${irent.redlineHit}`);
check('D6 人工占比 = 9.2%（7,000 ÷ 76,000）', ilabor.pct === 9.2, `=${ilabor.pct}%`);
check('D7 人工低于参考带下限 ⇒ level=good', ilabor.level === 'good', `=${ilabor.level}`);
check('D8 人工 9.2% 未命中警戒线 25%（R952）', ilabor.redlineHit === false && ilabor.redline === 25, `警戒线=${ilabor.redline} 命中=${ilabor.redlineHit}`);
check('D9 菜品毛利率 = 65%（**用户直填值直接对照** —— round111 起不再换算成成本率）', igm.pct === 65, `=${igm.pct}%`);
// ⚠️ R947 后正餐毛利率带是 [50,62]：65% **高于带上限** ⇒ good（gain 方向越高越好）。
check('D10 毛利率 65% 高于正餐带 50~62 ⇒ level=good（R947 样本校准后带值）', igm.level === 'good', `=${igm.level}`);
// 🔴 R952：毛利率退出硬判定 ⇒ 无警戒线（redline=null），不再命中
check('D11 毛利率已无硬警戒线（redline=null / 不命中）', igm.redline === null && igm.redlineHit === false, `警戒线=${igm.redline} 命中=${igm.redlineHit}`);
check('D12 平台费率 = 15% 超参考带上限 10% ⇒ level=bad', imkt.pct === 15 && imkt.level === 'bad', `=${imkt.pct}% / ${imkt.level}`);
check('D13 未填的能耗项占比 = null（未填 ≠ 0 元，前端渲染「—」而不编造 0%）', ienergy.pct === null, `=${ienergy.pct}`);
// ---- round111 新增：口径统一到毛利率 + [D5] 行业校准（钉死，防被"优化"回去）----
check('D14 🔴 方向分区：毛利率 45%（正餐带 50~62）⇒ warn，**不是 good**（R947 带值 50~62）',
  indicatorRef.levelOf(45, 50, 62, 'gain') === 'warn' && indicatorRef.levelOf(62, 50, 62, 'gain') === 'good',
  `45⇒${indicatorRef.levelOf(45, 50, 62, 'gain')} / 62⇒${indicatorRef.levelOf(62, 50, 62, 'gain')}`);
// ---- round113（2026-09-24）：labor 四业态带按 [D4] 警戒线重定（hi=警戒 / lo=floor(警戒×0.8)）----
// ⚠️ 本条**替换**了 round111 的 D15（原钉 hotpot [18,24]）—— 那组值自身有真错：lo(18) 恰等于警戒线(18)，
//    零余量，"优秀线 == 警戒线"语义不成立；且 dining/cafe 的 lo 更是**高于**警戒线。见 indicatorRef 注。
check('D15 🔴 人工带上沿统一 22（快餐16~22 / 正餐17~22 / 火锅15~22 / 茶饮15~22 / 通用15~22 · R952）',
  JSON.stringify(indicatorRef.BANDS.fastfood.labor) === '[16,22]'
  && JSON.stringify(indicatorRef.BANDS.dining.labor) === '[17,22]'
  && JSON.stringify(indicatorRef.BANDS.hotpot.labor) === '[15,22]'
  && JSON.stringify(indicatorRef.BANDS.cafe.labor) === '[15,22]'
  && JSON.stringify(indicatorRef.BANDS.other.labor) === '[15,22]',
  Object.keys(indicatorRef.BANDS).map((b) => b + ':' + indicatorRef.BANDS[b].labor.join('~')).join(' '));
check('D17 🔴 labor 的 lo ≤ 本仓警戒线 20%（否则"优秀"与"命中警戒"会同时成立）',
  Object.keys(indicatorRef.BANDS).every((b) => indicatorRef.BANDS[b].labor[0] <= indicatorRef.REDLINE.labor),
  Object.keys(indicatorRef.BANDS).map((b) => b + ':lo' + indicatorRef.BANDS[b].labor[0]).join(' '));
// 🔴 R947：勇哥样本校准（B 类毛利率中位 50% / A 类计划中位 55%）⇒ 带值整体下移
check('四业态毛利率带（快餐50~62 / 正餐50~62 / 火锅50~60 / 茶饮55~66 / 通用50~62 · R952）',
  JSON.stringify(indicatorRef.BANDS.fastfood.grossMargin) === '[50,62]'
  && JSON.stringify(indicatorRef.BANDS.dining.grossMargin) === '[50,62]'
  && JSON.stringify(indicatorRef.BANDS.hotpot.grossMargin) === '[50,60]'
  && JSON.stringify(indicatorRef.BANDS.cafe.grossMargin) === '[55,66]'
  && JSON.stringify(indicatorRef.BANDS.other.grossMargin) === '[50,62]',
  Object.keys(indicatorRef.BANDS).map((b) => b + ':' + indicatorRef.BANDS[b].grossMargin.join('~')).join(' '));

console.log('\n===== E 城市层级只调「有据可依」的项 =====');
const g = (biz, ind, city) => indicatorRef.bandOf(biz, ind, city);
check('E1 正餐·一线 房租带 = 10.8%~14.4%（[9,12]×1.2 · R952）', g('dining', 'rent', 'tier1').lo === 10.8 && g('dining', 'rent', 'tier1').hi === 14.4, JSON.stringify(g('dining', 'rent', 'tier1')));
check('E2 正餐·县城 房租带 = 6.8%~9%（[9,12]×0.75 · R952）', g('dining', 'rent', 'county').lo === 6.8 && g('dining', 'rent', 'county').hi === 9, JSON.stringify(g('dining', 'rent', 'county')));
check('E3 正餐·一线 人工带 = 19.6%~25.3%（[17,22]×1.15 · 17×1.15 的浮点边界由 check_indicator_ref C-④ 钉死）', g('dining', 'labor', 'tier1').lo === 19.6 && g('dining', 'labor', 'tier1').hi === 25.3, JSON.stringify(g('dining', 'labor', 'tier1')));
check('E4 毛利率带**不随城市变**（一线采购贵但售价同步高）', g('dining', 'grossMargin', 'tier1').hi === g('dining', 'grossMargin', 'county').hi && g('dining', 'grossMargin', 'tier1').hi === 62, `一线 ${g('dining', 'grossMargin', 'tier1').hi} / 县城 ${g('dining', 'grossMargin', 'county').hi}`);

console.log('\n===== F 红警与边界（不编造数据）=====');
const red = calcSandbox({ ...base, grossMarginPct: 10, varItems: [{ key: 'takeawayComm', pct: 95 }] });
check('F1 综合变动率 90+95=185% ⇒ red_alert=true', red.red_alert === true, `=${red.composite_var_rate_pct}%`);
check('F2 红警下保本月营业额 = null', red.break_even_monthly_fen === null);
check('F3 红警下目标月营收 = null', red.target_monthly_fen === null);
check('F4 红警下指标对照 = 空数组（不基于无效分母编造）', red.indicators_at_breakeven.length === 0);
const noProfit = calcSandbox({ ...base, targetProfitFen: 0 });
check('F5 目标利润 = 0 ⇒ 回本周期 = null（不做除零编造）', noProfit.payback_months === null, `=${noProfit.payback_months}`);
check('F6 目标利润 = 0 ⇒ 目标月营收 = 保本月营收', noProfit.target_monthly_fen === noProfit.break_even_monthly_fen, `${noProfit.target_monthly_fen} / ${noProfit.break_even_monthly_fen}`);
const noBuild = calcSandbox({ ...base, buildItems: [] });
check('F7 无建店投入 ⇒ 月摊销 = 0、固定合计 = 21,000', noBuild.build_amort_monthly_fen === 0 && noBuild.fixed_total_fen === 2100000, `${noBuild.build_amort_monthly_fen} / ${noBuild.fixed_total_fen}`);
check('F8 空入参不崩且全零', (() => { const z = calcSandbox({}); return z.fixed_total_fen === 0 && z.build_total_fen === 0; })());

console.log('\n===== G 参考带预览 bands_preview（round113：填表页"行业参考"的数据源）=====');
check('G1 标准工况返回 7 项参考带（与用户填了什么无关）', r.bands_preview.length === 7, `=${r.bands_preview.length} 项`);
const pv = {};
r.bands_preview.forEach((x) => { pv[x.key] = x; });
check('G2 预览带 ≡ indicators 的带（同一 bandOf 单源，不允许两套数）',
  pv.rent.lo === irent.lo && pv.rent.hi === irent.hi
  && pv.labor.lo === ilabor.lo && pv.labor.hi === ilabor.hi,
  `rent ${pv.rent.lo}~${pv.rent.hi} / labor ${pv.labor.lo}~${pv.labor.hi}`);
check('G3 预览带含方向（grossMargin=gain / 其余 cost）—— 前端据此选"偏高/偏低"文案表',
  pv.grossMargin.dir === 'gain' && pv.rent.dir === 'cost' && pv.labor.dir === 'cost',
  `gm=${pv.grossMargin.dir} rent=${pv.rent.dir} labor=${pv.labor.dir}`);
check('G4 预览带带出警戒线（房租 15 / 人工 25；毛利率已无硬红线=null · R952）',
  pv.rent.redline === 15 && pv.labor.redline === 25 && pv.grossMargin.redline === null,
  `rent=${pv.rent.redline} labor=${pv.labor.redline} gm=${pv.grossMargin.redline}`);
check('G5 🔴 红警时预览带仍在（红警=算不出保本点，不等于"没有行业参考"）',
  !!red.bands_preview && red.bands_preview.length === 7,
  red.bands_preview ? `${red.bands_preview.length} 项` : 'null（缺失 ⚠️）');
check('G6 空入参也给默认业态（dining）的参考带，不崩',
  (() => { const z = calcSandbox({}); return Array.isArray(z.bands_preview) && z.bands_preview.length === 7; })());

console.log('\n===== H 参考金额反算（round114 · 预计月营业额锚点）=====');
// 正餐 · 二三线 · 预计月营业额 100,000 元（10000000 分）：
//   房租 带[8,15] 中值 11.5% ⇒ 11,500.00 元；人工 [17,22]→19.5% ⇒ 19,500.00 元
//   能耗 [3,8]  →5.5%       ⇒  5,500.00 元；管理 [4,8]→6%   ⇒  6,000.00 元（R947 能耗带 3~8）
const withRev = calcSandbox(Object.assign({}, base, { expectedRevenueFen: 10000000 }));
const am = withRev.amount_preview || [];
const amOf = (k) => am.filter((x) => x.key === k)[0] || {};
check('H1 填了预计营业额 ⇒ 反算 5 项（房租/人工/水电气/管理费/推广费）', am.length === 5, `=${am.length} 项`);
// A16：dining.rent 中值 11.5% → 12% ⇒ 100,000 × 12% = 12,000（1200000 分）
check('H2 房租参考金额 = 100,000 × 10.5% = 10,500（1050000分 · R952 中值 10.5%）', amOf('rent').fen === 1050000, `=${amOf('rent').fen}分`);
check('H3 人工参考金额 = 19,500（1950000分）', amOf('labor').fen === 1950000, `=${amOf('labor').fen}分`);
check('H4 能耗/管理 = 4,000 / 6,000（能耗带 2~6 中值 4% · 固定项 key=utility，指标 indKey=energy）',
  amOf('utility').fen === 400000 && amOf('utility').indKey === 'energy' && amOf('manage').fen === 600000,
  `utility=${amOf('utility').fen}/${amOf('utility').indKey} manage=${amOf('manage').fen}`);
check('H5 🔴 未填营业额（0）⇒ 空数组，不编造 0 元', (calcSandbox(base).amount_preview || []).length === 0);
check('H6 🔴 pct 与 fen 自洽（fen == 营业额 × pct%，客户拿计算器可复算）',
  am.length === 5 && am.every((x) => x.fen === Math.round(10000000 * x.pct / 100)),
  am.map((x) => `${x.key}:${x.pct}%→${x.fen}`).join(' '));
check('H7 城市系数生效：一线人工 22.5% ⇒ 2,250,000 分（22.45% 先定标再算金额）',
  (() => {
    const t1 = calcSandbox(Object.assign({}, base, { cityTier: 'tier1', expectedRevenueFen: 10000000 })).amount_preview;
    const l = t1.filter((x) => x.key === 'labor')[0] || {};
    return l.pct === 22.5 && l.fen === 2250000;
  })());
check('H8 🔴 红警时参考金额仍在（红警=算不出保本点，不等于"我没有参考"）',
  (() => {
    const r2 = calcSandbox({
      cityTier: 'tier23', bizType: 'dining', grossMarginPct: 5,
      varItems: [{ key: 'takeawayComm', pct: 96 }], expectedRevenueFen: 10000000,
    });
    return r2.red_alert === true && (r2.amount_preview || []).length === 5;
  })());

console.log('\n===== I 入参契约（round114 · 补测：此前 validate 零自测覆盖）=====');
// 🔴 本条守的是本轮修回的**真缺陷**：M2 页面在用户"一个字没填"时也要能拿到参考区间/参考金额，
//    而旧校验要求 fixed_items 至少一项 ⇒ 空表单被拒 ⇒ 参考区间**根本没显示**（round113 零生效）。
const vEmpty = validateInput({
  shop_id: 's', city_tier: 'tier23', biz_type: 'dining',
  build_items: [], fixed_items: [], var_items: [],
  gross_margin_pct: 65, target_profit_fen: 0,
});
check('I1 🔴 空 fixed_items 必须放行（否则"没填就先看行业参考"整条路走不通 —— round114 修）',
  !vEmpty.error, vEmpty.error ? vEmpty.error + ' / ' + vEmpty.msg : 'error=null');
check('I2 空表单的 clean 可跑 service 且不崩（参考区间照常下发）',
  !vEmpty.error && (() => {
    const z = calcSandbox(vEmpty.clean);
    return z.fixed_total_fen === 0 && Array.isArray(z.bands_preview) && z.bands_preview.length === 7;
  })());
check('I3 预计月营业额缺省 = 0（选填；前端不传也不报错）',
  !vEmpty.error && vEmpty.clean.expectedRevenueFen === 0);
check('I4 预计月营业额非整数分 ⇒ 拒（放宽非空 ≠ 放宽格式）', (() => {
  const e = validateInput({
    shop_id: 's', city_tier: 'tier23', biz_type: 'dining',
    fixed_items: [], build_items: [], var_items: [],
    gross_margin_pct: 65, target_profit_fen: 0, expected_revenue_fen: 12.5,
  });
  return !!e.error;
})());
check('I5 fixed_items 的 key 越白名单 / 重复 ⇒ 仍拒（放宽非空 ≠ 放宽内容）', (() => {
  const a = validateInput({ shop_id: 's', city_tier: 'tier23', biz_type: 'dining',
    fixed_items: [{ key: 'hack', fen: 1 }], build_items: [], var_items: [], gross_margin_pct: 65, target_profit_fen: 0 });
  const b = validateInput({ shop_id: 's', city_tier: 'tier23', biz_type: 'dining',
    fixed_items: [{ key: 'rent', fen: 1 }, { key: 'rent', fen: 2 }], build_items: [], var_items: [], gross_margin_pct: 65, target_profit_fen: 0 });
  return !!a.error && !!b.error;
})());

console.log('\n===== J 反推锚点（M2v1.1 · 目标反推）=====');
// 输入：目标月利润 20000 元 / 客单 45 元 / 毛利率 60% / 座位 20 / 30 天 / 目标租金率 12% / 固定(不含房租) 28000 元 / 坪效 40 元
// 变换：fixed 剔除 rent（labor 28000）+ var 追加 rentRate 12% ⇒ 边际贡献率 = 1 − (100−60+12)/100 = 0.48
// R = (28000 + 20000) 元 ÷ 0.48 = 100,000 元
const revBase = {
  mode: 'reverse',
  cityTier: 'tier23', bizType: 'dining',
  buildItems: [],
  fixedItems: [{ key: 'labor', fen: 2800000 }],
  varItems: [],
  grossMarginPct: 60,
  targetProfitFen: 2000000,
  rev_price_fen: 4500, seats: 20, open_days: 30, target_rent_rate: 12, pixel_eff_fen: 4000,
};
const rev = calcSandboxReverse(revBase);
check('J1 目标月营收 R = 100,000（10000000分）', rev.target_monthly_fen === 10000000, `=${rev.target_monthly_fen}分`);
check('J2 目标日均营收 = 333,333 分', rev.target_daily_fen === 333333, `=${rev.target_daily_fen}分`);
check('J3 房租上限 = 12,000（1200000分）', rev.rent_cap_fen === 1200000, `=${rev.rent_cap_fen}分`);
check('J4 月客流 = 2222.22', rev.monthly_traffic === 2222.22, `=${rev.monthly_traffic}`);
check('J5 日均客流 = 74.07', rev.daily_traffic === 74.07, `=${rev.daily_traffic}`);
check('J6 翻台 = 3.70', rev.turn_rate === 3.7, `=${rev.turn_rate}`);
check('J7 面积上限 = 300 ㎡', rev.area_cap_sqm === 300, `=${rev.area_cap_sqm}`);
check('J8 无红警 red_alert === false', rev.red_alert === false);
check('J9 翻台未超阈值 ⇒ warn_keys 空', Array.isArray(rev.warn_keys) && rev.warn_keys.length === 0, JSON.stringify(rev.warn_keys));

console.log('\n===== K 入参契约（M2v1.1 反推 fail-closed）=====');
// K1：反推 + fixed_items 含 rent ⇒ 拒
const k1 = validateInput({ shop_id: 's', mode: 'reverse', city_tier: 'tier23', biz_type: 'dining',
  fixed_items: [{ key: 'rent', fen: 1200000 }, { key: 'labor', fen: 2800000 }], build_items: [], var_items: [],
  gross_margin_pct: 60, target_profit_fen: 2000000,
  rev_price_fen: 4500, seats: 20, open_days: 30, target_rent_rate: 12 });
check('K1 反推 + fixed 含 rent ⇒ 拒（重复计租）', !!k1.error, k1.msg || 'error=null');
// K2：反推缺 open_days ⇒ 拒
const k2 = validateInput({ shop_id: 's', mode: 'reverse', city_tier: 'tier23', biz_type: 'dining',
  fixed_items: [{ key: 'labor', fen: 2800000 }], build_items: [], var_items: [],
  gross_margin_pct: 60, target_profit_fen: 2000000,
  rev_price_fen: 4500, seats: 20, target_rent_rate: 12 });
check('K2 反推缺 open_days ⇒ 拒', !!k2.error, k2.msg || 'error=null');
// K3：反推 rev_price_fen = 0 ⇒ 拒
const k3 = validateInput({ shop_id: 's', mode: 'reverse', city_tier: 'tier23', biz_type: 'dining',
  fixed_items: [{ key: 'labor', fen: 2800000 }], build_items: [], var_items: [],
  gross_margin_pct: 60, target_profit_fen: 2000000,
  rev_price_fen: 0, seats: 20, open_days: 30, target_rent_rate: 12 });
check('K3 反推 rev_price_fen = 0 ⇒ 拒', !!k3.error, k3.msg || 'error=null');
// K4：反推 seats = 0 ⇒ 拒
const k4 = validateInput({ shop_id: 's', mode: 'reverse', city_tier: 'tier23', biz_type: 'dining',
  fixed_items: [{ key: 'labor', fen: 2800000 }], build_items: [], var_items: [],
  gross_margin_pct: 60, target_profit_fen: 2000000,
  rev_price_fen: 4500, seats: 0, open_days: 30, target_rent_rate: 12 });
check('K4 反推 seats = 0 ⇒ 拒', !!k4.error, k4.msg || 'error=null');
// K5：反推 + 坪效缺省 ⇒ area_cap_sqm === null（不编造）
const revNoPixel = calcSandboxReverse(Object.assign({}, revBase, { pixel_eff_fen: 0 }));
check('K5 坪效缺省 ⇒ area_cap_sqm === null（不编造）', revNoPixel.area_cap_sqm === null, `=${revNoPixel.area_cap_sqm}`);
// K6：红警工况（毛利率 30% + 租金率 60% ⇒ 边际贡献率 ≤ 0）⇒ R 与派生量全 null
const revRed = calcSandboxReverse(Object.assign({}, revBase, { grossMarginPct: 30, target_rent_rate: 60 }));
check('K6 红警工况 ⇒ red_alert === true', revRed.red_alert === true, `=${revRed.red_alert}`);
check('K7 红警 ⇒ R 与派生量全 null（不编造）',
  revRed.target_monthly_fen === null && revRed.target_daily_fen === null && revRed.rent_cap_fen === null
  && revRed.monthly_traffic === null && revRed.daily_traffic === null && revRed.turn_rate === null
  && revRed.area_cap_sqm === null,
  JSON.stringify([revRed.target_monthly_fen, revRed.daily_traffic, revRed.turn_rate, revRed.area_cap_sqm]));
// K8：旧锚点回归 —— 正算 mode 缺省时 M2.10 标准工况仍是 76000 / 106000
const fwdDefault = calcSandbox(base);
check('K8 正算 mode 缺省 ⇒ 保本 76,000 / 目标 106,000 不漂',
  fwdDefault.break_even_monthly_fen === 7600000 && fwdDefault.target_monthly_fen === 10600000,
  `=${fwdDefault.break_even_monthly_fen} / ${fwdDefault.target_monthly_fen}`);
// K9：mode 非法值 ⇒ 拒
const k9 = validateInput({ shop_id: 's', mode: 'sideways', city_tier: 'tier23', biz_type: 'dining',
  build_items: [], fixed_items: [], var_items: [], gross_margin_pct: 65, target_profit_fen: 0 });
check('K9 mode 非法值 ⇒ 拒', !!k9.error, k9.msg || 'error=null');
// K10：反推 validate 出参 clean 带 mode 与反推字段
const k10 = validateInput(Object.assign({ shop_id: 's', mode: 'reverse', city_tier: 'tier23', biz_type: 'dining',
  build_items: [], var_items: [], gross_margin_pct: 60, target_profit_fen: 2000000 }, {
  fixed_items: [{ key: 'labor', fen: 2800000 }],
  rev_price_fen: 4500, seats: 20, open_days: 30, target_rent_rate: 12, pixel_eff_fen: 4000,
}));
check('K10 反推 validate 出参 clean.mode === reverse 且反推字段齐备',
  !k10.error && k10.clean.mode === 'reverse' && k10.clean.rev_price_fen === 4500 && k10.clean.seats === 20
  && k10.clean.open_days === 30 && k10.clean.target_rent_rate === 12 && k10.clean.pixel_eff_fen === 4000,
  k10.error ? k10.msg : JSON.stringify(k10.clean));

console.log('\n===== L #1 口径统一：validDays 日折算（round272）=====');
// L1：正向传 validDays=26 ⇒ 日均 = 月 ÷ 26（不再恒 ÷30），与反向 openDays 口径一致
const fwd26 = calcSandbox(Object.assign({}, base, { validDays: 26 }));
check('L1 正向 validDays=26 ⇒ 保本日均 = 7600000÷26 = 292308', fwd26.break_even_daily_fen === 292308, `=${fwd26.break_even_daily_fen}`);
check('L2 正向 validDays=26 ⇒ 目标日均 = 10600000÷26 = 407692', fwd26.target_daily_fen === 407692, `=${fwd26.target_daily_fen}`);
check('L3 正向出参带 valid_days=26', fwd26.valid_days === 26, `=${fwd26.valid_days}`);
check('L4 正向不传 validDays ⇒ 回退 30（无回归）', calcSandbox(base).break_even_daily_fen === 253333, `=${calcSandbox(base).break_even_daily_fen}`);
// L5：反向 openDays=26（=validDays）⇒ 日折算 ÷26，与正向口径一致（消除「正向÷30 / 反向÷openDays」不一致）
const rev26 = calcSandboxReverse(Object.assign({}, revBase, { open_days: 26 }));
check('L5 反向 openDays=26 ⇒ 目标日均 = 10000000÷26 = 384615', rev26.target_daily_fen === 384615, `=${rev26.target_daily_fen}`);
check('L6 反向出参带 valid_days=26', rev26.valid_days === 26, `=${rev26.valid_days}`);
check('L7 反向 openDays=26 ⇒ 日均客流 = 2222.22÷26 = 85.47', rev26.daily_traffic === 85.47, `=${rev26.daily_traffic}`);
check('L8 反向 openDays=26 ⇒ 翻台 = 2222.22÷(20×26) = 4.27', rev26.turn_rate === 4.27, `=${rev26.turn_rate}`);

// 🔴 L9~L11（round272b 加固）：**经 validate 全链路**（wire 入参 → clean → service）。
//   ⚠️ 为什么必须补这一段：L1~L4 直接调 `calcSandbox({validDays:26})`，**跳过了 validate 层**。
//     实测踩坑：validate 的 clean 曾写成 snake `valid_days`，而 service 读 camel `c.validDays`
//     ⇒ 键名漂移 ⇒ 真实链路（云函数 index.js 走 validate）恒回退 30，而 L1~L4 全绿 = **假绿**。
//   ⇒ 判据必须钉在「前端真正走的入口」上：`validateInput(event).clean` → `calcSandbox(clean)`。
const wire = {
  shop_id: 's', mode: 'forward', city_tier: base.cityTier, biz_type: base.bizType,
  build_items: base.buildItems, fixed_items: base.fixedItems, var_items: base.varItems,
  gross_margin_pct: base.grossMarginPct, target_profit_fen: base.targetProfitFen,
};
const vWd = validateInput(Object.assign({}, wire, { valid_days: 26 }));
check('L9 经 validate 全链路：wire `valid_days` ⇒ clean 键名对齐（防 snake/camel 漂移）',
  !vWd.error && vWd.clean.validDays === 26,
  vWd.error ? `${vWd.error}/${vWd.msg}` : `clean.validDays=${vWd.clean.validDays}`);
const wFwd = calcSandbox(vWd.clean);
check('L10 经 validate 全链路：保本日均 = 7600000÷26 = 292308（≠ ÷30 的 253333）',
  wFwd.break_even_daily_fen === 292308, `=${wFwd.break_even_daily_fen}`);
const vWd0 = validateInput(Object.assign({}, wire));
check('L11 经 validate 全链路：不传 valid_days ⇒ clean=0 ⇒ service 回退 30（无回归）',
  !vWd0.error && vWd0.clean.validDays === 0 && calcSandbox(vWd0.clean).break_even_daily_fen === 253333,
  vWd0.error ? `${vWd0.error}` : `clean.validDays=${vWd0.clean.validDays} · daily=${calcSandbox(vWd0.clean).break_even_daily_fen}`);

// 🔴 L12~L13（round273 加固）：钉住「未填 vs 越界」的边界 —— 只改对了一半就会红。
//   起因：李老师真机「打开 M2 / 点『已有铺面』提示填写错误」。根因＝前端未填时发 `valid_days: 0`，
//   而 validate 只排除 undefined/null ⇒ 0 被当成越界值 ⇒ 整表被打回（本项其实是**选填**，缺省回退 30）。
//   L12=「0 必须放行且回退 30」（防再犯）；L13=「真越界仍必须拒」（防把校验整个删掉 ⇒ 假绿）。
const vWdZero = validateInput(Object.assign({}, wire, { valid_days: 0 }));
check('L12 经 validate 全链路：未填发 0 ⇒ 不报错、clean=0、service 回退 30（round273 回归）',
  !vWdZero.error && vWdZero.clean.validDays === 0 && calcSandbox(vWdZero.clean).break_even_daily_fen === 253333,
  vWdZero.error ? `${vWdZero.error}/${vWdZero.msg}` : `clean.validDays=${vWdZero.clean.validDays} · daily=${calcSandbox(vWdZero.clean).break_even_daily_fen}`);
const vWd32 = validateInput(Object.assign({}, wire, { valid_days: 32 }));
check('L13 经 validate 全链路：真填了越界值 32 ⇒ 仍拒（防「放行 0」被误写成「不校验」）',
  !!vWd32.error, vWd32.error ? `err=${vWd32.error}` : 'no error (BAD)');

// 🔴 L14~L15（R556）：建店投入的 `years: 0` = 「这笔钱不摊销」（矩阵页转让费默认不摊）。
//   踩到的真 bug：引擎 service 本来就是 `if (years > 0) amort += ...`（支持 0），
//   但 validate 写的是 `years < 1` ⇒ 一填转让费点「生成矩阵」就报「填写有误」，单页没这个选项所以长期没暴露。
//   L14=「0 必须放行，且计入 build_total 但不进摊销」；L15=「真越界仍拒」（防放宽被写成不校验）。
// ⚠️ 两种 0 必须分开：老板清空年限（未填）⇒ 仍拒；程序标了 no_amort ⇒ 放行。
const wireY0 = Object.assign({}, wire, {
  build_items: [{ key: 'transfer', fen: 15000000, years: 0, no_amort: true }],
});
const vY0 = validateInput(wireY0);
const rY0 = vY0.error ? null : calcSandbox(vY0.clean);
check('L14 years=0 + no_amort（不摊销）⇒ 放行、计入建店总额、摊销为 0',
  !vY0.error && !!rY0 && rY0.build_total_fen === 15000000 && rY0.build_amort_monthly_fen === 0,
  vY0.error ? `err=${vY0.error}` : `build_total=${rY0 && rY0.build_total_fen} · amort=${rY0 && rY0.build_amort_monthly_fen}`);
const vY21 = validateInput(Object.assign({}, wire, {
  build_items: [{ key: 'transfer', fen: 15000000, years: 21 }],
}));
check('L15 years=21 超上限 ⇒ 仍拒（防「放行 0」被误写成「不校验」）',
  !!vY21.error, vY21.error ? `err=${vY21.error}` : 'no error (BAD)');
const vY0NoFlag = validateInput(Object.assign({}, wire, {
  build_items: [{ key: 'transfer', fen: 15000000, years: 0 }],
}));
check('L16 years=0 但**没标** no_amort（= 老板清空年限）⇒ 仍拒（防静默产数）',
  !!vY0NoFlag.error, vY0NoFlag.error ? `err=${vY0NoFlag.error}` : 'no error (BAD)');

console.log(`\n==== calcSandbox M2 v2 自测结果：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);
