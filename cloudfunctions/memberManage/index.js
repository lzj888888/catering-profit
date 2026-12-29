// cloudfunctions/memberManage/index.js —— R912/R1018 · 老板查看/暂停/恢复/收回/删除成员（owner-only）
// 暂停/收回仅改 status（可一键恢复），**delete 才是物理移除**（员工离职后不再出现在成员列表）；
// 每次请求实时查 shop.members 不缓存 ⇒ 删除后该员工下一次请求 assertShopAccess 立即失权。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');
const { resolveAuth, assertShopAccess, findShop, ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

const STATUS_OK = ['paused', 'resume', 'revoke', 'delete'];

function sanitize(m) {
  return {
    user_id: m.user_id || '', role: m.role || '', status: m.status || '',
    invited_by: m.invited_by || '', created_at: Number(m.created_at) || 0,
    updated_at: Number(m.updated_at) || 0, accepted_at: Number(m.accepted_at) || 0,
  };
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;
  const shopId = event && event.shop_id;
  const action = (event && event.action) || 'list';
  const access = await assertShopAccess(db, shopId, userId);
  if (access.error) return fail(access.error, access.msg);

  const shop = await findShop(db, shopId);
  if (!shop || shop.is_deleted) return fail(ERROR_CODES.RESOURCE_NOT_FOUND);
  const members = Array.isArray(shop.members) ? shop.members : [];
  const now = nowUtc();

  if (action === 'list') {
    // 只回显式已绑定 user_id 的成员；待接受邀请仅回条数，不回邀请码
    return ok({
      shop_id: shopId,
      members: members.filter((m) => m && m.user_id).map(sanitize),
      pending_invites: members.filter((m) => m && m.status === 'invited' && (Number(m.invite_expire_at) || 0) > now).length,
      client_request_id: (event && event.client_request_id) || '',
    });
  }
  if (STATUS_OK.indexOf(action) < 0) return fail(ERROR_CODES.INVALID_PARAM, 'action 不合法');
  const memberUserId = String((event && event.member_user_id) || '').trim();
  if (!memberUserId) return fail(ERROR_CODES.INVALID_PARAM, 'member_user_id 必填');
  const idx = members.findIndex((m) => m && m.user_id === memberUserId);
  if (idx < 0) return fail(ERROR_CODES.RESOURCE_NOT_FOUND);
  // 🔴 R1018：员工离职 = 物理移除（不是再挂一个 revoked 状态占着列表）。
  //   写后即时生效：assertShopAccess 实时查 shop.members，找不到即拒绝。
  if (action === 'delete') {
    const removed = members[idx];
    const next = members.filter((m) => !(m && m.user_id === memberUserId));
    await db.collection('shop').doc(shop._id).update({ data: { members: next, updated_at: now } });
    await db.collection('audit_log').add({
      data: {
        action: 'MEMBER_DELETE', operator_type: 'user', operator_id: userId,
        shop_id: shopId, before_data: { status: removed.status, role: removed.role, user_id: memberUserId },
        after_data: { removed: true }, remark: '成员删除（离职）', idempotency_key: '', created_at: now,
      },
    });
    return ok({ shop_id: shopId, member_user_id: memberUserId, status: 'deleted', client_request_id: (event && event.client_request_id) || '' });
  }
  const nextStatus = action === 'paused' ? 'paused' : (action === 'resume' ? 'active' : 'revoked');
  const next = members.slice();
  next[idx] = Object.assign({}, next[idx], { status: nextStatus, updated_at: now });
  await db.collection('shop').doc(shop._id).update({ data: { members: next, updated_at: now } });
  await db.collection('audit_log').add({
    data: {
      action: 'MEMBER_' + nextStatus.toUpperCase(), operator_type: 'user', operator_id: userId,
      shop_id: shopId, before_data: { status: members[idx].status, role: members[idx].role },
      after_data: { status: nextStatus, role: members[idx].role },
      remark: '成员状态变更', idempotency_key: '', created_at: now,
    },
  });
  return ok({ shop_id: shopId, member_user_id: memberUserId, status: nextStatus, client_request_id: (event && event.client_request_id) || '' });
};
