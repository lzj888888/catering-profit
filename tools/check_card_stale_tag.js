/**
 * R896v · 守卫：成本卡列表必须标出「这张卡是按旧价算的」
 *
 * 为什么守（实测后果，不是推测）：
 *   巴沙鱼 10 元 → 100 元（一件 20kg），净料 0.0005 → 0.005 元/克。
 *   酸菜鱼用 300g：卡上还是 300×0.0005 = **0.15 元**，实际该是 **1.50 元**。
 *   老板在列表扫一眼看到 0.15，按它定价 ⇒ 每份亏 1.35 元，且**零提示**。
 *   列表是**决策界面**（扫一眼判断要不要调价），显示旧数据不标注 = 误导性决策依据。
 *
 * 判据（全部真跑，不模拟）：
 *   V-① 纯函数 isPriceStale：原料涨价 ⇒ true（反恒假）
 *   V-② 原料没变 ⇒ false（**反恒真**：防"什么都标旧价"也判绿）
 *   V-③ 原料查不到当前价 ⇒ false（fail-closed：无法比较时不能瞎标）
 *   V-④ 手工行（input_type=2）跳过
 *   V-⑤ 套餐子卡行（line_type=2）跳过
 *   V-⑥ 只比净料单位成本，不比采购价（换算变了净料价没变 ⇒ 不标，防误报）
 *   V-⑦ 云函数真的调用该纯函数（不是两份逻辑各写一遍）
 *   V-⑧ 原料表与明细行**并行取**（不为了这个标记多一次串行往返）
 *   V-⑨ 前端 wxml 渲染 staleTag 且绑在 price_stale 上
 *   V-⑩ 标记**点不动**（不是 button，没有 catchtap）—— 重算必须先看差异
 *   V-⑪ 标记是琥珀色不是红色（"价格过期"≠"数据坏了"）
 *   V-⑫ 同名分量：多个原料变价时 names 最多 3 个（防提示过长）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const { isPriceStale } = require(path.join(ROOT, 'cloudfunctions', 'getCostCard', 'service.js'));

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const M = (obj) => new Map(Object.entries(obj));

console.log('===== V · 成本卡「旧价」标记 =====');

// V-① 原料涨价 ⇒ 标
const r1 = isPriceStale([{ material_id: 'a', net_unit_cost: 500, material_name: '巴沙鱼' }], M({ a: 5000 }));
ck('V-① 原料涨价（0.0005→0.005 元/克）⇒ 标旧价', r1.stale === true, 'stale=' + r1.stale + ' names=' + r1.names.join(','));

// V-② 反恒真
const r2 = isPriceStale([{ material_id: 'a', net_unit_cost: 500 }], M({ a: 500 }));
ck('V-② 反恒真：原料没变 ⇒ 不标（防"一律标旧价"也判绿）', r2.stale === false, 'stale=' + r2.stale);

// V-③ fail-closed
const r3 = isPriceStale([{ material_id: 'gone', net_unit_cost: 500 }], M({}));
ck('V-③ 原料已删/查不到当前价 ⇒ 不标（无法比较不瞎标）', r3.stale === false, 'stale=' + r3.stale);

// V-④ 手工行
const r4 = isPriceStale([{ input_type: 2, net_unit_cost: 999, material_id: 'a' }], M({ a: 500 }));
ck('V-④ 手工行（input_type=2）⇒ 跳过（它没有原料档案）', r4.stale === false, 'stale=' + r4.stale);

// V-⑤ 套餐子卡行
const r5 = isPriceStale([{ line_type: 2, material_id: 'a', net_unit_cost: 500 }], M({ a: 5000 }));
ck('V-⑤ 套餐子卡行（line_type=2）⇒ 跳过（成本来自子卡）', r5.stale === false, 'stale=' + r5.stale);

// V-⑥ 只比净料价
const r6 = isPriceStale([{ material_id: 'a', net_unit_cost: 700, purchase_price: 100 }], M({ a: 700 }));
ck('V-⑥ 换算率变了但净料价没变 ⇒ 不标（不比采购价，防误报）', r6.stale === false, 'stale=' + r6.stale);

// V-⑦ 云函数真的调纯函数
const idxSrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions', 'getCostCard', 'index.js'), 'utf8');
ck('V-⑦ 云函数调用 isPriceStale（不是两份逻辑各写一遍）',
  /isPriceStale\(out\.lines, curNetByMat\)/.test(idxSrc), '');

// V-⑧ 并行取（不为这个标记多一次串行往返）
ck('V-⑧ 原料表与明细行并行取（Promise.all，不增加串行往返）',
  /Promise\.all\(\[[\s\S]{0,200}shop_cost_card_line[\s\S]{0,200}shop_material/.test(idxSrc), '');
ck('V-⑧ 原料当前净料价只取一次（不逐卡查 = 无 N+1）',
  (idxSrc.match(/listAll\('shop_material'/g) || []).length === 1, 'count=' + (idxSrc.match(/listAll\('shop_material'/g) || []).length);

// V-⑨ 前端渲染
const wxml = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'card', 'index.wxml'), 'utf8');
ck('V-⑨ 列表页渲染 staleTag 且绑在 price_stale 上',
  /wx:if="\{\{item\.price_stale\}\}"[\s\S]{0,80}\{\{t\.staleTag\}\}/.test(wxml), '');

// V-⑩ 点不动
const staleLine = (wxml.match(/<[^\n]*price_stale[^\n]*/) || [''])[0];
ck('V-⑩ 标记是 <text> 且无 catchtap（点不动，重算要先看差异）',
  /^<text/.test(staleLine.trim()) && !/catchtap|bindtap/.test(staleLine), staleLine.trim().slice(0, 80));

// V-⑪ 琥珀不红
const wxss = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'card', 'index.wxss'), 'utf8');
const staleCss = (wxss.match(/\.tag-stale\s*\{[^}]*\}/) || [''])[0];
ck('V-⑪ 标记用琥珀色（"价格过期"不是"数据坏了"），不用红色系',
  staleCss.length > 0 && !/#(e74c3c|c0392b|ff0000|f00)\b/i.test(staleCss), staleCss.replace(/\s+/g, ' ').slice(0, 70));

// V-⑫ names 截断
const many = [
  { material_id: 'a', net_unit_cost: 1, material_name: '一' },
  { material_id: 'b', net_unit_cost: 1, material_name: '二' },
  { material_id: 'c', net_unit_cost: 1, material_name: '三' },
  { material_id: 'd', net_unit_cost: 1, material_name: '四' },
];
const r12 = isPriceStale(many, M({ a: 9, b: 9, c: 9, d: 9 }));
ck('V-⑫ 多个原料变价 ⇒ names 最多 3 个（防提示过长）', r12.stale && r12.names.length === 3, 'names=' + r12.names.join(','));

console.log('\n===== 成本卡旧价标记守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
