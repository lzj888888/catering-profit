// R896nzf4 交叉审计（独立脚本，不复用 check_promo_rebuild）
// 纪律：自己写独立公式对拍被测函数；判红先证伪测试判据。
const P = require('../utils/promoCalc.js');
let pass = 0, fail = 0;
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' | ' + detail : '')); }
};
const near = (a, b, eps) => Math.abs(Number(a) - Number(b)) <= (eps == null ? 0.011 : eps);
const zhe = d => Number((d * 10).toFixed(2));

console.log('\n===== A. 券等效：独立公式对拍 =====');
// 独立公式：n = min(limit, floor(avg/threshold)); cut = n*(threshold-face); d=(avg-cut)/avg
function indepEquiv(avg, face, threshold, limit) {
  const nBy = Math.floor(avg / threshold);
  if (nBy < 1) return null;
  const n = (limit > 0) ? Math.min(Math.floor(limit), nBy) : nBy;
  const cut = n * (threshold - face);
  if (cut <= 0 || cut >= avg) return null;
  return { n, cut, d: (avg - cut) / avg };
}
const voucherCases = [
  [360, 39, 100, 2, '美团39代100/360/2张'],
  [360, 39, 100, 1, '同上1张'],
  [120, 39, 100, 1, '120/限1'],
  [200, 39, 100, 2, '200不限（结果3.9折=券面，函数按每满抵额算，非bug）'],
  [200, 39, 100, 99, '200限99'],
  [90, 39, 100, 2, '90<门槛→拒绝'],
  [100, 39, 100, 1, '100刚好门槛'],
  [360, 39, 100, 0.5, '限0.5→n=0拒绝'],
  [360, 80, 100, 2, '80代100/360/2'],
  [108, 39, 100, 2, '108限2'],
];
for (const [avg, face, th, lim, name] of voucherCases) {
  const r = P.promoEquivalent({ avgPrice: avg, face, threshold: th, limit: lim });
  const e = indepEquiv(avg, face, th, lim);
  if (!e) ok('A ' + name + ' → 拒绝', !r.ok, 'r=' + JSON.stringify(r));
  else ok('A ' + name + ' → d=' + zhe(e.d) + '折', r.ok && near(r.d, e.d, 0.0002) && r.used === e.n && near(r.cutTotal, e.cut, 0.01),
    'r=' + JSON.stringify(r) + ' indep=' + JSON.stringify(e));
}

console.log('\n===== B. 券：未填每单金额时，回本是否偷偷用券面口径 =====');
// 场景：39代100，每单金额空。conv.ok=券面3.9折。页面 equiv.ok=false 走引导。
// 若此时 back 用券面算，则保本线会与"真实等效"差很多——审计是否应拦截。
{
  const face = 39, th = 100, g0 = 80, rev = 8000, price = 360;
  const convD = face / th; // 3.9折券面
  const equiv = P.promoEquivalent({ avgPrice: price, face, threshold: th, limit: 2 });
  const backFace = P.promoCalc({ marginPct: g0, discount: convD, revenueYuan: rev, avgPriceYuan: price });
  const backReal = P.promoCalc({ marginPct: g0, discount: equiv.d, revenueYuan: rev, avgPriceYuan: price });
  console.log('  券面回本=' + JSON.stringify({ ok: backFace.ok, be: backFace.revenueNeededYuan, m: backFace.newMarginPct }));
  console.log('  等效回本=' + JSON.stringify({ ok: backReal.ok, be: backReal.revenueNeededYuan, m: backReal.newMarginPct }));
  console.log('  🔴 差异：券面保本 ' + backFace.revenueNeededYuan + ' vs 等效保本 ' + backReal.revenueNeededYuan +
    '（' + ((backFace.revenueNeededYuan / backReal.revenueNeededYuan - 1) * 100).toFixed(0) + '%）');
  ok('B-① 此口径冲突已被代码显式处理（需人工判定）', false, '见下方结论：index.js:319 在 equiv.ok=false 时回落 cv.discount');
}

console.log('\n===== C. 保本恒等式：原毛利额 ÷ 新毛利率 =====');
// 独立公式：新毛利率 g1=(g0−(1−d)*100)/d；保本=rev*g0/g1
const gCases = [30, 40, 55, 55.5, 60, 70, 88];
const revCases = [8000, 1234.56, 10000];
const dCases = [1, 0.9, 0.7, 0.667, 0.6, 0.5, 0.45, 0.4];
let cN = 0, cBad = 0, cPrecisionBad = [];
for (const g0 of gCases) for (const rev of revCases) for (const d of dCases) {
  const r = P.promoCalc({ marginPct: g0, discount: d, revenueYuan: rev, avgPriceYuan: 80 });
  if (!r.ok) continue;
  const g1 = (g0 - (1 - d) * 100) / d;
  const beIndep = rev * g0 / g1;
  cN++;
  if (!near(r.revenueNeededYuan, beIndep, 0.02)) { cBad++; console.log('  FAIL C 保本恒等 g0=' + g0 + ' rev=' + rev + ' d=' + d + ' got=' + r.revenueNeededYuan + ' indep=' + beIndep.toFixed(2)); }
  // 目标反推（保原利润）与保本流水必须相等
  const originalGross = Math.round(rev * g0 / 100 * 100) / 100; // stress.js:114 的 round2
  const tr = P.targetRevenueForProfit({ targetProfitYuan: originalGross, newMarginPct: r.newMarginPctExact, avgPriceYuan: 80 });
  if (!tr.ok || !near(tr.revenueNeededYuan, r.revenueNeededYuan, 0.02)) {
    cPrecisionBad.push({ g0, rev, d, be: r.revenueNeededYuan, target: tr.revenueNeededYuan, diff: tr.revenueNeededYuan - r.revenueNeededYuan });
  }
}
ok('C-① 保本恒等式全矩阵（' + cN + ' 组）', cBad === 0, cBad + ' 组不符');
ok('C-② 保原利润目标流水 == 保本流水（' + cN + ' 组）', cPrecisionBad.length === 0,
  JSON.stringify(cPrecisionBad.slice(0, 8)));

console.log('\n===== D. 三级预警边界（stress.js:135-140）=====');
// 规则：m<=0 impossible; m<10 danger; m<g0*0.5 warn; else safe
function verdict(m, g0) {
  if (m <= 0) return 'impossible';
  if (m < 10) return 'danger';
  if (m < g0 * 0.5) return 'warn';
  return 'safe';
}
for (const [g0, d] of [[55, 0.5], [55, 0.6], [40, 0.7], [30, 0.7], [60, 0.5]]) {
  const r = P.promoCalc({ marginPct: g0, discount: d });
  console.log('  g0=' + g0 + ' ' + zhe(d) + '折 → 新毛利' + r.newMarginPct + '% → ' + verdict(r.newMarginPct, g0) +
    ' | 临界' + zhe(r.criticalDiscount) + '折');
}
ok('D-① 5折/毛利55%（新毛利恰好10%）应为危险档', verdict(10, 55) === 'danger',
  '实际=' + verdict(10, 55) + '（边界用严格 <10 漏掉正好10%）');

console.log('\n===== E. 负毛利/目标非法 fail-closed =====');
for (const [t, g, name] of [[10000, -12.5, '负毛利'], [10000, 0, '零毛利'], [10000, 101, '超100'], [-1, 25, '负目标'], [0, 25, '零目标'], ['abc', 25, '非数字目标']]) {
  const r = P.targetRevenueForProfit({ targetProfitYuan: t, newMarginPct: g, avgPriceYuan: 80 });
  ok('E ' + name + ' → 拒绝', !r.ok, 'r=' + JSON.stringify(r));
}
{
  const r = P.promoCalc({ marginPct: 55, discount: 0.4 });
  ok('E 4折/毛利55% → impossible 不给负流水', !r.ok && r.reason === 'impossible' && r.revenueNeededYuan == null, 'r=' + JSON.stringify(r));
}

console.log('\n===== F. 满减客单敏感性（李老师举的 108 vs 102）=====');
function thresholdD(a, cut, mode) {
  const raw = mode === 'each' ? Math.floor(a / 100) * cut : (a >= 100 ? cut : 0);
  return (a - raw) / a;
}
for (const mode of ['once', 'each']) {
  const d108 = thresholdD(108, 20, mode), d102 = thresholdD(102, 20, mode);
  const r108 = P.promoConvert('threshold', { threshold: 100, cut: 20, avgPrice: 108, mode });
  const r102 = P.promoConvert('threshold', { threshold: 100, cut: 20, avgPrice: 102, mode });
  ok('F ' + mode + ' 108 vs 102 折扣不同且对拍', near(r108.discount, d108, 1e-9) && near(r102.discount, d102, 1e-9) && r108.discount !== r102.discount,
    'got ' + zhe(r108.discount) + '/' + zhe(r102.discount) + ' indep ' + zhe(d108) + '/' + zhe(d102));
}

console.log('\n===== G. 赠品成本模型（标价 vs 成本不可混）=====');
{
  const r = P.promoCalc({ kind: 'gift', rule: { avgPrice: 100, giftValue: 30, giftCostPct: 30 }, marginPct: 50, revenueYuan: 8000 });
  // 独立：每单成本9元 ⇒ 每百元让利9%；新毛利=(50−9)/100=41%
  ok('G-① 赠品按成本9元算损失', r.ok && near(r.lossPer100, 9, 0.01) && near(r.newMarginPct, 41, 0.01), 'r=' + JSON.stringify(r));
  const fake = P.promoCalc({ marginPct: 50, discount: 100 / 130, revenueYuan: 8000 });
  console.log('  若误用标价口径：新毛利=' + fake.newMarginPct + '%（真实41%）');
}

console.log('\n===== H. 券张数李氏原例（满100可用，120/130一张，200两张）=====');
for (const a of [120, 130, 200, 201, 300]) {
  const r = P.promoEquivalent({ avgPrice: a, face: 39, threshold: 100, limit: 2 });
  console.log('  每单' + a + ' → 用' + (r.ok ? r.used : '—') + '张 优惠' + (r.ok ? r.cutTotal : '—') + ' 等效' + (r.ok ? zhe(r.d) + '折' : r.reason));
}
ok('H-① 200元用2张、130元仅1张', (() => {
  const r200 = P.promoEquivalent({ avgPrice: 200, face: 39, threshold: 100, limit: 2 });
  const r130 = P.promoEquivalent({ avgPrice: 130, face: 39, threshold: 100, limit: 2 });
  return r200.ok && r200.used === 2 && r130.ok && r130.used === 1;
})());

console.log('\n===== 汇总：' + pass + ' PASS / ' + fail + ' FAIL =====');
console.log('C-②不一致组数=' + cPrecisionBad.length + '，样例=' + JSON.stringify(cPrecisionBad.slice(0, 5)));
process.exit(0);
