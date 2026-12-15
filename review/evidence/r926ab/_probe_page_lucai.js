// R926ab 页面真跑：套用卤菜模板 → 4行骨架；套用五香卤水料 → mode B/份/600
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 'shop_demo', shopLoaded: true } });
const store = {};
global.wx = {
  showToast: () => {}, showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  getStorageSync: (k) => store[k], setStorageSync: (k, v) => { store[k] = v; },
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  setNavigationBarTitle: () => {}, pageScrollTo: () => {}, nextTick: (fn) => fn && fn(),
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: (cb) => cb && cb([{}]) }) }) }),
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667 }),
};
require(path.join(ROOT, 'subpkg/biz/card/edit.js'));
if (!cfg) { console.log('!! Page 未捕获'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
function inst() {
  const p = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  p.setData = function (o, cb) {
    const set = (obj, k, v) => { const ps = k.split('.'); let t = obj;
      for (let i = 0; i < ps.length - 1; i++) { t[ps[i]] = t[ps[i]] || {}; t = t[ps[i]]; }
      t[ps[ps.length - 1]] = v; };
    Object.keys(o || {}).forEach((k) => set(this.data, k, o[k]));
    if (cb) cb();
  };
  return p;
}
const T = require(path.join(ROOT, 'utils/dishTemplates.js'));
console.log('\n===== ① 5 道卤菜模板套用 =====');
for (const k of ['lu_niurou', 'lu_jizhua', 'lu_dan', 'lu_dougan', 'lu_ou']) {
  const p = inst(); const tpl = T.getTemplate(k);
  p.applyTplToCard(tpl, -1, false);
  const d = p.data;
  const ok4 = d.lines.length === 4 && d.calcMode === 'A'
    && d.lines[0].qty === '500' && d.lines[0].qty_unit === '克'
    && d.lines[1].qty === '1' && d.lines[1].qty_unit === '份' && /卤水料/.test(d.lines[1].material_name)
    && d.lines.every((l) => l.input_type === 2 && !l.unit_price_yuan);
  ok(tpl.dish_name + '：4 行、卤水料 1份、价格全空', ok4, ok4 ? '' : d.lines.map((l) => l.material_name + ':' + l.qty + l.qty_unit).join(' / '));
}
console.log('\n===== ② 五香卤水料模板套用 =====');
{
  const p = inst(); const tpl = T.getTemplate('wuxiang_lushuiliao');
  p.applyTplToCard(tpl, -1, false);
  const d = p.data;
  ok('五香卤水料：calcMode=B / 单位=份 / 产出量=600 / 6 行 / 价格全空',
    d.calcMode === 'B' && d.batchUnit === '份' && d.batchOutput === '600' && d.batchUnitIdx === d.batchUnits.indexOf('份')
    && d.lines.length === 6 && d.lines.every((l) => l.input_type === 2 && !l.unit_price_yuan),
    JSON.stringify({ mode: d.calcMode, unit: d.batchUnit, out: d.batchOutput, n: d.lines.length }));
}
console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
