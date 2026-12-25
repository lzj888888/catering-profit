// cloudfunctions/memberAccept/index.js —— R912 · 员工用 6 位邀请码接受「成本录入员」
// 身份只来自云端可信 OPENID（resolveAuth）；接受后绑定 user_id、status=active、立即清码。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');
const { resolveAuth, ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;
  const code = String((event && event.invite_code) || '').trim();
  if (!/^\d{6}$/.test(code)) return fail(ERROR_CODES.INVALID_PARAM, '邀请码必须是 6 位数字');
  const now = nowUtc();

  const res = await db.collection('shop').where({
    'members.invite_code': code, 'members.status': 'invited', is_deleted: false,
  }).limit(10).get();
  const shops = (res && res.data) || [];
  let target = null;
  let idx = -1;
  for (const s of shops) {
    const arr = Array.isArray(s.members) ? s.members : [];
    const i = arr.findIndex((m) => m && m.status === 'invited' && m.invite_code === code
      && (Number(m.invite_expire_at) || 0) > now);
    if (i >= 0) { target = s; idx = i; break; }
  }
  if (!target) return fail(ERROR_CODES.INVALID_PARAM, '邀请码无效或已过期');
  const members = target.members.slice();
  const prev = members[idx];
  members[idx] = Object.assign({}, prev, {
    user_id: userId, status: 'active', invite_code: '', invite_expire_at: 0,
    accepted_at: now, updated_at: now,
  });
  await db.collection('shop').doc(target._id).update({ data: { members, updated_at: now } });
  await db.collection('audit_log').add({
    data: {
      action: 'MEMBER_ACCEPT', operator_type: 'user', operator_id: userId,
      shop_id: target.shop_id || target.id || '', before_data: { status: 'invited', role: prev.role },
      after_data: { status: 'active', role: prev.role },
      remark: '接受成本录入员邀请', idempotency_key: '', created_at: now,
    },
  });
  return ok({
    shop_id: target.shop_id || target.id || '',
    shop_name: target.name || '',
    role: prev.role,
    client_request_id: (event && event.client_request_id) || '',
  });
};
