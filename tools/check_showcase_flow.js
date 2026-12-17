// tools/check_showcase_flow.js —— 详情页结构守卫（R927d 改版：广告语 + 一封信 + 3 模块 + 3 入口）
// 运行： node tools/check_showcase_flow.js      （EXIT 0 = 全绿）
//
// 为什么要有这个守卫：
//   R927d 把详情页从「漏斗 + 8 屏实证」改成「广告语大图 + 一封信 + 三个模块卖点 + 末屏三入口」。
//   这些内容全是**静默失真**：少一个模块、入口 URL 写错、文案写回「赔」或已证伪的功能，
//   页面不报错、不白屏、点不出来，只有机器能拦。本文件守四类：
//     ① 结构完整：3 模块（月度/沙盘/菜品）、points 条数、编号 01→03、三段入口齐
//     ② 入口对得上模块：3 个 URL 分别对 M1 / M3 / M2，沙盘入口必须写明「已有铺面、寻找铺面」
//     ③ 事实边界：不出现「赔」字；不出现「自动改卡 / 自动重算 / 外卖」等已证伪或未上线表述
//     ④ 渲染与样式真的接上了：wxml 绑定字段、wxss 有米色弧形 / 末屏圆角、无 <28rpx 字号
//
// 判据（S 组数据 / W 组渲染 / V 组反恒真）：
//   S1 三模块条数与 key 顺序（month → sandbox → card）
//   S2 每模块 points ≥3 且 title/desc 齐全、编号连续、模块名正确
//   S3 末屏 3 入口 URL 精确对位（M1 / M3 / M2）
//   S4 全文不出现「赔」；不出现已证伪/未上线词
//   S5 首屏 slogan = 懂餐饮 / 更懂算账；一封信 paras ≥3 且有 strong 与落款
//   W1 wxml 真把 hero/letter/modules/cta 渲染出来
//   W2 wxss 有首屏米色弧形（.sc-hero::after + #F7F2E6）与末屏圆角（.sc-cta border-radius）
//   W3 页面 wxss 无 <28rpx 字号；入口按钮 min-height ≥88rpx
//   V1~V5 改坏样本必须各判红一次（证明判据有牙，不是恒绿）
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const P_TERMS = path.join(ROOT, 'miniprogram/i18n/terms.js');
const P_TERMS_SPEC = path.join(ROOT, 'specs/dev-specs/i18n/terms.js');
const P_WXML = path.join(ROOT, 'pages/showcase/index.wxml');
const P_WXSS = path.join(ROOT, 'pages/showcase/index.wxss');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }

let TERMS = null;
try { TERMS = require(P_TERMS).TERMS; } catch (e) {
  no('S0', 'terms.js 无法加载：' + e.message);
}
const card = (TERMS && TERMS.card) || {};
const hero = card.showcaseHero;
const letter = card.showcaseLetter;
const modules = card.showcaseModules;
const cta = card.showcaseCta;

const EXPECT_KEYS = ['month', 'sandbox', 'card'];
const EXPECT_NAMES = ['月度盈利核算', '经营盈亏沙盘', '菜品成本毛利核算'];
const EXPECT_URLS = ['/subpkg/biz/month/index', '/pages/m3/hub', '/subpkg/tools/sandbox/index'];
const EXPECT_BTN_KEYS = ['month', 'card', 'sandbox'];
// 事实边界：已证伪 / 未上线 / 负面用词。写回任何一条 = 页面在说没有的功能或口吻跑偏。
const BAN = ['自动重算', '自动改卡', '自动跟着变', '自动同步', '自动更新', '一键改全店',
  '倒查回进价', '红黄绿', '外卖', '赔'];

// 纯函数：给定 card 对象，返回问题清单（主流程与反恒真样本共用）
function auditData(obj) {
  const errs = [];
  const h = obj.hero || {};
  const lt = obj.letter || {};
  const mods = Array.isArray(obj.modules) ? obj.modules : [];
  const c = obj.cta || {};

  // S5 首屏 slogan + 一封信
  if (h.sloganTop !== '懂餐饮' || h.sloganBottom !== '更懂算账') errs.push('SLOGAN');
  if (!Array.isArray(h.subLines) || h.subLines.length < 2) errs.push('SUBLINES');
  if (!Array.isArray(h.tags) || h.tags.length < 3) errs.push('TAGS');
  if (!Array.isArray(lt.paras) || lt.paras.length < 3) errs.push('LETTER');
  else if (!lt.paras.some((p) => p && p.strong) || !lt.sign) errs.push('LETTER');

  // S1 三模块条数与顺序
  if (mods.length !== 3) errs.push('MODCNT:' + mods.length);
  else {
    mods.forEach((m, i) => {
      if (m.key !== EXPECT_KEYS[i]) errs.push('KEY:' + (i + 1));
      if (m.name !== EXPECT_NAMES[i]) errs.push('NAME:' + (i + 1));
      if (m.no !== String(i + 1).padStart(2, '0')) errs.push('NO:' + (i + 1));
      if (!m.tag || !m.tag.length) errs.push('TAG:' + (i + 1));
      // S2 每模块 points ≥3 且字段齐全
      if (!Array.isArray(m.points) || m.points.length < 3) errs.push('PTS:' + (i + 1));
      else m.points.forEach((p, j) => {
        if (!p || !p.title || !p.desc) errs.push('PT:' + (i + 1) + '-' + (j + 1));
        if (p && Array.from(String(p.title || '')).length > 20) errs.push('LONG:' + (i + 1) + '-' + (j + 1));
      });
    });
  }
  // 月度 6 / 沙盘 4 / 菜品 7（与样机一致；改了需同步人工复核）
  const wantCounts = [6, 4, 7];
  if (mods.length === 3) mods.forEach((m, i) => {
    if (!Array.isArray(m.points) || m.points.length !== wantCounts[i]) errs.push('PTSCNT:' + (i + 1));
  });

  // S3 末屏 3 入口
  const btns = Array.isArray(c.btns) ? c.btns : [];
  if (btns.length !== 3) errs.push('BTNCNT:' + btns.length);
  else btns.forEach((b, i) => {
    if (!b.lab || !b.desc) errs.push('BTN:' + (i + 1));
    if (b.url !== EXPECT_URLS[i]) errs.push('URL:' + (i + 1) + ':' + b.url);
    if (!b.key || b.key !== EXPECT_BTN_KEYS[i]) errs.push('BTNKEY:' + (i + 1));
  });
  // 沙盘入口必须写出两个模式（不能只写“还没开”）
  const sb = btns[2] || {};
  const sbTxt = String(sb.lab || '') + String(sb.desc || '');
  if (sbTxt.indexOf('已有铺面') < 0 || sbTxt.indexOf('寻找铺面') < 0) errs.push('SANDBOXMODES');

  // S4 全文事实边界 & 禁字「赔」
  const visible = [];
  (function walk(v, key) {
    if (typeof v === 'string') {
      if (key !== 'url' && key !== 'key') visible.push(v);
      return;
    }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, key)); return; }
    if (v && typeof v === 'object') {
      Object.keys(v).forEach((k) => {
        if (k === 'key' || k === 'url') return;
        walk(v[k], k);
      });
    }
  })({ h, lt, mods, c });
  const allTxt = visible.join('|');
  BAN.forEach((w) => { if (allTxt.indexOf(w) >= 0) errs.push('BAN:' + w); });
  return errs;
}

console.log('===== 详情页结构守卫（R927d）=====');

// ---------- S 组：数据面 ----------
if (!hero || !letter || !modules || !cta) {
  no('S1', 'TERMS.card 缺 showcaseHero / showcaseLetter / showcaseModules / showcaseCta');
} else {
  const errs = auditData({ hero, letter, modules, cta });
  const has = (p) => errs.some((e) => e.indexOf(p) === 0);
  if (!has('SLOGAN') && !has('SUBLINES') && !has('TAGS') && !has('LETTER')) {
    ok('S5', '首屏 slogan = 懂餐饮 / 更懂算账；一封信 ≥3 段且有落款与 strong');
  } else {
    no('S5', '首屏/一封信结构不符：' + errs.filter((e) => /SLOGAN|SUBLINES|TAGS|LETTER/.test(e)).join(' '));
  }
  if (!has('MODCNT') && !has('KEY') && !has('NAME') && !has('NO') && !has('TAG')) {
    ok('S1', '三模块齐：01 月度盈利核算 / 02 经营盈亏沙盘 / 03 菜品成本毛利核算');
  } else {
    no('S1', '三模块结构不符：' + errs.filter((e) => /MODCNT|KEY|NAME|NO|TAG/.test(e)).join(' '));
  }
  if (!errs.some((e) => /PTS|PT:|PTSCNT|LONG/.test(e))) {
    ok('S2', '每模块 points 条数正确（6/4/7）、title/desc 齐全、标题 ≤20 字');
  } else {
    no('S2', '模块要点不符：' + errs.filter((e) => /PTS|PT:|PTSCNT|LONG/.test(e)).slice(0, 4).join(' '));
  }
  if (!errs.some((e) => /BTNCNT|BTN:|BTNKEY|URL|SANDBOXMODES/.test(e))) {
    ok('S3', '末屏 3 入口：M1 月度 / M3 菜品 / M2 沙盘（URL 对位），沙盘写明已有铺面+寻找铺面');
  } else {
    no('S3', '末屏入口不符：' + errs.filter((e) => /BTNCNT|BTN:|BTNKEY|URL|SANDBOXMODES/.test(e)).join(' '));
  }
  if (!has('BAN')) ok('S4', '全文无「赔」字；无自动改卡/外卖等已证伪或未上线表述');
  else no('S4', '出现禁字/已证伪表述：' + errs.filter((e) => e.indexOf('BAN:') === 0).join(' '));
}

// ---------- 双副本一致性 ----------
try {
  const a = fs.readFileSync(P_TERMS, 'utf8');
  const b = fs.readFileSync(P_TERMS_SPEC, 'utf8');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  if (norm(a) === norm(b)) ok('K11', 'i18n 双副本一致（miniprogram / specs 同步）');
  else no('K11', '两份 terms.js 内容不一致 ⇒ 改了一份漏了一份');
} catch (e) {
  no('K11', '双副本比对失败：' + e.message);
}

// ---------- W 组：渲染与样式 ----------
let wxml = '';
try { wxml = fs.readFileSync(P_WXML, 'utf8'); } catch (e) { no('W1', '读不到 showcase/index.wxml'); }
function auditWxml(src) {
  const errs = [];
  if (!/wx:for="\{\{modules\}\}"/.test(src)) errs.push('MODULES');
  if (!/wx:for="\{\{letter\.paras\}\}"/.test(src)) errs.push('LETTER');
  if (!/wx:for="\{\{cta\.btns\}\}"/.test(src)) errs.push('BTNS');
  if (!/hero\.sloganTop/.test(src) || !/hero\.sloganBottom/.test(src)) errs.push('SLOGAN');
  if (!/bindtap="onGo"/.test(src)) errs.push('TAP');
  return errs;
}
if (wxml) {
  const e = auditWxml(wxml);
  if (!e.length) ok('W1', 'wxml 绑定首屏 slogan / 一封信 / 三模块 loop / 末屏入口 onGo');
  else no('W1', 'wxml 缺绑定：' + e.join(' '));
}

let wxss = '';
try { wxss = fs.readFileSync(P_WXSS, 'utf8'); } catch (e) { no('W2', '读不到 showcase/index.wxss'); }
function auditWxss(src) {
  const errs = [];
  // 首屏底部米色弧形
  if (!/\.sc-hero::after\s*\{[^}]*background:[ 	]*#F7F2E6/.test(src)) errs.push('HEROARC');
  // 末屏顶部圆角 + 深蓝渐变
  if (!/\.sc-cta\s*\{[^}]*border-radius:[ 	]*48rpx/.test(src)) errs.push('CTARADIUS');
  if (!/\.sc-cta\s*\{[^}]*linear-gradient/.test(src)) errs.push('CTABG');
  // 入口按钮触控 ≥88rpx
  const btn = (src.match(/\.sc-cta-btn\s*\{([^}]*)\}/) || [])[1] || '';
  const mh = /min-height:[ 	]*([0-9]+)rpx/.exec(btn);
  if (!mh || Number(mh[1]) < 88) errs.push('TOUCH');
  // 字号不得 <28rpx（AD-G1）
  const small = [];
  src.split('\n').forEach((ln, i) => {
    /font-size:[ 	]*([0-9]|1[0-9]|2[0-7])([.][0-9]+)?rpx/.test(ln) && small.push('L' + (i + 1));
  });
  if (small.length) errs.push('FONTSIZE:' + small.slice(0, 3).join(','));
  return errs;
}
if (wxss) {
  const e = auditWxss(wxss);
  const has = (p) => e.some((x) => x.indexOf(p) === 0);
  if (!has('HEROARC') && !has('CTARADIUS') && !has('CTABG')) {
    ok('W2', '首屏米色弧形过渡 + 末屏 48rpx 圆角与深蓝渐变都在');
  } else {
    no('W2', '首尾米色衔接样式缺失：' + e.filter((x) => /HEROARC|CTARADIUS|CTABG/.test(x)).join(' '));
  }
  if (!has('TOUCH') && !has('FONTSIZE')) ok('W3', '入口按钮 min-height≥88rpx；无 <28rpx 字号');
  else no('W3', '样式不合门禁：' + e.filter((x) => /TOUCH|FONTSIZE/.test(x)).join(' '));
}

// ---------- V 组：反恒真（改坏样本必须判红）----------
(function () {
  if (!hero || !modules || !cta) { no('V0', '无基准数据，反恒真样本无法构造'); return; }
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const v1 = clone({ hero, letter, modules, cta });
  v1.modules.pop();
  if (auditData(v1).some((e) => e.indexOf('MODCNT') === 0 || e.indexOf('PTSCNT') === 0)) ok('V1', '少一个模块会被判红（结构判据有牙）');
  else no('V1', '少一个模块竟通过 ⇒ 结构判据恒真');

  const v2 = clone({ hero, letter, modules, cta });
  v2.cta.btns[1].url = '/pages/m3/index';
  if (auditData(v2).some((e) => e.indexOf('URL:2') === 0)) ok('V2', '入口 URL 写错会被判红（模块对位判据有牙）');
  else no('V2', 'URL 写错竟通过 ⇒ 入口对位判据恒真');

  const v3 = clone({ hero, letter, modules, cta });
  v3.cta.btns[1].lab = '菜单厚，怀疑有菜在赔';
  if (auditData(v3).some((e) => e === 'BAN:赔')) ok('V3', '写回「赔」字会被判红（口吻边界守得住）');
  else no('V3', '「赔」字竟通过 ⇒ 禁字判据恒真');

  const v4 = clone({ hero, letter, modules, cta });
  v4.modules[1].points[0].desc = '改价后自动更新成本卡';
  if (auditData(v4).some((e) => e === 'BAN:自动更新')) ok('V4', '写回已证伪表述会被判红（事实边界守得住）');
  else no('V4', '已证伪表述竟通过 ⇒ 事实边界判据恒真');

  if (auditWxss(wxss.replace(/\.sc-hero::after\s*\{[^}]*\}/, '.sc-hero::after { content: ""; }')).some((e) => e.indexOf('HEROARC') === 0)) {
    ok('V5', 'wxss 去掉米色弧形会被判红（首尾衔接判据有牙）');
  } else {
    no('V5', 'wxss 缺弧形竟通过 ⇒ W2 恒真');
  }
})();

console.log('\n===== 详情页守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
