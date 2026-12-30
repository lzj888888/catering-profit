// R1030 独立复算：从 terms.js 实际文案抽数字 + 生产引擎重算，逐项对照
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const { calcCostCard } = require('../../cloudfunctions/calcBom/service');
const HP = TERMS.card.helpPage;
const W = (yuan) => Math.round(yuan * 10000);
const toYuan = (row) => Number(String(row).replace(/[,，]/g, ''));

const rowsOut = [];
function ck(name, got, exp, extra) {
  const ok = String(got) === String(exp);
  rowsOut.push((ok ? '✅' : '❌') + ' ' + name + '：文案/计算=' + got + '，期望=' + exp + (extra ? '（' + extra + '）' : ''));
  return ok;
}

// ---------- 1. 引擎重算 ----------
const soup = calcCostCard({ mode: 'B', batchOutput: 150, lines: [
  { quantity: 1, net_unit_cost: W(220) }, { quantity: 1, net_unit_cost: W(72) },
  { quantity: 1, net_unit_cost: W(12) }, { quantity: 1, net_unit_cost: W(120) },
  { quantity: 1, net_unit_cost: W(26) }, { quantity: 1, net_unit_cost: 0 },
] });
const BASE = soup.unit_cost_fen / 100;
const pot = (jin, yj, refill, salt, ginger) => calcCostCard({ mode: 'A', lines: [
  { quantity: jin * 500, net_unit_cost: yj * 20 },
  { quantity: jin, net_unit_cost: W(BASE) },
  { quantity: 1, net_unit_cost: W(refill) },
  { quantity: 1, net_unit_cost: W(salt + ginger) },
] });
const c1 = pot(30, 15, 70, 3, 4), c2 = pot(18, 25, 42, 2, 2), c3 = pot(12, 14, 28, 1, 2);

// ---------- 2. 文案抽取 ----------
const text = JSON.stringify(HP);
const ledger = HP.lucaiLedger;

// 起汤卡 6 行：斤×元=金额
const soupBlock = ledger[0];
const mul = [];
soupBlock.rows.forEach((r) => {
  const m = /([\d.]+)\s*斤\s*×\s*([\d.]+)\s*元/.exec(r.label);
  const v = /([\d,.]+)\s*元/.exec(r.val);
  if (m && v) mul.push({ label: r.label, a: Number(m[1]), b: Number(m[2]), val: toYuan(v[1]) });
});
mul.forEach((x) => ck('起汤乘法 ' + x.label, x.a * x.b, x.val));
const soupSum = soupBlock.rows.reduce((a, r) => { const v = /([\d,.]+)\s*元/.exec(r.val); return a + (v ? toYuan(v[1]) : 0); }, 0);

// ---------- 3. 逐项对照 ----------
ck('起汤 6 笔合计', soupSum, 450);
ck('起汤底价（450÷150）', soup.batch_total_fen / 100 / 150, 3);
ck('文案里底价 3.00 元/斤', /3\.00\s*元\/斤/.test(text), 'true');
ck('文案里 450 元 ÷ 150 份', /450\s*元\s*÷\s*150\s*份/.test(text), 'true');

ck('鸡爪总成本（引擎）', c1.material_total_fen / 100, 617);
ck('鸡爪 617 元（文案）', /617\s*元/.test(text), 'true');
ck('鸡爪每斤 617÷25.5', (c1.material_total_fen / 100 / 25.5).toFixed(2), '24.20');
ck('鸡爪 200g 24.196×0.4', ((c1.material_total_fen / 100 / 25.5) * 0.4).toFixed(2), '9.68');
ck('文案里 24.20 / 9.68', /24\.20\s*元\/斤/.test(text) && /9\.68\s*元/.test(text), 'true');

ck('猪蹄总成本（引擎）', c2.material_total_fen / 100, 550);
ck('猪蹄 550 元（文案）', /550\s*元/.test(text), 'true');
ck('猪蹄每斤 550÷13.5', (c2.material_total_fen / 100 / 13.5).toFixed(2), '40.74');
ck('猪蹄 200g 40.74×0.4', ((c2.material_total_fen / 100 / 13.5) * 0.4).toFixed(2), '16.30');
ck('文案里 40.74 / 16.30', /40\.74/.test(text) && /16\.30/.test(text), 'true');

ck('鸭脖总成本（引擎）', c3.material_total_fen / 100, 235);
ck('鸭脖 235 元（文案）', /235\s*元/.test(text), 'true');
ck('鸭脖每斤 235÷8.4', (c3.material_total_fen / 100 / 8.4).toFixed(2), '27.98');
ck('鸭脖 200g 27.98×0.4', ((c3.material_total_fen / 100 / 8.4) * 0.4).toFixed(2), '11.19');
ck('文案里 27.98 / 11.19', /27\.98/.test(text) && /11\.19/.test(text), 'true');

ck('整锅合计 617+550+235', 617 + 550 + 235, 1402);
ck('生货合计 30×15+18×25+12×14', 30 * 15 + 18 * 25 + 12 * 14, 1068);
ck('底价合计 3×(30+18+12)', 3 * (30 + 18 + 12), 180);
ck('续料+盐姜 70+7+42+4+28+3', 70 + 7 + 42 + 4 + 28 + 3, 154);
ck('对账 1068+180+154', 1068 + 180 + 154, 1402);
ck('文案含 1,402', /1,402/.test(text), 'true');

ck('续料拆分 鸡爪 30×1.5+150÷3÷60×30', 30 * 1.5 + 150 / 3 / 60 * 30, 70);
ck('续料拆分 猪蹄 18×1.5+150÷3÷60×18', 18 * 1.5 + 150 / 3 / 60 * 18, 42);
ck('续料拆分 鸭脖 12×1.5+150÷3÷60×12', 12 * 1.5 + 150 / 3 / 60 * 12, 28);
ck('小料+料包=盐姜外 90+50', 45 + 27 + 18 + 25 + 15 + 10, 140);

ck('出成 30×85%', Math.abs(30 * 0.85 - 25.5) < 1e-9, true);
ck('出成 18×75%', Math.abs(18 * 0.75 - 13.5) < 1e-9, true);
ck('出成 12×70%', Math.abs(12 * 0.7 - 8.4) < 1e-9, true);
ck('克重 30斤=15000g', 30 * 500, 15000);
ck('克重 18斤=9000g', 18 * 500, 9000);
ck('克重 12斤=6000g', 12 * 500, 6000);
ck('200g=0.4斤', 200 / 500, 0.4);
ck('下货 60 斤 ≤ 汤重100的2/3', 60 <= 100 * 2 / 3, true);

ck('老法 550÷200', 550 / 200, 2.75);
ck('老法 550÷50', 550 / 50, 11);
ck('文案含 2.75 与 11.00', /2\.75/.test(text) && /11\.00/.test(text), 'true');

ck('第二锅文案仍 617/550/235', /仍 617 \/ 550 \/ 235/.test(text) || /617 \/ 550 \/ 235/.test(text), 'true');

// 负向：文案里不得再出现旧错
ck('文案不含「5 斤 × 22」错误', !/5\s*斤\s*×\s*22/.test(text), 'true');
ck('文案不含「100 元只除」旧表述', !/100\s*元\s*只除/.test(text), 'true');


// ⑨ 术语口径：不得出现系统不存在的「售卖卡」；第4步须给出真实规格区/复制独立卡/称重边界
const step4 = HP.lucaiSteps[4];
ck('文案不含不存在的「售卖卡」', !text.includes('售卖卡'), 'true');
ck('第4步含「每100g」「这一份多少克」「规格试算」「复制成独立卡」',
  ['每100g', '这一份多少克', '规格试算', '复制成独立卡'].every((k) => step4.how.includes(k)), 'true');
ck('第4步标明克重自填与按斤/按两产出',
  /150g\/350g\/1斤/.test(step4.how) && /产出单位直接选「斤」或「两」/.test(step4.how), 'true');
ck('称重边界已写入规则',
  HP.lucaiRule.includes('不按每单实际克数自动扣减') && HP.lucaiRule.includes('每100g成本×当月售出斤数'), 'true');

const bad = rowsOut.filter((x) => x.startsWith('❌'));
console.log(rowsOut.join('\n'));
console.log('\n总计 ' + rowsOut.length + ' 项，失败 ' + bad.length + ' 项');
process.exit(bad.length ? 1 : 0);
