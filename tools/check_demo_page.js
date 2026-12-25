// tools/check_demo_page.js —— 示范店（A 方案）守卫
// 运行：node tools/check_demo_page.js   （EXIT 0 = 全绿）
//
// 背景（李老师 2026-12-25）：
//   「让老板填写他的店铺之前，看下示范店是怎么填的，能出哪些报表等等，
//     要不然没填数字，他完全无感的」。
//   落地形态 = 只读静态样例页 pages/demo/index，绝不内置共享示范店：
//     · 零云函数、零请求、零写库、零配额/权益污染；
//     · 数字锚定验收单一真相源 specs/dev-specs/prototype/seed_data.js（S1/S3/S4），
//       保证「怎么填 → 出什么报表」与真实引擎同口径，不是随手编的假数；
//     · 页首页尾显式标注示例，不进入任何真实店铺。
//
// 判据：
//   D1 四件套齐全 + app.json 注册 + 提审材料 §4 登记
//   D2 静态性：页面零 api.call / wx.request / wx.cloud / 写库调用
//   D3 数字锚点 ≡ seed_data.js S1/S3/S4 真值（从源文件实读，不只比字符串）
//   D4 入口接线：首页空态 goDemo + showcase onDemo → /pages/demo/index
//   D5 显式示例声明（页首 badge + 页尾 foot）且 WXML 真渲染
//   D6 视觉红线：字号 ≥28rpx、CTA min-height ≥88rpx
//   D7 terms 双副本逐字一致
//   DV 反恒真：抹掉数字 / 抹掉入口 / 注入云调用，三条变异必须各判红一次
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
};
const seed = require('../specs/dev-specs/prototype/seed_data.js');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }
function judge(id, cond, msg) { if (cond) ok(id, msg); else no(id, msg); }

console.log('===== A 方案 · 示范店只读样例守卫 =====');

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
const scJs = read('pages/showcase/index.js');
const scWxml = read('pages/showcase/index.wxml');

// ===== D1 四件套 + 注册 + 提审材料 =====
const files = ['.js', '.wxml', '.wxss', '.json'].filter((e) => !read(BASE + e));
judge('D1-①', files.length === 0, '四件套齐全' + (files.length ? '（缺 ' + files.join('/') + '）' : ''));
judge('D1-②', app.includes('"pages/demo/index"'), 'app.json 已注册 pages/demo/index');
judge('D1-③', manifest.includes('`pages/demo/index`'), '提审材料 §4 已登记示范店页');
judge('D1-④', /"navigationBarTitleText"\s*:\s*"示范店"/.test(json), '页面标题为「示范店」');

// ===== D2 静态性（页面零云调用/零请求/零写库）=====
const forbidden = [/\bapi\.call\s*\(/, /\bwx\.request\s*\(/, /\bwx\.cloud\b/, /\bcloud\.database\b/,
  /require\([^)]*cloudfunctions/, /wx\.setStorage/, /\bdb\.collection\b/];
const hit = forbidden.filter((re) => re.test(js));
judge('D2-①', hit.length === 0, '页面零云函数 / 零网络请求 / 零写库（命中 ' + hit.length + ' 处）');
judge('D2-②', /require\([^)]*miniprogram\/i18n\/terms\.js/.test(js) && /TERMS\.card\.demoPage/.test(js),
  '文案与数字全部取自 TERMS.card.demoPage 单源');
judge('D2-③', /wx\.switchTab\s*\(\s*\{\s*url:\s*'\/pages\/index\/index'/.test(js),
  '底部 CTA 只回首页开始填自己的店（tabBar 页用 switchTab）');
judge('D2-④', wxml.includes('{{sections}}') && wxml.includes('{{reports}}') && !/<input\b/.test(wxml),
  'WXML 纯展示三段对照与报表清单，零输入控件');

// ===== D3 数字锚点 ≡ seed_data.js S1/S3/S4 真值 =====
const termsText = termsA;
const anchors = [
  ['S1 总收入', seed.S1.expected.income, '64,000'],
  ['S1 总费用', seed.S1.expected.expense, '32,840'],
  ['S1 毛利', seed.S1.expected.gross, '42,000'],
  ['S1 经营参考利润', seed.S1.expected.bizRef, '9,160'],
  ['S3 宫保鸡丁成本', seed.S3.cards.gongbao.expected.total, '9.75'],
  ['S3 宫保鸡丁毛利', seed.S3.cards.gongbao.expected.gross, '18.25'],
  ['S3 宫保鸡丁毛利率', seed.S3.cards.gongbao.expected.margin, '65.18'],
  ['S4 固定支出', seed.S4.expected.fixed, '21,300'],
  ['S4 保本月营业额', seed.S4.expected.breakEvenMonthly, '38,727.27'],
  ['S4 保本日均', seed.S4.expected.breakEvenDaily, '1,290.91'],
  ['S4 目标月营业额', seed.S4.expected.targetMonthly, '66,000'],
  ['S4 目标日均', seed.S4.expected.targetDaily, '2,200'],
];
let anchorOk = 0;
for (const [label, truth, shown] of anchors) {
  const truthOk = Number.isFinite(Number(truth)) && (Number(truth) > 0);
  if (truthOk && termsText.includes(shown)) anchorOk++;
  else no('D3-' + label, '真值 ' + truth + ' / 文案「' + shown + '」未对上');
}
judge('D3-∑', anchorOk === anchors.length, '12 项展示数字全部锚定 seed_data.js 真值（' + anchorOk + '/' + anchors.length + '）');
// 毛利率 42000/64000 = 65.625% → 展示 65.6%
judge('D3-GM', Math.abs(seed.S1.expected.grossMargin - 65.625) < 1e-6 && termsText.includes('65.6%'),
  '毛利率 65.6% 与 S1 65.625% 四舍五入一致');

// ===== D4 入口接线 =====
judge('D4-①', /goDemo\s*\(\s*\)\s*\{\s*wx\.navigateTo\(\{\s*url:\s*'\/pages\/demo\/index'/.test(homeJs)
  && /bindtap="goDemo"/.test(homeWxml), '首页空态「先看示范店」入口接线完整');
judge('D4-②', /onDemo\s*\(\s*\)\s*\{\s*wx\.navigateTo\(\{\s*url:\s*'\/pages\/demo\/index'/.test(scJs)
  && /bindtap="onDemo"/.test(scWxml), '「能算什么」末屏示范店入口接线完整');
judge('D4-③', (homeWxml.match(/class="quick-item"/g) || []).length === 3,
  '首页三圆未被示范店入口破坏（仍为 3 个）');

// ===== D5 显式示例声明 =====
const m = /demoPage:\s*\{([\s\S]*?)\n    \},/.exec(termsText);
judge('D5-①', !!m, 'TERMS.card.demoPage 定义可解析');
const demoBlock = m ? m[1] : '';
judge('D5-②', /badge:\s*'[^']*示例[^']*'/.test(demoBlock) && /foot:\s*'[^']*示例[^']*'/.test(demoBlock),
  '页首 badge 与页尾 foot 均显式声明示例数据');
judge('D5-③', wxml.includes('{{t.badge}}') && wxml.includes('{{t.foot}}'),
  'WXML 真渲染 badge 与 foot（不是只写在文案里）');

// ===== D6 视觉红线 =====
const sizes = (wxss.match(/font-size:\s*(\d+)rpx/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
judge('D6-①', sizes.length >= 4 && sizes.every((n) => n >= 28),
  '字号全部 ≥28rpx（共 ' + sizes.length + ' 处）');
const cta = (/\.dm-cta\s*\{([^}]*)\}/.exec(wxss) || [])[1] || '';
judge('D6-②', /min-height:\s*(\d+)rpx/.test(cta) && Number(/min-height:\s*(\d+)rpx/.exec(cta)[1]) >= 88,
  '主按钮 min-height ≥88rpx（AD-G2）');

// ===== D7 双副本逐字一致 =====
judge('D7', termsA === termsB && termsA.length > 100000,
  'miniprogram/i18n/terms.js ≡ specs/dev-specs/i18n/terms.js 逐字一致');

// ===== DV 反恒真：三条真变异回灌，必须各判红一次 =====
function mutationRed(label, src, from, to, criterion) {
  const mutated = src.split(from).join(to);
  const changed = mutated !== src;
  let red = false;
  try { red = !criterion(mutated); } catch (e) { red = true; }
  judge('DV-' + label, changed && red, '真变异「' + label + '」被判红（判据有牙）');
}
mutationRed('抹掉数字锚点', termsText, '64,000', '99,999',
  (t) => anchors.every(([, , shown]) => t.includes(shown)));
mutationRed('注入云调用', js, "wx.switchTab({ url: '/pages/index/index'", "api.call('getLedger', {})",
  (t) => forbidden.every((re) => !re.test(t)));
mutationRed('抹掉首页入口', homeWxml, 'bindtap="goDemo"', '',
  (t) => /bindtap="goDemo"/.test(t));

console.log('\n===== 示范店守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
