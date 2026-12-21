// tools/check_paid_quota_unlock.js —— R215b 守卫：付费档必须解锁「账套/卡数不限」
//
// 为什么要有它（R215b 实测发现的缺口）：
//   规格 `01_架构总览:167`（免费 1 个 → 付费不限·硬上限 200）与 `04_核对清单:118`
//   （付费解锁 M1 账套不限 + M3 卡数不限）早已锁定，但四处配额判定**全只读
//   `feature_permissions.plan_free.limits`、从不读 `shop_entitlement.expire_at`**
//   ⇒ 付费用户付了钱仍被锁 1 家店 / 20 张卡。且既有 selftest **完全没有付费态用例**，
//   所以纯靠单测永远发现不了 ⇒ 必须有形态守卫兜住这条链路。
//
// 判据设计（避免假红）：
//   · 判「paid 参与免费额度判定」这一**行为**，不钉死变量名（`paid` / `isPaid` 都认）。
//   · 同时反向钉死「付费**不得**豁免硬上限」——否则修过头会变成无限建店。
//   · 配自失效护栏：扫描面非退化（文件在、关键函数定义在场、锚点行数命中）。
//
// 运行：node tools/check_paid_quota_unlock.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
function ok(name, extra) { pass++; console.log('✅ ' + name + (extra ? '  ' + extra : '')); }
function no(name, extra) { fail++; console.log('❌ ' + name + (extra ? '  ' + extra : '')); }

function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return null; }
}

// 🔴 判据口径（首跑踩到）：JSDoc 注释行会把 `hit_hard_limit:` 与 `is_paid` 写在**同一行**
//   （例：`* @returns {{ hit_free_limit:…, hit_hard_limit:…, is_paid:boolean }}`）
//   ⇒ 正则直接扫原文会把**注释**当成代码，两条断言双双失真（B-① 假红、A-① 可能假绿）。
//   ⇒ 必须先剥掉整行注释（`*` / `//` 开头）与行尾注释，只留代码再判。
function stripComments(src) {
  return String(src || '').split('\n')
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .map((l) => l.replace(/\/\/.*$/, ''))
    .join('\n');
}

// ===== S：扫描面非退化（自失效护栏）=====
// 🔴 上限类/形态类守卫的通病：扫描面一旦扫空，"0 处违规"会恒绿 ⇒ 必须先证面还在。
const SERVICE_TARGETS = [
  'cloudfunctions/manageShop/service.js',
  'cloudfunctions/checkQuota/service.js',
  'cloudfunctions/saveCostCard/service.js',
];
const CTRL_TARGETS = [
  'cloudfunctions/manageShop/index.js',
  'cloudfunctions/getShopList/index.js',
  'cloudfunctions/checkQuota/index.js',
  'cloudfunctions/saveCostCard/index.js',
];
const FN_ANCHOR = {
  'cloudfunctions/manageShop/service.js': 'function decideCreate(',
  'cloudfunctions/checkQuota/service.js': 'function checkQuota(',
  'cloudfunctions/saveCostCard/service.js': 'function judgeCardQuota(',
};

let aliveFiles = 0;
for (const rel of SERVICE_TARGETS.concat(CTRL_TARGETS)) {
  const s = read(rel);
  if (s && s.length > 0) aliveFiles++;
}
if (aliveFiles === SERVICE_TARGETS.length + CTRL_TARGETS.length) {
  ok('S-① 扫描面 7 个文件全部在场', '(' + aliveFiles + '/' + (SERVICE_TARGETS.length + CTRL_TARGETS.length) + ')');
} else {
  no('S-① 扫描面退化：文件缺失', '(' + aliveFiles + '/' + (SERVICE_TARGETS.length + CTRL_TARGETS.length) + ')');
}

let anchorHit = 0;
for (const rel of Object.keys(FN_ANCHOR)) {
  const s = read(rel) || '';
  if (s.indexOf(FN_ANCHOR[rel]) >= 0) anchorHit++;
}
if (anchorHit === Object.keys(FN_ANCHOR).length) {
  ok('S-② 三个配额判定函数定义均在场', '(' + anchorHit + '/3)');
} else {
  no('S-② 配额判定函数定义缺失', '(' + anchorHit + '/3)');
}

// ===== A：免费额度判定必须被 paid 短路 =====
// 行为形态：`hit_free_limit: !<*paid*> &&`（付费期跳过免费额度）
const PAID_FREE_RE = /hit_free_limit:\s*!\s*[A-Za-z_]*[Pp]aid[A-Za-z_]*\s*&&/;
let aHit = 0;
for (const rel of SERVICE_TARGETS) {
  const s = stripComments(read(rel));
  if (PAID_FREE_RE.test(s)) aHit++;
}
if (aHit === SERVICE_TARGETS.length) {
  ok('A-① 三处 hit_free_limit 均由 paid 短路（付费跳过免费额度）', '(' + aHit + '/3)');
} else {
  no('A-① 存在未被 paid 短路的 hit_free_limit（付费档仍被锁）', '仅 ' + aHit + '/3');
}

// ===== B：硬上限不得被 paid 豁免（防止修过头 = 无限建店）=====
const HARD_RE = /hit_hard_limit:/;
const HARD_PAID_RE = /hit_hard_limit:[^\n]*[Pp]aid/;
let bOk = 0, bBad = [];
for (const rel of SERVICE_TARGETS) {
  const s = stripComments(read(rel));
  if (!HARD_RE.test(s)) { bBad.push(rel + ' 无 hit_hard_limit'); continue; }
  if (HARD_PAID_RE.test(s)) { bBad.push(rel + ' 硬上限被 paid 影响'); continue; }
  bOk++;
}
if (bBad.length === 0) {
  ok('B-① 三处 hit_hard_limit 均不含 paid（付费也不豁免硬上限）', '(' + bOk + '/3)');
} else {
  no('B-① 硬上限被付费豁免 ⇒ 可无限建店', bBad.join(' ; '));
}

// ===== C：Controller 必须真的把付费态注入进去 =====
// 形态：`common.isPaid(await common.entitlement.loadExpireAt(...))`
const INJECT_RE = /[A-Za-z_.]*isPaid\s*\(\s*await\s+[A-Za-z_.]*loadExpireAt\s*\(/;
// 🔴 R927g：多店不再收费 —— 建店不再按付费放行（每店都能建、每店各自买会员，权益按 shop_id），
//   ⇒ manageShop 从「必须注入付费态」清单移出，并改由 C-①b 反向断言「它确实不再按付费放行」。
const INJECT_NEED = {
  'cloudfunctions/getShopList/index.js': 'hitFreeLimit',
  'cloudfunctions/checkQuota/index.js': 'checkQuota',
  'cloudfunctions/saveCostCard/index.js': 'judgeCardQuota',
};
let cHit = 0, cBad = [];
for (const rel of Object.keys(INJECT_NEED)) {
  const s = stripComments(read(rel));
  const injected = INJECT_RE.test(s) || /isPaid\s*\(\s*await\s+common\.entitlement\.loadExpireAt/.test(s);
  const wired = s.indexOf(INJECT_NEED[rel]) >= 0;
  if (injected && wired) cHit++; else cBad.push(rel + (injected ? ' 未接线' : ' 未读 expire_at'));
}
if (cBad.length === 0) {
  ok('C-① 三个 Controller 均读 expire_at 并接线到配额判定', '(' + cHit + '/3)');
} else {
  no('C-① Controller 未注入付费态', cBad.join(' ; '));
}
{
  const ms = stripComments(read('cloudfunctions/manageShop/index.js'));
  const noPaidGate = ms.indexOf('isPaid: false') >= 0 && ms.indexOf('FREE_LIMIT_EXCEEDED') < 0;
  if (noPaidGate) ok('C-①b 🔴 R927g：manageShop 建店不再按付费放行（isPaid:false 且不再抛 FREE_LIMIT_EXCEEDED）');
  else no('C-①b manageShop 仍按付费拦建店（与「每店都能建」冲突）', '缺 isPaid:false 或仍抛 FREE_LIMIT_EXCEEDED');
}

// 防复制第二套判定：不得手写 `expire_at > Date.now()` / `expire_at > nowUtc()` 之类
const HAND_ROLL_RE = /expire_at\s*>\s*(Date\.now\(\)|nowUtc\(\)|now\b)/;
let handRoll = [];
for (const rel of SERVICE_TARGETS.concat(Object.keys(INJECT_NEED))) {
  const s = stripComments(read(rel));
  if (HAND_ROLL_RE.test(s)) handRoll.push(rel);
}
if (handRoll.length === 0) {
  ok('C-② 无手写 expire_at 比较（付费判定走单源 entitlement.js）');
} else {
  no('C-② 出现手写的 expire_at 比较（第二套判定）', handRoll.join(' ; '));
}

// ===== D：解析器正负样本（证明正则真在工作，不是恒绿）=====
const POS = '    hit_free_limit: !paid && used >= lim.free_limit,';
const NEG1 = '    hit_free_limit: used >= lim.free_limit,';
const NEG2 = '    hit_hard_limit: !paid && used >= lim.hard_limit,';
if (PAID_FREE_RE.test(POS) && !PAID_FREE_RE.test(NEG1)) {
  ok('D-① A 段正则正负样本均正确（付费版命中 / 旧版不命中）');
} else {
  no('D-① A 段正则失效（正样本未命中或负样本误命中）');
}
if (!HARD_PAID_RE.test('    hit_hard_limit: used >= hardLimit,') && HARD_PAID_RE.test(NEG2)) {
  ok('D-② B 段正则正负样本均正确（硬上限含 paid 即判红）');
} else {
  no('D-② B 段正则失效');
}

// ============ E 组：R955 过期后超额成本卡只读（B 方案 · A 语义：冻结 + 宽限期）============
//   规则：付费有效 ⇒ 全可编；过期 14 天内 ⇒ 宽限期全可编；过期超 14 天且卡数 > 额度
//   ⇒ 按最早创建排序，前 20 张可编、其余只读；续费或删到 ≤20 ⇒ 恢复。
try {
  const ca = require(path.join(ROOT, 'cloudfunctions', 'common', 'cardAccess.js'));
  const NOW = 1766290000000;
  const DAY = 24 * 60 * 60 * 1000;
  const mk = (n, startAt) => Array.from({ length: n }, (_, i) => ({
    card_code: 'c' + String(i + 1).padStart(2, '0'), version: 1, calc_status: 'calculated',
    created_at: (startAt || NOW - 100 * DAY) + i * 1000,
  }));

  const paidAcc = ca.cardAccessOf({ cards: mk(27), expireAt: NOW + 3 * DAY, paid: true, now: NOW, freeLimit: 20 });
  if (paidAcc.paid && paidAcc.readonlyCount === 0 && paidAcc.editableCodes.length === 27) ok('E-① 付费有效 ⇒ 27 张卡全部可编辑（只读 0）');
  else no('E-① 付费有效时不应有只读卡', JSON.stringify({ paid: paidAcc.paid, ro: paidAcc.readonlyCount }));

  const graceAcc = ca.cardAccessOf({ cards: mk(27), expireAt: NOW - 5 * DAY, paid: false, now: NOW, freeLimit: 20 });
  if (!graceAcc.paid && graceAcc.graceActive && graceAcc.readonlyCount === 0) ok('E-② 过期 5 天（宽限期 14 天内）⇒ 宽限期生效、全部可编辑');
  else no('E-② 宽限期内不应锁卡', JSON.stringify({ g: graceAcc.graceActive, ro: graceAcc.readonlyCount }));

  const overAcc = ca.cardAccessOf({ cards: mk(25), expireAt: NOW - 20 * DAY, paid: false, now: NOW, freeLimit: 20 });
  const first20 = mk(25).slice(0, 20).map((x) => x.card_code);
  const last5 = mk(25).slice(20).map((x) => x.card_code);
  if (!overAcc.graceActive && overAcc.readonlyCount === 5
    && first20.every((c) => !ca.isCardReadonly(overAcc, c))
    && last5.every((c) => ca.isCardReadonly(overAcc, c))) {
    ok('E-③ 过期 20 天、25 张卡 ⇒ 最早 20 张可编辑、后 5 张只读（按创建时间稳定排序）');
  } else no('E-③ 超额只读划分错误', JSON.stringify({ ro: overAcc.readonlyCount, list: overAcc.readonlyCodes }));

  const fitAcc = ca.cardAccessOf({ cards: mk(20), expireAt: NOW - 20 * DAY, now: NOW, freeLimit: 20 });
  if (fitAcc.readonlyCount === 0) ok('E-④ 过期 20 天但恰好 20 张（= 免费额度）⇒ 全部可编辑（不超不锁）');
  else no('E-④ 未超额不应锁', 'ro=' + fitAcc.readonlyCount);

  const renewAcc = ca.cardAccessOf({ cards: mk(25), expireAt: NOW + 30 * DAY, paid: true, now: NOW, freeLimit: 20 });
  if (renewAcc.readonlyCount === 0) ok('E-⑤ 续费（expire_at 恢复未来）⇒ 超额只读全部恢复可编辑');
  else no('E-⑤ 续费未恢复', 'ro=' + renewAcc.readonlyCount);

  const afterDel = ca.cardAccessOf({ cards: mk(20), expireAt: NOW - 20 * DAY, now: NOW, freeLimit: 20 });
  if (afterDel.readonlyCount === 0) ok('E-⑥ 删到 20 张以内 ⇒ 自动恢复（与续费同一出口）');
  else no('E-⑥ 删卡未恢复', 'ro=' + afterDel.readonlyCount);

  const draftMix = ca.cardAccessOf({
    cards: mk(20).concat([{ card_code: 'd1', calc_status: 'draft', created_at: NOW - 200 * DAY }]),
    expireAt: NOW - 20 * DAY, paid: false, now: NOW, freeLimit: 20,
  });
  let threw = false;
  try { ca.cardAccessOf({ cards: mk(1), expireAt: 0, paid: false, now: NOW, freeLimit: 0 }); } catch (e) { threw = true; }
  if (draftMix.total === 20 && draftMix.readonlyCount === 0 && threw) ok('E-⑦ 草稿不占额度 + 缺 freeLimit 响亮抛错（不静默放行）');
  else no('E-⑦ 草稿/缺配置行为错误', JSON.stringify({ total: draftMix.total, threw }));

  const saveSrc = stripComments(read('cloudfunctions/saveCostCard/index.js') || '');
  const syncSrc = stripComments(read('cloudfunctions/syncCostCard/index.js') || '');
  const getSrc = stripComments(read('cloudfunctions/getCostCard/index.js') || '');
  const idxSrc = read('cloudfunctions/common/index.js') || '';
  const wired = saveSrc.indexOf('isCardReadonly') >= 0 && saveSrc.indexOf('CARD_READONLY') >= 0
    && (syncSrc.match(/isCardReadonly/g) || []).length >= 2
    && getSrc.indexOf('out.read_only') >= 0 && getSrc.indexOf('card_access:') >= 0
    && idxSrc.indexOf('cardAccessOf') >= 0;
  if (wired) ok('E-⑧ 接线：saveCostCard 拒写 / syncCostCard 预览+写两处跳过 / getCostCard 下发只读 / common 聚合导出');
  else no('E-⑧ 只读判定未接到三处消费方', JSON.stringify({ save: saveSrc.indexOf('isCardReadonly') >= 0, get: getSrc.indexOf('out.read_only') >= 0 }));
} catch (e) {
  no('E-⓪ R955 段执行异常', (e && e.message) || String(e));
}

console.log('\n===== check_paid_quota_unlock 自测结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
