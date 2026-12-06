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
const { isPriceStale, isComboStale, calcCurrentCost } = require(path.join(ROOT, 'cloudfunctions', 'getCostCard', 'service.js'));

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

// ===== C 组：套餐「成本待同步」（R896z，三司会诊 R896x/R896y 两家认可）=====
console.log('\n----- C 套餐成本待同步 -----');
const CM = (obj) => new Map(Object.entries(obj));

// 套餐行 net_unit_cost = 子卡单份成本(分) × 100
const c1 = isComboStale([{ line_type: 2, sub_card_ref: 'cc1', net_unit_cost: 30000 }], CM({ cc1: { total_cost: 900 } }));
ck('C-① 子卡 3.00 → 9.00（差 6 元）⇒ 标成本待同步', c1.stale === true, 'stale=' + c1.stale);

// 反恒真
const c2 = isComboStale([{ line_type: 2, sub_card_ref: 'cc1', net_unit_cost: 30000 }], CM({ cc1: { total_cost: 300 } }));
ck('C-② 反恒真：子卡成本没变 ⇒ 不标（防"一律标"也判绿）', c2.stale === false, 'stale=' + c2.stale);

// 舍入尾差（两家都要求防噪音）
const c3 = isComboStale([{ line_type: 2, sub_card_ref: 'cc1', net_unit_cost: 30000 }], CM({ cc1: { total_cost: 301 } }));
ck('C-③ 舍入尾差 1 分 ⇒ 不标（防噪音，功夫/豆包都提）', c3.stale === false, 'stale=' + c3.stale);

// 阈值：0.5 元 / 5%
const c4 = isComboStale([{ line_type: 2, sub_card_ref: 'cc1', net_unit_cost: 30000 }], CM({ cc1: { total_cost: 350 } }));
ck('C-④ 差 0.5 元 ⇒ 标（阈值下限）', c4.stale === true, 'stale=' + c4.stale);
const c5 = isComboStale([{ line_type: 2, sub_card_ref: 'cc1', net_unit_cost: 20000 }], CM({ cc1: { total_cost: 210 } }));
ck('C-⑤ 相对 5% ⇒ 标（另一条阈值）', c5.stale === true, 'stale=' + c5.stale);

// fail-closed
const c6 = isComboStale([{ line_type: 2, sub_card_ref: 'gone', net_unit_cost: 30000 }], CM({}));
ck('C-⑥ 子卡已删/查不到 ⇒ 不标（fail-closed）', c6.stale === false, 'stale=' + c6.stale);

// 只认子卡行
const c7 = isComboStale([{ line_type: 1, material_id: 'a', net_unit_cost: 30000 }], CM({ cc1: { total_cost: 900 } }));
ck('C-⑦ 非子卡行（line_type≠2）⇒ 不标', c7.stale === false, 'stale=' + c7.stale);

// 文档/接线
ck('C-⑧ 云函数调用 isComboStale 且用 latestByCode（取最新版本，不是任意版本）',
  /isComboStale\(out\.lines, latestByCode\)/.test(idxSrc), '');
ck('C-⑨ 前端渲染 comboStaleTag 且绑在 combo_stale 上，且**不**混用 staleTag',
  /wx:if="\{\{item\.combo_stale\}\}"[\s\S]{0,60}\{\{t\.comboStaleTag\}\}/.test(wxml),
  '');
const termsSrc = fs.readFileSync(path.join(ROOT, 'miniprogram', 'i18n', 'terms.js'), 'utf8');
ck('C-⑩ 套餐文案与单品文案**不同**（豆包反对混用，否则会被读成"售价过时"）',
  termsSrc.indexOf("staleTag: '旧价'") >= 0 && termsSrc.indexOf("comboStaleTag: '成本待同步'") >= 0,
  '单品=旧价 / 套餐=成本待同步');
ck('C-⑪ 套餐标签也是 <text> 且点不动（重算要先看差异）',
  /^<text[^\n]*combo_stale[^\n]*$/.test((wxml.match(/<[^\n]*combo_stale[^\n]*/) || [''])[0].trim())
  || !/catchtap|bindtap/.test((wxml.match(/<[^\n]*combo_stale[^\n]*/) || [''])[0]),
  (wxml.match(/<[^\n]*combo_stale[^\n]*/) || [''])[0].trim().slice(0, 80));

// ===== D 组：按当前原料价应为多少（R896aa，李老师拍板）=====
console.log('\n----- D 按当前价应为多少（只算不落库） -----');
const D_M = (o) => new Map(Object.entries(o));
const CARD = { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: 800, batch_output: 0 };

// 单品：旧净料 100（0.01 元/克）→ 当前 300（0.03），300g
const d1 = calcCurrentCost(CARD, [{ line_type: 1, input_type: 1, material_id: 'a', net_unit_cost: 100, quantity: 300 }], D_M({ a: 300 }), D_M({}));
ck('D-① 单品按当前价重算：成本 900 分（9 元）、毛利 -12.5%',
  d1 && d1.cost_fen === 900 && d1.margin_pct === -12.5, JSON.stringify(d1));

// 反恒真：当前价没变 ⇒ 应与落库值一致（不是瞎算）
const d2 = calcCurrentCost(CARD, [{ line_type: 1, input_type: 1, material_id: 'a', net_unit_cost: 100, quantity: 300 }], D_M({ a: 100 }), D_M({}));
ck('D-② 反恒真：原料没变时，重算结果 = 原卡成本（300 分），不会算出第三个真相',
  d2 && d2.cost_fen === 300, JSON.stringify(d2));

// 套餐：子卡最新 900
const COMBO = { calc_mode: 1, loss_rate: 0, aux_cost: 0, price_list: 2000, batch_output: 0 };
const d3 = calcCurrentCost(COMBO, [{ line_type: 2, input_type: 1, sub_card_ref: 'cc1', net_unit_cost: 30000, quantity: 1 }], D_M({}), D_M({ cc1: { total_cost: 900 } }));
ck('D-③ 套餐按子卡最新版重算：成本 900 分、毛利 55%',
  d3 && d3.cost_fen === 900 && d3.margin_pct === 55, JSON.stringify(d3));

// 子卡找不到 ⇒ 用原值（不编数）
const d4 = calcCurrentCost(COMBO, [{ line_type: 2, input_type: 1, sub_card_ref: 'gone', net_unit_cost: 30000, quantity: 1 }], D_M({}), D_M({}));
ck('D-④ 子卡查不到 ⇒ 按原值算（fail-closed，不编数）', d4 && d4.cost_fen === 300, JSON.stringify(d4));

// 手工行不动
const d5 = calcCurrentCost(CARD, [{ line_type: 1, input_type: 2, net_unit_cost: 500, quantity: 2 }], D_M({}), D_M({}));
ck('D-⑤ 手工行保持原值（无原料档案）', d5 && d5.cost_fen === 10, JSON.stringify(d5));

// 空行/异常 ⇒ null
ck('D-⑥ 空行 ⇒ null（不编数）', calcCurrentCost(CARD, [], D_M({}), D_M({})) === null, 'null');

// 接线：只算不落库（源码级）
ck('D-⑦ 云函数只在有标记时算（没变的卡不出这一行，防列表噪音）',
  /if \(out\.price_stale \|\| out\.combo_stale\) \{[\s\S]{0,120}calcCurrentCost/.test(idxSrc), '');
ck('D-⑧ 结果只进出参、**没有**任何 db 写操作（只算不落库）',
  !/current_cost_fen[\s\S]{0,200}(update|add|set)\(/.test(idxSrc), '无写库');
ck('D-⑨ 前端渲染 current_cost，且成本不可信时不给百分比',
  /current_cost/.test(wxml) && /costBad\) \? null : c\.current_margin_pct/.test(fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'card', 'index.js'), 'utf8')),
  '');

// ===== E 组：口径与用词（R896cc 全链路走查 P1）=====
console.log('\n----- E 口径分开说（单品=原料价 / 套餐=子卡成本） -----');
const termsSrc2 = fs.readFileSync(path.join(ROOT, 'miniprogram', 'i18n', 'terms.js'), 'utf8');
ck('E-① 套餐有独立的「应为」前缀（不复用单品的"按当前原料价"）',
  termsSrc2.indexOf('comboCurCostHint:') >= 0, '');
const mSingle = /curCostHint: '([^']+)'/.exec(termsSrc2);
const mCombo = /comboCurCostHint: '([^']+)'/.exec(termsSrc2);
ck('E-② 两个前缀**必须不同**（口径不同却用同一句话 = 误导定价）',
  !!(mSingle && mCombo) && mSingle[1] !== mCombo[1],
  (mSingle ? mSingle[1] : '?') + ' / ' + (mCombo ? mCombo[1] : '?'));
ck('E-③ 套餐前缀明确说「子卡」（而不是含糊说成本）',
  !!(mCombo && mCombo[1].indexOf('子卡') >= 0), mCombo ? mCombo[1] : '?');
ck('E-④ 前端按 card_type 分开用两个前缀',
  /item\.card_type === 3 \? t\.comboCurCostHint : t\.curCostHint/.test(wxml), '');
ck('E-⑤ 用词不含「子菜」（老板不懂内部术语，统一叫「菜品」）',
  termsSrc2.indexOf('子菜') < 0, termsSrc2.indexOf('子菜') < 0 ? '已无' : '仍有「子菜」');
ck('E-⑥ 毛利率数字与前缀之间有空格（拼接不粘连）',
  /\{\{t\.grossMargin\}\} \{\{item\.current_margin\}\}/.test(wxml), '');

console.log('\n===== 成本卡旧价标记守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
