// cloudfunctions/adminGrantEntitlement/service.js —— 批次 6 · 手动调权编排（注入式纯逻辑，可单测）
//
// 核心规则（批次 6 §2.3，对齐 v1.4 §10.10）：
//   · 未到期 → 新 expire_at = 原 expire_at + days（累加，不覆盖）
//   · 已过期/无记录 → 新 expire_at = 操作当日 + days（不顺延原到期）
// ⚠️ 不接触 wx-server-sdk；db 操作全部由调用方注入（deps），便于纯 node 单测。
const { calcGrantExpireAt } = require('./adminAuth');

/**
 * 手动调权（幂等 + 留痕由调用方保证；本函数负责规则与审计数据组装）。
 * @param {object} deps {
 *   nowMs, clientRequestId,
 *   readEntitlement: async (userId) => 文档|null,
 *   upsertEntitlement: async (doc) => void,   // 有 _id → update；无 → add
 *   checkIdempotent: async (key) => boolean,  // true=已处理过
 *   writeAudit: async (p) => void,
 * }
 * @param {object} input { userId, days, reason, operatorId }
 * @returns {Promise<object>} { user_id, expire_at, before_expire_at, source:'manual' }
 * @throws {{code:'ADMIN_OP_IDEMPOTENT'}} 幂等命中
 */
async function grantEntitlement(deps, input) {
  const now = deps.nowMs || Date.now();
  const userId = input.userId;
  // 🔴 R927g 按店收费：权益主体 = shop_id（每店一行）；缺省回落 userId（旧测试/旧调用）
  const shopId = input.shopId || '';
  const days = input.days;
  const reason = (input.reason || '').trim();
  const key = deps.clientRequestId ? `adm_grant_${deps.clientRequestId}` : '';

  // 幂等预检
  if (key && await deps.checkIdempotent(key)) {
    const e = new Error('重复提交');
    e.code = 'ADMIN_OP_IDEMPOTENT';
    throw e;
  }

  // 读当前权益
  const ent = await deps.readEntitlement(shopId || userId);
  const beforeExpireAt = ent ? (ent.expire_at || 0) : 0;

  // 计算新 expire_at（§2.3）
  const newExpireAt = calcGrantExpireAt(beforeExpireAt, now, days);

  // 🔴 2026-12-22 审计加固（P2）：check-then-write 非原子（audit_log.idempotency_key 索引非唯一，
  //   不改 DB ⇒ 残余风险在案）。改为**审计先行占位**：先写带 idempotency_key 的审计（认领键），
  //   再做权益 upsert。并发两请求同时过首检时，先认领键者的审计先落库，后到的重复请求在
  //   「首检」这一步即可被 checkIdempotent 拦下（窗口从「upsert+audit 整段」收窄到「首检→认领」）。
  //   ⚠️ 代价：若 upsert 失败，审计会留下"已发放"记录但权益未写——fail-closed 侧（宁可少发不多发），
  //     复核可按 action+idempotency_key 人工补偿。
  await deps.writeAudit({
    action: 'ADMIN_GRANT_ENTITLEMENT',
    operator_type: 'admin',
    operator_id: input.operatorId,
    shop_id: shopId,
    before_data: { user_id: userId, shop_id: shopId, expire_at: beforeExpireAt },
    after_data: { user_id: userId, expire_at: newExpireAt, days, source: 'manual' },
    remark: reason,
    idempotency_key: key,
  });

  // upsert
  await deps.upsertEntitlement({
    shop_id: shopId,
    user_id: userId,
    expire_at: newExpireAt,
    source: 'manual',
    updated_at: now,
    _id: ent ? ent._id : '',
  });

  return { user_id: userId, shop_id: shopId, expire_at: newExpireAt, before_expire_at: beforeExpireAt, source: 'manual' };
}

module.exports = { grantEntitlement };