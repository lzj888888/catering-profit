/** R896gi · 完整复现李老师原始描述（按他说的操作顺序，输入框入口） */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => console.log('    [toast] ' + (o.title || '')), showModal: () => {},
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
const show = (tag, s) => console.log('  ' + tag + ': 采购=' + s.data.purchase_unit
  + ' | 换算=' + s.data.convQty + s.data.convUnit
  + ' | cf=' + s.data.convert_factor
  + ' | 留痕=' + s.data.enteredQty + s.data.enteredUnit
  + '\n      提示: ' + s.data.convertHint);
const onUnit = (s, u) => s.onUnit({ detail: { value: u } });          // 输入框
const pick = (s, u) => s.pickUnit({ currentTarget: { dataset: { unit: u } } }); // chips
const conv = (s, u) => s.onConvUnit({ detail: { value: String(s.data.convUnits.indexOf(u)) } });
const fill = (s, q) => s.onConvQty({ detail: { value: String(q) } });

console.log('===== 李老师的原始顺序（输入框入口）：色拉油 =====');
const s = mk();
onUnit(s, '桶'); fill(s, 25); show('① 采购桶、填 25（框里是克）', s);
conv(s, '公斤'); show('② 切公斤 → 期望 25 公斤？', s);
onUnit(s, '斤'); show('③ 采购单位输入框改斤 → 期望重算', s);
conv(s, '斤'); show('④ 换算单位也切斤', s);

console.log('\n===== 对照：chips 入口同样顺序 =====');
const s2 = mk();
pick(s2, '桶'); fill(s2, 25); show('① 采购桶、填 25', s2);
conv(s2, '公斤'); show('② 切公斤', s2);
onUnit(s2, '斤'); show('③ 输入框改斤', s2);
