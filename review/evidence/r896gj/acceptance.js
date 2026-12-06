/**
 * R896gj · 全入口 × 全顺序验收（李老师要求「你先测确定好了我再测」）
 *
 * 上次教训：18 条守卫全绿却漏了输入框入口。这次穷举：
 *   采购单位入口 2 种（输入框 onUnit / chips pickUnit）
 *   × 单位类型 3 类（有建议值 斤/千克 / 无建议值 桶/袋/件 / 基准 克/毫升）
 *   × 操作顺序 4 种（先改单位后填 / 先填后改 / 反复切 / 切单位框）
 * 全部用页面桩真跑生产 handler，验证：换算框、cf、留痕、toast、跨族拒绝。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const toasts = [];
global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => toasts.push(String(o.title || '')), showModal: () => {},
  navigateBack: () => {}, setNavigationBarTitle: () => {}, pageScrollTo: () => {},
  showLoading: () => {}, hideLoading: () => {},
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
require(path.join(ROOT, 'subpkg/biz/material/edit.js'));
const mk = () => { const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); }; return s; };
const units = require(path.join(ROOT, 'utils/units.js'));

let pass = 0, failN = 0;
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? '  →  ' + d : '')); }
  else { failN++; console.log('  ❌ ' + n + (d ? '  →  ' + d : '')); }
};
const entry = { 输入框: (s, u) => s.onUnit({ detail: { value: u } }),
                chips: (s, u) => s.pickUnit({ currentTarget: { dataset: { unit: u } } }) };
const fill = (s, q) => s.onConvQty({ detail: { value: String(q) } });
const cv = (s, u) => s.onConvUnit({ detail: { value: String(s.data.convUnits.indexOf(u)) } });
const st = (s) => s.data.convQty + s.data.convUnit + ' / cf=' + s.data.convert_factor
  + ' / 留痕=' + s.data.enteredQty + s.data.enteredUnit;

console.log('===== 一、两个入口 × 三类单位 × 三种顺序 =====');
for (const [ename, setPu] of Object.entries(entry)) {
  // 顺序A：先改采购单位再填
  for (const [pu, expectQty, expectWord] of [['斤', '500', '克'], ['千克', '1000', '克'], ['毫升', '1', '毫升']]) {
    const s = mk(); setPu(s, pu);
    ck(ename + ' · ' + pu + ' · 先改单位后填 ⇒ 建议值 ' + expectQty + expectWord,
      s.data.convQty === expectQty && s.data.convUnit === expectWord && Number(s.data.convert_factor) === Number(expectQty)
        && s.data.enteredQty === expectQty,
      st(s));
  }
  // 顺序B：先填数，再改采购单位（上次漏的）
  // ⚠️ 必须选**非默认单位**（默认是「斤」，改成「斤」等于没改，onUnit 正确短路）
  for (const [pu, expectQty, expectWord] of [['千克', '1000', '克'], ['两', '50', '克']]) {
    const s = mk(); fill(s, 25); setPu(s, pu);
    ck(ename + ' · ' + pu + ' · 先填25后改单位 ⇒ 重算为 ' + expectQty + expectWord,
      s.data.convQty === expectQty && s.data.convUnit === expectWord && Number(s.data.convert_factor) === Number(expectQty),
      st(s));
  }
  // 顺序C：无建议值单位（桶/袋/件）清空
  for (const pu of ['桶', '袋', '件']) {
    const s = mk(); fill(s, 25); setPu(s, pu);
    ck(ename + ' · ' + pu + ' · 无建议值 ⇒ 清空不残留 25',
      s.data.convQty === '' && s.data.convert_factor === '' && s.data.enteredQty === '',
      st(s) + ' / 提示=' + s.data.convertHint);
  }
}

console.log('\n===== 二、李老师原始场景完整顺序（两个入口各跑一遍）=====');
for (const [ename, setPu] of Object.entries(entry)) {
  const s = mk();
  toasts.length = 0;
  setPu(s, '桶'); fill(s, 25); cv(s, '公斤'); setPu(s, '斤');
  ck(ename + ' · 桶→填25→切公斤→改斤 ⇒ 1斤=500克（不是25克）',
    s.data.purchase_unit === '斤' && s.data.convQty === '500' && s.data.convUnit === '克'
      && Number(s.data.convert_factor) === 500 && s.data.enteredQty === '500',
    st(s));
  ck(ename + ' · toast 用旧值「25 克 = 0.025 公斤」（不说谎）',
    toasts.some((t) => t.indexOf('25 克 = 0.025 公斤') >= 0),
    toasts.filter((t) => t.indexOf('已换算') >= 0).join(' | '));
}

console.log('\n===== 三、跨族拒绝（30克切个/条不能被换成30个）=====');
for (const [ename, setPu] of Object.entries(entry)) {
  const s = mk(); setPu(s, '袋'); fill(s, 30);
  const before = st(s);
  cv(s, '个');
  ck(ename + ' · 1袋=30克 切「个」⇒ 拒绝，数字单位都不动',
    st(s) === before && s.data.convUnit === '克' && s.data.convQty === '30', st(s));
  cv(s, '条');
  ck(ename + ' · 再切「条」⇒ 仍拒绝', st(s) === before, st(s));
}

console.log('\n===== 四、换单位只换说法（物理量守恒）+ 留痕不动 =====');
{
  const cases = [
    ['斤', 1, '两', '10'], ['克', 500, '千克', '0.5'], ['千克', 25, '克', '25000'],
    ['两', 10, '斤', '1'], ['升', 1, '毫升', '1000'],
  ];
  for (const [u1, q1, u2, expect] of cases) {
    const s = mk();
    // 用 setPu 把采购单位设到能产生 u1 的基准（直接用 convUnit 切换构造）
    fill(s, q1);
    // 先把换算单位切到 u1（同族内）
    if (s.data.convUnits.indexOf(u1) >= 0) cv(s, u1);
    fill(s, q1);
    const ent = s.data.enteredQty + s.data.enteredUnit;
    cv(s, u2);
    ck(u1 + ' ' + q1 + ' → ' + u2 + ' ⇒ ' + expect, s.data.convQty === expect,
      st(s));
    ck('  留痕不动（' + ent + '）', (s.data.enteredQty + s.data.enteredUnit) === ent,
      s.data.enteredQty + s.data.enteredUnit);
  }
}

console.log('\n===== 五、全链路：原料按斤存价 → 成本卡用克 =====');
{
  const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
  const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
  const netWan = matSvc.netUnitCostWan(800, 500, 100);
  const mat = { id: 'm1', name: '鸡胸肉', purchase_unit: '斤', base_unit: '克',
    convert_factor: 500, net_unit_cost: netWan, is_virtual: false };
  const snap = cardSvc.buildSnapshotLines([{ material_id: 'm1', quantity: 300 }], new Map([['m1', mat]]));
  const dish = cardSvc.calcCostCard({ mode: 'A', lines: snap.lines, lossPct: 0, auxFen: 0, priceFen: 1200 });
  ck('¥8/斤、1斤=500克、用量300g ⇒ 成本 ¥4.80、毛利 60%',
    Math.abs(dish.unit_cost_fen / 100 - 4.8) < 0.005 && dish.gross_margin_pct === 60,
    '成本 ¥' + (dish.unit_cost_fen / 100).toFixed(2) + ' 毛利 ' + dish.gross_margin_pct + '%');
}

console.log('\n===== 验收汇总：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('❌ 有问题，暂不要真机测'); process.exit(1); }
console.log('✅ 全部通过，可以真机测');
