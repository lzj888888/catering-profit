// cloudfunctions/common/cardAccess.js —— 🔴 R955：过期后超额成本卡「只读」判定（单源纯函数）
//
// 背景（李老师定 · B 方案 · A 语义「冻结 + 标注截止日」）：
//   · 付费到期不续费：数据不删、可看可算可删；编辑已有卡不占配额；**新建**仍受免费额度 20 张限制；
//   · 到期后给 **14 天宽限期**：宽限期内照常编辑（不锁）；
//   · 宽限期过后：卡数 > 免费额度（20）时，按最早创建排序，**前 20 张可编辑，其余只读**
//     —— 只读 = 不能编辑、不随原料改价自动改写（冻结在最后保存版本），页面标「数据截至 X 月 X 日」；
//   · 续费（expire_at 重新生效）或删到 ≤ 20 张 ⇒ 自动恢复可编辑。
//
// ⚠️ 本模块只判定、不读写库；调用方（saveCostCard/syncCostCard/getCostCard）各自取数后喂进来。
// ⚠️ 额度值不硬编码：freeLimit 由调用方从 feature_permissions.plan_free.limits.cost_card 注入
//    （与 checkQuota / judgeCardQuota 同口径「唯一真相源」）；这里只有宽限期这一条政策常量。
// ⚠️ 新增符号必须在 common/index.js 聚合导出（genId 事故族，伴侣守卫 check_requires §2）。

'use strict';

// 政策常量：到期后宽限期天数（李老师 2026-12-21：7–14 天，取 14 天）
const CARD_GRACE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 宽限期截止时间戳（ms）。无到期记录（expireAt ≤ 0）⇒ 0（没有"到期"可言，按免费档直接判）。
 * @param {number} expireAt 权益到期毫秒
 * @returns {number}
 */
function graceUntilOf(expireAt) {
  const e = Number(expireAt) || 0;
  if (!(e > 0)) return 0;
  return e + CARD_GRACE_DAYS * DAY_MS;
}

/**
 * 按 card_code 去重并取「最早创建时间」（排序用；版本模型只 INSERT，同一 card_code 多版本共享创建序）。
 * @param {Array} cards shop_cost_card 活跃行（已过滤 is_deleted）
 * @returns {Array<{card_code:string, created_at:number}>} 按 created_at 升序、card_code 升序
 */
function orderActiveCards(cards) {
  const byCode = new Map();
  for (const c of (cards || [])) {
    const code = c && c.card_code ? String(c.card_code) : '';
    if (!code) continue;
    if (c.calc_status === 'draft') continue;   // 草稿不占额度（与 checkQuota / judgeCardQuota 同口径）
    const at = Number(c.created_at) || 0;
    const cur = byCode.get(code);
    if (cur == null || (at > 0 && (cur === 0 || at < cur))) byCode.set(code, at);
  }
  return Array.from(byCode.entries())
    .map(([card_code, created_at]) => ({ card_code: card_code, created_at: created_at }))
    .sort((a, b) => (a.created_at - b.created_at) || (a.card_code < b.card_code ? -1 : (a.card_code > b.card_code ? 1 : 0)));
}

/**
 * 成本卡访问判定（纯函数，便于 selftest）。
 * @param {object} p
 *   - cards: shop_cost_card 活跃行（可含多版本；内部按 card_code 去重）
 *   - expireAt: 权益到期毫秒（loadExpireAt 结果；0 = 从未付费）
 *   - paid: 是否付费有效（**必须由调用方用 common.isPaid(expireAt, now) 算好传入** —— 到期判定单源在 common/entitlement.js，本文件不得再写一遍 expireAt > now）
 *   - now: 当前毫秒（不传取 Date.now）
 *   - freeLimit: 免费额度（= feature_permissions.plan_free.limits.cost_card，通常 20）
 *   - graceDays: 可选，覆盖宽限天数（默认 CARD_GRACE_DAYS）
 * @returns {object} {
 *   paid, graceActive, graceUntil, graceDays, freeLimit, total, readonlyCount,
 *   editableCodes: string[], readonlyCodes: string[], readonlyMap: {code:true}
 * }
 * @throws 缺 freeLimit（非正数/非数字）⇒ 抛错（调用方转 SYSTEM_ERROR，不静默放行）
 */
function cardAccessOf(p) {
  const q = p || {};
  const freeLimit = Number(q.freeLimit);
  if (!(freeLimit > 0)) {
    const e = new Error('配额配置缺失（plan_id=plan_free.limits.cost_card）');
    e.code = 'SYSTEM_ERROR';
    throw e;
  }
  const now = (q.now == null) ? Date.now() : Number(q.now);
  const expireAt = Number(q.expireAt) || 0;
  const graceDays = (q.graceDays == null) ? CARD_GRACE_DAYS : Number(q.graceDays);
  const paid = q.paid === true;
  const graceUntil = graceUntilOf(expireAt);
  // 宽限期只在「曾经付过费、现已到期」时有意义（expireAt > 0 且 now ≤ graceUntil）
  const graceActive = !paid && expireAt > 0 && now <= graceUntil;
  const ordered = orderActiveCards(q.cards || []);
  const total = ordered.length;
  const editableCodes = [];
  const readonlyCodes = [];
  const readonlyMap = {};
  // 可以全量编辑的三种情形：付费有效 / 未超额度 / 宽限期内
  const allEditable = paid || total <= freeLimit || graceActive;
  for (let i = 0; i < ordered.length; i++) {
    const code = ordered[i].card_code;
    if (allEditable || i < freeLimit) editableCodes.push(code);
    else { readonlyCodes.push(code); readonlyMap[code] = true; }
  }
  return {
    paid: paid,
    graceActive: graceActive,
    graceUntil: graceUntil,
    graceDays: graceDays,
    freeLimit: freeLimit,
    total: total,
    readonlyCount: readonlyCodes.length,
    editableCodes: editableCodes,
    readonlyCodes: readonlyCodes,
    readonlyMap: readonlyMap,
  };
}

/**
 * 某张卡当前是否只读。
 * @param {object} access cardAccessOf 结果
 * @param {string} cardCode
 * @returns {boolean}
 */
function isCardReadonly(access, cardCode) {
  if (!access || !access.readonlyMap) return false;
  return access.readonlyMap[String(cardCode || '')] === true;
}

module.exports = {
  CARD_GRACE_DAYS, DAY_MS,
  graceUntilOf, orderActiveCards, cardAccessOf, isCardReadonly,
};
