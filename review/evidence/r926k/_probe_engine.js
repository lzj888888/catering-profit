// R926k 审计探针：require 生产引擎真跑，不抄算法、不手算。
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const S = require(path.join(ROOT, 'cloudfunctions/getDishReview/service.js'));
const { normalizeDishName } = require(path.join(ROOT, 'cloudfunctions/getDishReview/common.js'));
const { toMonth } = require(path.join(ROOT, 'cloudfunctions/getDishReview/cx_utilTime.js'));
const dh = require(path.join(ROOT, 'utils/lossSummary.js'));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' — ' + detail : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('===== R926k 引擎实跑审计 =====');

// ---- 场景 1：7 道菜，含负毛利 / 0 销量 / 未匹配 / 重名 ----
const sales = [
  { dish_key: '宫保鸡丁', qty: 120, amount: 480000, platform: 'pos', biz_date: '2026-12-01' },
  { dish_key: '红烧肉', qty: 80, amount: 520000, platform: 'pos', biz_date: '2026-12-01' },
  { dish_key: '小面', qty: 200, amount: 300000, platform: 'pos', biz_date: '2026-12-02' },
  { dish_key: '凉皮', qty: 30, amount: 60000, platform: 'pos', biz_date: '2026-12-02' },
  { dish_key: '亏本汤', qty: 55, amount: 110000, platform: 'pos', biz_date: '2026-12-03' },
  { dish_key: '赠品菜', qty: 0, amount: 0, platform: 'pos', biz_date: '2026-12-03' },
  { dish_key: '没卡的菜', qty: 44, amount: 176000, platform: 'pos', biz_date: '2026-12-04' },
];
const d = new Date('2026-12-01T00:00:00Z');
const cards = [
  { card_code: 'C1', version: 1, name: '宫保鸡丁', total_cost: 1800, created_at: d, sell_price_fen: 4000 },
  { card_code: 'C2', version: 1, name: '红烧肉', total_cost: 4000, created_at: d, sell_price_fen: 6500 },
  { card_code: 'C3', version: 1, name: '小面', total_cost: 900, created_at: d, sell_price_fen: 1500 },
  { card_code: 'C4', version: 1, name: '凉皮', total_cost: 800, created_at: d, sell_price_fen: 2000 },
  { card_code: 'C5', version: 1, name: '亏本汤', total_cost: 3000, created_at: d, sell_price_fen: 2000 },
  { card_code: 'C6', version: 1, name: '赠品菜', total_cost: 500, created_at: d, sell_price_fen: 0 },
];
const deps = { normalizeDishName, toMonth };
const r = S.buildDishReview(sales, cards, deps);

console.log('\n--- 场景1 自造数据实跑输出 ---');
console.log('  dine_in行数=' + (r.dine_in || []).length + ' unmatched=' + (r.unmatched || []).length +
  ' noCost=' + (r.noCost || []).length + ' zeroQty=' + (r.zeroQty || []).length + ' dupNames=' + (r.dupNames || []).length);
(r.dine_in || []).forEach(x => console.log('   ' + x.name + ' qty=' + x.qty + ' cm=' + x.cmFen + ' margin=' + x.marginPct + '%'));

check('1-① 总数不丢：7 行销量都有归属', (r.dine_in || []).length + (r.unmatched || []).length +
  (r.noCost || []).length + (r.zeroQty || []).length >= 7,
  'dineIn=' + (r.dine_in || []).length + ' other=' + ((r.unmatched || []).length + (r.noCost || []).length + (r.zeroQty || []).length));
check('1-② 没卡的菜进未匹配', (r.unmatched || []).some(x => String(x.name).indexOf('没卡') >= 0));
check('1-③ 0 销量菜不静默丢（zeroQty 或 noCost 可见）',
  (r.zeroQty || []).length > 0 || (r.noCost || []).length > 0 || (r.dine_in || []).some(x => x.qty === 0),
  'zeroQty=' + (r.zeroQty || []).length);
check('1-④ 负毛利菜算出负毛利率', (r.dine_in || []).some(x => x.marginPct != null && x.marginPct < 0),
  (r.dine_in || []).filter(x => x.marginPct < 0).map(x => x.name + ':' + x.marginPct).join(','));
check('1-④b 毛利率落在合理区间（|margin|<=100%，造数单位正确的自检）',
  (r.dine_in || []).every(x => x.marginPct == null || Math.abs(x.marginPct) <= 100),
  (r.dine_in || []).map(x => x.name + ':' + x.marginPct).join(','));
check('1-⑤ totals 存在且金额非负', !!(r.totals) && Number(r.totals.amountFen || 0) >= 0,
  JSON.stringify(r.totals || {}).slice(0, 120));

// ---- 场景 2：M1 红字同源对拍（lossSummary 用同一 dine_in）----
const ls = dh.buildLossSummary(r.dine_in || [], false);
console.log('\n--- 场景2 lossSummary（M1 红字）实跑 ---');
console.log('  ' + JSON.stringify(ls));
const engineLoss = (r.dine_in || []).filter(x => x.marginPct != null && x.marginPct < 0).length;
check('2-① M1 红字的 M 与引擎负毛利行数一致', ls.m === engineLoss, 'lossSummary.m=' + ls.m + ' engine=' + engineLoss);
check('2-② N<3 不出句（样本不足保护）', dh.buildLossSummary([r.dine_in[0]], false).text === '');
check('2-③ truncated 不出句', dh.buildLossSummary(r.dine_in || [], true).text === '');

// ---- 场景 3：空数据不崩 ----
let emptyOk = true, emptyErr = '';
try { const e = S.buildDishReview([], [], deps); emptyOk = !!(e && e.totals); }
catch (err) { emptyOk = false; emptyErr = err.message; }
check('3-① 空销量+空卡不抛异常', emptyOk, emptyErr || 'ok');

// ---- 场景 4：口径单源扫描（M3/M1/导出有没有第二套硬编码）----
const fs = require('fs');
const files = [
  'pages/m3/dishreview/index.js', 'utils/lossSummary.js', 'utils/marginAlert.js',
  'cloudfunctions/getDishReview/service.js',
];
let hardcoded = [];
files.forEach(f => {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const lines = src.split('\n');
  lines.forEach((ln, i) => {
    const code = ln.replace(/\/\/.*$/, '');   // 剥注释：文献里提到同源口径不算第二套实现
    if (/marginPct\s*<\s*0/.test(code) && !/isLossMaking/.test(code)) hardcoded.push(f + ':' + (i + 1) + ' ' + code.trim().slice(0, 70));
  });
});
console.log('\n--- 场景4 "亏"的口径硬编码扫描 ---');
console.log('  ' + (hardcoded.length ? hardcoded.join('\n  ') : '零命中（全走 isLossMaking 单源）'));
check('4-① 无第二套 marginPct<0 硬编码', hardcoded.length === 0, hardcoded.length + ' 处');

console.log('\n===== 探针结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
