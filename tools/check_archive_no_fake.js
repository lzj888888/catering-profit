// tools/check_archive_no_fake.js —— 【R741】归档函数「绝不造账」守卫
// 运行：node tools/check_archive_no_fake.js
//
// 为什么需要它（R741 三司会诊 D-3）：
//   原 `archiveMonth` 在目标月没有 `shop_monthly_account` 行时会 **insert 一条全 0 账再标归档**：
//     data: { ..., amortize_fen: 0, income_total_fen: 0, gross_profit_fen: 0,
//             total_factor_real_profit_fen: 0, is_archive: true }
//   用户对准一个从没录过数的月份点「归档」⇒ 系统凭空生成一处「利润 0」的封账记录，
//   且此后被 `ARCHIVED_LOCKED` 永久锁死（saveLedger 直接拒改）。
//   会计上这是替用户造了一笔零申报 —— 比"缺一个功能"危险得多。
//   归档的语义是「确认一个已存在的数」，不是「生成一个数」。
//
//   ⚠️ 既有归档类套件一条都抓不到：
//     `check_archive_grace`          守「7 天宽限天数」
//     `check_amort_archive_lock`     守 saveAsset 三条写路径的锁
//     `check_archive_switch_snapshot`守归档快照里的开关取值
//     —— 全都假设「账已经存在」，没人问过"账不存在时会发生什么"。
//
// 判据（三段）：
//   S 扫描面（fail-closed）：目标文件在场、含 exports.main。
//   A 源码面：无建账调用 / 缺账分支 return fail(RESOURCE_NOT_FOUND) / fail 早于任何写库 /
//             建账专用的 genId 已不再被引用（死引用会随时间腐烂，一起退役）。
//   B 反恒真：把「fail-closed」改回「insert 一条空账」⇒ A 段必须当场转红；断言数下界防删段。
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const F = (p) => path.join(ROOT, p);
const read = (p) => fs.readFileSync(F(p), 'utf8');

const SRC_P = 'cloudfunctions/archiveMonth/index.js';
const SRC = read(SRC_P);

const R = [];
let curGroup = '';
const group = (n) => { curGroup = n; };
function ck(name, pass, detail) {
  R.push({ group: curGroup, name, pass: !!pass, detail: detail || '' });
}

// ─────────────────────────────────────────────
group('S · 扫描面（fail-closed：读不到就当红，不静默跳过）');
ck('S-① archiveMonth/index.js 存在且可读', SRC.length > 500, `${SRC.length} 字符`);
ck('S-② 含有 exports.main（确认读到的是那个控制器，不是同名残片）',
  /exports\.main\s*=\s*async/.test(SRC), 'exports.main 在位');

// ─────────────────────────────────────────────
group('A · 源码面：归档函数绝不创建账目');
// A-① 不许出现对 shop_monthly_account 的 insert
ck('A-① 全文无 `da.insert(\'shop_monthly_account\'` —— 归档不许建账',
  SRC.indexOf("da.insert('shop_monthly_account'") < 0,
  '未出现建账调用');
ck('A-② 也无 `collection(\'shop_monthly_account\').add(` 这类绕行写法',
  !/collection\(\s*'shop_monthly_account'\s*\)\s*\.\s*add\s*\(/.test(SRC),
  '无 add() 绕行');

// A-③ 缺账分支必须 fail-closed，且错误码是既有码（不许在 common 里新增 —— 那会触发 42 个函数全量部署）
const FAIL_RE = /if\s*\(\s*!\s*acct\s*\)\s*\{[\s\S]{0,400}?return\s+fail\(\s*ERROR_CODES\.RESOURCE_NOT_FOUND/;
ck('A-③ 缺账分支 return fail(ERROR_CODES.RESOURCE_NOT_FOUND)',
  FAIL_RE.test(SRC), 'fail-closed 分支在位');

// A-④ fail 必须早于任何写库动作（顺序反了 = 先写后拒，等于没拒）
const iFail = SRC.indexOf('return fail(ERROR_CODES.RESOURCE_NOT_FOUND');
const iUpdate = SRC.search(/\.doc\(\s*docId\s*\)\s*\.update\(/);
ck('A-④ 拒绝分支早于 update（先判后写，不许"先写后拒"）',
  iFail > 0 && iUpdate > 0 && iFail < iUpdate,
  `fail@${iFail} < update@${iUpdate}`);

// A-⑤ genId 是建账专用依赖，建账路径没了就该一起退役（死引用会随时间腐烂）
ck('A-⑤ 不再从 common 取 genId（建账路径退役的连带证明）',
  !/const\s*\{[^}]*\bgenId\b[^}]*\}\s*=\s*common/.test(SRC),
  '无 genId 解构');

// A-⑥ 头注释把这条纪律写死（下一个改这个文件的人先看到它）
ck('A-⑥ 头注释声明「绝不创建账目 / 不建空账」（防后人"顺手补个兜底"）',
  /绝不创建账目|不建空账/.test(SRC), '注释在位');

// ─────────────────────────────────────────────
group('B · 反恒真（证明 A 段抓得到回退）');
// B-① 变异回灌：把 fail-closed 改回「insert 一条空账」⇒ A-① / A-③ 必须转红
const ANCHOR = "  if (!acct) {\n    return fail(ERROR_CODES.RESOURCE_NOT_FOUND, v.archive";
const mutOld = '    await da.insert(\'shop_monthly_account\', { month: v.month, amortize_fen: 0, is_archive: v.archive });\n'
  + '    return ok({ shop_id: shopId, month: v.month });\n  }\n  if (false) {\n    return fail(ERROR_CODES.RESOURCE_NOT_FOUND, v.archive';
const mutSrc = SRC.replace(ANCHOR, mutOld);
const mutApplied = mutSrc !== SRC;
ck('B-① 变异体真的注入了（锚点在场，否则下面两条会恒绿）', mutApplied, `注入成功=${mutApplied}`);
ck('B-② 变异后 A-① 会转红（建账调用重新出现）',
  mutApplied && mutSrc.indexOf("da.insert('shop_monthly_account'") >= 0,
  '变异体含建账调用');
ck('B-③ 变异后 A-③ 会转红（缺账分支不再是 fail-closed）',
  mutApplied && !/if\s*\(\s*!\s*acct\s*\)\s*\{\s*return\s+fail\(\s*ERROR_CODES\.RESOURCE_NOT_FOUND/.test(mutSrc),
  '变异体缺账分支已非 fail-closed');

// B-④ 假绿防线：断言数下界（删段后本脚本不许"零失败"通过）
ck('B-④ 断言数下界 ≥ 10（防删段后恒绿）', R.length + 1 >= 10, `当前累计 ${R.length + 1} 条`);

// ─────────────────────────────────────────────
// C 段（R839）：归档不许「封一个跟页面不一样的数」
//   归档后 getLedger 改读落库值，未归档月却按台账现算 ⇒ 先存账、后登记资产时，
//   封进去的是上次保存的旧数（真跑复现：117,000 → 127,000，跳 1 万）。
//   修法是归档前比「台账改过没有」，有则拒绝并让老板重存（ok({need_resave})，
//   因为 api.call 会用 msgOf(code) 覆盖后端自定义 msg，fail 出去老板只会看到「填写有误」）。
(function () {
  // ⚠️ 必须匹配 `need_resave: true` 而不是裸 `need_resave` —— 源码注释里也提到这个词，
  //   裸匹配会让「删掉闸门」的变异照样命中（本段第一版就这么假绿过一次）。
  const hasGate = /need_resave:\s*true/.test(SRC);
  ck('C-① 归档前有一致性闸门（返回 need_resave 让前端提示重存）', hasGate);
  const iGate = SRC.indexOf('need_resave');
  const iFlip = SRC.indexOf("collection('shop_monthly_account').doc(docId).update");
  ck('C-② 闸门在「翻转归档标记」之前（否则先封后查，等于没拦）',
    iGate > 0 && iFlip > 0 && iGate < iFlip, `gate@${iGate} flip@${iFlip}`);
  // 反恒真：把闸门整段删掉，C-① 必须判红
  const noGate = SRC.replace('need_resave: true', 'NEED_RESAVE_REMOVED');
  ck('C-③ 删掉闸门后 C-① 判红（判据有牙）', noGate !== SRC && !/need_resave:\s*true/.test(noGate),
    `变异命中=${noGate !== SRC}`);
}());

// ─────────────────────────────────────────────
// D 段（R842）：结账后的锁提示必须给出口，不能只说"仅可查看"
//   事故原状：资产台账页结账后弹「已归档且超过宽限期，仅可查看」，而资产**根本没有宽限期**
//   （该页从不判 inGrace）⇒ 用一句假话堵住一个真需求，老板无路可走。
//   正解是「反结账」：要改就当面取消结账，改完再结一次（数据一行不丢）。
(function () {
  const AM = read('subpkg/biz/month/amortize.js');
  const hasExit = /archiveMonth/.test(AM) && /archive:\s*false/.test(AM);
  ck('D-① 资产台账页的结账锁提示给出「取消结账」出口', hasExit);
  // 反恒真：把出口抹掉，判据必须转红
  const noExit = AM.replace(/archive:\s*false/g, 'archive: true');
  ck('D-② 抹掉出口后判红（判据有牙）', noExit !== AM && !(/archive:\s*false/.test(noExit)),
    `变异命中=${noExit !== AM}`);
}());

// ─────────────────────────────────────────────
// E 段（R845）：留痕必须成对（改前 + 改后），且变更记录页必须只读
//   为什么要守：`writeAudit` 早就支持 before_data，但三个写函数一直只传 after_data
//   ⇒ 事后只能看到结果、看不到变化，老板问「这月改过没有」答不出来。
//   「留痕」的价值一半在数据（成对记录）、一半在展示（能查且不能改）。
(function () {
  const LEDGER = read('cloudfunctions/saveLedger/index.js');
  const ARCH = read('cloudfunctions/archiveMonth/index.js');
  const CHANGES_JS = read('subpkg/biz/month/changes.js');

  ck('E-① saveLedger 的审计带 before_data（改前值）',
    /before_data:\s*existing\s*\?/.test(LEDGER) || /before_data:\s*\{/.test(LEDGER));
  ck('E-② archiveMonth 结账也留痕（记 ARCHIVE_MONTH / UNARCHIVE_MONTH）',
    /ARCHIVE_MONTH/.test(ARCH) && /UNARCHIVE_MONTH/.test(ARCH));
  ck('E-③ 结账审计带上「结账那一刻的数」（对账基准）',
    /action:\s*v\.archive\s*\?\s*'ARCHIVE_MONTH'/.test(ARCH) && /profit_true/.test(ARCH));
  ck('E-④ 变更记录页是只读（不得出现 saveLedger/saveAsset/archiveMonth 等写调用）',
    !/api\.call\(\s*'(saveLedger|saveAsset|saveCostCard|archiveMonth|clearMonth)'/.test(CHANGES_JS),
    String(/api\.call\(\s*'(saveLedger|saveAsset|saveCostCard|archiveMonth|clearMonth)'/.test(CHANGES_JS)));
  // 反恒真：把 before_data 摘掉，E-① 必须转红
  const noBefore = LEDGER.replace('before_data: existing ? {', '');
  ck('E-⑤ 摘掉 before_data ⇒ E-① 判红（判据有牙）',
    noBefore !== LEDGER && !(/before_data:\s*existing\s*\?/.test(noBefore)),
    `变异命中=${noBefore !== LEDGER}`);

  // R845 续：资产改动也留痕 —— 幂等那条 audit 只回 asset_id（回放要用，不能塞业务字段），
  //   所以 saveAsset 另写一条 ASSET_CHANGED 带改前改后摘要。
  const ASSET = read('cloudfunctions/saveAsset/index.js');
  const CHG_LIB = read('cloudfunctions/getLedger/changes.js');
  ck('E-⑥ saveAsset 另写 ASSET_CHANGED 留痕（带 chgBefore/chgAfter）',
    /action:\s*'ASSET_CHANGED'/.test(ASSET) && /chgBefore/.test(ASSET) && /chgAfter/.test(ASSET));
  ck('E-⑦ 变更记录的收集范围认得 ASSET_CHANGED（否则记了也不显示）',
    /ASSET_CHANGED/.test(CHG_LIB));
}());

// ─────────────────────────────────────────────
const fail = R.filter((r) => !r.pass);
for (const r of R) {
  console.log(`  ${r.pass ? '✅' : '❌'} ${r.name}   « ${r.detail} »`);
}
console.log(`\n===== R741 归档不造账守卫：${R.length - fail.length} 通过 / ${fail.length} 失败 =====`);
if (fail.length) {
  console.log('\n—— 失败项 ——');
  for (const f of fail) console.log(`  · ${f.name}\n      ${f.detail}`);
  process.exit(1);
}
