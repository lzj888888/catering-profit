// cloudfunctions/submitFeedback/index.js —— R938（2026-12-19）：意见反馈落库
//   写 audit_log（action=USER_FEEDBACK，after_data 带内容/页面/版本），管理员在控制台/审计可查；
//   不新建集合（避免动 schema/权限矩阵），先满足「有回执、不丢」。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');
const { resolveAuth } = common;
const { ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const content = String((event && event.content) || '').trim();
  const page = String((event && event.page) || '').trim().slice(0, 60);
  const contact = String((event && event.contact) || '').trim().slice(0, 60);
  if (content.length < 2) return fail(ERROR_CODES.INVALID_PARAM, '请写清楚遇到的问题或建议（至少 2 个字）');
  if (content.length > 500) return fail(ERROR_CODES.INVALID_PARAM, '反馈内容太长了（最多 500 字）');

  const now = nowUtc();
  await db.collection('audit_log').add({
    data: {
      action: 'USER_FEEDBACK', operator_type: 'user', operator_id: userId, shop_id: (event && event.shop_id) || '',
      before_data: null,
      after_data: { content: content, page: page, contact: contact, created_at_client: Number((event && event.at) || 0) || null },
      remark: '用户意见反馈', created_at: now,
    },
  });
  return ok({ received: true, at: now });
};
