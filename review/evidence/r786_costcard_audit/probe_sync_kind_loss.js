// R786 交叉审计 · 探针3：同步一次，「手工行」的组件类型丢失会把规格成本算成多少？
//
// 现象（源码级）：syncCostCard/index.js:244-255 重建手工行时只搬 9 个字段，
//   丢了 line_kind / group_name / price_unit / manual_price_fen / manual_yield。
//   而 saveCostCard/index.js:205-228 是搬 14 个字段的。
// 后果：line_kind 回落 'main' ⇒ specDerive 的半份/小份系数从 (season:1 / pack:1) 变成 (main:0.5 / 0.7)
//   ⇒ 规格成本偏低、规格毛利率虚高。这条是**真错账**，不只是显示问题。
//
// 跑法：node review/evidence/r786_costcard_audit/probe_sync_kind_loss.js
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const spec = require(path.join(ROOT, 'cloudfunctions/common/specDerive.js'));
const { calcCostCard } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));

// 一张卡：主料 200g 猪肉(0.02元/g) + 调料 10g 香料(0.05元/g) + 耗材 1个 打包盒(1元)
const base = [
  { quantity: 200, net_unit_cost: 200, line_kind: 'main' },      // 0.02 元/g
  { quantity: 10, net_unit_cost: 500, line_kind: 'season' },     // 0.05 元/g
  { quantity: 1, net_unit_cost: 10000, line_kind: 'pack' },      // 1.00 元/个
];
// 同步后（手工行 line_kind 丢失 ⇒ insert 时 `ln.line_kind || 'main'` 兜底）
const afterSync = base.map((l) => Object.assign({}, l, { line_kind: 'main' }));

const half = spec.SPEC_PRESETS.find((p) => p.spec_key === 'half');
const small = spec.SPEC_PRESETS.find((p) => p.spec_key === 'small');
const priceFen = 3800; // 整份售价 38 元

function costOf(lines, coef) {
  const d = spec.deriveSpec(lines, 0, coef);
  const r = calcCostCard({ mode: 'A', lines: d.lines, auxFen: d.auxFen, lossPct: 0, priceFen });
  return { cost: r.unit_cost_fen, margin: r.gross_margin_pct };
}

const out = { price_fen: priceFen, full: costOf(base, spec.unitCoef()) };
for (const sp of [half, small]) {
  const before = costOf(base, sp.coef);
  const after = costOf(afterSync, sp.coef);
  out[sp.spec_key] = {
    name: sp.name,
    before_sync: before,
    after_sync: after,
    cost_under_by_fen: before.cost - after.cost,
    margin_over_by_pp: Math.round((after.margin - before.margin) * 100) / 100,
  };
}
console.log(JSON.stringify(out, null, 2));
