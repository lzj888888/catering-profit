// R786 交叉审计 · 探针1：三份成本引擎副本数值一致性（随机用例）
// 为什么要探：calcCostCard 在 calcBom / saveCostCard / syncCostCard 三处各存一份（云函数不能跨包 require）。
//   注释都写着"同源同口径"，但"注释说一致"不是证据 —— 这里真跑数，逐字段比。
// 跑法：node review/evidence/r786_costcard_audit/probe_engine_parity.js
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const A = require(path.join(ROOT, 'cloudfunctions/calcBom/service.js'));
const B = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const C = require(path.join(ROOT, 'cloudfunctions/syncCostCard/service.js'));

// 固定种子伪随机（可复现）
let seed = 20261129;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

const cases = [];
for (let i = 0; i < 400; i++) {
  const n = 1 + Math.floor(rnd() * 5);
  const lines = [];
  for (let j = 0; j < n; j++) {
    lines.push({
      quantity: [0, 0.1, 0.5, 1, 2, 12, 50, 100, 250, 1000][Math.floor(rnd() * 10)],
      // 万分之元：1 元/克 = 10000；生鲜常见 0.003~0.15 元/克
      net_unit_cost: [0, 1, 500, 1450, 14500, 3000, 87, 12500][Math.floor(rnd() * 8)],
    });
  }
  cases.push({
    mode: pick(['A', 'B']),
    lines,
    auxFen: [0, 1, 99, 1200][Math.floor(rnd() * 4)],
    lossPct: [0, 3, 5, 10, 33][Math.floor(rnd() * 5)],
    batchOutput: 1 + Math.floor(rnd() * 20),
    priceFen: [0, 1, 1299, 3800, 8800][Math.floor(rnd() * 5)],
    targetMarginPct: [0, 30, 65, 80][Math.floor(rnd() * 4)],
  });
}

const FIELDS = ['material_total_fen', 'unit_cost_fen', 'batch_total_fen', 'gross_profit_fen', 'gross_margin_pct', 'reverse_price_fen'];
let diff = 0;
const diffs = [];
for (const c of cases) {
  const ra = A.calcCostCard(c), rb = B.calcCostCard(c), rc = C.calcCostCard(c);
  for (const f of FIELDS) {
    if (ra[f] !== rb[f] || ra[f] !== rc[f]) {
      diff++;
      if (diffs.length < 8) diffs.push({ f, case: c, a: ra[f], b: rb[f], c: rc[f] });
    }
  }
  // 明细行也要比
  for (let i = 0; i < c.lines.length; i++) {
    const la = ra.lines[i], lb = rb.lines[i], lc = rc.lines[i];
    if (!la || !lb || !lc || la.line_net_cost_fen !== lb.line_net_cost_fen || la.line_net_cost_fen !== lc.line_net_cost_fen) {
      diff++;
      if (diffs.length < 8) diffs.push({ f: 'line_net_cost_fen#' + i, case: c, a: la && la.line_net_cost_fen, b: lb && lb.line_net_cost_fen, c: lc && lc.line_net_cost_fen });
    }
  }
}

// 独立复算：手算一个锚点，防"三份一起错"
// 例：用量 250g × 1.45 元/克 = 362.5 元；辅料 12.00 元；损耗 5% ⇒ (362.5+12)/0.95 = 394.2105... 元 ⇒ 39421 分
const anchor = B.calcCostCard({
  mode: 'A', lines: [{ quantity: 250, net_unit_cost: 14500 }], auxFen: 1200, lossPct: 5, priceFen: 8800, targetMarginPct: 0,
});
const anchorExpect = Math.round(Number((((250 * 1.45) + 12) / 0.95 * 100).toFixed(10)));

console.log(JSON.stringify({
  cases: cases.length,
  fieldDiffs: diff,
  samples: diffs,
  anchor: { unit_cost_fen: anchor.unit_cost_fen, expect: anchorExpect, ok: anchor.unit_cost_fen === anchorExpect,
    gross_profit_fen: anchor.gross_profit_fen, gross_margin_pct: anchor.gross_margin_pct },
}, null, 2));
