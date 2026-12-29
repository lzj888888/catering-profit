// cloudfunctions/getDishReview/materialUsage.js —— R1017 三司终裁 · 阶段标准理论食材消耗的原料级展开（纯函数）
//
// 口径（终裁七条，一字不偏）：
//   1. 只做「标准理论消耗」，不是实际出库；实际消耗 = getLedger 的 期初+采购−期末。
//   2. 全桶守恒：totals.costFen ≡ Σ叶子真实原料 + Σ虚拟半成品快照节点 + Σ未解析套餐子卡
//                              + Σ手工行(input_type=2) + Σ辅料桶(aux_fen) + 结构差异
//      容差 0.5%，超差显式列 diffFen / diffReason，绝不静默抹平或拒绝展示。
//   3. 虚拟半成品(is_virtual) 官方口径 = 快照节点：用下游明细行锁定的 net_unit_cost 金额归集，
//      **不递归扣减当前源卡配方**（本仓 virtualMaterialFields 不存源卡版本号，历史配方不可还原）。
//      穿透当前配方只作「模拟视图」输出，不进守恒金额。
//   4. 套餐子卡行(line_type=2)：按 sub_card_ref + sub_version 取锁定版本递归，尊重 D5 锁版本。
//   5. 独立防环 visited + 深度 ≤5，不依赖写侧 detectCycle。
//   6. 卤水回用/赠品/盗损不进 BOM 折算，留在「理论 vs 实际」差异表解释。
'use strict';

const MAX_DEPTH = 5;
const TOLERANCE = 0.005; // 0.5%
const round2 = (n) => Math.round((Number(n) || 0) * 1e2) / 1e2;

/**
 * @param {Array} ranked 全渠道已匹配菜行（含 qty / totalCostFen / card_code）
 * @param {Object} ctx
 *   cardsByCodeVersion Map<'code#version', card>
 *   latestByCode       Map<code, card>
 *   linesByRowId       Map<row_id, lines[]>
 *   materialsById      Map<material_id, material>
 *   costTotalFen       number 菜级合计（totals.costFen）
 *   actualConsumeFen   number|null 实际消耗（期初+采购−期末，可空）
 * @returns {{rows:Array, buckets:Object, diffFen:number, aligned:boolean, diffReason:string,
 *            variance:Object|null, simulation:Array, depthTruncated:number}}
 */
function expandMaterialUsage(ranked, ctx) {
  const c = ctx || {};
  const byVer = c.cardsByCodeVersion || new Map();
  const latest = c.latestByCode || new Map();
  const linesByRow = c.linesByRowId || new Map();
  const mats = c.materialsById || new Map();
  const leaves = new Map();         // material_id → {material_id, name, qtyBase, costFen, dishes:Set}
  const snapshots = new Map();      // 虚拟半成品快照节点（官方守恒桶）
  const buckets = { leafFen: 0, virtualSnapshotFen: 0, unresolvedComboFen: 0, manualFen: 0, auxFen: 0, lossFen: 0 };
  const bucketSum = () => buckets.leafFen + buckets.virtualSnapshotFen + buckets.unresolvedComboFen
    + buckets.manualFen + buckets.auxFen + buckets.lossFen;
  const simulation = [];            // 穿透当前配方模拟视图（仅展示，不进守恒）
  let depthTruncated = 0;
  let cycleHits = 0;

  const rowIdOf = (card) => String(card && (card._id || card.id || card.row_id || ''));
  const addLeaf = (matId, qtyBase, costFen, dishName) => {
    const k = String(matId || '');
    const cur = leaves.get(k) || { material_id: k, name: (mats.get(k) || {}).name || k,
      qtyBase: 0, costFen: 0, dishes: new Set() };
    cur.qtyBase += Number(qtyBase) || 0;
    cur.costFen += Number(costFen) || 0;
    cur.dishes.add(String(dishName || ''));
    leaves.set(k, cur);
    buckets.leafFen += Number(costFen) || 0;
  };
  const addSnap = (matId, qtyBase, costFen, dishName) => {
    const k = String(matId || '');
    const cur = snapshots.get(k) || { material_id: k, name: (mats.get(k) || {}).name || k,
      qtyBase: 0, costFen: 0, dishes: new Set() };
    cur.qtyBase += Number(qtyBase) || 0;
    cur.costFen += Number(costFen) || 0;
    cur.dishes.add(String(dishName || ''));
    snapshots.set(k, cur);
    buckets.virtualSnapshotFen += Number(costFen) || 0;
  };

  // depth 从 0 起；visited 用 card_code#version 防环
  function expandCard(card, multiplier, dishName, visited, depth, trail) {
    if (!card || depth > MAX_DEPTH) { depthTruncated += 1; return; }
    const key = String(card.card_code || '') + '#' + (card.version || 0);
    if (visited.has(key)) { cycleHits += 1; return; }
    const nextVisited = new Set(visited);
    nextVisited.add(key);
    const before = bucketSum();

    const aux = Number(card.aux_fen) || 0;
    if (aux > 0) buckets.auxFen += Math.round(multiplier * aux);

    const lines = linesByRow.get(rowIdOf(card)) || [];
    for (const ln of lines) {
      const wan = Number(ln.net_unit_cost) || 0;
      const qty = Number(ln.quantity) || 0;
      const lineFen = Math.round(multiplier * qty * wan / 100); // 万分 → 分
      const nextTrail = trail.concat([String(ln.material_name || ln.sub_card_ref || ln.material_id || '')]);

      if (Number(ln.line_type) === 2) {
        // 套餐子卡行：严格按 sub_card_ref + sub_version 取锁定版本
        const subKey = String(ln.sub_card_ref || '') + '#' + (Number(ln.sub_version) || 0);
        const sub = byVer.get(subKey);
        if (sub) expandCard(sub, multiplier * qty, dishName, nextVisited, depth + 1, nextTrail);
        else buckets.unresolvedComboFen += lineFen;
        continue;
      }
      const mat = mats.get(String(ln.material_id || ''));
      if (mat && mat.is_virtual) {
        // 虚拟半成品：官方口径 = 快照节点（金额取自下游锁定的 net_unit_cost，不递归扣减）
        addSnap(mat.material_id || ln.material_id, qty * multiplier, lineFen, dishName);
        // 模拟视图：按当前源卡配方展开，仅提示，不参与守恒
        const srcCode = mat.parent_card_id ? latest.get(String(mat.parent_card_id)) : null;
        if (srcCode) {
          const srcLines = linesByRow.get(rowIdOf(srcCode)) || [];
          simulation.push({
            dish: dishName, virtual_name: mat.name || ln.material_id,
            current_recipe: srcLines.map((x) => ({
              material_id: x.material_id, material_name: x.material_name || (mats.get(String(x.material_id)) || {}).name || '',
              quantity: Number(x.quantity) || 0,
            })),
            note: '按当前卡结构模拟，可能与锁定快照不一致',
          });
        }
        continue;
      }
      if (Number(ln.input_type) === 2 || !ln.material_id) {
        buckets.manualFen += lineFen; // 手工行有金额无原料 ID，单列不归原料桶
        continue;
      }
      addLeaf(ln.material_id, qty * multiplier, lineFen, dishName);
    }
    // 🔴 制作损耗摊入桶：成本卡单份成本 = (明细 + 辅料) ÷ (1 − loss_pct)，
    //   差额属于「制作损耗/舍入」，不是某一种原料，单列以保证全桶守恒（真跑抓出的第四类桶）。
    const expected = Number(card.total_cost) > 0 ? Math.round(multiplier * Number(card.total_cost)) : 0;
    if (expected > 0) buckets.lossFen += expected - (bucketSum() - before);
  }

  for (const r of (ranked || [])) {
    const card = latest.get(String(r.card_code || ''));
    if (card) expandCard(card, Number(r.qty) || 0, r.name || r.dish_key || '', new Set(), 0, []);
    else buckets.unresolvedComboFen += Number(r.totalCostFen) || 0;
  }

  const rows = Array.from(leaves.values()).map((x) => ({
    material_id: x.material_id, name: x.name, qtyBase: round2(x.qtyBase), costFen: x.costFen,
    dishes: Array.from(x.dishes).filter(Boolean),
    // 来源菜只列前 5 个，防长文本撑爆页面
    dishHint: Array.from(x.dishes).filter(Boolean).slice(0, 5).join('、'),
  })).sort((a, b) => b.costFen - a.costFen);
  const virtualRows = Array.from(snapshots.values()).map((x) => ({
    material_id: x.material_id, name: x.name, qtyBase: round2(x.qtyBase), costFen: x.costFen,
    dishHint: Array.from(x.dishes).filter(Boolean).slice(0, 5).join('、'),
  })).sort((a, b) => b.costFen - a.costFen);

  const sumBuckets = bucketSum();
  const costTotalFen = Number(c.costTotalFen) || 0;
  const diffFen = costTotalFen - sumBuckets;
  const aligned = costTotalFen === 0 ? true : (Math.abs(diffFen) / costTotalFen < TOLERANCE);
  let diffReason = '';
  if (!aligned) {
    diffReason = '展开金额与锁定成本偏差 ' + (diffFen / 100).toFixed(2)
      + ' 元，可能来自虚拟半成品/套餐结构变更或历史明细缺失，已按原值列账未强平';
  }
  if (cycleHits) diffReason += (diffReason ? '；' : '') + '检测到 ' + cycleHits + ' 处循环引用已跳过';
  if (depthTruncated) diffReason += (diffReason ? '；' : '') + '有 ' + depthTruncated + ' 处超过 ' + MAX_DEPTH + ' 层已截断';

  // 理论 vs 实际差异（实际消耗 = 期初+采购−期末；null ⇒ 不开库存，不编造）
  let variance = null;
  if (c.actualConsumeFen != null && isFinite(Number(c.actualConsumeFen))) {
    const actual = Number(c.actualConsumeFen);
    const periodMatch = c.periodMatch !== false;
    variance = {
      theoreticalFen: costTotalFen,
      actualFen: actual,
      diffFen: actual - costTotalFen,
      diffPct: periodMatch && costTotalFen > 0 ? round2((actual - costTotalFen) / costTotalFen * 10000) / 100 : null,
      periodMatch,
      note: periodMatch
        ? '差额常见于损耗、出成率偏差、赠品、老油/卤水回用、盗损与盘点误差；标准 BOM 不计入这些'
        : '注意：实际消耗是整月盘点数，而所选销量只覆盖其中一段日期，两者期间不同，差额仅供参考、不可直接当损耗',
    };
  }

  return {
    rows, virtualRows,
    buckets: Object.assign({}, buckets, { sumFen: sumBuckets }),
    diffFen, aligned, diffReason,
    variance,
    simulation: simulation.slice(0, 20),
    depthTruncated, cycleHits,
  };
}

module.exports = { expandMaterialUsage, MAX_DEPTH, TOLERANCE };
