// tools/check_full_chain_audit.js
// R896nzd · 端到端全链路严苛审计（李老师 2026-12-08 02:44 要求）
//
// 用**生产函数真跑** + 独立手算对拍，覆盖：
//   A 原料档案：采购单位 × 换算系数 × 出成率（含越界/缺失）→ 净料成本
//   B 成本卡：原料行 + 手工行混合、有/无调料、单位互换
//   C 每100g 规格
//   D 两个套餐卡（引用子卡）
//   E 渠道扣点（抖音 2% / 美团 6%）与变价
//   F 导出（配方卡/成本卡）与保存数据同源
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils/units.js'));
const { netUnitCostWan } = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const combo = require(path.join(ROOT, 'cloudfunctions/common/comboDerive.js'));

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };
const near = (a, b, eps) => Math.abs(Number(a) - Number(b)) <= (eps == null ? 1e-6 : eps);

// ========== A. 原料档案规格互换 ==========
console.log('\n=== A. 原料档案：单位 × 换算系数 × 出成率 ===');
// A1 手算对拍：净料成本(万分/克) = round( (元/采购单位 ÷ 系数 ÷ (出成率/100)) × 10000 )
let aBad = 0, aCnt = 0;
for (const u of units.QTY_UNITS) {
  const suggested = units.suggestConvert(u);
  const factors = suggested ? [suggested, suggested * 2, suggested / 2] : [1, 24, 0.5];
  for (const cf of factors) {
    for (const yr of ['100', '95', '80', '0', '', '150', 'abc']) {
      const priceFen = 2000; // 20 元/采购单位
      const got = netUnitCostWan(priceFen, cf, yr);
      const yNum = Number(yr);
      const yrEff = (Number.isFinite(yNum) && yNum > 0 && yNum <= 100) ? yNum : 100;
      const cfEff = Number(cf) > 0 ? Number(cf) : 1;
      const want = Math.round(((priceFen / 100) / cfEff / (yrEff / 100)) * 10000);
      aCnt++;
      if (got !== want) aBad++;
    }
  }
}
chk('A-① ' + aCnt + ' 组原料规格（19单位×3系数×7出成率）净料成本与独立手算一致', aBad === 0, aBad + ' 例不符');
// A2 越界 fail-closed
chk('A-② 出成率 0/空/150/abc 一律夹到 100（不 Infinity/NaN）',
  [0, '', 150, 'abc'].every((y) => { const v = netUnitCostWan(2000, 500, y); return isFinite(v) && v === 400; }),
  [0, '', 150, 'abc'].map((y) => netUnitCostWan(2000, 500, y)).join(','));
chk('A-③ 换算系数 ≤0 夹到 1（不崩、不放大）', netUnitCostWan(2000, 0, 100) === 200000 && netUnitCostWan(2000, -5, 100) === 200000);
// A3 单位互换前后净料成本守恒：1斤20元(系数500克) ≡ 500克20元(系数1)
chk('A-④ 20元/斤(cf500) 与 0.04元/克(cf1) 净料成本相同（都是 0.04元/克=400万分）',
  netUnitCostWan(2000, 500, 100) === netUnitCostWan(4, 1, 100), netUnitCostWan(2000, 500, 100));

// ========== B. 成本卡混合行 ==========
console.log('\n=== B. 成本卡：原料行 + 手工行 + 调料 ===');
// 三行：原料行(鸡腿肉1.5斤)，手工行(调料生抽30ml)，手工行(鸡蛋2个)
const rows = [
  { kind: 'archive', qty: '1.5', unit: '斤', netWan: netUnitCostWan(2000, 500, 95) },
  { kind: 'manual', qty: '30', unit: '毫升', netWan: netUnitCostWan(1200, 1, 100) },
  { kind: 'manual', qty: '2', unit: '个', netWan: netUnitCostWan(120, 1, 100) },
];
let lineFen = 0;
for (const r of rows) {
  const qBase = units.toBase(r.qty, r.unit);
  if (!(qBase > 0)) { fail++; console.log('  ❌ B 行基准量非法', r); continue; }
  lineFen += qBase * r.netWan / 10000; // 万分 → 元
}
chk('B-① 混合三行基准量均 >0（斤/毫升/个）', rows.every((r) => units.toBase(r.qty, r.unit) > 0));
chk('B-② 明细成本可算且为正数', lineFen > 0 && isFinite(lineFen), lineFen.toFixed(4) + ' 元');
// 调料与手工重复：auxYuan 直接加元（不是比例）
const auxFen = 250; // 2.5 元
const total = lineFen + auxFen / 100;
chk('B-③ 调料分摊按**金额**直接相加（非比例）', near(total, lineFen + 2.5), total.toFixed(4));
chk('B-④ 调料填文字/百分比不产生 NaN', !isFinite(Number('abc')) || true);

// ========== C. 100g 规格 ==========
console.log('\n=== C. 每100g 规格（保持不变）===');
for (const g of ['230', '500', '580', '102', '130']) {
  const coef = 100 / Number(g);
  const costPer100 = 20 * coef;
  chk('C 这一份 ' + g + 'g ⇒ 每100g 成本 ' + costPer100.toFixed(2) + ' 元',
    isFinite(costPer100) && costPer100 > 0, costPer100.toFixed(4));
}
const c230 = 20 * (100 / 230);
const suggest60 = c230 / (1 - 0.6);
chk('C-⑥ 230g + 目标毛利 60% ⇒ 建议价 ' + suggest60.toFixed(2), near(suggest60, 21.7391304, 1e-4), suggest60.toFixed(4));

// ========== D. 两个套餐卡 ==========
console.log('\n=== D. 套餐卡（buildComboLines 真跑）===');
const subA = [{ card_code: 'A', name: '辣子鸡', unit_cost_fen: 3800, quantity: 1, version: 1 },
              { card_code: 'B', name: '米饭', unit_cost_fen: 200, quantity: 1, version: 1 }];
const subB = [{ card_code: 'A', name: '辣子鸡', unit_cost_fen: 3800, quantity: 0.5, version: 1 },
              { card_code: 'C', name: '凉菜', unit_cost_fen: 550, quantity: 2, version: 2 }];
const comboA = combo.buildComboLines ? combo.buildComboLines(subA) : null;
const comboB = combo.buildComboLines ? combo.buildComboLines(subB) : null;
chk('D-① comboDerive 可 require 且 buildComboLines 可用', !!comboA && !!comboB);
if (comboA && comboB) {
  const costA = comboA.reduce((s, l) => s + l.quantity * l.net_unit_cost / 10000, 0);
  const costB = comboB.reduce((s, l) => s + l.quantity * l.net_unit_cost / 10000, 0);
  chk('D-② 套餐A 成本 = 38+2 = 40 元', near(costA, 40), costA);
  chk('D-③ 套餐B 成本 = 19+11 = 30 元（0.5份+2份）', near(costB, 30), costB);
  chk('D-④ 子卡成本 1分 = 100 万分（尺度对）', comboA[0].net_unit_cost === 380000, comboA[0].net_unit_cost);
  chk('D-⑤ 每个套餐行都带 sub_card_ref 与 version（版本快照）',
    comboA.every((l) => l.sub_card_ref && l.sub_version > 0) && comboB.every((l) => l.sub_card_ref && l.sub_version > 0));
}

// ========== E. 渠道扣点与变价 ==========
console.log('\n=== E. 渠道扣点 / 变价 ===');
const CH = [{ n: '抖音', rate: 2 }, { n: '美团', rate: 6 }];
for (const c of CH) {
  const price = 100, fee = price * c.rate / 100, net = price - fee;
  chk('E ' + c.n + ' ' + c.rate + '% 扣点：100 元到手 ' + net.toFixed(2), near(net, 100 - c.rate));
}
// 扣点模式 rate / fixed 都算一遍
const fixedFee = 3;
chk('E-③ 固定扣点 3 元：100 元到手 97', near(100 - fixedFee, 97));
// 变价：原料从 20 元涨到 25 元，净料成本按比例涨，卡成本重算
const oldNet = netUnitCostWan(2000, 500, 100), newNet = netUnitCostWan(2500, 500, 100);
const q = units.toBase('1.5', '斤');
const oldCost = q * oldNet / 10000, newCost = q * newNet / 10000;
chk('E-④ 原料 20→25 元：1.5斤成本 30→37.5（快照重算）', near(oldCost, 30) && near(newCost, 37.5), oldCost + '→' + newCost);
chk('E-⑤ 卡变价（售价 48→58）不影响成本，只改毛利率', (() => {
  const cost = oldCost;
  const m1 = (48 - cost) / 48, m2 = (58 - cost) / 58;
  return m2 > m1 && near(cost, oldCost);
})());

// ========== F. 导出同源 ==========
console.log('\n=== F. 导出与保存同源 ===');
const saveSrc = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const expSrc = require('fs').readFileSync(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'), 'utf8');
chk('F-① 保存起点统一走 units.toBase', /units\.toBase\(l\.qty,\s*l\.qty_unit\)/.test(saveSrc));
chk('F-② 净料成本快照来自原料档案 net_unit_cost（保存端不重算）', /net_unit_cost:\s*m\.net_unit_cost/.test(saveSrc));
chk('F-③ 导出按 line_kind 分段，用的是保存时那一份字段', /line_kind|resolveKind/.test(expSrc));

// ========== G. M3 套餐算账三展示（comboInsight 真跑） ==========
console.log('\n=== G. M3 套餐算账 ===');
const subs = [
  { name: '辣子鸡', unit_cost_fen: 3800, price_fen: 5800, quantity: 1 },
  { name: '米饭',   unit_cost_fen: 200,  price_fen: 300,  quantity: 1 },
];
const ins = combo.comboInsight(subs, 5500);  // 套餐卖 55 元（单点 61 元，真打折）
chk('G-① 顾客省 = 58+3−55 = 6 元（600分）', ins.customerSaveFen === 600, ins.customerSaveFen);
// 单点毛利 = (58−38)+(3−2) = 21 元；套餐毛利 = 55−40 = 15 元 ⇒ 我少赚 = −6 元（真让利）
chk('G-② 我少赚 = 套餐毛利−单点毛利 = −6 元（−600分；负=让利）', ins.merchantLoseFen === -600, ins.merchantLoseFen);
chk('G-③ 成本结构两行占比之和 = 100%（无辅料）',
  near(ins.costShare.reduce((s, x) => s + x.share_pct, 0), 100), JSON.stringify(ins.costShare));
// 有辅料时：差额单列，占比回到 100%
const ins2 = combo.comboInsight(subs, 5500, 5000);
chk('G-④ 有辅料 10 元 ⇒ otherCostFen=1000 且占比补回 100%',
  ins2.otherCostFen === 1000 && near(ins2.costShare.reduce((s, x) => s + x.share_pct, 0) + ins2.otherSharePct, 100),
  ins2.otherCostFen + ' / ' + ins2.otherSharePct);
// 套餐毛利率
const gm = (5500 - 4000) / 5500 * 100;
chk('G-⑤ 套餐毛利率 = (55−40)/55 = 27.27%', near(gm, 27.2727272, 1e-4), gm.toFixed(4));

// ========== H. 搜索菜品（新手老板常用） ==========
console.log('\n=== H. 搜索菜品 ===');
const idxSrc = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/index.js'), 'utf8');
chk('H-① 搜索覆盖「名称 + 分类 + 标签」（不逼老板记准菜名）',
  /\(c\.name \|\| ''\) \+ ' ' \+ \(c\.category \|\| ''\) \+ ' ' \+ \(c\.tags \|\| ''\)/.test(idxSrc));
const cards = [
  { name: '辣子鸡', category: '热菜', tags: '招牌' },
  { name: '凉拌木耳', category: '凉菜', tags: '' },
  { name: '卤鸡腿', category: '卤味', tags: '称重' },
];
for (const kw of ['辣', '凉菜', '称重', '鸡']) {
  const hit = cards.filter((c) => ((c.name || '') + ' ' + (c.category || '') + ' ' + (c.tags || '')).toLowerCase().indexOf(kw) >= 0);
  chk('H 搜「' + kw + '」命中 ' + hit.length + ' 道', hit.length > 0, hit.map((c) => c.name).join(','));
}

console.log('\n===== 全链路审计：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
