/**
 * R896np 补充取证：李老师的追问——
 * 「红烧肉建卡时没写主料辅料，做半份时价值/价格怎么判？」
 *
 * 核心怀疑：emptyLine() 出厂 line_kind='main'，isUnset('main')=false，
 * 故 applyPickedMaterial 的 inferLineKind 自动推断**永远不触发**，
 * ⇒ 老板不手点，所有行都是 main ⇒ 半份时调料跟着 ×0.5 减半。
 *
 * 同时真跑 calcBom 云端，对拍「全 main」与「正确分类」两种半份成本差异。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { inferLineKind, isUnset } = require(path.join(ROOT, 'utils/lineKind.js'));
const calcSvc = require(path.join(ROOT, 'cloudfunctions/calcBom/service.js'));
const SD = require(path.join(ROOT, 'cloudfunctions/calcBom/cx_specDerive.js'));

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  [OK] ' + n + (d ? '  ->  ' + d : '')); }
  else { failN++; fails.push(n); console.log('  [XX] ' + n + (d ? '  ->  ' + d : '')); }
};
const hr = (t) => console.log('\n' + '='.repeat(66) + '\n' + t + '\n' + '='.repeat(66));

function loadCard() {
  const toasts = [];
  global.getApp = () => ({ globalData: { shop_id: 'x' } });
  global.wx = {
    getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
    showToast: (o) => toasts.push(String(o.title || '')), showModal: () => {},
    navigateBack: () => {}, navigateTo: () => {}, setNavigationBarTitle: () => {},
    pageScrollTo: () => {}, showLoading: () => {}, hideLoading: () => {},
    cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
  };
  let cfg = null; global.Page = (c) => { cfg = c; };
  for (const m of ['utils/api.js', 'utils/ui.js']) {
    const p = require.resolve(path.join(ROOT, m));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {
      ensureShop: async () => {}, call: async () => ({ list: [] }), toastError: () => {},
      fenToYuan: (n) => String(n / 100), yuanToFen: (y) => Math.round(y * 100), setTitle: () => {},
    } };
  }
  const full = require.resolve(path.join(ROOT, 'subpkg/biz/card/edit.js'));
  delete require.cache[full]; require(full);
  const mk = () => {
    const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
    s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
    s.scheduleLive = function () {};
    return s;
  };
  return { mk, toasts };
}

hr('第 1 部分 · 新建行选原料后 line_kind 到底是什么');
ck('isUnset("main") 为 false（默认 main 被当成「老板选过」）', isUnset('main') === false);
ck('inferLineKind("生抽") 本应是 season', inferLineKind('生抽') === 'season', inferLineKind('生抽'));
ck('inferLineKind("盐") 本应是 season', inferLineKind('盐') === 'season', inferLineKind('盐'));

const C = loadCard();
const s = C.mk();
// 模拟「新建一张卡，机器预置的空行」（emptyLine 出厂态）
s.data.lines = [{
  rid: 'r1', input_type: 1, material_id: '', material_name: '', qty: '',
  qty_unit: '克', line_kind: 'main',   // ← emptyLine() 的出厂值
}];
s.data.materials = [
  { id: 'm1', name: '生抽', base_unit: '毫升', purchase_unit: '瓶', purchase_price_fen: 1200,
    convert_factor: 500, yield_rate: 100, net_unit_cost: 240 },
  { id: 'm2', name: '五花肉', base_unit: '克', purchase_unit: '斤', purchase_price_fen: 3000,
    convert_factor: 500, yield_rate: 95, net_unit_cost: 632 },
];
s.applyPickedMaterial(0, 'm1');  // 选生抽
console.log('  新建空行选「生抽」后 line_kind =', JSON.stringify(s.data.lines[0].line_kind));
console.log('  （inferLineKind 本应给 season）');
ck('【核心】新建行选生抽，line_kind 仍是 main（自动推断未触发）',
  s.data.lines[0].line_kind === 'main', s.data.lines[0].line_kind);

// 对照：如果出厂是 undefined，推断就会触发
const s2 = C.mk();
s2.data.lines = [{ rid: 'r2', input_type: 1, material_id: '', material_name: '', qty: '', qty_unit: '克', line_kind: undefined }];
s2.data.materials = s.data.materials;
s2.applyPickedMaterial(0, 'm1');
console.log('  若出厂 line_kind=undefined，选生抽后 =', JSON.stringify(s2.data.lines[0].line_kind));
ck('对照：line_kind 未设时推断能触发（证明推断函数本身没坏）',
  s2.data.lines[0].line_kind === 'season', s2.data.lines[0].line_kind);

hr('第 2 部分 · 云端真跑：全 main vs 正确分类，半份成本差多少');
// 一道菜：五花肉 500g(632万/基准) + 生抽 20ml(240) —— 半份
// 场景 A：老板没填分类，全 main ⇒ 半份 coef main=0.5 ⇒ 全 ×0.5
// 场景 B：正确分类 ⇒ 五花肉 main×0.5，生抽 season×1（调料不减半）
const fullLines = [
  { quantity: 500, net_unit_cost: 632, line_kind: 'main' },   // 五花肉
  { quantity: 20, net_unit_cost: 240, line_kind: 'main' },    // 生抽（被误标 main）
];
const rightLines = [
  { quantity: 500, net_unit_cost: 632, line_kind: 'main' },
  { quantity: 20, net_unit_cost: 240, line_kind: 'season' },  // 生抽正确分类
];
function halfCost(lines) {
  const coef = SD.findPreset('half').coef;             // main .5 aux .7 season 1
  const d = SD.deriveSpec(lines, 0, coef);             // 生产派生单源
  const r = calcSvc.calcCostCard({ lines: d.lines, auxYuan: d.auxFen, mode: 'A',
    loss_pct: 0, batch_output: 1 });
  return r;
}
const a = halfCost(fullLines);
const b = halfCost(rightLines);
console.log('  全 main  半份单份成本 =', a.unit_cost_fen + ' 分');
console.log('  正确分类半份单份成本 =', b.unit_cost_fen + ' 分');
ck('【核心】全 main 的半份成本 < 正确分类（调料被错误减半 ⇒ 成本低估）',
  a.unit_cost_fen < b.unit_cost_fen,
  a.unit_cost_fen + ' < ' + b.unit_cost_fen + '，差 ' + (b.unit_cost_fen - a.unit_cost_fen) + ' 分');
console.log('  说明：半份售价是老板自己填的(spec_prices)，系统只算该售价下的成本/毛利 + 建议价。');
console.log('\n  取证项 ' + pass + ' 通过 / ' + failN + ' 失败');
process.exit(failN ? 1 : 0);
