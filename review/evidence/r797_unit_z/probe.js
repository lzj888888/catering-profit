// R797：验证「成本卡用量填斤」的真实路径 —— 前端 toBase 折算 → 引擎按克算
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const u = require(path.join(ROOT, 'utils/units.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

console.log('=== 原料：1件=20斤=10000克，¥200/件，净料 ¥0.02/克（wan=200）===');
const wan = 200;
const scenarios = [
  { name: '用量 50 克', qtyText: '50', unit: '克' },
  { name: '用量 0.1 斤（=50克）', qtyText: '0.1', unit: '斤' },
  { name: '用量 0.05 千克（=50克）', qtyText: '0.05', unit: '千克' },
];
console.log('\n=== 三条路径折成克（前端提交时的 qtyBase = toBase）===');
const bases = [];
for (const s of scenarios) {
  const qtyBase = u.toBase(s.qtyText, s.unit);
  bases.push(qtyBase);
  ok(s.name + ' ⇒ ' + qtyBase + ' 克', Math.abs(qtyBase - 50) < 1e-9, qtyBase + ' 克');
}
console.log('\n=== 引擎按克算成本（qty × wan/10000）===');
for (let i = 0; i < scenarios.length; i++) {
  const yuan = bases[i] * (wan / 10000);
  ok(scenarios[i].name + ' ⇒ ¥' + yuan.toFixed(2), Math.abs(yuan - 1.00) < 1e-9, yuan.toFixed(2) + ' 元');
}
console.log('\n=== 反证：绕过前端、直接把「0.1」当克送引擎 ===');
const wrong = 0.1 * (wan / 10000);
ok('绕路只得到 ¥' + wrong.toFixed(3) + '（≈0）—— 这正是我第一次测错的原因', wrong < 0.01, wrong.toFixed(4));
console.log('\n===== R797 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
