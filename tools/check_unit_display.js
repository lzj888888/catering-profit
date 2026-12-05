/**
 * R896j · 净料成本的单位词必须跟着原料的**基准单位**走（李老师实测：生抽毫升被显示成克）
 *
 * 为什么必须守：净料成本 = 单价 ÷ 换算 ÷ 出成率，单位是「元/基准单位」。
 *   基准单位有 3 个：重量→克、体积→毫升、计数→个。
 *   改前所有文案硬写「元/克」⇒ 生抽（毫升）、鸡蛋（个）都按克显示，老板按克理解差几十倍，
 *   而且界面完全看不出错。
 *
 * 判据（全部 require 生产代码真跑，不模拟）：
 *   D-① 文案层：matNetCostOf(毫升/个/克) 三族各自正确
 *   D-② 成本卡公式句：matSpecHintOf / matSpecFormulaOf 收尾单位随族
 *   D-③ 涨价提示 matPriceStaleTag 单位随族
 *   D-④ 批量回显 matBatchPriceLine 单位随族
 *   D-⑤ baseWordOf 分族表正确（斤/公斤/克→克；毫升/升→毫升；瓶/件→个）
 *   D-⑥ 导入的原料 base_unit 与显示单位一致（端到端）
 *   D-⑦ 反恒真：三族必须给出**不同**结果（防"全返回克也算通过"）
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils', 'units.js'));
const { TERMS } = require(path.join(ROOT, 'miniprogram', 'i18n', 'terms.js'));
const batch = require(path.join(ROOT, 'subpkg', 'biz', 'material', 'materialBatch.js'));

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

console.log('===== D · 净料成本单位词（随原料计量族） =====');

// D-① 文案层
ck('D-① 毫升 ⇒ 净料单位成本（元/毫升）', TERMS.card.matNetCostOf('毫升') === '净料单位成本（元/毫升）', TERMS.card.matNetCostOf('毫升'));
ck('D-① 个 ⇒ 净料单位成本（元/个）', TERMS.card.matNetCostOf('个') === '净料单位成本（元/个）', TERMS.card.matNetCostOf('个'));
ck('D-① 克 ⇒ 净料单位成本（元/克）', TERMS.card.matNetCostOf('克') === '净料单位成本（元/克）', TERMS.card.matNetCostOf('克'));

// D-② 成本卡公式句
const hint = TERMS.card.matSpecHintOf('380', '桶', '5000', '100', '0.0760', '毫升');
const formula = TERMS.card.matSpecFormulaOf('360', '98', '0.4252', '个');
ck('D-② matSpecHintOf 毫升收尾', /元\/毫升$/.test(hint), hint);
ck('D-② matSpecFormulaOf 个收尾', /元\/个$/.test(formula), formula);

// D-③ 涨价提示
const stale = TERMS.card.matPriceStaleTag('生抽', '0.08', '0.076', '毫升');
ck('D-③ matPriceStaleTag 带毫升（两处都带）', (stale.match(/元\/毫升/g) || []).length === 2, stale);

// D-④ 批量回显
const pl = TERMS.card.matBatchPriceLine('12', '瓶', '98', '0.0245', '毫升');
ck('D-④ matBatchPriceLine 毫升收尾', /净料 0\.0245 元\/毫升$/.test(pl), pl);

// D-⑤ 分族表
ck('D-⑤ 斤/公斤/克 → 克', units.baseWordOf('斤') === '克' && units.baseWordOf('公斤') === '克' && units.baseWordOf('克') === '克',
  [units.baseWordOf('斤'), units.baseWordOf('公斤'), units.baseWordOf('克')].join('/'));
ck('D-⑤ 毫升/升 → 毫升', units.baseWordOf('毫升') === '毫升' && units.baseWordOf('升') === '毫升',
  [units.baseWordOf('毫升'), units.baseWordOf('升')].join('/'));
ck('D-⑤ 瓶/件/箱 → 个', units.baseWordOf('瓶') === '个' && units.baseWordOf('件') === '个' && units.baseWordOf('箱') === '个',
  [units.baseWordOf('瓶'), units.baseWordOf('件'), units.baseWordOf('箱')].join('/'));

// D-⑥ 端到端：导入的原料 base_unit 与显示一致
const E2E = [
  ['生抽\t桶装\t桶\t380\t5000ml\t100', '毫升', 5000],
  ['料酒\t瓶装\t瓶\t12\t500ml\t98', '毫升', 500],
  ['鸡蛋\t箱装\t件\t150\t360个\t98', '个', 360],
  ['巴沙鱼\t箱装\t件\t195\t20kg\t95', '克', 20000],
  ['土豆\t\t斤\t3.5\t\t100', '克', 500],
];
for (const [t, expBase, expCf] of E2E) {
  const r = batch.parsePaste(t, '斤', '').rows[0];
  const name = r.row.name;
  const disp = units.baseWordOf(r.row.base_unit || r.row.purchase_unit);
  ck('D-⑥ ' + name + ' base=' + expBase + ' 且显示=' + expBase,
    r.row.base_unit === expBase && disp === expBase && r.row.convert_factor === expCf,
    'base=' + r.row.base_unit + ' 显示=' + disp + ' cf=' + r.row.convert_factor);
}

// D-⑦ 反恒真：三族输出必须互不相同（防"全返回克"也判绿）
const three = [TERMS.card.matNetCostOf('克'), TERMS.card.matNetCostOf('毫升'), TERMS.card.matNetCostOf('个')];
ck('D-⑦ 反恒真：克/毫升/个 三个标签互不相同', new Set(three).size === 3, three.join(' | '));

console.log('\n===== 净料成本单位词守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
