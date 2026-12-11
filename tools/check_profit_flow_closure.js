// tools/check_profit_flow_closure.js —— 第 334 套件（R815）
//
// 守：M1 结果页「钱是怎么算出来的」五行等式，必须和落库利润**算得平**。
//
// 🔴 为什么值得单独一个套件：
//   R810 在「外卖到手账」抓到过一次同类 bug —— 营收 − 平台扣费 ≠ 到手，差一个补贴额。
//   R815 又在**全页最核心的那张卡**（主数字 + 五行展开）抓到一次，而且更严重：
//     云函数 totalFactorRealProfitFen = 收入 − 费用 − 食材 − 摊销 − **一次性投入**
//     页面五行只摆了前四项 ⇒ 老板点开「钱是怎么算出来的」照着减，结果比利润卡上的数字
//     多出正好一笔一次性投入（实测 50,000 分场景差额就是 500,000 分？不，差额 = 500,000 分 = ¥5,000）。
//   这类 bug 的特征：**每个数字单独看都对，只有按页面顺序做一次减法才暴露**。
//   守卫查不了「展示对不对」，但查得了「这几个数摆在一起平不平」。
//
// 本套件同时守取数**来源**：`effective_lump_sum_fen` 在 getLedger 出参**顶层**，不在 `result` 里
// （`cloudfunctions/getLedger/index.js:369`）。从 `res`（= d.result）取恒为 undefined，
// 页面就永远不显示这一项，而利润里照扣 ⇒ bug 复活且门禁全绿。变异 M2 专门证这条。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { calcMonthlyProfit } = require(path.join(ROOT, 'cloudfunctions/saveLedger/service.js'));

const srcOf = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const pageJs = srcOf('subpkg/biz/month/result.js');
const pageWxml = srcOf('subpkg/biz/month/result.wxml');
const terms = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.resultPage;

let pass = 0;
let fail = 0;
function ok(code, msg) { pass++; console.log('  ✅ ' + code + ' ' + msg); }
function no(code, msg) { fail++; console.log('  ❌ ' + code + ' ' + msg); }

// ===== 按「页面的算法」把 getLedger 出参拼成五行，看平不平 =====
// 刻意复刻页面取值路径（而不是复刻云函数公式）—— 只有这样才测得到「页面漏了一项」。
function flowFromLedger(d) {
  const res = d.result || {};
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const income = num(res.income_total_fen);
  const material = num(res.real_consume_fen);
  const expense = num(res.expense_total_fen);
  const amortize = num(res.effective_amortize_fen);
  // 🔴 与 result.js 同款取值：从 **d** 顶层取，不是从 res 取
  const lumpRaw = d.effective_lump_sum_fen;
  const showLump = (Number(lumpRaw) || 0) > 0;
  const lump = showLump ? num(lumpRaw) : 0;
  return {
    income, material, expense, amortize, lump, showLump,
    sum: income - material - expense - amortize - lump,
    stated: num(res.total_factor_real_profit_fen),
  };
}

const BASE = {
  incomeItems: [{ amountFen: 1000000 }],
  expenseItems: [{ amountFen: 200000 }],
  directConsumeFen: 300000,
  inventorySwitchOn: false,
  amortizeFen: 0,
  lumpSumFen: 0,
};

function ledgerOf(clean) {
  const r = calcMonthlyProfit(clean);
  return {
    result: {
      income_total_fen: r.incomeTotalFen,
      real_consume_fen: r.realConsumeFen,
      expense_total_fen: r.expenseTotalFen,
      effective_amortize_fen: r.effectiveAmortizeFen,
      total_factor_real_profit_fen: r.totalFactorRealProfitFen,
    },
    effective_lump_sum_fen: r.effectiveLumpSumFen,
  };
}

// ---------- A 组：四类月份的等式必须成立 ----------
const cases = [
  { code: 'A1', name: '普通月（无摊销无投入）', clean: { ...BASE } },
  { code: 'A2', name: '只有一次性投入 ¥5,000', clean: { ...BASE, lumpSumFen: 500000 } },
  { code: 'A3', name: '摊销 ¥3,000 + 投入 ¥5,000（两笔共存）', clean: { ...BASE, amortizeFen: 300000, lumpSumFen: 500000 } },
  { code: 'A4', name: '盘点模式 + 投入（食材走倒轧）', clean: { ...BASE, inventorySwitchOn: true, inventory: { openingFen: 100000, purchaseFen: 400000, closingFen: 150000 }, lumpSumFen: 500000 } },
];

cases.forEach((c) => {
  const f = flowFromLedger(ledgerOf(c.clean));
  if (f.sum === f.stated) ok(c.code, c.name + ' 五行算得平（' + f.sum + ' = ' + f.stated + '）');
  else no(c.code, c.name + ' 五行算不平：算出来 ' + f.sum + '，利润卡写 ' + f.stated + '，差 ' + (f.sum - f.stated) + ' 分');
});

// ---------- B 组：条件渲染判据 ----------
(function () {
  const f0 = flowFromLedger(ledgerOf({ ...BASE }));
  if (f0.showLump === false) ok('B1', '没有一次性投入时 showLump=false ⇒ 不渲染这一行（不摆 0 的废话行）');
  else no('B1', '没有投入也 showLump=true ⇒ 会多渲染一个 ¥0.00 的行');

  const f1 = flowFromLedger(ledgerOf({ ...BASE, lumpSumFen: 500000 }));
  if (f1.showLump === true && f1.lump === 500000) ok('B2', '有一次性投入时 showLump=true 且金额正确（¥5,000）');
  else no('B2', '有投入时 showLump/lump 不对：show=' + f1.showLump + ' lump=' + f1.lump);
}());

// ---------- C 组：取数来源（本次 bug 的根因）----------
// 从 res（= d.result）取会拿到 undefined ⇒ 恒不显示。构造这个错误取法，必须算出「不平」。
(function () {
  const d = ledgerOf({ ...BASE, lumpSumFen: 500000 });
  const res = d.result;
  const wrongRaw = res.effective_lump_sum_fen; // 错误取法
  const wrongShow = (Number(wrongRaw) || 0) > 0;
  if (wrongShow === false) ok('C1', '错误取法（从 res 取）确实拿不到值 ⇒ 证明必须从 d 顶层取，不是风格问题');
  else no('C1', '从 res 竟能取到一次性投入 ⇒ 本守卫的前提错了，需重新确认出参结构');

  if (/effectiveLumpSum:\s*fen\(d\.effective_lump_sum_fen\)/.test(pageJs)) {
    ok('C2', 'result.js 从 d.effective_lump_sum_fen 取数（正确层级）');
  } else {
    no('C2', 'result.js 取一次性投入的来源不对 ⇒ 若写成 res.*，页面恒不显示而利润照扣');
  }
}());

// ---------- D 组：模板与文案在位 ----------
if (/r\.showLump/.test(pageWxml) && /\{\{t\.flowLump\}\}/.test(pageWxml)) {
  ok('D1', 'wxml 条件渲染 showLump 且绑定 flowLump 文案');
} else {
  no('D1', 'wxml 缺 showLump 条件或 flowLump 绑定 ⇒ 等式在页面上仍然缺项');
}

if (terms.flowLump === '一次算清') ok('D2', 'flowLump 文案 = 「一次算清」（与 lumpSectionTitle 同一用词）');
else no('D2', 'flowLump 文案与「一次算清」不一致：' + terms.flowLump);

// 文案不得再写死四项枚举（R815 前的写法：收入 − 原料 − 费用 − 摊销 = 真实利润）
if (!/收入\s*−\s*原料\s*−\s*费用\s*−\s*摊销/.test(terms.flowHint)) {
  ok('D3', 'flowHint 未再写死「收入−原料−费用−摊销」四项（有投入时那个公式是错的）');
} else {
  no('D3', 'flowHint 仍写死四项 ⇒ 有一次性投入的月份，说明文字与五行自相矛盾');
}

if (/flowLump:\s*TERMS\.resultPage\.flowLump/.test(pageJs)) {
  ok('D4', 'flowLump 已登记进 t 逐键映射（否则 WXML 取到空串）');
} else {
  no('D4', 'flowLump 未登记进 t 映射 ⇒ 页面静默空白');
}

// ---------- E 组：反恒真（判据必须能判红）----------
(function () {
  // E1：把一次性投入从「页面算法」里摘掉，A2 必须变成不平
  const d = ledgerOf({ ...BASE, lumpSumFen: 500000 });
  const res = d.result;
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const withoutLump = num(res.income_total_fen) - num(res.real_consume_fen)
    - num(res.expense_total_fen) - num(res.effective_amortize_fen);
  if (withoutLump !== num(res.total_factor_real_profit_fen)) {
    ok('E1', '摘掉投入项就平不了（差额 ' + (withoutLump - num(res.total_factor_real_profit_fen)) + ' 分 = 投入额）⇒ 这一项不是装饰');
  } else {
    no('E1', '摘掉投入项仍然平 ⇒ 本套件的等式恒真，什么都没测');
  }

  // E2：变异 —— 把页面取数改成从 res 取，flowFromLedger 必须算出不平
  const mutated = Object.assign({}, d, { effective_lump_sum_fen: undefined });
  const f = flowFromLedger(mutated);
  if (f.sum !== f.stated) ok('E2', '变异「取不到投入额」会被判不平（真跑路径有牙）');
  else no('E2', '取不到投入额竟然还是平的 ⇒ flowFromLedger 在自欺');
}());

console.log('\n  结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);
