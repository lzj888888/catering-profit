// cloudfunctions/getLedger/service.js —— 内嵌批次 1 calcMonthlyProfit 双利润引擎（与 saveLedger/service.js 同源）。
const { ERROR_CODES } = require('./common');

function num0(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

// ===== R257：归档月回读必须用「落库时的开关快照」 =====
// 背景（缺口由穷尽对照扫出，见 review/PLAN_2026-10-10_归档月开关快照回读.md §二）：
//   getLedger 自述「防篡改：不信任落库存量，回读时用明细重算」⇒ 归档月的展示值是**每次读都现算**的。
//   重算的入参里，明细（income/expense/direct_consume/inventory/amortize_fen/lump_sum_fen）
//   全都冻结在 acct 里不会漂；**唯独开关是读实时 shop_switch** ⇒ 归档后改一次开关，封账月的利润就变了。
//   而 saveLedger 早就把快照落库了（switch_used = 引擎产出的 {inventorySwitchOn, amortizeSwitchOn}），
//   只是**从没人读**（死字段）。
// 口径（本轮定死）：
//   · 归档月 + 快照完整 ⇒ 用快照（source='snapshot'）—— 归档=只读，含「算它用的参数」
//   · 未归档月           ⇒ 用实时（source='live'）—— 开关是实时建模控件，改了就该立刻看到效果
//   · 归档月但快照缺失/残缺 ⇒ 回落实时（source='live_no_snapshot'）
//     ⚠️ 这是**唯一一处 fail-open**：本字段上线前已归档的月份拿不到正确值，硬拒 = 用户再也看不了那个月。
//        回落到「现状行为」= 零回归；来源与理由已写在这里，改口径前先读完这段。
function resolveArchiveSwitches(input) {
  const inp = input || {};
  const LIVE = {
    inventorySwitchOn: !!inp.liveInventorySwitchOn,
    amortizeSwitchOn: !!inp.liveAmortizeSwitchOn,
  };
  if (!inp.isArchive) return Object.assign({ source: 'live' }, LIVE);
  const su = inp.switchUsed;
  const complete = !!su && typeof su === 'object'
    && typeof su.inventorySwitchOn === 'boolean'
    && typeof su.amortizeSwitchOn === 'boolean';
  if (!complete) return Object.assign({ source: 'live_no_snapshot' }, LIVE);
  return {
    inventorySwitchOn: su.inventorySwitchOn,
    amortizeSwitchOn: su.amortizeSwitchOn,
    source: 'snapshot',
  };
}

// 🔴 R740：摊销**一律计入**，本文件不再有月份闸门。
//   本文件是 calcMonthlyProfit 的内嵌副本（归档月按快照重算），「一律计入」与主副本同源。
//   冻结职责只由「归档」承担：归档月调用方直接喂落库金额（见 index.js），不走台账重算。
//   守卫 `tools/check_amort_no_gate.js` 钉死：三份引擎副本都不得再出现按月份判断摊销的判据。
function calcMonthlyProfit(clean) {
  const incomeItems = (clean && clean.incomeItems) || [];
  const expenseItems = (clean && clean.expenseItems) || [];  // R477：直接填的消耗 —— 先**归一化**再判断（不许直接 === 0）。
  //   directProvided = 「老板填过没有」（undefined/null/''/NaN ⇒ 没填）；
  //   显式填 0 与未填必须分开：填 0 = 明确声明这月没消耗，要尊重；未填 = 不知道。
  //   ⚠️ 与 calcMonthlyProfit/service.js、saveLedger/service.js 同源同口径，改一处必改三处。
  const rawDirect = (clean && clean.directConsumeFen);
  const directProvided = rawDirect !== undefined && rawDirect !== null && rawDirect !== ''
    && !(typeof rawDirect === 'number' && Number.isNaN(rawDirect));
  const directConsumeFen = directProvided ? num0(rawDirect) : 0;
  const amortizeFen = num0(clean && clean.amortizeFen);
  const inventorySwitchOn = !!(clean && clean.inventorySwitchOn);
  // round106（F2）：一次性投入（分）—— 与 saveLedger/service.js 同源同口径
  // round107：去掉「与摊销互斥」（原 amortizeSwitchOn ? 0 : lumpSumFen）。理由见 saveLedger/service.js。
  const lumpSumFen = num0(clean && clean.lumpSumFen);
  const effectiveLumpSumFen = lumpSumFen;
  const inv = (clean && clean.inventory) || {};
  const incomeTotalFen = incomeItems.reduce((s, it) => s + num0(it && it.amountFen), 0);
  const expenseTotalFen = expenseItems.reduce((s, it) => s + num0(it && it.amountFen), 0);
  const realConsumeFen = inventorySwitchOn
    ? num0(inv.openingFen) + num0(inv.purchaseFen) - num0(inv.closingFen)
    : directConsumeFen;
  const materialCostFen = realConsumeFen;
  const grossProfitFen = Math.round(incomeTotalFen - materialCostFen);
  const grossMarginRatePct = incomeTotalFen === 0 ? 0 : (grossProfitFen / incomeTotalFen) * 100;
  // 🔴 R740：一律计入（不看开关、不看月份）。金额由调用方按台账/落库快照决定。
  //   与 calcMonthlyProfit/service.js 同源同口径 —— 改一处必改三处。
  const effectiveAmortizeFen = Math.round(amortizeFen);
  // R477：参考口径取数 —— 库存开且「直接填的消耗」没有正数 ⇒ 回落倒轧。
  //   判据为什么是 ≤ 0 而不是「未填」：库存模式下前端恒传 0（subpkg/biz/month/inventory.js:240
  //   写死 `|| 0`），那个 0 是占位、不承载老板意图 ⇒ 按"未填"处理。详见 calcMonthlyProfit/service.js 头部。
  const refMaterialSource = inventorySwitchOn ? 'reverse' : 'direct';
  const refMaterialFen = inventorySwitchOn ? realConsumeFen : directConsumeFen;
  const profitCaliberVersion = 'm1_v2';
  const operationRefProfitFen = Math.round(incomeTotalFen - expenseTotalFen - refMaterialFen - effectiveLumpSumFen);
  const totalFactorRealProfitFen = Math.round(incomeTotalFen - expenseTotalFen - realConsumeFen - effectiveAmortizeFen - effectiveLumpSumFen);
  const profitDiffFen = Math.round((realConsumeFen - refMaterialFen) + effectiveAmortizeFen);
  return {
    incomeTotalFen, expenseTotalFen, materialCostFen, directConsumeFen, realConsumeFen,
    grossProfitFen, grossMarginRatePct,
    grossMarginRatePctDisplay: Math.round((grossMarginRatePct + Number.EPSILON) * 100) / 100,
    amortizeFen, effectiveAmortizeFen,
    lumpSumFen, effectiveLumpSumFen,
    operationRefProfitFen, totalFactorRealProfitFen, profitDiffFen,
    // R477：参考口径取数与来源（前端解释差异的取数单源）+ 口径版本标识
    refMaterialFen, refMaterialSource, directProvided, profitCaliberVersion,
    // 🔴 R740：摊销一律计入 ⇒ 快照恒记 true（"这个月扣了摊销"，不是"开关开着"）。
    switchUsed: { inventorySwitchOn, amortizeSwitchOn: true },
    diffCheck: operationRefProfitFen - totalFactorRealProfitFen === profitDiffFen,
  };
}

// ===================== R736：单月摊销（与 saveLedger/service.js 逐字同款） =====================
// 为什么 getLedger 也需要这一份：v2 月份摊销必须**从台账重算**，不能沿用落库的 amortize_fen
// （v2 上线前开关关着的店，落库值恒为 0）。⚠️ 与 saveLedger/service.js 的这三个函数逐字一致。
function monthIndex(ym) { const [y, m] = String(ym || '').split('-').map(Number); return y * 12 + (m - 1); }
function amountForMonth(asset, month) {
  const start = monthIndex(asset.start_month);
  const naturalEnd = start + asset.total_months - 1;
  let end = naturalEnd;
  if (asset.terminate_month) { const t = monthIndex(asset.terminate_month); if (t < naturalEnd) end = t; }
  const mi = monthIndex(month);
  if (mi < start || mi > end) return 0;
  const k = mi - start + 1, N = end - start + 1;
  const base = asset.total_months > 0 ? Math.round(asset.total_value / asset.total_months) : 0;
  if (k < N) return base;
  if (end === naturalEnd) return asset.total_value - base * (N - 1);
  return base;
}

// ===== R744：提前报废「资产处置损失」（同源函数，四副本逐字同构，守卫 check_amort_metamorphic 钉死）=====
// 规范 02_模拟测试数据集.md:185/205 + 开发规范v1.0_M1:90/94 + 04_核对清单:24 明文：
//   「终止月后未摊销余额（原值 − 已摊合计）作为资产处置/报废损失一次性计入当期」。
// R743 独立审计抓出：calcAmortize(POC) 算了 residual_loss，但它是死代码，生产链路从未消费
//   ⇒ 老板点「提前报废」、弹窗说「未摊余额将作为处置损失计入」，这笔钱实际从未进过利润表（永久蒸发）。
// 判据（三条同时成立才计）：
//   ① 资产提前终止（terminate_month 早于自然到期月）；
//   ② 且本月 === terminate_month（只在报废当月一次性计，绝不逐月重复）；
//   ③ 金额 = 原值 − base × 已摊期数（已摊期数含终止当月，因「终止当月仍摊」）。
// 闭包：历史逐月摊销和 + 本函数处置损失 ≡ 原值 ⇒ 整笔投入全部体现，不多不少。
function disposalLossForMonth(assets, month) {
  let sum = 0;
  for (const a of (assets || [])) {
    if (a.mode === 'lump' || !a.start_month || !a.terminate_month) continue;
    const start = monthIndex(a.start_month);
    const naturalEnd = start + (Number(a.total_months) || 0) - 1;
    const term = monthIndex(a.terminate_month);
    if (term < start) continue;                        // 防呆：terminate<start 的脏行不得产生 > 原值的处置损失（paidPeriods 会 ≤0）
    if (!(term < naturalEnd)) continue;                 // 非提前终止（自然到期无残值）
    if (term !== monthIndex(month)) continue;        // 只在报废当月计一次
    const paidPeriods = term - start + 1;
    const base = a.total_months > 0 ? Math.round(a.total_value / a.total_months) : 0;
    const residual = (Number(a.total_value) || 0) - base * paidPeriods;
    if (residual > 0) sum += residual;
  }
  return sum;
}

function amortizeTotalForMonth(assets, month) {
  return (assets || []).reduce((s, a) => s + amountForMonth(a, month), 0);
}

module.exports = {
  calcMonthlyProfit, resolveArchiveSwitches, ERROR_CODES,
  amortizeTotalForMonth, disposalLossForMonth, amountForMonth, monthIndex,
};