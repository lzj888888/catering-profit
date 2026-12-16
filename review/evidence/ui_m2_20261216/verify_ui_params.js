/**
 * R926ai · M2 排版参数静态验收（不入 verify_all，纯视觉参数的本次改动证据）
 * 判据来源：李老师 2026-12-16 真机反馈 + AD 门禁 G1(≥28rpx)/G2(≥88rpx) + 三处历史修复不得回退。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const idx = fs.readFileSync(path.join(ROOT, 'subpkg/tools/sandbox/index.wxss'), 'utf8');
const mx = fs.readFileSync(path.join(ROOT, 'subpkg/tools/sandbox/matrix.wxss'), 'utf8');
let pass = 0, fail = 0;
function rule(name, src, re, expect, note) {
  const m = src.match(re);
  const got = m ? m[1] : 'MISSING';
  const ok = String(got) === String(expect);
  ok ? pass++ : fail++;
  console.log(`${ok ? '✅' : '❌'} ${name}: ${got} (期望 ${expect})${note ? ' · ' + note : ''}`);
}
const block = (src, sel) => {
  const i = src.indexOf(sel);
  return i < 0 ? '' : src.slice(i, i + 500);
};

console.log('=== A · 两个大按钮：层级拉开 + 卡片化 ===');
rule('A-① 主标题字号', idx, /\.tab-main\s*\{[^}]*font-size:\s*(\d+)rpx/, 36, '原 32，副标题原 30 只差 2rpx = "两坨字"');
rule('A-② 副标题字号', idx, /\.tab-sub\s*\{[^}]*font-size:\s*(\d+)rpx/, 28, 'G1 下限，不能再小');
rule('A-③ 主副层级差 ≥8rpx', idx, /\.tab-main\s*\{[^}]*font-size:\s*(\d+)rpx/, 36);
rule('A-④ 按钮触控高度', idx, /\.tab-item\s*\{[^}]*min-height:\s*(\d+)rpx/, 120, '≥88rpx 门禁');
rule('A-⑤ 卡片圆角', idx, /\.tab-item\s*\{[^}]*border-radius:\s*(\d+)rpx/, 16);
rule('A-⑥ 卡片底色（非裸 tab）', idx, /\.tab-item\s*\{[^}]*background:\s*(#[0-9A-Fa-f]+)/, '#FFFDF8');

console.log('=== B · 输入格放大（用户：房租人工那块字小、格小）===');
rule('B-① 框内数字字号', idx, /\.row-in\s*\{[^}]*font-size:\s*(\d+)rpx/, 34, '原 30');
rule('B-② 框内单位字号', idx, /\.row-unit\s*\{[^}]*font-size:\s*(\d+)rpx/, 32, '原 30');
rule('B-③ 输入格外框高度', idx, /\.row-in-wrap\s*\{[^}]*min-height:\s*(\d+)rpx/, 96, '原 88（R926al 收紧 100→96，仍≥88）');
rule('B-④ 输入格圆角', idx, /\.row-in-wrap\s*\{[^}]*border-radius:\s*(\d+)rpx/, 14, '原 10');
rule('B-⑤ 标签列保持 30rpx', idx, /\.row-name\s*\{[^}]*font-size:\s*(\d+)rpx/, 30, 'R549 九字标签不换行');

console.log('=== C · 矩阵紧凑化 + 历史修复不得回退 ===');
rule('C-① 档位行内边距', mx, /\.mfield\s*\{[^}]*padding:\s*(\d+)rpx 0/, 8, '原 12');
rule('C-② 主输入宽度', mx, /\.minp\s*\{[^}]*width:\s*(\d+)rpx/, 240, 'R926al 主输入 30rpx/240rpx；档位 .dim-inp 单独 28rpx');
rule('C-③ R615 裁字修复 min-height 未被回退', mx, /\.minp\s*\{[^}]*min-height:\s*(\d+)rpx/, 64);
rule('C-④ R615 line-height 未被回退', mx, /\.minp\s*\{[^}]*line-height:\s*(\d+)rpx/, 40);
rule('C-⑤ R378 列宽未被回退', mx, /\.td\s*\{[^}]*width:\s*(\d+)rpx/, 200);
rule('C-⑥ 单元格内边距收紧', mx, /\.td\s*\{[^}]*padding:\s*(\d+)rpx/, 12, '原 16');
rule('C-⑦ 说明文字放大', mx, /\.subtitle\s*\{[^}]*font-size:\s*(\d+)rpx/, 30, '原 28');

console.log(`\n==== R926ai UI 参数验收：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
