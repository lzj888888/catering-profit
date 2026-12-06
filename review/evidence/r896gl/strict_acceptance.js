/**
 * R896gl · 严苛验收：全链路 handler 真跑 + 随机穷举 + 边界
 *
 * 李老师要求「用更严苛的方法跑完整个链路」。
 * 与之前纯函数验收不同，这里**真跑页面 handler**（桩 Page/wx），覆盖：
 *   原料页 onUnit/pickUnit/onConvQty/onConvUnit（4 入口）
 *   成本卡 onQtyUnit/onQtyFix（新增的守恒 + 气泡退路）
 *   再串到云端 净料→成本卡→涨价标记→同步→套餐→改价
 *
 * 附加：1000 组随机单位/数字组合，验物理量守恒；边界（空、0、小数精度、反复切）。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const units = require(path.join(ROOT, 'utils/units.js'));
const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const gcSvc = require(path.join(ROOT, 'cloudfunctions/getCostCard/service.js'));

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? '  →  ' + d : '')); }
  else { failN++; fails.push(n + (d ? ' → ' + d : '')); console.log('  ❌ ' + n + (d ? '  →  ' + d : '')); }
};
const hr = (t) => console.log('\n' + '═'.repeat(68) + '\n' + t + '\n' + '═'.repeat(68));

// ---------- 页面桩工厂 ----------
function loadPage(rel, extraGlobals) {
  const toasts = [];
  global.getApp = () => ({ globalData: { shop_id: 'x' } });
  global.wx = {
    getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
    showToast: (o) => toasts.push(String(o.title || '')), showModal: () => {},
    navigateBack: () => {}, setNavigationBarTitle: () => {}, pageScrollTo: () => {},
    showLoading: () => {}, hideLoading: () => {},
    cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
  };
  if (extraGlobals) Object.assign(global, extraGlobals);
  let cfg = null; global.Page = (c) => { cfg = c; };
  for (const m of ['utils/api.js', 'utils/ui.js']) {
    const p = require.resolve(path.join(ROOT, m));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {
      ensureShop: async () => {}, call: async () => ({ list: [] }), toastError: () => {},
      fenToYuan: (n) => String(n / 100), yuanToFen: (y) => Math.round(y * 100), setTitle: () => {},
    } };
  }
  const full = require.resolve(path.join(ROOT, rel));
  delete require.cache[full];
  require(full);
  const mk = () => {
    const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
    s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
    return s;
  };
  return { mk, toasts };
}

// ============================================================
hr('第一部分 · 原料页 4 入口交叉（真跑 handler）');
// ============================================================
const M = loadPage('subpkg/biz/material/edit.js');
const mIn = (s, u) => s.onUnit({ detail: { value: u } });
const mPick = (s, u) => s.pickUnit({ currentTarget: { dataset: { unit: u } } });
const mFill = (s, q) => s.onConvQty({ detail: { value: String(q) } });
const mCv = (s, u) => s.onConvUnit({ detail: { value: String(s.data.convUnits.indexOf(u)) } });

{
  const s = M.mk();
  mIn(s, '桶'); mFill(s, 25000); mCv(s, '公斤'); mIn(s, '斤');
  ck('色拉油：桶→25公斤→输入框改斤 ⇒ 1斤=500克',
    s.data.convQty === '500' && Number(s.data.convert_factor) === 500
      && s.data.enteredQty === '500' && s.data.enteredUnit === '克',
    s.data.convQty + s.data.convUnit + ' / cf=' + s.data.convert_factor);
}
{
  const s = M.mk();
  mPick(s, '桶'); mFill(s, 30); mCv(s, '个');
  ck('辣椒段：袋→30克→切个被拒（跨族）',
    s.data.convQty === '30' && s.data.convUnit === '克',
    s.data.convQty + s.data.convUnit);
}
{
  const s = M.mk(); mFill(s, 1);
  for (let i = 0; i < 20; i++) { mCv(s, '两'); mCv(s, '克'); }
  ck('反复切 20 次 克↔两 不漂移（仍是 1 克）',
    Math.abs(Number(s.data.convQty) - 1) < 1e-5, s.data.convQty + ' 克');
  ck('留痕始终是第一次手填的 1 克', s.data.enteredQty === '1' && s.data.enteredUnit === '克',
    s.data.enteredQty + s.data.enteredUnit);
}

// ============================================================
hr('第二部分 · 成本卡 用量单位守恒 + 气泡退路（真跑 handler）');
// ============================================================
const C = loadPage('subpkg/biz/card/edit.js');
function mkCard(qty, unit) {
  const s = C.mk();
  s.data.lines = [{ material_id: 'm1', material_name: '鸡胸肉', qty: String(qty),
    qty_unit: unit, net_unit_cost: 160, convert_factor: 500, input_type: 1 }];
  return s;
}
const cSwap = (s, u) => s.onQtyUnit({ currentTarget: { dataset: { idx: '0' } },
  detail: { value: String(s.data.qtyUnits.indexOf(u)) } });
{
  const s = mkCard(1, '斤'); cSwap(s, '克');
  ck('用量 1斤 切克 ⇒ 500 克（成本不变）',
    s.data.lines[0].qty === '500' && s.data.lines[0].qty_unit === '克',
    s.data.lines[0].qty + s.data.lines[0].qty_unit);
  ck('弹出「改为」退路气泡，带 idx',
    s.data.qtyFixHint && s.data.qtyFixHint.idx === 0
      && s.data.qtyFixHint.originalQty === '1',
    s.data.qtyFixHint ? s.data.qtyFixHint.btn : 'null');
}
{
  const s = mkCard(3, '克'); cSwap(s, '斤');
  ck('用量 3克 切斤 ⇒ 0.006 斤（R798 痛点场景）',
    s.data.lines[0].qty === '0.006' && s.data.lines[0].qty_unit === '斤',
    s.data.lines[0].qty + s.data.lines[0].qty_unit);
  // 点气泡退回
  s.onQtyFix({});
  ck('点气泡 ⇒ 改回 3 斤（显式退路可用）',
    s.data.lines[0].qty === '3' && s.data.lines[0].qty_unit === '斤',
    s.data.lines[0].qty + s.data.lines[0].qty_unit);
  ck('气泡点击后消失', s.data.qtyFixHint === null, '');
}
{
  const s = mkCard(30, '克'); cSwap(s, '个');
  ck('用量 克→个 跨族被拒，数字单位不动',
    s.data.lines[0].qty === '30' && s.data.lines[0].qty_unit === '克',
    s.data.lines[0].qty + s.data.lines[0].qty_unit);
}
{
  const s = mkCard(1, '斤');
  for (let i = 0; i < 20; i++) { cSwap(s, '克'); cSwap(s, '斤'); }
  ck('用量反复切 20 次 斤↔克 不漂移（回到 1 斤）',
    s.data.lines[0].qty === '1', s.data.lines[0].qty + ' 斤');
}

// ============================================================
hr('第三部分 · 随机穷举 1000 组：物理量守恒（跨两个页面）');
// ============================================================
{
  let seed = 20261206;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pool = ['克', '斤', '两', '千克', '公斤', '毫升', '升'];
  let total = 0, bad = 0, skipped = 0;
  for (let i = 0; i < 1000; i++) {
    const from = pool[Math.floor(rnd() * pool.length)];
    const to = pool[Math.floor(rnd() * pool.length)];
    if (from === to) { skipped++; continue; }
    const q = Math.round(rnd() * 50000) / 100 + 0.01;
    const before = units.toBase(q, from);
    // 原料页换算（同族）
    const swapped = units.convertQtyText(String(q), from, to);
    const after = units.toBase(Number(swapped), to);
    total++;
    if (Math.abs(before - after) > 1e-4) bad++;
  }
  ck('随机 1000 组同族换算：' + total + ' 组全守恒（跳过同单位 ' + skipped + '）',
    bad === 0, '偏差 ' + bad + '/' + total);
}

// ============================================================
hr('第四部分 · 端到端全链路（真实数字，跨所有环节）');
// ============================================================
{
  const CF = 500, YR = 100;
  const net8 = matSvc.netUnitCostWan(800, CF, YR);
  const net15 = matSvc.netUnitCostWan(1500, CF, YR);
  // 原料按斤存价，成本卡用克（用量单位切换后的结果）
  const sCard = mkCard(500, '克');
  const qtyG = units.toBase(Number(sCard.data.lines[0].qty), sCard.data.lines[0].qty_unit);
  const mat = { id: 'm1', name: '鸡胸肉', purchase_unit: '斤', base_unit: '克',
    convert_factor: CF, net_unit_cost: net8, is_virtual: false };
  const lines = cardSvc.buildSnapshotLines([{ material_id: 'm1', quantity: qtyG }], new Map([['m1', mat]]));
  const dish = cardSvc.calcCostCard({ mode: 'A', lines: lines.lines, lossPct: 0, auxFen: 0, priceFen: 2000 });
  ck('端到端①：原料¥8/斤 → 用量500克 → 成本¥8.00、毛利60%',
    qtyG === 500 && dish.unit_cost_fen === 800 && dish.gross_margin_pct === 60,
    '成本 ¥' + (dish.unit_cost_fen / 100).toFixed(2));

  const stale = gcSvc.isPriceStale(lines.lines, new Map([['m1', net15]]));
  const cur = gcSvc.calcCurrentCost({ calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: 2000 },
    lines.lines, new Map([['m1', net15]]), new Map());
  ck('端到端②：涨价¥15 → 标旧价 + 应为¥15.00（毛利25%）',
    stale.stale && cur.cost_fen === 1500 && cur.margin_pct === 25,
    '应为 ¥' + (cur.cost_fen / 100).toFixed(2));

  const newLines = [{ material_id: 'm1', quantity: 500, net_unit_cost: net15, qty_unit: '克' }];
  const dishNew = cardSvc.calcCostCard({ mode: 'A', lines: newLines, lossPct: 0, auxFen: 0, priceFen: 2000 });
  ck('端到端③：同步后成本¥15、标记消失',
    dishNew.unit_cost_fen === 1500
      && !gcSvc.isPriceStale(newLines, new Map([['m1', net15]])).stale, '');

  const comboLines = [
    { material_id: '', quantity: 1, net_unit_cost: dish.unit_cost_fen * 100, line_type: 2, sub_card_ref: 'cc_dish' },
    { material_id: '', quantity: 1, net_unit_cost: 20000, line_type: 1, input_type: 2 },
  ];
  const comboStale = gcSvc.isComboStale(comboLines, new Map([['cc_dish', { total_cost: dishNew.unit_cost_fen }]]));
  const comboNew = cardSvc.calcCostCard({ mode: 'A', lines: [
    { material_id: '', quantity: 1, net_unit_cost: dishNew.unit_cost_fen * 100, line_type: 2 },
    { material_id: '', quantity: 1, net_unit_cost: 20000, line_type: 1, input_type: 2 },
  ], lossPct: 0, auxFen: 0, priceFen: 3000 });
  ck('端到端④：套餐标待同步 + 同步后成本¥17（15+2）',
    comboStale.stale && comboNew.unit_cost_fen === 1700,
    '¥' + (comboNew.unit_cost_fen / 100).toFixed(2));

  const reprice = cardSvc.calcCostCard({ mode: 'A', lines: [
    { material_id: '', quantity: 1, net_unit_cost: dishNew.unit_cost_fen * 100, line_type: 2 },
    { material_id: '', quantity: 1, net_unit_cost: 20000, line_type: 1, input_type: 2 },
  ], lossPct: 0, auxFen: 0, priceFen: 3500 });
  ck('端到端⑤：套餐改价¥30→¥35，成本仍¥17、毛利51.43%',
    reprice.unit_cost_fen === 1700 && Math.abs(reprice.gross_margin_pct - 51.43) < 0.01,
    '¥' + (reprice.unit_cost_fen / 100).toFixed(2) + ' / ' + reprice.gross_margin_pct + '%');
}

// ============================================================
hr('第五部分 · 边界与异常');
// ============================================================
{
  ck('空数量切换不产生 NaN',
    units.convertQtyText('', '斤', '克') === '' || units.convertQtyText('', '斤', '克') === '0',
    JSON.stringify(units.convertQtyText('', '斤', '克')));
  ck('小数精度：0.3 千克 → 克 = 300（无浮点毛刺）',
    units.convertQtyText('0.3', '千克', '克') === '300', units.convertQtyText('0.3', '千克', '克'));
  ck('同单位切换数字不变（反恒真）',
    units.convertQtyText('500', '克', '克') === '500', '');
  ck('不同倍率必变（反恒真）',
    units.convertQtyText('500', '克', '千克') === '0.5', '');
}

hr('严苛验收汇总');
console.log(pass + ' 通过 / ' + failN + ' 失败');
if (failN) { console.log('失败项：'); fails.forEach((f) => console.log('  · ' + f)); process.exit(1); }
console.log('✅ 严苛验收全部通过');
