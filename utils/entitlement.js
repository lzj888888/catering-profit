// utils/entitlement.js —— 批次 5 · 权限判定工具
//
// ⚠️ 解耦铁律（§2.4）：前端**只读 shop_entitlement.expire_at 一个字段**判定权限；
//   空/过期 = 免费档；有效 = 付费档。不读 plan_id（套餐名/价/文案后端下发）。
//   有效期以服务端 UTC 为准（payQueryEntitlement 返回），前端只负责展示转北京时间。

const api = require('./api.js');
const { FREE_ACCESS_MODE } = require('./featureFlags.js');

// 🔴 #166：同一会话内记住上次**已确认**的权益，云函数抖动时不清零成免费档。
//   只作前端展示兜底；任何付费能力的云端函数仍逐次实时查 shop_entitlement，绝不误放权。
let lastKnownEnt = null;

/**
 * 拉取当前权益（payQueryEntitlement）。
 * @returns {Promise<{expire_at:number, is_active:boolean, source:string, days_left:number, stale?:boolean}>}
 */
async function fetchEntitlement() {
  // 🔴 免费期（R603）：售卖关闭 ⇒ 付费域一律视为已开通。
  //   必须在这里短路，而不是只改弹窗：11 处调用点写的是 `if (!ent || !ent.is_active) { openPaywall(); return; }`
  //   —— 弹窗换文案不改这个 return，功能仍然不可用（R602 就是这么错的）。
  //   ⚠️ 放在**唯一**取权益的函数里，调用点一行不改、将来新增入口自动受管。
  if (FREE_ACCESS_MODE) {
    return { expire_at: 0, is_active: true, source: 'free_mode', days_left: 0 };
  }
  const shopId = (getApp && getApp().globalData && getApp().globalData.shop_id) || '';
  try {
    const d = await api.call('payQueryEntitlement', { shop_id: shopId });
    const out = {
      expire_at: Number(d.expire_at) || 0,
      is_active: !!d.is_active,
      source: d.source || '',
      days_left: Number(d.days_left) || 0,
    };
    lastKnownEnt = out;
    return out;
  } catch (e) {
    // 只在「上次确实有效且未过期」时沿用，避免把免费用户误抬成付费，也避免已过期权益被续命
    const c = lastKnownEnt;
    if (c && c.is_active && Number(c.expire_at) > Date.now()) {
      console.warn('[entitlement] 查询失败，沿用上次已确认权益：', e && e.code);
      return Object.assign({}, c, { stale: true });
    }
    return { expire_at: 0, is_active: false, source: '', days_left: 0, stale: true };
  }
}

/**
 * 是否付费档（is_active）。调用方应在进入 M1 首页/结果页时拉一次。
 */
function isPaid(ent) {
  return !!(ent && ent.is_active);
}

/**
 * 展示用：服务端 UTC 毫秒 → 北京时间 YYYY-MM-DD（前端只负责展示转换，判定仍用服务端值）。
 * 🔴 2026-12-22 审计修复（P2）：原用 d.getFullYear()/getMonth()/getDate() 取**本地时区**，
 *   非中国时区（如 TZ=America/New_York）下同一毫秒会显示错日。改为显式 +8h 后用 getUTC* 取年月日，
 *   不依赖运行环境的本地时区 ⇒ 任何 TZ 下同一毫秒结果一致。
 */
function beijingDate(utcMs) {
  if (!utcMs) return '';
  const d = new Date(Number(utcMs) + 8 * 3600 * 1000); // 东八区偏移
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/**
 * 到期提醒：到期前 7 天内（双渠道①——结果页常驻提示条）。返回 days_left 或 0。
 */
function expireSoonDays(ent) {
  if (!ent || !ent.is_active) return 0;
  return (ent.days_left > 0 && ent.days_left <= 7) ? ent.days_left : 0;
}

module.exports = { fetchEntitlement, isPaid, beijingDate, expireSoonDays };