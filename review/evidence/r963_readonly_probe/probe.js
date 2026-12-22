const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const ca = require(path.join(ROOT, 'cloudfunctions/common/cardAccess.js'));
const api = require(path.join(ROOT, 'utils/api.js'));
const cards = (n) => Array.from({ length: n }, (_, i) => ({
  card_code: 'c' + String(i + 1).padStart(2, '0'), version: 1, calc_status: 'calculated',
  created_at: 1000000 + i, name: '卡' + (i + 1), total_cost_fen: 100000, price_fen: 500000,
  gross_margin_pct: 60, trustworthy: true, calc_mode: 1, card_type: 1,
}));
const NOW = Date.now(), DAY = 86400000;
let pass = 0, fail = 0;
const ck = (name, cond, detail) => { cond ? pass++ : fail++; console.log((cond ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); };

console.log('===== A. 只读判定（真实 common/cardAccess.js 行为）=====');
const acc = ca.cardAccessOf({ cards: cards(25), expireAt: NOW - 15 * DAY, paid: false, now: NOW, freeLimit: 20 });
ck('到期15天+25张 ⇒ 只读5张(c21–c25)', acc.readonlyCount === 5 && acc.readonlyCodes.join(',') === 'c21,c22,c23,c24,c25', JSON.stringify(acc.readonlyCodes));
ck('前20张可编辑', acc.editableCodes.length === 20 && !ca.isCardReadonly(acc, 'c20'));
ck('宽限内(5天)25张 ⇒ 不只读', ca.cardAccessOf({ cards: cards(25), expireAt: NOW - 5 * DAY, paid: false, now: NOW, freeLimit: 20 }).readonlyCount === 0);
ck('续费(未来到期)25张 ⇒ 不只读', ca.cardAccessOf({ cards: cards(25), expireAt: NOW + 30 * DAY, paid: true, now: NOW, freeLimit: 20 }).readonlyCount === 0);
ck('删到20张 ⇒ 不只读', ca.cardAccessOf({ cards: cards(20), expireAt: NOW - 15 * DAY, paid: false, now: NOW, freeLimit: 20 }).readonlyCount === 0);

const toasts = [];
global.wx = {
  showToast: (o) => toasts.push(o && o.title), showModal: () => {},
  getStorageSync: () => null, setStorageSync: () => {}, getSystemInfoSync: () => ({ windowWidth: 375 }),
  navigateTo: () => {}, reLaunch: () => {}, showLoading: () => {}, hideLoading: () => {},
  stopPullDownRefresh: () => {}, vibrateShort: () => {}, setNavigationBarTitle: () => {}, showActionSheet: () => {}, enablePullDownRefresh: () => {},
  cloud: { callFunction: async () => ({ result: {} }) },
};
global.getApp = () => ({ globalData: { shop_id: 'shop_test' } });
let cfg = null;
global.Page = (c) => { cfg = c; };
const mk = (c) => { const p = Object.assign({}, c); p.data = JSON.parse(JSON.stringify(c.data)); p.setData = function (o) { for (const k in o) this.data[k] = o[k]; }; return p; };
api.ensureShop = async () => {};

console.log('===== B. 成本卡列表页（真页面 JS + 桩）=====');
const listCards = cards(25).map((c) => Object.assign(c, { read_only: ca.isCardReadonly(acc, c.card_code), frozen_at: NOW - 20 * DAY }));
cfg = null;
api.call = async (name) => {
  if (name === 'getCostCard') return { list: listCards, card_access: { readonly_count: 5, free_limit: 20, grace_active: false, grace_until: 0 }, truncated: false };
  if (name === 'getShopContext') return { pinned_cards: [] };
  return {};
};
require(path.join(ROOT, 'subpkg/biz/card/index.js'));
const lp = mk(cfg);
(async () => {
  await lp.load();
  ck('列表读到 25 张且第21张 read_only=true', lp.data.list.length === 25 && lp.data.list[20].read_only === true && lp.data.list[19].read_only === false);
  ck('只读卡生成 frozenText（数据截至 X 月 X 日）', !!lp.data.list[20].frozenText && /数据截至/.test(lp.data.list[20].frozenText), lp.data.list[20].frozenText);
  ck('列表顶部生成只读横幅 accessNote', !!lp.data.accessNote && /只读/.test(lp.data.accessNote), String(lp.data.accessNote).slice(0, 50));
  const wxml = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/index.wxml'), 'utf8');
  ck('wxml 真渲染标签与横幅', /t\.readonlyTag/.test(wxml) && /accessNote/.test(wxml) && /item\.frozenText/.test(wxml));

  console.log('===== C. 成本卡编辑页（readOnly=true 时 handler 不落数据）=====');
  cfg = null;
  api.call = async (name) => {
    if (name === 'getCostCard') return { list: [{ card_code: 'c21', name: '只读卡', read_only: true, frozen_at: NOW - 20 * DAY, version: 1, calc_mode: 1, card_type: 1, lines: [] }], truncated: false };
    if (name === 'getMaterial') return { list: [] };
    return {};
  };
  // 清掉 edit.js 的 require 缓存，确保重新执行 Page 定义
  delete require.cache[require.resolve(path.join(ROOT, 'subpkg/biz/card/edit.js'))];
  require(path.join(ROOT, 'subpkg/biz/card/edit.js'));
  const ep = mk(cfg);
  ep.data.readOnly = true;
  ep.data.card_code = 'c21';
  toasts.length = 0;
  const before = JSON.stringify({ lines: ep.data.lines, name: ep.data.name, reversePriceFen: ep.data.reversePriceFen });
  ep.addLine();
  ep.reverseCalc();
  ep.onName({ detail: { value: '改名字' } });
  const after = JSON.stringify({ lines: ep.data.lines, name: ep.data.name, reversePriceFen: ep.data.reversePriceFen });
  ck('只读态 addLine/reverseCalc/onName 均不改数据', before === after, before === after ? '' : (before + ' → ' + after));
  ck('只读拦截弹术语提示', toasts.length >= 1 && toasts.every((t) => t === TERMS.card.readonlyEditBlock), JSON.stringify(toasts.slice(0, 2)));
  const ewxml = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
  ck('编辑页保存键 disabled 绑定 readOnly', /disabled="\{\{saving \|\| readOnly\}\}"/.test(ewxml));
  ck('编辑页有只读横幅绑定', /readonlyNote/.test(ewxml));

  console.log('===== D. 版本页（只读卡禁止恢复）=====');
  cfg = null;
  api.call = async (name) => {
    if (name === 'getCostCard') return { list: [{ card_code: 'c21', name: '只读卡', read_only: true, frozen_at: NOW - 20 * DAY, version: 3 }], versions: [], truncated: false };
    return {};
  };
  delete require.cache[require.resolve(path.join(ROOT, 'subpkg/biz/card/version.js'))];
  require(path.join(ROOT, 'subpkg/biz/card/version.js'));
  const vp = mk(cfg);
  vp.data.card_code = 'c21';
  toasts.length = 0;
  await vp.load();
  ck('版本页读到 readOnly=true', vp.data.readOnly === true, 'readOnly=' + vp.data.readOnly);
  if (typeof vp.onRestore === 'function') vp.onRestore({ currentTarget: { dataset: { v: 1 } } });
  ck('只读态恢复被拦（弹术语 toast）', toasts.length > 0 && toasts.some((t) => t === TERMS.card.readonlyEditBlock), JSON.stringify(toasts.slice(0, 2)));

  console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e && e.message); process.exit(1); });
