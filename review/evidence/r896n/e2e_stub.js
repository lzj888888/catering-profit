/**
 * R896n · 端到端桩验证：导入原料 → 净料成本快照 → 成本卡 → 菜品金额
 *
 * 目的（李老师要「做到成本卡那块用一下，做几个菜」）：
 *   模拟器云调用挂死 ⇒ 用**本地桩**真跑云端的同一批纯函数，把整条链的**数值**核一遍。
 *   真云只作最终确认，数值对不对先在这里定死。
 *
 * 全部 require 生产代码（零改动、零模拟公式）：
 *   · subpkg/biz/material/materialBatch.js   —— 粘贴解析（老板那张表）
 *   · cloudfunctions/saveMaterial/service.js —— netUnitCostWan（净料成本）
 *   · cloudfunctions/saveCostCard/service.js —— buildSnapshotLines / calcCostCard
 *   · utils/units.js                         —— 单位族/换算
 *
 * 判据：每个菜的**系统算**必须等于**手算**（手算独立写，不复用生产公式）。
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const batch = require(path.join(ROOT, 'subpkg/biz/material/materialBatch.js'));
const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const units = require(path.join(ROOT, 'utils/units.js'));

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 0.005 : tol);

// ===== 第一步：老板粘一张表（第一批），解析 → 落库形态 =====
console.log('\n=== 第一步 · 导入 8 条原料（混装单位）===');
const SHEET = [
  '名称\t规格\t采购单位\t单价\t换算\t出成率',
  '巴沙鱼\t箱装\t件\t195\t20kg\t95',
  '生抽\t桶装\t桶\t380\t5000ml\t100',
  '料酒\t瓶装\t瓶\t12\t500ml\t98',
  '面粉\t袋装\t袋\t120\t25kg\t100',
  '八角\t盒装\t盒\t30\t80g\t100',
  '食用油\t罐装\t罐\t200\t5L\t100',
  '鸡蛋\t箱装\t件\t150\t360个\t98',
  '土豆\t\t斤\t3.5\t\t100',
].join('\n');
const parsed = batch.parsePaste(SHEET, '斤', '');
ck('8 条全部解析通过', parsed.rows.length === 8 && parsed.rows.every((r) => r.ok),
  parsed.rows.filter((r) => !r.ok).map((r) => r.row.name + ':' + r.errors.join('/')).join(' | ') || '全绿');

// ===== 第二步：模拟 saveMaterial 落库（net_unit_cost 快照） =====
console.log('\n=== 第二步 · 落库（saveMaterial 的净料成本快照）===');
const materials = parsed.rows.map((r, i) => {
  const m = r.row;
  const nuc = matSvc.netUnitCostWan(m.purchase_price_fen, m.convert_factor, m.yield_rate);
  return {
    id: 'mat_' + i,
    name: m.name,
    brand_spec: m.brand_spec,
    purchase_unit: m.purchase_unit,
    purchase_price_fen: m.purchase_price_fen,
    convert_factor: m.convert_factor,
    yield_rate: m.yield_rate,
    base_unit: m.base_unit,
    net_unit_cost: nuc,       // 万分之元 / 基准单位
    is_virtual: false,
    _entry: (m.entry_qty || '') + (m.entry_unit || ''),
  };
});
for (const m of materials) {
  console.log('  · ' + m.name.padEnd(4) + ' ' + String(m.purchase_unit).padEnd(2) + '→' +
    String(m.convert_factor).padEnd(6) + String(m.base_unit).padEnd(3) +
    ' 净料 ' + (m.net_unit_cost / 10000).toFixed(6) + ' 元/' + m.base_unit);
}

// 独立手算（不引用生产公式）
const handNet = (priceYuan, cf, yr) => (priceYuan / cf) / (yr / 100);
const HAND = {
  '巴沙鱼': handNet(195, 20000, 95),
  '生抽': handNet(380, 5000, 100),
  '料酒': handNet(12, 500, 98),
  '面粉': handNet(120, 25000, 100),
  '八角': handNet(30, 80, 100),
  '食用油': handNet(200, 5000, 100),
  '鸡蛋': handNet(150, 360, 98),
  '土豆': handNet(3.5, 500, 100),
};
console.log('\n=== 第三步 · 净料成本：系统 vs 手算 ===');
for (const m of materials) {
  const sys = m.net_unit_cost / 10000;
  const hand = HAND[m.name];
  ck(m.name + ' 净料成本一致（元/' + m.base_unit + '）', near(sys, hand, 0.0001),
    '系统 ' + sys.toFixed(6) + ' / 手算 ' + hand.toFixed(6));
}

// ===== 第四步：建 3 个菜（成本卡），核对菜品金额 =====
console.log('\n=== 第四步 · 建 3 个菜，核对菜品成本 ===');
const byName = {};
for (const m of materials) byName[m.name] = m;
const matMap = new Map(materials.map((m) => [m.id, m]));

/** 造一张卡：lines 里给原料名 + 用量（基准单位） */
function makeCard(dishName, items, opts) {
  const o = opts || {};
  const lines = items.map((it) => {
    const m = byName[it.name];
    if (!m) throw new Error('原料不存在: ' + it.name);
    return { material_id: m.id, quantity: it.qty, line_kind: it.kind || 'main' };
  });
  const snap = cardSvc.buildSnapshotLines(lines, matMap);
  const res = cardSvc.calcCostCard({
    mode: 'A',
    lines: snap.lines,
    lossPct: o.lossPct || 0,
    auxFen: o.auxFen || 0,
  });
  return { dishName, snap, res };
}

// 菜1：酸菜鱼（巴沙鱼 300g + 料酒 20ml + 食用油 15ml + 八角 2g）
const d1 = makeCard('酸菜鱼', [
  { name: '巴沙鱼', qty: 300 },
  { name: '料酒', qty: 20 },
  { name: '食用油', qty: 15 },
  { name: '八角', qty: 2 },
]);
// 手算：Σ(用量 × 净料成本)
const h1 = 300 * HAND['巴沙鱼'] + 20 * HAND['料酒'] + 15 * HAND['食用油'] + 2 * HAND['八角'];
const sys1 = d1.res.unit_cost_fen / 100;
ck('酸菜鱼 菜品成本一致', near(sys1, h1, 0.02), '系统 ' + sys1.toFixed(2) + ' 元 / 手算 ' + h1.toFixed(2) + ' 元');
ck('酸菜鱼 成本不是 0（防静默取空快照）', d1.res.unit_cost_fen > 0, d1.res.unit_cost_fen + ' 分');

// 菜2：番茄炒蛋（鸡蛋 2个 + 食用油 10ml）—— 计数族用量按「个」
const d2 = makeCard('番茄炒蛋', [
  { name: '鸡蛋', qty: 2 },
  { name: '食用油', qty: 10 },
]);
const h2 = 2 * HAND['鸡蛋'] + 10 * HAND['食用油'];
const sys2 = d2.res.unit_cost_fen / 100;
ck('番茄炒蛋（按个用量）成本一致', near(sys2, h2, 0.02), '系统 ' + sys2.toFixed(2) + ' 元 / 手算 ' + h2.toFixed(2) + ' 元');

// 菜3：葱油饼（面粉 200g + 食用油 20ml + 八角 1g），带 5% 制作损耗
const d3 = makeCard('葱油饼', [
  { name: '面粉', qty: 200 },
  { name: '食用油', qty: 20 },
  { name: '八角', qty: 1 },
], { lossPct: 5 });
const base3 = 200 * HAND['面粉'] + 20 * HAND['食用油'] + 1 * HAND['八角'];
const h3 = base3 / (1 - 5 / 100);   // 损耗 5% ⇒ 除以 0.95
const sys3 = d3.res.unit_cost_fen / 100;
ck('葱油饼（含 5% 损耗）成本一致', near(sys3, h3, 0.02), '系统 ' + sys3.toFixed(2) + ' 元 / 手算 ' + h3.toFixed(2) + ' 元');

// ===== 第五步：快照隔离（改原料价，已存的卡不变） =====
console.log('\n=== 第五步 · 快照隔离 ===');
const before = d1.res.unit_cost_fen;
const bas = byName['巴沙鱼'];
bas.purchase_price_fen = 210 * 100;                       // 195 → 210
bas.net_unit_cost = matSvc.netUnitCostWan(bas.purchase_price_fen, bas.convert_factor, bas.yield_rate);
matMap.set(bas.id, bas);                                   // 原料档案已变
const afterSameCard = cardSvc.calcCostCard({ mode: 'A', lines: d1.snap.lines, lossPct: 0, auxFen: 0 });
ck('改原料价后，旧卡金额不变（快照隔离）', afterSameCard.unit_cost_fen === before,
  '改前 ' + before + ' 分 / 改后 ' + afterSameCard.unit_cost_fen + ' 分');

const d1new = makeCard('酸菜鱼(新价)', [
  { name: '巴沙鱼', qty: 300 }, { name: '料酒', qty: 20 }, { name: '食用油', qty: 15 }, { name: '八角', qty: 2 },
]);
ck('新建同菜用新价 ⇒ 金额变大', d1new.res.unit_cost_fen > before,
  '旧 ' + before + ' 分 → 新 ' + d1new.res.unit_cost_fen + ' 分');

// ===== 第六步：缺换算的原料必须被挡住（不是算出 6 万） =====
console.log('\n=== 第六步 · 缺换算原料（云端防线）===');
const bad = { id: 'bad', name: '坏原料', convert_factor: 0, yield_rate: 95, purchase_price_fen: 19500, is_virtual: false, purchase_unit: '件', brand_spec: '' };
const badMap = new Map([['bad', bad]]);
const badSnap = cardSvc.buildSnapshotLines([{ material_id: 'bad', quantity: 300 }], badMap);
const badCost = cardSvc.calcCostCard({ mode: 'A', lines: badSnap.lines, lossPct: 0, auxFen: 0 });
ck('🔴 缺换算原料：成本被算成 0（不是 6 万，且须在保存层拦）', badCost.unit_cost_fen === 0,
  '算得 ' + badCost.unit_cost_fen + ' 分（0 分 = 菜品成本虚低、毛利虚高 ⇒ 必须拦）');

console.log('\n' + '='.repeat(60));
console.log('端到端桩验证：' + pass + ' 通过 / ' + failN + ' 失败');
if (failN) { console.log('\n失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
