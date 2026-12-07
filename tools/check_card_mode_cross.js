// tools/check_card_mode_cross.js
// R896nzc · 新手/专业模式交叉 + 保存/导出基准量一致性
//
// 覆盖李老师要求的：
//   · 简单模式 / 专业模式来回切，同一份数据的试算/保存 payload 必须一致
//   · 极端数值、各种单位换算后，保存与导出用的「基准量(克)」不能漂移
//   · 导出配方卡（克数表）读的字段与保存落库字段一致（不另造一份口径）
'use strict';
const path = require('path');
const fs = require('fs');
const Module = require('module');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils/units.js'));

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };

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
if (!pageDef) { console.log('❌ 取不到 Page'); process.exit(1); }

function mkCtx() {
  const lines = [
    { input_type: 2, material_name: '鸡腿肉', qty: '1.5', qty_unit: '斤', price_unit: '斤', unit_price_yuan: '20', yield_rate: '95', line_kind: 'main', line_kind_source: 'auto', rid: 'r1' },
    { input_type: 2, material_name: '生抽', qty: '30', qty_unit: '毫升', price_unit: '升', unit_price_yuan: '12', yield_rate: '100', line_kind: 'season', line_kind_source: 'auto', rid: 'r2' },
    { input_type: 2, material_name: '鸡蛋', qty: '2', qty_unit: '个', price_unit: '个', unit_price_yuan: '1.2', yield_rate: '100', line_kind: 'main', line_kind_source: 'auto', rid: 'r3' },
  ];
  const c = {
    data: {
      lines, qtyUnits: units.QTY_UNITS.slice(), priceUnits: units.QTY_UNITS.slice(),
      cardType: '1', calcMode: 'A', inputMode: 'novice', showMore: false,
      lean: false, patchMode: false, patchFull: false,
      auxYuan: '2.5', batchOutput: 1, targetMargin: '60', lossRate: '0', isEdit: false,
      catChips: [], category: '', tags: '', comboLines: [], subCards: [],
      qtyFixHint: null, specRows: [], priceYuan: '48', card_code: '',
    },
  };
  c.setData = function (p) { Object.assign(this.data, p); };
  c.commitLines = function (l) { this.setData({ lines: l }); return l; };
  c.editLineStripPreset = pageDef.editLineStripPreset;
  c.refreshSpecHints = () => {}; c.checkAmounts = () => {}; c.scheduleLive = () => {};
  c.refreshHint = () => {}; c.refreshAuxGuide = () => {}; c.badYieldOf = () => false;
  c.fillTpl = (s, m) => String(s).replace(/\{(\w+)\}/g, (_, k) => (m && m[k]) != null ? m[k] : '');
  c.applyLean = pageDef.applyLean; c.onExpandPro = pageDef.onExpandPro;
  c.buildCalcLines = pageDef.buildCalcLines;
  return c;
}
const snap = (c) => JSON.stringify(c.data.lines.map((l) => ({ n: l.material_name, q: l.qty, u: l.qty_unit, p: l.unit_price_yuan, pu: l.price_unit })));

// ===== A. 模式来回切，数据不许漂移 =====
console.log('\n=== A. 新手 / 专业 / 补价模式交叉 ===');
const c = mkCtx();
const s0 = snap(c);
c.setData({ inputMode: 'pro', showMore: true });
chk('A-① 切专业模式不改任何行数据', snap(c) === s0);
c.setData({ inputMode: 'novice', showMore: false });
chk('A-② 切回新手模式仍不改', snap(c) === s0);
// 真跑开关
if (typeof pageDef.onExpandPro === 'function') {
  pageDef.onExpandPro.call(c);
  const afterExpand = c.data.showMore;
  pageDef.onExpandPro.call(c);
  chk('A-③ 展开/收起是真开关（showMore true→false）', afterExpand === true && c.data.showMore === false, afterExpand + '→' + c.data.showMore);
}
// 补价模式：applyLean 只能改显示，不能改行数据
if (typeof pageDef.applyLean === 'function') {
  c.setData({ patchMode: true, patchFull: false });
  pageDef.applyLean.call(c);
  chk('A-④ 补价模式（lean）不改行数据', snap(c) === s0, 'lean=' + c.data.lean);
  c.setData({ patchMode: false, patchFull: false });
  pageDef.applyLean.call(c);
  chk('A-⑤ 退出补价模式仍不改', snap(c) === s0 && c.data.lean === false);
}

// ===== B. 试算 payload 在两种模式下一致 =====
console.log('\n=== B. 试算 / 保存 payload 一致性 ===');
c.setData({ inputMode: 'novice', showMore: false });
const p1 = c.buildCalcLines();
c.setData({ inputMode: 'pro', showMore: true });
const p2 = c.buildCalcLines();
chk('B-① 同数据在新手/专业模式下 buildCalcLines 完全相同', JSON.stringify(p1) === JSON.stringify(p2), JSON.stringify(p1));
chk('B-② payload 三行都在', Array.isArray(p1) && p1.length === 3, p1 && p1.length);
const q1 = p1 && p1[0] && p1[0].quantity;
chk('B-③ 1.5 斤 → 基准量 750 克（保存/试算共用 toBase）', Math.abs(q1 - 750) < 1e-6, q1);
const q2 = p1 && p1[1] && p1[1].quantity;
chk('B-④ 30 毫升 → 基准量 30', Math.abs(q2 - 30) < 1e-6, q2);
const q3 = p1 && p1[2] && p1[2].quantity;
chk('B-⑤ 2 个（计数族 1:1）→ 2', Math.abs(q3 - 2) < 1e-6, q3);
chk('B-⑥ 全部 quantity 是有限正数（无 NaN/Infinity/负值）',
  p1.every((l) => isFinite(l.quantity) && l.quantity > 0), JSON.stringify(p1.map((l) => l.quantity)));

// ===== C. 换算后保存量守恒 =====
console.log('\n=== C. 换单位前后保存量守恒 ===');
const rows = units.QTY_UNITS.filter((u) => !units.isCrossFamily('斤', u));
let bad = 0;
for (const next of rows) {
  const cc = mkCtx();
  const beforeQty = cc.data.lines[0].qty, beforeUnit = cc.data.lines[0].qty_unit;
  const baseBefore = units.toBase(beforeQty, beforeUnit);
  pageDef.onQtyUnit.call(cc, { currentTarget: { dataset: { idx: 0 } }, detail: { value: String(units.QTY_UNITS.indexOf(next)) } });
  const pl = cc.buildCalcLines();
  const afterQty = pl && pl[0] && pl[0].quantity;
  if (!isFinite(afterQty) || Math.abs(afterQty - baseBefore) > 1e-5) bad++;
}
chk('C-① 1.5 斤换成所有同族单位后，保存量仍是 750 克', bad === 0, rows.length + ' 种单位 / ' + bad + ' 例失败');

// ===== D. 导出侧口径（克数表）与保存字段一致 =====
console.log('\n=== D. 配方卡导出口径 ===');
const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const SAVE = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const RECIPE = fs.readFileSync(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'), 'utf8');
chk('D-① 保存前统一走 units.toBase（页面不算倍率）', /qtyBase\s*=\s*units\.toBase\(l\.qty,\s*l\.qty_unit\)/.test(SAVE));
chk('D-② 导出侧按 line_kind 分段（与保存的 line_kind 同源）', /resolveKind|line_kind/.test(RECIPE));
chk('D-③ 克数表导出只读云端已存卡，不重走页面模式（模式不可能影响导出）',
  /exportData/.test(fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/index.js'), 'utf8')) && /m3_recipe_detail/.test(fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/index.js'), 'utf8')));

console.log('\n===== 模式交叉与保存导出：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
