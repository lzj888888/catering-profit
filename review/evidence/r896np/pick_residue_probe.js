/**
 * R896np · 页面桩真跑：成本卡「换原料后下方价格/规格残留」取证
 *
 * 李老师实测现象：成本卡选「生抽」下面出多少钱/多少规格，换成「鸡腿」后
 *   下面价格还是生抽的，点保存才变成鸡腿的价。
 *
 * 取证目标（不靠静态 grep，真跑生产源码 handler）：
 *   1. applyPickedMaterial(换原料) 之后，价格显示态 price_main / spec_formula
 *      是否残留旧原料值？（wxml edit.wxml:179-184 优先渲染这两个）
 *   2. 保存链路 buildCalcLines 是按 material_id 实时取 net_unit_cost，
 *      还是用行里的旧快照？（解释「保存才变鸡腿价」）
 *
 * 结论只描述事实；是否修、怎么修由三司会诊裁定。本脚本不改任何生产代码。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  [OK] ' + n + (d ? '  ->  ' + d : '')); }
  else { failN++; fails.push(n + (d ? ' -> ' + d : '')); console.log('  [XX] ' + n + (d ? '  ->  ' + d : '')); }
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
  delete require.cache[full];
  require(full);
  const mk = () => {
    const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
    s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
    s._liveTimer = null; // 不让 900ms 定时器把 liveCost 异步拖进来干扰显示态断言
    s.scheduleLive = function () {};
    return s;
  };
  return { mk, toasts };
}

// 两个差异明显的原料：生抽（毫升族/便宜） vs 鸡腿（克族/贵）
const MAT_SOY = {
  id: 'm_soy', name: '生抽', base_unit: '毫升', purchase_unit: '瓶',
  purchase_price_fen: 1200, convert_factor: 500, yield_rate: 100, net_unit_cost: 240,
};
const MAT_CHICKEN = {
  id: 'm_chicken', name: '鸡腿', base_unit: '克', purchase_unit: '斤',
  purchase_price_fen: 1600, convert_factor: 500, yield_rate: 92, net_unit_cost: 348,
};

hr('第 1 部分 · 换原料后价格显示态是否残留');
const C = loadCard();
const s = C.mk();
s.data.materials = [MAT_SOY, MAT_CHICKEN];
s.data.lines = [{
  rid: 'r1', input_type: 1, material_id: 'm_soy', material_name: '生抽',
  qty: '10', qty_unit: '毫升', net_unit_cost: 240, line_kind: 'main',
}];

// 先把「选生抽」后的显示态算出来（走生产 refreshSpecHints）
s.refreshSpecHints(s.data.lines);
const soyPriceMain = s.data.lines[0].price_main;
const soySpecFormula = s.data.lines[0].spec_formula;
console.log('  选生抽后  price_main =', JSON.stringify(soyPriceMain));
console.log('             spec_formula =', JSON.stringify(soySpecFormula));
ck('生抽 display 有 price_main（否则本取证无意义）', !!soyPriceMain, soyPriceMain);
ck('生抽 display 有 spec_formula', !!soySpecFormula, soySpecFormula);

// 用户动作：换成鸡腿（走生产 applyPickedMaterial，即 onShow 消费选择页回传的入口）
s.applyPickedMaterial(0, 'm_chicken');
const row = s.data.lines[0];
console.log('  换鸡腿后  material_name =', JSON.stringify(row.material_name));
console.log('             price_main    =', JSON.stringify(row.price_main));
console.log('             spec_formula  =', JSON.stringify(row.spec_formula));
console.log('             spec_hint     =', JSON.stringify(row.spec_hint));
console.log('             net_unit_cost =', JSON.stringify(row.net_unit_cost));

ck('原料名已换成鸡腿', row.material_name === '鸡腿', row.material_name);
ck('规格/换算说明已换成鸡腿（spec_hint 由 applyPickedMaterial 重写）',
  /鸡腿|元\/克|0\.0348|92/.test(row.spec_hint || '') && !/生抽/.test(row.spec_hint || ''), row.spec_hint);
ck('【取证点】price_main 是否残留生抽旧价',
  row.price_main === soyPriceMain, '若相等=残留生抽: ' + JSON.stringify(row.price_main));
ck('【取证点】spec_formula 是否残留生抽旧换算',
  row.spec_formula === soySpecFormula, '若相等=残留生抽: ' + JSON.stringify(row.spec_formula));
ck('【取证点】price_stale_tag 换原料后未重算（仍为空=残留）',
  !row.price_stale_tag, JSON.stringify(row.price_stale_tag));

hr('第 2 部分 · 再触发一次 refreshSpecHints 会怎样（快照240 vs 鸡腿348）');
let refreshErr = null;
try { s.refreshSpecHints(s.data.lines); } catch (e) { refreshErr = e; }
if (refreshErr) {
  console.log('  refreshSpecHints 抛错:', refreshErr.message);
}
ck('【额外取证】refreshSpecHints 在快照价≠当前价时抛 TypeError（this.baseWordOfMat 在 IIFE 丢 this）',
  !!refreshErr && /baseWordOfMat/.test(refreshErr.message), refreshErr ? refreshErr.message : 'no error');
const row2 = s.data.lines[0];
console.log('  刷新后  price_main   =', JSON.stringify(row2.price_main));
console.log('          spec_formula =', JSON.stringify(row2.spec_formula));

hr('第 3 部分 · 保存链路是否按 material_id 实时取价（解释「保存才变鸡腿价」）');
// buildCalcLines 只读源码，构造 payload 用生产函数
const s2 = C.mk();
s2.data.materials = [MAT_SOY, MAT_CHICKEN];
s2.data.lines = [{
  rid: 'r1', input_type: 1, material_id: 'm_chicken', material_name: '生抽', // 名字故意旧、id 是鸡腿
  qty: '10', qty_unit: '克', net_unit_cost: 240, line_kind: 'main', // 快照故意是生抽的 240
}];
s2.data.isEdit = false;
s2.data.cardType = '';
s2.data.calcMode = 'A';
let payloadLines = null;
try { payloadLines = s2.buildCalcLines({}); } catch (e) { console.log('  buildCalcLines 抛错:', e.message); }
console.log('  送云端的行 =', JSON.stringify(payloadLines));
ck('保存按 material_id 实时取鸡腿 net_unit_cost=348（不是行内旧快照 240）',
  Array.isArray(payloadLines) && payloadLines[0] && payloadLines[0].net_unit_cost === 348,
  payloadLines && payloadLines[0] ? 'net_unit_cost=' + payloadLines[0].net_unit_cost : 'no payload');

hr('结论');
console.log('  取证项 ' + pass + ' 通过 / ' + failN + ' 失败');
if (fails.length) { console.log('  失败项：'); fails.forEach((f) => console.log('   - ' + f)); }
console.log('  说明：第1部分 [取证点] OK ⇒ 换原料后 price_main/spec_formula 残留旧值属实；');
console.log('        第2部分额外抓到 refreshSpecHints 的 this 丢失崩溃隐患；');
console.log('        第3部分证明保存按 material_id 实时取价 ⇒ 解释「保存才变鸡腿价」。');
process.exit(failN ? 1 : 0);
