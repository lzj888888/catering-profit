// utils/dishReviewRules.js —— 菜单分析「低毛利 / 样本不足 / 成本待确认」判定**单源**（R921）
//
// 为什么单独建这个文件（三司会诊两家共同要求）：
//   豆包：「把'是否低于阈值''是否样本不足'写成一个共用函数，导出和页面筛选都调用它。
//          否则两处口径迟早不一致。」
//   功夫：「短标签和页面上的文案用同一个常量，避免两处措辞漂移。」
//   ⇒ 页面筛选、导出两列、建议动作标签，**三处必须调同一份判定**，不许各写一套。
//
// 口径（两家裁定后的定稿）：
//   · 「低于阈值」= **严格小于**（等于不算）。两家都明确要求写清这条边界。
//   · 卖不到 10 份 ⇒ `sample_short`：毛利率**照给数值**（它由售价和成本算出，与销量无关），
//     但**不做低毛利判定**、**不给正常动作标签**。豆包：「毛利率由售价和成本卡算出，
//     与销量无关，仍要显示数值」。
//   · 缺成本卡 ⇒ `no_cost`：毛利率**留空**（不写 0 —— 写 0 会变成"极高毛利"，比空更坏）。
//   · 多张卡未确认 ⇒ `pending`：同样留空，不判定。
//   · 售价 ≤ 0 / 份数 ≤ 0 ⇒ `price_abnormal`：不给百分比、不判定。
//     （豆包：「不能返回 Infinity、负百分比或直接标红」）
//
// ⚠️ 本文件是**纯函数层**：不 require 任何外部包、不碰 wx、不碰 db。
'use strict';

// 与 pages/m3/dishreview/index.js 的 LOW_SAMPLE_QTY 必须一致（那边有守卫钉住）
const LOW_SAMPLE_QTY = 10;

// 状态机取值（导出「低毛利关注」列直接用它映射成中文）
const STATE = {
  OK: 'ok',                       // 已确认成本 + 销量达标 → 判定
  SAMPLE_SHORT: 'sample_short',   // 卖不到 10 份 → 不判定
  NO_COST: 'no_cost',             // 没有成本卡 → 留空
  PENDING: 'pending',             // 多张卡未确认 → 留空
  PRICE_ABNORMAL: 'price_abnormal', // 售价/份数异常 → 不判定
};

// 建议动作短标签（两家都要求：短、逐行重复、不重复长句）
//   🔴 只给弱动作 —— 涨价/缩份/下架一律不出现（产品红线）。
//   豆包建议台柱子用「保持头版」比「放头版」更准确（它本来就在头版）。
const ACTION_LABEL = {
  star: '保持头版',
  traffic: '调整位置',
  potential: '放头版',
  cut: '先观察',
};

/**
 * 取一行菜的食材毛利率（%）。
 * 🔴 复用云端已算好的 `marginPct`（= grossFen / amountFen × 100），**不在这里重算**
 *   —— 重算就会与页面显示的百分比出现"差 0.01"这类两处不一致。
 * @returns {number|null} null = 算不出（缺卡 / 待确认 / 售价异常）
 */
function marginPctOf(row) {
  if (!row) return null;
  const v = row.marginPct;
  if (v == null) return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

/**
 * 判定一行的低毛利状态。**页面筛选与导出两列都必须调它**。
 * @param {Object} row 一行菜（至少含 qty / amountFen / marginPct / qKey；可选 hasCard / pendingCost / lowSample）
 * @param {number} threshold 阈值（%）
 * @returns {{state:string, marginPct:number|null, below:boolean|null}}
 *   below: true=低于阈值 / false=不低于 / null=不判定（样本不足·缺卡·待确认·异常）
 */
function judgeLowMargin(row, threshold) {
  if (!row) return { state: STATE.NO_COST, marginPct: null, below: null };

  // ① 缺成本卡（显式标记优先；四象限行不会走到这里）
  if (row.hasCard === false || row.noCost === true) {
    return { state: STATE.NO_COST, marginPct: null, below: null };
  }
  // ② 多张卡未确认
  if (row.pendingCost === true) {
    return { state: STATE.PENDING, marginPct: null, below: null };
  }
  // ③ 售价/份数异常 —— 不能给 Infinity 或负百分比
  const qty = Number(row.qty) || 0;
  const amountFen = Number(row.amountFen) || 0;
  if (!(amountFen > 0) || !(qty > 0)) {
    return { state: STATE.PRICE_ABNORMAL, marginPct: null, below: null };
  }
  const mp = marginPctOf(row);
  if (mp == null) return { state: STATE.PRICE_ABNORMAL, marginPct: null, below: null };

  // ④ 样本不足：毛利率照给，但不判定
  const lowByRule = row.lowSample === true || qty < LOW_SAMPLE_QTY;
  if (lowByRule) return { state: STATE.SAMPLE_SHORT, marginPct: mp, below: null };

  // ⑤ 正常判定：**严格小于**（等于不算）
  const th = Number(threshold);
  if (!isFinite(th)) return { state: STATE.OK, marginPct: mp, below: null };
  return { state: STATE.OK, marginPct: mp, below: mp < th };
}

/**
 * 该不该出现在「只看低于阈值」的筛选结果里。
 * 两家都要求：样本不足 / 待确认 / 缺卡 **不得**因为空值或 0 值被筛进"低毛利"。
 */
function isLowMarginRow(row, threshold) {
  const r = judgeLowMargin(row, threshold);
  return r.state === STATE.OK && r.below === true;
}

/**
 * 取这一行的建议动作**短标签**（逐行重复、每行自包含）。
 * 两家都要求：样本不足 / 待确认 / 缺卡 **不打正常动作标签**
 *   —— 否则老板会以为系统已经给出了经营判断。
 * @returns {string}
 */
function actionLabel(row) {
  if (!row) return '';
  const j = judgeLowMargin(row, NaN);
  if (j.state === STATE.NO_COST) return '缺成本卡';
  if (j.state === STATE.PENDING) return '成本待确认';
  if (j.state === STATE.PRICE_ABNORMAL) return '售价异常';
  if (j.state === STATE.SAMPLE_SHORT) return '样本不足';
  return ACTION_LABEL[row.qKey] || '';
}

/** 状态 → 导出「低毛利关注」列的中文值 */
function belowText(row, threshold) {
  const j = judgeLowMargin(row, threshold);
  if (j.state === STATE.NO_COST) return '缺成本卡';
  if (j.state === STATE.PENDING) return '成本待确认';
  if (j.state === STATE.PRICE_ABNORMAL) return '售价异常';
  if (j.state === STATE.SAMPLE_SHORT) return '样本不足';
  if (j.below === true) return '是';
  if (j.below === false) return '否';
  return '';
}

module.exports = {
  LOW_SAMPLE_QTY,
  STATE,
  ACTION_LABEL,
  marginPctOf,
  judgeLowMargin,
  isLowMarginRow,
  actionLabel,
  belowText,
};
