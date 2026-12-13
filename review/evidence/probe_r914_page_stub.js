// review/evidence/probe_r914_page_stub.js —— R914 页面桩：真跑 dishreview 页 load()
//
// 目的：云函数已证 SUCCESS（见 r914_dishreview_raw），所以「系统异常」只可能是**前端 JS 抛错**
//   （api.call 的 catch 拿到没有 code 的 e ⇒ toastError 兜底成「系统异常，请稍后重试」）。
//   本脚本在 node 里原样 require 生产页面源码，喂**真实云返回**，跑 load()，抓真实栈。
//
// 判读规则：
//   · 抛错 ⇒ 打印 e.stack 第一帧（真因所在行）
//   · 不抛错 ⇒ 前端逻辑本身没问题，问题在渲染层（wxml/wxss）或 setData 数据量
const path = require('path');
const fs = require('fs');

const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');

// ---- 真实云返回（探针落盘的那份）----
const rawFile = path.join(ROOT, 'review/evidence/r914_dishreview_raw.json');
let cloudData = null;
if (fs.existsSync(rawFile)) {
  const j = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
  cloudData = j && j.probe && j.probe.result && j.probe.result.data;
  if (!cloudData) { console.log('!! 落盘的探针数据不可用：' + (j && (j.error || 'no probe'))); }
}
if (!cloudData) { console.log('!! 没有真实云返回，退出'); process.exit(2); }

// ---- 桩：wx / getApp / Page ----
let cfg = null;
global.Page = (c) => { cfg = c; };
const app = { globalData: { shop_id: 'shop_u_mu6j87t1a283_sc_1792852528523', shop_name: 'Abc', shopLoaded: true } };
global.getApp = () => app;
global.getCurrentPages = () => [{ route: 'pages/m3/dishreview/index' }];

const store = {};
global.wx = {
  getStorageSync: (k) => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, platform: 'devtools' }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  showToast: () => {},
  hideToast: () => {},
  showModal: (o) => { if (o && o.success) o.success({ confirm: true, cancel: false }); },
  showLoading: () => {},
  hideLoading: () => {},
  setNavigationBarTitle: () => {},
  setClipboardData: () => {},
  nextTick: (f) => { try { f(); } catch (e) { /* ignore */ } },
  // getCostCard / getSalesBills 也会被 load() 调，这里返回最小可用形状
  cloud: {
    callFunction: async ({ name }) => {
      if (name === 'getShopContext') {
        return { result: { code: 'SUCCESS', data: { shop_id: app.globalData.shop_id, shop_name: 'Abc' } } };
      }
      if (name === 'getDishReview') return { result: { code: 'SUCCESS', msg: 'ok', data: cloudData } };
      if (name === 'getCostCard') return { result: { code: 'SUCCESS', data: { cards: [] } } };
      if (name === 'getSalesBills') return { result: { code: 'SUCCESS', data: { bills: [] } } };
      return { result: { code: 'SUCCESS', data: {} } };
    },
    uploadFile: async () => ({ fileID: 'x' }),
    CloudID: () => '',
  },
};

// ---- 原样 require 生产页面源码 ----
require(PAGE);
if (!cfg) { console.log('!! Page 配置未捕获'); process.exit(2); }

// ---- 构造页面实例（真合并 setData）----
const p = Object.assign({}, cfg);
p.data = JSON.parse(JSON.stringify(cfg.data));
p.route = 'pages/m3/dishreview/index';
const patches = [];
p.setData = function (patch, cb) {
  patches.push(Object.keys(patch || {}));
  for (const k in (patch || {})) this.data[k] = patch[k];
  if (typeof cb === 'function') { try { cb(); } catch (e) { /* ignore */ } }
};
// 页面里用 getApp() 取 globalData（有些地方直接 getApp()）
global.getApp = () => app;

(async () => {
  const out = { ok: false, patchKeys: [] };
  try {
    p.data.curMonth = '2026-12';
    p.data.month = '';
    await p.load();
    out.ok = true;
    out.quadrant = p.data.quadrant ? {
      ok: p.data.quadrant.ok,
      reason: p.data.quadrant.reason,
      cells: (p.data.quadrant.cells || []).length,
      candCount: (p.data.quadrant.candidates || []).length,
      scopeText: p.data.quadrant.scopeText,
    } : null;
    out.dineIn = (p.data.dineIn || []).length;
    out.unmatched = (p.data.unmatched || []).length;
    out.empty = p.data.empty;
    out.loading = p.data.loading;
    out.rangeText = p.data.rangeText;
    out.patchCount = patches.length;
  } catch (e) {
    out.ok = false;
    out.errMsg = String((e && e.message) || e);
    out.errCode = e && e.code;
    out.stack = String((e && e.stack) || '').split('\n').slice(0, 8).join('\n');
  }
  console.log(JSON.stringify(out, null, 2));
})();
