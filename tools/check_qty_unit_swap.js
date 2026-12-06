/**
 * R896gl · 成本卡用量单位切换「物理量守恒」守卫（三司终审 A+）
 *
 * 判据（豆包收口：成本断言走基准量守恒，不靠浮点近似）：
 *   1-3 同族换算：1斤→500克 / 500克→1斤 / 3克→0.006斤
 *   4 反恒真：换算前后**基准量完全相等**（toBase 精确比较，不是"成本差不多"）
 *   5 跨族拒绝：克→个 不动数字单位
 *   6 重量↔体积照常换算（R796 口径）
 *   7 toast 含「已换算：旧值旧单位 = 新值新单位 · 成本不变」
 *   8 气泡带 idx + 缓存原始数字 + 点击可改回（onQtyFix）
 *   9 穷举同族组合基准量守恒（克斤两 × 克斤两 9 组 + 升毫升 4 组）
 *   10 历史 R798 判据已废止
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils', 'units.js'));

let pass = 0, failN = 0;
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? '  →  ' + d : '')); }
  else { failN++; console.log('  ❌ ' + n + (d ? '  →  ' + d : '')); }
};

console.log('===== R896gl 成本卡用量单位守恒 =====');

// 源码级
const JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const TERMS = fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'), 'utf8');

// 真跑生产函数：模拟 onQtyUnit 的换算核心
function swap(qty, from, to) {
  if (units.isCrossFamily(from, to)) return null;   // 拒绝
  const base = units.toBase(qty, from);
  const q = units.convertQtyText(String(base), units.baseWordOf(from), to);
  return { qty: q, qtyUnit: to, base: units.toBase(q, to) };
}

// 🔴 变异测试抓到的假守卫：下面 1-9 测的是**自己复刻的 swap**，不是页面真代码。
//   把页面改回「数字不变」时守卫仍绿 ⇒ 必须加源码级断言，直接验 onQtyUnit 函数体。
{
  const i = JS.indexOf('onQtyUnit(e) {');
  let d = 0, j = JS.indexOf('{', i);
  for (; j < JS.length; j++) {
    if (JS[j] === '{') d++;
    else if (JS[j] === '}') { d--; if (d === 0) { j++; break; } }
  }
  const body = JS.slice(i, j);
  ck('源码级①：onQtyUnit 把**换算结果 newQty** 写进 qty（不是 kept）',
    body.indexOf('qty: newQty') >= 0 && /const newQty\s*=\s*units\.convertQtyText\(/.test(body), '');
  ck('源码级②：跨族拒绝后**真的 return**（不让单位继续换）',
    /qtyUnitCrossReject[\s\S]{0,120}\breturn;/.test(body), '');
  ck('源码级③：newQty 来自基准量 base（不是拿显示文本连乘）',
    /const base\s*=\s*units\.toBase\(/.test(body)
      && /convertQtyText\(String\(base\)/.test(body), '');
}

// 1-3 同族换算
const cases = [
  [1, '斤', '克', '500'],
  [500, '克', '斤', '1'],
  [3, '克', '斤', '0.006'],
  [1, '升', '毫升', '1000'],
];
for (const [q, f, t, expect] of cases) {
  const r = swap(q, f, t);
  ck('同族：' + q + ' ' + f + ' → ' + t + ' ⇒ ' + expect,
    r && r.qty === expect, r ? r.qty + ' ' + t : '拒绝');
}

// 4 反恒真：基准量必须**完全相等**（豆包：不靠浮点近似）
for (const [q, f, t] of [[1, '斤', '克'], [500, '克', '斤'], [3, '克', '斤'], [1, '升', '毫升']]) {
  const r = swap(q, f, t);
  const before = units.toBase(q, f);
  ck('反恒真：' + q + f + ' → ' + t + ' 基准量精确守恒',
    r && Math.abs(r.base - before) < 1e-9, before + ' → ' + (r ? r.base : 'null'));
}

// 5 跨族拒绝
const cross = swap(30, '克', '个');
ck('跨族：30 克 → 个 ⇒ 拒绝（null）', cross === null, String(cross));

// 6 重量↔体积不报警照常换算（R796）
const wv = swap(30, '克', '毫升');
ck('重量↔体积：30 克 → 毫升 ⇒ 30（R796 密度≈1 口径）',
  wv && wv.qty === '30', wv ? wv.qty : 'null');

// 7-8 源码级
ck('toast 含「已换算 · 成本不变」（5 秒，功夫建议）',
  /qtyUnitSwappedHint/.test(JS) && /duration: 5000/.test(JS), '');
ck('跨族拒绝 toast 说清量纲原因（功夫建议）',
  /qtyUnitCrossReject/.test(JS) && TERMS.indexOf('量纲不同') >= 0, '');
ck('气泡带 idx 防串线（豆包要求）',
  JS.indexOf('idx, fromUnit') >= 0
    && WXML.split('qtyFixHint && qtyFixHint.idx === index').length - 1 === 2,
  '两处用量行都有气泡');
ck('气泡缓存原始数字且按钮可改回（豆包要求）',
  /originalQty:\s*kept/.test(JS) && /onQtyFix\(e\)/.test(JS)
    && /qty:\s*hint\.originalQty/.test(JS), '');
ck('不用原生可点 toast（自定义气泡，豆包要求）',
  !/showToast[\s\S]{0,200}bindtap/.test(JS), '');

// 9 穷举（明确范围）
{
  const weight = ['克', '斤', '两'];
  const volume = ['毫升', '升'];
  let total = 0, bad = 0;
  for (const from of [...weight, ...volume]) {
    for (const to of [...weight, ...volume]) {
      if (from === to) continue;
      // 跨族（weight↔volume 按 R796 不跨族）由 isCrossFamily 判；这里只测同族
      if (units.isCrossFamily(from, to)) continue;
      for (const q of [0.5, 1, 3, 10, 500]) {
        total++;
        const r = swap(q, from, to);
        if (!r || Math.abs(r.base - units.toBase(q, from)) > 1e-9) bad++;
      }
    }
  }
  ck('穷举 克斤两×克斤两 + 升毫升×升毫升：' + total + ' 组基准量全守恒',
    bad === 0, '偏差 ' + bad + '/' + total);
}

// 10 历史判据废止
const UC = fs.readFileSync(path.join(ROOT, 'tools/check_unit_convert.js'), 'utf8');
const UF = fs.readFileSync(path.join(ROOT, 'tools/check_unit_family.js'), 'utf8');
ck('R798「数字不变」判据已标注废止',
  UC.indexOf('R896gl') >= 0 && UF.indexOf('R896gl') >= 0, '');

console.log('\n===== 用量单位守恒守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) process.exit(1);
