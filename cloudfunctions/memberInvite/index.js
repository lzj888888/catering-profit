// cloudfunctions/memberInvite/index.js —— R912 · 老板生成「成本录入员」6 位一次性邀请码
// 成员存在 shop.members[]（不另建集合）：纯新增字段、一次读 shop 即鉴权、多店天然隔离。
// 权限：assertShopAccess 不传 action ⇒ owner-only；成员不可邀请成员。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');
const { resolveAuth, assertShopAccess, findShop, ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

const CODE_TTL_MS = 24 * 60 * 60 * 1000; // 24 小时有效（2026-12-25 李老师定：老板有空时生成一次，员工下班前输都行，不用卡时间反复生成）
// 🔴 R912 真机优化（2026-12-25）：原口径「1 小时内所有 invited 记录 ≥5 即拒」会让连点几次生成的
//   已过期废码白占额度整整 1 小时（李老师实测被锁，需清库才恢复）。改为**只统计未过期的有效邀请码**：
//   同时最多 5 个有效码，过期自动释放额度，防刷强度不变、误伤归零。
const RATE_MAX = 5;

function randomCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;
  const shopId = event && event.shop_id;
  const access = await assertShopAccess(db, shopId, userId);
  if (access.error) return fail(access.error, access.msg);

  const shop = await findShop(db, shopId);
  if (!shop || shop.is_deleted) return fail(ERROR_CODES.RESOURCE_NOT_FOUND);
  const members = Array.isArray(shop.members) ? shop.members : [];
  const now = nowUtc();

  // 频率保护（防邀请码被暴力枚举/刷屏）：只计**未过期**的有效邀请码
  const activeInvites = members.filter((m) => m && m.status === 'invited'
    && (Number(m.invite_expire_at) || 0) > now);
  if (activeInvites.length >= RATE_MAX) return fail(ERROR_CODES.RATE_LIMITED);

  const role = 'cost_clerk';
  let code = randomCode();
  for (let i = 0; i < 10 && members.some((m) => m && m.invite_code === code && m.status === 'invited'); i++) {
    code = randomCode();
  }
  const row = {
    user_id: '', role, status: 'invited', invite_code: code,
    invite_expire_at: now + CODE_TTL_MS, invited_by: userId,
    created_at: now, updated_at: now,
  };
  const next = members.concat([row]);
  await db.collection('shop').doc(shop._id).update({ data: { members: next, updated_at: now } });
  await db.collection('audit_log').add({
    data: {
      action: 'MEMBER_INVITE', operator_type: 'user', operator_id: userId,
      shop_id: shopId, before_data: null, after_data: { role, invite_ttl_ms: CODE_TTL_MS },
      remark: '生成成本录入员邀请码', idempotency_key: '', created_at: now,
    },
  });
  return ok({
    shop_id: shopId, role, invite_code: code, expire_at: row.invite_expire_at,
    client_request_id: (event && event.client_request_id) || '',
  });
};
