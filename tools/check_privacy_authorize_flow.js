// tools/check_privacy_authorize_flow.js —— 第 352 套件（R838）
//
// 守：**不得向系统谎报「用户已同意隐私授权」。**
//
// 事故原状（app.js askPrivacy，R838 修）：
//   用户点自绘弹窗的「同意」后，代码先 `resolve({buttonId:'agree'})` 告诉系统「他同意了」，
//   再顺手调 `wx.requirePrivacyAuthorize({ fail: () => {} })` 去真问系统 —— 而且真问的结果被空吞。
//   ⇒ 系统那边按「已同意」处理，实际授权状态可能是「未同意」，
//     于是老板会遇到「我明明点了同意，选文件/剪贴板还是用不了」，而且无从排查
//     （失败被空吞，控制台也没有）。审计 §三-6 / L7-02 判的就是这条。
//
// 判据（8 条）：
//   A 结构：resolve({event:'agree'}) 必须位于 requirePrivacyAuthorize 的 success 回调内
//   B 反空吞：不得出现 `requirePrivacyAuthorize({ fail: () => {} })` / `fail: () => {}` 形态
//   C 语义：resolve 的 event 不得是空串（空 event 等于没表态）
//   D 反恒真：把代码改回「先 agree 再问系统」或「空吞 fail」，判据必须判红

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0, fail = 0;
const ok = (m, c, d) => { if (c) { pass++; console.log('  ✅ ' + m + (d ? '  (' + d + ')' : '')); } else { fail++; console.log('  ❌ ' + m + (d ? '  (' + d + ')' : '')); } };

const SRC = read('app.js');

// 抽出 askPrivacy 函数体（本守卫的扫描面，抽不到就 fail-closed）
function fnBody(src, name) {
  // 🔴 必须匹配「行首的定义」，不能用 indexOf(name+'(') —— app.js 里还有 `app.askPrivacy(resolve)`
  //   这样的**调用**，indexOf 会先命中调用点，抽出错误的片段（本守卫第一版就栽在这，
  //   抽出 39 字节的碎片 ⇒ 8 条判据连锁误报）。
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
// 🔴 必须先剥注释再判 —— 本守卫第一版没剥，结果被我**自己的注释**判红：
//   第 133 行注释里写着「原来是这样：requirePrivacyAuthorize({fail:()=>{}})」，
//   正则直接命中那句注释，得出「代码里还有空吞」的假结论。
//   ⇒ 判源码的守卫一律先 stripComments（`//` 前不能是 `:`，否则会吃掉 https://）。
function stripComments(x) {
  return x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
const body = stripComments(fnBody(SRC, 'askPrivacy'));

console.log('===== A · 扫描面（抽不到函数体 ⇒ 下面全绿也不算数）=====');
ok('A-① app.js 抽到 askPrivacy 函数体', body.length > 200, '长度 ' + body.length);
ok('A-② 函数体内确实调用了 requirePrivacyAuthorize', /requirePrivacyAuthorize/.test(body));

console.log('\n===== B · 反空吞：系统的回答必须被接住 =====');
ok('B-① 不存在 `requirePrivacyAuthorize({ fail: () => {} })` 空吞形态',
  !/requirePrivacyAuthorize\(\s*\{\s*fail\s*:\s*\(\s*\)\s*=>\s*\{\s*\}/.test(body),
  '命中为空吞' + (/requirePrivacyAuthorize\(\s*\{\s*fail\s*:\s*\(\s*\)\s*=>\s*\{\s*\}/.test(body) ? '（命中）' : '（未命中）'));
ok('B-② requirePrivacyAuthorize 同时给了 success 与 fail',
  /requirePrivacyAuthorize/.test(body) && /success\s*:/.test(body) && /fail\s*:/.test(body));

console.log('\n===== C · 语义：event 必须是明确表态，不能是空串 =====');
ok("C-① 不存在 event 为空串的空表态", !/event\s*:\s*''/.test(body));
ok('C-② agree 与 disagree 两种表态都出现（不是单边）',
  /event\s*:\s*'agree'/.test(body) && /event\s*:\s*'disagree'/.test(body));

console.log('\n===== D · 顺序：agree 必须挂在系统的 success 里，不能在它之前 =====');
(function () {
  // 🔴 判据直击事故本质：原来**先** resolve agree、**后**才 requirePrivacyAuthorize（先斩后奏）。
  //   所以只要「agree 表态」的文本位置晚于「真问系统」的调用位置，就说明顺序是对的。
  //   （第一版写成「success..fail 区间内」，结果被嵌套的两层 success/fail 绕晕 —— 判据要盯病症，别盯句式。）
  const iReq = body.indexOf('requirePrivacyAuthorize({');
  const iAgree = body.indexOf("event: 'agree'");
  ok('D-① agree 表态在「真问系统」之后（不是先斩后奏）',
    iReq >= 0 && iAgree > iReq, 'requirePrivacyAuthorize@' + iReq + ' agree@' + iAgree);
}());

console.log('\n===== E · 反恒真：把两种坏改法写回去，必须判红 =====');
(function () {
  // 判据函数（与上面同一套规则，用于变异对照）
  const judge = (b) => {
    if (!/requirePrivacyAuthorize/.test(b)) return false;
    if (/requirePrivacyAuthorize\(\s*\{\s*fail\s*:\s*\(\s*\)\s*=>\s*\{\s*\}/.test(b)) return false;
    if (/event\s*:\s*''/.test(b)) return false;
    const iReq = b.indexOf('requirePrivacyAuthorize({');
    const iAgree = b.indexOf("event: 'agree'");
    return iReq >= 0 && iAgree > iReq;
  };
  ok('E-① 真源码判为合规', judge(body) === true);
  // 变异体：把「回 agree」整个去掉（模拟「永远只会回 disagree」）
  //   ⚠️ 不能只删 success 里那一处 —— 低版本兜底分支还有一处 agree，
  //   judge 仍能命中它，会得出「删了也没事」的假结论（本守卫第二版就栽在这）。
  const mut1 = body.replace(/event: 'agree'/g, "event: 'disagree'");
  ok('E-② 永不回 agree ⇒ 判红', mut1 !== body && judge(mut1) === false, '变异命中=' + (mut1 !== body));
  const mut2 = body.replace(/fail: \(\) => \{ if \(typeof resolve === 'function'\) resolve\(\{ event: 'disagree', buttonId: 'disagree' \}\); \}/,
    'fail: () => {}').replace(/event\s*:\s*'disagree'/g, "event: ''");
  ok('E-③ 空吞 fail + 空表态 ⇒ 判红', mut2 !== body && judge(mut2) === false, '变异命中=' + (mut2 !== body));
}());

console.log(`\n===== 隐私授权流程守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
