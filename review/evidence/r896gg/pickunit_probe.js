/** R896gg · 真跑页面 handler：复现李老师报的「改采购单位后换算乱」 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const toasts = [];
global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => toasts.push(o.title), showModal: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {},
  pageScrollTo: () => {}, showLoading: () => {}, hideLoading: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
};
let cfg = null;
global.Page = (c) => { cfg = c; };
for (const mod of ['utils/api.js', 'utils/ui.js']) {
  const p = require.resolve(path.join(ROOT, mod));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {
    ensureShop: async () => {}, call: async () => ({ list: [] }), toastError: () => {},
    fenToYuan: (n) => String(n / 100), yuanToFen: (y) => Math.round(y * 100), setTitle: () => {},
  } };
}
require(path.join(ROOT, 'subpkg/biz/material/edit.js'));
const mk = () => {
  const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
  return s;
};
const show = (tag, s) => {
  console.log('  ' + tag + ':');
  console.log('    采购单位=' + s.data.purchase_unit + ' | 换算框=' + s.data.convQty + ' ' + s.data.convUnit
    + ' | convert_factor=' + s.data.convert_factor + ' 克'
    + ' | 留痕=' + s.data.enteredQty + ' ' + s.data.enteredUnit);
  console.log('    界面: ' + s.data.convertHint);
};
const pick = (s, u) => s.pickUnit({ currentTarget: { dataset: { unit: u } } });
const conv = (s, u) => s.onConvUnit({ detail: { value: String(s.data.convUnits.indexOf(u)) } });

console.log('===== 场景1 · 色拉油：桶 260元，1桶=25公斤，再改采购单位成斤 =====');
const s1 = mk();
pick(s1, '桶');
show('① 选桶', s1);
s1.onConvQty({ detail: { value: '25000' } });   // 想表达 1桶=25公斤
show('② 手填 25000克', s1);
conv(s1, '公斤');
show('③ 切到公斤（期望 25）', s1);
pick(s1, '斤');
show('④ 采购单位改成斤', s1);

console.log('\n===== 场景2 · 色拉油：改采购单位后换算系数不变 =====');
const s2 = mk();
pick(s2, '桶');
s2.onConvQty({ detail: { value: '25000' } });
show('① 桶 + 25000克', s2);
pick(s2, '斤');
show('② 改成采购单位斤', s2);
conv(s2, '斤');
show('③ 换算单位也切斤', s2);

console.log('\n===== 场景3 · 辣椒段：袋 10元，1袋=30克，再切单位 =====');
const s3 = mk();
pick(s3, '袋');
show('① 选袋', s3);
s3.onConvQty({ detail: { value: '30' } });
show('② 手填 30克', s3);
conv(s3, '个');
show('③ 切个', s3);
conv(s3, '条');
show('④ 切条', s3);
conv(s3, '升');
show('⑤ 切升', s3);
conv(s3, '公斤');
show('⑥ 切公斤', s3);
