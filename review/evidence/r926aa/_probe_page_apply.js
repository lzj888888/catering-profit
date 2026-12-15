// R926aa 页面真跑：套用新火锅模板 → calcMode/B、batchUnit/batchOutput 是否自动带出且保存载荷含 batch_unit
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 'shop_demo', shopLoaded: true } });
const toasts = [];
const store = {};
global.wx = {
  showToast: (o) => toasts.push(o), showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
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

// 轻量实例：保留方法、data 浅拷贝 + setData 支持点路径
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
const tests = [
  ['niuyou_diliao', '自制牛油底料', 'B', '斤', '10'],
  ['huoguo_you', '自制火锅油', 'B', '斤', '60'],
  ['chongqing_daguo', '重庆火锅打锅', 'A', null, null],
  ['fanqie_diliao', '自制番茄底料', 'B', '斤', '10'],
  ['yangrou_tang', '自制羊肉汤', 'B', '毫升', '40000'],
  ['zizhi_lajiaoyou', '自制辣椒油', 'B', '斤', '9'],
  ['fuhe_tiaoweiyou', '自制复合调味油', 'B', '毫升', '2500'],
];
console.log('===== R926aa 页面真跑：套用模板 → 批量预制单位自动带出 =====');
for (const [key, name, mode, unit, out] of tests) {
  const p = inst();
  const tpl = T.getTemplate(key);
  p.applyTplToCard(tpl, -1, false);
  const d = p.data;
  const cond = d.calcMode === mode && d.name === name
    && (mode === 'B' ? (d.batchUnit === unit && String(d.batchOutput) === out && d.batchUnitIdx === d.batchUnits.indexOf(unit)) : true)
    && d.lines.length === tpl.lines.length && d.lines.every((l) => l.input_type === 2 && !l.unit_price_yuan);
  ok(name + '：calcMode=' + d.calcMode + (mode === 'B' ? ' / 单位=' + d.batchUnit + ' / 产出量=' + d.batchOutput : '') + ' / 行数=' + d.lines.length, cond,
    cond ? '' : JSON.stringify({ mode: d.calcMode, name: d.name, unit: d.batchUnit, out: d.batchOutput, n: d.lines.length }));
}
// 打锅模板行：是手工行（无价格预填）——底料/油/汤待老板从档案选
{
  const p = inst();
  p.applyTplToCard(T.getTemplate('chongqing_daguo'), -1, false);
  ok('打锅模板：12 行手工行、价格全空（R138 红线）', p.data.lines.length === 12 && p.data.lines.every((l) => !l.unit_price_yuan), p.data.lines.map((l) => l.material_name).slice(0, 3).join('/'));
}
console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
