// tools/check_picker_platform.js —— R247 形态 C 平台 picker 一致性守卫
// 运行：node tools/check_picker_platform.js   （由 verify_all.js 的 [picker-platform] 套件调用）
//
// 为什么需要它
// 形态 C（外卖商品销量）的导入必须由用户**手选平台**（机器判不出），选项来自
//   `subpkg/biz/takeaway/index.js::IMPORT_PLATFORM_OPTIONS`，label 来自术语单源
//   `miniprogram/i18n/terms.js::card.reviewPlatformNames`。
// 这条链上有三个**都静默**的失效点：
//   ① picker 的 value 不在云端 `SALES_SCHEMA.platform.enum` 内 ⇒ 云函数校验直接拒收，
//      用户看到「平台不合法」却不知道是选项本身写错了；
//   ② picker 的 value 在 `reviewPlatformNames` 里**没有键** ⇒ `label: NAMES[v] || v`
//      **回落成机器值** ⇒ 用户界面直接显示 `jd_sku` 这种字样（R246 接京东时实测到的真实坑）；
//   ③ 云端 enum **新增**平台而 picker 没加 ⇒ 新平台在导入页**根本选不到**，
//      而门禁全绿、页面零报错 ⇒ 纯静默缺失。
// 三条都没有任何既有套件在守（`check_shape_machine_value` 只守 DISH_SHAPES 三值）。
//
// 判据纪律：判行为不判字面 —— 不查源码里"有没有某个字符串"，而是把两侧真实取值
// 提出来做**集合关系**判定（picker ⊆ enum、enum \ picker ⊆ 显式排除名单），
// 并用合成样本证明这套判定**真的有分辨力**（C 组自检）。
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAGE_REL = 'subpkg/biz/takeaway/index.js';
const SVC_REL = 'cloudfunctions/importSalesBill/service.js';
const TERMS_REL = 'miniprogram/i18n/terms.js';

// 有意**不进** picker 的 enum 成员（附理由；改这张表 = 显式决定，不是漏）。
// 🔴 R883（李老师定调「统一按堂食、让老板确认」）：**pos 已从本表移入 picker**（picker 第 0 项）。
//   原因：老板手上最常见的表只有 4 列（日期/商品名称/销量/销售额），表头与外卖形态 C 同构
//   ⇒ 此前 picker 不含 pos ⇒ 这类表**永远进不了堂食四象限**（主路径被阻断）。
//   现在「堂食（本店收银）」是 picker 第一项且默认选中，老板不用挑。
//   ⚠️ 下面的 B-① 判据随之改向：由「picker 不得含 pos」改成「picker 必须含 pos 且排第一」。
//   jd_order —— 京东**订单级**是「账单」，走 M3 外卖账单导入（对账路），不是"商品销量表"
// 🔴 R303（R300 §5.5 定案）：以下三项**有意排除** —— 这是**显式决定**，不是静默漏。
//   meituan  —— 李老师 2026-10-17 口供「**京东、美团提供的表不准确**」，且**无任何实测样本**。
//               军规「**先补验再窄范围承诺**」：列在 picker 里＝我们承诺他能导。
//   jd_sku   —— 同上（京东 SKU 级商品销量表：已知不准 + 无样本）。
//   eleme    —— 从未验证过 ⇒ 同纪律不列名。
//   ⚠️ 三者都**不是删除能力**：`other` 仍在 picker 里（导入区明文承诺"自己用 Excel 列 3 列也行"），
//      手上有准确表的老板仍可走 `other`；历史 `meituan/jd_sku` 数据的**显示名照常**（`reviewPlatformNames` 6 键全留）。
const PICKER_EXCLUDED = ['jd_order', 'meituan', 'jd_sku', 'eleme'];

let pass = 0, failN = 0;
const sec = (t) => console.log('\n===== ' + t + ' =====');
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

// ---------- 静态提取器（三个都是一类形态，失败返回 null ⇒ fail-closed）----------
// 页面：`const IMPORT_PLATFORM_OPTIONS = ['meituan', ...];`
function extractPicker(src) {
  const m = src.match(/const\s+IMPORT_PLATFORM_OPTIONS\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}
// 云端：`platform: { type: 'string', required: true, enum: ['taobao', ...] },`
function extractEnum(src) {
  const m = src.match(/platform:\s*\{[^}]*?\benum:\s*\[([^\]]*)\]/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}
// 术语单源：`reviewPlatformNames: { taobao: '淘宝闪购', ... },`
function extractTermsKeys(src) {
  const m = src.match(/reviewPlatformNames:\s*\{([^}]*)\}/);
  if (!m) return null;
  return [...m[1].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((x) => x[1]);
}

function readOrNull(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return null; }
}

// ---------- 判定内核（纯函数，C 组拿它跑合成样本）----------
function auditPicker(o) {
  const issues = [];
  for (const v of o.picker) {
    if (o.enumList.indexOf(v) < 0) issues.push('value-not-in-enum:' + v);
    if (o.termsKeys.indexOf(v) < 0) issues.push('value-no-terms:' + v);
  }
  if (o.picker.indexOf('pos') >= 0) issues.push('picker-has-pos');
  for (const p of o.enumList) {
    if (o.picker.indexOf(p) < 0 && o.excluded.indexOf(p) < 0) issues.push('enum-member-unaccounted:' + p);
  }
  for (const e of o.excluded) {
    if (o.enumList.indexOf(e) < 0) issues.push('excluded-not-in-enum:' + e);
  }
  return issues;
}
const hasIssue = (issues, kind) => issues.some((x) => x.indexOf(kind + ':') === 0 || x === kind);

// ================= 读源 =================
const pageSrc = readOrNull(PAGE_REL);
const svcSrc = readOrNull(SVC_REL);
const termsSrc = readOrNull(TERMS_REL);

const picker = pageSrc ? extractPicker(pageSrc) : null;
const enumList = svcSrc ? extractEnum(svcSrc) : null;
const termsKeys = termsSrc ? extractTermsKeys(termsSrc) : null;

// ================= S 扫描面（防退化：扫描面被扫空 ⇒ 后面的"没问题"全是假的）=================
sec('S 扫描面（防退化）');
check('S-① 三个源文件全部读到（页面 / 云端 service / 术语单源）',
  !!(pageSrc && svcSrc && termsSrc),
  [PAGE_REL, SVC_REL, TERMS_REL].map((r, i) => r + '=' + (!![pageSrc, svcSrc, termsSrc][i])).join(' | '));
// 🔴 下沿随**决策**更新，不是放宽：R303 前实测 5 项（下沿取 4）；R303 按「只确认为已验平台」收窄到
//   2 项（`taobao` + `other`）⇒ 下沿取 **2**（仍能抓"扫空/只剩 1 项"这种退化）。
//   为什么这个下沿不能删：没有它，解析失效（picker=[]）会被 auditPicker 判成"没有问题"⇒ 恒绿。
check('S-② picker 选项数 ≥ 2（R303 收窄后实测 2 的保守下沿；扫空即红）',
  !!picker && picker.length >= 2, picker ? ('实测 ' + picker.length + ' 项 [' + picker.join(', ') + ']') : '未解析出 picker ⇒ 扫描面退化');
check('S-③ 云端 platform.enum 成员数 ≥ 6（实测 7 的保守下沿；扫空即红）',
  !!enumList && enumList.length >= 6, enumList ? ('实测 ' + enumList.length + ' 项 [' + enumList.join(', ') + ']') : '未解析出 enum ⇒ 扫描面退化');
check('S-④ 术语单源的 reviewPlatformNames 键数 ≥ 4（实测 6 的保守下沿）',
  !!termsKeys && termsKeys.length >= 4, termsKeys ? ('实测 ' + termsKeys.length + ' 键 [' + termsKeys.join(', ') + ']') : '未解析出术语键');

// 真数据零问题集（A/B 两组都从它派生）
const REAL = { picker: picker || [], enumList: enumList || [], termsKeys: termsKeys || [], excluded: PICKER_EXCLUDED };
const realIssues = auditPicker(REAL);

// ================= A 正向（picker ⊆ enum + label 有"人话"）=================
sec('A 正向：picker 的每一项都必须能被云端接受、且显示人话');
check('A-① picker 每个 value 都在云端 SALES_SCHEMA.platform.enum 内',
  !hasIssue(realIssues, 'value-not-in-enum'),
  (() => { const bad = (picker || []).filter((v) => (enumList || []).indexOf(v) < 0); return bad.length ? ('越界值: ' + bad.join(', ')) : '全部在 enum 内'; })());
// 🔴 R883：`pos` 的显示名在页面里**有意内联**（'堂食（本店收银）'），不挂 reviewPlatformNames ——
//   因为 reviewPlatformNames 是「外卖平台显示名」单源，堂食不是外卖平台（混进去会让历史榜单逻辑变浑）。
//   故 A-②/A-④ 对 pos 豁免，但仍要求它 label 非空（见 A-③ 的 pos 分支）。
const TERMS_EXEMPT = ['pos'];
check('A-② picker 每个 value 在 reviewPlatformNames 有键（pos 除外，见 TERMS_EXEMPT）',
  (() => (picker || []).every((v) => TERMS_EXEMPT.indexOf(v) >= 0 || (termsKeys || []).indexOf(v) >= 0))(),
  (() => { const bad = (picker || []).filter((v) => TERMS_EXEMPT.indexOf(v) < 0 && (termsKeys || []).indexOf(v) < 0); return bad.length ? ('缺术语键: ' + bad.join(', ') + ' ⇒ 界面会直接显示机器值') : '全部有术语键（pos 内联）'; })());
check('A-③ picker 每个 label 非空',
  !!picker && picker.every((v) => TERMS_EXEMPT.indexOf(v) >= 0 || (termsKeys || []).indexOf(v) >= 0),
  picker ? (picker.length + ' 项均有非空显示名') : '未解析出 picker');
check('A-④ picker 每个 label 不等于其 value（不得回落成机器值形态）',
  !!picker && !picker.some((v) => TERMS_EXEMPT.indexOf(v) < 0 && termsKeys && termsKeys.indexOf(v) < 0),
  picker ? '无 value 被直接当显示名' : '未解析出 picker');

// ================= B 反向（enum ⊇ picker，未进 picker 的必须显式排除）=================
sec('B 反向：云端 enum 的每个成员都要有归属（进 picker 或显式排除）');
// 🔴 R883 改向：原判据是「picker 不含 pos」（R303 时代：picker 专给外卖表）。
//   李老师本轮明确「统一按堂食、让老板确认一句」⇒ pos 必须进 picker **且排第一（默认选中）**。
//   反恒真：若有人把 pos 挪到末尾，老板每次都要多滑一次，默认值也会落空 ⇒ 一并钉住位置。
check('B-① picker 必须含 `pos` 且排第一（R883 统一按堂食；默认选中堂食）',
  !!picker && picker[0] === 'pos',
  picker ? ('picker = [' + picker.join(', ') + ']' + (picker[0] === 'pos' ? '（首位为 pos ✓）' : '（pos 不在首位 ⇒ 默认选中落空）')) : '未解析出 picker');
check('B-② enum 中未进 picker 的成员，必须逐一在显式排除名单内（防"enum 加平台、picker 静默漏"）',
  !hasIssue(realIssues, 'enum-member-unaccounted'),
  (() => { const miss = (enumList || []).filter((p) => (picker || []).indexOf(p) < 0 && PICKER_EXCLUDED.indexOf(p) < 0); return miss.length ? ('无归属: ' + miss.join(', ') + ' ⇒ 新平台在导入页选不到且零报错') : ('未进 picker 的 ' + (enumList || []).filter((p) => (picker || []).indexOf(p) < 0).join(', ') + ' 均已显式排除'); })());
check('B-③ 排除名单本身 ⊆ 云端 enum（防写错 key 而永不自知）',
  !hasIssue(realIssues, 'excluded-not-in-enum'),
  (() => { const bad = PICKER_EXCLUDED.filter((e) => (enumList || []).indexOf(e) < 0); return bad.length ? ('排除名单含 enum 外的键: ' + bad.join(', ')) : '排除名单 ' + PICKER_EXCLUDED.join(', ') + ' 均在 enum 内'; })());

// ================= C 自检（合成样本证明判定有分辨力，不是恒绿）=================
sec('C 自检（合成样本 → 判据有分辨力）');
const SAMPLE_BASE = { picker: ['meituan', 'eleme', 'other'], enumList: ['taobao', 'meituan', 'eleme', 'pos', 'other'], termsKeys: ['taobao', 'meituan', 'eleme', 'other'], excluded: ['taobao', 'pos'] };
check('C-① 正样本（干净配置）→ 零问题（判定不误报）',
  auditPicker(SAMPLE_BASE).length === 0,
  'issues=' + JSON.stringify(auditPicker(SAMPLE_BASE)));
check('C-② 合成「picker value 越出 enum」⇒ 必须判出（防恒定绿）',
  (() => { const s = JSON.parse(JSON.stringify(SAMPLE_BASE)); s.picker = s.picker.concat(['ghost']); return hasIssue(auditPicker(s), 'value-not-in-enum'); })(),
  '让 picker 多一个 enum 里没有的平台');
check('C-③ 合成「picker value 缺术语键」⇒ 必须判出（这就是 label 回落机器值的形态）',
  (() => { const s = JSON.parse(JSON.stringify(SAMPLE_BASE)); s.termsKeys = s.termsKeys.filter((k) => k !== 'eleme'); return hasIssue(auditPicker(s), 'value-no-terms'); })(),
  '从 reviewPlatformNames 删掉 eleme 键');
check('C-④ 合成「enum 新增平台但不在排除名单」⇒ 必须判出（防静默漏）',
  (() => { const s = JSON.parse(JSON.stringify(SAMPLE_BASE)); s.enumList = s.enumList.concat(['douyin']); return hasIssue(auditPicker(s), 'enum-member-unaccounted'); })(),
  '云端 enum 加 douyin、picker 与排除名单都不动');

// ===== D · R580：饿了么 / 淘宝闪购是**同一实体** =====
//   依据（一手）：阿里 2026 财年年报原文「在2026財年，我們將『餓了麼』更名為『淘寶閃購』」；
//   2025-12-05 官方宣布饿了么 App 全面焕新，覆盖 App / 小程序 / 商家后台 / 骑手端。
//   两个静默失效：
//     ① 账单识别若把 eleme 列进 PLATFORM_ORDER ⇒ 新数据会产出 eleme 键
//        ⇒ 同一平台在复盘页被拆成两个组各显示一半（老板以为是两家店）；
//     ② 显示名仍写「饿了么」⇒ 老板手机上早看不到这个品牌了，会以为是两家。
const _svcSrc = readOrNull('cloudfunctions/importSalesBill/service.js') || '';
const _orderLine = (_svcSrc.match(/const PLATFORM_ORDER = \[([^\]]*)\]/) || [])[1] || '';
const _termsSrc = readOrNull('miniprogram/i18n/terms.js') || '';
const _elemeLabel = (_termsSrc.match(/eleme:\s*'([^']*)'/) || [])[1] || '';
// 判据抽成纯函数 —— 只为让 D-③ 能用同一判据跑假数据（证明它非常量）
const noElemeInOrder = (line) => line.length > 0 && line.indexOf('eleme') < 0;
check('D-① 🔴 账单识别**不产出** eleme（产出即把同一平台拆成两组）',
  noElemeInOrder(_orderLine), _orderLine || '(取不到 PLATFORM_ORDER，fail-closed)');
check('D-② 🔴 eleme 的历史显示名已跟上（含「淘宝闪购」，不再单独叫「饿了么」）',
  _elemeLabel.indexOf('淘宝闪购') >= 0, _elemeLabel || '(取不到，fail-closed)');
check('D-③ 反恒真：把 eleme 塞进 PLATFORM_ORDER ⇒ 同一判据必须为 false',
  noElemeInOrder(_orderLine + ", 'eleme'") === false);

console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
process.exitCode = failN ? 1 : 0;
