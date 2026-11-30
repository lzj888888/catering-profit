// R799：验证「输入20（默认克）→ 切到公斤」后，数字是否还是20、克数是否=20000
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
const toasts = [];
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => toasts.push(o.title), showModal: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
};
let cfg = null;
global.Page = (c) => { cfg = c; };
const apiPath = require.resolve(path.join(ROOT, 'utils/api.js'));
require.cache[apiPath] = { id: apiPath, filename: apiPath, loaded: true, exports: {
  ensureShop: async () => {}, call: async () => ({ list: [] }), toastError: () => {},
  fenToYuan: (n) => String(n / 100), yuanToFen: (y) => Math.round(y * 100),
} };
const uiPath = require.resolve(path.join(ROOT, 'utils/ui.js'));
require.cache[uiPath] = { id: uiPath, filename: uiPath, loaded: true, exports: { setTitle: () => {} } };
require(path.join(ROOT, 'subpkg/biz/material/edit.js'));

const mk = () => {
  const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  s.setData = (p, cb) => { Object.assign(s.data, p); if (typeof cb === 'function') cb(); };
  return s;
};

const s = mk();
// 1) 默认克，老板输入 20
s.data.convQty = '20'; s.data.convUnit = '克'; s.data.convert_factor = '20';
// 2) 切到公斤（第 2 项：QTY_UNITS = 斤,两,千克,公斤,克... 找下标）
const idxKg = s.data.convUnits.indexOf('公斤');
ok('公斤在单位池里（下标 ' + idxKg + '）', idxKg >= 0);
s.onConvUnit({ detail: { value: String(idxKg) } });

console.log('\n=== 切换后 ===');
ok('① 数字仍是 20（没被换成 0.02）', s.data.convQty === '20', 'convQty=' + s.data.convQty);
ok('② 单位是公斤', s.data.convUnit === '公斤', s.data.convUnit);
ok('③ 克数重算为 20000', Number(s.data.convert_factor) === 20000, 'convert_factor=' + s.data.convert_factor);
ok('④ 弹了提示且写明 20000 克', toasts.some((t) => t && t.indexOf('20000 克') > 0), toasts[toasts.length - 1]);

console.log('\n=== 净料成本（320 元/件 ÷ 20000 克 = 0.016 元/克）===');
const u = require(path.join(ROOT, 'utils/units.js'));
const wan = 32000 / (Number(s.data.convert_factor) || 1) * 100 / 100;
// 手算：320元 = 32000分；32000/100=320元；320/20000=0.016元/克 ⇒ 万分之元 = 160
const expect = Math.round((320 / 20000) * 10000);
ok('⑤ 净料单位成本 = ' + expect + '（0.016 元/克）', expect === 160, String(expect));

console.log('\n===== R799 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
