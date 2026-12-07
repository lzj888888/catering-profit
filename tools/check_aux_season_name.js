// tools/check_aux_season_name.js
// R896nw · 调料分摊提示的「认得出哪些是调料」+ 三态文案（真跑页面函数，不是读源码猜）
//
// 为什么必须真跑：`inferLineKind` 把葱/姜/蒜归为 aux（辅料，为了规格缩放），
//   而成本口径里鲜菜类调味品属调料 ⇒ 提示层必须放宽。首版只认 season，
//   实测「葱段」被判为调料失败（老板录了葱，却还提示「填这」，会重复算两遍）。
// 🔴 本守卫钉住：葱姜蒜辣椒花椒生抽陈醋盐 = 认得出；五花肉土豆青菜米饭 = 不许误判。
'use strict';
const path = require('path');
const Module = require('module');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };

// ---- 最小桩：只要能 require 得起 edit.js ----
const store = {};
let pageDef = null;
global.wx = {
  getStorageSync: (k) => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v; },
  getSystemInfoSync: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  showToast: () => {}, showModal: () => {}, navigateTo: () => {}, navigateBack: () => {},
  setNavigationBarTitle: () => {}, stopPullDownRefresh: () => {},
  getFileSystemManager: () => ({ writeFile: () => {}, readFile: () => {} }),
  env: { USER_DATA_PATH: '/tmp' },
};
global.getApp = () => ({ globalData: { shop_id: 's1', shopLoaded: true }, on: () => {} });
global.Page = (def) => { pageDef = def; };
global.Component = () => {};
global.getCurrentPages = () => [{ route: 'subpkg/biz/card/edit' }];

// 让 require 能吞下 edit.js 的依赖（api/utils 会碰 wx，上面已桩住）
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  try { return origLoad.apply(this, arguments); } catch (e) {
    if (/^\.\.\/|^\.\//.test(req) || /^utils|^miniprogram/.test(req)) {
      // 依赖加载失败时给空壳，只为我们能取到 Page 定义
      return new Proxy({}, { get: () => () => ({}) });
    }
    throw e;
  }
};

let loaded = false;
try {
  require(path.join(ROOT, 'subpkg/biz/card/edit.js'));
  loaded = true;
} catch (e) {
  console.log('  （require 失败：' + (e && e.message) + '）');
} finally {
  Module._load = origLoad;
}

chk('① 取到 Page 定义', !!pageDef && typeof pageDef.refreshAuxGuide === 'function', loaded ? 'ok' : '未加载');
if (!pageDef || !pageDef.refreshAuxGuide) {
  console.log('\n结果：无法真跑（' + pass + ' 通过 / ' + fail + ' 失败）');
  process.exit(1);
}

// 造 this：只需要 data + setData
function makeCtx(data) {
  const ctx = { data: Object.assign({ lines: [], auxYuan: 0, calcMode: 'A' }, data) };
  ctx.setData = function (patch) { Object.assign(this.data, patch); };
  return ctx;
}

const run = (data) => {
  const ctx = makeCtx(data);
  pageDef.refreshAuxGuide.call(ctx);
  return { text: ctx.data.auxGuideText, tone: ctx.data.auxGuideTone };
};

// ---- 场景 ----
console.log('\n=== 三态真跑 ===');
// A. 只有主料，没有调料行
const a = run({ lines: [{ material_name: '五花肉', qty: 200 }], auxYuan: 0 });
chk('A 没录调料 ⇒ 「酱油醋盐、葱姜蒜辣椒…心里有数就填这」',
  /酱油醋盐、葱姜蒜辣椒/.test(a.text) && /心里有数/.test(a.text) && a.tone !== 'warn',
  a.text);

// B. 录了"盐"（应被 inferLineKind 判为 season）
const b = run({ lines: [{ material_name: '盐', qty: 5 }, { material_name: '五花肉', qty: 200 }], auxYuan: 0 });
chk('B 已录调料（盐）、没填钱 ⇒ 「上面已经有调料了，这格填 0 就行」',
  /填 0 就行/.test(b.text) && b.tone !== 'warn', b.text);

// C. 录了调料 + 又填了钱 ⇒ 警示
const c = run({ lines: [{ material_name: '生抽', qty: 10 }], auxYuan: '2.5' });
chk('C 已录调料且填了钱 ⇒ 橙字「会算两遍」',
  /会算两遍/.test(c.text) && c.tone === 'warn', c.text + ' | tone=' + c.tone);

// D. 整批模式
const d = run({ lines: [{ material_name: '五花肉', qty: 5000 }], auxYuan: 0, calcMode: 'B' });
chk('D 整批模式 ⇒ 「填整批的调料总额（不是一份的钱）」',
  /整批的调料总额/.test(d.text), d.text);

// E. 菜单里的葱姜蒜辣椒都要能识别为调料
console.log('\n=== 葱姜蒜辣椒是否被识别为调料（决定"填 0"提示会不会出现）===');
for (const name of ['葱段', '姜片', '蒜末', '干辣椒段', '花椒', '八角', '生抽', '陈醋', '盐']) {
  const r = run({ lines: [{ material_name: name, qty: 10 }], auxYuan: 0 });
  chk('E ' + name + ' ⇒ 判为调料（提示"填 0"）', /填 0 就行/.test(r.text), r.text);
}

// F. 不能误判：主料/配菜不算调料
console.log('\n=== 不能误判（主料/配菜不该被当成调料）===');
for (const name of ['五花肉', '土豆', '青菜', '米饭']) {
  const r = run({ lines: [{ material_name: name, qty: 200 }], auxYuan: 0 });
  chk('F ' + name + ' ⇒ 不判为调料（提示"填这"）', /心里有数/.test(r.text), r.text);
}

// G. 文案合规：不含生造词"小料"、不含"凭手感"
console.log('\n=== 文案合规 ===');
const all = [a, b, c, d].map((x) => x.text).join('|');
chk('G-① 不出现「小料」', all.indexOf('小料') < 0);
chk('G-② 不出现「凭手感」', all.indexOf('凭手感') < 0);
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;
const t = TERMS.card;
chk('G-③ 折叠文案不含「小料」「凭手感」', (t.auxFold + t.auxFoldBatch).indexOf('小料') < 0 && (t.auxFold + t.auxFoldBatch).indexOf('凭手感') < 0);
chk('G-④ 标签已改为「调料分摊」', /调料分摊/.test(t.auxAmount) && /调料分摊/.test(t.auxAmountBatch), t.auxAmount);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
