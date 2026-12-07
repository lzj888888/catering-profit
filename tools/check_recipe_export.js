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

console.log('\n=== V-⑪ 克数表（R896ns）：零价格 + 口径 + 单位按族 ===');
// 克数表是给厨房看的纸：只写放多少，一分钱都不能有。
const gramBase = {
  card: { name: '鱼香肉丝', calc_mode: 1 },
  lines: [
    { material_name: '猪里脊', brand_spec: '冷鲜', quantity: 150, purchase_unit: '斤', base_unit: '克' },
    { material_name: '生抽', brand_spec: '500ml', quantity: 15, purchase_unit: '瓶', base_unit: '毫升' },
    { material_name: '鸡蛋', quantity: 2, purchase_unit: '个', base_unit: '个' },
    { material_name: '盐', quantity: 3, purchase_unit: '克', base_unit: '克' },
  ],
};
const gA = R.buildGramCard(gramBase);
const gFlat = JSON.stringify(gA.body.concat(gA.header));
ck('⑪-1 克数表表头只有 3 列（原料名/用量/单位）', R.GRAM_HEADER.length === 3, R.GRAM_HEADER.join('|'));
ck('⑪-2 零价格：表头与行内无「采购单价/净料单价/该行成本/毛利率/净料率」',
  !/采购单价|净料单价|该行成本|毛利率|净料率/.test(gFlat));
ck('⑪-3 零金额：不出现 4 位以上小数（万分快照痕迹）', !/\d\.\d{4,}/.test(gFlat));
ck('⑪-4 单份卡口径 =「每份用量」', gA.scopeLabel === '每份用量', gA.scopeLabel);
ck('⑪-5 生抽 15 毫升（base_unit 优先，不因采购单位「瓶」印成「个」）',
  gA.body.some((r) => r[0] === '生抽（500ml）' && r[1] === 15 && r[2] === '毫升'),
  JSON.stringify(gA.body.find((r) => String(r[0]).indexOf('生抽') === 0)));
ck('⑪-6 鸡蛋 2 个（不被印成「克」）',
  gA.body.some((r) => r[0] === '鸡蛋' && r[1] === 2 && r[2] === '个'));
ck('⑪-7 盐归【调料】段（词表推断生效）', (() => {
  const i = gA.body.findIndex((r) => String(r[0]) === '【调料】');
  const j = gA.body.findIndex((r) => r[0] === '盐');
  return i >= 0 && j > i;
})());
ck('⑪-8 分段标题行存在（主料/调料）', /【主料】/.test(gFlat) && /【调料】/.test(gFlat));

console.log('\n=== V-⑫ 整锅口径（防厨房按一份量投料） ===');
const gB = R.buildGramCard({
  card: { name: '卤味', calc_mode: 2, batch_output: 40 },
  lines: [{ material_name: '盐', quantity: 500, purchase_unit: '克', base_unit: '克' }],
});
ck('⑫-1 整锅卡口径含「一锅出 40 份」', /整锅投料量（一锅出 40 份）/.test(gB.scopeLabel), gB.scopeLabel);
ck('⑫-2 整锅卡**不**标「每份用量」', gB.scopeLabel.indexOf('每份') < 0);
ck('⑫-3 盐仍是 500（**未**被除以 40 摊成单份 12.5）', gB.body.some((r) => r[0] === '盐' && r[1] === 500),
  JSON.stringify(gB.body));
ck('⑫-4 缺 batch_output 时按 1 兜底不崩', (() => {
  const t = R.buildGramCard({ card: { name: 'x', calc_mode: 2 }, lines: [{ material_name: '盐', quantity: 5, base_unit: '克' }] });
  return /一锅出 1 份/.test(t.scopeLabel);
})());

console.log('\n=== V-⑬ 分类：手选优先（R626 防覆盖） ===');
// 🔴 为什么必须用「手选 main + 名字是调料」这个样本：
//   若只测「手选 season」，legacy 分支（k!=='main' ⇒ 返回 k）也会给出 season ——
//   两条路径同答案，**manual 分支被禁用也测不出来**（变异测试实测：禁掉 manual 后守卫仍全绿）。
//   只有「手选 main」能区分：manual ⇒ main；legacy/猜 ⇒ season。
const kManualMain = R.resolveKind({ material_name: '生抽', line_kind: 'main', line_kind_source: 'manual' });
ck('⑬-1 手选「生抽=主料」被尊重（legacy 会猜成 season ⇒ 必须返回 main）',
  kManualMain === 'main', kManualMain);
const kManualSeason = R.resolveKind({ material_name: '葱', line_kind: 'season', line_kind_source: 'manual' });
ck('⑬-1b 手选「葱=调料」被尊重（不按名猜成辅料）', kManualSeason === 'season', kManualSeason);
const kAuto = R.resolveKind({ material_name: '葱', line_kind: '', line_kind_source: 'auto' });
ck('⑬-2 未分类+auto ⇒ 按名推断（葱→aux）', kAuto === 'aux', kAuto);
const kLegacy = R.resolveKind({ material_name: '生抽', line_kind: 'season' });
ck('⑬-3 旧数据非 main ⇒ 视为手选', kLegacy === 'season', kLegacy);
const kLegacyMain = R.resolveKind({ material_name: '生抽', line_kind: 'main' });
ck('⑬-4 旧数据 main ⇒ 按名推断（生抽→season，历史默认值不可信）', kLegacyMain === 'season', kLegacyMain);
ck('⑬-5 历史缺陷已修：出厂值不再是 main（源码级）', (() => {
  const src = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  const fn = (src.match(/function emptyLine\(\)[^\n]*/) || [''])[0];
  return fn.indexOf("line_kind: ''") >= 0 && fn.indexOf('line_kind_source') >= 0 && fn.indexOf("line_kind: 'main'") < 0;
})());
ck('⑬-6 手选写 manual（源码级：pickKind 打标记）', (() => {
  const src = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  return /line_kind_source:\s*'manual'/.test(src);
})());

console.log('\n=== V-⑭ 词表/单位与前端单源一致（防漂移） ===');
const unitsSrc = fs.readFileSync(path.join(ROOT, 'utils/units.js'), 'utf8');
ck('⑭-1 FAMILY_BASE_WORD 三族与 utils/units.js 同源',
  /weight:\s*'克'/.test(unitsSrc) && /volume:\s*'毫升'/.test(unitsSrc) && /count:\s*'个'/.test(unitsSrc)
  && R.FAMILY_BASE_WORD.weight === '克' && R.FAMILY_BASE_WORD.volume === '毫升' && R.FAMILY_BASE_WORD.count === '个');
ck('⑭-2 UNIT_FAMILY 逐键同源', (() => {
  const m = unitsSrc.match(/const UNIT_FAMILY = \{[\s\S]*?\};/);
  if (!m) return false;
  const keys = Object.keys(R.UNIT_FAMILY);
  return keys.every((k) => new RegExp("'" + k + "':\\s*'" + R.UNIT_FAMILY[k] + "'").test(m[0]));
})(), Object.keys(R.UNIT_FAMILY).join(','));

console.log('\n=== V-⑮ 源码契约：template 分流 + 不破坏旧入口 ===');
ck('⑮-1 index.js 解析 template 且缺省为 cost',
  /recipeTemplate\s*=.*===\s*'gram'.*:\s*'cost'/.test(IDX), 'recipeTemplate = ... === gram ? gram : cost');
ck('⑮-2 gram 分支走 buildGramCard（不是复用含价卡）', /buildGramCard/.test(IDX));
ck('⑮-3 cost 分支仍走 buildRecipeCard（含价卡不回归）', /buildRecipeCard/.test(IDX));
ck('⑮-4 saveCostCard 快照落 base_unit（克数表单位正确的前提）', (() => {
  const svc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'), 'utf8');
  return /base_unit:\s*mat\.base_unit/.test(svc);
})());
ck('⑮-5 落库不再把空 line_kind 兜成 main（否则推断永远失效）', (() => {
  const idxSrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/index.js'), 'utf8');
  const valSrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'), 'utf8');
  // 全仓该链四层（validate → buildSnapshotLines → 手工行拼装 → 落库）都不许再有 `|| 'main'`
  return !/line_kind:\s*ln\.line_kind\s*\|\|\s*'main'/.test(idxSrc)
    && !/lineKind\s*=\s*rawKind\s*\|\|\s*'main'/.test(valSrc);
})(), '四层接缝都查');
ck('⑮-6 前端两个导出入口都在（克数表 + 成本卡）',
  /onExportGram/.test(fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/index.js'), 'utf8')));
// R896ns 审计补：老卡（无 base_unit 快照）必须现查原料档案补齐，否则「瓶装酱油→15个」。
ck('⑮-7 老卡缺 base_unit 时现查 shop_material 补齐（源码级）', (() => {
  const missing = IDX.match(/const missing = rawLines\.filter\([\s\S]{0,200}?base_unit/);
  const query = IDX.match(/da\.listAll\('shop_material'/);
  const fill = IDX.match(/l\.base_unit = m\.base_unit/);
  return !!(missing && query && fill);
})(), 'missing → listAll(shop_material) → 回填');
ck('⑮-8 含价成本卡也标口径（两家定案"同一渲染逻辑"，首版只做了克数表）', (() => {
  const src = fs.readFileSync(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'), 'utf8');
  // 🔴 必须把范围**限定在 buildRecipeSheets 函数体内**到下一个顶层 function 为止。
  //   首版写成 slice(indexOf('function buildRecipeSheets')) ⇒ 一直读到文件末尾，
  //   把 buildGramCard/buildGramSheets 里的字样也算进来 ⇒ 删掉成本卡口径行守卫仍全绿（实测假守卫）。
  const start = src.indexOf('function buildRecipeSheets');
  if (start < 0) return false;
  const rest = src.slice(start + 10);
  const nextFn = rest.indexOf('\nfunction ');
  const body = nextFn >= 0 ? rest.slice(0, nextFn) : rest;
  return body.indexOf('用量口径') >= 0
    && /整锅投料量（一锅出/.test(body)
    && /每份用量/.test(body);
})(), '限定函数体');

console.log('\n结果：' + pass + ' 通过 / ' + failN + ' 失败');
process.exit(failN ? 1 : 0);
