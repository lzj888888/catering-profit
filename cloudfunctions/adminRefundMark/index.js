// cloudfunctions/adminRefundMark/index.js —— 批次 6 · 退款标记（adminAuth）「权收数据留」
// 编排见 service.js：权益回退、order_refund 记录、ADMIN_REFUND 留痕；数据/订单/记录不删。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { writeAudit } = common.audit;
const { parseBearer, requireAuth } = require('./adminAuth');
const { refundMark } = require('./service');

exports.main = async (event) => {
  const headers = (event && event.headers) || (event && event.header) || {};
  const token = parseBearer(headers);

  // ===== 1. adminAuth 中间件 =====
  const sess = await requireAuth(db.collection('admin_login_log'), db.collection('admin_user'), token);
  if (sess.error) return fail(sess.error, '登录已失效');

  const v = (event && event.input) || event || {};
  if (typeof v.order_id !== 'string' || !v.order_id) return fail(ERROR_CODES.INVALID_PARAM, 'order_id 必填');
  if (typeof v.reason !== 'string' || !v.reason.trim()) return fail(ERROR_CODES.INVALID_PARAM, 'reason 必填');

  const now = nowUtc();
  try {
    const result = await refundMark({
      nowMs: now,
      clientRequestId: v.client_request_id || '',
      readOrder: async (orderNo) => {
        const r = await db.collection('shop_payment_flow').where({ order_no: orderNo, is_deleted: false }).limit(1).get();
        return (r && r.data && r.data[0]) || null;
      },
      readAuditSnapshot: async (orderNo) => {
        const r = await db.collection('audit_log')
          .where({ action: 'ADMIN_MANUAL_ORDER', 'after_data.order_no': orderNo }).limit(1).get();
        return (r && r.data && r.data[0]) || null;
      },
      readPlan: async (planId) => {
        if (!planId) return null;
        const r = await db.collection('subscription_plan').where({ plan_id: planId }).limit(1).get();
        return (r && r.data && r.data[0]) || null;
      },
      // 🔴 R927j：按订单级重算权益 —— 读该店全部支付流水（排除本单后重算 expire_at）
      // 🔴 2026-12-22 审计修复（P2）：原 `.limit(200)` 会在 >200 笔时静默截断 ⇒ 少算有效订单、多扣权益。
      //   改 listAll 分页取尽（单源 dataAdapter，2 万行硬上限）；触上限 truncated=true ⇒ 响亮失败 fail-closed。
      readPaidOrders: async (shopId) => {
        const da = makeAdapter(db);
        const r = await da.listAll('shop_payment_flow', { shop_id: shopId });
        if (r && r.truncated) {
          const e = new Error('该店支付流水超过 2 万行安全上限，退款重算中止，请联系客服');
          e.code = 'HARD_CAP_EXCEEDED';
          throw e;
        }
        return (r && r.data) || [];
      },
      readEntitlement: async (key) => {
        const r = await db.collection('shop_entitlement').where({ shop_id: key }).limit(1).get();
        const hit = r && r.data && r.data[0];
        if (hit) return hit;
        const legacy = await db.collection('shop_entitlement').where({ user_id: key }).limit(1).get();
        return (legacy && legacy.data && legacy.data[0]) || null;
      },
      // 🔴 R928d：单次诊断额度（按店 shop_diagnosis_credit；旧行回落 user_id=key，与读侧同口径）
      readCredits: async (key) => {
        const r = await db.collection('shop_diagnosis_credit').where({ shop_id: key }).limit(1).get();
        const hit = r && r.data && r.data[0];
        if (hit) return hit;
        const legacy = await db.collection('shop_diagnosis_credit').where({ user_id: key }).limit(1).get();
        return (legacy && legacy.data && legacy.data[0]) || null;
      },
      deductCredit: async (key) => {
        // 条件更新（credits_left ≥ 1 才 -1）：并发被抢 ⇒ updated=0 ⇒ 上层按已用如实记
        const r = await db.collection('shop_diagnosis_credit')
          .where({ shop_id: key, credits_left: db.command.gte(1) })
          .update({ data: { credits_left: db.command.inc(-1), updated_at: now } });
        let updated = (r && (r.stats ? r.stats.updated : r.updated)) || 0;
        if (updated > 0) return true;
        const legacy = await db.collection('shop_diagnosis_credit')
          .where({ user_id: key, credits_left: db.command.gte(1) })
          .update({ data: { credits_left: db.command.inc(-1), updated_at: now } });
        updated = (legacy && (legacy.stats ? legacy.stats.updated : legacy.updated)) || 0;
        return updated > 0;
      },
      // 🔴 R928g：按订单收回已生成报告的在线访问（退款收回；软标记 revoked，不删数据）
      revokeReportsByOrder: async (key, orderNo) => {
        if (!orderNo) return 0;
        const r = await db.collection('shop_diagnosis_report')
          .where({ shop_id: key, order_no: orderNo })
          .update({ data: { revoked: true, revoked_at: now, revoke_reason: 'refund' } });
        return (r && (r.stats ? r.stats.updated : r.updated)) || 0;
      },
      // 🔴 R928g：未用额度退款后把本单号从来源队列移除（防后续消费认领到已退款订单）
      releaseCreditOrder: async (key, orderNo) => {
        if (!orderNo) return false;
        const r = await db.collection('shop_diagnosis_credit').where({ shop_id: key })
          .update({ data: { order_nos: db.command.pull(orderNo), updated_at: now } });
        let updated = (r && (r.stats ? r.stats.updated : r.updated)) || 0;
        if (updated > 0) return true;
        const legacy = await db.collection('shop_diagnosis_credit').where({ user_id: key })
          .update({ data: { order_nos: db.command.pull(orderNo), updated_at: now } });
        return ((legacy && (legacy.stats ? legacy.stats.updated : legacy.updated)) || 0) > 0;
      },
      markOrderRefunded: async (docId) => {
        await db.collection('shop_payment_flow').doc(docId).update({ data: { status: 'refunded', updated_at: now } });
      },
      updateEntitlement: async (docId, expireAt, source) => {
        await db.collection('shop_entitlement').doc(docId).update({
          data: { expire_at: expireAt, source: source || 'manual', updated_at: now },
        });
      },
      insertRefund: async (doc) => {
        await db.collection('order_refund').add({ data: Object.assign({ created_at: now }, doc) });
      },
      // 🔒 R72：引用单源 common/idempotency.js，不再内联重写（此前 3 处逐字重复同一段查询）
      checkIdempotent: (key) => common.idempotency.checkIdempotent(db, key),
      writeAudit,
    }, {
      orderId: v.order_id,
      reason: v.reason,
      operatorId: sess.adminId,
    });

    return ok(result);
  } catch (e) {
    if (e && e.code === 'ADMIN_OP_IDEMPOTENT') return fail(ERROR_CODES.ADMIN_OP_IDEMPOTENT, '重复提交');
    if (e && e.code === 'ORDER_NOT_FOUND') return fail(ERROR_CODES.ORDER_NOT_FOUND, '订单不存在');
    if (e && e.code === 'REFUND_NOT_ALLOWED') return fail(ERROR_CODES.REFUND_NOT_ALLOWED, '订单已退款');
    if (e && e.code === 'HARD_CAP_EXCEEDED') return fail(ERROR_CODES.HARD_CAP_EXCEEDED, (e && e.message) || '数据超过安全上限');
    return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '退款失败');
  }
};