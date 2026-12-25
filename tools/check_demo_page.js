// tools/check_demo_page.js —— 模拟示范店（R969 三司终裁）守卫
// 运行：node tools/check_demo_page.js   （EXIT 0 = 全绿）
//
// 背景：李老师 2026-12-25「模拟一家店铺的感觉……有数字，点按钮出结果，完全像填在真实店铺」。
//   三司终裁 A 方案：本地交互沙盒店，canonical seed + 三份生产纯引擎即时重算，
//   零云函数/零写库/零本地存储，浅橙视觉隔离，显式恢复 + 冷启动自动还原。
//
// 判据：
//   D1 四件套 + app.json + 提审材料 + 浅橙导航栏
//   D2 隔离性：页面零云调用/零网络请求/零写库/零本地存储；demoStore 纯内存且带 isDemo 边界
//   D3 canonical seed 自洽（verifyAnchors）+ 四份前端引擎与生产逐字节一致
//   D4 页面桩真跑：初始数字 + 改房租 8,000→10,000 利润 7,160 + 改鸡胸肉 15→20 成本 12.08
//   D5 回退策略：全局恢复（二次确认）+ 字段级「↺」+ 离开 reset + 冷启动纯内存
//   D6 措辞与视觉：仅本机试算、无旧「试玩不保存」、字号 ≥28rpx、触控 ≥88rpx
//   D7 双副本 terms 一致 + 入口仅 owner 可见
//   DV 真变异回灌三条，必须各判红一次
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
};
const seed = require('../utils/demo/seed');
const store = require('../utils/demo/store');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }
function judge(id, cond, msg) { if (cond) ok(id, msg); else no(id, msg); }

console.log('===== R969 模拟示范店守卫 =====');

const BASE = 'pages/demo/index';
const js = read(BASE + '.js');
const wxml = read(BASE + '.wxml');
const wxss = read(BASE + '.wxss');
const json = read(BASE + '.json');
const app = read('app.json');
const manifest = read('specs/dev-specs/上线材料_提审材料包_v1.md');
const termsA = read('miniprogram/i18n/terms.js');
const termsB = read('specs/dev-specs/i18n/terms.js');
const homeJs = read('pages/index/index.js');
const homeWxml = read('pages/index/index.wxml');
const storeSrc = read('utils/demo/store.js');

// ===== D1 文件与视觉隔离 =====
const files = ['.js', '.wxml', '.wxss', '.json'].filter((e) => !read(BASE + e));
judge('D1-①', files.length === 0, '四件套齐全' + (files.length ? '（缺 ' + files.join('/') + '）' : ''));
judge('D1-②', app.includes('"pages/demo/index"'), 'app.json 已注册 pages/demo/index');
judge('D1-③', manifest.includes('`pages/demo/index`') && manifest.includes('模拟示范店'), '提审材料 §4 已按模拟示范店登记');
judge('D1-④', /"navigationBarBackgroundColor"\s*:\s*"#F4E3C8"/.test(json), '浅橙导航与真店 #FFFDF8 视觉隔离');

// ===== D2 隔离性 =====
const forbidden = [/\bapi\.call\s*\(/, /\bwx\.request\s*\(/, /\bwx\.cloud\b/, /\bcloud\.database\b/,
  /require\([^)]*cloudfunctions/, /wx\.setStorage/, /wx\.getStorage/, /\bdb\.collection\b/];
const hit = forbidden.filter((re) => re.test(js) || re.test(storeSrc));
judge('D2-①', hit.length === 0, '页面与 demoStore 零云调用/零网络请求/零本地存储（命中 ' + hit.length + '）');
judge('D2-②', !/setStorage|getStorage|wx\.storage/.test(storeSrc) && /let sessionState = null/.test(storeSrc),
  'demoStore 纯内存会话态（冷启动天然回原始样例，无缓存残留）');
judge('D2-③', /st\.isDemo\s*=\s*true/.test(storeSrc) && /delete st\.shop_id/.test(storeSrc)
  && /delete st\.user_id/.test(storeSrc) && /checkBoundary/.test(storeSrc),
  'demoStore 强制 isDemo 边界并禁真实 shop_id/user_id');
judge('D2-④', /isClerk/.test(homeWxml) && /role === 'cost_clerk'/.test(js),
  '首页入口对成本录入员隐藏，demo 页对员工直接分流回 M3');

// ===== D3 canonical seed 自洽 + 引擎同源 =====
const v = seed.verifyAnchors();
judge('D3-①', v.ok, 'canonical seed 15 项引擎快照全闭合' + (v.ok ? '' : '（' + v.bad.join(' | ') + '）'));
const enginePairs = [
  ['utils/demo/engine_monthly.js', 'cloudfunctions/calcMonthlyProfit/service.js'],
  ['utils/demo/engine_bom.js', 'cloudfunctions/calcBom/service.js'],
  ['utils/demo/engine_sandbox.js', 'cloudfunctions/calcSandbox/service.js'],
  ['utils/demo/cx_indicatorRef.js', 'cloudfunctions/calcSandbox/cx_indicatorRef.js'],
];
const same = enginePairs.filter(([a, b]) => read(a) && read(a) === read(b));
judge('D3-②', same.length === 4, '四份前端引擎与生产引擎逐字节一致（' + same.length + '/4，防双轨漂移）');
judge('D3-③', seed.ANCHORS.sandbox_break_even_fen === 4734545 && seed.ANCHORS.operationRefProfitFen === 916000,
  '沙盘 47,345.45 与月度账 9,160 同店同账闭合（R969 上线阻断项已修）');

// ===== D4 页面桩真跑 =====
let page = null;
const toasts = [];
const sandboxCtx = {
  console, Math, Number, String, JSON, Array, Object, Date,
  require: (p) => require(path.resolve(ROOT, 'pages/demo', p)),
  getApp: () => ({ globalData: { role: 'owner' } }),
  Page: (o) => { page = o; },
  wx: { showToast: (x) => toasts.push(x.title), showModal: () => {}, switchTab: () => {} },
};
vm.createContext(sandboxCtx);
try {
  vm.runInContext(js, sandboxCtx, { filename: BASE + '.js' });
  page.setData = function (d) { Object.assign(this.data, d); };
  page.onLoad();
  judge('D4-①', page.data.result.profitYuan === '9160' && page.data.result.incomeYuan === '64000'
    && page.data.result.breakEvenYuan === '47345.45', '初始即显示真数：利润 9,160 / 收入 64,000 / 保本 47,345.45');
  judge('D4-②', page.data.incomeRows.length === 10 && page.data.expenseGroups.reduce((s, g) => s + g.rows.length, 0) === 23
    && page.data.materialRows.length === 5 && page.data.cardChips.length === 3,
    '录入 10 收入 + 23 费用 + 5 原料 + 3 成本卡全预填');
  judge('D4-③', page.data.card.unitCostYuan === '9.75' && page.data.card.marginText === '65.18',
    '成本卡宫保鸡丁 9.75 / 65.18% 由真引擎算出');
  page.onAmount({ detail: { value: '10000' }, currentTarget: { dataset: { section: 'expenseItems', key: seed.RENT_KEY } } });
  judge('D4-④', page.data.result.profitYuan === '7160' && page.data.result.diffYuan === '2000'
    && page.data.sandbox.breakEvenYuan === '50981.82' && page.data.guided === true,
    '改房租 8,000→10,000：利润 9,160→7,160（−2,000），沙盘保本同步联动');
  page.onMaterialPrice({ detail: { value: '20' }, currentTarget: { dataset: { key: 'chicken' } } });
  judge('D4-⑤', page.data.card.unitCostYuan === '12.08', '鸡胸肉 15→20 元/斤，宫保鸡丁成本 9.75→12.08（真引擎重算）');
  page.onCalc();
  judge('D4-⑥', toasts.indexOf('已在本机试算，未上传') >= 0 && page.data.tab === 'result',
    '点「保存并看结果」→ 出结果页 +「已在本机试算，未上传」');
} catch (e) {
  no('D4-X', '页面桩真跑异常：' + (e && e.message));
}

// ===== D5 回退策略 =====
store.reset();
judge('D5-①', /wx\.showModal/.test(js) && /ctaResetConfirm/.test(js) && /store\.reset\(\)/.test(js),
  '全局「恢复示范数据」带二次确认 + 一次性 reset');
store.reset();
store.setItemAmount('expenseItems', seed.RENT_KEY, 1000000);
const rentChanged = store.getState().expenseItems.find((x) => x.item_key === seed.RENT_KEY).amountFen;
const rentRestored = store.restoreField('expenseItems', seed.RENT_KEY)
  && store.getState().expenseItems.find((x) => x.item_key === seed.RENT_KEY).amountFen === 800000;
judge('D5-②', /onRestoreField/.test(js) && /onRestoreField/.test(wxml) && rentChanged === 1000000 && rentRestored,
  '字段级「↺」恢复单字段示范值（真跑 8,000→10,000→8,000）');
judge('D5-③', /onStart\(\)/.test(js) && /store\.reset\(\)/.test(js.slice(js.indexOf('onStart()'))),
  '「照着填我的店」结束 demo 会话并回首页，示范数不带入真店');
judge('D5-④', store.checkBoundary().ok, '会话态边界自检通过（无真实商户字段）');

// ===== D6 措辞与视觉红线 =====
judge('D6-①', termsA.includes('仅本机试算') && !termsA.includes('试玩不保存'),
  '措辞统一「仅本机试算」，旧「试玩不保存」已废止');
const sizes = (wxss.match(/font-size:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('D6-②', sizes.length >= 8 && sizes.every((n) => n >= 28), '字号全部 ≥28rpx（共 ' + sizes.length + ' 处）');
const minH = (wxss.match(/min-height:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('D6-③', minH.length >= 4 && minH.every((n) => n >= 88), '触控区全部 ≥88rpx（共 ' + minH.length + ' 处）');
judge('D6-④', (wxml.match(/type="digit"/g) || []).length >= 5, '金额与用量输入均为 digit 键盘');

// ===== D7 双副本 + 入口 =====
judge('D7-①', termsA === termsB && termsA.length > 100000, 'terms 双副本逐字一致');
judge('D7-②', /goDemo|bindtap="goDemo"/.test(homeJs + homeWxml)
  && (homeWxml.match(/class="quick-item"/g) || []).length === 3,
  '首页示范店入口在位且三圆守卫未破');

// ===== DV 真变异回灌三条 =====
function mutationRed(label, src, from, to, criterion) {
  const mutated = src.split(from).join(to);
  let red = false;
  try { red = !criterion(mutated); } catch (e) { red = true; }
  judge('DV-' + label, mutated !== src && red, '真变异「' + label + '」被判红（判据有牙）');
}
mutationRed('改坏锚点', read('utils/demo/seed.js'), 'operationRefProfitFen: 916000', 'operationRefProfitFen: 999000',
  (t) => {
    const c = { require, module: { exports: {} }, exports: {}, Math, Number, String, JSON, Object, Array };
    vm.createContext(c);
    vm.runInContext(t, c, { filename: 'seed_mutated.js' });
    return c.module.exports.verifyAnchors().ok;
  });
mutationRed('注入云调用', js, "store.reset();\n    wx.switchTab", "api.call('getLedger', {});\n    wx.switchTab",
  (t) => forbidden.every((re) => !re.test(t)));
mutationRed('抹掉首屏引导', wxml, 'dm-guide-box', '',
  (t) => /dm-guide-box/.test(t));

console.log('\n===== 模拟示范店守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
