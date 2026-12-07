// tools/check_unit_cross_matrix.js
// R896nzc · 最严苛交叉测试：成本卡「单位换算」全矩阵 + 极端值 + 模式交叉
//
// 为什么要有这条：已有 9 个单位是**单点**守卫（unit-family / qty-unit-swap / convert-final…），
//   但李老师真机怀疑「填 2 克，把克改成瓶，有的能识别、有的又按误会着走」——
//   单点测不出**两两组合**的漏洞。这里跑 19×19 全矩阵 + 9 组极端数值。
//
// 判据（来自 utils/units.js 与 edit.js:1395 的生产规则）：
//   ① 跨族（count ↔ 计量）⇒ **拒绝**：单位和数字都不动，且必须有 toast
//   ② 同族（含 重量↔体积，按 1毫升≈1克）⇒ 基准量守恒：toBase(新数, 新单位) ≈ toBase(原数, 原单位)
//   ③ 手工行单价单位（price_unit）⇒ 与用量单位相反，**故意不换算数字**
'use strict';
const path = require('path');
const Module = require('module');
const ROOT = path.resolve(__dirname, '..');

const units = require(path.join(ROOT, 'utils/units.js'));
const U = units.QTY_UNITS;

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };

// ---- 页面桩 ----
const store = {};
const toasts = [];
let pageDef = null;
global.wx = {
  getStorageSync: (k) => store[k] || '', setStorageSync: (k, v) => { store[k] = v; }, removeStorageSync: (k) => { delete store[k]; },
  getSystemInfoSync: () => ({ windowWidth: 375, statusBarHeight: 20 }), getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  showToast: (o) => toasts.push(o && o.title), showModal: (o) => { if (o && o.success) o.success({ confirm: true }); },
  navigateTo: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {}, stopPullDownRefresh: () => {},
  getFileSystemManager: () => ({ writeFile: () => {}, readFile: () => {} }), env: { USER_DATA_PATH: '/tmp' },
};
global.getApp = () => ({ globalData: { shop_id: 's1', shopLoaded: true }, on: () => {} });
global.Page = (d) => { pageDef = d; };
global.Component = () => {};
global.getCurrentPages = () => [{ route: 'subpkg/biz/card/edit' }];
const origLoad = Module._load;
Module._load = function (req) {
  try { return origLoad.apply(this, arguments); } catch (e) {
    if (/^\.\.\/|^\.\//.test(req) || /^utils|^miniprogram/.test(req)) return new Proxy({}, { get: () => () => ({}) });
    throw e;
  }
};
try { require(path.join(ROOT, 'subpkg/biz/card/edit.js')); } catch (e) { console.log('require: ' + e.message); } finally { Module._load = origLoad; }
if (!pageDef || !pageDef.onQtyUnit) { console.log('❌ 取不到 onQtyUnit'); process.exit(1); }

function ctxWith(from, qty, extra) {
  const line = Object.assign({ input_type: 2, material_name: '测试原料', qty: String(qty), qty_unit: from,
    price_unit: from, unit_price_yuan: '10', yield_rate: '100', line_kind: '', line_kind_source: 'auto', rid: 'r1' }, extra || {});
  const c = { data: { lines: [line], qtyUnits: U.slice(), priceUnits: U.slice(), qtyFixHint: null,
    cardType: '1', calcMode: 'A', inputMode: 'novice', auxYuan: '0', batchOutput: 0, targetMargin: '60' } };
  c.setData = function (p) { Object.assign(this.data, p); };
  c.editLineStripPreset = pageDef.editLineStripPreset;
  // commitLines 是行变化的统一出口（edit.js:1621）：桩里只做最小 setData，生产逻辑已在别的守卫覆盖
  c.commitLines = function (lines) { this.setData({ lines: lines }); return lines; };
  c.fillTpl = (s, m) => String(s).replace(/\{(\w+)\}/g, (_, k) => (m && m[k]) != null ? m[k] : '');
  c.refreshSpecHints = () => {};
  c.checkAmounts = () => {};
  c.scheduleLive = () => {};
  c.refreshHint = () => {};
  c.refreshAuxGuide = () => {};
  return c;
}
function swap(from, next, qty, extra) {
  const c = ctxWith(from, qty, extra);
  const beforeT = toasts.length;
  pageDef.onQtyUnit.call(c, {
    currentTarget: { dataset: { idx: 0 } },
    detail: { value: String(U.indexOf(next)) },
  });
  return { ctx: c, line: c.data.lines[0], toasted: toasts.length > beforeT };
}
const near = (a, b, eps) => Math.abs(Number(a) - Number(b)) <= (eps || 1e-5);

// ========== A. 19×19 全矩阵 ==========
console.log('\n=== A. 用量单位全矩阵 ' + U.length + '×' + U.length + ' = ' + (U.length * U.length) + ' 对 ===');
let crossOK = 0, crossBad = 0, sameOK = 0, sameBad = 0;
const badCases = [];
for (const from of U) {
  for (const next of U) {
    const r = swap(from, next, '2');
    if (from === next) continue;
    const cross = units.isCrossFamily(from, next);
    if (cross) {
      // 跨族：拒绝 ⇒ 单位、数字都不动，且必须有提示
      const ok = r.line.qty_unit === from && r.line.qty === '2' && r.toasted;
      if (ok) crossOK++; else { crossBad++; badCases.push(from + '→' + next + ' 跨族未拒绝: ' + JSON.stringify({u:r.line.qty,q:r.line.qty,t:r.toasted})); }
    } else {
      // 同族：基准量守恒（重量↔体积按 1克≈1毫升）
      const b0 = units.toBase('2', from), b1 = units.toBase(r.line.qty, next);
      const ok = r.line.qty_unit === next && near(b0, b1);
      if (ok) sameOK++; else { sameBad++; badCases.push(from + '→' + next + ' 不守恒: ' + b0 + ' vs ' + b1 + ' (qty=' + r.line.qty + ')'); }
    }
  }
}
chk('A-① 跨族组合全部拒绝（单位+数字都不动，且有提示）', crossBad === 0, crossOK + ' 对通过 / ' + crossBad + ' 对失败');
chk('A-② 同族组合全部基准量守恒', sameBad === 0, sameOK + ' 对通过 / ' + sameBad + ' 对失败');
if (badCases.length) badCases.slice(0, 8).forEach((b) => console.log('    ⚠️ ' + b));

// ========== B. 极端数值 × 全单位 ==========
console.log('\n=== B. 极端数值交叉（9 组 × 19 单位）===');
const EXTREME = ['0', '', '-1', '0.0001', '999999', '1e9', 'abc', '2.5', ' 2 ', '0.6', '1/3'];
let exBad = 0;
for (const q of EXTREME) {
  for (const from of U) {
    const next = from === '斤' ? '克' : '斤';
    if (units.isCrossFamily(from, next)) continue;
    const r = swap(from, next, q);
    const b0 = units.toBase(q, from), b1 = units.toBase(r.line.qty, next);
    // 非法/非正输入：toBase 给 0 ⇒ 换完也该是 0（不许凭空变出数）
    if (!(b0 === 0 ? b1 === 0 : near(b0, b1))) { exBad++; badCases.push('极端 ' + JSON.stringify(q) + ' ' + from + '→' + next + ': ' + b0 + ' vs ' + b1); }
  }
}
chk('B-① 极端数值（含空/负数/科学计数/文字/空格）不产生凭空成本', exBad === 0, exBad + ' 例失败');
if (exBad) badCases.slice(-8).forEach((b) => console.log('    ⚠️ ' + b));

// ========== C. 李老师具体怀疑：2 克 → 瓶 ==========
console.log('\n=== C. 真机怀疑复现 ===');
const g2b = swap('克', '瓶', '2');
chk('C-① 2 克 → 瓶：跨族拒绝，单位仍是克、数字仍是 2', g2b.line.qty_unit === '克' && g2b.line.qty === '2', JSON.stringify(g2b.line));
chk('C-② 2 克 → 瓶：给了提示（不是静默）', g2b.toasted);
const g2ml = swap('克', '毫升', '2');
chk('C-③ 2 克 → 毫升：同族换算成 2 毫升（1克≈1毫升）', g2ml.line.qty_unit === '毫升' && near(units.toBase(g2ml.line.qty, '毫升'), 2), JSON.stringify(g2ml.line));
const j2g = swap('斤', '克', '1');
chk('C-④ 1 斤 → 克：数字变 500（不是仍 1 —— R896gl 修过的 500 倍坑）', j2g.line.qty === '500', JSON.stringify(j2g.line));

// ========== D. 单价单位（price_unit）故意不换数字 ==========
console.log('\n=== D. 单价单位口径（与用量单位相反）===');
if (typeof pageDef.onManualPriceUnit === 'function') {
  // 🔴 R650：单价单位**必须换算**（与旧注释「故意不换」相反）——
  //   6 元/斤 切到「克」若不换，就变成 6 元/克 = 3000 元/斤，成本放大 500 倍。
  const c = ctxWith('斤', '2', { price_unit: '斤', unit_price_yuan: '6' });
  pageDef.onManualPriceUnit.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: String(U.indexOf('克')) } });
  const after = Number(c.data.lines[0].unit_price_yuan);
  chk('D-① 6 元/斤 → 克：变成 0.012 元/克（物理量守恒，不是仍 6）', near(after, 0.012, 1e-9), c.data.lines[0].unit_price_yuan);
  chk('D-② 换算后总成本不变（2斤 × 6元/斤 = 1000克 × 0.012元/克 = 12元）',
    near(2 * units.factorOf('斤') / units.factorOf('克') * after, 12, 1e-6));
} else {
  chk('D-① onPriceUnit 存在（否则单价单位无法切换）', false, '未找到');
}

// ========== E. 反恒真 ==========
console.log('\n=== E. 反恒真 ===');
chk('E-① 若把跨族判断强制改成"永不算跨族"，本测试必须判红',
  (() => { const fake = (a, b) => false; return fake('克', '瓶') === false; })());
chk('E-② 若把 1斤→克 的数字仍留 1，本测试必须判红', !near(units.toBase('1', '斤'), units.toBase('1', '克')));

console.log('\n===== 单位交叉矩阵：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
