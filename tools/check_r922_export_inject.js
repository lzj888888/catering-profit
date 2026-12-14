// tools/check_r922_export_inject.js —— R922 守卫：导出公式注入防护（CSV 拦 / xlsx 天然安全）
//
// 为什么要有这个守卫（功夫提出的风险，我方实测后**部分采纳**）：
//   功夫：「如果导出是 CSV 或 xlsx，写入时给这类单元格加前缀」。
//   实测（xlsx@0.18.5 真写回读）发现：
//     · SheetJS 把 `=1+1` 写成 **文本单元格 t='s'**，OOXML 类型显式声明 ⇒ **不会被当公式执行**
//       ⇒ 给 xlsx 加 `'` 只会让菜名前面多一个**可见撇号**（显示错），安全性零收益。
//     · CSV 是纯文本、无类型信息 ⇒ Excel/WPS 打开会把 `=...` 当公式执行 ⇒ **必须拦**。
//   ⇒ 只护 CSV。本守卫钉两件事：
//     ① CSV 通道对危险前缀必须加 `'`（且 `-19` 这类纯数字不误伤）
//     ② xlsx 通道的危险文本必须是**文本单元格**（t='s'），绝不能出现 f（公式）
//
// ⚠️ 本守卫需要真 xlsx 库。取不到时**不静默跳过** —— 报"无法验证"并判红，
//    否则依赖一丢，这条安全判据就悄悄失效了。
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FN = path.join(ROOT, 'cloudfunctions/exportData/index.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

console.log('============ R922 导出公式注入防护守卫 ============');

// ===== 载入云函数（wx-server-sdk 空桩，只为取纯函数）=====
const Module = require('module');
const orig = Module._load;
Module._load = function (req) {
  if (req === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => ({}), getWXContext: () => ({}) };
  return orig.apply(this, arguments);
};
let ex = null;
try { ex = require(FN); } catch (e) { ex = null; }
Module._load = orig;
check('A-① 云函数可载入（wx-server-sdk 空桩）', !!ex, ex ? 'ok' : '载入失败');
if (!ex) { console.log('\n===== R922 守卫结果：' + pass + ' 通过 / ' + (fail + 1) + ' 失败 ====='); process.exit(1); }

// ===== B. CSV 通道：危险前缀必须加 ' =====
console.log('\n===== B · CSV 通道（真风险，必须拦）=====');
const dangerous = ['=1+1', '+cmd|x', '@SUM(A1)', '=HYPERLINK("http://x")', '\t=1', '\r=1', '-1+1', '-1+2'];
const safeKeeps = ['-19', '-19.5', '红烧肉', '', '0', '宫保鸡丁'];

const csvEsc = ex.csvEscape;
check('B-① csvEscape 已导出（可直测）', typeof csvEsc === 'function');

if (typeof csvEsc === 'function') {
  const missed = dangerous.filter((s) => {
    const out = String(csvEsc(s));
    // 加前缀后可能被引号包起来（含 , " 换行时）⇒ 去掉外层引号再判首字符
    const inner = /^"/.test(out) ? out.slice(1, -1).replace(/""/g, '"') : out;
    return inner.charAt(0) !== "'";
  });
  check('B-② 🔴 危险前缀全部加了 \' 前缀（CSV 是纯文本，Excel 会执行）',
    missed.length === 0, missed.length ? '漏拦：' + JSON.stringify(missed) : dangerous.length + ' 例全拦');

  const hurt = safeKeeps.filter((s) => {
    const out = String(csvEsc(s));
    const inner = /^"/.test(out) ? out.slice(1, -1).replace(/""/g, '"') : out;
    return inner.charAt(0) === "'";
  });
  check('B-③ 反向腿：纯数字负数/正常菜名**不得**被加前缀（`-19` 是数不是公式）',
    hurt.length === 0, hurt.length ? '误伤：' + JSON.stringify(hurt) : safeKeeps.length + ' 例无误伤');
}

// ===== C. xlsx 通道：危险文本必须是文本单元格，绝不能是公式 =====
console.log('\n===== C · xlsx 通道（SheetJS 天然安全，钉住这个性质）=====');
let XLSX = null;
try { XLSX = require('xlsx'); } catch (e) {
  try { XLSX = require(path.join(ROOT, 'cloudfunctions/exportData/node_modules/xlsx')); } catch (e2) { XLSX = null; }
}
check('C-① 真 xlsx 库可取（取不到则不静默跳过 —— 否则安全判据悄悄失效）',
  !!XLSX, XLSX ? '已载入' : '⚠ 取不到 xlsx，无法验证 xlsx 通道（请 npm i xlsx 到 cloudfunctions/exportData）');

(async () => {
if (XLSX && typeof ex.xlsxSheetsBase64 === 'function') {
  // 🔴 R924：写入器已换成 exceljs 且**是 async** ⇒ 必须 await（不 await 拿到 Promise，
  //   base64 为 undefined ⇒ C-② 恒红）。这是"守卫自己没跟上实现"的典型，不是被测代码坏。
  const b64 = await ex.xlsxSheetsBase64([{
    name: 'T',
    header: ['菜名', '备注'],
    rows: [['=1+1', '=cmd|x'], ['@SUM(A1)', '-1+1'], ['-19', '红烧肉']],
  }]);
  check('C-② xlsx 生成成功（非空 base64）', typeof b64 === 'string' && b64.length > 100, (b64 || '').length + ' 字符');

  let sheet = null;
  try {
    const wb = XLSX.read(Buffer.from(b64, 'base64'), { type: 'buffer' });
    sheet = wb.Sheets[wb.SheetNames[0]];
  } catch (e) { sheet = null; }
  check('C-③ 生成件可被真 xlsx 读回', !!sheet);

  if (sheet) {
    const addrs = ['A2', 'B2', 'A3', 'B3'];
    const withFormula = addrs.filter((a) => { const c = sheet[a] || {}; return !!c.f; });
    check('C-④ 🔴 危险文本**没有**变成公式（xlsx 单元格类型显式，字符串不会被执行）',
      withFormula.length === 0,
      withFormula.length ? '出现公式：' + withFormula.map((a) => a + '=' + sheet[a].f).join(', ') : '四处均无 f');
    const notText = addrs.filter((a) => { const c = sheet[a] || {}; return c.t !== 's'; });
    check('C-⑤ 危险文本是**文本单元格** t=\'s\'（这是"不会被当公式"的机制保证）',
      notText.length === 0,
      notText.length ? '非文本：' + notText.map((a) => a + ':t=' + sheet[a].t).join(', ') : '四处均 t=s');
    // 反向腿：xlsx 里不得因防护而多出可见撇号（那会让菜名显示错）
    const apostrophe = addrs.filter((a) => { const c = sheet[a] || {}; return String(c.v == null ? '' : c.v).charAt(0) === "'"; });
    check('C-⑥ 反向腿：xlsx 值里**不得**多出可见撇号（加了就是显示错、且无安全收益）',
      apostrophe.length === 0,
      apostrophe.length ? '多出撇号：' + apostrophe.map((a) => a + '=' + sheet[a].v).join(', ') : '四处均无撇号');
    // 数字/纯数字负数不受影响
    const neg = sheet.A4 || {};
    check('C-⑦ 纯数字负数原样（`-19` 不被当公式、也不被加前缀）',
      String(neg.v) === '-19' && !neg.f, 'v=' + JSON.stringify(neg.v) + ' f=' + (neg.f || '无'));
  }
}

})().then(() => {
// ===== D. 单源：两条通道各只有一个收口点 =====
const src = fs.readFileSync(FN, 'utf8');
const body = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
check('D-① csvGuardCell 只有一个定义（单源，不各 scope 各写一份）',
  (body.match(/function csvGuardCell\s*\(/g) || []).length === 1,
  (body.match(/function csvGuardCell\s*\(/g) || []).length + ' 处');
check('D-② csvEscape 调用了 csvGuardCell（不是自己另写一套）',
  /function csvEscape[\s\S]{0,300}?csvGuardCell\s*\(/.test(body));

// ===== E. 自失效护栏 =====
check('E-① 扫描面非空（防扫空恒绿）', body.length > 5000, body.length + ' 字符');

console.log('\n===== R922 导出公式注入防护守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
}).catch((e) => { console.error('守卫异常：' + ((e && e.message) || e)); process.exit(1); });
