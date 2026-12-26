// tools/check_privacy_authorize_flow.js —— 第 322 套件（R838 立 / R978 重写）
//
// 守：**首启不弹隐私窗、不向系统谎报「用户已同意隐私授权」。**
//
// 历史：
//   · R838 修「先 resolve({agree}) 再顺手 requirePrivacyAuthorize」的先斩后奏与空吞 fail；
//   · R978 实测扫码进入弹两次的根因：app.onLaunch 调 wx.getPrivacySetting 主动弹一次自绘窗，
//     点「同意继续」后又调 wx.requirePrivacyAuthorize，在已注册 onNeedPrivacyAuthorization 的情况下
//     立刻再触发一次回调 ⇒ 弹第二次；且自绘 showModal 的 resolve({buttonId:'agree-btn'})
//     没有对应的 <button open-type="agreePrivacyAuthorization"> 点击凭据，基础库并不认。
//
// R978 定案（官方文档《小程序隐私协议开发指南》§六「官方隐私弹窗」）：
//   · 首启零隐私调用（无 getPrivacySetting / onNeedPrivacyAuthorization / requirePrivacyAuthorize）；
//   · 首次真正调用 wx.setClipboardData / wx.getClipboardData 等隐私接口时，微信主动弹官方弹窗一次，
//     用户同意后记录授权状态、后续接口放行；拒绝后 10 秒内不重复打扰；
//   · 协议查看入口保留在「我的」与欢迎卡底部「隐私说明」，只调 wx.openPrivacyContract，不索权。
//
// 判据（10 条）：
//   A 结构 2：旧机制三件套彻底移除 + onLaunch 只做云初始化/更新/网络/场景留痕
//   B 入口 2：「我的」保留 openPrivacyContract + 协议文案仍走 TERMS 单源
//   C 按需 2：业务剪贴板调用面在场（隐私弹窗由真实隐私接口触发）+ 欢迎卡不索权
//   D 反恒真 4：把 onNeedPrivacyAuthorization / getPrivacySetting / requirePrivacyAuthorize
//              任一回灌到 app.js，或摘掉「我的」的 openPrivacyContract，必须各判红一次

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0, fail = 0;
const ok = (m, c, d) => { if (c) { pass++; console.log('  ✅ ' + m + (d ? '  (' + d + ')' : '')); } else { fail++; console.log('  ❌ ' + m + (d ? '  (' + d + ')' : '')); } };

function stripComments(x) {
  return x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
function fnBody(src, name) {
  const re = new RegExp('\\n\\s*' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return '';
  const start = src.indexOf('{', m.index);
  if (start < 0) return '';
  let depth = 0;
  for (let j = start; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  return '';
}

const APP = stripComments(read('app.js'));
const MINE = stripComments(read('pages/mine/index.js'));
const IDX = stripComments(read('pages/index/index.js'));
const IDX_WXML = stripComments(read('pages/index/index.wxml'));
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));

const judge = (appSrc, mineSrc, idxSrc, idxWxml) => {
  const OLD = ['onNeedPrivacyAuthorization', 'getPrivacySetting', 'requirePrivacyAuthorize', 'setupPrivacy', 'askPrivacy', 'privacyAsked'];
  const noOldAPI = OLD.every((k) => appSrc.indexOf(k) < 0);
  const launch = fnBody(appSrc, 'onLaunch');
  const launchClean = launch.length > 80
    && launch.indexOf('wx.cloud.init') >= 0
    && launch.indexOf('showModal') < 0
    && OLD.every((k) => launch.indexOf(k) < 0);
  const hasContract = mineSrc.indexOf('wx.openPrivacyContract') >= 0;
  const termsOk = !!TERMS.exp.privacyTitle && !!TERMS.exp.privacyDesc
    && mineSrc.indexOf('TERMS.exp.privacyTitle') >= 0
    && mineSrc.indexOf('TERMS.exp.privacyDesc') >= 0;
  const idxWantsContract = !!(TERMS.welcome && TERMS.welcome.privacyLink)
    && idxSrc.indexOf('wx.openPrivacyContract') >= 0
    && idxWxml.indexOf('onWelcomePrivacy') >= 0;
  const noAgreeBtn = idxWxml.indexOf('agreePrivacyAuthorization') < 0
    && idxWxml.indexOf('privacyAgree') < 0;
  return { noOldAPI, launchClean, hasContract, termsOk, idxWantsContract, noAgreeBtn };
};
const r = judge(APP, MINE, IDX, IDX_WXML);

console.log('===== A · 结构：首启隐私机制彻底移除 =====');
ok('A-① app.js 不含 onNeedPrivacyAuthorization / getPrivacySetting / setupPrivacy / askPrivacy',
  r.noOldAPI && APP.indexOf('privacyAsked') < 0);
ok('A-② onLaunch 只做 cloud.init + 更新/网络/场景留痕，零隐私弹窗', r.launchClean,
  '长度 ' + fnBody(APP, 'onLaunch').length);

console.log('\n===== B · 合规入口：官方协议查看入口与文案单源保留 =====');
ok('B-① 「我的」保留 wx.openPrivacyContract（协议查看入口）', r.hasContract);
ok('B-② 协议标题/说明走 TERMS.exp 单源，不硬编码', r.termsOk);

console.log('\n===== C · 按需：隐私授权首次调用隐私接口时由官方弹窗触发 =====');
ok('C-① 欢迎卡「隐私说明」只开官方协议（openPrivacyContract），不索权', r.idxWantsContract && r.noAgreeBtn);
ok('C-② 业务隐私接口（剪贴板）仍真实在场，官方弹窗有触发面',
  ['utils/paywall.js', 'pages/mine/index.js', 'pages/m3/dishreview/index.js']
    .every((f) => /wx\.(set|get)ClipboardData/.test(read(f))));

console.log('\n===== D · 反恒真：回灌旧机制或摘掉协议入口，必须判红 =====');
const mutants = [
  { name: 'D-① 回灌 onNeedPrivacyAuthorization ⇒ 判红',
    app: APP.replace('  onLaunch(options) {', '  onLaunch(options) {\n    wx.onNeedPrivacyAuthorization(() => {});'), mine: MINE, expect: 'noOldAPI' },
  { name: 'D-② 回灌 getPrivacySetting 首启查询 ⇒ 判红',
    app: APP.replace('  onLaunch(options) {', '  onLaunch(options) {\n    wx.getPrivacySetting({});'), mine: MINE, expect: 'noOldAPI' },
  { name: 'D-③ 回灌 requirePrivacyAuthorize ⇒ 判红',
    app: APP.replace('  onLaunch(options) {', '  onLaunch(options) {\n    wx.requirePrivacyAuthorize({});'), mine: MINE, expect: 'noOldAPI' },
  { name: 'D-④ 摘掉「我的」的 openPrivacyContract ⇒ 判红',
    app: APP, mine: MINE.split('wx.openPrivacyContract').join('wx.showToast'), expect: 'hasContract' },
];
for (const m of mutants) {
  const j = judge(m.app, m.mine, IDX, IDX_WXML);
  ok(m.name, (m.app !== APP || m.mine !== MINE) && j[m.expect] === false,
    '命中=' + (m.app !== APP || m.mine !== MINE) + ' 判红=' + (j[m.expect] === false));
}

console.log(`\n===== 隐私授权流程守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
