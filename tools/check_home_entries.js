// tools/check_home_entries.js —— 首页「一行三个圆」入口守卫（R808）
// 运行： node tools/check_home_entries.js      （EXIT 0 = 全绿）
//
// 背景（李老师 2026-11-30）：
//   「这整个页面全是字全太乱了」「三个小圆圈，把字放下面」「点进去分别是各是各，然后能带返回」
//   ⇒ 首页撤掉合并入口卡（主标题+副标题+大按钮+第一次用折叠）与底部那行长解释，
//     换成一行三个圆：能做什么 / 怎么用 / 设置。
//
// 为什么要有这个守卫（而不是靠人记住）：
//   ① 「一行长文字解释底栏」这个形态**历史上回来过两次**（R199 的 tipMore、R806 的 entry 卡）。
//      它每次都是「加一句说明」这种看起来无害的动作，半年后才被李老师判为「乱」。
//      ⇒ 判据必须显式禁止它回流。
//   ② 三个圆里任何一个 handler 写错（尤其是 goHelp 指向不存在的页），**点下去零反应、不报错**；
//      而 help 页是新页面，最容易「建了 wxml 忘了在 app.json 注册」⇒ 真机白屏。
//      ⇒ 判「目标页四件套齐全 + 已在 app.json 注册」。
//   ③ 圆改成方、缩到 88rpx 以下，都是**肉眼要盯半天**的退化 ⇒ 机器判。
//
// 判据：
//   H1 三个 .quick-item 在场
//   H2 三个分别绑 goShowcase / goHelp / goSettings（顺序 = 能做什么 / 怎么用 / 设置）
//   H3 goHelp → pages/help/index，且 .js/.wxml/.wxss/.json 四件套齐全 + 已在 app.json 注册
//   H4 .quick-ball 是圆（border-radius: 50%）
//   H5 .quick-ball 直径 ≥88rpx（AD-G2 触控红线）
//   H6 .quick-lab 字号 ≥28rpx（AD-G1）
//   H7 js 里 t 映射三键齐全（漏映射 ⇒ 圆下面空白、零报错）
//   H8 **旧形态不得回流**：wxml 不得再出现 entry-guide / idx-tip，js 不得再有 onToggleGuide
//   H9 三张模块卡仍在（3 个 mod，防止为了腾地方把主入口删了）
//   HV 反恒真：只有两个圆 / 圆改成方，必须各判红一次
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const P_WXML = 'pages/index/index.wxml';
const P_WXSS = 'pages/index/index.wxss';
const P_JS = 'pages/index/index.js';
const P_APP = 'app.json';

const read = (p) => {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; }
};

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }

console.log('===== 首页三圆入口守卫（R808）=====');

const wxml = read(P_WXML);
const wxss = read(P_WXSS);
const js = read(P_JS);

// H1/H2：三个圆 + 三条 handler（顺序也要对：能做什么 → 怎么用 → 设置）
if (!wxml) {
  no('H0', '读不到 pages/index/index.wxml');
} else {
  const items = (wxml.match(/class="quick-item"/g) || []).length;
  if (items === 3) ok('H1', '三个 .quick-item 在场');
  else no('H1', `.quick-item 数 ${items} ≠ 3 ⇒ 圆的个数不对`);

  const order = [];
  const re = /class="quick-item"\s+bindtap="([A-Za-z0-9_]+)"/g;
  let m;
  while ((m = re.exec(wxml)) !== null) order.push(m[1]);
  const want = ['goShowcase', 'goHelp', 'goSettings'];
  if (order.length === 3 && order.every((v, i) => v === want[i])) {
    ok('H2', '三个 handler 顺序 = 能做什么 / 怎么用 / 设置（' + order.join(' → ') + '）');
  } else {
    no('H2', 'handler 不齐或顺序错：实际 [' + order.join(', ') + ']，期望 [' + want.join(', ') + ']');
  }

  // H8：旧形态不得回流
  const back = [];
  if (/entry-guide/.test(wxml)) back.push('wxml 出现 entry-guide（折叠条回来了）');
  if (/idx-tip/.test(wxml)) back.push('wxml 出现 idx-tip（底部那行长解释回来了）');
  if (/onToggleGuide/.test(js)) back.push('js 里有 onToggleGuide（折叠开关回来了）');
  if (back.length === 0) ok('H8', '旧形态未回流（无 entry-guide / idx-tip / onToggleGuide）');
  else no('H8', back.join('；') + ' ⇒ 李老师判过「全是字」，不许再加回来');

  // H9：三张模块卡仍在
  const mods = (wxml.match(/class="mod\b[^"]*\bovh/g) || []).length;
  if (mods === 3) ok('H9', '三张模块卡仍在（没为腾地方删主入口）');
  else no('H9', `模块卡数 ${mods} ≠ 3`);
}

// H3：怎么用 → pages/help/index 四件套 + app.json 注册
if (js) {
  const m = /goHelp\s*\(\s*\)\s*\{\s*wx\.navigateTo\(\{\s*url:\s*'([^']+)'/.exec(js);
  if (!m) {
    no('H3', 'goHelp 未用 navigateTo 打开页面（或写法已变，判据需同步）');
  } else {
    const url = m[1];
    const base = url.split('?')[0].replace(/^\//, '');
    const missing = ['.js', '.wxml', '.wxss', '.json'].filter((ext) => !fs.existsSync(path.join(ROOT, base + ext)));
    const app = read(P_APP);
    const registered = new RegExp('"' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"').test(app);
    if (missing.length === 0 && registered) {
      ok('H3', `goHelp → ${url}（四件套齐全 + 已在 app.json 注册）`);
    } else {
      no('H3', `goHelp → ${url} 缺 ${missing.join('/') || '无'}，注册=${registered} ⇒ 点下去白屏或零反应`);
    }
  }
}

// H7：t 映射三键
if (js) {
  const need = ['quickShow', 'quickHelp', 'quickSet'];
  const miss = need.filter((k) => !new RegExp(k + '\\s*:\\s*TERMS\\.card\\.' + k).test(js));
  if (miss.length === 0) ok('H7', 't 映射三键齐全（quickShow/quickHelp/quickSet）');
  else no('H7', 't 映射缺 ' + miss.join(',') + ' ⇒ 圆下面渲染成空白且零报错');
}

// H4/H5/H6：圆形、触控、字号
function cssBlock(src, cls) {
  const re = new RegExp('\\.' + cls + '\\s*\\{([^}]*)\\}');
  const m = re.exec(src);
  return m ? m[1] : null;
}
if (!wxss) {
  no('H4', '读不到 pages/index/index.wxss');
} else {
  const ball = cssBlock(wxss, 'quick-ball');
  if (ball === null) {
    no('H4', '.quick-ball 规则缺失 ⇒ 圆没有样式');
  } else {
    if (/border-radius\s*:\s*50%/.test(ball)) ok('H4', '.quick-ball 是圆（border-radius: 50%）');
    else no('H4', '.quick-ball 不是圆 ⇒ 李老师明确要「圆的，别再放方的」');
    const w = /width\s*:\s*(\d+)rpx/.exec(ball);
    const h = /height\s*:\s*(\d+)rpx/.exec(ball);
    const wv = w ? Number(w[1]) : 0;
    const hv = h ? Number(h[1]) : 0;
    if (wv >= 88 && hv >= 88) ok('H5', `圆直径 ${wv}×${hv}rpx ≥ 88（AD-G2）`);
    else no('H5', `圆直径 ${wv}×${hv}rpx < 88 ⇒ 违反 AD-G2 触控红线`);
  }
  const lab = cssBlock(wxss, 'quick-lab');
  const fs1 = lab ? (/font-size\s*:\s*(\d+)rpx/.exec(lab) || [])[1] : 0;
  if (Number(fs1) >= 28) ok('H6', `圆下标签字号 ${fs1}rpx ≥ 28（AD-G1）`);
  else no('H6', `圆下标签字号 ${fs1 || 0}rpx < 28 ⇒ 违反 AD-G1`);
}

// 🔴 R1002：示范样板店前移 + 怎么用改成按状态分叉的可点引导页
(function () {
  const hpJs = read('pages/help/index.js');
  const hpWxml = read('pages/help/index.wxml');
  const scWxml = read('pages/showcase/index.wxml');
  const scWxss = read('pages/showcase/index.wxss');
  const passData = /goHelp\(\)\s*\{\s*wx\.navigateTo\(\{\s*url:\s*'\/pages\/help\/index\?hasData='/.test(js)
    && /options\s*&&\s*options\.hasData\s*===\s*'1'/.test(hpJs)
    && /wx:if="\{\{!hasData\}\}"/.test(hpWxml);
  if (passData) ok('R1002-A', '怎么用按有无账分叉（首页带 hasData，help 页零新增云调用）');
  else no('R1002-A', '怎么用未按有无账分叉（首页带参 / help 解析 / wxml 分叉缺一）');

  const passGuide = /bindtap="onGoUrl"/.test(hpWxml) && /bindtap="onToggleFaq"/.test(hpWxml)
    && /faqOpen:\s*false/.test(hpJs) && !/<web-view|aiChat/i.test(hpWxml);
  if (passGuide) ok('R1002-B', '四步每步挂真实跳转 + 常见卡壳预设折叠（不内嵌网站/AI 对话）');
  else no('R1002-B', '引导页退化为静态说明书（缺可点步骤 / 折叠问答 / 混入网站或 AI 对话）');

  const passBand = /class="sc-demo-band"[\s\S]{0,300}bindtap="onDemo"/.test(scWxml)
    && /\{\{cta\.demoSafeNote\}\}/.test(scWxml) && /\.sc-demo-band/.test(scWxss);
  if (passBand) ok('R1002-C', '示范样板店前移到「能算什么」首屏下方并标明样例不进真店');
  else no('R1002-C', '示范样板店横条缺失（仍只藏在末屏，或没写明样例数据不进真店）');
})();

// HV 反恒真：判据必须能判红退化形态
(function () {
  const cnt = (s) => (s.match(/class="quick-item"/g) || []).length;
  const twoBalls = '<view class="quick-item" bindtap="goShowcase"></view><view class="quick-item" bindtap="goHelp"></view>';
  if (cnt(twoBalls) !== 3) ok('HV1', '只有两个圆会被 H1 判红（个数判据有牙）');
  else no('HV1', '两个圆竟通过 H1 ⇒ 个数判据恒真');

  const square = '.quick-ball { width: 108rpx; height: 108rpx; border-radius: 12rpx; }';
  const body = cssBlock(square + '\n', 'quick-ball') || '';
  if (!/border-radius\s*:\s*50%/.test(body)) ok('HV2', '圆改成方会被 H4 判红（形状判据有牙）');
  else no('HV2', '方角竟通过 H4 ⇒ 形状判据恒真');

  const shrink = '.quick-ball { width: 60rpx; height: 60rpx; border-radius: 50%; }';
  const b2 = cssBlock(shrink + '\n', 'quick-ball') || '';
  const w2 = (/width\s*:\s*(\d+)rpx/.exec(b2) || [])[1];
  if (Number(w2) < 88) ok('HV3', '缩到 60rpx 会被 H5 判红（触控判据有牙）');
  else no('HV3', '60rpx 竟通过 H5 ⇒ 触控判据恒真');
})();

console.log('\n===== 首页三圆守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
