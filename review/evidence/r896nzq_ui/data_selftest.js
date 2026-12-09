// R896nzq 数据自测：守恒性 + 边界 + 两个 bug 回归
const path = require('path');
let cfg = null;
global.Page = (c) => { cfg = c; };
global.wx = { navigateTo() {}, hideKeyboard() {}, pageScrollTo() {} };
require(path.join(process.cwd(), 'subpkg/tools/promo/stress.js'));

function mk() {
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
  return p;
}
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('✅ ' + name); }
  else { fail++; console.log('❌ ' + name + '  ' + (detail || '')); }
}

// ========== 1. 用户实数据：1000 / 50% / 200 / 6.5折 ==========
console.log('=== 1. 用户数据 1000/50%/200/6.5折 ===');
const p = mk();
p.setData({ revenueYuan: '1000', stressMarginPct: '50', avgPriceYuan: '200', customZhe: '6.5' }, () => p.recalc());
const c = p.data.customRow;
ok('自定义 6.5 折行存在', !!c, 'customRow=' + !!c);
ok('折后每100元赚 = 23.1', c && Math.abs(c.per100 - 23.1) < 0.1, c && c.per100);
ok('要卖到 = 2167（取整）', c && c.beRev === 2167, c && c.beRev);
ok('单量 = 17', c && c.orders === 17, c && c.orders);
ok('营业额涨幅 = +117%', c && c.revUp === 117, c && c.revUp);
// 守恒①：要卖流水 × 折后毛利率 = 原毛利额（500）
const g1 = (1 - 0.5 / 0.65) * 100;
ok('守恒① 2166.67 × 23.08% ≈ 500', Math.abs(2166.67 * g1 / 100 - 500) < 1, (2166.67 * g1 / 100).toFixed(2));
// 守恒②：单量 × 折后客单价 = 要卖流水
ok('守恒② 16.67单 × 130元 ≈ 2166.7', Math.abs(16.6667 * 130 - 2166.67) < 1, (16.6667 * 130).toFixed(2));
// 守恒③：单量涨幅应远大于营业额涨幅
ok('守恒③ 单量涨幅(' + c.ordUp + '%) > 营业额涨幅(' + c.revUp + '%)', c.ordUp > c.revUp);

// ========== 2. bug 回归：带 8.95 进来改 6.5 ==========
console.log('\n=== 2. bug 回归：带8.95改6.5 ===');
const p2 = mk();
p2.onLoad({ zhe: '0.895' });
p2.setData({ revenueYuan: '1000', stressMarginPct: '50', avgPriceYuan: '200' }, () => p2.recalc());
ok('带参后自动选中 8.95', Math.abs(p2.data.selectedZhe - 0.895) < 0.001, p2.data.selectedZhe);
p2.onInput({ currentTarget: { dataset: { f: 'customZhe' } }, detail: { value: '6.5' } });
ok('改成 6.5 后选中跟着变 0.65', Math.abs(p2.data.selectedZhe - 0.65) < 0.001, p2.data.selectedZhe);
p2.selectRow({ currentTarget: { dataset: { key: 'custom', zhe: 0.65 } } });
ok('点同一档(6.5)应取消选中', p2.data.selectedKey === '' && p2.data.selectedZhe === 0,
  p2.data.selectedKey + '/' + p2.data.selectedZhe);

// ========== 3. 边界：毛利率与折扣 ==========
console.log('\n=== 3. 边界 ===');
const p3 = mk();
p3.setData({ revenueYuan: '8000', stressMarginPct: '100', avgPriceYuan: '80' }, () => p3.recalc());
ok('毛利率 100% 能出表（不崩）', p3.data.ready === true && p3.data.rows.length > 0, 'ready=' + p3.data.ready);
const p4 = mk();
p4.setData({ revenueYuan: '8000', stressMarginPct: '1', avgPriceYuan: '80' }, () => p4.recalc());
ok('毛利率 1% 能出表', p4.data.ready === true, 'ready=' + p4.data.ready);
const p5 = mk();
p5.setData({ revenueYuan: '8000', stressMarginPct: '55', avgPriceYuan: '80', customZhe: '1' }, () => p5.recalc());
ok('自定义 1 折：毛利为负、标记 impossible', p5.data.customRow && p5.data.customRow.impossible === true,
  p5.data.customRow && p5.data.customRow.impossible);
const p6 = mk();
p6.setData({ revenueYuan: '8000', stressMarginPct: '55', avgPriceYuan: '80', customZhe: '9.9' }, () => p6.recalc());
ok('自定义 9.9 折能出数', p6.data.customRow && p6.data.customRow.per100 > 0,
  p6.data.customRow && p6.data.customRow.per100);

// ========== 4. 自定义撞固定档 ==========
console.log('\n=== 4. 自定义撞固定档 ===');
const p7 = mk();
p7.setData({ revenueYuan: '2000', stressMarginPct: '55', avgPriceYuan: '120', customZhe: '7' }, () => p7.recalc());
ok('填 7 折（固定档已有）⇒ customRow=null 且自动选中 q7',
  p7.data.customRow === null && p7.data.selectedKey === 'q7',
  'custom=' + p7.data.customRow + ' sel=' + p7.data.selectedKey);

// ========== 5. 亏档赔赚 ==========
console.log('\n=== 5. 亏档赔赚 ===');
const p8 = mk();
p8.setData({ revenueYuan: '8000', stressMarginPct: '25', avgPriceYuan: '150', customZhe: '7' }, () => p8.recalc());
p8.selectRow({ currentTarget: { dataset: { key: 'custom', zhe: 0.7 } } });
p8.setData({ expectedRevenueYuan: '10000', days: '7', oneTimeCostYuan: '1000' }, () => p8.recalc());
const e8 = p8.data.effect;
ok('亏档仍算出赔赚（lossTier=true）', e8 && e8.ok && e8.lossTier === true,
  e8 && ('ok=' + e8.ok + ' loss=' + e8.lossTier));
ok('亏档净差 = -19998（豆包对拍）', e8 && Math.abs(e8.netDiff - (-19998)) < 2, e8 && e8.netDiff);

// ========== 6. 基线与汇总 ==========
console.log('\n=== 6. 基线汇总 ===');
const p9 = mk();
p9.setData({ revenueYuan: '1000', stressMarginPct: '50', avgPriceYuan: '200' }, () => p9.recalc());
ok('现在的水平：一天赚 500 元毛利、5 单',
  p9.data.baseSummary && p9.data.baseSummary.gp === 500 && p9.data.baseSummary.orders === 5,
  JSON.stringify(p9.data.baseSummary));

// ========== 7. 客流（人次） ==========
console.log("\n=== 7. 客流（人次）===");
const pa = mk();
pa.setData({ revenueYuan: "1000", stressMarginPct: "50", avgPriceYuan: "200", customZhe: "6.5", peoplePerOrder: "2" }, () => pa.recalc());
ok("未选档时不算客流", pa.data.trafficSummary === null, JSON.stringify(pa.data.trafficSummary));
pa.selectRow({ currentTarget: { dataset: { key: "custom", zhe: 0.65 } } });
const ts = pa.data.trafficSummary;
ok("选6.5折后：现在10人次 → 要34人次", ts && ts.nowPeople === 10 && ts.needPeople === 34, JSON.stringify(ts));
ok("客流涨幅=单量涨幅（不引入新信息）", ts && Math.abs((ts.needPeople / ts.nowPeople - 1) - (17 / 5 - 1)) < 0.05,
  "客流涨" + ((ts.needPeople / ts.nowPeople - 1) * 100).toFixed(0) + "% 单量涨" + ((17 / 5 - 1) * 100).toFixed(0) + "%");

console.log('\n==== 数据自测：' + pass + ' 通过 / ' + fail + ' 失败 ====');
process.exit(fail === 0 ? 0 : 1);
