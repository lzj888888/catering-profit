// utils/verdictView.js —— 把引擎判断（机器码）翻成顶部那一句话（R813 · 队列 #163）
//
// 为什么单独抽出来（而不是写在结果页里）：
//   ① 能让守卫**用真出参跑断言**：写进页面就只能 grep 字符串，测不到「毛利为正的亏损店会不会被指错方向」；
//   ② 判断与措辞分离：判断在 `utils/interpretation.js`（12 条确定性规则），措辞在 `TERMS.resultPage`，
//      本模块只做「按 code 选哪一句、带哪个数」——**一个新数字都不算**。
//
// 边界（改这个文件前先读）：
//   · 不判断：没有 code 就不出话（返回空串 ⇒ 调用方保留原句），绝不"看起来像亏就自己下结论"。
//   · 不引外部基准：句子里只说「往哪一头动」，不说「能省多少」「多高算高」。
//   · 只返回 `{text, level}`：text 空 ⇒ 顶部那句不改写；level 只用于把红/黄带换个颜色。
//
// 展示优先级（为什么是这个顺序）：
//   LOSS（亏了）> BELOW_BREAKEVEN（没到保本线）> THIN_SAFE_MARGIN（快到了）。
//   亏损时老板只想知道「先动哪一头」，所以把 PROFIT_ATTRIBUTION 的 cause 并进同一句里；
//   没亏但没到保本线时，缺口性质（缺量 / 缺价）才是可动的信息。
'use strict';

const { TERMS } = require('../miniprogram/i18n/terms.js');

// 🔴 这些码**故意不上顶部那一句**，每条都有原因。
//   为什么要写成显式清单：`interpretation.js` 以后新增一条规则时，若没人在这里表态，
//   守卫 `check_verdict_display` 会当场判红（「新码无人认领」）——
//   否则新判断永远不上屏、也没人发现，等于白做（R812 的教训：做完了没接线）。
const SILENT = [
  'NO_LEDGER',        // 未建档 ⇒ 结果页走空态，顶部那句根本不渲染
  'NO_REVENUE',       // 没营收 ⇒ 保本线算不出，按原句说正负即可
  'NO_FIXED_COST',    // 没填固定成本 ⇒ 同上
  'TWO_CALIBER_DIFF', // 两口径差异在利润卡下钻里逐项解释，挤到顶部会把结论顶掉
  'ANOMALY_ITEMS',    // 异常项在下面「异常核对清单」卡里单独列，不在这句里混说
  'HISTORY_SHORT',    // 历史太短 ⇒ 本来就不出对照，顶部无需解释
  'NO_SIGNAL',        // 没有红黄 ⇒ 顶部保持原句（健康那句），不必再说一遍
];

/**
 * 分 → 「¥3,200」。只用于句中差额，**不做业务计算**（差额由 interpretation 出）。
 * 四舍五入到元：老板看这句话是要做决定的，带两位小数反而看不清量级。
 */
function money(fen, cur) {
  const n = Math.abs(Number(fen) || 0);
  const yuan = Math.round(n / 100);
  return (cur || '¥') + String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * @param {object} v  `interpretation.buildInterpretation()` 的原样出参
 * @returns {{text:string, level:string}}  text 为空表示「引擎没话说，顶部保持原句」
 */
function pick(v) {
  const R = TERMS.resultPage;
  const items = (v && Array.isArray(v.items)) ? v.items : [];
  const by = {};
  items.forEach(function (it) { if (it && it.code) by[it.code] = it; });
  const params = function (code) {
    return (by[code] && by[code].params) || {};
  };

  // ① 亏损：唯一「不用解释也得先说」的事。归因能用就用，用不了不编方向。
  if (by.LOSS) {
    const cause = params('PROFIT_ATTRIBUTION').cause;
    if (cause === 'cost_or_pricing') return { text: R.bandVerdictLossPricing, level: 'red' };
    if (cause === 'fixed_cost_or_scale') return { text: R.bandVerdictLossFixed, level: 'red' };
    // 毛利字段缺失 ⇒ interpretation 故意不判归因（fail-closed）。此处同样不许猜：
    //   退回一句**不带方向**的，而不是保留原来那句「从食材成本或售价上找空间」（那正是猜）。
    return { text: R.bandVerdictLossUnknown, level: 'red' };
  }

  // ② 没到保本线：差额是老板唯一能动的东西，必须带出来。
  if (by.BELOW_BREAKEVEN) {
    const gap = money(params('BELOW_BREAKEVEN').gapFen, R.cur);
    const kind = params('BREAKEVEN_GAP_KIND').kind;
    if (kind === 'volume_gap') return { text: R.bandVerdictBelowBeVol(gap), level: 'red' };
    if (kind === 'pricing_structure') return { text: R.bandVerdictBelowBePrice(gap), level: 'red' };
    return { text: R.bandVerdictBelowBe(gap), level: 'red' };
  }

  // ③ 离保本线很薄：有利润但经不起掉营收 ⇒ 黄带（不是红：还没亏）。
  if (by.THIN_SAFE_MARGIN) {
    return { text: R.bandVerdictThinMargin(params('THIN_SAFE_MARGIN').safeMarginPct), level: 'yellow' };
  }

  // ④ 其余（健康 / 无信号 / 历史太短 / 未建档 / 差异 / 异常清单）⇒ 不改写顶部原句。
  //   这些码见文件头的 `SILENT` 清单（每条都有不上屏的理由，新增码必须先在那里表态）。
  return { text: '', level: '' };
}

module.exports = { SILENT: SILENT, pick: pick, money: money };
