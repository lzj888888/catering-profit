// tools/check_showcase_flow.js —— 详情页首屏「钱流漏斗」数据自洽守卫（R807）
// 运行： node tools/check_showcase_flow.js      （EXIT 0 = 全绿）
//
// 为什么要有这个守卫：
//   R807 把首屏从「8万 → 8千 两个孤立数字」改成**一张横条漏斗**（营业额 100%，食材 40%，
//   房租 15%，人工 27.5%，水电 7.5%，剩 10%）。这是全页唯一经过"视觉编码"的数据 ——
//   **条的长度就是结论**。文案改一个金额、忘了改 pct，画面就变成"扣完还剩负的"或
//   "扣的比收的多"，老板一眼看出不对，整页信任全崩；而这种错**不会报错、不会白屏**，
//   测试也点不出来 ⇒ 必须机器判。
//
// 判据（F 组）：
//   F1 flows 存在且恰好 6 行（1 收 + 4 扣 + 1 结余）—— 行数变了说明结构被改，人工复核
//   F2 后 5 行 pct 合计 = 100（容差 0.01）—— 条长占比必须刚好铺满营业额
//   F3 金额自洽：8 − 3.2 − 1.2 − 2.2 − 0.6 = 0.8（容差 0.01）
//   F4 只有最后一行是 rest（结余），且它就是最后一行 —— 否则"剩到手里"会落在中间
//   F5 单位统一写「万」—— 守卫按"万"解析；有人改成「元」而守卫还在按万算 ⇒ 会静默放行
//   F6 wxml 真的把 pct 用上了（style width）—— 数据写对了但没渲染 = 白改
//   F7 wxss 有 .sc-flow-fill 规则 —— 条没有填充色就是空槽
//   FV 反恒真：pct 故意错、金额故意错，必须各判红一次（证明判据有牙，不是恒绿）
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

// val 形如 '8 万' / '−3.2 万'（全角负号 U+2212）/ '-3.2 万'
// 只认「万」单位：单位换掉而解析逻辑没跟上，是最隐蔽的失真形态。
function toWan(val) {
  const s = String(val == null ? '' : val);
  if (s.indexOf('万') < 0) return null;
  const digits = s.replace(/[^0-9.\-\u2212]/g, '').replace(/\u2212/g, '-');
  const n = parseFloat(digits);
  return isFinite(n) ? n : null;
}

// 纯函数：给定 flows，返回问题清单（供主流程与反恒真样本共用）
function auditFlows(flows) {
  const errs = [];
  if (!Array.isArray(flows) || flows.length !== 6) {
    errs.push('行数应为 6，实际 ' + (Array.isArray(flows) ? flows.length : '非数组'));
    return errs;
  }
  // F4 rest 只能有一个且必须在末尾
  const rests = flows.filter((f) => f && f.kind === 'rest');
  if (rests.length !== 1) errs.push('rest 行应恰 1 个，实际 ' + rests.length);
  else if (flows[flows.length - 1].kind !== 'rest') errs.push('rest 行不在最后一行');

  // F5 单位
  flows.forEach((f, i) => { if (toWan(f.val) === null) errs.push('第 ' + (i + 1) + ' 行 val 不是「万」单位：' + f.val); });

  // F2 pct 合计（扣减 + 结余 = 100）
  const tail = flows.slice(1);
  const sum = tail.reduce((a, f) => a + (parseFloat(f.pct) || 0), 0);
  if (Math.abs(sum - 100) > 0.01) errs.push('扣减+结余 pct 合计 ' + sum + '，应为 100');
  if (String(parseFloat(flows[0].pct)) !== '100') errs.push('首行（营业额）pct 应为 100，实际 ' + flows[0].pct);

  // F3 金额自洽
  const nums = flows.map((f) => toWan(f.val));
  if (nums.every((n) => n !== null)) {
    const calc = nums.slice(0, -1).reduce((a, n) => a + n, 0);
    const want = nums[nums.length - 1];
    if (Math.abs(calc - want) > 0.01) errs.push('金额不自洽：前 5 行合计 ' + calc.toFixed(4) + '，结余写的是 ' + want);
  }
  return errs;
}

console.log('===== 详情页首屏漏斗守卫（R807）=====');

// ---------- 读文件（fail-closed：读不到就当红，不静默跳过）----------
let TERMS = null;
try { TERMS = require(P_TERMS).TERMS; } catch (e) {
  no('F0', 'terms.js 无法加载：' + e.message);
}
const hero = TERMS && TERMS.card && TERMS.card.showcaseHero;

// F1~F5：数据面
if (!hero) {
  no('F1', 'TERMS.card.showcaseHero 缺失 ⇒ 首屏取不到任何文案');
} else if (!Array.isArray(hero.flows)) {
  no('F1', 'showcaseHero.flows 缺失或非数组 ⇒ 漏斗渲染不出来（wxml 里 wx:for 会得到空）');
} else {
  const errs = auditFlows(hero.flows);
  if (errs.length === 0) {
    const sum = hero.flows.slice(1).reduce((a, f) => a + parseFloat(f.pct), 0);
    const nums = hero.flows.map((f) => toWan(f.val));
    ok('F1-F5', '6 行结构完整 / pct 合计 ' + sum + ' / 金额 ' + nums.join(' ') + ' 自洽 / 仅末行为结余');
  } else {
    errs.forEach((e, i) => no('F' + (i + 1), e));
  }
}

// F6：wxml 真把 pct 用上了
let wxml = '';
try { wxml = fs.readFileSync(P_WXML, 'utf8'); } catch (e) { no('F6', '读不到 showcase/index.wxml'); }
if (wxml) {
  const usesPct = /style\s*=\s*"width:\s*\{\{item\.pct\}\}%"/.test(wxml);
  const loops = /wx:for\s*=\s*"\{\{hero\.flows\}\}"/.test(wxml);
  if (usesPct && loops) ok('F6', 'wxml 用 hero.flows 循环且条宽绑定 item.pct（数据真被渲染）');
  else no('F6', 'wxml 未同时满足「循环 hero.flows」+「width 绑 item.pct」⇒ 数据白写，条不会动');
}

// F7：wxss 有填充规则
let wxss = '';
try { wxss = fs.readFileSync(P_WXSS, 'utf8'); } catch (e) { no('F7', '读不到 showcase/index.wxss'); }
if (wxss) {
  const hasFill = /\.sc-flow-fill\s*\{[^}]*background/.test(wxss);
  if (hasFill) ok('F7', '.sc-flow-fill 有背景色（条不是空槽）');
  else no('F7', '.sc-flow-fill 缺背景色 ⇒ 漏斗只剩浅底轨道，看不出占比');
}

// ---------- 双副本一致性（本仓铁律：两份 terms.js 必须逐字一致）----------
try {
  const a = fs.readFileSync(P_TERMS, 'utf8');
  const b = fs.readFileSync(P_TERMS_SPEC, 'utf8');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  if (norm(a) === norm(b)) ok('K11', 'i18n 双副本一致（miniprogram / specs 同步）');
  else no('K11', '两份 terms.js 内容不一致 ⇒ 改了一份漏了一份');
} catch (e) {
  no('K11', '双副本比对失败：' + e.message);
}

// ---------- FV 反恒真：判据必须能判红假数据 ----------
(function () {
  const good = hero && Array.isArray(hero.flows) ? hero.flows : null;
  if (!good) { no('FV0', '无基准数据，反恒真样本无法构造'); return; }

  // V1：pct 改错（40 → 50）⇒ F2/F3 必须报
  const v1 = good.map((f) => Object.assign({}, f));
  v1[1].pct = String(parseFloat(v1[1].pct) + 10);
  if (auditFlows(v1).some((e) => e.indexOf('pct') >= 0)) ok('FV1', 'pct 改错 10 个点会被判红（条长失真拦得住）');
  else no('FV1', 'pct 改错竟通过 ⇒ F2 恒真，守卫是摆设');

  // V2：金额改错（食材 3.2 → 4.2）⇒ F3 必须报不自洽
  const v2 = good.map((f) => Object.assign({}, f));
  v2[1].val = v2[1].val.replace('3.2', '4.2');
  if (auditFlows(v2).some((e) => e.indexOf('不自洽') >= 0)) ok('FV2', '金额改错会被判红（加减不平拦得住）');
  else no('FV2', '金额改错竟通过 ⇒ F3 恒真，守不住「8-3.2-1.2-2.2-0.6=0.8」');

  // V3：单位换成「元」⇒ F5 必须报
  const v3 = good.map((f) => Object.assign({}, f));
  v3[2].val = '12000 元';
  if (auditFlows(v3).some((e) => e.indexOf('万') >= 0)) ok('FV3', '单位换成「元」会被判红（防单位漂移后静默放行）');
  else no('FV3', '单位换成「元」竟通过 ⇒ 解析假设与文案脱钩');
})();

console.log('\n===== 漏斗守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
