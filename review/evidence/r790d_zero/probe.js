// R790d 行为探针：commitLines 是否真的维护 hasFilledLine（成本 0 提示的开关）
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: () => {}, showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  navigateTo: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {},
  getSystemInfoSync: () => ({ windowWidth: 375 }), vibrateShort: () => {}, pageScrollTo: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
};
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/card/edit.js'));

const mk = () => {
  const self = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  self.setData = (p) => Object.assign(self.data, p);
  self.scheduleLive = () => {};   // 只测 hasFilledLine，不触发试算
  self.refreshHint = () => {};
  return self;
};
const L = (name, qty) => ({ rid: 'r' + Math.random(), input_type: 1, material_id: '', material_name: name, qty: String(qty), qty_unit: 'g', line_kind: 'main' });

const a = mk();
ok('① 初始未填 ⇒ hasFilledLine=false（空表单不弹提示）', a.data.hasFilledLine === false, String(a.data.hasFilledLine));

a.commitLines([L('', '')]);
ok('② 只有空行 ⇒ 仍 false', a.data.hasFilledLine === false, String(a.data.hasFilledLine));

a.commitLines([L('豆腐', '100')]);
ok('③ 填了名字+用量 ⇒ true', a.data.hasFilledLine === true, String(a.data.hasFilledLine));

const b = mk();
b.commitLines([L('', '50')]);
ok('④ 只填了用量没填名字 ⇒ 也算 true（老板确实填了东西）', b.data.hasFilledLine === true, String(b.data.hasFilledLine));

console.log('\n===== R790d 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
