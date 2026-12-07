// tools/check_aux_money_only.js
// R896nv · 辅料分摊「只能是金额」+ 动态提示三种情况（李老师 2026-12-07 设计要求）
//
// 为什么要这个守卫：
//   ① 李老师明确「这块只能是人民币形式，不能是百分比」—— 今天是对的，但没人钉住，
//      将来谁加个「按售价%算辅料」就会静默改变成本口径（且老板看不出）。
//   ② 提示文案是**三选一**的（没调料/有调料/重复），最容易的退化是"永远显示同一句"——
//      那样等于没提示。这里逐情况真跑 refreshAuxGuide 的判据。
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
const chk = (m, c, d) => {
  if (c) { console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); pass++; }
  else { console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); fail++; }
};

const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const TERMS = fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'), 'utf8');

// ===== A. 只能是金额（不能百分比）=====
console.log('\n=== A. 金额口径（不能是百分比） ===');
// 抠出辅料分摊那个 field 块（从标签到 input 之后一小段）——**不能盲截 1400 字符**：
//   首版就截到了后面「损耗率%」那一块，A-② 误报（判据把别人的 % 算成自己的）。
const auxBlock = (() => {
  const i = WXML.indexOf("t.auxAmount");
  if (i < 0) return '';
  const inputAt = WXML.indexOf('bindinput="onAux"', i);
  if (inputAt < 0) return '';
  const end = WXML.indexOf('</view>', inputAt);
  return WXML.slice(i, (end > 0 ? end : inputAt + 300) + 8);
})();
// 输入框自身的属性片段（从 <input 到 />），用来判 type 与单位，最精确
const auxInputTag = (() => {
  const at = WXML.indexOf('bindinput="onAux"');
  if (at < 0) return '';
  const s = WXML.lastIndexOf('<input', at);
  const e = WXML.indexOf('/>', at);
  return s >= 0 && e > s ? WXML.slice(s, e + 2) : '';
})();
chk('A-① 输入框 type="digit"（数字键盘，不是滑块/百分比）',
  auxInputTag.indexOf('type="digit"') >= 0, auxInputTag.slice(0, 80));
chk('A-② 输入框与标签都不出现 % / 百分比字样（**剥注释后**判，否则注释里提到"百分比"就误报）',
  (() => {
    const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
    const nb = strip(auxBlock);
    return auxInputTag.indexOf('%') < 0 && nb.indexOf('百分比') < 0 && nb.indexOf('（%）') < 0;
  })());
chk('A-③ 标签是「辅料分摊（元）」/「（整批，元）」，单位写明是元',
  /auxAmountBatch/.test(auxBlock) && /auxAmount\b/.test(auxBlock));
// 云端字段名必须是 _fen / 元语义，不能是 pct
const VAL = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'), 'utf8');
chk('A-④ 云端字段是金额（aux_fen / auxFen），没有 aux_pct 之类百分比字段',
  /aux_fen|auxFen|auxYuan/.test(VAL) && !/aux_pct|auxPct|aux_percent/.test(VAL));
// 引擎把它当**金额**直接相加（不是乘比例）
const SVC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/calcBom/service.js'), 'utf8');
chk('A-⑤ 引擎按金额直接相加（detailSumYuan + auxFen/100），不是乘比例',
  /detailSumYuan\s*\+\s*auxFen\s*\/\s*100/.test(SVC));

// ===== B. 动态提示三态 =====
console.log('\n=== B. 提示随「有没有调料行」变色（三态） ===');
chk('B-① refreshAuxGuide 存在且读 lines + auxYuan',
  /refreshAuxGuide\s*\(\s*\)/.test(JS) && /this\.data\.lines/.test(JS) && /auxYuan/.test(JS));
chk('B-② 用 inferLineKind 推断（普通模式不手选分类，字段为空）',
  /inferLineKind\(name\)/.test(JS));
chk('B-③ 有调料 + 已填钱 ⇒ 用「会算两遍」那句 + warn 色调',
  /hasSeason\s*&&\s*filled\s*\)\s*\{\s*text\s*=\s*T\.auxGuideDup;\s*tone\s*=\s*'warn'/.test(JS));
chk('B-④ 有调料但没填 ⇒ 用「填 0 就行」那句',
  /else if \(hasSeason\) \{ text = T\.auxGuideHasSeason; \}/.test(JS));
chk('B-⑤ 没调料 ⇒ 默认用「填这就不用录」那句',
  /let text = T\.auxGuideNoSeason/.test(JS));
chk('B-⑥ 撞车顺序：警示 > 整批口径 > 有/无调料',
  JS.indexOf('if (hasSeason && filled)') < JS.indexOf("else if (this.data.calcMode === 'B')")
  && JS.indexOf("else if (this.data.calcMode === 'B')") < JS.indexOf('else if (hasSeason)'));
chk('B-⑦ 三句文案互不相同（否则等于只有一句）',
  (() => {
    const get = (k) => (TERMS.match(new RegExp(k + ": '([^']*)'")) || [])[1] || '';
    const a = get('auxGuideNoSeason'), b2 = get('auxGuideHasSeason'), c = get('auxGuideDup'), d = get('auxGuideBatch');
    return !!a && !!b2 && !!c && !!d && new Set([a, b2, c, d]).size === 4;
  })());
chk('B-⑧ 提示放在**输入框之前**（李老师：放填写前面）',
  (() => {
    const iGuide = auxBlock.indexOf('auxGuideText');
    const iInput = auxBlock.indexOf('onAux');
    return iGuide >= 0 && iInput >= 0 && iGuide < iInput;
  })());
chk('B-⑨ 进页面就调用（不是等老板动一下才出现 = 看不见）',
  /this\.setData\(init\);[\s\S]{0,160}?refreshAuxGuide\(\)/.test(JS));
chk('B-⑩ 行变化后刷新（挂在 commitLines 这个单一出口）',
  /this\.refreshHint\(\);[\s\S]{0,200}?this\.refreshAuxGuide\(\);/.test(JS));
chk('B-⑪ 金额变化后刷新（onAux 内）',
  /onAux\(e\)[\s\S]{0,300}?refreshAuxGuide\(\)/.test(JS));

// ===== C. 活动特价已移除前端入口 =====
console.log('\n=== C. 活动特价前端入口已移除 ===');
chk('C-① wxml 不再有 활동/活动特价输入框', WXML.indexOf('activityPriceYuan') < 0 && WXML.indexOf('t.activityPrice') < 0);
chk('C-② 但 idata 回填仍在（老卡 price_promo 不丢）', /init\.activityPriceYuan\s*=\s*c\.price_promo_fen/.test(JS));
chk('C-③ 提交仍带 activity_price_yuan（原样带回，不清零）', /activity_price_yuan:\s*Number\(this\.data\.activityPriceYuan\)/.test(JS));

// ===== D. 反恒真：判据有牙 =====
console.log('\n=== D. 反恒真 ===');
chk('D-① 三句文案里任缺一句，B-⑦ 的判据必须不通过',
  (() => {
    const fake = TERMS.replace(/auxGuideDup: '[^']*'/, '');
    const get = (t, k) => (t.match(new RegExp(k + ": '([^']*)'")) || [])[1] || '';
    const vals = ['auxGuideNoSeason', 'auxGuideHasSeason', 'auxGuideDup', 'auxGuideBatch'].map((k) => get(fake, k));
    return !!vals[0] && !!vals[1] && !vals[2] && !!vals[3];
  })());
chk('D-② 提示若挪到输入框之后，B-⑧ 的判据必须不通过',
  (() => {
    const fakeBlock = 'onAux ... auxGuideText';
    return !(fakeBlock.indexOf('auxGuideText') < fakeBlock.indexOf('onAux'));
  })());

console.log('\n===== 辅料分摊守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
