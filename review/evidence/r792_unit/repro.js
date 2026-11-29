// R792 复现：老板把「1件=10000个」改成「1件=250克」保存后，为什么又变回「个」
// 判读：
//   · convUnit 若被算成「个」而库里存的是 250 ⇒ 老板填的"克"没有被记住（根因：库无 base_unit 字段）
//   · baseWordOf('件') 恒为「个」⇒ 只要采购单位还是"件"，回填单位永远是"个"
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

const u = require(path.join(ROOT, 'utils/units.js'));
const apiPath = require.resolve(path.join(ROOT, 'utils/api.js'));
const FAKE = { list: [] };
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    ensureShop: async () => {}, call: async () => FAKE, toastError: () => {},
    fenToYuan: (n) => (Number(n) / 100).toFixed(2), yuanToFen: (y) => Math.round(Number(y) * 100),
  },
};
const uiPath = require.resolve(path.join(ROOT, 'utils/ui.js'));
require.cache[uiPath] = { id: uiPath, filename: uiPath, loaded: true, exports: { setTitle: () => {} } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = { getStorageSync: () => '', setStorageSync: () => {}, showToast: () => {}, showModal: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {} };
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/material/edit.js'));

const mk = () => {
  const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  s.setData = (p, cb) => { Object.assign(s.data, p); if (typeof cb === 'function') cb(); };
  return s;
};

console.log('=== 缺陷前提（单源函数）===');
ok('① baseWordOf(件) === 个 ⇒ 采购单位是"件"时，基准单位被强行当成"个"',
  u.baseWordOf('件') === '个', 'baseWordOf(件)=' + u.baseWordOf('件'));
ok('② 库表没有 convert_unit / base_unit 字段 ⇒ 老板选的"克"无处可存',
  (function () {
    const cols = require('fs').readFileSync(path.join(ROOT, 'cloudfunctions/initDb/collections.js'), 'utf8');
    return !/shop_material[\s\S]{0,3000}base_unit/.test(cols);
  })());

console.log('\n=== 复现：库里已存 1件=250（她改完保存后的值）===');
FAKE.list = [{ id: 'm1', name: '豆腐', purchase_unit: '件', convert_factor: 250, purchase_price_fen: 500, yield_rate: 100, category: 'other' }];
(async () => {
  const s = mk();
  s.data.id = 'm1'; s.data.isEdit = true;
  await s.load();
  console.log('  回填结果：convQty=' + s.data.convQty + ' convUnit=' + s.data.convUnit + ' convert_factor=' + s.data.convert_factor);
  ok('③ 老数据（无 base_unit）仍回落「个」—— 兼容，不改历史',
    String(s.data.convQty) === '250' && s.data.convUnit === '个', s.data.convQty + ' ' + s.data.convUnit);

  const cardEdit = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  ok('④ 成本卡判跨族已改用基准单位（不再单看采购单位⇒不再误报单位不符）',
    cardEdit.indexOf('const base = m.base_unit ||') >= 0
    && cardEdit.indexOf('isCrossFamily(base, qu)') >= 0);

  console.log('\n=== 修复后：库里带 base_unit="克" ===');
  FAKE.list = [{ id: 'm2', name: '豆腐', purchase_unit: '件', base_unit: '克', convert_factor: 250, purchase_price_fen: 500, yield_rate: 100, category: 'other' }];
  const s2 = mk();
  s2.data.id = 'm2'; s2.data.isEdit = true;
  await s2.load();
  ok('⑤ 老板填的「250 克」回来仍是「250 克」（修复生效）', String(s2.data.convQty) === '250' && s2.data.convUnit === '克', s2.data.convQty + ' ' + s2.data.convUnit);

  console.log('\n===== R792 复现：' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail === 0 ? 0 : 1);
})();
