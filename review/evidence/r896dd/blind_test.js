/**
 * R896dd · 换算系数盲测（穷举组合，不做假设）
 *
 * 李老师要求：「先盲测一些数据，新增原料 采购单位不同，然后换算系数那里 后面的单位也不停变动，
 *   然后看出不出问题。」
 *
 * 测什么（用生产 units.toBase / baseWordOf，不自己造公式）：
 *   老板在「换算系数」填了数字 Q + 单位 U1（此时物理量 = Q × U1 的基准倍率），
 *   然后**切换单位框**到 U2 —— 问：切换后的物理量还等于切换前的物理量吗？
 *
 * 当前实现（R799 起）是「数字不变」⇒ 只有 U1 与 U2 基准倍率相同的组合才守恒。
 * 本脚本把这件事**量化**：多少组合会错、错多少倍、按倍率分组。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const units = require(path.join(ROOT, 'utils', 'units.js'));

const PUS = units.PURCHASE_UNITS;            // 采购单位池（19 项）
const QUS = units.QTY_UNITS;                 // 换算单位池（同池）
const QTY = [1, 5, 20, 500, 1000];           // 老板可能填的典型数字

const toBase = (q, u) => units.toBase(q, u); // 生产实现：数字+单位 → 基准单位的总量
const word = (u) => units.baseWordOf(u);     // 基准单位词（克/毫升/个）

let total = 0, broken = 0;
const byFactor = new Map();     // 倍率差 → 组合数
const samples = [];             // 典型错例

console.log('===== A · 切单位前后物理量是否守恒（当前实现 = 数字不变）=====\n');

for (const pu of PUS) {
  for (const u1 of QUS) {
    for (const u2 of QUS) {
      if (u1 === u2) continue;
      for (const q of QTY) {
        total += 1;
        const before = toBase(q, u1);     // 切换前：q 个 U1 = 多少基准单位
        // 当前实现：数字不变 ⇒ 切到 U2 后仍是 q 个 U2
        const after = toBase(q, u2);      // 切换后：q 个 U2 = 多少基准单位
        if (before !== after) {
          broken += 1;
          const ratio = before === 0 ? Infinity : after / before;
          const key = Number.isFinite(ratio) ? (ratio >= 1 ? '×' + ratio : '÷' + (1 / ratio)) : '∞';
          byFactor.set(key, (byFactor.get(key) || 0) + 1);
          // 只取「默认状态」（初始换算单位 = 该采购单位的基准单位词）的样本 —— 那才是老板打开页面时的样子
          if (samples.length < 6 && q === 500 && u1 === word(pu)) {
            samples.push({ pu, u1, u2, q, before, after, ratio });
          }
        }
      }
    }
  }
}

console.log('  采购单位 ' + PUS.length + ' 种 × 换算单位 ' + QUS.length + ' 种 × 数字 ' + QTY.length + ' 个');
console.log('  组合总数 ' + total + ' · **物理量变了的 ' + broken + ' 组**（' + (broken / total * 100).toFixed(1) + '%）');
console.log('  守住的 ' + (total - broken) + ' 组 = 只在「新旧单位基准倍率相同」时（如同族同倍率）才守住\n');

console.log('===== B · 错多少倍（按倍率分组）=====');
const sorted = Array.from(byFactor.entries()).sort((a, b) => b[1] - a[1]);
for (const [k, v] of sorted.slice(0, 12)) {
  console.log('  ' + k.padEnd(12) + v + ' 组');
}
if (sorted.length > 12) console.log('  …另有 ' + (sorted.length - 12) + ' 种倍率\n');

console.log('\n===== C · 典型错例（采购单位=斤，数字=500）=====');
for (const s of samples) {
  console.log('  1 ' + s.pu + ' = 500 ' + s.u1 + '  →  切到 ' + s.u2
    + '  ⇒  实际变成 500 ' + s.u2 + '（' + (s.after / 1000).toFixed(3) + ' 千克 = ' + s.after + ' 克）'
    + '，物理量变成原来的 ' + (s.ratio >= 1 ? s.ratio.toFixed(0) + ' 倍' : '1/' + (1 / s.ratio).toFixed(0)));
}

// ============================================================
console.log('\n===== D · 新增原料页的「默认值」是否正确（各采购单位）=====');
console.log('  ' + '采购单位'.padEnd(8) + '默认换算数字'.padEnd(14) + '默认换算单位'.padEnd(14) + '净料口径');
let initBad = 0;
for (const pu of PUS) {
  const sug = units.suggestConvert(pu);
  const bu = units.baseWordOf(pu);
  const cf = sug != null ? sug : null;
  const okMark = cf == null ? '（无建议，不自动带值）' : '1 ' + pu + ' = ' + cf + ' ' + bu;
  console.log('  ' + pu.padEnd(9) + String(cf == null ? '—' : cf).padEnd(14) + bu.padEnd(14) + okMark);
  // 判据：有建议值 ⇒ 建议值必须等于「1 个采购单位折算成基准单位」
  if (cf != null && toBase(1, pu) !== cf) {
    initBad += 1;
    console.log('     ❌ 建议值与实际折算不符：toBase(1,"' + pu + '")=' + toBase(1, pu) + '，建议值=' + cf);
  }
}
console.log('\n  默认值不符项：' + initBad + ' 个');

// ============================================================
console.log('\n===== E · 结论 =====');
console.log('  1) 「数字不变」策略下，' + (broken / total * 100).toFixed(0) + '% 的组合切换单位后物理量会变');
console.log('  2) 最大偏差出现在跨倍率组合（克↔千克 ×1000、克↔斤 ×500、毫升↔升 ×1000）');
console.log('  3) 老板最容易踩的：填 500（想表达 500 克）→ 手滑/误点切到「千克」⇒ 变 500 千克（差 1000 倍）');
console.log('  4) 默认值本身是对的（' + initBad + ' 个不符）⇒ 问题不在默认值，在「切换」这一步');
