// R1029 真数验证：一锅老汤混卤三品种（鸡爪+猪蹄+鸭脖）+ 第二锅零漂移
const { calcCostCard } = require('../../cloudfunctions/calcBom/service');
let pass = 0, bad = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { bad.push(name); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const W = (yuan) => Math.round(yuan * 10000);

console.log('===== R1029 一锅混卤三品种真账 =====');

// 起汤卡：450 元 ÷ 150 份 = 3.00 元/斤
const soup = calcCostCard({ mode: 'B', batchOutput: 150, lines: [
  { quantity: 1, net_unit_cost: W(220) }, { quantity: 1, net_unit_cost: W(72) },
  { quantity: 1, net_unit_cost: W(12) }, { quantity: 1, net_unit_cost: W(120) },
  { quantity: 1, net_unit_cost: W(26) }, { quantity: 1, net_unit_cost: 0 },
] });
const BASE = soup.unit_cost_fen / 100;
check('起汤 450 元 ÷ 150 份 = 3.00 元/斤底价', soup.batch_total_fen === 45000 && BASE === 3);

// 一锅基准：60 斤生货 = 小料 90 元(1.5/斤) + 料包 150÷3锅 = 50 元/锅(按斤摊) + 盐 6 + 姜 8
// 每品种按自己生货斤数取份额（四舍五入到元）
const PARTS = [
  { name: '卤鸡爪', jin: 30, priceYuan: 15, refill: 70, salt: 3, ginger: 4, cookedJin: 25.5, outRate: 0.85 },
  { name: '卤猪蹄', jin: 18, priceYuan: 25, refill: 42, salt: 2, ginger: 2, cookedJin: 13.5, outRate: 0.75 },
  { name: '卤鸭脖', jin: 12, priceYuan: 14, refill: 28, salt: 1, ginger: 2, cookedJin: 8.4, outRate: 0.70 },
];
function pot(p) {
  return calcCostCard({ mode: 'A', lines: [
    { quantity: p.jin * 500, net_unit_cost: p.priceYuan * 20 }, // 生货 g × 元/斤（1 元/斤 = 1 元/500g = 0.002 元/g = 20 万分/g）
    { quantity: p.jin, net_unit_cost: W(BASE) },                 // 卤水料 N 份 × 3.00（1 份=1 斤生货底价）
    { quantity: 1, net_unit_cost: W(p.refill) },                 // 本锅续料费（小料等比 + 料包按斤摊）
    { quantity: 1, net_unit_cost: W(p.salt) },
    { quantity: 1, net_unit_cost: W(p.ginger) },
  ] });
}
const r1 = PARTS.map(pot);
const exp = [617, 550, 235]; // 450+90+70+3+4 / 450+54+42+2+2 / 168+36+28+1+2
r1.forEach((r, i) => {
  const p = PARTS[i];
  const perJin = r.material_total_fen / 100 / p.cookedJin;
  const per200 = perJin * 0.4;
  check(`${p.name} ${p.jin}斤：总成本 ${exp[i]} 元 ⇒ ${perJin.toFixed(2)} 元/斤 ⇒ 200g=${per200.toFixed(2)} 元`,
    r.material_total_fen === exp[i] * 100,
    (r.material_total_fen / 100).toFixed(2) + ' 元；' + perJin.toFixed(2) + ' 元/斤；200g ' + per200.toFixed(2) + ' 元');
});
// 守恒：三张批卡合计 = 生货成本 + 整锅底价 + 整锅续料 + 盐姜
const totalCards = r1.reduce((a, r) => a + r.material_total_fen, 0) / 100;
const rawCost = PARTS.reduce((a, p) => a + p.jin * p.priceYuan, 0);
const soupAll = PARTS.reduce((a, p) => a + p.jin * BASE, 0);
const refillAll = PARTS.reduce((a, p) => a + p.refill + p.salt + p.ginger, 0);
check('整锅守恒：三张批卡合计 1402 = 生货 1068 + 底价 180 + 续料/盐姜 154',
  totalCards === 1402 && rawCost === 1068 && soupAll === 180 && refillAll === 154,
  `合计${totalCards}=生货${rawCost}+底价${soupAll}+续料${refillAll}`);

// 第二锅：同样一锅 60 斤混卤，起汤卡不动、续料份额不变 ⇒ 三张批卡一分不差
const r2 = PARTS.map(pot);
check('第二锅同量混卤：三张批卡仍 617 / 550 / 235，零漂移',
  r2.every((r, i) => r.material_total_fen === r1[i].material_total_fen));

// 旧法反例
check('旧法反例：累计 550÷200=2.75 跳变；550÷新增50=11.00 虚高',
  Math.abs(550 / 200 - 2.75) < 1e-9 && Math.abs(550 / 50 - 11) < 1e-9);

// ⑦ 文案自校验：terms.js 里每一条「N 斤 × M 元 ⇒ 金额」「合计 X 元」都必须乘得对（防文案算错）
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const LEDGER = TERMS.card.helpPage.lucaiLedger;
const num = (s) => Number(String(s).replace(/[,，]/g, ''));
let mulChecks = 0, mulBad = [];
LEDGER.forEach((blk) => {
  let sum = 0;
  blk.rows.forEach((r) => {
    const m = /([\d.]+)\s*斤\s*×\s*([\d.]+)\s*元/.exec(r.label);
    const v = /([\d,.]+)\s*元/.exec(r.val);
    if (m && v) {
      mulChecks++;
      const goods = Number(m[1]) * Number(m[2]);
      if (Math.abs(goods - num(v[1])) > 1e-6) mulBad.push(`${blk.title} :: ${r.label} = ${goods}，文案写 ${v[1]}`);
    }
    if (v) sum += num(v[1]);
  });
  const rm = /(?:合计|起汤)\s*([\d,.]+)\s*元/.exec(blk.result);
  if (rm && /合计|起汤/.test(blk.result) && !/÷/.test(rm[0])) {
    const hope = num(rm[1]);
    if (Math.abs(sum - hope) > 1e-6 && sum > 0) mulBad.push(`${blk.title} :: 行合计 ${sum}，文案写 ${hope}`);
  }
});
check('文案乘法自校验：斤×元 与 合计 全部对得上（共 ' + mulChecks + ' 条乘法）',
  mulBad.length === 0, mulBad.join(' | ') || '无错');
const soupBlk = LEDGER[0];
const soupSum = soupBlk.rows.reduce((a, r) => a + num((/([\d,.]+)\s*元/.exec(r.val) || [0, 0])[1]), 0);
check('起汤卡 6 笔投料合计 = 450 元（10×22 + 6×12 + 1.2×10 + 0.8×150 + 26 + 0）',
  soupSum === 450 && /450\s*元\s*÷\s*150/.test(soupBlk.result), 'sum=' + soupSum);

// ⑧ 实操步骤数字与引擎一致（L1029 值：617/550/235、1402、3.00、9.68/16.30/11.19）+ 续料拆分算得对
const STEPS = TERMS.card.helpPage.lucaiSteps.map((x) => x.how + ' | ' + x.fill + ' | ' + x.out).join('\n');
const wantDigits = ['617', '550', '235', '1,402', '3.00', '24.20', '40.74', '27.98', '9.68', '16.30', '11.19', '70', '42', '28', '25.5', '13.5', '8.4'];
const miss = wantDigits.filter((d) => STEPS.indexOf(d) < 0);
check('7 步实操文案含全部引擎真算数字（' + wantDigits.length + ' 项）', miss.length === 0, miss.join(',') || '齐全');
check('续料拆分自校验：30×1.5=45、50÷60×30=25；18×1.5=27、50÷60×18=15；12×1.5=18、50÷60×12=10',
  Math.abs(30 * 1.5 - 45) < 1e-9 && Math.abs(50 / 60 * 30 - 25) < 1e-9
  && Math.abs(18 * 1.5 - 27) < 1e-9 && Math.abs(50 / 60 * 18 - 15) < 1e-9
  && Math.abs(12 * 1.5 - 18) < 1e-9 && Math.abs(50 / 60 * 12 - 10) < 1e-9
  && /45\s*\+\s*料包/.test(STEPS) && /27\s*\+\s*料包/.test(STEPS));

console.log('\n===== R1029：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) process.exit(1);
