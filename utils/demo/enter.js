// utils/demo/enter.js —— R972 示范店 1:1 进入/退出（真页面 + 本地样例后端）
// 只在这里改 demoMode / shop_id；演示态用假 shop_id='demo_shop'，与真实店铺隔离。
// 退出必须还原进入前的 shop_id/role，真店数据一字节不变。
const DEMO_SHOP_ID = 'demo_shop';

function enterDemo() {
  const app = getApp && getApp();
  if (!app || !app.globalData) return false;
  const g = app.globalData;
  if (!g._preDemo) g._preDemo = { shop_id: g.shop_id || '', role: g.role || 'owner' };
  g.demoMode = true;
  g.shop_id = DEMO_SHOP_ID;
  g.role = 'owner';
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
  return true;
}

function isDemo() {
  const app = getApp && getApp();
  return !!(app && app.globalData && app.globalData.demoMode);
}

module.exports = { enterDemo, exitDemo, isDemo, DEMO_SHOP_ID };
