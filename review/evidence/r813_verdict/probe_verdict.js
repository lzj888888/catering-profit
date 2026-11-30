// 一次性探针：验证 R813 顶部判断句在四类店上的输出（不入库，跑完归档到 review/evidence）
const interp = require('../utils/interpretation.js');
const view = require('../utils/verdictView.js');
const pack = require('../utils/diagnosisPack.js');

function run(name, ledger, be) {
  const facts = pack.buildFacts({ hasLedger: true, ledger: ledger, breakeven: be, anomalies: {} });
  const v = interp.buildInterpretation(facts);
  const d = view.pick(v);
  console.log('\n【' + name + '】');
  console.log('  codes   :', v.items.map((x) => x.code + '/' + x.level).join(' '));
  console.log('  band    :', d.level || '(不改写)', '|', d.text || '(保留原句)');
  return d;
}

// ① 毛利为正、净利为负（亏在房租人工）—— 这正是老文案会指错方向的那类店
run('毛利正·净利负（亏在固定开销）',
  { account_id: 'a', total_factor_real_profit_fen: -800000, income_total_fen: 12000000,
    gross_profit_fen: 3000000, gross_margin_pct: 25 },
  { ok: true, breakevenFen: 14000000, safeMarginPct: -16.7 });

// ② 毛利率为负（卖一单亏一单）
run('毛利负（亏在定价配方）',
  { account_id: 'a', total_factor_real_profit_fen: -2000000, income_total_fen: 8000000,
    gross_profit_fen: -500000, gross_margin_pct: -6.3 },
  { ok: true, breakevenFen: 16000000, safeMarginPct: -100 });

// ③ 没亏但没到保本线（引擎 ok、毛利正）
run('没到保本线（毛利正·缺客流）',
  { account_id: 'a', total_factor_real_profit_fen: 100000, income_total_fen: 9000000,
    gross_profit_fen: 3200000, gross_margin_pct: 35 },
  { ok: true, breakevenFen: 9800000, safeMarginPct: -8.9 });

// ④ 健康店：引擎不该说话（顶部保持原句）
run('健康（不该改写）',
  { account_id: 'a', total_factor_real_profit_fen: 2500000, income_total_fen: 15000000,
    gross_profit_fen: 7000000, gross_margin_pct: 46 },
  { ok: true, breakevenFen: 10000000, safeMarginPct: 33.3 });

// ⑤ 亏损但缺毛利字段（fail-closed：不许猜方向）
run('亏了·但没毛利字段',
  { account_id: 'a', total_factor_real_profit_fen: -500000, income_total_fen: 5000000 },
  { ok: false, reason: 'noFixed', needRevenue: false });
