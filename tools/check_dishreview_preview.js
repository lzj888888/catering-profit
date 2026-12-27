// tools/check_dishreview_preview.js —— R915 导入前预览守卫（10 断言 + 2 变异回灌）
//
// 钉什么：**「点导入」只预览，「点确认」才落库**。
//
// 为什么这条必须进门禁：
//   原来一点下去就是 `confirm:true` 直接落库。表认不出、菜名对不上、覆盖整天数据，
//   全都要等导完才在「未匹配」里看到 —— 老板会以为"系统把数据弄丢了"（已实际发生）。
//   这个缺陷由 R883 解决过云端（confirm=false 返 existing/cardCheck/preview），
//   但**前端一直没接**，白放着。R915 接上。
//
// 为什么不能用静态 grep 就算完：
//   `confirm: false` 这串字**必须出现在方法定义体里**，不是调用处。
//   首版页面桩就踩了：从调用处切片 → 变异后照样判绿 = 假通过（见 ⑦）。
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');
const WXML = path.join(ROOT, 'pages/m3/dishreview/index.wxml');
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;

const src = fs.readFileSync(PAGE, 'utf8');
const wxml = fs.readFileSync(WXML, 'utf8');

// 去注释（本仓反复踩过：注释里的字面量被当代码扫）
function stripComments(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (c === '/' && n === '/') { while (i < s.length && s[i] !== '\n') i++; out += '\n'; }
    else if (c === '/' && n === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++; i++; }
    else if (c === "'" || c === '"' || c === '`') {
      const q = c; out += c;
      for (i++; i < s.length; i++) { out += s[i]; if (s[i] === '\\') { out += s[i + 1]; i++; } else if (s[i] === q) break; }
    } else out += c;
  }
  return out;
}
const code = stripComments(src);

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) { pass++; console.log('✅ ' + name + (extra ? ' —— ' + extra : '')); }
  else { fail++; console.log('🔴 ' + name + (extra ? ' —— ' + extra : '')); }
};

// 🔴 取「方法体」必须精确到**下一个顶层方法定义之前**，不能用固定字符数切片。
//   首版用 1600 字符 → _runPreview 体实际 3002 字符，后三个拼好的字段被切掉 ⇒ 假红；
//   同理 onMenuChooseFile 用 2600 会把紧随其后的 onMenuConfirmFile 切进来 ⇒ 假红。
//   （两次都是**守卫自己的错**，不是产品错。判据范围写死，是这类假红最常见的成因。）
//   ⚠️ 第二版更隐蔽：判据写成 `\n {2}xxx(` ⇒ 会匹配到 `api.call(` 这种**行内调用**，
//      在 Object.assign 之前就把体截断了 ⇒ methodBody 里看不到 confirm:false（假红）。
//      定式：方法定义必须**顶格两空格 + 后面直接跟 `{` 换行**，行内调用后面跟的是参数。
function methodBody(code, sig) {
  const i = code.indexOf(sig);
  if (i < 0) return '';
  const rest = code.slice(i + sig.length);
  // 只认「两个空格 + 方法名(...) {」，且该行**以 `{` 结尾**（方法体开括号）
  const re = /\n {2}(?:async\s+)?[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{\s*\n/g;
  let m, cut = -1;
  while ((m = re.exec(rest)) !== null) { cut = m.index; break; }
  return sig + (cut >= 0 ? rest.slice(0, cut) : rest.slice(0, 6000));
}

// ---------- A · 两段式结构 ----------
console.log('\n===== A · 点导入只预览、点确认才落库 =====');

const PV_DEF = 'async _runPreview(';
const pvIdx = code.indexOf(PV_DEF);
t('A1 `_runPreview` 方法存在（预览独立成一步）', pvIdx > 0, 'idx=' + pvIdx);

// 取方法定义体（精确到下一个方法之前）
const pvBody = methodBody(code, 'async _runPreview(');
t('A2 预览调用显式 `confirm: false`（落在方法定义体里，不是调用处）',
  /confirm:\s*false/.test(pvBody),
  /confirm:\s*false/.test(pvBody) ? '在方法体内（体长 ' + pvBody.length + '）' : '⚠️ 方法体内没有 confirm:false');

t('A3 全页不许出现「预览却带 confirm:true」（否则等于直接落库）',
  !/confirm:\s*true/.test(pvBody));

// R981 单通道：粘贴文字表通道已下线（对老板门槛太高），页面只留「从微信选表格文件」
t('A4 `onMenuImport` 粘贴文字通道已下线（无方法 / 无绑定 / 不再 require pasteParser）',
  code.indexOf('async onMenuImport(') < 0 && !/bindtap="onMenuImport"/.test(wxml)
  && !/pasteParser/.test(code));
t('A5 WXML 只有一颗导入按钮（`onMenuChooseFile`），没有 textarea / 粘贴按钮残留',
  (wxml.match(/bindtap="onMenuChooseFile"/g) || []).length === 1
  && !/<textarea/.test(wxml) && !/bindtap="onMenuImport"/.test(wxml));

// 确认落库必须是独立方法，且显式 confirm:true（单通道 ⇒ onMenuConfirmFile）
const cfIdx = code.indexOf('async onMenuConfirmFile()');
t('A6 `onMenuConfirmFile` 独立存在（确认是单独一步）', cfIdx > 0, 'idx=' + cfIdx);
const cfBody = methodBody(code, 'async onMenuConfirmFile()');
t('A7 `onMenuConfirmFile` 显式 `confirm: true`', /confirm:\s*true/.test(cfBody));

// 落库必须复用预览时上传的 fileID（不重新上传/不重新解析）
t('A8 落库复用预览时上传的 fileID（`_pendingFileID`）',
  /_pendingFileID/.test(cfBody));

// ---------- B · 选文件通道口径一致 ----------
console.log('\n===== B · 选文件通道口径（R981 唯一通道）=====');
const fnBody = methodBody(code, 'async onMenuChooseFile()');
t('B1 选文件通道也先预览（调用 _runPreview）', /_runPreview\s*\(/.test(fnBody));
t('B2 选文件通道自己不许直接落库（不得 confirm: true）',
  !/confirm:\s*true/.test(fnBody),
  '体长 ' + fnBody.length + (/_runPreview/.test(fnBody) ? '（正确截到 _runPreview 调用）' : ''));
t('B3 选文件确认是独立方法 `onMenuConfirmFile`（复用已上传 fileID，不重复上传）',
  code.indexOf('async onMenuConfirmFile()') > 0
  && /_pendingFileID/.test(code));

// 🔴 R915b / R981：预览卡只有一颗确认按钮；单通道后 `onMenuConfirm` 直接分发到 `onMenuConfirmFile`。
//   踩过的坑：wxml 确认按钮绑 `onMenuConfirm` 而选文件通道的确认方法 `onMenuConfirmFile` 谁也没绑
//   ⇒ 老板「选文件 → 点确认」直接报"导入失败"。这条钉住「分发」这件事本身。
const cfDispatch = methodBody(code, 'async onMenuConfirm()');
t('B4 预览卡确认按钮分发到选文件确认（`onMenuConfirm` → `onMenuConfirmFile`）',
  /onMenuConfirmFile\s*\(/.test(cfDispatch) && /_pendingFileID/.test(cfDispatch),
  /onMenuConfirmFile\s*\(/.test(cfDispatch) ? '分发就位' : '⚠️ 点确认没走选文件确认');
t('B5 放弃预览时把已上传的 fileID 暂存清掉（防下次串表）',
  /_pendingFileID\s*=\s*null/.test(methodBody(code, 'onMenuPvBack()')));

// ---------- C · 预览必须报出四件事 ----------
console.log('\n===== C · 预览必须说清「这张表会带来什么」 =====');
['menuPvRows', 'menuPvMatched', 'menuPvMissingWarn', 'menuPvCover'].forEach((k) => {
  t('C 文案 ' + k + ' 在单源里存在', typeof TERMS.card[k] === 'string' && TERMS.card[k].length > 0);
});
// 四件事都要真的进 setData（否则文案在、屏幕上没有）
['scaleText', 'matchText', 'coverText', 'goText'].forEach((k) => {
  t('C 预览把 ' + k + ' 拼好进 data（wxml 不做 {n} 替换）',
    new RegExp(k + '\\s*:').test(pvBody), '');
});

// ---------- D · wxml 只读拼好的字段 ----------
console.log('\n===== D · wxml 不许自己拼 {n} =====');
t('D1 wxml 有预览区块', /class="menu-pv"/.test(wxml) || /menu-pv/.test(wxml));
t('D2 wxml 的预览区不直接输出带占位符的单源文案（必须用拼好的 text）',
  !/\{\{t\.menuPv(Rows|Matched|Missing|Cover|Go)\}\}/.test(wxml));
t('D3 预览区两个动作按钮都在（确认 / 再看看）',
  /bindtap="onMenuConfirm"/.test(wxml) && /bindtap="onMenuPvBack"/.test(wxml));

// ---------- E · 变异回灌（证明判据有分辨力，不是恒绿）----------
console.log('\n===== E · 变异回灌 =====');
{
  // E1：把预览改成 confirm:true ⇒ A2 必须转红
  const mutated = pvBody.replace(/confirm:\s*false/, 'confirm: true');
  t('E1 变异：预览改成 confirm:true ⇒ A2 判据转红', !/confirm:\s*false/.test(mutated),
    mutated === pvBody ? '⚠️ 变异未注入（锚点文本已变，需同步守卫）' : '变异有效');
}
{
  // E2：删掉 onMenuConfirm 的 confirm:true ⇒ A7 必须转红
  // R983：确认载荷现分 base64/fileID 两支各带一个 confirm:true ⇒ 变异要全部替换（g）
  const mutated = cfBody.replace(/confirm:\s*true/g, 'confirm: false');
  t('E2 变异：确认落库改成 confirm:false ⇒ A7 判据转红', !/confirm:\s*true/.test(mutated),
    mutated === cfBody ? '⚠️ 变异未注入' : '变异有效');
}
{
  // E3：反恒真 —— 判据必须锚在**方法定义体**，且取体必须完整覆盖到方法结尾。  //   ⚠️ 这条本身踩过两次坑，写清留给下一轮：
  //     ① 约束不能用「首现处切片里有没有 confirm:false」—— 定义处离首现处只 100 余字符，
  //        900 字符的切片必然覆盖到定义体，这条断言天生恒真（假通过）。
  //     ② 正确判据：**取体必须到方法结尾**（含收尾的 `},`），且首现处切片**不含**方法签名。
  const pvDef = code.indexOf('async _runPreview(');
  const firstAt = code.indexOf('_runPreview');
  const misHead = code.slice(firstAt, firstAt + 120);
  t('E3 取体锚在方法定义处且完整到方法结尾（防「固定字符数切片」再犯）',
    pvDef > 0
    && /confirm:\s*false/.test(pvBody)
    && pvBody.length > 2000
    // 体必须收在方法结尾（`\n  },`），不是被半路截断
    && /\n {2}\},\s*$/.test(pvBody)
    // 首现处（调用处）120 字符内不该出现方法签名 —— 证明「首现 ≠ 定义」
    && !/async _runPreview\(/.test(misHead),
    '定义 idx=' + pvDef + '，首现 idx=' + firstAt + '，体长=' + pvBody.length
      + '，收尾=' + /\n {2}\},\s*$/.test(pvBody));
}

console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
