// utils/demo/enter.js —— R972 示范店 1:1 进入/退出（真页面 + 本地样例后端）
// 只在这里改 demoMode / shop_id；演示态用假 shop_id='demo_shop'，与真实店铺隔离。
// 退出必须还原进入前的 shop_id/role、清掉示范店会话与示范店命名空间的本地草稿，真店数据一字节不变。
const DEMO_SHOP_ID = 'demo_shop';

function purgeDemoStorage() {
  // 真实页面在 demo 店号下写的草稿/分类缓存（key 形如 `<base>_shop_demo_shop`）退出即清，
  // 绝不残留到下次进入，更不触碰真实店铺命名空间（`_shop_<真实店号>`）。
  try {
    if (!wx || !wx.getStorageInfoSync) return;
    const info = wx.getStorageInfoSync() || {};
    const keys = Array.isArray(info.keys) ? info.keys : [];
    for (const k of keys) {
      if (String(k).indexOf('_shop_' + DEMO_SHOP_ID) >= 0) wx.removeStorageSync(k);
    }
  } catch (e) { /* 清理失败不影响退出 */ }
}

function enterDemo() {
  const app = getApp && getApp();
  if (!app || !app.globalData) return false;
  const g = app.globalData;
  if (!g._preDemo) g._preDemo = { shop_id: g.shop_id || '', role: g.role || 'owner' };
  g.demoMode = true;
  g.shop_id = DEMO_SHOP_ID;
  g.role = 'owner';
  try { require('./store').reset(); } catch (e) { /* ignore */ }
  try { require('./api.js').resetSession(); } catch (e) { /* ignore */ }
  return true;
}

function exitDemo() {
  const app = getApp && getApp();
  if (!app || !app.globalData) return false;
  const g = app.globalData;
  const pre = g._preDemo || {};
  g.demoMode = false;
  g.shop_id = pre.shop_id || '';
  g.role = pre.role || 'owner';
  g._preDemo = null;
  try { require('./api.js').resetSession(); } catch (e) { /* ignore */ }
  try { require('./store').reset(); } catch (e) { /* ignore */ }
  purgeDemoStorage();
  return true;
}

function isDemo() {
  const app = getApp && getApp();
  return !!(app && app.globalData && app.globalData.demoMode);
}

module.exports = { enterDemo, exitDemo, isDemo, DEMO_SHOP_ID, purgeDemoStorage };
