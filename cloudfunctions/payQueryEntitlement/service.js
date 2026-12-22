// cloudfunctions/payQueryEntitlement/service.js —— 批次 5 · 权益出参映射（纯函数）
// 权限判定解耦铁律（批次 5 §2.4）：前端**只读 expire_at 一个字段**判定；
// 空/过期 = 免费档；有效 = 付费档。不读 plan_id。有效期以服务端 UTC 为准。
const { ERROR_CODES, isPaid } = require('./common');

/**
 * 映射权益出参。
 * @param {object|null} ent shop_entitlement 文档（无记录传 null）
 * @param {number} serverNowMs 服务端 UTC 毫秒（调用方注入，防篡改）
 * @returns {object} { expire_at, is_active, source, days_left, renewed }
 *   - expire_at: 0 表示无记录/免费档
 *   - is_active: 单源 isPaid(expire_at, now) 判定（不手写比较）
 *   - days_left: 剩余天数（按服务端 UTC 计算，向上取整；过期为负数）
 *     🔴 2026-12-22 审计修复（P2）：原 Math.floor 会把「不足 1 天但仍在有效期」的剩余时间算成 0，
 *       导致到期提醒（expireSoonDays: 0<days_left<=7）漏发。改 Math.ceil：23 小时 → 1 天 ⇒ 仍提醒。
 */
function entitlementToOut(ent, serverNowMs) {
  const now = Number(serverNowMs) || Date.now();
  if (!ent) {
    return { expire_at: 0, is_active: false, source: '', days_left: 0 };
  }
  const expireAt = Number(ent.expire_at) || 0;
  const active = isPaid(expireAt, now);   // 🔒 判定走单源 common/entitlement.js::isPaid（禁手写第二遍）
  const daysLeft = Math.ceil((expireAt - now) / (24 * 3600 * 1000));
  return {
    expire_at: expireAt,
    is_active: active,
    source: ent.source || '',
    days_left: active ? daysLeft : Math.max(daysLeft, 0),
  };
}

module.exports = { entitlementToOut, ERROR_CODES };