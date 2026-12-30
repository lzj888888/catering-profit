// cloudfunctions/payQueryEntitlement/index.js —— 批次 5 · 查询当前权益（Controller 层 · 读）
//
// ⚠️ 权限判定解耦铁律：只返回 expire_at 相关字段，**不返回 plan_id**（前端不读 plan_id）。
// 无记录 → expire_at:0, is_active:false（不报 RESOURCE_NOT_FOUND，前端回落免费档）。
// 有效期以服务端 UTC 为准（前端只负责展示转北京时间）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner } = common;
const { ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { entitlementToOut } = require('./service');
const { validateInput } = require('./validate');

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  // ===== 3. 读权益（R927g：按店收费 —— 主体 = shop_id；校验店铺归属）=====
  const owner = await assertShopOwner(db, v.shop_id, auth.user.id);
  if (owner.error) return fail(owner.error, owner.msg);
  let ent = null;
  let readFailed = false;
  try {
    const res = await db.collection('shop_entitlement').where({ shop_id: v.shop_id }).limit(1).get();
    ent = (res && res.data && res.data[0]) || null;
    if (!ent) {
      // 兼容旧默认店权益行（只有 user_id 没有 shop_id）
      const legacy = await db.collection('shop_entitlement').where({ user_id: auth.user.id }).limit(1).get();
      ent = (legacy && legacy.data && legacy.data[0]) || null;
    }
  } catch (e) {
    readFailed = true;
    console.log('[payQueryEntitlement][read_fail]', e && (e.message || e.errMsg || e));
  }
  // 🔴 #166：读失败绝不能 catch→null 静默返回 is_active:false（付了钱却看不到真实利润）；
  //   显式报错，由前端保留上次已知权益或提示重试；云端真实权限仍每次查库，不误放权。
  if (readFailed) return fail('SYSTEM_ERROR', '权益查询暂不可用，请稍后重试');

  const out = entitlementToOut(ent, nowUtc());
  // 🔴 R927g：套餐列表（唯一价格源 = subscription_plan 表，前端/套餐页不写死价格）
  //   仅返回 enabled 的档；is_single = 单次额度档（grants=diag_credit），排序按 sort。
  let plans = [];
  try {
    const pr = await db.collection('subscription_plan').where({ enabled: true }).limit(20).get();
    plans = ((pr && pr.data) || [])
      .sort((x, y) => (Number(x.sort) || 99) - (Number(y.sort) || 99))
      .map((p) => ({
        plan_id: p.plan_id, name: p.name || '', days: Number(p.days) || 0,
        price_fen: Number(p.price) || 0, is_single: p.grants === 'diag_credit',
        diag_credits: Number(p.diag_credits) || 0,
      }));
  } catch (e) { plans = []; }

  return ok({
    shop_id: v.shop_id,
    plans: plans,
    user_id: auth.user.id,
    expire_at: out.expire_at,
    is_active: out.is_active,
    source: out.source,
    days_left: out.days_left,
    client_request_id: v.input.client_request_id || '',
  });
};