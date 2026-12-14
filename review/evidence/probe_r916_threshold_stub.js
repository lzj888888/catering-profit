// review/evidence/probe_r916_threshold_stub.js —— R916 阈值标红「改了没反应」实证
//
// 李老师原话：「毛利率标红阈值 比如从 30 调整到 35，在出来菜品四象限的情况下，
//   再改这个貌似没有反应，改完数不知道哪里有变化，也没有确定按钮，难道是前期筛选工具？」
//
// 要证明/证伪的三件事：
//   ① 改阈值后，四象限**格内前 3 道**的 below 有没有跟着变（预期：有）
//   ② 改阈值后，**全量速查表**（老板点「还有 N 道」看到的那张）有没有跟着标红（预期：没有 ⇒ 这是"没反应"的主因之一）
//   ③ 免费档（marginPct=null）会不会被误标红（null < th 在 JS 里 = 0 < th = true ⇒ 整页全红的假红）
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('✅ ' + name + (extra ? ' —— ' + extra : '')); }
  else { fail++; console.log('🔴 ' + name + (extra ? ' —— ' + extra : '')); }
};

let pageCfg = null;
global.wx = {
  showToast() {}, hideLoading() {}, showLoading() {}, showModal() {},
  setNavigationBarTitle() {}, reportAnalytics() {},
  getStorageSync() { return ''; }, setStorageSync() {}, setClipboardData() {},
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect() {}, exec() {} }) }),
  nextTick: (f) => f && f(), onNetworkStatusChange() {}, getNetworkType() {},
  cloud: { callFunction: async () => ({ result: {} }), uploadFile: async () => ({ fileID: 'cloud://fake' }) },
};
global.getApp = () => ({ globalData: { shop_id: 'shop_test', tier: 'full' } });
global.Page = (cfg) => { pageCfg = cfg; };
global.Component = () => {};
global.getCurrentPages = () => [];

const PAGE_HOOKS = {
  '/utils/api.js': { call: async () => ({}), say() {}, toastError() {}, ensureShop: async () => {} },
  '/utils/paywall.js': { openPaywall() {} },
};
const origLoad = Module._load;
Module._load = function (req, parent) {
  if (parent && parent.filename === PAGE) {
    for (const k of Object.keys(PAGE_HOOKS)) if (req.endsWith(k)) return PAGE_HOOKS[k];
  }
  return origLoad.apply(this, arguments);
};
delete require.cache[PAGE];
require(PAGE);
Module._load = origLoad;

function mkPage() {
  const d = JSON.parse(JSON.stringify(pageCfg.data || {}));
  const p = Object.assign({}, pageCfg, { data: d, _alive: true });
  p.setData = function (o) {
    Object.keys(o).forEach((k) => {
      if (k.indexOf('.') > 0) {
        const seg = k.split('.');
        let cur = this.data;
        for (let i = 0; i < seg.length - 1; i++) cur = cur[seg[i]];
        cur[seg[seg.length - 1]] = o[k];
      } else this.data[k] = o[k];
    });
  };
  return p;
}

// 造一批菜：4 道装进 star 格（前 3 道露出来，第 4 道进「还有 1 道」）
//   marginPct 分别 40 / 36 / 32 / 28 —— 阈值 30→35 时，前三道的标红状态应当变化
const mkRow = (name, qty, cmFen, amountFen, marginPct) => ({
  name, qty, grossFen: cmFen * qty, amountFen, marginPct,
  hasMargin: true, category: '热菜', dishKey: name,
});

const ROWS = [
  mkRow('红烧肉', 100, 2000, 100000, 40),
  mkRow('宫保鸡丁', 95, 1800, 95000, 36),
  mkRow('鱼香肉丝', 90, 1500, 90000, 32),
  mkRow('麻婆豆腐', 88, 1200, 88000, 28),
  mkRow('回锅肉', 20, 2000, 20000, 40),
  mkRow('水煮鱼', 18, 1800, 18000, 36),
];

const p = mkPage();
p.setData({ dineIn: ROWS });
const quad = p.buildQuadrant(ROWS);
p.setData({ quadrant: quad });

// 首次标记（模拟 load 末尾的 markRows）
p.markRows();

// 判据不看某一格，看**全页 items 合计**（老板看到的是整页，某一道落在哪格不该影响结论）
const redCount = (page) => {
  let n = 0; const detail = [];
  (page.data.quadrant.cells || []).forEach((c) => {
    (c.items || []).forEach((i) => {
      if (i.below) { n++; detail.push(i.name + '(' + i.marginPct + '%)'); }
    });
  });
  return { n, detail };
};
const rowBelow = (page, name) => {
  const r = (page.data.quadrant.allRows || []).filter((x) => x.name === name)[0];
  return r ? r.below : '字段不存在';
};

const t30 = redCount(p);
console.log('--- 阈值 30 时（初始） ---');
console.log('全页标红 ' + t30.n + ' 道：', t30.detail.join(' '));
console.log('速查表 红烧肉 below =', rowBelow(p, '红烧肉'));

// 改成 35
p.onThreshold({ detail: { value: '35' } });
const t35 = redCount(p);
console.log('\n--- 改成 35 后 ---');
console.log('threshold =', p.data.threshold);
console.log('全页标红 ' + t35.n + ' 道：', t35.detail.join(' '));
console.log('速查表 红烧肉 below =', rowBelow(p, '红烧肉'));

// ① 格内标红必须跟着阈值变
check('①a 造的数据里，阈值 30 与 35 的标红数必须不同（否则这条判据没分辨力）',
  t30.n !== t35.n, '30 ⇒ ' + t30.n + ' 道，35 ⇒ ' + t35.n + ' 道');
check('① 改阈值后四象限格内标红跟着变（32% 那道应从"不红"变"红"）',
  t35.n > t30.n && t35.detail.some((s) => s.indexOf('32%') > 0),
  '35 时红=' + t35.detail.join(' '));

// ② 速查表是否跟着标红 —— 这是老板"点了还有 N 道"看到的那张
check('② 全量速查表的行带 below 字段（改阈值能让速查表也跟着变）',
  rowBelow(p, '红烧肉') !== '字段不存在',
  'below=' + rowBelow(p, '红烧肉'));

// ③ 免费档 marginPct=null 不得被误标红
{
  const p2 = mkPage();
  const FREE = [mkRow('免费菜A', 100, 0, 100000, null), mkRow('免费菜B', 90, 0, 90000, null),
    mkRow('免费菜C', 80, 0, 80000, null), mkRow('免费菜D', 70, 0, 70000, null)];
  p2.setData({ dineIn: FREE.map((r) => Object.assign({}, r, { hasMargin: false })) });
  p2.setData({ quadrant: { ok: false, cells: [] } });
  p2.markRows();
  // 注意：这里查的是 dineIn（榜），不是 quadrant —— 免费档四象限不渲染，但 dineIn 的 below 仍会被算
  const wronglyRed = (p2.data.dineIn || []).filter((x) => x.marginPct == null && x.below === true).length;
  check('③ 免费档（marginPct=null）不被误标红（null<th 在 JS 里 = 0<th ⇒ 假红）',
    wronglyRed === 0, '误标红 ' + wronglyRed + ' 道（' + (p2.data.dineIn || []).map((x) => x.name + ':' + x.marginPct + '/' + x.below).join(' ') + '）');
}

// ④ 阈值输入没有确认按钮 —— 是不是"前期筛选工具"？
//   判据口径：markRows 只允许 add/改 `below` 这类展示标记，**不许**调用 buildQuadrant
//   （那会重算分档）/ 不许改 grossFen·amountFen·qty / 不许改 concPct。
//   ⚠️ 首版判据写成 /quadrant/ 就算"碰计算" —— 但 markRows 本来就要把 quadrant 重新 setData
//   （只是给 items 加 below），那是展示层不是计算，误判成红。收紧为**禁用符号**。
{
  const src = require('fs').readFileSync(PAGE, 'utf8');
  const m = src.match(/markRows\(\)\s*\{[\s\S]*?\n  \}/);
  const body = m ? m[0] : '';
  const forbidden = /this\.buildQuadrant|grossFen\s*[:=]|amountFen\s*[:=]|\.qty\s*=\s|concPct\s*[:=]/.test(body);
  const hasBelow = /below/.test(body);
  check('④ 阈值只改展示标记（below），不重算分档/不改金额 ⇒ 它不是筛选工具',
    hasBelow && !forbidden,
    '有 below=' + hasBelow + ', 触碰计算=' + forbidden);
}

console.log('\n===== R916 阈值页面桩：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
