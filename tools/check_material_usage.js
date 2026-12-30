// tools/check_material_usage.js —— R1017 三司终裁 · 原料级标准理论消耗展开器行为守卫
// 真跑 cloudfunctions/getDishReview/materialUsage.js 纯函数，不靠 grep 猜。
'use strict';
const path = require('path');
const { expandMaterialUsage, MAX_DEPTH, TOLERANCE } = require('../cloudfunctions/getDishReview/materialUsage');

let pass = 0; const bad = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { bad.push(name); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
function ctxOf(o) {
  return Object.assign({
    cardsByCodeVersion: new Map(), latestByCode: new Map(),
    linesByRowId: new Map(), materialsById: new Map(), costTotalFen: 0,
  }, o || {});
}
const card = (code, id, version, aux) => ({ card_code: code, _id: id, version: version || 1, aux_fen: aux || 0 });
const line = (o) => Object.assign({ line_type: 1, input_type: 1, quantity: 0, net_unit_cost: 0 }, o);
const mat = (id, name, isVirtual, parent) => ({ material_id: id, name: name, is_virtual: !!isVirtual, parent_card_id: parent || '' });

console.log('===== R1017 原料级标准理论消耗展开守卫 =====');

// T1 真实原料行：销量 × 用量 × 万分净料成本 / 100
{
  const c = card('dish1', 'row_dish1');
  const r = expandMaterialUsage([{ card_code: 'dish1', name: '宫保鸡丁', qty: 3, totalCostFen: 4800 }], ctxOf({
    latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [
      line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 200, net_unit_cost: 400 }), // 8 元/份 ×3 = 24 元
      line({ material_id: 'peanut', material_name: '花生米', quantity: 50, net_unit_cost: 200 }),   // 1 元/份 ×3 = 3 元
    ]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')], ['peanut', mat('peanut', '花生米')]]),
    costTotalFen: 2700,
  }));
  check('T1 真实原料行按 销量×用量×净料成本 归集，全桶守恒',
    r.rows.length === 2 && r.rows[0].costFen === 2400 && r.rows[1].costFen === 300
    && r.aligned === true && r.diffFen === 0,
    'chicken=' + r.rows[0].costFen + ' peanut=' + r.rows[1].costFen + ' diff=' + r.diffFen);
}

// T2 虚拟半成品 = 快照节点（不递归扣减），穿透仅模拟视图
{
  const child = card('semi', 'row_semi', 2);
  const parent = card('dish1', 'row_dish1');
  const r = expandMaterialUsage([{ card_code: 'dish1', name: '卤蛋菜', qty: 2, totalCostFen: 1000 }], ctxOf({
    latestByCode: new Map([['dish1', parent], ['semi', child]]),
    linesByRowId: new Map([
      ['row_dish1', [line({ material_id: 'v_lu', material_name: '卤水', quantity: 50, net_unit_cost: 1000 })]],
      ['row_semi', [line({ material_id: 'soy', material_name: '生抽', quantity: 100, net_unit_cost: 200 })]],
    ]),
    materialsById: new Map([['v_lu', mat('v_lu', '秘制卤水', true, 'semi')], ['soy', mat('soy', '生抽')]]),
    costTotalFen: 1000,
  }));
  check('T2 虚拟半成品按快照节点守恒（不拿当前配方冒充历史）+ 穿透仅模拟',
    r.rows.length === 0 && r.virtualRows.length === 1 && r.virtualRows[0].costFen === 1000
    && r.buckets.virtualSnapshotFen === 1000 && r.aligned === true
    && r.simulation.length === 1 && r.simulation[0].current_recipe[0].material_id === 'soy',
    'snap=' + r.buckets.virtualSnapshotFen + ' sim=' + r.simulation.length);
}

// T3 套餐子卡严格按 sub_version 锁定版本展开（旧版 vs 新版配方不同）
{
  const subV1 = card('sub', 'row_sub_v1', 1);
  const subV2 = card('sub', 'row_sub_v2', 2);
  const combo = card('combo', 'row_combo');
  const r = expandMaterialUsage([{ card_code: 'combo', name: '双人团购', qty: 1, totalCostFen: 600 }], ctxOf({
    latestByCode: new Map([['combo', combo], ['sub', subV2]]),
    cardsByCodeVersion: new Map([['sub#1', subV1], ['sub#2', subV2]]),
    linesByRowId: new Map([
      ['row_combo', [line({ line_type: 2, sub_card_ref: 'sub', sub_version: 1, quantity: 2, net_unit_cost: 300 })]],
      ['row_sub_v1', [line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 300 })]],
      ['row_sub_v2', [line({ material_id: 'beef', material_name: '牛肉', quantity: 100, net_unit_cost: 900 })]],
    ]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')], ['beef', mat('beef', '牛肉')]]),
    costTotalFen: 600,
  }));
  check('T3 套餐子卡按 sub_version=1 锁定版本展开（不走最新 v2）',
    r.rows.length === 1 && r.rows[0].material_id === 'chicken' && r.rows[0].costFen === 600
    && r.aligned === true,
    'leaf=' + r.rows.map((x) => x.material_id + ':' + x.costFen).join(','));
}

// T4 手工行与辅料桶单列，不摊入任何原料
{
  const c = card('dish1', 'row_dish1', 1, 100);
  const r = expandMaterialUsage([{ card_code: 'dish1', name: '手抓菜', qty: 2, totalCostFen: 1000 }], ctxOf({
    latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [
      line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 200 }),
      line({ input_type: 2, material_name: '手工调味', quantity: 1, net_unit_cost: 20000 }),
    ]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')]]),
    costTotalFen: 1000,
  }));
  check('T4 手工行与 aux_fen 分桶单列、全桶守恒',
    r.rows.length === 1 && r.rows[0].costFen === 400 && r.buckets.manualFen === 400
    && r.buckets.auxFen === 200 && r.aligned === true,
    'leaf=' + r.buckets.leafFen + ' manual=' + r.buckets.manualFen + ' aux=' + r.buckets.auxFen);
}

// T5 超容差标差、不强平、不拒绝展示
{
  const c = card('dish1', 'row_dish1');
  const r = expandMaterialUsage([{ card_code: 'dish1', name: '缺明细菜', qty: 1, totalCostFen: 10000 }], ctxOf({
    latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 100 })]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')]]),
    costTotalFen: 10000,
  }));
  check('T5 偏差超 0.5% 标 diffFen/diffReason 且照常出明细（不强平）',
    r.aligned === false && r.diffFen === 9900 && /偏差/.test(r.diffReason) && r.rows.length === 1,
    'diff=' + r.diffFen + ' tol=' + TOLERANCE);
}

// T6 独立防环 + 深度上限
{
  const a = card('A', 'row_A', 1); const b = card('B', 'row_B', 1);
  const r = expandMaterialUsage([{ card_code: 'A', name: '循环菜', qty: 1, totalCostFen: 1000 }], ctxOf({
    latestByCode: new Map([['A', a], ['B', b]]),
    cardsByCodeVersion: new Map([['A#1', a], ['B#1', b]]),
    linesByRowId: new Map([
      ['row_A', [line({ line_type: 2, sub_card_ref: 'B', sub_version: 1, quantity: 1, net_unit_cost: 1000 })]],
      ['row_B', [line({ line_type: 2, sub_card_ref: 'A', sub_version: 1, quantity: 1, net_unit_cost: 1000 })]],
    ]),
    costTotalFen: 1000,
  }));
  check('T6 展开器自带 visited 防环（不依赖写侧 detectCycle）',
    r.cycleHits > 0 && MAX_DEPTH === 5,
    'cycleHits=' + r.cycleHits + ' maxDepth=' + MAX_DEPTH);
}

// T7 理论 vs 实际差异仅在库存实际消耗可得时出现
{
  const c = card('dish1', 'row_dish1');
  const base = ctxOf({
    latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 300 })]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')]]),
    costTotalFen: 300,
  });
  const r1 = expandMaterialUsage([{ card_code: 'dish1', name: '菜', qty: 1, totalCostFen: 300 }], base);
  const r2 = expandMaterialUsage([{ card_code: 'dish1', name: '菜', qty: 1, totalCostFen: 300 }],
    Object.assign({}, base, { actualConsumeFen: 450 }));
  check('T7 无库存实际消耗时 variance=null；有则输出差额与白话解释',
    r1.variance === null && r2.variance && r2.variance.diffFen === 150 && /损耗/.test(r2.variance.note),
    'r2.diff=' + (r2.variance && r2.variance.diffFen));
}

// T10 制作损耗摊入桶（真跑抓出的第四类桶：单份成本 ÷(1−loss%) 的差额单列保守恒）
{
  const c = Object.assign(card('dish1', 'row_dish1'), { total_cost: 1050 });
  const r = expandMaterialUsage([{ card_code: 'dish1', name: '含损耗菜', qty: 2, totalCostFen: 2100 }], ctxOf({
    latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 1000 })]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')]]),
    costTotalFen: 2100,
  }));
  check('T10 制作损耗摊入单列成桶（÷(1−loss%) 差额，不摊进某种原料）',
    r.rows.length === 1 && r.rows[0].costFen === 2000 && r.buckets.lossFen === 100
    && r.aligned === true && r.diffFen === 0,
    'leaf=' + r.buckets.leafFen + ' loss=' + r.buckets.lossFen);
}

// T11 期间口径：阶段销量 vs 整月盘点不可直接相减，不给百分比、显式标注仅供参考
{
  const c = card('dish1', 'row_dish1');
  const base = ctxOf({ latestByCode: new Map([['dish1', c]]),
    linesByRowId: new Map([['row_dish1', [line({ material_id: 'chicken', material_name: '鸡胸肉', quantity: 100, net_unit_cost: 300 })]]]),
    materialsById: new Map([['chicken', mat('chicken', '鸡胸肉')]]),
    costTotalFen: 300, actualConsumeFen: 22000 });
  const r1 = expandMaterialUsage([{ card_code: 'dish1', name: '菜', qty: 1, totalCostFen: 300 }],
    Object.assign({}, base, { periodMatch: false }));
  const r2 = expandMaterialUsage([{ card_code: 'dish1', name: '菜', qty: 1, totalCostFen: 300 }],
    Object.assign({}, base, { periodMatch: true }));
  check('T11 期间不同不给百分比并明示仅供参考；整月对整月才给 diffPct',
    r1.variance.periodMatch === false && r1.variance.diffPct === null && /期间不同/.test(r1.variance.note)
    && r2.variance.periodMatch === true && r2.variance.diffPct !== null,
    'r1.pct=' + r1.variance.diffPct + ' r2.pct=' + r2.variance.diffPct);
}

// T8 云端接线与付费边界：会员档给原料级+差异，免费档只给总额标量
{
  const fs = require('fs');
  const idx = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getDishReview/index.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8');
  const wxml = fs.readFileSync(path.join(__dirname, '../pages/m3/dishreview/index.wxml'), 'utf8');
  const pageJs = fs.readFileSync(path.join(__dirname, '../pages/m3/materialusage/index.js'), 'utf8');
  check('T8 getDishReview 接线：付费档出 material_usage/variance，免费档仅理论总额标量',
    /expandMaterialUsage\(expandedRanked/.test(idx)
    && /material_usage: materialUsage/.test(idx) && /material_usage_status/.test(idx)
    && /theoretical_total_fen: totals\.costFen/.test(idx),
    '云端接线在场');
  check('T9 四象限摘要 + 独立报表页注册与跳转（会员档才给明细入口）',
    /materialUsageSummary/.test(wxml) && /tier === 'full'/.test(wxml)
    && /goMaterialUsage/.test(fs.readFileSync(path.join(__dirname, '../pages/m3/dishreview/index.js'), 'utf8'))
    && app.includes('"pages/m3/materialusage/index"')
    && /getDishReview/.test(pageJs),
    '摘要/跳转/注册齐');
}

// T12 R1020 穿透模拟视图前端接线 + 全渠道口径句 + 未匹配挂钩指引
{
  const fs = require('fs');
  const pageJs = fs.readFileSync(path.join(__dirname, '../pages/m3/materialusage/index.js'), 'utf8');
  const pageWxml = fs.readFileSync(path.join(__dirname, '../pages/m3/materialusage/index.wxml'), 'utf8');
  const terms = fs.readFileSync(path.join(__dirname, '../miniprogram/i18n/terms.js'), 'utf8');
  check('T12 穿透模拟视图默认收起接线 + 堂食/外卖口径句 + 未匹配挂钩指引',
    /mu\.simulation \|\| \[\]/.test(pageJs)
    && /toggleSim\(\)/.test(pageJs) && /simExpanded: false/.test(pageJs)
    && /bindtap="toggleSim"/.test(pageWxml) && /wx:if="\{\{simExpanded\}\}"/.test(pageWxml)
    && /t\.channelNote/.test(pageWxml) && /t\.mappingHint/.test(pageWxml)
    && /muChannelNote:/.test(terms) && /muSimNote:/.test(terms) && /muMappingHint:/.test(terms),
    'simulation 前端接线在场');
}

console.log('\n===== R1017 守卫：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) { bad.forEach((b) => console.log('   ❌ ' + b)); process.exit(1); }
