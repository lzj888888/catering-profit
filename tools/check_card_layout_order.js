// tools/check_card_layout_order.js
// R896nx · 成本卡编辑页「填写顺序」+ 分类可删（李老师 2026-12-07 提的 5 条）
//
// 钉住四件事（全部真跑 / 按位置断言，不是读注释）：
//   ② 成本合计条必须在**调料分摊之后、售价之前**（改前在原料行下方 ⇒ 数字提前出）
//   ④ 「展开专业项」按钮必须在**第一个专业项之前、从模板新建之后**（改前在被控内容下方）
//   ⑤ 编辑页不再有团购跳转绑定（hub 已有入口，不重复）
//   ① 分类候选长按可删，且只删自己打错的（内置 / 本店在用不许删）
// ⚠️ 判据一律按**绑定属性**判，不按整篇 indexOf —— 注释里提到函数名会误报（首版踩过）。
'use strict';
const path = require('path');
const Module = require('module');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const chk = (m, c, d) => { if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; } else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; } };

// ---- 桩 ----
const store = {};
let pageDef = null;
const toasts = [];
const modals = [];
global.wx = {
  getStorageSync: (k) => store[k] || '',
  setStorageSync: (k, v) => { store[k] = v; },
  getSystemInfoSync: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  showToast: (o) => toasts.push(o && o.title),
  showModal: (o) => { modals.push(o); if (o && o.success) o.success({ confirm: true }); },
  navigateTo: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {},
  stopPullDownRefresh: () => {},
  getFileSystemManager: () => ({ writeFile: () => {}, readFile: () => {} }),
  env: { USER_DATA_PATH: '/tmp' },
};
global.getApp = () => ({ globalData: { shop_id: 's1', shopLoaded: true }, on: () => {} });
global.Page = (def) => { pageDef = def; };
global.Component = () => {};
global.getCurrentPages = () => [{ route: 'subpkg/biz/card/edit' }];

const origLoad = Module._load;
Module._load = function (req) {
  try { return origLoad.apply(this, arguments); } catch (e) {
    if (/^\.\.\/|^\.\//.test(req) || /^utils|^miniprogram/.test(req)) {
      return new Proxy({}, { get: () => () => ({}) });
    }
    throw e;
  }
};
try { require(path.join(ROOT, 'subpkg/biz/card/edit.js')); } catch (e) { console.log('  require: ' + e.message); } finally { Module._load = origLoad; }

chk('① 取到 Page 定义', !!pageDef);
if (!pageDef) { console.log('\n结果：' + pass + ' / ' + fail); process.exit(1); }

const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;
const T = TERMS.card;

// ===== ③ 单位提示已删括号 =====
console.log('\n=== ③ 单位提示 ===');
chk('③ 不再有「数字变了是对的」', T.qtyUnitHint.indexOf('数字变了是对的') < 0, T.qtyUnitHint);
chk('③ 仍保留「自动换算数量」「成本不变」（守卫 R828 的实质要求）',
  T.qtyUnitHint.indexOf('自动换算数量') >= 0 && T.qtyUnitHint.indexOf('成本不变') >= 0, T.qtyUnitHint);

// ===== ② 成本条位置：必须在调料分摊之后、售价之前 =====
console.log('\n=== ② 成本合计条位置 ===');
const iAux = WXML.indexOf('auxGuideText');            // 调料分摊提示
const iCost = WXML.indexOf('class="inline-cost"');    // 成本合计条
const iPrice = WXML.indexOf('{{t.secPrice}}');        // 售价区标题
chk('② 成本条在调料分摊**之后**（不再"数字提前出"）', iAux > 0 && iCost > iAux, 'aux=' + iAux + ' cost=' + iCost);
chk('② 成本条在售价**之前**（填完成本→看合计→定售价）', iCost > 0 && iPrice > iCost, 'cost=' + iCost + ' price=' + iPrice);

// ===== ④ 展开按钮在专业项之前 =====
console.log('\n=== ④ 展开专业项按钮位置 ===');
const iBtn = WXML.indexOf('class="im-expand"');
const iFirstPro = WXML.indexOf("{{t.calcMode}}");     // 第一个专业项
const iTpl = WXML.indexOf('{{t.templateFrom}}');      // 从模板新建（非专业项，应先看到）
chk('④ 按钮在第一个专业项（核算模式）**之前**', iBtn > 0 && iFirstPro > iBtn, 'btn=' + iBtn + ' pro=' + iFirstPro);
chk('④ 按钮在「从模板新建」**之后**（省事路径优先展示）', iTpl > 0 && iBtn > iTpl, 'tpl=' + iTpl + ' btn=' + iBtn);

// ===== ⑤ 团购入口已从编辑页移除，且 hub 有承接 =====
console.log('\n=== ⑤ 团购入口 ===');
chk('⑤ 编辑页不再有 goGrouponPage 的**绑定**（注释里提到不算）',
  WXML.indexOf('bindtap="goGrouponPage"') < 0 && WXML.indexOf('bindtap=\'goGrouponPage\'') < 0);
const HUB = fs.readFileSync(path.join(ROOT, 'pages/m3/hub.js'), 'utf8');
chk('⑤ hub 枢纽页仍有团购入口（入口没丢）', /goGroupon\s*\(\s*\)/.test(HUB) && HUB.indexOf('/subpkg/biz/groupon/index') >= 0);

// ===== ① 分类长按删除（真跑）=====
console.log('\n=== ① 分类长按删除（真跑 handler） ===');
chk('① wxml 绑了 bindlongpress', WXML.indexOf('bindlongpress="onCatChipLongPress"') >= 0);

function makeCtx(data) {
  const ctx = { data: Object.assign({ category: '', catChips: [], categoryOptions: [], lines: [], auxYuan: 0, calcMode: 'A' }, data) };
  ctx.setData = function (p) { Object.assign(this.data, p); };
  ctx.buildCatChips = pageDef.buildCatChips;
  return ctx;
}
// 场景 1：删自己打错的（"凉蔡"，不在内置、不在本店卡片）
store['m3_dish_cats_shop_s1'] = ['凉菜', '凉蔡'];
const ctx1 = makeCtx({ category: '凉蔡', catChips: ['凉蔡', '凉菜'], categoryOptions: ['凉菜'] });
pageDef.onCatChipLongPress.call(ctx1, { currentTarget: { dataset: { cat: '凉蔡' } } });
const hist1 = store['m3_dish_cats_shop_s1'] || [];
chk('① 长按可删自己填错的：历史里已移除「凉蔡」', hist1.indexOf('凉蔡') < 0, JSON.stringify(hist1));
chk('① 删的正是当前值 ⇒ 输入框一并清空（不会"删了却还在"）', ctx1.data.category === '', 'category=' + ctx1.data.category);
chk('① 弹了二次确认（不是一按就删）', modals.length > 0);

// 场景 2：内置分类不可删
const before = modals.length;
const ctx2 = makeCtx({ category: '', catChips: [T.dishCats ? T.dishCats[0] : '热菜'], categoryOptions: [] });
pageDef.onCatChipLongPress.call(ctx2, { currentTarget: { dataset: { cat: (T.dishCats && T.dishCats[0]) || '热菜' } } });
chk('① 内置分类长按**不删**，给一句解释（不静默无反应）',
  modals.length === before && toasts.length > 0, 'toast=' + (toasts[toasts.length - 1] || ''));

// 场景 3：本店卡片在用的分类不可删
const before2 = modals.length;
const ctx3 = makeCtx({ category: '', catChips: ['我的招牌'], categoryOptions: ['我的招牌'] });
pageDef.onCatChipLongPress.call(ctx3, { currentTarget: { dataset: { cat: '我的招牌' } } });
chk('① 本店卡片在用的分类长按**不删**', modals.length === before2);

// 场景 4：空值不炸
const before3 = modals.length;
pageDef.onCatChipLongPress.call(makeCtx({}), { currentTarget: { dataset: {} } });
chk('① 空 dataset 不崩、不弹窗', modals.length === before3);

// ===== ⑥ 顶部模式说明不得描述"已删/已改名的字段" =====
// 🔴 R896nx（模拟器走查抓到）：`noviceTip` 还写着「辅料 / 活动价」——
//   活动价输入框本轮已删、辅料标签已改「调料」⇒ 老板展开后会照着找、找不到。
//   同族前例 R660：文案描述「团购到手」，而那块 R626 就删了。
console.log('\n=== ⑥ 顶部说明与真实专业项一致 ===');
chk('⑥ noviceTip 不再提「活动价」（该字段已删）', T.noviceTip.indexOf('活动价') < 0, T.noviceTip);
chk('⑥ noviceTip 不再提「辅料」（标签已改「调料」）', T.noviceTip.indexOf('辅料') < 0, T.noviceTip);
chk('⑥ noviceTip 提到了真实存在的专业项（调料）', T.noviceTip.indexOf('调料') >= 0, T.noviceTip);
// 同族：右上「专业」模式的说明也不能提已移走的团购
chk('⑥ inputModeProDesc 不再提「团购」（入口已移出编辑页）', T.inputModeProDesc.indexOf('团购') < 0, T.inputModeProDesc);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
