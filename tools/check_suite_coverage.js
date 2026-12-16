#!/usr/bin/env node
// tools/check_suite_coverage.js —— SUITES 覆盖守卫（「判据存在 ≠ 判据被自动执行」的机械兜底）
//
// 为什么需要这一层（2026-09-20 round60）：
//   本仓已两次栽在同一个坑上，且两次都是**靠人肉扫描才发现的**：
//     ① round53：`tools/verify_docx.py` 是《改计数后必跑》的权威判据（docx 是二进制，A–L 与各 check_*.js
//        都扫不到），却**从未登记进 SUITES** ⇒ 「门禁 66/66 全绿」这句话并不包含 docx 校验。
//     ② round55：`TERMS.forbidden` 13 条禁用词全仓零守卫引用（已由 round56 的 check_terms_forbidden.js 补挂）。
//   两次的共同根因 = **新写的判据脚本忘了挂进 verify_all.js 的 SUITES，而没有任何东西会报警**。
//   与 R86「索引已建 ≠ 生效」同族：**判据存在 ≠ 判据被自动执行**。
//   ⇒ 只补挂那两个具体判据只是止血；本文件把「覆盖率」本身变成被机器校验的对象，
//     从此**第三次同类疏漏会在门禁里当场转红**，不再依赖某轮巡检恰好扫到。
//
// 设计要点：
//   1) 扫描面 A = 生产判据脚本（tools/ 与 specs/dev-specs/prototype/ 的 check_/verify_/selftest_/test_*、
//      云函数自带 selftest.js、common/__tests__/）。**每条都必须被 SUITES 引用**。
//   2) 引用判定 = 直接（出现在 SUITES 块）**或** 间接（被任一 SUITES 脚本的源码按其**相对路径**引用）。
//      之所以要"间接"：`tools/verify_docx.py` 是 .py，runner 只能跑 node ⇒ 由 `check_docx_derive.js`
//      薄包装调用；只算直接引用会把它误判为漏网。⚠️ 间接匹配**只用相对路径、不用 basename** ——
//      40 个云函数都叫 `selftest.js`，按 basename 匹配会互相"覆盖"，守卫当场失明。
//   3) 扫描面 B = `review/evidence/**` 里的判据类脚本。这些是**取证件、不是生产判据** ⇒ 走 EXEMPT 白名单，
//      但**白名单是枚举式**：面 B 里出现未登记的条目即判红（防止"把判据悄悄放进证据目录"绕开面 A）。
//      豁免条目带 by/date/reason；**双向防腐**：白名单里的僵尸条目（文件已不在面 B）同样判红。
//   4) **fail-closed**：git 列表拿不到 / SUITES 块解析不出 / 面 A 为空 ⇒ 一律判红，绝不静默跳过
//      （静默跳过 = 把缺口换个地方继续藏着，正是本守卫要对付的病）。
//   5) 前提守卫（见 §0.3⑦：排除项必须连它的前提一起守）：面 B 得以豁免的前提是「证据脚本不是生产判据」
//      ⇒ 用 S7 断言守这条前提：**面 B 的脚本一律不得被 SUITES 引用**，一旦被引用就说明它其实
//      是生产判据（该移出证据目录或改走面 A），而不是继续豁免。
//
// 运行：node tools/check_suite_coverage.js   （由 verify_all.js 的 [suite-coverage] 套件调用）

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RUNNER = 'verify_all.js';

// 🔴 R723（R721 台账 R1-1）：间接引用判据原来把 SUITES 脚本源码**原样拼接**做
//   `includes(f)`，注释里随手写一句 `// 运行：node tools/check_x.js` 就能把没挂
//   SUITES 的判据算成「已间接引用」⇒ S5「零漏网」假绿。
//   R724l（台账 R1-3）：剥注释与 SUITES 块解析**抽到 tools/_lib/strip_js_comments.js 单源**，
//   本文件与 check_bill_import_gate.js 共用 —— 原先「一个严格、一个全文正则」的一松一紧，
//   等于给「是否挂 SUITES」留了后门。改口径只改那一处；S9 断言守「不许再内嵌第二份」。
const { stripJsComments, suitesBlock: sharedSuitesBlock } = require('./_lib/strip_js_comments.js');

// 面 A：生产判据脚本（命名前缀 = 判据身份；放错目录/改错名字都会被这条抓出来）
// ⚠️ `key` 是**固定身份**，`dir` 是可变路径：工作树下界只按 key 取，
//   否则把 dir 改错时「键跟着改」⇒ 下界查不到 ⇒ 断言恒真（round86 M-C 实证，与 round61「锚点随定义漂移」同族）。
const FACE_A_DIRS = [
  { key: 'tools',     dir: 'tools',                        re: /^(check_|verify_|selftest_|test_).*\.(js|py)$/ },
  { key: 'prototype', dir: 'specs/dev-specs/prototype',    re: /^(check_|verify_|test_).*\.(js|py)$/ },
  { key: 'cfTests',   dir: 'cloudfunctions/common/__tests__', re: /^.*\.js$/ },
];
const FACE_A_CF = /^cloudfunctions\/[^/]+\/selftest\.js$/;

// 面 B：证据目录里的判据类脚本（取证件，须逐条 EXEMPT）
const FACE_B = /^review\/evidence\/.+/;
const FACE_B_NAME = /(^|\/)(check_|verify_|selftest_|test_)[^/]*\.(js|py)$/;

// 豁免白名单（面 B）—— 取证脚本，非生产判据；改动须带 by/date/reason，且双向防腐
const EXEMPT = {
  // R926ai：M2 排版参数静态验收（纯本次改动的视觉参数证据，非生产判据；
  //   生产判据是 tools/selftest_ad_gates.js 的 G1/G2 字号/触控下限）。
  'review/evidence/ui_m2_20261216/verify_ui_params.js':
    { by: 'R926ai', date: '2026-12-16', reason: 'M2 UI 参数静态核验（样式值断言），非生产判据；生产判据是 AD 门禁 G1/G2' },
  // R896nzi/R896nzj：活动页模拟器实拍取证脚本（走 miniprogram-automator 连 IDE），
  //   依赖开发者工具在跑，不适合进常驻门禁；生产判据是 tools/check_promo_rebuild.js。
  'review/evidence/r896nzi_promo_lean/verify_ui.js':
    { by: 'R896nzi', date: '2026-12-08', reason: '首屏瘦身模拟器实拍取证（连 IDE 9420 通道），非生产判据；'
        + '生产判据是 tools/check_promo_rebuild.js 的 B-⑮~⑲' },
  'review/evidence/r896nzi_promo_lean/verify_ui2.js':
    { by: 'R896nzi', date: '2026-12-08', reason: '同上，补切活动形式后的第二轮实拍取证，非生产判据' },
  'review/evidence/r896nzj_ui/verify_ui.js':
    { by: 'R896nzj', date: '2026-12-08', reason: 'R896nzj 7项改造的模拟器实拍取证（连 IDE 9420），非生产判据；'
        + '生产判据是 tools/check_promo_rebuild.js 的 B-①b~e 与 C-①~⑧' },
  'review/evidence/r896nzj_ui/verify_index.js':
    { by: 'R896nzj', date: '2026-12-08', reason: 'A 页原价/折后价路径的模拟器实拍取证，非生产判据' },
  'review/evidence/r896nzl_ui/verify_ui.js':
    { by: 'R896nzl', date: '2026-12-08', reason: '字号放大 + 表格 4 列的模拟器实拍取证，非生产判据；'
        + '生产判据是 tools/check_promo_rebuild.js 的 B-⑮~⑲ 与 C-①~⑧' },
  // 注：r896nzj_audit/audit*.js 不登记 —— 它们不含 assert/expect 判据形态，本就不在面 B；
  //   登记了反而成 S7 僵尸条目（已实测判红一次）。
  'review/evidence/r589_ai_contract/check_output.js':
    { by: 'R589', date: '2026-11-01', reason: '把外部 AI 产出的文本喂给 dsi1.parse 的一次性取证脚本；'
        + '产物由豆包/DeepSeek 现场生成、不稳定，不适合进常驻门禁。'
        + '生产判据是 tools/check_dsi1_parse.js（解析器本身）与 tools/check_import_ai_fix.js（指令内容）' },
  'review/evidence/r585_dsi_e2e/verify_examples.py':
    { by: 'R585', date: '2026-10-31', reason: '把 DSI-1 样例 xlsx 读回成行数组 JSON 的一次性取证脚本；'
        + '生产判据是 tools/check_dsi1_parse.js 的 D4 组（读它产出的 JSON），本脚本不进门禁' },
  'review/evidence/batch8c_verify_20260918/verify_8c_all.js':
    { by: 'round60', date: '2026-09-20', reason: 'batch8c 批次验收的一次性取证脚本，非生产判据' },
  'review/evidence/ui_fix_20260918/verify_ui_fix.js':
    { by: 'round60', date: '2026-09-20', reason: 'R91 UI 缺陷修复的一次性取证脚本，非生产判据' },
  'review/evidence/index_buildout_20260917/scripts/verify_fields.py':
    { by: 'round60', date: '2026-09-20', reason: '索引建库期字段核对的一次性取证脚本，非生产判据' },
  'review/evidence/index_buildout_20260917/scripts/verify_indexes2.py':
    { by: 'round60', date: '2026-09-20', reason: '索引建库期索引核对的一次性取证脚本，非生产判据' },
  // r181d 补：R181b 归档的 R86 timeout 真云回读取证脚本 —— 沙箱内 cli 通道被
  //   reg.exe 黑名单拦断（wait IDE port timeout），该脚本未产出任何数据，纯一次性取证件。
  'review/evidence/r181b_gate/check_timeout.py':
    { by: 'r181d', date: '2026-09-30', reason: 'R86 timeout 真云回读的一次性取证脚本（通道被安全策略拦断、未产出数据），非生产判据' },
  // R253 补：R252 归档的「IDE 就绪机器判据探针」—— 判微信开发者工具是否起来（读 `.ide` 端口 + 进程名），
  //   纯一次性取证件，服务于「部署前先证 IDE 已在」这一步，不参与任何生产链路。
  //   ⚠️ 教训：归档脚本**别用** check_/verify_/selftest_/test_ 前缀（技能 gate-under-sandbox §⑧）——
  //      本文件是 R252 取件时踩到的那次；R253 自身的取证件已改用 d0_/d1_/d3_/m1m2_ 前缀规避。
  'review/evidence/r252_gate/check_ide_ready.py':
    { by: 'r253', date: '2026-10-09', reason: '微信开发者工具就绪判据的一次性取证脚本（读 .ide 端口 + 进程名），非生产判据' },
  // r272 补：堂食 270 行 ↔ 成本卡通关的建卡取证脚本（核验已建卡是否覆盖 Top 营收菜），纯一次性取证件，非生产判据。
  'review/evidence/r272_tangshi_jiakan/verify_cards.js':
    { by: 'r272', date: '2026-10-12', reason: '堂食建卡覆盖核验的一次性取证脚本，非生产判据' },
  // R393 补：R391（出参契约补充声明）的取证脚本 —— 逐函数核对契约声明字段是否齐全。
  //   它在 R391 收尾时才写入，而当轮门禁跑在那之前 ⇒ 当场没人报红。
  //   属「新证据文件赶在门禁之后落地」，纯一次性取证件，不参与生产链路（S7 仍守它不被 SUITES 引用）。
  'review/evidence/r391_contract_outparams/verify_out_params.py':
    { by: 'r393', date: '2026-10-20', reason: 'R391 出参契约字段完备性的一次性取证脚本，非生产判据' },
  // R444 补：部署器 UnicodeDecodeError 修复的复现取证脚本 —— 验证修复前 judge msg 为空串、修复后 201 字符且 OK=true。
  //   纯一次性取证件，不参与任何生产链路（S7 仍守它不被 SUITES 引用）。
  'review/evidence/r444_runway/verify_judge_enc.py':
    { by: 'r444', date: '2026-10-23', reason: 'R444 部署器解码修复复现的一次性取证脚本，非生产判据' },
};

function gitTracked() {
  // 🔴 必须 `-c core.quotepath=false`：git 默认把 CJK 路径输出成八进制转义，
  //    面 A/面 B 一旦出现 CJK 文件名就会「解析不到 ⇒ 不在扫描面 ⇒ 静默零覆盖」
  //    （round61 由 check_suite_count_claims 的变异 M3 抓出同款病后回溯修到此处）。
  return execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/).filter(Boolean);
}

// 🔴 坑⑱（round68 实证，round86 修）：`git ls-files` **只扫 index** ⇒ 未 `git add` 的新判据根本不在扫描面，
//    元守卫因此「暂时失明」（round70：并发方写了判据却没挂 SUITES，add 之前它一声不吭）。
//    ⇒ 面 A 补「工作树扫描」，只为 FACE_A_DIRS 三个既有根做一层枚举 + `cloudfunctions/<fn>/selftest.js`。
//    ⚠️ 只补面 A（生产判据所在目录）：面 B 是 `review/evidence/`，工作树里躺着上千个取证件，
//       若一并补面会把每轮临时脚本都判成「未登记豁免」⇒ 反而制造误报（与「裸扫必误报」同族）。
// 逐根下界（⚠️ 不得只给「总计下界」：实测把 `tools` 根写错成 `tools_typo` 后总量 103→55 仍过 30 ⇒ 恒真。
//  必须**逐根**判非空，根路径一写错当场转红。取实测值的保守下界。）
const FACE_A_FLOOR = { tools: 40, prototype: 3, cfTests: 1 };   // 实测 tools=48 / prototype=14 / cfTests=7
const CF_SELFTEST_FLOOR = 30;                                    // 实测 40

function worktreeFaceA() {
  const out = [];
  const counts = {};
  const list = (key, dir) => {
    let ents = [];
    try { ents = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch (_) { counts[key] = 0; return; }
    let n = 0;
    for (const e of ents) {
      if (!e.isFile() || e.name.includes('\\')) continue;
      out.push(dir + '/' + e.name);
      n++;
    }
    counts[key] = n;
  };
  for (const d of FACE_A_DIRS) list(d.key, d.dir);
  let cfN = 0;
  let cfDirs = [];
  try { cfDirs = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true }); } catch (_) { cfDirs = []; }
  for (const e of cfDirs) {
    if (!e.isDirectory() || e.name === 'common' || e.name === '_adminCore') continue;
    if (fs.existsSync(path.join(ROOT, 'cloudfunctions', e.name, 'selftest.js'))) {
      out.push('cloudfunctions/' + e.name + '/selftest.js');
      cfN++;
    }
  }
  counts.__cf = cfN;
  return { out: out, counts: counts };
}

// 只取 `const SUITES = [ ... ];` 这一段 —— 全文件扫会把 R59 的"收尾期望值"映射里的路径也算成引用，
// 从而让"只在收尾映射里出现、并未真正挂 SUITES"的脚本被误判为已覆盖 ⇒ 守卫当场失明。
function suitesBlock() {
  const src = fs.readFileSync(path.join(ROOT, RUNNER), 'utf8');
  return sharedSuitesBlock(src);
}

(function main() {
  const pass = [];
  const bad = [];
  // ⚠️ check() 必须当场打印 ✅/❌：verify_all.js 的 R66 审计要求「每个段标题下至少一个 ✅」。
  const check = (name, ok, detail) => {
    (ok ? pass : bad).push(name + (detail ? ' · ' + detail : ''));
    console.log((ok ? '✅ ' : '❌ ') + name + (detail ? ' · ' + detail : ''));
  };

  console.log('===== S1 前置：git 列表可用（fail-closed）=====');
  let files = [];
  try {
    files = gitTracked();
  } catch (e) {
    check('S1 能在仓库根执行 git ls-files', false, String(e.message || e));
    console.log('\n===== SUITES 覆盖守卫结果：0 通过 / 1 失败 =====');
    process.exit(1);
  }
  check('S1 能在仓库根执行 git ls-files', files.length > 0, '跟踪文件 ' + files.length + ' 个');

  // 坑⑱：面 A 并上工作树（未入库的新判据也要进扫描面）
  const wt = worktreeFaceA();
  const wtAll = wt.out;
  // ⚠️ 逐根下界：只给「总计下界」会被证伪（tools 根写错后总量 103→55 仍过 30 ⇒ 恒真，变异 M-C 实证）。
  const missingKey = Object.keys(FACE_A_FLOOR).filter((k) => !FACE_A_DIRS.some((d) => d.key === k));
  const underRoot = Object.keys(FACE_A_FLOOR)
    .filter((k) => (wt.counts[k] || 0) < FACE_A_FLOOR[k])
    .map((k) => k + '(' + (wt.counts[k] || 0) + '<' + FACE_A_FLOOR[k] + ')')
    .concat(missingKey.map((k) => k + '(面 A 根缺失)'))
    .concat((wt.counts.__cf || 0) < CF_SELFTEST_FLOOR ? ['cloudfunctions/<fn>/selftest.js'] : []);
  check('S1-② 面 A 工作树补面逐根达下界（根路径写错即转红）', underRoot.length === 0,
    underRoot.length ? '低于下界：' + underRoot.join(', ')
      : 'tools:' + wt.counts.tools + ' prototype:' + wt.counts.prototype + ' cfTests:' + wt.counts.cfTests
        + ' cf-selftest:' + wt.counts.__cf);
  const wtAdd = wtAll.filter((f) => !files.includes(f));
  files = files.concat(wtAdd);
  check('S1-③ 面 A 工作树补面并入扫描面', true,
    '工作树新增 ' + wtAdd.length + ' 个未入库文件（未 add 的新判据不再失明）');

  console.log('\n===== S2 前置：SUITES 块可解析（fail-closed）=====');
  const block = suitesBlock();
  const suites = [];
  if (block) {
    const re = /'([A-Za-z0-9_./-]+\.(?:js|py))'/g;
    let m;
    while ((m = re.exec(block)) !== null) suites.push(m[1]);
  }
  check('S2 ' + RUNNER + ' 的 SUITES 块解析成功', !!block && suites.length > 0,
    block ? 'SUITES 条目 ' + suites.length + ' 个' : '未找到 const SUITES = [ ... ];');
  if (!block || !suites.length) {
    console.log('\n===== SUITES 覆盖守卫结果：' + pass.length + ' 通过 / ' + bad.length + ' 失败 =====');
    process.exit(1);
  }

  console.log('\n===== S3 前置：面 A 扫描结果非空（fail-closed）=====');
  const faceA = [];
  for (const f of files) {
    if (FACE_A_CF.test(f)) { faceA.push(f); continue; }
    for (const d of FACE_A_DIRS) {
      const prefix = d.dir + '/';
      if (f.startsWith(prefix)) {
        const base = f.slice(prefix.length);
        if (!base.includes('/') && d.re.test(base)) { faceA.push(f); break; }
      }
    }
  }
  faceA.sort();
  check('S3 面 A（生产判据脚本）非空', faceA.length > 0, '面 A 共 ' + faceA.length + ' 个');
  if (!faceA.length) {
    console.log('   ❌ 扫描面为空 ⇒ 扫描规则或目录结构已变，守卫失去意义（不许当通过）');
    console.log('\n===== SUITES 覆盖守卫结果：' + pass.length + ' 通过 / ' + bad.length + ' 失败 =====');
    process.exit(1);
  }

  console.log('\n===== S4 判据本体存在：SUITES 引用的文件不得缺失 =====');
  const missing = suites.filter((s) => !fs.existsSync(path.join(ROOT, s)));
  check('S4 SUITES 引用的 ' + suites.length + ' 个文件全部存在', missing.length === 0,
    missing.length ? '缺失：' + missing.join(', ') : '零缺失');

  console.log('\n===== S5 覆盖：面 A 每个判据都已挂进 SUITES =====');
  // 间接引用：读 SUITES 里存在的脚本源码，按**相对路径**找（不用 basename，见文件头设计要点 2）
  let indirectSrc = '';
  for (const s of suites) {
    const fp = path.join(ROOT, s);
    if (s.endsWith('.js') && fs.existsSync(fp)) {
      try { indirectSrc += stripJsComments(fs.readFileSync(fp, 'utf8')) + '\n'; } catch (_) { /* 读不了就不算间接 */ }
    }
  }
  const orphan = [];
  for (const f of faceA) {
    if (suites.includes(f)) continue;          // 直接引用
    if (indirectSrc.includes(f)) continue;     // 间接引用（被某 SUITES 脚本按其路径调用）
    orphan.push(f);
  }
  check('S5 面 A ' + faceA.length + ' 个判据零漏网', orphan.length === 0,
    orphan.length ? '未挂 SUITES：' + orphan.join(', ') : '全部已挂（含间接包装）');
  // 🔴 R723 反恒真：判据必须给「只在注释里提过路径」的坏样本相反答案，
  //   且不能误伤「字符串字面量里是真实引用」的好样本（verify_docx.py 靠它间接引用）。
  const FAKE_PATH = 'tools/zz_r723_comment_only.js';
  const badSrc = '// 运行：node ' + FAKE_PATH + '\nconst x = 1;\n';
  const goodSrc = "const PY_SRC = '" + FAKE_PATH + "';\n";
  check('S5-② 反恒真：注释变体不算间接引用，字符串字面量里的真实引用仍算',
    !stripJsComments(badSrc).includes(FAKE_PATH) && stripJsComments(goodSrc).includes(FAKE_PATH));

  console.log('\n===== S6 证据目录：面 B 判据类脚本须逐条豁免 =====');
  const faceB = files.filter((f) => FACE_B.test(f) && FACE_B_NAME.test(path.basename(f)));
  const notExempt = faceB.filter((f) => !EXEMPT[f]);
  check('S6 面 B ' + faceB.length + ' 个取证脚本全部在豁免清单内', notExempt.length === 0,
    notExempt.length ? '未登记豁免：' + notExempt.join(', ') : '全部已登记');
  if (notExempt.length) {
    console.log('   ⚠️ 新增取证脚本请补 EXEMPT（带 by/date/reason）；若它其实是生产判据，应移出证据目录改走面 A。');
  }

  console.log('\n===== S7 双向防腐：豁免清单无僵尸条目 =====');
  const zombie = Object.keys(EXEMPT).filter((f) => !faceB.includes(f));
  check('S7 豁免清单 ' + Object.keys(EXEMPT).length + ' 条无僵尸', zombie.length === 0,
    zombie.length ? '已不在面 B：' + zombie.join(', ') : '条目 ≡ 面 B');

  console.log('\n===== S8 前提守卫：被豁免的证据脚本不得被 SUITES 引用 =====');
  // 面 B 之所以能豁免，前提是「它不是生产判据」。这条断言守住这个前提本身
  // （§0.3⑦：每写一条排除，同时写一条断言守住它成立的前提）。
  const invoked = faceB.filter((f) => suites.includes(f));
  check('S8 面 B 零个脚本被 SUITES 引用', invoked.length === 0,
    invoked.length ? '实为生产判据、不该豁免：' + invoked.join(', ') : '前提成立');

  // S9（R724l / 台账 R1-3）：口径单源的机器判据。
  //   只把 S-④ 改严一次不够 —— 将来有人图省事在任一守卫里再写一份精简剥注释，
  //   「一松一紧」会悄悄回来且无人报警。⇒ 两个守卫都必须 require 共享模块、
  //   且都不得内嵌 function stripJsComments。
  const covSrc = fs.readFileSync(__filename, 'utf8');
  // 🔴 R926u：check_bill_import_gate.js 已随外卖页销量导入退役（删 9 专属守卫）。
  //   另一个共用同一剥注释单源模块的生产守卫改为 check_truncated_surfaced.js（derive 同一份口径）。
  const billSrc = fs.readFileSync(path.join(ROOT, 'tools', 'check_truncated_surfaced.js'), 'utf8');
  const LIB = '_lib/strip_js_comments.js';
  check('S9 「剥注释 / SUITES 块」口径单源：两个判据共用共享模块，且都不再内嵌第二份',
    covSrc.indexOf(LIB) >= 0 && billSrc.indexOf(LIB) >= 0
    && !/function\s+stripJsComments\s*\(/.test(covSrc)
    && !/function\s+stripJsComments\s*\(/.test(billSrc),
    'coverage=' + (covSrc.indexOf(LIB) >= 0) + ' surfaced=' + (billSrc.indexOf(LIB) >= 0));

  const failN = bad.length;
  console.log('\n===== SUITES 覆盖守卫结果：' + pass.length + ' 通过 / ' + failN + ' 失败 =====');
  if (failN) {
    bad.forEach((b) => console.log('   ❌ ' + b));
    console.log('\n修复指引：');
    console.log('  1) S5 红（有判据没挂 SUITES）：在 verify_all.js 的 SUITES 末尾追加一项，');
    console.log('     并同步头部注释「// 串联：N 个套件」（R59 守卫会校验 N ≡ SUITES.length）；');
    console.log('     .py 判据不能直接挂（runner 只跑 node），需写薄包装 .js 并在其中按相对路径调用它。');
    console.log('  2) S6 红：新取证脚本补 EXEMPT（by/date/reason）；S7 红：删除已失效的豁免条目。');
    console.log('  3) S8 红：该脚本已被当生产判据用 ⇒ 移出 review/evidence/ 并挂进 SUITES，不要继续豁免。');
  }
  process.exit(failN === 0 ? 0 : 1);
})();
