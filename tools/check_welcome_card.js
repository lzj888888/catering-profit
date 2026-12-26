// tools/check_welcome_card.js —— 第 369 套件（R978 · 首次进入欢迎卡）
//
// 守什么：
//   每次冷启动的第一屏是**立场层**（广告语 + 三条上手顾虑 + 示范店引导 + 客服口径），
//   不是隐私授权窗，也不是首页三张模块卡的复述。三层分工：
//     欢迎卡 = 立场层 / 示范店 = 验证层 / 首页 = 工作层。
//   仅主动勾选「不再显示」才写永久标记；未勾选点掉后，下次冷启动仍弹。
//   点「先看示范样板店」必须立刻重拉首页成样本店（不能只 switchTab 回当前页等 onShow）。
//
// 判据（20 条）：
//   A 文案单源与双副本 4：双副本 md5 一致 / 16 键齐全 / 定稿逐字锚点 / 禁用词零命中
//   B 页面结构与视觉 5：16 个 t.w* 全映射 / 块内零中文硬编码 / 不列模块名 /
//                       不索权（无 agreePrivacyAuthorization）/ 字号 ≥28rpx 触控 ≥88rpx 无渐变 瓷白冷灰深字
//   C 页面桩真跑 8：冷启动弹 / 勾选后不再弹 / 未勾选不写标记且下次仍弹 /
//                   勾选+进示范店并立刻刷新首页 / 未勾选直接录账 / 隐私说明开官方协议 /
//                   协议失败兜底 / demo 与成员不弹
//   D 反恒真 3：回灌索权按钮 / 回灌模块名 / 摘掉 onShow 接线 ⇒ 各判红一次

'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

let pass = 0, fail = 0;
const ok = (id, cond, detail) => {
  if (cond) { pass++; console.log('  ✅ ' + id + (detail ? '  (' + detail + ')' : '')); }
  else { fail++; console.log('  ❌ ' + id + (detail ? '  (' + detail + ')' : '')); }
};
const sec = (t) => console.log('\n===== ' + t + ' =====');

const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;
const W = TERMS.welcome || {};
const WXML = read('pages/index/index.wxml');
const JS = read('pages/index/index.js');
const WXSS = read('pages/index/index.wxss');
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const welcomeBlock = (() => {
  const s = stripComments(WXML);
  const i = s.indexOf('<view class="welcome-mask"');
  if (i < 0) return '';
  const j = s.indexOf('</view>\n', s.lastIndexOf('welcome-privacy'));
  return j > i ? s.slice(i, j + 8) : s.slice(i);
})();

sec('A · 文案单源与双副本');
const a = fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const b = fs.readFileSync(path.join(ROOT, 'specs/dev-specs/i18n/terms.js'));
ok('A-① terms 双副本逐字节一致', md5(a) === md5(b), md5(a));
const WKEYS = ['brand', 'slogan', 'lead', 'pain1T', 'pain1D', 'pain2T', 'pain2D', 'pain3T', 'pain3D',
  'demoTitle', 'demoBody', 'btnDemo', 'btnStart', 'serviceTip', 'privacyLink', 'noShow'];
ok('A-② TERMS.welcome 16 键齐全且均为非空字符串',
  WKEYS.every((k) => typeof W[k] === 'string' && W[k].trim().length > 0),
  Object.keys(W).length + ' 键');
ok('A-③ 定稿逐字锚点（广告语 / 三条顾虑 / 示范店 / 客服口径 / 不再显示）',
  W.slogan === '懂餐饮，更懂算账'
  && W.pain1D === '菜品和原料成本不用老板一项项敲，可授权员工帮着录'
  && W.pain2D === '营收和利润仅老板可见，成员权限随时可暂停或收回'
  && W.pain3D === '对照餐饮参考区间，小白也能把店算明白'
  && W.demoBody.indexOf('只在本机试算，不动你自己的账') >= 0
  && W.serviceTip.indexOf('可以和客服沟通') >= 0
  && W.serviceTip.indexOf('随时') < 0
  && W.noShow === '不再显示');
const banned = (TERMS.forbidden && Array.isArray(TERMS.forbidden)) ? TERMS.forbidden : [];
const bannedWords = banned.map((x) => x.word || (typeof x === 'string' ? x : '')).filter(Boolean);
const flatWelcome = WKEYS.map((k) => W[k] || '').join(' ');
const hits = bannedWords.filter((w) => flatWelcome.indexOf(w) >= 0);
ok('A-④ 欢迎卡文案零禁用词（金融红线 / 收益承诺 / 诱导付费）',
  bannedWords.length >= 5 && hits.length === 0, hits.length ? hits.join(',') : bannedWords.length + ' 词零命中');

sec('B · 页面结构与视觉');
const tKeys = [...JS.matchAll(/^\s*(w[A-Za-z0-9]+):\s*TERMS\.welcome\.([A-Za-z0-9]+),/gm)].map((m) => m[1]);
const usedKeys = [...new Set([...welcomeBlock.matchAll(/\bt\.(w[A-Za-z0-9]+)/g)].map((m) => m[1]))];
ok('B-① 16 个 t.w* 绑定全部映射到 TERMS.welcome（零静默空白）',
  tKeys.length === 16 && usedKeys.length === 16 && usedKeys.every((k) => tKeys.includes(k)),
  '映射 ' + tKeys.length + ' / 绑定 ' + usedKeys.length);
const bare = welcomeBlock.replace(/\{\{[^}]*\}\}/g, '').replace(/<[^>]*>/g, '');
ok('B-② 欢迎卡块内零中文硬编码（全部走 TERMS）', !/[\u4e00-\u9fa5]/.test(bare), JSON.stringify(bare.trim()));
ok('B-③ 欢迎卡不列模块名（与首页三卡不重复）',
  !/月度盈利核算|经营盈亏沙盘|菜品成本毛利核算/.test(flatWelcome));
ok('B-④ 欢迎卡不索权（无 agreePrivacyAuthorization / privacyAgree）',
  welcomeBlock.indexOf('agreePrivacyAuthorization') < 0 && welcomeBlock.indexOf('privacyAgree') < 0);
const sizes = [...WXSS.matchAll(/font-size:\s*(\d+)rpx/g)].map((m) => Number(m[1]));
const mins = [...WXSS.matchAll(/min-height:\s*(\d+)rpx/g)].map((m) => Number(m[1]));
const tailCss = WXSS.slice(WXSS.indexOf('.welcome-mask'));
const cardCss = tailCss.slice(tailCss.indexOf('.welcome-card'), tailCss.indexOf('.welcome-head'));
const inkOk = /color:\s*#111827/.test(tailCss) && /color:\s*#4B5563/.test(tailCss);
const cardBgOk = /background:\s*#FAFCFF/.test(cardCss);
const numMarks = [...welcomeBlock.matchAll(/<view class="welcome-num">([123])<\/view>/g)].map((m) => m[1]).join('');
const numCss = /\.welcome-num\s*\{[^}]*border-radius:\s*50%[^}]*font-size:\s*28rpx/s.test(tailCss);
ok('B-⑤ 字号 ≥28rpx / 触控 ≥88rpx / 无渐变 / 瓷白深墨无米黄无冰蓝 / 三条带圈数字①②③',
  Math.min(...sizes) >= 28 && Math.min(...mins) >= 88
  && tailCss.indexOf('gradient') < 0
  && cardBgOk && inkOk && numMarks === '123' && numCss
  && tailCss.indexOf('#FFFDF8') < 0 && tailCss.indexOf('#F6F2E9') < 0
  && tailCss.indexOf('#EFF5FC') < 0,
  'minFont=' + Math.min(...sizes) + ' minTouch=' + Math.min(...mins) + ' nums=' + numMarks);

sec('C · 首页行为桩真跑');
function loadPage(srcOverride) {
  let cfg = null;
  const seen = { storage: {}, nav: [], tab: [], modal: null, contract: 0, demo: 0, calls: [] };
  const mockApi = {
    call: async (name) => {
      seen.calls.push(name);
      return name === 'getShopContext' ? { shop_name: '示范店 · 川湘小馆（虚拟）', shop_id: 'demo_shop' } : {};
    },
    fenToYuan: () => '0.00',
    toastError: () => {},
  };
  const mockUi = { setTitle: () => {}, nowMonth: () => '2026-12' };
  const mockEnt = { fetchEntitlement: async () => ({}), isPaid: () => false };
  const mockGuard = { promptNoShop: () => {} };
  let role = 'owner', demoMode = false;
  const mockDemo = { enterDemo: () => { seen.demo++; demoMode = true; } };
  const globalData = {};
  Object.defineProperty(globalData, 'role', { get: () => role });
  Object.defineProperty(globalData, 'demoMode', { get: () => demoMode });
  const stubs = {
    '../../utils/api.js': mockApi,
    '../../utils/ui.js': mockUi,
    '../../utils/entitlement.js': mockEnt,
    '../../utils/shopGuard.js': mockGuard,
    '../../utils/demo/enter.js': mockDemo,
    '../../miniprogram/i18n/terms.js': require(path.join(ROOT, 'miniprogram/i18n/terms.js')),
  };
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData, setShopContext: () => {} });
  global.wx = {
    getStorageSync: (k) => seen.storage[k] || '',
    setStorageSync: (k, v) => { seen.storage[k] = v; },
    showModal: (o) => { seen.modal = o; },
    showToast: () => {},
    navigateTo: (o) => seen.nav.push(o.url),
    switchTab: (o) => seen.tab.push(o.url),
    openPrivacyContract: () => { seen.contract++; },
  };
  const pageDir = path.dirname(path.join(ROOT, 'pages/index/index.js'));
  const req = (r) => {
    if (stubs[r]) return stubs[r];
    if (r[0] === '.') return require(path.resolve(pageDir, r));
    return require(r);
  };
  const fn = new Function('module', 'exports', 'require', '__dirname', '__filename', srcOverride || JS);
  const mod = { exports: {} };
  fn(mod, mod.exports, req, pageDir, path.join(ROOT, 'pages/index/index.js'));
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (o) { Object.assign(this.data, o); };
  return { p, seen, setRole: (v) => { role = v; }, setDemo: (v) => { demoMode = v; } };
}
(async function () {
  let e = loadPage();
  e.p.maybeShowWelcome();
  ok('C-① 冷启动（无标记）⇒ 弹欢迎卡', e.p.data.showWelcome === true && e.p.data.welcomeNoShow === false);

  e = loadPage(); e.seen.storage['welcome_shown_r978'] = '1';
  e.p.maybeShowWelcome();
  ok('C-② 已勾选不再显示（storage=1）⇒ 不再弹', e.p.data.showWelcome === false);

  e = loadPage();
  e.p.maybeShowWelcome(); e.p.dismissWelcome();
  const sameSessionNo = (e.p.maybeShowWelcome(), e.p.data.showWelcome === false);
  const noTag = e.seen.storage['welcome_shown_r978'] !== '1';
  e = loadPage(); e.p.maybeShowWelcome();
  ok('C-③ 未勾选关闭 ⇒ 不写标记、同会话不重弹、下次冷启动仍弹',
    noTag && sameSessionNo && e.p.data.showWelcome === true);

  e = loadPage();
  e.p.maybeShowWelcome(); e.p.onWelcomeNoShowTap(); await e.p.onWelcomeDemo();
  ok('C-④ 勾「不再显示」+ 先看示范店 ⇒ 写标记 + 进 demo + 首页立刻重拉样本店',
    e.seen.storage['welcome_shown_r978'] === '1' && e.seen.demo === 1
    && e.seen.calls.indexOf('getShopContext') >= 0 && e.seen.calls.indexOf('getLedger') >= 0
    && e.p.data.demoMode === true && e.p.data.showWelcome === false);

  e = loadPage();
  e.p.maybeShowWelcome(); e.p.onWelcomeStart();
  ok('C-⑤ 未勾选直接录自己的账 ⇒ 不写标记 + 进月度核算页',
    e.seen.storage['welcome_shown_r978'] !== '1'
    && e.seen.nav.some((u) => u.indexOf('month/index') >= 0) && e.p.data.showWelcome === false);

  e = loadPage();
  e.p.onWelcomePrivacy();
  ok('C-⑥ 「隐私说明」只打开官方协议，不索权', e.seen.contract === 1 && e.seen.modal === null);

  e = loadPage();
  global.wx.openPrivacyContract = (o) => { if (o && o.fail) o.fail(); };
  e.p.onWelcomePrivacy();
  ok('C-⑦ 官方协议打不开 ⇒ showModal 兜底且按钮 ≤4 字',
    !!e.seen.modal && e.seen.modal.title === TERMS.exp.privacyTitle
    && String(e.seen.modal.confirmText || '').length <= 4);

  e = loadPage(); e.setDemo(true); e.p.maybeShowWelcome();
  const demoNo = e.p.data.showWelcome === false;
  e = loadPage(); e.setRole('cost_clerk'); e.p.maybeShowWelcome();
  ok('C-⑧ 示范店态 / 成本录入员不弹欢迎卡', demoNo && e.p.data.showWelcome === false);

  sec('D · 反恒真');
  const judge = (wxml, termsText, jsText) => {
    const blk = (() => {
      const s = stripComments(wxml); const i = s.indexOf('<view class="welcome-mask"');
      return i < 0 ? '' : s.slice(i);
    })();
    const flat = WKEYS.map((k) => (termsText[k] || '')).join(' ');
    return blk.indexOf('agreePrivacyAuthorization') < 0
      && !/月度盈利核算|经营盈亏沙盘|菜品成本毛利核算/.test(flat)
      && jsText.indexOf('this.maybeShowWelcome();') >= 0;
  };
  ok('D-① 真源码判为合规', judge(WXML, W, JS) === true);
  ok('D-② 回灌索权按钮 ⇒ 判红', judge(WXML.replace('{{t.wprivacy}}', '<button open-type="agreePrivacyAuthorization">同意</button>'), W, JS) === false);
  ok('D-③ 回灌模块名 + 摘掉 onShow 接线 ⇒ 判红',
    judge(WXML, Object.assign({}, W, { pain1T: '月度盈利核算' }), JS.replace('this.maybeShowWelcome();', '')) === false);

  console.log(`\n===== 首次欢迎卡守卫结果：${pass} 通过 / ${fail} 失败 =====`);
  process.exit(fail === 0 ? 0 : 1);
}());
