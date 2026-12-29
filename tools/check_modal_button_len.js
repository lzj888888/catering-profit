// tools/check_modal_button_len.js —— R145 · wx.showModal 按钮文案长度守卫
//
// ===== 为什么立这条（真机事故 2026-09-26，李老师反馈）=====
// 「新增菜品」点了弹不出付费墙，toast 出 `showmodal:fail confirm text length should …`。
// 真因：**微信 wx.showModal 的 confirmText / cancelText 最多 4 个字符**，
//   而 `TERMS.paywall.*.primary` / `TERMS.buttons.unlockPro` 是「开通真实利润」= 6 字，
//   弹窗**直接 fail**（paywall.js 的 fail 兜底把 errMsg toast 出来，所以用户看到的是一串英文）。
// 同一事故还波及**启动隐私弹窗**：`TERMS.exp.privacyAgree`「同意并继续」= 5 字 ⇒ 弹窗 fail，
//   且它的 fail 是**静默**的（直接按「不同意」resolve），比付费墙更难发现。
//
// 🔴 这类缺陷的形态是「**平台限制 + 文案单源**撞车」：
//    · 文案走 terms.js 单源（铁律），改文案的人不知道它会被塞进 showModal；
//    · 门禁此前 104 个套件**没有任何一条**管按钮长度 ⇒ 全绿也照样上线翻车。
//   ⇒ 形态类缺陷必须立用例表单源，否则同样的事故会以别的文案重现。
//
// ===== R159 增补 =====
//   paywall 触发面由「保存超限 / 导出」扩到 4 类（+ 套餐 `combo` / 外卖 `takeaway`）。
//   `ALIASES` 表同步；A-③/A-④ 改为**从 ALIASES 派生**（候选数、展开键都不再写死），
//   使"新加一类触发"只需改 ALIASES 一处，且新类型的按钮文案**自动纳入 4 字检查**。
//
// ===== R238 增补：页面局部别名 =====
//   `subpkg/biz/takeaway/index.js` 顶部有 `const TK = TERMS.ledger.takeaway;`，该页术语一律走 `TK.xxx`。
//   R238 首次在该页引入 `showModal` ⇒ `confirmText: TK.importGoReview` 落进扫描面而**解析不了**
//   ⇒ B-② 判红。⚠️ 那次判红**本身是对的**：解析不了 ⇒ 「≤4 字」红线失效 ⇒ 必须报出来。
//   处置＝**让解析器认识该别名**（`PAGE_ALIAS`，与 `TERMS.` 分支同族），
//   而非改业务代码把两处写成全路径去迎合守卫（那会破坏页面风格一致性，且下一个人还会踩）；
//   同时配 C-⑥ 防腐化押住源绑定（与 `def` / `buttons` 同款纪律）。
//
// ===== 判据 =====
// A. 解析器自带**钉死样本**（先证明解析器真的会解析，再看真实扫描结果）：
//    · 单键表达式解析出 1 条 1 个候选
//    · `||` 多候选表达式全部解析出来（含别名展开）
//    · 非按钮行不误抓
// B. 真实扫描 pages/ utils/ app.js 的 confirmText / cancelText，逐个候选解析成 TERMS 实际值
//    ⇒ 判 **字符长度 ≤ 4**（`Array.from(v).length`，中文按字不按字节）
// C. **反恒真**：
//    ① 影子用例：把「开通真实利润」（6 字）喂给同一判据 ⇒ **必须判红**（证明真有分辨力）
//    ② 合规样本「知道了」（3 字）⇒ **必须判绿**
//    ③ 别名表防腐化：押 `utils/paywall.js` 里 `const def = TERMS.paywall…` / `const buttons = TERMS.buttons`
//       仍在（写法变了 ⇒ 转红提醒更新别名表，而不是悄悄漏判）
//    ④ 防空跑：扫描到的按钮引用条数有下界（引用被删光 ⇒ 转红，而不是 0 条通过）
// D. 断言数下界（防后人删断言）。

const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const TERMS = (function () {
  const m = require(path.join(REPO, 'miniprogram/i18n/terms.js'));
  return m && m.TERMS ? m.TERMS : m;
})();

const LIMIT = 4;

// 局部别名 → TERMS 键路径（def = TERMS.paywall[type]；paywall 有几类触发就展开几类）
// 🔴 R159：paywall 触发面由 2 类扩到 4 类（+ combo / takeaway）⇒ 本表**必须同步**，
//    否则新类型的 primary/secondary 超长不会被判红 = 假绿（正是 R145 事故的再现路径）。
//    ⇒ 下方 A-③/A-④ 已改成**从本表派生**断言，以后加类型只改这一处。
const ALIASES = {
  'def.primary': ['paywall.saveLimit.primary', 'paywall.export.primary', 'paywall.combo.primary', 'paywall.takeaway.primary'],
  'def.secondary': ['paywall.saveLimit.secondary', 'paywall.export.secondary', 'paywall.combo.secondary', 'paywall.takeaway.secondary'],
  'buttons.cancel': ['buttons.cancel'],
  'buttons.gotIt': ['buttons.gotIt'],
  'buttons.thinkAgain': ['buttons.thinkAgain'],
  'buttons.unlockPro': ['buttons.unlockPro'],
};

// 🔴 R238：**页面局部别名** —— `subpkg/biz/takeaway/index.js` 顶部有 `const TK = TERMS.ledger.takeaway;`，
//   该页全部术语走 `TK.xxx`（页面既有风格）。R238 首次在该页引入 `showModal`
//   ⇒ `confirmText: TK.importGoReview` / `cancelText: TK.importGoLater` 落进本守卫扫描面，
//     而 `candidatesOf` 只认 `TERMS.` 前缀 ⇒ **B-② 判红**。
//   ⚠️ 那次判红**本身是对的**（fail-closed）：解析不了 ⇒ 「≤4 字」这条红线就失效了，
//     必须报出来，不能假装通过。但**处置方式**不是改业务代码去迎合守卫
//     （那会破坏该页"术语一律走 TK."的风格一致性，且下一个人还会踩），
//     而是**让解析器认识该别名** —— 本守卫上方注释即写着「写法变了 ⇒ 转红提醒更新别名表」。
//   ⚠️ 将来别的页面再用局部别名，**在此追加一行** + 同步加一条防腐化断言（见下方 C-⑥ 同款）。
const PAGE_ALIAS = [
  {
    prefix: 'TK.',
    to: 'ledger.takeaway.',
    file: 'subpkg/biz/takeaway/index.js',
    bind: /const\s+TK\s*=\s*TERMS\.ledger\.takeaway/,
  },
  // R1018：会员权益页 `const P = TERMS.card.plansPage`
  {
    prefix: 'P.',
    to: 'card.plansPage.',
    file: 'pages/plans/index.js',
    bind: /const\s+P\s*=\s*TERMS\.card\.plansPage/,
  },
];

let pass = 0, fail = 0;
const ok = (m) => { pass++; console.log('✅ ' + m); };
const no = (m) => { fail++; console.log('❌ ' + m); };
const check = (m, c) => (c ? ok(m) : no(m));

const len = (s) => Array.from(String(s == null ? '' : s)).length;
function getByPath(p) {
  let v = TERMS;
  for (const seg of p.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = v[seg];
  }
  return typeof v === 'string' ? v : undefined;
}

/* ===================== 解析器（纯函数，自带钉死样本） ===================== */
function parseButtons(src, tag) {
  const out = [];
  src.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/^[ \t]*(confirmText|cancelText)[ \t]*:[ \t]*(.+?),?[ \t]*$/);
    if (!m) return;
    out.push({ tag, line: i + 1, prop: m[1], expr: m[2].replace(/,[ \t]*$/, '') });
  });
  return out;
}

// 返回 { cands: [{kind:'terms'|'lit', key|value}], unknown: [片段] }
function candidatesOf(expr) {
  const cands = [], unknown = [];
  // R1018：三元按钮文案（`isDelete ? TERMS.a : TERMS.b`）两条分支都要纳入 ≤4 字检查，
  //   否则条件表达式落进 unknown 就等于把该调用点的长度红线整段放行（fail-open）。
  const src = String(expr);
  const tern = src.match(/^[^?]+\?\s*(.+?)\s*:\s*(.+)$/);
  const expanded = tern ? (tern[1] + ' || ' + tern[2]) : src;
  for (const rawPart of expanded.split('||')) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part.indexOf('TERMS.') === 0) {
      cands.push({ kind: 'terms', key: part.slice('TERMS.'.length) });
    } else if (PAGE_ALIAS.some((a) => part.indexOf(a.prefix) === 0)) {
      // R238：页面局部别名（`TK.xxx` ⇒ `ledger.takeaway.xxx`）—— 与 TERMS. 分支同族
      const a = PAGE_ALIAS.find((x) => part.indexOf(x.prefix) === 0);
      cands.push({ kind: 'terms', key: a.to + part.slice(a.prefix.length) });
    } else if (ALIASES[part]) {
      for (const k of ALIASES[part]) cands.push({ kind: 'terms', key: k });
    } else if (/^'[^']*'$/.test(part) || /^"[^"]*"$/.test(part)) {
      cands.push({ kind: 'lit', value: part.slice(1, -1) });
    } else {
      unknown.push(part);
    }
  }
  return { cands, unknown };
}

// 判据：一组候选是否全部合规（影子用例也走它 ⇒ 正负互证用的是同一段逻辑）
function judge(cands) {
  const bad = [];
  for (const c of cands) {
    const v = c.kind === 'lit' ? c.value : getByPath(c.key);
    if (v === undefined) { bad.push((c.kind === 'lit' ? c.value : c.key) + '（键不存在）'); continue; }
    if (len(v) > LIMIT) bad.push(c.key || c.value ? (c.kind === 'lit' ? "'" + v + "'" : c.key) + '=' + v + '(' + len(v) + '字)' : '');
  }
  return bad;
}

console.log('===== A. 解析器钉死样本（先证明解析器有效）=====');
const s1 = parseButtons("    confirmText: TERMS.buttons.gotIt,", 'sample1');
check('A-① 单键表达式解析出 1 条', s1.length === 1);
check('A-② 单键候选数 = 1 且键名正确', s1.length === 1 && candidatesOf(s1[0].expr).cands.length === 1
  && candidatesOf(s1[0].expr).cands[0].key === 'buttons.gotIt');

const s2 = parseButtons("    confirmText: TERMS.paywall.ctaShort || def.primary,", 'sample2');
const c2 = s2.length === 1 ? candidatesOf(s2[0].expr) : { cands: [], unknown: [] };
// ⚠️ R159：候选数与展开键**从 ALIASES 派生**（不写死 3 / 两个键）——
//   写死的话，每加一类 paywall 触发这条就会转红，逼后人"改断言迎合代码"（反向伤害）。
const wantP = ALIASES['def.primary'];
check('A-③ `||` 表达式候选数 = 1 + ALIASES[def.primary] 长度（= ' + (1 + wantP.length) + '）',
  c2.cands.length === 1 + wantP.length, `实际 ${c2.cands.length}`);
check('A-④ 别名 def.primary 被逐个展开为 ' + wantP.length + ' 个键',
  wantP.every((k) => c2.cands.filter((c) => c.key === k).length === 1));

const s3 = parseButtons("    title: TERMS.exp.privacyTitle,\n    content: TERMS.exp.privacyDesc,", 'sample3');
check('A-⑤ 非按钮行不误抓', s3.length === 0);

/* ===================== B. 真实扫描 ===================== */
console.log('\n===== B. 真实扫描（pages/ utils/ app.js）=====');
const SKIP = new Set(['node_modules', 'review', 'cloudfunctions', 'tools', '.git', 'miniprogram', 'specs', 'admin-h5']);
function walk(dir, out) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p, out); }
    else if (/\.js$/.test(e.name)) out.push(p);
  }
  return out;
}
let targets = [];
for (const d of ['pages', 'utils']) targets = targets.concat(walk(path.join(REPO, d), []));
const appJs = path.join(REPO, 'app.js');
if (fs.existsSync(appJs)) targets.push(appJs);

let refs = [], unknownAll = [];
for (const f of targets) {
  const src = fs.readFileSync(f, 'utf8');
  for (const r of parseButtons(src, path.relative(REPO, f))) {
    const c = candidatesOf(r.expr);
    refs.push(Object.assign({}, r, { cands: c.cands }));
    if (c.unknown.length) unknownAll.push(r.tag + ':' + r.line + ' ' + r.prop + ' → ' + c.unknown.join(' | '));
  }
}
console.log('   扫描文件 ' + targets.length + ' 个，命中按钮引用 ' + refs.length + ' 条，候选 ' +
  refs.reduce((n, r) => n + r.cands.length, 0) + ' 个');
refs.forEach((r) => console.log('   · ' + r.tag + ':' + r.line + ' ' + r.prop + ' = ' + r.expr));

check('B-① 按钮引用条数下界 ≥ 6（防引用被删光导致空跑）', refs.length >= 6);
check('B-② 所有按钮表达式均可解析（无无法识别的片段）', unknownAll.length === 0);
if (unknownAll.length) unknownAll.forEach((u) => console.log('    ↳ 无法解析：' + u));

let badRefs = 0;
for (const r of refs) {
  const bad = judge(r.cands);
  if (bad.length) {
    badRefs++;
    no('B 超长：' + r.tag + ':' + r.line + ' ' + r.prop + ' → ' + bad.join('、') + '（上限 ' + LIMIT + ' 字）');
  }
}
check('B-③ 全部按钮文案 ≤ ' + LIMIT + ' 字（实际检查 ' + refs.length + ' 条引用）', badRefs === 0);

/* ===================== C. 反恒真 ===================== */
console.log('\n===== C. 反恒真（同一判据的正负互证）=====');
const longCands = [{ kind: 'lit', value: '开通真实利润' }, { kind: 'lit', value: '同意并继续' }];
const shortCands = [{ kind: 'lit', value: '知道了' }, { kind: 'lit', value: '去开通' }];
check('C-① 影子：6 字 / 5 字文案必须判红（证明有分辨力）', judge(longCands).length === 2);
check('C-② 影子：3 字 / 3 字文案必须判绿', judge(shortCands).length === 0);
check('C-③ 影子：真实超长键 paywall.saveLimit.primary 若回到 6 字会被判红（用同长度字面量代理）',
  judge([{ kind: 'lit', value: '开通真实利益' }]).length === 1);

const pw = path.join(REPO, 'utils/paywall.js');
const pwSrc = fs.existsSync(pw) ? fs.readFileSync(pw, 'utf8') : '';
check('C-④ 别名表防腐化：paywall.js 内 def 仍来自 TERMS.paywall', /const\s+def\s*=\s*TERMS\.paywall/.test(pwSrc));
check('C-⑤ 别名表防腐化：paywall.js 内 buttons 仍来自 TERMS.buttons', /const\s+buttons\s*=\s*TERMS\.buttons/.test(pwSrc));
// R238：**页面局部别名**防腐化 —— 押各页的别名仍绑定在预期 TERMS 路径上。
//   绑定一旦被改（例如 `TK` 改成指向别的组），本守卫对 `TK.*` 的展开就全错
//   ⇒ 必须转红提醒，而不是悄悄漏判。⚠️ 逐条遍历 `PAGE_ALIAS`，将来加别名**不必再改这里**
//   （与 A-③/A-④「从表派生」同一手法）⇒ 断言数 = 1 + PAGE_ALIAS.length。
PAGE_ALIAS.forEach((a, i) => {
  const p = path.join(REPO, a.file);
  const src = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  check('C-⑥-' + i + ' 别名表防腐化：' + a.file + ' 内 ' + a.prefix.slice(0, -1)
    + ' 仍来自 TERMS.' + a.to.replace(/\.$/, ''), a.bind.test(src));
});

/* ===================== D. 断言数下界 ===================== */
console.log('\n===== D. 断言数下界（防后人删断言）=====');
// ⚠️ 文案里不能出现「N 通过 / M 失败」字样：check_suite_assert_counts.js 抓的是
//    stdout 里**第一个**该模式（作为套件通过数口径），这里的中间态会被误当成总口径。
check('D-① 断言数 ≥ 12（累计 ✅ ' + pass + ' 条 / ❌ ' + fail + ' 条）', pass >= 12);

// 标准总结行（套件通过数口径的唯一来源，必须带「N 通过 / M 失败」）
console.log('\n==== R145 showModal 按钮文案长度守卫：' + pass + ' 通过 / ' + fail + ' 失败 ====');
console.log((fail === 0
  ? '✅ R145 通过：' + pass + ' 条断言全绿，' + refs.length + ' 条按钮引用文案均 ≤ ' + LIMIT + ' 字'
  : '❌ R145 失败：' + fail + ' 条'));
process.exit(fail === 0 ? 0 : 1);
