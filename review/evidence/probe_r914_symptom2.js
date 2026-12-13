// review/evidence/probe_r914_symptom2.js —— 症状2 机制验证（页面桩，不依赖模拟器通道）
//
// 症状2：点「导入数据」后，屏幕只剩「菜单分析」标题，下面一片空白。
// 机制假设：容器是 `<view wx:if="{{!loading}}">` ⇒ 只要 loading 停在 true，整块内容不渲染。
// 而 `loading:false` **只在 load() 走到底的 setData 里**才设置 ⇒ load() 一抛错就永久白屏。
//
// 本脚本验三件事：
//   ① 修复前形态（load 抛错）⇒ loading 是否卡在 true（复现白屏）
//   ② 修复后形态（onShow 的 load 带 catch 复位 loading）⇒ 是否不再白屏
//   ③ 正常数据下 onShow 重载不抛错
const path = require('path');
const fs = require('fs');

const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');
const pageSrc = fs.readFileSync(PAGE, 'utf8');

let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '✅ ' : '🔴 ') + n + (x ? ' —— ' + x : '')); };

// ===== ① 静态判据：容器由 loading 控制，且 loading:false 只在 load 末尾 =====
t('① 容器 `wx:if="{{!loading}}"` 存在（loading 卡 true 就整块空白）',
  /wx:if="\{\{!loading\}\}"/.test(fs.readFileSync(path.join(ROOT, 'pages/m3/dishreview/index.wxml'), 'utf8')));

const onShowBlock = (() => {
  const i = pageSrc.indexOf('  onShow() {');
  if (i < 0) return '';
  const j = pageSrc.indexOf('\n  },', i);
  return pageSrc.slice(i, j);
})();
t('② onShow 的 load 带 catch 兜底（修复后必备）', /\.catch\(/.test(onShowBlock), onShowBlock.includes('.catch(') ? '已带' : '缺失');
t('③ catch 里复位 loading（否则抛错后仍白屏）',
  /\.catch\([\s\S]{0,200}?loading:\s*false/.test(onShowBlock));

// 反恒真：把 catch 去掉 ⇒ ② 必须判红
const bare = onShowBlock.replace(/\s*\.catch\([\s\S]*?\}\)?\s*;/, ';');
t('④ 反恒真：去掉 catch 后 ② 必须判不通过', !/\.catch\(/.test(bare), /\.catch\(/.test(bare) ? '变异失败' : '变异有效');

// ===== ⑤ 动态验证：真跑 onShow（load 抛错）⇒ loading 必须复位 =====
let cfg = null;
global.Page = (c) => { cfg = c; };
const app = { globalData: { shop_id: 's', shopLoaded: true } };
global.getApp = () => app;
global.wx = {
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
  getSystemInfoSync: () => ({ windowWidth: 375 }), getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  showToast: () => {}, hideToast: () => {}, showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  setNavigationBarTitle: () => {},
  cloud: { callFunction: async () => { throw new Error('boom'); } },
};
require(PAGE);
const p = Object.assign({}, cfg);
p.data = JSON.parse(JSON.stringify(cfg.data));
p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
// 让 load 必抛（模拟本次真机的 TypeError）
p.load = async () => { throw { message: 'simulated TypeError' }; };
p._shown = true;
p.data.loading = true;

(async () => {
  p.onShow();
  await new Promise((r) => setTimeout(r, 60));
  t('⑤ 真跑 onShow + load 抛错 ⇒ loading 必须复位为 false（不白屏）',
    p.data.loading === false, 'loading=' + p.data.loading);

  // ⑥ 对照：修复前的写法（裸 load）在同一场景下 loading 卡 true
  const q = Object.assign({}, cfg);
  q.data = JSON.parse(JSON.stringify(cfg.data));
  q.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  q.load = async () => { throw { message: 'simulated TypeError' }; };
  q._shown = true;
  q.data.loading = true;
  // 复刻旧写法：if (this._shown) this.load();（不 catch）
  // 旧写法：裸 load() 无 catch ⇒ 同步 throw 会被吃掉，但**async reject 没人接** ⇒ 这里显式复刻
  try { const r = q.load(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 同步抛 */ }
  await new Promise((r) => setTimeout(r, 50));
  t('⑥ 对照：旧写法（裸 load）同场景 loading 卡在 true（正是白屏成因）',
    q.data.loading === true, 'loading=' + q.data.loading);

  console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
