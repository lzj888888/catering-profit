/**
 * R896gl · 变异测试（在主仓真刀真枪，改完立即恢复）
 *
 * 把修复代码故意改坏，跑**主仓真实守卫**，断言必须判红。
 * 用 try/finally 保证任何情况下都恢复原文件 —— 不留脏工作树。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '../../..');

let pass = 0, failN = 0;
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? '  →  ' + d : '')); }
  else { failN++; console.log('  ❌ ' + n + (d ? '  →  ' + d : '')); }
};
const run = (g) => {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', g)],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  return r.status;
};

/** 变异主仓文件 → 跑守卫 → 必须恢复 → 判红 */
function mutant(name, rel, from, to, guard, expectRed) {
  const full = path.join(ROOT, rel);
  const orig = fs.readFileSync(full, 'utf8');
  if (orig.indexOf(from) < 0) { ck(name, false, '变异锚点没找到'); return; }
  let code = -1;
  try {
    fs.writeFileSync(full, orig.replace(from, to));
    code = run(guard);
  } finally {
    fs.writeFileSync(full, orig);   // 🔴 无论如何都恢复
  }
  const restored = fs.readFileSync(full, 'utf8') === orig;
  const red = code !== 0;
  ck(name, restored && (expectRed ? red : !red),
    '守卫 exit=' + code + ' · 已恢复=' + restored + (expectRed ? '（期望红）' : '（期望绿）'));
}

console.log('===== 变异测试：把修复改坏，主仓守卫必须判红 =====\n');

// 基线
for (const g of ['check_qty_unit_swap.js', 'check_convert_final.js',
                 'check_unit_convert.js', 'check_unit_family.js',
                 'check_card_field_gating.js']) {
  ck('基线 ' + g, run(g) === 0, 'exit=0');
}

console.log('\n----- 成本卡（R896gl） -----');
mutant('M1 切换改回「数字不变」⇒ qty-swap 必须红',
  'subpkg/biz/card/edit.js',
  'const newQty = units.convertQtyText(String(base), units.baseWordOf(from), next);',
  'const newQty = kept;', 'check_qty_unit_swap.js', true);
mutant('M2 跨族拒绝去掉 return ⇒ qty-swap 必须红',
  'subpkg/biz/card/edit.js',
  'wx.showToast({ title: TERMS.card.qtyUnitCrossReject(from, next), icon: \'none\', duration: 3000 });\n      return;   // 单位和数字都不动',
  'wx.showToast({ title: TERMS.card.qtyUnitCrossReject(from, next), icon: \'none\', duration: 3000 });',
  'check_qty_unit_swap.js', true);
mutant('M3 气泡去掉 idx（串线）⇒ qty-swap 必须红',
  'subpkg/biz/card/edit.js',
  '? { idx, fromUnit: from, toUnit: next,',
  '? { fromUnit: from, toUnit: next,', 'check_qty_unit_swap.js', true);
mutant('M4 文案改回「数字不变」⇒ field-gating 必须红（文案↔行为同向）',
  'miniprogram/i18n/terms.js',
  "qtyUnitHint: '按做菜手感选；换单位自动换算数量、成本不变（数字变了是对的）',",
  "qtyUnitHint: '按做菜手感选；换单位只改单位，数字不变（会提示你核对）',",
  'check_card_field_gating.js', true);

console.log('\n----- 原料页（R896gg/gj） -----');
mutant('M5 onConvUnit 改回数字不变 ⇒ convert-final 必须红',
  'subpkg/biz/material/edit.js',
  'const newQty = units.convertQtyText(String(baseQty), units.baseWordOf(oldU), u);',
  'const newQty = kept;', 'check_convert_final.js', true);
mutant('M6 onUnit 漏输入框入口 ⇒ convert-final 必须红',
  'subpkg/biz/material/edit.js',
  'this.pickUnit({ currentTarget: { dataset: { unit: u } } });',
  'this.setData({ purchase_unit: u });', 'check_convert_final.js', true);
mutant('M7 toast 用新值当旧值（说谎）⇒ convert-final 必须红',
  'subpkg/biz/material/edit.js',
  'convUnitSwappedHint(kept, oldU, newQty, u)',
  'convUnitSwappedHint(this.data.convQty, oldU, newQty, u)',
  'check_convert_final.js', true);

console.log('\n----- 守卫自身判据被改坏 -----');
// M8：把判据整体短路成「永远绿」，守卫机制必须能发现（比如影子样本反恒真）
mutant('M8 把 L4 判据短路成永远绿 ⇒ unit_convert 必须红（反恒真失效）',
  'tools/check_unit_convert.js',
  "function judgeUnitSwitch(body) {\n  if (!body) return { ok: false, why: '函数体解析不到（fail-closed）' };",
  "function judgeUnitSwitch(body) {\n  return { ok: true, why: 'MUTANT-ALWAYS-GREEN' };\n  if (!body) return { ok: false, why: '函数体解析不到（fail-closed）' };",
  'check_unit_convert.js', true);

console.log('\n===== 变异汇总：' + pass + ' 通过 / ' + failN + ' 失败 =====');
console.log('（通过 = 守卫在代码被改坏时确实判红，且文件已恢复）');
// 最终确认工作树干净（源码层）
const dirty = cp.execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' });
const srcDirty = dirty.split('\n').filter((l) => /\.(js|wxml|wxss)$/.test(l) && !l.includes('review/') && !l.includes('tools/check_'));
ck('变异后生产源码全部恢复（无残留改动）', srcDirty.length === 0, srcDirty.join(' | ') || '干净');
if (failN) process.exit(1);
