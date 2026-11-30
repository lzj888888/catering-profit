// 一次性探针：能否在 node 里真跑 result.js 的 buildSettle（不进守卫，只验可行性）
'use strict';
const path = require('path');
const fs = require('fs');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const F = (p) => path.join(ROOT, p);

global.getApp = () => ({ globalData: { shop_id: 's1' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, safeArea: { bottom: 667 } }),
  showToast: () => {}, showModal: () => {}, hideLoading: () => {}, showLoading: () => {},
  navigateTo: () => {}, switchTab: () => {}, reLaunch: () => {}, redirectTo: () => {},
  setNavigationBarTitle: () => {}, nextTick: (f) => f && f(), vibrateShort: () => {},
  stopPullDownRefresh: () => {},
  getCurrentPages: () => [{ route: 'subpkg/biz/month/result' }],
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: (cb) => cb && cb([]) }) }) }),
};

let cfg = null;
global.Page = (c) => { cfg = c; };
const abs = F('subpkg/biz/month/result.js');
const M = new Module(abs, module);
M.filename = abs;
M.paths = Module._nodeModulePaths(path.dirname(abs));
try {
  M._compile(fs.readFileSync(abs, 'utf8'), abs);
} catch (e) {
  console.log('❌ 加载失败:', e.message);
  process.exit(1);
}
if (!cfg) { console.log('❌ Page() 未被调用'); process.exit(1); }
const p = Object.assign({}, cfg);
p.data = JSON.parse(JSON.stringify(cfg.data));
p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
p.data.t = Object.assign({}, p.data.t, { cur: '¥', settleUnfilled: '未填' });

function run(label, inc, exp) {
  const out = p.buildSettle(inc, exp);
  console.log(label, JSON.stringify(out, null, 1));
  return out;
}

// 场景1：佣金 1500 + 配送 300 + 补贴 200（元），营收 12500
const inc1 = [{ name: '美团', category: 'takeaway', amount_fen: 1250000, sub_items: [{ qty: 250 }] }];
const exp1 = [
  { name: '外卖平台佣金', amount_fen: 150000 },
  { name: '外卖配送服务费', amount_fen: 30000 },
  { name: '外卖配送补贴', amount_fen: 5000 },
  { name: '外卖活动补贴', amount_fen: 20000 },
];
console.log('=== 场景1：三笔都有 ===');
run('结果', inc1, exp1);

console.log('=== 场景2：没有补贴 ===');
run('结果', inc1, [
  { name: '外卖平台佣金', amount_fen: 150000 },
  { name: '外卖配送服务费', amount_fen: 30000 },
  { name: '外卖配送补贴', amount_fen: 5000 },
]);

console.log('=== 场景3：补贴填成负数 ===');
run('结果', inc1, [
  { name: '外卖平台佣金', amount_fen: 150000 },
  { name: '外卖配送服务费', amount_fen: 30000 },
  { name: '外卖配送补贴', amount_fen: 5000 },
  { name: '外卖活动补贴', amount_fen: -20000 },
]);

console.log('=== 场景4：只有补贴、没录佣金 ===');
run('结果', inc1, [{ name: '外卖活动补贴', amount_fen: 20000 }]);
