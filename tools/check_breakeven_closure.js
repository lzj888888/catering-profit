// tools/check_breakeven_closure.js —— 第 319 套件（R823）
//
// 守：M1 结果页保本线卡上并排摆出的三个数（盈亏平衡点 / 达标营业额 / 安全垫）必须自洽，
//     且**引擎算出来的数能被独立公式重算出来**。
//
// 🔴 为什么值得单独一个套件：
//   这三个数每一个单独看都对，页面也没摆成「A − B = C」这种能一眼验算的形式
//   （不像 R810 外卖到手账、R815 利润五行那样有显式等号）。
//   所以「独立重算对拍」是唯一能发现口径漂移的办法 —— 现有 check_m1_indicator_view
//   只守文案/阈值来源，check_verdict_display 只守判断上屏，都不验这组算术。
//
// 判据：
//   A 四组真实量级数据：引擎输出 vs 独立公式重算（保本点 / 安全垫 / 贡献率）
//   B 边界：恰好保本（安全垫=0）、没营收、没固定成本、贡献率≤0 —— fail-closed 不编数
//   C 页面同源：三个结论数都来自同一个 bk 对象，不许另起一套计算
//   D 反恒真：把引擎结果换成常量，A 组必须判红

const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const BE = require(path.join(ROOT, 'utils/breakeven.js'));
const resultJs = fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/result.js'), 'utf8');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

// ===== 独立重算（不调用 breakeven.js，按定义写一遍）=====
function independent(revenueFen, fixedFen, variableFen) {
  if (!(revenueFen > 0) || !(fixedFen > 0)) return null;
  const cr = 1 - variableFen / revenueFen;
  if (!(cr > 0)) return null;
  const be = fixedFen / cr;
  return {
    be: Math.round(be),
    safe: Math.round(((revenueFen - be) * 1000) / revenueFen) / 10,
    cr: Math.round(cr * 1000) / 1000,
  };
}

console.log('===== A · 四组真实量级：引擎 vs 独立重算 =====');
const CASES = [
  { n: '盈利店', R: 20000000, F: 6000000, V: 8000000 },
  { n: '薄利店', R: 15000000, F: 5000000, V: 9000000 },
  { n: '高固定成本店', R: 30000000, F: 15000000, V: 9000000 },
  { n: '恰好保本', R: 10000000, F: 6000000, V: 4000000 },
];
CASES.forEach((c) => {
  const got = BE.breakeven({ revenueFen: c.R, fixedFen: c.F, variableFen: c.V });
  const exp = independent(c.R, c.F, c.V);
  ok(!!exp && Math.abs(got.breakevenFen - exp.be) < 1
    && Math.abs(got.safeMarginPct - exp.safe) < 0.05
    && Math.abs(got.contributionRate - exp.cr) < 0.001,
    `${c.n}：保本 ${got.breakevenFen} / 安全垫 ${got.safeMarginPct}% / 贡献率 ${got.contributionRate} 与独立重算一致`);
});

console.log('\n===== B · 边界：不编数（fail-closed）=====');
const b1 = BE.breakeven({ revenueFen: 0, fixedFen: 6000000, variableFen: 0 });
ok(b1.ok === false && b1.reason === 'noRevenue', '没营收 ⇒ 不编保本线');
const b2 = BE.breakeven({ revenueFen: 20000000, fixedFen: 0, variableFen: 8000000 });
ok(b2.ok === false && b2.reason === 'noFixed', '没固定成本 ⇒ 不存在保本线（不编）');
const b3 = BE.breakeven({ revenueFen: 10000000, fixedFen: 6000000, variableFen: 12000000 });
ok(b3.ok === false && b3.reason === 'noContribution', '变动成本≥营收 ⇒ 卖越多亏越多，不编保本线');
const b4 = BE.breakeven({ revenueFen: 10000000, fixedFen: 6000000, variableFen: 4000000 });
ok(b4.ok === true && b4.safeMarginPct === 0, '恰好保本 ⇒ 安全垫 0（不是空、不是负数）');

console.log('\n===== C · 页面同源：三个结论数都从 bk 来 =====');
ok(/pointText:\s*bk\.breakevenFen\s*>/.test(resultJs), '盈亏平衡点来自 bk.breakevenFen');
ok(/marginText:[\s\S]{0,160}bk\.safeMarginPct/.test(resultJs), '安全垫来自 bk.safeMarginPct');
ok(/healthyFen\s*=\s*(?:industryAvailable\s*\?\s*)?BE\.healthyRevenue\(/.test(resultJs), '达标营业额来自 BE.healthyRevenue（独立口径，文案已标清「按行业区间」；R931 起行业对照锁定时不出）');
ok(/marginNeg:\s*bk\.safeMarginPct\s*!=\s*null\s*&&\s*bk\.safeMarginPct\s*<\s*0/.test(resultJs),
  '亏损月份不显示安全垫（marginNeg），不会说「再掉 -20% 就亏」这种胡话');

console.log('\n===== D · 反恒真：判据能判红假数据 =====');
// 把引擎结果换成常量，A 组必须失败 —— 证明 A 不是「拿引擎输出跟自己比」
const fake = { breakevenFen: 999999999, safeMarginPct: 99, contributionRate: 0.5 };
const exp0 = independent(CASES[0].R, CASES[0].F, CASES[0].V);
ok(Math.abs(fake.breakevenFen - exp0.be) >= 1 || Math.abs(fake.safeMarginPct - exp0.safe) >= 0.05,
  '把引擎结果换成常量 ⇒ A 组判红（独立重算有牙，不是自比自）');

console.log(`\n===== 保本线算术闭合守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
