/**
 * R896nr · 守卫：标准配方卡导出（纯函数 + 源码级契约）
 *
 * 为什么守（后果，不是推测）：
 *   - 未付费若只隐藏列 ⇒ Excel「取消隐藏」即可白拿付费数据（付费点失效）；
 *   - 付费列若写入显示态旧价（P0 bug）⇒ 用户核对到假价格；
 *   - 调料若合并成一行 ⇒ 看不到单项价，违背「露价核对」硬需求；
 *   - 汇总若把逐项调料再加一次兜底 ⇒ 成本翻倍；
 *   - 词表副本漂移 ⇒ 云端分类与前端不一致，区块错乱。
 *
 * 判据（全部真跑纯函数，不模拟）：
 *   V-① 词表与 utils/lineKind.js 逐正则同源（防漂移）
 *   V-② inferKind 关键样本：生抽→season、五花肉→main、油酥花生米→main、成品牛油底料→semi
 *   V-③ 分区：season/pack→other；main/aux/semi→main
 *   V-④ 未付费：付费列物理写「付费解锁」，不写任何价格数值；汇总无成本数值
 *   V-⑤ 付费：8 列数值齐全，单位换算正确（净料单价万分→元、采购价分→元）
 *   V-⑥ 行成本 = 用量 × 净料单价（与 saveCostCard 引擎同口径）
 *   V-⑦ 调料逐项全露（不合并），主辅料/调料两个区块标题都在
 *   V-⑧ 汇总兜底不重复：调料合计 = 逐项调料行成本之和（兜底默认 0）
 *   V-⑨ 新鲜度：>90 天标红文案、≤90 天普通提示、无日期不提示
 *   V-⑩ index.js 真的新开 scope 分支且未付费路径物理不写付费数值（源码级）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const R = require(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'));

let pass = 0, failN = 0;
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' · ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' · ' + detail : '')); }
}

console.log('=== V-① 词表与前端同源 ===');
const FE = fs.readFileSync(path.join(ROOT, 'utils/lineKind.js'), 'utf8');
for (const k of ['SEASON_RE', 'AUX_RE', 'SEMI_RE', 'PACK_RE', 'FOOD_CORE_RE']) {
  const m = FE.match(new RegExp('const ' + k + ' = (/[^;]+/);'));
  ck('词表 ' + k + ' 逐字同源', !!m && String(R[k]) === m[1], m ? m[1].slice(0, 40) + '…' : '前端未找到');
}

console.log('\n=== V-② 推断样本 ===');
ck('生抽→调料', R.inferKind('生抽') === 'season', R.inferKind('生抽'));
ck('五花肉→主料', R.inferKind('五花肉') === 'main', R.inferKind('五花肉'));
ck('油酥花生米→主料（食材主体词优先）', R.inferKind('油酥花生米') === 'main', R.inferKind('油酥花生米'));
ck('成品牛油底料→半成品（SEMI 优先）', R.inferKind('成品牛油底料') === 'semi', R.inferKind('成品牛油底料'));
ck('青椒→辅料（不是调料）', R.inferKind('青椒') === 'aux', R.inferKind('青椒'));
ck('番茄酱→调料（后缀优先）', R.inferKind('番茄酱') === 'season', R.inferKind('番茄酱'));

console.log('\n=== V-③ 区块归类 ===');
ck('season→other', R.sectionOf('season') === 'other');
ck('pack→other', R.sectionOf('pack') === 'other');
ck('main→main', R.sectionOf('main') === 'main');
ck('semi→main（主体成本）', R.sectionOf('semi') === 'main');

// 固定样本：五花肉 200g（净料单价 0.03 元/g）+ 生抽 20ml（0.024 元/ml）+ 盐 5g（0.01 元/g）
const card = { name: '干锅花菜', card_code: 'GC001', version: 2,
  price_list: 3800, total_cost: 980, gross_margin_pct: 74.2, updated_at: '2026-11-01T00:00:00Z' };
const lines = [
  { material_name: '五花肉', brand_spec: '冷鲜', quantity: 200, purchase_unit: '克', purchase_price: 300, yield_rate: '95', net_unit_cost: 300 },
  { material_name: '生抽', brand_spec: '500ml', quantity: 20, purchase_unit: '毫升', purchase_price: 1200, yield_rate: '100', net_unit_cost: 240 },
  { material_name: '盐', brand_spec: '', quantity: 5, purchase_unit: '克', purchase_price: 300, yield_rate: '100', net_unit_cost: 100 },
];
const base = { card, lines, stamp: Date.parse('2026-12-07T00:00:00Z'), dataDate: '2026-11-01', exportDate: '2026-12-07' };

console.log('\n=== V-④ 未付费物理不写 ===');
const free = R.buildRecipeCard(Object.assign({}, base, { paid: false }));
const freeSheet = R.buildRecipeSheets(free, Object.assign({}, base, { paid: false }))[0];
const flatFree = JSON.stringify(freeSheet.rows);
ck('付费占位存在', flatFree.includes('付费解锁'), '占位');
ck('付费列不写净料单价数值(0.03)', !flatFree.includes(0.03), '无 0.03');
// 精确检查：逐行第 7/8 列（净料单价/行成本）必须是占位文字，不是数字
ck('所有原料行付费列均为占位（区块标题行除外）',
  free.body.filter((r) => !String(r[0]).startsWith('【')).every((r) => r[6] === '付费解锁' && r[7] === '付费解锁'),
  JSON.stringify(free.body.filter((r) => !String(r[0]).startsWith('【')).map((r) => [r[0], r[6], r[7]])));
ck('汇总无成本数值', !flatFree.includes('食材成本合计(元)'), '汇总未写');
ck('免费仍含投料名', flatFree.includes('五花肉') && flatFree.includes('生抽'));

console.log('\n=== V-⑤⑥ 付费数值与单位换算 ===');
const paid = R.buildRecipeCard(Object.assign({}, base, { paid: true }));
ck('净料单价 300 万分之元 → 0.03 元/g', paid.body[1][6] === 0.03, String(paid.body[1][6]));
ck('采购价 300 分 → 3 元', paid.body[1][4] === 3, String(paid.body[1][4]));
ck('行成本 200×0.03 = 6 元', paid.body[1][7] === 6, String(paid.body[1][7]));
ck('生抽行成本 20×0.024 = 0.48 元', Math.abs(paid.body[3][7] - 0.48) < 1e-9, String(paid.body[3][7]));

console.log('\n=== V-⑦ 调料逐项露 + 区块 ===');
ck('主辅料区块标题', JSON.stringify(paid.body).includes('【主辅料】'));
ck('调料区块标题', JSON.stringify(paid.body).includes('【调料/其他】'));
ck('生抽逐项在（未合并）', paid.body.some((r) => r[0] === '生抽'));
ck('盐逐项在（未合并）', paid.body.some((r) => r[0] === '盐'));
ck('分区计数 主辅料1/调料2', paid.sections.main === 1 && paid.sections.other === 2, JSON.stringify(paid.sections));

console.log('\n=== V-⑧ 汇总兜底不重复 ===');
const seasonSum = Number(paid.summary.find((r) => r[0] === '调料/零散料合计(元)')[1]);
ck('调料合计 = 0.48+0.05 = 0.53（未重复加兜底）', Math.abs(seasonSum - 0.53) < 1e-9, String(seasonSum));
const total = Number(paid.summary.find((r) => r[0] === '食材成本合计(元)')[1]);
ck('食材合计 = 主辅料6 + 调料0.53 = 6.53', Math.abs(total - 6.53) < 1e-9, String(total));

console.log('\n=== V-⑧b 与生产引擎算术对拍 ===');
const ENG = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const engine = ENG.calcCostCard({ mode: 'A', lines: [
  { quantity: 200, net_unit_cost: 300 }, { quantity: 20, net_unit_cost: 240 }, { quantity: 5, net_unit_cost: 100 },
], auxFen: 0, lossPct: 0 });
ck('标准卡合计 ≡ 生产引擎 unit_cost_fen（不是另一份算法）',
  Math.abs(total - engine.unit_cost_fen / 100) < 0.005,
  '标准卡 ' + total.toFixed(2) + ' / 引擎 ' + (engine.unit_cost_fen / 100).toFixed(2));

console.log('\n=== V-⑨ 新鲜度提示 ===');
ck('staleDays 计算正确（11-01→12-07 = 36 天）', paid.staleDays === 36, 'staleDays=' + paid.staleDays);
const staleSheet = JSON.stringify(R.buildRecipeSheets(paid, base)[0]);
ck('≤90 天普通提示（不标红）', staleSheet.includes('超过 30 天') && !staleSheet.includes('超过 90 天'));
const veryOld = R.buildRecipeCard(Object.assign({}, base, { paid: true, stamp: Date.parse('2026-12-07T00:00:00Z') + 100 * 86400000 }));
ck('>90 天标红', veryOld.staleDays > 90 && JSON.stringify(R.buildRecipeSheets(veryOld, base)[0]).includes('超过 90 天'));

console.log('\n=== V-⑩ 源码契约 ===');
const IDX = fs.readFileSync(path.join(ROOT, 'cloudfunctions/exportData/index.js'), 'utf8');
ck('index.js 有 m3_recipe_detail scope', IDX.includes("m3_recipe_detail"), 'scope');
ck('index.js 引入了 recipeCard 模块', /require\(['"]\.\/recipeCard['"]\)/.test(IDX));
ck('付费档位靠 recipePaid 决定写入', /paid:\s*recipePaid/.test(IDX), 'paid=recipePaid');
ck('recipePaid 来自 hasFeature', /recipePaid\s*=\s*isRecipeCard\s*\?\s*await hasFeature/.test(IDX));

console.log('\n结果：' + pass + ' 通过 / ' + failN + ' 失败');
process.exit(failN ? 1 : 0);
