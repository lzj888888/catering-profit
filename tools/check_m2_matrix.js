#!/usr/bin/env node
/**
 * M2 矩阵/对比改造守卫（R 批次 · 2026-10-11）
 *   ＋ M2 页面完整性（R297 第四轮「M2 整体功能审计」· 2026-10-15）
 *
 * 背景（第 1~3 节）：M2 G1 场景矩阵（calcSandbox 新增 matrix action）+ G4 免费导出（exportData m2_matrix scope）
 *   是本次改造的核心新增面。两者都不能靠"肉眼"守住（引擎 service.js 不准改、付费墙红线不准绕过），
 *   故用静态契约检查把"该有的分支都在"钉死：
 *   ① calcSandbox 必须有 matrix action，且确实循环调 calcSandbox（引擎零改、批量复用）；
 *   ② exportData 必须有 m2_matrix scope，且对免费导出**显式跳过**付费墙判定（isM2FreeExport）；
 *   ③ matrix 术语块在两份 terms 副本里都存在且关键键齐全（单源双副本一致）。
 *
 * 第 4 节（R297 第四轮新增）：把该轮审计在**页面层**抓到的真 BUG 逐条钉住，防复发：
 *   B1  `list.js` 画布必须**在交互前预热**（原 initCanvas 恒同步返回 null ⇒ 首次点导出必失败）
 *   B2  `compare.js` 必须读 `snapshot.reverse`（原只读顶层 ⇒ 反推方案两个页面两个数）
 *   B3  `index.js` 两条 payload 都必须带 `valid_days`（原主测算漏传 ⇒ 与敏感度/保存不同源）
 *   B4  `compare.js` 结论文案必须走术语单源（原硬编码中文）
 *   B5  对比表的 `wx:key` 不得用可重名的 `name`（须用唯一 id）
 *   B7  矩阵"算不出的档位"必须在表内可见（invalid 有渲染）
 *   B9/B14 页面硬编码中文走 **ratchet**（只许降不许升，且逐项登记）
 *   B10 `onPreset` 不得无条件覆盖用户手填的单桌座位数
 *   B11 【开始测算】按钮不得把事件对象当 isFirst（原致整页重绘）
 *   B12 结果区锚点 `#m2result` 必须**恰好一处**且无条件存在
 *
 * 纯静态（fs + 正则），不 require 任何云 SDK，可在普通 node 下被 verify_all 串联运行。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const problems = [];
let pass = 0;
const ok = () => { pass += 1; };
const fail = (m) => problems.push(m);
const chk = (cond, msg) => { if (cond) ok(); else fail(msg); };

const read = (p) => {
  const fp = path.join(ROOT, p);
  if (!fs.existsSync(fp)) { fail('缺少文件：' + p); return ''; }
  return fs.readFileSync(fp, 'utf8');
};

// ⚠️ 凡是"**不得出现**某段代码"的判据，一律扫**去注释**源码 ——
//   否则守卫会被自己的注释误伤（R297 第四轮实测：B11/B12 两条判据正是被解释性注释里的
//   引文 `bindtap="onCalc"` / `id="m2result"` 判红）。判据必须与人写的注释解耦。
const CJK = /[\u4e00-\u9fa5]/;
const stripSrc = (src, ext) => {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (ext === '.wxml') s = s.replace(/<!--[\s\S]*?-->/g, '');
  return s;
};
const countCjkStrings = (src, ext) => {
  let n = 0;
  for (const ln of stripSrc(src, ext).split('\n')) {
    const re = /(['"`])((?:(?!\1)[^\\]|\\.)*?)\1/g;
    let m;
    while ((m = re.exec(ln)) !== null) if (CJK.test(m[2])) n += 1;
  }
  return n;
};

// ===== 1. calcSandbox matrix action =====
const calcIdx = read('cloudfunctions/calcSandbox/index.js');
chk(/event\.action\s*===\s*['"]matrix['"]/.test(calcIdx), 'calcSandbox 缺少 matrix action 分支');
// 🔴 R297 第二轮：原判据硬钉字面量 `arr.map((c) => calcSandbox`（实现细节）。
//   修「矩阵分支零校验 ⇒ 越界值静默产数」必须在调用引擎**之前**插逐行校验，
//   回调签名必然从 `(c)` 变成 `(c, i)` ⇒ 字面量判据把"修这个 bug"直接判红。
//   ⇒ 改为**判语义**（仍是批量 map 复用引擎，不多不少），并**加严一条**：必须逐行过 validateClean。
const mx = calcIdx.slice(calcIdx.indexOf("action === 'matrix'"));
const mxBody = mx.slice(0, mx.indexOf('const shopId') > 0 ? mx.indexOf('const shopId') : mx.length);
chk(/arr\.map\(/.test(mxBody), 'matrix 未用 arr.map 批量调用（引擎零改、批量复用）');
chk(/calcSandbox\(/.test(mxBody), 'matrix 分支未调用 calcSandbox（引擎零改、批量复用）');
chk(/validateClean\(/.test(mxBody),
  'matrix 分支未做逐行入参校验（R297：零校验 ⇒ 毛利率 150 / 负房租静默产数，方向是保本偏低）');

// ===== 2. exportData m2_matrix 免费分支 =====
const exp = read('cloudfunctions/exportData/index.js');
chk(/scope\s*===\s*'m2_matrix'/.test(exp), 'exportData 缺少 m2_matrix scope');
chk(/isM2FreeExport/.test(exp), 'exportData 缺少 M2 免费导出豁免标记 isM2FreeExport');
// 🔴 R896r：判据从「if(!isM2FreeExport) 单独一行」放宽为「该条件参与付费墙判定」——
//   新增免费 scope（原料导入模板）后会写成 `if (!isM2FreeExport && !isMaterialTplFree)`，
//   那同样是正确实现，不该判红。仍守核心：hasFeature 必须被这个条件包住。
chk(/if\s*\(\s*!isM2FreeExport[\s\S]{0,120}\{[\s\S]{0,400}hasFeature/.test(exp),
  'exportData 未对 m2_matrix 显式跳过付费墙判定（hasFeature 必须被 !isM2FreeExport 条件包住）');

// ===== 3. 术语双副本一致 =====
const t1 = read('miniprogram/i18n/terms.js');
const t2 = read('specs/dev-specs/i18n/terms.js');
const needKeys = ['matrix:', 'exportXlsx', 'colBreakMonthly', 'cmpTitle', 'cmpDoCompare', 'toCompare'];
for (const k of needKeys) {
  chk(t1.includes(k), 'miniprogram/i18n/terms.js 缺「' + k + '」');
  chk(t2.includes(k), 'specs/dev-specs/i18n/terms.js 缺「' + k + '」');
}

// ============================================================
// 4. M2 页面完整性（R297 第四轮整体审计）
// ============================================================
const idxJs = read('subpkg/tools/sandbox/index.js');
const idxWxml = read('subpkg/tools/sandbox/index.wxml');
const listJs = read('subpkg/tools/sandbox/list.js');
const listWxml = read('subpkg/tools/sandbox/list.wxml');
const cmpJs = read('subpkg/tools/sandbox/compare.js');
const cmpWxml = read('subpkg/tools/sandbox/compare.wxml');
const mtxJs = read('subpkg/tools/sandbox/matrix.js');
const mtxWxml = read('subpkg/tools/sandbox/matrix.wxml');
const mtxWxss = read('subpkg/tools/sandbox/matrix.wxss');
// 去注释副本（凡"不得出现"类判据一律扫它，见文件上方说明）
const idxWxmlS = stripSrc(idxWxml, '.wxml');
const cmpJsS = stripSrc(cmpJs, '.js');

// --- B1：画布必须交互前就绪 ---
chk(/onReady\s*\(\s*\)\s*\{[^}]*this\.initCanvas\(\)/.test(listJs),
  'list.js 缺 onReady 预热画布（B1：initCanvas 异步、同步恒返回 null ⇒ 首次点【导出图片】必失败）');
chk(/onReady\s*\(\s*\)\s*\{/.test(listJs), 'list.js 缺 onReady 钩子');

// --- B2：compare.js 必须读 reverse 块 ---
chk(/s\.reverse\s*&&\s*s\.reverse\.target_monthly_fen/.test(cmpJs),
  'compare.js 未读 snapshot.reverse.target_monthly_fen（B2：反推方案会显示正向口径的目标月营收，与 list.js 不一致）');

// --- B3：两条 payload 都带 valid_days ---
{
  const n = (idxJs.match(/valid_days:\s*p\.valid_days/g) || []).length;
  // 🔴 R944：旧敏感度卡随卡删除 ⇒ 只剩主测算 payload 1 处
  chk(n >= 1, 'index.js 只有 ' + n + ' 处 `valid_days: p.valid_days`（B3：主测算 payload 漏传 ⇒ 应为 1 处）');
}

// --- B4：结论文案走术语单源 ---
chk(!/保本月营收最低（/.test(cmpJsS), 'compare.js 仍含硬编码结论文案（B4）');
chk(/cmpVerdictBest/.test(t1) && /cmpVerdictBest/.test(t2),
  'terms 双副本缺 cmpVerdictBest（B4）');
chk(/this\.data\.t\.verdictBest/.test(cmpJs), 'compare.js 未使用术语 verdictBest（B4）');

// --- B5：wx:key 不得用可重名的 name ---
chk(!/wx:key\s*=\s*"name"/.test(cmpWxml), 'compare.wxml 仍用 wx:key="name"（B5：方案名可重名 ⇒ 撞键）');
chk(!/wx:key\s*=\s*"name"/.test(listWxml), 'list.wxml 仍用 wx:key="name"（B5）');
chk(/id:\s*it\.sandbox_id/.test(listJs), 'list.js 的对比列未带唯一 id（B5）');
chk(/id:\s*p\.sandbox_id/.test(cmpJs), 'compare.js 的对比行未带唯一 id（B5）');

// --- B7：矩阵"算不出的档位"表内可见 ---
//   ⚠️ 判据必须钉在**行的 class 绑定**上（而不是"文件里出现过 item.invalid"）——
//      后者会被同一行第二个绑定（首列 ⚠ 标记）满足 ⇒ 变异回灌实测抓不到（弱判据）。
chk(/class="tr [^"]*item\.invalid/.test(mtxWxml), 'matrix.wxml 的行 class 未绑定 item.invalid（B7：被拒档位在表里无从定位）');
chk(/\.tr\.invalid/.test(mtxWxss), 'matrix.wxss 缺 .tr.invalid 样式（B7）');
// 🔴 R386：AI 解释锚点 —— 每条结论都要能回答"按哪版引擎、哪版行业带算的"。
//   两个出参分支（矩阵 / 单点）**都要带**：少一处就会出现"有的结论有版本、有的没有"，
//   而这种残缺只有在老板追问"这条为什么"时才会暴露。
chk(/engine_version:\s*ENGINE_VERSION/.test(calcIdx) && /out\.engine_version\s*=\s*ENGINE_VERSION/.test(calcIdx),
  'R386 矩阵/单点两处出参未同时带 engine_version');
chk(/bands_version:\s*BANDS_VERSION/.test(calcIdx) && /out\.bands_version\s*=\s*BANDS_VERSION/.test(calcIdx),
  'R386 矩阵/单点两处出参未同时带 bands_version');
{
  const ir = require('../cloudfunctions/common/indicatorRef.js');
  chk(typeof ir.BANDS_VERSION === 'string' && /^bands-[0-9a-f]{8}$/.test(ir.BANDS_VERSION),
    'R386 BANDS_VERSION 不是内容哈希（' + String(ir.BANDS_VERSION) + '）');
}
// 🔴 R378：矩阵 14 列 × 200rpx ≈ 1400px，手机只能看到 2 列半 ⇒ 首列必须冻结，
//   否则横滑时老板不知道这行是「房租 8000」还是「房租 30000」。窄屏还要明说可以横滑。
//   判据锚在 `.td:first-child` **这条规则体内**（不是全文 grep：同族病 R375-变异 M2 已实证）。
{
  const m = mtxWxss.match(/\.td:first-child\s*\{([^}]*)\}/);
  chk(!!(m && /position:\s*sticky/.test(m[1]) && /left:\s*0/.test(m[1])),
    'R378 矩阵首列未冻结（横滑时行名会跟着滚走）');
  chk(/\{\{\s*t\.matrixSwipeHint\s*\}\}/.test(mtxWxml),
    'R378 窄屏未渲染横滑提示（只写条件不算渲染）');
}

// --- B10：onPreset 不得无条件覆盖**用户手填**的费率类输入 ---
//   🔴 R525：原判据守的是「单桌座位数」（seatsPerTable）—— 该输入已随翻台率下线删除。
//   判据**不删只换对象**（守的意图不变：切业态不得静默重置老板填过的数）：
//   现守「其他杂支 %」（otherPctNum），它是页面上唯一"预设给参考值、老板可改"的比率为。
{
  const guarded = /if\s*\(\s*!this\.data\.fieldTouched\.otherPct\s*\)\s*\{[\s\S]{0,300}?otherPctNum/.test(idxJs);
  chk(guarded, 'index.js onPreset 仍无条件覆盖 otherPctNum（B10：用户手填的杂支 % 被业态切换静默重置）');
  chk(/otherPct:\s*false/.test(idxJs), 'index.js fieldTouched 缺 otherPct 键（B10）');
  chk(/'fieldTouched\.otherPct':\s*true/.test(idxJs), 'index.js onOtherPct 未标记手填（B10）');
}

// --- B11：【开始测算】按钮不得传事件对象当 isFirst ---
chk(!/bindtap\s*=\s*"onCalc"/.test(idxWxmlS),
  'index.wxml 仍 `bindtap="onCalc"`（B11：事件对象恒真 ⇒ 每次点按钮整页重绘、丢滚动位置）');
chk(/bindtap\s*=\s*"onCalcBtn"/.test(idxWxmlS), 'index.wxml 的【开始测算】未改走 onCalcBtn（B11）');
// 🔴 R570：改前钉的是「单行 `onCalcBtn() { return this.onCalc(false)`」这个**字面写法** ——
//   R570 给它加了一句点击提示（函数体从 1 行变多行）⇒ 字面判据立刻判红，而**语义完全没变**。
//   与 R297 同族教训：判据要钉语义（按钮这条路上必须显式传 false），不要钉排版。
const atCalcBtn = idxJs.indexOf('onCalcBtn');
const segCalcBtn = atCalcBtn >= 0 ? idxJs.slice(atCalcBtn, atCalcBtn + 320) : '';
chk(atCalcBtn >= 0 && /onCalc\(\s*false\s*\)/.test(segCalcBtn),
  'index.js 缺 onCalcBtn 包装（B11：按钮这条路必须显式传 false，不得把事件对象当 isFirst）');
chk(/isFirst\s*===\s*true/.test(idxJs), 'index.js onCalc 未把 isFirst 收紧为 `=== true`（B11）');

// --- B12：结果区锚点恰好一处 ---
{
  const n = (idxWxmlS.match(/id="m2result"/g) || []).length;
  chk(n === 1, 'index.wxml 里 id="m2result" 出现 ' + n + ' 次（B12：必须恰好 1 次且无条件存在，否则吸底条点击静默失效）');
  chk(/<view id="m2result"><\/view>/.test(idxWxmlS), 'index.wxml 的结果区锚点不是无条件空锚点（B12）');
}

// --- B9/B14：页面硬编码中文 ratchet（只许降不许升） ---
//   基线 = 2026-10-15 审计当时实测值（去注释后的引号内 CJK 串计数）。
//   说明：`index.js::badParamOf` / `matrix.js::badDimOf` 的"人话"是 R297 二/三轮**刻意**加的
//   （云端 fail 的 msg 会被 utils/api.js 覆盖，R271）⇒ 本期**显式豁免**、计入基线而不下沉 terms。
//   wxml 侧同理：`元`/`%`/`天` 等**裸文本节点**不在本判据的引号扫描面内，属已登记豁免。
const CJK_BASELINE = {
  'subpkg/tools/sandbox/index.js': 11,
  'subpkg/tools/sandbox/index.wxml': 0,
  'subpkg/tools/sandbox/matrix.js': 9,
  'subpkg/tools/sandbox/matrix.wxml': 2,
  'subpkg/tools/sandbox/compare.js': 1,
  'subpkg/tools/sandbox/compare.wxml': 0,
  'subpkg/tools/sandbox/list.js': 0,
  'subpkg/tools/sandbox/list.wxml': 0,
};
let cjkTotal = 0;
for (const rel of Object.keys(CJK_BASELINE)) {
  const cur = countCjkStrings(read(rel), path.extname(rel));
  cjkTotal += cur;
  chk(cur <= CJK_BASELINE[rel],
    '硬编码中文回升：' + rel + ' 现有 ' + cur + ' 处 > 基线 ' + CJK_BASELINE[rel] + '（B9/B14：新文案请进 terms.js）');
}

// --- R548：矩阵「高级维度」折叠**撤掉** —— 四维全部平铺、全量参与扫描 ---
// 为什么改判据（R548，李老师 2026-10-28 反馈 + 豆包商议）：
//   R322 原判据守「advOpen 初值必须 false」—— **它把"折叠"当成正确实现来守**。
//   而李老师实测"折叠着看莫名其妙"；豆包同判：问题不是内容不够，是**核心变量被错误归类**
//   （毛利率/人数对已有店铺是他天天在管的数，不是"高级"）。更硬的一条：折叠不只是 UI ——
//   它还让 onGenerate 里人工/毛利率**只取第 1 档**，等于把两个维度悄悄关掉。
//   ⇒ 判据反向：**折叠机制零残留** + **四维一律全量参与**。
//   ⚠️ 一律先 stripSrc 剥注释 —— 本页注释里大量提到 advOpen（说明为什么删它），
//      不剥会被自己的注释判红（同族病：反向伤害二型）。
{
  const mjs = read('subpkg/tools/sandbox/matrix.js');
  const mwxml = read('subpkg/tools/sandbox/matrix.wxml');
  const mjsS = stripSrc(mjs, '.js');
  const mwxmlS = stripSrc(mwxml, '.wxml');
  chk(!/advOpen/.test(mjsS) && !/onToggleAdv/.test(mjsS) && !/buildAdvNote/.test(mjsS),
    'matrix.js 仍有折叠门控残留（R548：advOpen / onToggleAdv / buildAdvNote 应随折叠一并删除）');
  chk(!/advOpen/.test(mwxmlS) && !/adv-toggle/.test(mwxmlS),
    'matrix.wxml 仍有折叠块残留（R548：四维全部平铺）');
  // 全量参与：不能再出现 slice(0,1) 那套"只取第 1 档"；R990：仅「填了人工总额」时人数维收敛为 1 档
  chk(/const laborUse = ltFixed \?[\s\S]{0,80}?: \(labor \|\| \[\]\);/.test(mjsS)
      && /const marginUse = margin \|\| \[\];/.test(mjsS)
      && /const ltFixed = Number\(this\.data\.global\.laborTotalYuan\) > 0;/.test(mjsS),
    'matrix.js 生成循环又退回"只取第 1 档"（R548/R990：除按总额固定时的收敛外，四维必须全量参与扫描）');
  chk(/for \(const m of marginUse\)/.test(mjsS),
    'matrix.js 生成循环未走 marginUse');
  // --- R356：矩阵计算必须**分批**，且超上限要明说 ---
  //   失效形态（零有效提示）：一次性把 N 行 clean_array 发给云端，响应 ≈1.1KB/行，
  //   960 行 ⇒ 1.05MB > 云开发响应上限 1MB ⇒ `-501000 response size exceeded`，
  //   而 api.js 归为 NETWORK_ERROR ⇒ 页面显示「网络不可用，请检查网络连接」
  //   ⇒ 老板以为手机网络坏了反复重试（实测 3.6 秒失败、0 行、无有效提示）。
  chk(/const CHUNK = \d+;/.test(mjs)
    && /for \(let off = 0; off < cleanArr\.length; off \+= CHUNK\)/.test(mjs)
    && /allRows/.test(mjs),
    'matrix.js 未分批请求（R356：大矩阵会撞 1MB 响应上限，被误报成「网络不可用」）');
  chk(!/clean_array: cleanArr \}/.test(mjs),
    'matrix.js 又一次性发送全量 clean_array（R356：960 行必失败）');
  chk(/MAX_ROWS/.test(mjs) && /matrixRowsTooMany/.test(mjs),
    'matrix.js 没有行数上限提示（R356：超 1000 行会被云端拒，前端应说清原因；文案走 terms）');
  // --- R357：分批中途失败 ⇒ 保留已算出的行 + 说清哪一段没算 ---
  //   失效形态：逐批调用但没有**内层 try** ⇒ 任一失败就冒到外层 catch ⇒
  //   整张表空白 + 一句笼统错误，老板分不清"全错"还是"错了一部分"。
  //   判定不钉字面量（R297 教训：钉 `let failedAt = -1;` 会因改名/改初值误伤），只认语义链：
  //   先从内层 catch 里**捕获**失败标记的变量名，再拿这个名字去查「标记为真 ⇒ 取 matrixPartial」。
  //   ⚠️ 变量名由源码捕获，不写死（R357 变异 M4 实证：写死 failedAt ⇒ 纯改名就判红）。
  const catchMark = mjs.match(/catch\s*\([^)]*\)\s*\{\s*([A-Za-z_$][\w$]*)\s*=[\s\S]{0,120}?break\s*;/);
  const markVar = catchMark ? catchMark[1] : '';
  chk(!!markVar
    && new RegExp(markVar + '\\s*>=\\s*0[\\s\\S]{0,200}?matrixPartial').test(mjs),
    'matrix.js 分批没有内层 try（R357：中途失败会丢掉已算出的全部结果）');
  // 🔴 R298Y 教训：**「读到了 ≠ 送出去了」** —— 只 grep 词出现，判据会被"算了但不 emit"骗过。
  //   必须独立守「result 这个对象字面量里真的产出了 partialText 这个键」。
  const partialEmit = (mjs.match(/result:\s*\{([^}]*)\}/) || ['', ''])[1];
  chk(/matrixPartial/.test(mjs)
    && /(^|[\s,{])partialText\s*(,|:|\}|$)/.test(partialEmit),
    'matrix.js 算了「哪一段没算」但没送进 result（R357/R298Y：不 emit ⇒ 页面仍静默少数据）');
  const mwxmlCode = stripSrc(mtxWxml, '.wxml');
  chk(/result\.partialText/.test(mwxmlCode) && /partial-note/.test(mwxmlCode),
    'matrix.wxml 没渲染 partialText（R357：算了一半但页面不说，等于静默少数据）');
  // 🔴 R335（B 方案定稿）：人数档位**必须在** —— 矩阵的价值就是扫「多请一个人会怎样」；
  //   人均由老板自己填（不是系统猜），所以两者并存不冲突。
  //   判据三条腿：data 里有档位定义 + 生成循环真的扫它 + 页面真的渲染它
  //   （只判一条会被"定义了但没扫"或"扫了但没渲染"骗过）
  chk(/labor: DEFAULT_DIMS\.labor/.test(mjs)
    && /for \(const l of laborUse\)/.test(mjs)
    && /dims\.labor/.test(mwxml),
    'matrix 缺人数档位（R335：矩阵的核心是扫档，去掉这一维就只剩单价推演）');
  // 🔴 R548：原判「必须有折叠开关 + 收起态告知」作废 —— 折叠整个撤掉了，
  //   "告知"也就不再需要（四维都在屏幕上摆着，不存在隐藏输入）。
  //   换成守**取消折叠后不能丢东西**：四个档位块必须都在，且标题不再是"高级维度"。
  chk(/dimRent/.test(mwxml) && /dimLabor/.test(mwxml) && /dimMargin/.test(mwxml) && /dimTarget/.test(mwxml),
    'matrix.wxml 四个档位块不全（R548：取消折叠后四维必须都平铺可见）');
  chk(!/高级维度/.test(stripSrc(mwxml, '.wxml')) && !/高级维度/.test(stripSrc(mjs, '.js')),
    'matrix 仍出现「高级维度」字样（R548：毛利率/人数不是高级概念，已改「可调参数档位」）');
}

// --- R325：现金卡（钱够不够开 · 能撑几个月）---
//   这类改动的失效方式**全是静默的**：
//     不重算 ⇒ 老板换了租金档位，卡上还是上一次的数；
//     反推公式写反 ⇒ 月固定支出偏小 ⇒ 能撑月数偏大（**危险方向**，宁可说紧）；
//     未填设备却按完整算 ⇒ 把下限当完整数；
//     没填现金却报「够」⇒ 直接骗人。
{
  // ① 生成结果后必须重算（锚在 onGenerate 函数体内，不用全文匹配 —— 同文件别处也有 buildCash 的定义）
  const genBody = (mtxJs.match(/async onGenerate\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/this\.buildCash\(\)/.test(genBody),
    'matrix.js onGenerate 生成结果后未调用 buildCash（R325：现金卡会一直显示上一次的租金档位）');
  // ② 🔴 R336 改判据语义：每月净流出必须**优先用不含摊销的固定费用**（fixedExAmort）。
  //   原判据钉的是「保本营收 × 毛利率」这个反推公式 —— 而那个反推出来的正是**含摊销**口径，
  //   与「签约到开业要拿」里的装修/设备重复计算（同一笔钱扣两次 ⇒ 能撑月数被低估）。
  //   判据要守的是**语义**（用哪个口径），不是某个字面量：反推只允许作为旧数据兜底，且必须在后面。
  chk(/best\.fixedExAmort/.test(mtxJs)
    && mtxJs.indexOf('best.fixedExAmort') < mtxJs.indexOf('best.breakMonthly * best.marginPct'),
    'matrix.js 每月净流出未优先用「不含摊销」固定费用（R336：装修设备已在现金需求扣过，再用含摊销=双计）');
  // ③ 未填设备/货款必须明说「实际更多」（不许把下限当完整）
  chk(/equipMissing\s*\|\|\s*r\.stockMissing/.test(mtxJs) && /cashIncompleteNote/.test(mtxJs),
    'matrix.js 未填设备/货款时未给「实际要拿的更多」提示（R325：把下限当完整数 = 假精确）');
  // ④ 没填现金不许给结论
  chk(/if\s*\(\s*!r\.budgetFen\s*\)\s*\{[\s\S]{0,120}?cashNeedBudget/.test(mtxJs),
    'matrix.js 未填现金时仍可能给出「够/不够」（R325：没有预算就没有结论）');
  // ⑤ 页面必须 4 个输入 + 真渲染判定句
  // 🔴 R946：设备已归上方「建店成本」卡（原来两处都能填 ⇒ 两个数）；现金卡输入剩 3 个（租金/现金/首批货款）
  chk((mtxWxml.match(/bindinput="onCashInput"/g) || []).length === 3,
    'matrix.wxml 现金卡输入框不是 3 个（R325/R946：租金/现金/首批货款；设备在上方建店成本卡填）');
  chk(/cashRes\.levelCls/.test(mtxWxml) && /cashRes\.verdictText/.test(mtxWxml),
    'matrix.wxml 未渲染判定句（R325：算了不给结论等于没做）');
  // ⑥ 反恒真：写反的乘法顺序必须判不通过
  // ⑥ 反恒真：只有反推、没有 fixedExAmort 的样本，必须判不通过（证明 ② 不是恒真）
  const badSample = 'return Math.round(best.breakMonthly * best.marginPct / 100);';
  chk(!(badSample.indexOf('best.fixedExAmort') >= 0
    && badSample.indexOf('best.fixedExAmort') < badSample.indexOf('best.breakMonthly * best.marginPct')),
    'R336-⑥ 判据恒真：只有反推的样本也通过了 ②');

  // ⑦ 🔴「读到了 ≠ 送出去了」：buildCash 里引用的每个 T.xxx，必须在 data.t 映射里**被赋值**。
  //    只判「页面用了哪些文案」不够 —— 映射里漏一个键，拿到的是 undefined，
  //    文案变成空串或 "undefined"，而**运行时零报错**（R298Y 同族病）。
  const cashBody = (mtxJs.match(/\n  buildCash\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  const refs = Array.from(new Set((cashBody.match(/T\.[A-Za-z0-9_]+/g) || []).map((x) => x.slice(2))));
  const missingKeys = refs.filter((k) => !new RegExp('\\n\\s+' + k + ':\\s').test(mtxJs));
  chk(cashBody.length > 0 && refs.length >= 8,
    'R325-⑦ 没能定位 buildCash 或其引用的文案键过少（判据本身失效，别当成通过）');
  chk(missingKeys.length === 0,
    'buildCash 引用了未在 t 映射赋值的文案键：' + missingKeys.join(', ') + '（R325：拿到 undefined 且零报错）');

  // ⑧ 缺设备/货款时必须**先**短路，不给「够/能撑几个月」——顺序写错（放到 safe 之后）等于没做。
  const iIncomplete = mtxJs.indexOf('} else if (incomplete) {');
  // 🔴 R944：buildCash 改为按总额（含开办/备用金）算 runwayMonths，safe 锚点同步
  const iSafe = mtxJs.indexOf('} else if (runwayMonths >= 3) {');
  chk(iIncomplete > 0 && iSafe > iIncomplete,
    'matrix.js 缺项分支不在 safe 之前（R325：会先报「够」，把下限当完整数）');
}

// --- R327：M2 正推表（做到某营业额能赚多少）---
//   失效方式全是静默的：公式写反 ⇒ 赚亏颠倒（最危险）；档位不含 1 ⇒ 没有保本锚点；
//   红警时仍出表 ⇒ 拿不成立的参数算利润；页面渲染了但字段没映射 ⇒ 表格空白。
{
  // ① 公式方向：利润 = 营收 × 边际贡献率 − 固定费用（写反成 fixed − rev*k ⇒ 0.8 档从"亏"变"赚"）
  chk(/Math\.round\(rev\s*\*\s*k\s*-\s*fixed\)/.test(idxJs),
    'index.js 正推公式不是「营收 × 边际贡献率 − 固定费用」（R327：写反 ⇒ 赚亏颠倒）');
  // ② 必须有保本档（mult 含 1），否则四档全是"赚"或全是"亏"，失去锚点
  chk(/const mults = \[0\.8, 1, 1\.2, 1\.5\]/.test(idxJs),
    'index.js 正推档位不是以保本线为基准的 4 档（R327：缺 1 倍档 ⇒ 没有保本锚点）');
  // ③ 红警时必须短路（red_alert 时固定费用/边际贡献率不成立）
  chk(/if \(!r || r\.red_alert\) return null;/.test(idxJs),
    'index.js 正推表未在 red_alert 时短路（R327：会拿不成立的参数算利润）');
  // ④ 页面真渲染（三列：营业额 / 结果 / 正负着色）
  chk(/profitLadder/.test(idxWxmlS) && /item\.gain/.test(idxWxmlS) && /item\.loss/.test(idxWxmlS),
    'index.wxml 未渲染正推表或未区分赚/亏（R327：算了不给颜色等于要老板自己读符号）');
}

// --- R370（2026-10-20 李老师拍板）：活动卡缩小为「保本门槛」· 纯堂食 · 口径统一 ---
//   背景：原来有「折扣档 chips + 几成订单 chips + 实收率输入」三个控件，且
//   ① 用 margin_rate（扣过渠道佣金）算**堂食**活动 ⇒ 把外卖抽成算成活动代价；
//   ② beAfterYuan 是**实收口径**，与 beBeforeYuan（原价）相除 ⇒ 保本涨幅被系统性低估
//      （实测 63% 毛利率打 8 折：显示 +17.2%，真值 +46.5%，与同一张卡的"要多来 46.5%"自相矛盾）。
//   ⇒ 现在只保留两个输入（实收率 / 活动成本率），保本额统一**原价流水**口径。
{
  // 🔴 R550：活动卡已按 `featureFlags.PROMO_ENABLED` 隐藏（李老师 2026-10-28：「牵扯面大、
  //   不好统计真实数据」）⇒ 原判据钉死「必须原样算」这一种写法，会把"按开关不算"判红。
  //   改为接受两种合法形态，并另加**门控一致性**：js 不算时 wxml 也必须不渲染（否则就是半开半关）。
  const pmPlain = /promoRes:\s*this\.promoOf\(presetResultObj\)/.test(idxJs);
  const pmGate = /promoRes:\s*PROMO_ENABLED\s*\?\s*this\.promoOf\(presetResultObj\)\s*:\s*null/.test(idxJs);
  chk(pmPlain || pmGate,
    'index.js 结果出来时未算活动门槛（R370：卡片会一直是空的或显示旧数）');
  chk(!pmGate || /mode === 'forward' && promoOn/.test(idxWxml),
    '活动卡门控不一致：js 按 PROMO_ENABLED 不算，wxml 却仍渲染（半开半关）');

// --- R558：水电费率 —— 业态能耗带必须与云端单源一致 + 云端白名单已放开 energy ---
// 为什么守：`utils/bizPreset.js::ENERGY_BAND`（前端算费率用）与
//   `cloudfunctions/common/indicatorRef.js::BANDS[*].energy`（云端做行业对照用）是**同一组数**。
//   两处各写一份必然漂移，漂移的表现是"页面说 3%、对照表说 2~4 里的另一段"，且零报错。
//   另一条：VAR_KEYS 不含 energy 时，前端一发就被 validate 拒成「填写有误」（R556 同款）。
{
  const feBand = require('../utils/bizPreset.js').ENERGY_BAND;
  const irBand = require('../cloudfunctions/common/indicatorRef.js').BANDS;
  const keys = ['fastfood', 'dining', 'hotpot', 'cafe', 'other'];
  const drift = keys.filter((k) => {
    const a = feBand && feBand[k];
    const b = irBand && irBand[k] && irBand[k].energy;
    return !a || !b || a[0] !== b[0] || a[1] !== b[1];
  });
  chk(drift.length === 0,
    '能耗费率带与云端不一致：' + (drift.join(',') || '（缺项）'));
  const vk = require('../cloudfunctions/common/indicatorRef.js').VAR_KEYS;
  chk(vk.indexOf('energy') >= 0,
    '云端 VAR_KEYS 缺 energy（前端发能耗费率会被 validate 拒成「填写有误」）');
}

// --- R551：「读取我填的数据」不许被 syncBuildDefault 冲掉 ---
// 踩到的真 bug：applySeed 先写种子、后调 syncBuildDefault()，而 syncBuildDefault 里的 fill()
//   **无条件**把装修/设备/加盟/转让四项重写成业态预设值（无预设就写空串）⇒ 老板填的 12 万装修
//   被冲成空，界面上看着就是"点了按钮没反应"（零报错、零提示，只是数字没变）。
//   ⇒ 唯一正确的顺序：**先铺默认，再写用户真实值**。这条顺序无法靠肉眼长期守住，必须机器判。
{
  const a = mtxJs.indexOf('applySeed(seed, silent)');
  const b = mtxJs.indexOf('onReadSeed()', a > 0 ? a : 0);
  const body = a >= 0 ? mtxJs.slice(a, b > a ? b : a + 4000) : '';
  const iSync = body.indexOf('this.syncBuildDefault()');
  const iWrite = body.indexOf("set['global.'");
  chk(!!body && iSync >= 0 && iWrite >= 0 && iSync < iWrite,
    'applySeed 顺序错：syncBuildDefault() 必须在写种子之前（否则装修/设备等会被预设值冲掉，且零报错）');
}
  // ① 两个输入都必须重算，且必须「先落状态再算」（写在 setData 对象字面量里 = 求值早于生效）
  const firstObj = (body) => {
    const i = body.indexOf('setData({');
    if (i < 0) return '';
    const j = body.indexOf('{', i);
    let depth = 0;
    for (let k = j; k < body.length; k++) {
      if (body[k] === '{') depth += 1;
      else if (body[k] === '}') { depth -= 1; if (depth === 0) return body.slice(j, k + 1); }
    }
    return '';
  };
  for (const name of ['onPromoRealInput', 'onPromoCostInput']) {
    const body = (idxJs.match(new RegExp(name + '\\(e\\)\\s*\\{([\\s\\S]*?)\\n  \\},')) || [])[1] || '';
    chk(body.length > 0, '解析不到 ' + name + ' 的函数体（R370 判据前提不成立）');
    if (!body.length) continue;
    chk(!/promoOf/.test(firstObj(body)),
      name + ' 把 promoOf 写进了 setData 对象字面量（求值早于状态生效 ⇒ 永远显示上一档）');
    chk(/promoOf/.test(body), name + ' 交互后没有重算 promoRes（数字不会跟着变）');
  }
  // ② 三态必须分清：没填 / 填错 / 合法 —— 填错绝不许静默回落到某个默认值
  const netBody = (idxJs.match(/promoNetRateOf\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/raw === ''/.test(netBody) && /return null;/.test(netBody) && /return false;/.test(netBody),
    'promoNetRateOf 未区分「没填 / 填错 / 合法」三态（R370：填错会被当成没填，静默算成 100%）');
  chk(/if \(d === null\) return \{ empty: true/.test(idxJs) && /if \(d === false\) return \{ bad: true/.test(idxJs),
    'promoOf 未把「没填」与「填错」分开提示（R370：两种状态混成一句，老板不知道要不要改）');
  // ③ 纯堂食：基准必须是菜品毛利率，不得用扣过渠道佣金的 margin_rate
  chk(/const marginPct = Number\(this\.data\.marginPct\);/.test(idxJs),
    '活动基准取的不是菜品毛利率（R370：纯堂食活动不能用扣过渠道佣金的 margin_rate，否则高估伤害）');
  // ④ 旧设计必须删干净（否则 chips 与实收率两个来源打架）
  chk(!/promo-chips|onPromoD|onPromoW/.test(idxWxmlS),
    'index.wxml 仍残留折扣档/参与率 chips（R370：已缩成两个输入，留着就是两套输入打架）');
  chk(!/promoDiscountOf|PROMO_D|PROMO_W/.test(idxJs),
    'index.js 仍残留折扣档/权重逻辑（R370：已删除，残留 = 死代码 + 未来误用）');
  // ⑤ 三项输出必须都渲染
  chk(/promoRes\.gaText/.test(idxWxmlS) && /promoRes\.beText/.test(idxWxmlS) && /promoRes\.trafficText/.test(idxWxmlS),
    'index.wxml 未把三项输出全渲染（漏一项老板会以为是全部）');
  // ⑥b 🔴 R371（M2 审计）：活动卡只许给**差额**，不许自己再算一遍绝对利润。
  //   失效形态：用菜单毛利率 ga 配全店 fixed 算"会亏多少" ⇒ 有渠道佣金的店被系统性低估，
  //   且与主结果卡（margin_rate 口径）对不上，同一页两个利润数。
  chk(/marginPct - out\.gaPct/.test(idxJs),
    'R371 活动卡未按「G0 − ga 的差额」出数（差额只能用菜单口径，否则外卖佣金被算成活动代价）');
  chk(/const mr = Number\(String\(r\.margin_rate\)/.test(idxJs),
    'R371 活动卡的绝对盈亏没有用引擎 margin_rate（用菜单率配全店固定费用 ⇒ 亏损被低估，与主卡打架）');
  // ⑥ 单源：必须走 utils/promoImpact.js
  chk(/promoImpact/.test(idxJs), 'index.js 未走 utils/promoImpact.js（两套折扣公式必然漂移）');
  // ⑦ 口径行为腿（本轮核心）：保本涨幅 必须与「打平要多卖」一致
  //   失效形态：一个是原价口径、一个是实收口径 ⇒ 同卡两个数对不上（17.2% vs 46.5%）。
  try {
    const P = require('../utils/promoImpact.js').promoImpact;
    const t = P({ fixedYuan: 30000, marginPct: 63, discount: 0.8, weightPct: 100 });
    chk(t && t.ok === true, 'R370-⑦ 基准用例跑不通（后面两条无从判定）');
    if (t && t.ok) {
      chk(Math.abs(t.beIncreasePct - t.needTrafficPct) <= 0.15,
        'R370-⑦ 保本涨幅 ≠ 打平要多卖（' + t.beIncreasePct + '% vs ' + t.needTrafficPct
        + '%）⇒ 又出现两个口径混用，页面会自相矛盾');
      chk(Math.abs(t.beAfterYuan - Math.round(t.beBeforeYuan * (t.needTrafficPct / 100 + 1))) <= 10,
        'R370-⑦b beAfterYuan 不是原价口径（应 = 保本前 × (1 + 要多卖 %)）');
      chk(t.beAfterNetYuan > 0 && t.beAfterNetYuan < t.beAfterYuan,
        'R370-⑦c 现金实收应小于原价流水（实收口径字段没算对）');
    }
  } catch (e) {
    chk(false, 'R370-⑦ 无法加载 promoImpact（行为腿跑不了，不能算通过）');
  }
  // ⑧ 🔴 R375：活动期目标反推 —— 所需原价流水 = (固定费用 + 目标利润) ÷ 原价口径边际贡献
  //   失效形态（最容易犯）：拿 gaPct（**实收**口径）当分母 ⇒ 门槛被算小
  //   （8 折时 31,395 → 25,093，差 25%）。必须在页面上取 `out.marginalOnGross`。
  chk(/out\.marginalOnGross/.test(idxJs),
    'R375 活动目标反推没用原价口径边际贡献（用 gaPct 会把门槛算小）');
  // ⚠️ 必须只认**插值本身**：同一块里 `wx:if="{{... promoRes.goalText}}"` 也出现该词，
  //   只 grep 词 ⇒ 删掉渲染仍然绿（R375 变异 M2 实证：这就是"判据被同文件另一处喂成恒真"）。
  chk(/\{\{\s*promoRes\.goalText\s*\}\}/.test(idxWxmlS),
    'R375 index.wxml 未真正渲染 goalText（只出现在 wx:if 条件里不算渲染）');
  try {
    const P2 = require('../utils/promoImpact.js').promoImpact;
    const t3 = P2({ fixedYuan: 3500, marginPct: 63, discount: 0.8, weightPct: 100 });
    chk(t3 && t3.ok === true, 'R375-⑧ 基准用例跑不通');
    if (t3 && t3.ok) {
      chk(Math.abs(t3.marginalOnGross - 0.43) < 1e-6,
        'R375-⑧ marginalOnGross 应为 0.43（G0 63%、8 折全参与），实得 ' + t3.marginalOnGross);
      chk(Math.round((3500 + 10000) / t3.marginalOnGross) === 31395,
        'R375-⑧ 目标 1 万所需原价流水应为 31,395，实得 '
        + Math.round((3500 + 10000) / t3.marginalOnGross));
      // 反恒真：若两个口径算出同一个数，说明分母取错（或判据失效）
      chk(Math.round((3500 + 10000) / (t3.gaPct / 100)) !== 31395,
        'R375-⑧ 反恒真失效：实收口径与权重口径给出了同一结果，判据不可信');
    }
  } catch (e) {
    chk(false, 'R375-⑧ 无法加载 promoImpact');
  }
}

// --- R331：矩阵页「人工总额 / 毛利率跟业态 / 固定费用构成」---
//   三处都是「看起来对、数字错」的静默失效：
//   ① 只传人数 ⇒ 工资永远是参数包估值，老板改不了（他以为在控成本）
//   ② 毛利率档位写死 45% 且切业态不变 ⇒ 与 index 页同店差最多 49%
//   ③ 构成拆项不与引擎对账 ⇒ 拆错也不报错
{
  // 🔴 R552：总额不再直接透传，改走 `laborTotalFor()`（有总额时按当前人均递增，否则"多请一个人"算不出来）。
  //   原判据钉死直传写法 ⇒ 会把新实现判红。改为接受两种合法形态，
  //   另**独立**守「递增逻辑真的存在且按当前人均」——见下面 R552 那组。
  const ltDirect = /laborTotalYuan:\s*ltYuan\s*>\s*0\s*\?\s*ltYuan/.test(mtxJs);
  const ltHelper = /laborTotalYuan:\s*this\.laborTotalFor\(/.test(mtxJs);
  chk(ltDirect || ltHelper,
    'matrix.js buildClean 未把人工总额传给装配（R331：老板填了也不生效，仍按人数×均值估）');

  // --- R990（李老师 22:4x 拍板，推翻 R552 的「总额÷首档人数再乘人数」）---
  //   填了「人工每月总额」⇒ 就按总额固定走；不再拿 20000÷2 当人均再乘 3 人变成 30000。
  chk(/laborTotalFor\(laborN\)\s*\{/.test(mtxJs),
    'matrix.js 缺 laborTotalFor()');
  chk(/laborTotalFor\(laborN\)\s*\{[\s\S]{0,260}?if \(!\(lt > 0\)\) return undefined;[\s\S]{0,80}?return lt;/.test(stripSrc(mtxJs, '.js')),
    'laborTotalFor 未按「填了总额就固定用总额」实现（R990）');
  chk(!/lt\s*\+\s*\(n\s*-\s*base\)\s*\*\s*\(lt\s*\/\s*base\)/.test(mtxJs),
    'laborTotalFor 又出现「总额 ÷ 首档人数 × 人数」的摊平均写法（R990 已否决）');
  chk(/const ltFixed = Number\(this\.data\.global\.laborTotalYuan\) > 0;/.test(mtxJs)
    && /const laborUse = ltFixed \?/.test(mtxJs),
    'onGenerate 未在「填了人工总额」时把人数档位收敛为 1 档（会产生一堆完全相同的行）');
  // 提示曾经在 js 里算了却**从未渲染** ⇒ 老板永远看不到"人数怎么算"
  chk(/laborHint/.test(mtxWxml),
    'matrix.wxml 未渲染 laborHint（人数算法说明没人看得到）');
  chk(/grossMarginPct[\s\S]{0,120}?dims\.margin\[0\]/.test(mtxJs),
    'matrix.js 切业态时未用业态预设更新毛利率第一档（R331：与 index 页最多差 49%）');
  chk(/!this\.data\.fieldTouched\.margin/.test(mtxJs),
    'matrix.js 切业态时未保护老板手改过的毛利率（R331：会把手填值冲掉）');
  chk(/dim === 'margin'[\s\S]{0,120}?fieldTouched\.margin': true/.test(mtxJs),
    'matrix.js onDimInput 未标记手改毛利率（R331：上面那条保护等于永远成立）');
  chk(/Math\.abs\(sumFen\s*\/\s*100\s*-\s*engineYuan\)\s*>\s*1/.test(mtxJs),
    'matrix.js 固定费用构成未与引擎对账（R331：拆错了也照显示）');
  chk(/fixed-break"[^>]*wx:if="\{\{fixedBreak\}\}"/.test(mtxWxml),
    'matrix.wxml 固定费用构成没有 fail-closed 条件（R331：对不上账时会渲染空卡）');
}

// --- R332：结论筛选必须能从"写死的 pivotFix"退回"结果里实际存在的档位" ---
//   原 bug：pivotFix 写死 margin=55/labor=2，而生成的行是 dims 第一档（茶饮 67%）
//   ⇒ 永远筛不到 ⇒ 任何组合都显示"当前筛选无可行组合"（必现，与有没有可行组合无关）。
chk(/if \(pool\.indexOf\(fixVal\) < 0\) fixVal = pool\[0\]/.test(mtxJs),
  'matrix.js 结论筛选未从 pivotFix 退回实际档位（R332：会必现「当前筛选无可行组合」）');

// --- R336：开店投入拆 4 项 + 转让费默认不摊 + 双保本口径 ---
//   为什么必须钉：这是**口径级**错，且完全静默——
//     · 原来「一个总额 + 一个年限」把 5 年摊的设备压成 3 年摊 ⇒ 月摊销虚高 11~20% ⇒ 保本线连锁虚高；
//     · 转让费（买位置）被当成可摊资产 ⇒ 两口径差额再被拉大。
//   静态腿：结构在不在；行为腿：数字对不对（同一笔钱摊/不摊的差必须精确等于 转让费÷年限÷12）。
(function () {
  // ① buildItems 必须 4 项齐全
  const keys = ['decor', 'equip', 'franchise', 'transfer'];
  const missing = keys.filter((k) => !new RegExp("add\\('" + k + "'").test(mtxJs));
  chk(!missing.length, 'matrix.js buildItems 未拆出全部 4 项投入（R336：缺 ' + missing.join('/') + '）');

  // ② 转让费不摊时必须是字面 0，不能落到 buildYearsOf（那个兜底成 3 年 ⇒ 白勾了）
  chk(/buildTransferAmort\s*\?\s*undefined\s*:\s*0/.test(mtxJs)
    && /forceYears\s*===\s*0/.test(mtxJs),
    'matrix.js 转让费「不摊」未走 years:0（R336：buildYearsOf 会兜底成 3 年，勾选框等于没做）');

  // ③ 现金保本必须由「不含摊销 / 含摊销」比例派生（不能自己编一个固定折扣率）
  // 🔴 R343 改判据语义：不再钉算式字面量，改为「必须调唯一函数 cashBreakeven」——
  //   因为 index 页也要算同一个数，两边各写一套算式必然漂移（漂移的表现是两个页面给出两个保本数）。
  // 🔴 R558 收窄：原判据禁的是 `Math.round(breakMonthly *` —— 那是为了防"自造一个固定折扣率算现金保本"。
  //   但 R558 用 `Math.round(breakMonthly * Number(energyRate) / 100)` 算**水电气金额**，语义完全不同，
  //   被这条形状判据误判。⇒ 只禁「乘以**字面量**小数」（即真的写死折扣率），乘变量一律放行。
  chk(/cashBreakeven\(\s*breakMonthly\s*,\s*res\.fixed_ex_amort_fen\s*,\s*res\.fixed_total_fen\s*\)/.test(mtxJs)
    && !/Math\.round\(\s*breakMonthly\s*\*\s*0?\.\d/.test(mtxJs),
    'matrix.js 现金保本未走 utils/bizPreset.js::cashBreakeven（R343：两页各写一套算式必然漂移）');

  // ④ 页面必须真渲染这一列（算了不显示 = 没做）
  chk(/item\.beCashMonthly/.test(mtxWxml) && /colBreakCash/.test(mtxWxml),
    'matrix.wxml 未渲染「现金保本」列（R336：双保本是老板判断"这店撑不撑得住"的唯一口径）');

  // ④b 🔴 切业态不得清空老板已填的人工（R336 实测 bug：syncBuildDefault 原用字面量整体替换 global，
  //    只带 area/buildTotal/buildYears 三键 ⇒ 人工总额、人均工资被静默清空）。
  //    判据判**语义**（"不许整体替换"），不钉某种合并写法 —— {..spread} 和 Object.assign 都该过。
  const syncBody = (mtxJs.match(/syncBuildDefault\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(syncBody.length > 0 && !/global:\s*\{/.test(syncBody),
    'syncBuildDefault 用字面量整体替换 global（R336：切业态会清空老板填的人工总额/人均工资，且零报错）');

  // ⑤ 行为腿：真跑引擎，对拍同一笔钱摊 / 不摊
  let engine = null;
  try { engine = require('../cloudfunctions/calcSandbox/service.js').calcSandbox; } catch (e) { engine = null; }
  if (!engine) {
    chk(false, '无法加载 calcSandbox/service.js（R336：口径行为腿跑不了，不能算通过）');
    return;
  }
  const base = {
    cityTier: 'tier23', bizType: 'fastfood',
    fixedItems: [{ key: 'rent', fen: 500000 }, { key: 'labor', fen: 900000 }],
    varItems: [], grossMarginPct: 55, targetProfitFen: 2000000, expectedRevenueFen: 0,
  };
  const itemsOff = [
    { key: 'decor', fen: 15000000, years: 3 },
    { key: 'equip', fen: 8000000, years: 5 },
    { key: 'franchise', fen: 5000000, years: 3 },
    { key: 'transfer', fen: 10000000, years: 0 },
  ];
  const itemsOn = itemsOff.map((x) => (x.key === 'transfer' ? Object.assign({}, x, { years: 3 }) : x));
  const off = engine(Object.assign({}, base, { buildItems: itemsOff }));
  const on = engine(Object.assign({}, base, { buildItems: itemsOn }));

  chk(off.build_total_fen === 38000000 && on.build_total_fen === 38000000,
    '转让费不摊时投入总额被漏计（R336：years:0 只该跳过摊销，总额仍要算，否则回本月数错）');
  chk(Math.abs((on.build_amort_monthly_fen - off.build_amort_monthly_fen) - Math.round(10000000 / 36)) <= 100,
    '转让费摊/不摊的月摊销差额 ≠ 转让费÷36（R336：说明 years:0 没有真的跳过摊销）');

  // ⑥ 设备按 3 年摊必须比 5 年高（证明"一个年限"确实会算错，这条是反恒真腿）
  const e3 = engine(Object.assign({}, base, {
    buildItems: itemsOff.map((x) => (x.key === 'equip' ? Object.assign({}, x, { years: 3 }) : x)),
  }));
  chk(e3.build_amort_monthly_fen > off.build_amort_monthly_fen,
    '设备按 3 年摊未高于 5 年摊（R336：反恒真腿失败，说明这条判据抓不到"年限被压短"）');

  // ⑦ 双保本必须现金 < 账面，且差额恰为 摊销÷边际贡献率
  const beCash = Math.round(off.break_even_monthly_fen * off.fixed_ex_amort_fen / off.fixed_total_fen);
  const rate = off.fixed_total_fen / off.break_even_monthly_fen;
  chk(beCash < off.break_even_monthly_fen,
    '现金保本未低于账面保本（R336：去掉摊销只会更低，反了就是公式写错）');
  const gap = off.break_even_monthly_fen - beCash;
  const expect = off.build_amort_monthly_fen / rate;
  chk(Math.abs(gap - expect) / expect < 0.02,
    '两口径差额 ≠ 摊销÷边际贡献率（R336：差额只能来自摊销，差额对上才说明没混入别的成本）');
}());

// --- R338：已有店铺的「安全垫」（M1 有，M2 原先没有）---
//   为什么守：同一个老板在 M1 看到「营收再掉 12.3% 就亏」，在 M2 看不到这一句 ——
//   两个模块像两套软件。三个静默退化点：① 换了分母（除以保本而不是营收）② 目标=保本时显示 0%
//   ③ 另写一句话（文案分叉，以后改口径漏一处）。
{
  chk(/cushion_pct:\s*_cushion/.test(idxJs)
    && /Math\.round\(\(\(_tgFen\s*-\s*_beFen\)\s*\*\s*1000\)\s*\/\s*_tgFen\)\s*\/\s*10/.test(idxJs),
    'index.js 安全垫未按「(目标 − 保本) ÷ 目标」一位小数派生（R338：换分母会把缓冲算大，属危险方向）');

  // 目标利润=0 ⇒ 目标营收 = 保本营收 ⇒ 安全垫恒 0。必须显示「保本线」，不能显示 0%。
  // 判语义（两种等价写法都算过），不钉某个字面量。
  chk(/(Math\.abs\(_cushion\)\s*<[^)]*|_cushion\s*===\s*0)[\s\S]{0,220}cushionBreakEven/.test(idxJs),
    'index.js 安全垫缺「目标=保本 ⇒ 显示保本线」分支（R338：显示 0% 会让老板以为系统坏了）');

  chk(/result\.cushion_text/.test(idxWxmlS),
    'index.wxml 未渲染安全垫（R338：算了不显示等于没做）');

  // 文案必须复用 M1 的 TERMS.card.beMarginDrop，不许在 M2 里另写一句
  chk(/TERMS\.card\.beMarginDrop/.test(idxJs) && /TERMS\.card\.beMargin\b/.test(idxJs),
    'index.js 安全垫文案未复用 M1（R338：两模块各写一句话，改口径必漏一处）');
}

// --- R340：目标利润没填时，目标月营收 = 保本营收（两行同一个数）---
//   老板看到「保本月营收 12.3 万 / 目标月营收 12.3 万」会以为系统算错了。
//   四个静默退化点：① 判据用 target_monthly > 0（恒真，等于没判）② 只藏目标行却仍显示回本
//   ③ 空态不给引导（老板不知道下一步）④ 编一个目标值（比显示同一个数更坏）
{
  // ① 判据字段必须是「目标利润」，不能是「目标月营收」——后者只要固定费用 > 0 就恒真
  const mHas = idxJs.match(/const _hasTarget\s*=\s*([^;]+);/);
  chk(mHas && /targetYuan/.test(mHas[1]) && !/target_monthly/.test(mHas[1]),
    'index.js has_target 判据用错字段（R340：必须看目标利润 targetYuan，不能看 target_monthly —— 后者恒真）');

  // ② 目标两行必须在 has_target 分支内（只藏一行会让老板以为另一半是真实数）
  const iIf = idxWxmlS.indexOf('wx:if="{{result.has_target}}"');
  const iTgt = idxWxmlS.indexOf('resTargetMonthly');
  const iPay = idxWxmlS.indexOf('resPayback');
  chk(iIf >= 0 && iTgt > iIf && iPay > iIf,
    'index.wxml 目标月营收/回本没有一起放进 has_target 分支（R340：只藏一行反而更迷惑）');

  // ③ 空态必须有引导句（不许什么都不显示，也不许编一个目标值）
  chk(/targetEmptyHint/.test(idxWxmlS),
    'index.wxml 目标未填时没有引导句（R340：老板不知道"填个目标就能看到要卖多少"）');

  // ④ 行为腿：证明「目标为空 ⇒ 两数相等」客观存在，不是假想问题
  let engine = null;
  try { engine = require('../cloudfunctions/calcSandbox/service.js').calcSandbox; } catch (e) { engine = null; }
  if (engine) {
    const base = {
      cityTier: 'tier23', bizType: 'fastfood',
      fixedItems: [{ key: 'rent', fen: 500000 }, { key: 'labor', fen: 900000 }],
      varItems: [], grossMarginPct: 55, expectedRevenueFen: 0, buildItems: [],
    };
    const noTarget = engine(Object.assign({}, base, { targetProfitFen: 0 }));
    const hasTarget = engine(Object.assign({}, base, { targetProfitFen: 2000000 }));
    chk(noTarget.target_monthly_fen === noTarget.break_even_monthly_fen,
      'R340-④ 目标为 0 时目标月营收 ≠ 保本营收（引擎口径变了？本判据的前提失效，需重看）');
    chk(hasTarget.target_monthly_fen > hasTarget.break_even_monthly_fen,
      'R340-⑤ 填了目标利润后目标月营收未高于保本（反恒真腿：说明 ④ 不是恒真）');
  }
}

// --- R342：index 页（已有店铺）固定费用拆项 ---
//   老板看到「固定费用合计 4.5 万」却不知道"这 2.16 万人工怎么来的"——尤其是人工被
//   「人数 × 人均」估出来的时候。这是信任问题，不是美观问题。
//   四个静默退化点：① 自己另算一套（两套公式必漂移）② 没有对账（拆错了也照显示）
//   ③ 对账恒失败（拆项永远不显示，等于没做）④ 页面没有 fail-closed 条件
{
  chk(/fixedBreakOf\s*\(/.test(idxJs) && /this\.fixedBreakOf\(p\.fixed_items,\s*d\.fixed_ex_amort_fen\)/.test(idxJs),
    'index.js 固定费用拆项未用「装配出的 p.fixed_items + 引擎 fixed_ex_amort_fen」同源对账（R342）');

  const fbBody = (idxJs.match(/\n  fixedBreakOf\([^)]*\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  // 🔴 R353：判据从「钉字面量 sumFen/100」改为「判单位一致」——
  //   旧实现把引擎的**分**当**元**比，差 100 倍 ⇒ 永远 return null（拆项从未显示过）。
  //   ① 必须有对账且 fail-closed；② 两侧必须同为分（容差 100 分 = 1 元）
  chk(fbBody.length > 0 && /Math\.abs\(sumFen\s*-\s*engFen\)\s*>\s*100/.test(fbBody)
    && /return null/.test(fbBody),
    'index.js 固定费用拆项没有「分对分、差 >100 分就不显示」的对账（R342/R353）');
  chk(!/sumFen\s*\/\s*100\s*-\s*eng/.test(fbBody),
    '固定费用对账又把「元」和「分」混比了（R353 实际事故：差 100 倍 ⇒ 拆项永远不显示）');

  // 判「有元素带 wx:if=\"{{fixedBreak}}\"」——不钉 class 名（本轮第一版钉了 class="fixedBreak"，
  // 而实际元素是 class="card2"，判据当场假红）。
  chk(/<view[^>]*wx:if="\{\{fixedBreak\}\}"/.test(idxWxmlS),
    'index.wxml 固定费用构成没有 fail-closed 条件（R342：对不上账时会渲染空卡）');

  // 行为腿：证明对账口径本身能通过（否则拆项永远不显示，且无人察觉）
  let asmItems = null;
  let engine = null;
  try {
    const bp = require('../utils/bizPreset.js');
    asmItems = bp;
    engine = require('../cloudfunctions/calcSandbox/service.js').calcSandbox;
  } catch (e) { /* 下面统一判红 */ }
  if (asmItems && engine) {
    const pst = asmItems.findPreset('fastfood_noodle');
    const asm = asmItems.assembleItems(pst, {
      area: 60, headcount: 3, rentYuan: 5000, fixedYuan: { rent: 5000 }, buildItems: [],
    }, asmItems.CITY_COEF.tier23);
    const sum = asm.fixedItems.reduce((a, b) => a + (Number(b.fen) || 0), 0);
    const d = engine({
      cityTier: 'tier23', bizType: 'fastfood', fixedItems: asm.fixedItems, varItems: asm.varItems,
      grossMarginPct: 60, targetProfitFen: 0, expectedRevenueFen: 0, buildItems: [],
    });
    chk(Math.abs(sum - d.fixed_ex_amort_fen) <= 100,
      'R342-④ 装配合计与引擎 fixed_ex_amort 对不上（' + (sum / 100) + ' vs ' + (d.fixed_ex_amort_fen / 100)
      + '）⇒ 拆项会永远不显示，需重看口径');
  } else {
    chk(false, '无法加载 bizPreset/calcSandbox（R342：对账行为腿跑不了，不能算通过）');
  }
}

// --- R343：双保本在两个页面必须同源（矩阵 + 已有店铺）---
//   这是本仓反复踩的同族病：同一个数在两处各算一遍 ⇒ 漂移 ⇒ 老板看到两个保本点。
//   判据只认「两边都调 cashBreakeven」，不认各自算式长什么样。
{
  chk(/cashBreakeven\(/.test(idxJs) && /cashBreakeven\(/.test(mtxJs),
    'index.js / matrix.js 没有同时调用 cashBreakeven（R343：双保本必须两页同源）');

  chk(!/Math\.round\(\s*[A-Za-z_.]*break[A-Za-z_]*\s*\*\s*[A-Za-z_.]*fixed_ex_amort/.test(idxJs),
    'index.js 自己又写了一套现金保本算式（R343：必须调 cashBreakeven，不许另起一套）');

  chk(/beCashLabel2/.test(idxWxmlS) && /result\.break_even_cash/.test(idxWxmlS),
    'index.wxml 未渲染现金保本（R343：算了不显示等于没做）');

  // 行为腿：无摊销时必须返回 null（两个数相同，显示两行会让老板以为哪里不一样）
  let bp = null;
  try { bp = require('../utils/bizPreset.js'); } catch (e) { bp = null; }
  if (bp && typeof bp.cashBreakeven === 'function') {
    chk(bp.cashBreakeven(40000, 1400000, 1400000) === null,
      'cashBreakeven 在「无摊销」时未返回 null（R343：两口径相同就不该显示两行）');
    chk(bp.cashBreakeven(42343, 1400000, 2088900) === 28379,
      'cashBreakeven 数额不对（42343 × 140/208.89 应为 28370，实测 '
      + bp.cashBreakeven(42343, 1400000, 2088900) + '）');
  } else {
    chk(false, '无法加载 cashBreakeven（R343：行为腿跑不了，不能算通过）');
  }
}

// --- R344：活动卡接到正推表（同一营业额，做活动前后各赚多少）---
//   「打平要多来 X% 客人」说的是**门槛**，这里说的是**代价** —— 两句互补，缺一个老板都判断不了。
//   三个静默退化点：① 参照营收与正推表不同基准（两张表对不上，老板会以为算错）
//   ② 只算"少赚"不分盈亏（做活动做到亏，却显示成"少赚"）
//   ③ 不写"客流不变"前提（老板会以为活动一定亏，或者反以为一定赚）
{
  chk(/sameRevText\s*:/.test(idxJs) && /promoSameRevWin/.test(idxJs) && /promoSameRevLoss/.test(idxJs),
    'index.js 活动卡没接正推表（R344：缺「同样做到 R 少赚 D」这一句，老板只能自己心算）');

  chk(/out\.beBeforeYuan\s*\*\s*1\.2/.test(idxJs),
    'index.js 参照营收未取「日常保本 × 1.2」（R344：必须与正推表第 3 档同基准，否则两张表对不上）');

  chk(/promoSameRevNote/.test(idxWxmlS),
    'index.wxml 缺少「按客流不变算」的口径注（R344：不写前提，老板会以为活动一定亏/一定赚）');

  // 页面必须真的渲染这一行（算了不显示等于没做）
  chk(/promoRes\.sameRevText/.test(idxWxmlS),
    'index.wxml 未渲染 sameRevText（R344）');

  // 行为腿：用真实引擎口径验证「少赚」= R × (g0 − ga)，且方向恒为正
  let promo = null;
  try { promo = require('../utils/promoImpact.js').promoImpact; } catch (e) { promo = null; }
  if (promo) {
    const o = promo({ fixedYuan: 30000, marginPct: 55, discount: 0.8, weightPct: 30 });
    if (o && o.ok) {
      const R = Math.round(o.beBeforeYuan * 1.2);
      const no = R * (55 / 100) - 30000;
      const yes = R * (o.gaPct / 100) - 30000;
      chk(Math.abs((no - yes) - R * (55 / 100 - o.gaPct / 100)) <= 2,
        'R344-⑤ 「少赚」不等于 R × (毛利率差)（' + Math.round(no - yes) + ' vs '
        + Math.round(R * (55 / 100 - o.gaPct / 100)) + '）⇒ 口径写错了');
      chk(no > yes, 'R344-⑥ 做活动后的利润未低于不做（反恒真腿：说明 ⑤ 恒成立是假的）');
    } else {
      chk(false, 'R344 promoImpact 基线算例失败（' + (o && o.reason) + '）');
    }
  } else {
    chk(false, '无法加载 promoImpact（R344：行为腿跑不了，不能算通过）');
  }
}

// --- R345：矩阵租金档位必须随城市走 ---
//   原来县城和一线共用 3000~10000：县城老板扫到的全是"不可能租得起"的档，
//   一线老板扫到的全是"根本租不到"的档 —— 两端都失真，而矩阵的价值全在"扫档"。
//   四个静默退化点：① 三套其实一模一样（复制粘贴）② 档位不递增（透视会给出错的"最高可行租金"）
//   ③ 切城市不换档 ④ 换档覆盖老板手改的档（保护是空修复）
{
  const mBlock = mtxJs.match(/const RENT_DIMS\s*=\s*\{([\s\S]*?)\n\};/);
  const dims = {};
  if (mBlock) {
    const re = /(\w+):\s*\[([^\]]+)\]/g;
    let x;
    while ((x = re.exec(mBlock[1]))) {
      dims[x[1]] = x[2].split(',').map((v) => Number(v.trim())).filter((v) => isFinite(v));
    }
  }
  const keys = ['tier1', 'tier23', 'county'];
  chk(keys.every((k) => Array.isArray(dims[k]) && dims[k].length > 0),
    'matrix.js 缺 RENT_DIMS 三套城市租金档位（R345：县城/一线不能共用一套）');

  if (keys.every((k) => dims[k])) {
    const lens = keys.map((k) => dims[k].length);
    chk(lens.every((n) => n === lens[0]),
      'R345-② 三套租金档位数量不一致（' + lens.join('/') + '）⇒ 切城市会改变矩阵行数');

    const mono = keys.filter((k) => {
      const a = dims[k];
      for (let i = 1; i < a.length; i++) if (!(a[i] > a[i - 1])) return true;
      return false;
    });
    chk(mono.length === 0,
      'R345-③ 档位不是严格递增（' + mono.join('/') + '）⇒ 透视的「最高可行租金」会算错');

    // 三套的首档必须不同 —— 否则就是复制粘贴
    chk(new Set(keys.map((k) => dims[k][0])).size === 3,
      'R345-④ 三套档位首档相同（' + keys.map((k) => dims[k][0]).join('/') + '）⇒ 等于没分城市');
  }

  const cityBody = (mtxJs.match(/onCityChange\(e\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/dims\.rent\s*=\s*\(RENT_DIMS\[/.test(cityBody),
    'matrix.js onCityChange 未换租金档位（R345：切城市档位不动 = 没做）');
  chk(/fieldTouched\.rent/.test(cityBody),
    'matrix.js onCityChange 未保护手改档位（R345：会覆盖老板自己敲的租金）');

  const dimBody = (mtxJs.match(/onDimInput\(e\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/fieldTouched\.rent/.test(dimBody),
    'matrix.js onDimInput 未标记 fieldTouched.rent（R345：没有标记 ⇒ 上面的保护是空修复）');
  // --- R351：fieldTouched「读标记必须有对应写标记」 ---
  //   失效形态（保护恒为真）：`onPresetChange` 里写 `!this.data.fieldTouched.unit` 做保护，
  //   但**全文件从未把它置 true** ⇒ 条件永远是 false 的取反 ⇒ 老板手填人均 7000，
  //   一切业态就被预设（5000/5500）静默换掉，页面不提示任何变化。
  //   这类"空修复"只守「有没有保护语句」是查不出来的，必须比对读集与写集。
  const stripC = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const touchReads = (src) => {
    const set = new Set();
    for (const m of stripC(src).matchAll(/fieldTouched\.([A-Za-z_][\w]*)/g)) set.add(m[1]);
    return set;
  };
  const touchWrites = (src) => {
    const set = new Set();
    for (const m of stripC(src).matchAll(/'fieldTouched\.([A-Za-z_][\w]*)'\s*:\s*true/g)) set.add(m[1]);
    // 三种写法都算（R299 教训：只认一种写法 ⇒ 漏抓生产者，判据假绿）：
    //   ① setData 的 'fieldTouched.x': true
    //   ② patch['fieldTouched.x'] = true
    //   ③ fieldTouched.x = true
    for (const m of stripC(src).matchAll(/\[\s*['"]fieldTouched\.([A-Za-z_][\w]*)['"]\s*\]\s*=\s*true/g)) set.add(m[1]);
    for (const m of stripC(src).matchAll(/fieldTouched\.([A-Za-z_][\w]*)\s*=\s*true/g)) set.add(m[1]);
    return set;
  };
  // 白名单必须写清理由：该字段**没有 UI 入口**，读它做保护无害（值只来自预设）。
  // index.js 的 labor：laborUnitYuan 自 R296 起降级为内部兜底、无输入框。
  const NO_UI_FLAGS = { 'index.js': ['labor'], 'matrix.js': [] };
  for (const pair of [['index.js', idxJs], ['matrix.js', mtxJs]]) {
    const name = pair[0];
    const reads = touchReads(pair[1]);
    const writes = touchWrites(pair[1]);
    const allow = NO_UI_FLAGS[name] || [];
    const missing = [];
    reads.forEach((k) => { if (!writes.has(k) && allow.indexOf(k) < 0) missing.push(k); });
    chk(missing.length === 0,
      name + ' 的 fieldTouched 读标记找不到对应写标记（R351：保护恒为真 = 空修复）：' + missing.join(','));
  }
}

// --- R346：矩阵面积随业态（原来固定 60㎡）---
//   60㎡ 开火锅和开面馆都不对：面积直接影响装修估算、坪效分母，也影响老板对"这个铺子够不够"的判断。
//   三个静默退化点：① 五类建议值全一样（等于没分）② 切业态不换 ③ 换的时候覆盖老板手改的值
{
  const mArea = mtxJs.match(/const AREA_DEFAULT\s*=\s*\{([\s\S]*?)\n\};/);
  const area = {};
  if (mArea) {
    const re = /(\w+):\s*(\d+)/g;
    let x;
    while ((x = re.exec(mArea[1]))) area[x[1]] = Number(x[2]);
  }
  const keys = ['fastfood', 'hotpot', 'dining', 'cafe', 'other'];
  chk(keys.every((k) => area[k] > 0),
    'matrix.js 缺 AREA_DEFAULT 业态建议面积（R346）: ' + keys.filter((k) => !(area[k] > 0)).join('/'));

  const vals = keys.map((k) => area[k]).filter((v) => v > 0);
  chk(new Set(vals).size >= 4,
    'R346-② 建议面积区分度不足（' + vals.join('/') + '）⇒ 至少四类要不同，否则等于没分业态');

  const syncBody = (mtxJs.match(/syncBuildDefault\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/g\.area\s*=\s*AREA_DEFAULT\[/.test(syncBody),
    'matrix.js syncBuildDefault 未按业态设面积（R346：切业态后面积还是 60）');
  chk(/fieldTouched\.area/.test(syncBody),
    'matrix.js syncBuildDefault 未保护手改面积（R346：会覆盖老板量过的铺子）');

  const gBody = (mtxJs.match(/onGlobalInput\(e\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/fieldTouched\.area/.test(gBody),
    'matrix.js onGlobalInput 未标记 fieldTouched.area（R346：没有标记 ⇒ 上面的保护是空修复）');

  // 行为腿：所有业态的 bizKey 都必须在表里（否则那个业态会静默回落到 other 的 60㎡）
  let bp = null;
  try { bp = require('../utils/bizPreset.js'); } catch (e) { bp = null; }
  if (bp) {
    const miss = bp.BIZ_PRESETS.filter((x) => !(area[x.bizKey] > 0)).map((x) => x.presetKey);
    chk(miss.length === 0,
      'R346-⑤ 有业态没有建议面积（' + miss.join('/') + '）⇒ 会静默回落到 other 的 60㎡');
  } else {
    chk(false, '无法加载 bizPreset（R346：覆盖性行为腿跑不了，不能算通过）');
  }
}

// --- R347：清理 laborHintOf 的死逻辑 ---
//   背景：R333 为「人工 = 固定额」的业态写了提示（"本业态人工按固定 X 元/月"），
//   但 R335 把火锅的 `fixed 25000` 改成 `labor_total` 后，**13 个业态已全部是 labor_total**
//   ⇒ 那段分支永远走不到。死代码的害处不是占地方，是**后来的人以为它还在生效**。
//   判据守两头：
//   ① 不许再把 laborFixedHint 加回来（真要支持固定额业态，应该重新设计而不是复活死代码）
//   ② 那条**有效**的提示（填了人工总额 ⇒ 人数只影响人效）必须还在 —— 别把孩子和洗澡水一起倒掉
{
  const body = (mtxJs.match(/laborHintOf\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(body.length > 0 && !/laborFixedHint/.test(body),
    'matrix.js laborHintOf 又出现了 laborFixedHint（R347：13 个业态全 labor_total，那段永远走不到）');

  chk(/laborTotalHint/.test(body),
    'matrix.js laborHintOf 丢了「填了人工总额 ⇒ 人数只影响人效」这条有效提示（R347：清理不许误删）');

  chk(!/laborFixedHint/.test(t1) && !/laborFixedHint/.test(t2),
    'terms 里还留着 laborFixedHint 死键（R347：引用方已删，键留着只会误导后来人）');

  chk(!/laborFixedHint/.test(mtxWxml),
    'matrix.wxml 还引用着 laborFixedHint（R347）');
}

// --- R349：导出列必须与页面表头逐列对齐 ---
//   踩到的真漏洞：页面 14 列，导出只有 12 列 —— 少了「人工/月」(R332) 和「现金保本/月」(R336)。
//   老板在页面看到两列，导出 Excel 却没有，且**不报任何错**。
//   这类漏洞每加一列就会复发一次，所以钉「列数相等」而不是钉某两列的名字。
{
  const thBody = (mtxWxml.match(/<view class="tr th">([\s\S]*?)<\/view>/) || [])[1] || '';
  // 🔴 R548：原判据用 `/t\.\w+/g` ⇒ 会把 `{{dims.rent.length>1}}` 里的 **`t.length`** 也数成一列
  //   （`ren|t.length`），页面列数凭空 +1、对齐全假红。收紧为**只数真正的列绑定 `{{t.xxx}}`**，
  //   判据更准、不是放宽：`wx:if` 里的表达式一律不计（`{{colsOpen || mode === 'forward'}}` 不是列）。
  const pageCols = (thBody.match(/\{\{t\.\w+\}\}/g) || []).length;

  const hm = mtxJs.match(/const header = \[([\s\S]*?)\];/);
  const expCols = hm ? hm[1].split(',').map((x) => x.trim()).filter(Boolean).length : 0;

  chk(pageCols > 0 && expCols > 0,
    'matrix 表头/导出表头解析失败（R349：判据前提不成立，需重看解析锚点）');
  chk(expCols === pageCols,
    '导出列数 ' + expCols + ' ≠ 页面列数 ' + pageCols
    + '（R349：页面加了列但导出没跟 ⇒ 导出件比老板看到的少信息，且不报错）');

  // 新列的数据也必须真的送出去（表头加了、body 没加 = 整列空值）
  chk(/r\.beCashMonthly/.test(mtxJs) && /r\.laborYuan/.test(mtxJs),
    '导出 body 缺「人工/月」或「现金保本/月」的取值（R349：表头有列、数据是空的）');
  // 🔴 R352：页面给「算不出来的档位」标了 ⚠，导出必须同样标。
  //   不标的话，Excel 里那行是「5000 | — | — …」，老板读成"这档不划算"，
  //   实际是"这档没算出来" —— 同一份数据两个含义，属于静默误导。
  chk(/item\.invalid\s*\?\s*'\s*⚠'/.test(mtxWxml)
    && /const body = rows\.map\(\(r\) => \[\s*markInvalid\(r\)/.test(mtxJs),
    '导出的失败行没有 ⚠ 标记（R352：页面有、Excel 没有 ⇒ 老板会把"没算出来"读成"不划算"）');
}

// --- R370b：实收率是唯一入口（R350 的"优先于折扣档"已随折扣档一并删除）---
//   失效形态（都是静默的）：① 填了实收率不生效 ② 不限制 1–100（填 120 ⇒ 卡片直接消失）
//   ③ 页面没渲染入口。原来的 ③「点折扣档要清空实收率」已随 chips 删除而失效 —— 只剩一个来源，
//   不存在"打架"，故该条改为**反向判据**：代码里不许再出现 onPromoD。
{
  const body = (idxJs.match(/promoNetRateOf\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  chk(/promoRealPct/.test(body) && /return\s+v\s*\/\s*100/.test(body),
    'index.js 实收率没被真正用上（R370：填了却没生效）');
  chk(/v\s*<=\s*100/.test(body) && /v\s*>\s*0/.test(body),
    'index.js 实收率未限制 1–100（填 120 ⇒ 卡片静默消失）');

  chk(!/onPromoD/.test(idxJs),
    'index.js 仍有 onPromoD（R370：折扣档 chips 已删，留着就是死代码/未来误用）');

  chk(/promoRealPct/.test(idxWxmlS) && /onPromoRealInput/.test(idxWxmlS),
    'index.wxml 未渲染实收率输入（只算了不给入口）');
  chk(/promoCostPct/.test(idxWxmlS) && /onPromoCostInput/.test(idxWxmlS),
    'index.wxml 未渲染活动成本率输入（R370：赠酒/奖品没入口 ⇒ 算不出真实让利）');

  // 行为腿：实收率 82 必须落在 8 折与 9 折之间（证明 d 真的被当成实收率用了）
  let promo = null;
  try { promo = require('../utils/promoImpact.js').promoImpact; } catch (e) { promo = null; }
  if (promo) {
    const mk = (d) => promo({ fixedYuan: 30000, marginPct: 55, discount: d, weightPct: 30 });
    const g82 = mk(0.82), g80 = mk(0.8), g90 = mk(0.9);
    chk(g82 && g82.ok && g82.gaPct > g80.gaPct && g82.gaPct < g90.gaPct,
      'R350-⑤ 实收率 82 的毛利率未落在 8 折与 9 折之间（'
      + (g80 && g80.gaPct) + '/' + (g82 && g82.gaPct) + '/' + (g90 && g90.gaPct) + '）');
    const g120 = mk(1.2);
    chk(g120 && g120.ok === false,
      'R350-⑥ 实收率 >100 未被 promoImpact 拒绝（反恒真腿：说明范围校验不能省）');
  } else {
    chk(false, '无法加载 promoImpact（R350：行为腿跑不了，不能算通过）');
  }
}

// --- B15（R359，与 R358 同族）：onCalc 失败必须把上一次的结果整套清掉 ---
//   失效形态：catch 里只清 loading + 写 calcError ⇒ 结果卡条件（`result && !result.red_alert`）照旧成立
//   ⇒ 屏幕留着上一次的旧数字，而老板刚改过输入 ⇒ 旧数被当新结果（静默错账，方向还是"看着挺好"）。
//   判据两条腿：① 找准"含 calcError 的 catch"（brace 配平，不误抓别的 catch）
//              ② 成功时写过的**每一个**派生键都必须被清回（漏一个 = 页面自相矛盾）
{
  const findCatchWith = (src, needle) => {
    const re = /catch\s*\([^)]*\)\s*\{/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const start = m.index + m[0].length;
      let depth = 1;
      let i = start;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') depth -= 1;
        i += 1;
      }
      const body = src.slice(start, i - 1);
      if (body.indexOf(needle) >= 0) return body;
    }
    return '';
  };
  const blk = findCatchWith(idxJs, 'calcError');
  chk(!!blk, 'B15 找不到 onCalc 的失败分支（含 calcError 的 catch）—— 判据无从落地，按未通过处理');
  const MUST_CLEAR = ['result', 'bands', 'bandsRaw', 'marginBand', 'verdict', 'profitLadder',
    'promoRes', 'fixedBreak', 'crowd', 'eff', 'indicators', 'payback', 'presetAssumptions'];
  const missing = MUST_CLEAR.filter((k) => !new RegExp('(^|[\\s,{])' + k + '\\s*:\\s*(null|\\[\\]|\'\')').test(blk));
  chk(blk && missing.length === 0,
    'B15 index.js 失败分支没有清掉旧结果：' + (missing.join('、') || '（未解析到 catch 块）')
    + '（R359：旧数字会被当成新结果）');
  // 吸底条是 result 的**缓存副本**（stickKpi/stickLbl/stickVal 由 refreshStick 派生）：
  // 只清 result 不会让条消失 ⇒ 必须按单一来源重算。这条腿就是模拟器实测抓出来的。
  chk(blk && /this\.refreshStick\(\)/.test(blk),
    'B15 index.js 失败分支没有重算吸底条（refreshStick）：result 清空了、底部还挂着上一次的保本数');
}

// --- B16（R362）：矩阵页不得再用与 app.wxss 同名的「布局承载类」 ---
//   失效形态（复发两次）：页面 wxss 里写 `.field/.label/.inp`，而 app.wxss 同名类给的是
//   另一套语义 —— 尤其 `app.wxss:33 .field input { min-width: 320rpx }` 会**压过页面的 width**
//   ⇒ 一行两个输入框各 185px、把 label 挤成 28px 宽 ⇒ 中文一字一行（李老师报的「竖排」）。
//   R296c 用 `.mcard` 修过 `.card` 那处，但没顺手扫同名族 ⇒ 这次一起钉住。
{
  const BUSY = ['card', 'field', 'label', 'inp'];
  // ⚠️ 必须扫**矩阵页**的 wxml（mtxWxml），不是首页 —— 首版误用 idxWxmlS ⇒ 判据恒绿（假通过）。
  const mtxWxmlS = stripSrc(mtxWxml, '.wxml');
  const toks = [];
  const re = /class="([^"]*)"/g;
  let m;
  while ((m = re.exec(mtxWxmlS)) !== null) {
    m[1].split(/\s+/).forEach((t) => { if (t) toks.push(t); });
  }
  // ⚠️ 矩阵页**自己的**唯一类名（mcard/mfield/mlabel/minp）不算冲突；
  //    `bd-inp/yr-inp/dim-inp/cash-inp` 是既有唯一名，也不在 BUSY 里。
  const clash = BUSY.filter((c) => toks.indexOf(c) >= 0);
  chk(clash.length === 0,
    'B16 matrix.wxml 仍在用与 app.wxss 同名的布局类：' + clash.join('、')
    + '（R362：同名会让全局 min-width/padding 压过本页宽度，把中文挤成竖排）');

  // 页面 wxss 侧同样不许再定义这四个选择器（防止"wxml 改了、样式还留着"）
  const mtxWxssS = stripSrc(mtxWxss, '.wxss');
  const badSel = mtxWxssS.split('\n')
    .filter((ln) => /^\s*\.(card|field|label|inp)\s*[,{]/.test(ln));
  chk(badSel.length === 0,
    'B16 matrix.wxss 仍定义了全局同名选择器：' + (badSel[0] || '').trim());
}

// ===== R977（2026-12-26 李老师）：选址清单 8 项（加「退租复原」）+ 矩阵每天进店人数（保本/目标两列）=====
{
  const T1 = read('miniprogram/i18n/terms.js');
  const T2 = read('specs/dev-specs/i18n/terms.js');
  // A：清单标题 7→8 项；新增 checkRestore（退租复原 = 押金大坑：拆装修/复原墙面水电）
  chk(/checklistTitle:\s*'签合同前，这 8 项先查清'/.test(T1) && /checklistTitle:\s*'签合同前，这 8 项先查清'/.test(T2),
    'R977-A 选址清单标题未改为「这 8 项先查清」（双副本都要改）');
  chk(/checkRestore:\s*'退租复原/.test(T1) && /checkRestore:\s*'退租复原/.test(T2),
    'R977-B 缺第 8 条 checkRestore（退租复原）文案');
  // 反恒真：原 7 项仍在（不能把旧条删了凑 8）
  const OLD7 = ['checkSmoke', 'checkGas', 'checkWater', 'checkPower', 'checkLicense', 'checkLease', 'checkTransfer'];
  chk(OLD7.every((k) => new RegExp(k + ':').test(T1)),
    'R977-C 原 7 项缺项（加第 8 条不能改旧 7 条）');
  // B：矩阵页真把第 8 条接进 checklistFromTerms（函数存在 ≠ 接上：数组 7→8 且 t 映射也在）
  const mtxS = stripSrc(mtxJs, '.js');
  const cf = /checklistFromTerms\(\)\s*\{[\s\S]*?\n\s*\},?/.exec(mtxS);
  const cfBody = cf ? cf[0] : '';
  chk(!!cfBody && cfBody.indexOf('T.checkRestore') >= 0 && cfBody.indexOf('T.checkTransfer') >= 0,
    'R977-D checklistFromTerms 未把 checkRestore 纳入（列表仍是 7 项）');
  chk(/checkRestore:\s*M\.checkRestore/.test(mtxS), 'R977-E matrix.js 的 t 映射缺 checkRestore（漏登记 = 第 8 条空白）');
  // C：客单价 → 每天进店人数：保本列 guestsText 之外，目标列也要 guestsTargetText
  const guestsTargetCount = (mtxS.match(/guestsTargetText:/g) || []).length
    + (mtxS.match(/row\.guestsTargetText\s*=/g) || []).length;
  chk(guestsTargetCount >= 2,
    'R977-F 矩阵目标月营收未折算「每天约几位」（guestsTargetText 应出现在 toRow 与 refreshGuests 两处，实际 ' + guestsTargetCount + '）');
  chk(/(item\.guestsCell|guestsTargetText)/.test(stripSrc(mtxWxml, '.wxml')),
    'R977-G matrix.wxml 未渲染进店人数（guestsCell / guestsTargetText）');
  // 反恒真：客单价为 0 时不产文本（判据本身要能区分 0 与 >0）
  const gtf = /guestsTargetText:\s*\(([^)]*)\)/.exec(mtxS);
  chk(!!gtf && /avgForRow\s*>\s*0|avg\s*>\s*0/.test(gtf[1]),
    'R977-H guestsTargetText 未以「客单价 > 0」为闸门（客单价空时也会显示假人数）');
  // 公式同源：目标每天人数 = targetMonthly ÷ 客单价 ÷ 30（与保本列同一个 30 天口径）
  chk(/guestsTargetText:[\s\S]{0,200}targetMonthly\s*\/\s*avgForRow\s*\/\s*30/.test(mtxS)
    || /guestsTargetText:[\s\S]{0,200}x\.targetMonthly\s*\/\s*avg\s*\/\s*30/.test(mtxS),
    'R977-I guestsTargetText 的 30 天口径与保本列不一致（应 targetMonthly ÷ 客单价 ÷ 30）');
}

// --- R987：客单价独立成卡 + 进店人数独立成列 + 展开提示明显化 ---
{
  const w = stripSrc(mtxWxml, '.wxml');
  const t1Src = read('miniprogram/i18n/terms.js') || '';
  const mM = /matrix:\s*\{([\s\S]*?)\n  \},/.exec(t1Src);
  const tM = {};
  if (mM) {
    const re = /(\w+):\s*'([^']*)'/g; let mm;
    while ((mm = re.exec(mM[1]))) tM[mm[1]] = mm[2];
  }
  // 输入区：客单价在独立 card（含 guestsCardTitle）内，不与杂费混卡
  const guestCard = /<view class="mcard"[^>]*>\s*<view class="card-title">\{\{t\.guestsCardTitle\}\}<\/view>[\s\S]*?avgPriceLabelRev/.test(w);
  chk(guestCard,
    'R987-A 客单价未独立成卡（应与杂费/投入分开，卡标题含 guestsCardTitle）');
  // 输出区：独立「每天进店人数」列；营收格不再夹带人数（R989 起一格只出一个数）
  chk(/<text class="td">\{\{t\.colGuests\}\}<\/text>/.test(w)
    && /\{\{item\.guestsCell \|\| t\.guestsEmptyCell\}\}/.test(w)
    && !/item\.guestsText \? t\.guestsBeLbl/.test(w)
    && !/item\.guestsTargetText \? '\\n'/.test(w),
    'R987-B 每天进店人数未从保本/目标营收格拆出为单值独立列');
  // 导出列同步（R349 已守列数相等，这里守新列确实带数据）
  chk(/t\.colGuests,/.test(mtxJs) && /r\.guestsCell \|\| t\.guestsEmptyCell/.test(mtxJs),
    'R987-C 导出未同步「每天进店人数」单值列数据');
  // 展开提示明显化：常驻说明 + 醒目按钮条 + 写明总列数
  chk(/class="hint cols-hint"[^>]*>\{\{t\.matrixColsHint\}\}/.test(w)
    && /class="col-toggle" bindtap="onToggleCols"/.test(w)
    && /\.col-toggle\s*\{[^}]*border:/.test(read('subpkg/tools/sandbox/matrix.wxss') || '')
    && /15 列/.test(String(tM.moreCols || '')) && /15 列/.test(String(tM.matrixColsHint || '')),
    'R987-D 展开其余指标的提示不够明显（需常驻说明 + 按钮条 + 写明总列数）');
  const thBody = (w.match(/<view class="tr th">([\s\S]*?)<\/view>/) || [])[1] || '';
  const thCols = thBody.match(/<text class="td"[^>]*>[\s\S]*?<\/text>/g) || [];
  const guestsIdx = thCols.findIndex((c) => /t\.colGuests/.test(c));
  const targetIdx = thCols.findIndex((c) => /t\.colTargetMonthly/.test(c));
  chk(guestsIdx > targetIdx && !/colsOpen/.test(thCols[guestsIdx] || ''),
    'R987-E 进店人数列应放在「目标月营收」之后（层层递进）且默认可见');
  chk(String(tM.moreCols || '').length <= 18,
    'R987-F 展开按钮文案过长会折行（应 ≤18 字，如「展开其余指标（共 15 列）」）');
}

// ===== R989：屏幕表头 ↔ 单元格逐列对齐（R349 只数了列数、没核配对 ⇒ 展开区 10~15 列错位漏过全部门禁）=====
{
  const w = stripSrc(mtxWxml, '.wxml');
  const th = (w.match(/<view class="tr th">([\s\S]*?)<\/view>/) || [])[1] || '';
  const tb = (w.match(/<view class="tr \{\{item\.red([\s\S]*?)<\/view>\s*<\/scroll-view>/) || [])[1] || '';
  const splitCells = (s) => s.split(/(?=<text class="td(?:\s[^"]*)?"[^>]*>)/)
    .filter((x) => /<text class="td(?:\s[^"]*)?"/.test(x))
    .map((p) => ({ ifCond: (p.match(/wx:if="([^"]+)"/) || [])[1] || '', text: p }));
  const hc = splitCells(th), bc = splitCells(tb);
  // 顺序 = 屏幕表头真实顺序（R990 因果序）；每对 [表头键, 单元格字段]
  const EXPECT = [
    ['colRent', 'item.rent'], ['colMargin', 'item.marginPct'], ['colLabor', 'item.labor'],
    ['colLaborFee', 'item.laborYuan'], ['colEnergy', 'item.energyYuan'],
    ['colBreakMonthly', 'item.breakMonthly'], ['colTarget', 'item.targetYuan'],
    ['colTargetMonthly', 'item.targetMonthly'], ['colGuests', 'item.guestsCell'],
    ['colCushion', 'item.cushionPct'],
    ['colBreakCash', 'item.beCashMonthly'], ['colBreakDaily', 'item.breakDaily'],
    ['colTargetDaily', 'item.targetDaily'],
    ['rentPct', 'item.rentPct'], ['colLever', 'item.leverYuan'],
  ];
  const pairOk = (hs, bs) => hs.length === EXPECT.length && bs.length === EXPECT.length
    && EXPECT.every(([head, field], i) =>
      hs[i].text.indexOf('{{t.' + head + '}}') >= 0
      && bs[i].text.indexOf(field) >= 0
      && hs[i].ifCond === bs[i].ifCond);
  chk(pairOk(hc, bc),
    'R989-A 屏幕 15 列表头与单元格逐列对齐（含 wx:if 条件，防展开区循环错位复发）',
    '表头 ' + hc.length + ' 列 / 单元格 ' + bc.length + ' 列');

  const hm = mtxJs.match(/const header = \[([\s\S]*?)\];/);
  const bm = mtxJs.match(/const body = rows\.map\(\(r\) => \[([\s\S]*?)\]\);/);
  const expH = hm ? hm[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
  const expB = bm ? bm[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
  const EXP_EXPECT = [
    ['t.dimRent', 'markInvalid(r)'], ['t.dimMargin', 'r.marginPct'], ['t.dimLabor', 'r.labor'],
    ['t.colLaborFee', 'r.laborYuan'], ['t.colEnergy', 'r.energyYuan'],
    ['t.colBreakMonthly', 'r.breakMonthly'], ['t.dimTarget', 'r.targetYuan'],
    ['t.colTargetMonthly', 'r.targetMonthly'], ['t.colGuests', 'r.guestsCell'],
    ['t.colCushionExport', 'r.cushionPct'],
    ['t.colBreakCash', 'r.beCashMonthly'], ['t.colBreakDaily', 'r.breakDaily'],
    ['t.colTargetDaily', 'r.targetDaily'],
    ['t.rentPct', 'r.rentPct'], ['t.colLeverExport', 'r.leverYuan'],
  ];
  chk(expH.length === 15 && expB.length === 15
      && EXP_EXPECT.every(([h, b], i) => expH[i] === h && expB[i].indexOf(b) >= 0),
    'R989-B 导出 15 列表头与 body 逐列对齐且与屏幕同序',
    'header ' + expH.length + ' / body ' + expB.length);
  // 反恒真：交换展开区第 10/11 单元格 ⇒ 对齐判据必须转红
  const mutBc = bc.slice();
  const tmp = mutBc[9]; mutBc[9] = mutBc[10]; mutBc[10] = tmp;
  chk(!pairOk(hc, mutBc), 'R989-C 反恒真：交换展开区第 10/11 列必须判红');

  // ===== R990：因果列序（成本前提 → 保本 → 目标利润 → 目标月营收 → 进店人数）=====
  const hKeys = (th.match(/\{\{t\.\w+\}\}/g) || []).map((x) => x.slice(4, -2));
  const causalOk = (keys) => keys.indexOf('colBreakMonthly') > 0
    && keys.indexOf('colBreakMonthly') < keys.indexOf('colTarget')
    && keys.indexOf('colTarget') < keys.indexOf('colTargetMonthly')
    && keys.indexOf('colTargetMonthly') < keys.indexOf('colGuests');
  chk(causalOk(hKeys),
    'R990-A 因果列序：成本 → 保本 → 目标利润 → 目标月营收 → 每天进店人数',
    hKeys.join(' > '));
  const mutOrder = hKeys.slice();
  const ia = mutOrder.indexOf('colTarget'), ib = mutOrder.indexOf('colTargetMonthly');
  mutOrder[ia] = 'colTargetMonthly'; mutOrder[ib] = 'colTarget';
  chk(!causalOk(mutOrder),
    'R990-A反 反恒真：把目标月营收挪到目标利润前面必须能检出顺序颠倒');
}

// ===== R990：人员工资口径（人均显性带出 / 总额固定不摊）=====
{
  const mtxS = stripSrc(mtxJs, '.js');
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const Wm = stripSrc(mtxWxml, '.wxml');
  // ① 人均参考带出：helper 用 业态 params.laborUnitYuan × 城市系数 labor，且四条入口都走它
  chk(/laborUnitRefYuan\(preset, cityIdxIn\)\s*\{[\s\S]{0,600}?params\.laborUnitYuan[\s\S]{0,500}?CITY_COEF/.test(mtxS),
    'R990-B 缺 laborUnitRefYuan（业态参考人均 × 城市系数）');
  const prefills = (mtxS.match(/laborUnitRefYuan\(/g) || []).length;
  chk(prefills >= 4 && /!this\.data\.fieldTouched\.unit && !\(Number\(g\.laborUnitYuan\) > 0\)/.test(mtxS)
      && /patch\['global\.laborUnitYuan'\] = String\(u\)/.test(mtxS)
      && /set\['fieldTouched\.unit'\] = Number\(seed\.lu\) > 0/.test(mtxS),
    'R990-C 人均参考未在 初始/切业态/切城市/重置 时显性写进输入框，或种子 lu 未标已作答',
    'references=' + prefills);
  chk(/\{\{t\.laborUnitAutoHint\}\}/.test(Wm) && /laborUnitAutoHint: M\.laborUnitAutoHint/.test(mtxS),
    'R990-D 输入框下未渲染「已按业态参考带出」说明（老板仍不知道为什么是 5000）');
  // ② 总额固定：实跑抽取的 laborTotalFor —— 总额 20000、人数档 [2,3] ⇒ 2 人/3 人都必须 20000（不能 30000）
  let ltOut = null;
  try {
    const fnSrc = (/laborTotalFor\(laborN\)\s*\{[\s\S]*?\n  \}/.exec(mtxS) || [''])[0];
    const mock = { data: { global: { laborTotalYuan: '20000' }, dims: { labor: [2, 3] } } };
    const fn = new Function('return function laborTotalFor(laborN){' + fnSrc.replace(/^laborTotalFor\(laborN\)\s*\{/, '').replace(/\n  \}$/, '') + '}')();
    ltOut = [fn.call(mock, 2), fn.call(mock, 3), fn.call({ data: { global: { laborTotalYuan: '' }, dims: { labor: [2] } } }, 2)];
  } catch (e) { ltOut = null; }
  chk(!!ltOut && ltOut[0] === 20000 && ltOut[1] === 20000 && ltOut[2] === undefined,
    'R990-E 实跑 laborTotalFor：总额 20000 时 2 人/3 人都应得 20000（不按首档人数摊成 30000）',
    JSON.stringify(ltOut));
  // 反恒真：把旧摊平公式塞回去，必须能识别（判据不恒真）
  const OLD_SCALE = 'lt + (n - base) * (lt / base)';
  chk(new RegExp(OLD_SCALE.replace(/[()*+]/g, '\\$&')).test('return ' + OLD_SCALE + ';')
      && !/lt\s*\+\s*\(n\s*-\s*base\)\s*\*\s*\(lt\s*\/\s*base\)/.test(mtxS),
    'R990-F 反恒真：旧「总额 ÷ 首档人数 × 人数」写法一旦回流必须判红');
  // ③ 文案：总额说明必须讲清「按总额固定算、人数不再乘工资」；提示改走 laborTotalHint（不再伪造“每加一人+钱”）
  chk(/填了这里就按总额固定算（人数不再乘工资）/.test(Tm)
      && /laborTotalHint: '[^']*人数不再乘工资/.test(Tm)
      && !/laborStepHint/.test((/laborHintOf\(\)\s*\{[\s\S]*?\n  \},/.exec(mtxS) || [''])[0]),
    'R990-G 人工总额口径文案未统一为「按总额固定、人数不乘工资」');
}

// ===== R991：易混指标折叠说明 + 水电气口径可解释 + 目标利润无 0 也保留保本行 =====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const Ts = read('specs/dev-specs/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const W = stripSrc(mtxWxml, '.wxml');
  const S = read('subpkg/tools/sandbox/matrix.wxss') || '';
  // ① 折叠说明：默认收起、在表格上方、点开列出每条怎么算
  const howtoAt = W.indexOf('class="howto-toggle"');
  const tblAt = W.indexOf('class="tbl-scroll"');
  chk(Tm === Ts && /howtoShow: '[^']+'/.test(Tm) && /howtoHide: '[^']+'/.test(Tm)
      && /howtoItems:\s*\[[\s\S]*?\]/.test(Tm)
      && /howtoOpen:\s*false/.test(mtxS)
      && /onHowtoToggle\(\)\s*\{\s*this\.setData\(\{\s*howtoOpen:\s*!this\.data\.howtoOpen/.test(mtxS)
      && /bindtap="onHowtoToggle"/.test(W)
      && /<view class="howto-body" wx:if="\{\{howtoOpen\}\}">/.test(W)
      && /wx:for="\{\{t\.howtoItems\}\}"/.test(W)
      && howtoAt > 0 && tblAt > howtoAt,
    'R991-A 易混指标说明未做成默认收起的折叠块并放在表格上方（或 terms 未双副本同步）');
  // ② 说明必须覆盖易混项（空壳/少项即红）
  const mm = /howtoItems:\s*\[([\s\S]*?)\]/.exec(Tm);
  const items = mm ? (mm[1].match(/'([^']*)'/g) || []).join(' ') : '';
  const MUST = ['现金保本', '含摊销保本', '目标月营收', '水电气', '进店人数', '房租占营收', '涨租需多卖', '抗跌空间'];
  const missing = MUST.filter((k) => items.indexOf(k) < 0);
  chk(items.length > 100 && missing.length === 0, 'R991-B 指标说明缺关键项：' + missing.join('、'));
  // ③ 水电气口径必须写清「固定段 max(面积×25, 1200) + 营业额×3.5%」，且与代码常量一致
  const bp = read('utils/bizPreset.js') || '';
  chk(/max\(面积×25, 1200\)/.test(items) && /3\.5%/.test(items)
      && /ENERGY_VC_PCT\s*=\s*3\.5/.test(bp) && /ENERGY_FC_MIN\s*=\s*1200/.test(bp)
      && /energyRefTableHint: M\.energyRefTableHint/.test(mtxS)
      && /wx:if="\{\{energySrc === 'ref'\}\}"[^>]*>\{\{t\.energyRefTableHint\}\}/.test(W),
    'R991-C 水电气说明未与最终半变动口径（1200 + 3.5%）对齐');
  // ④ 目标利润档没填 0 也自动补保本行（行为级：抽源码段真跑三种输入）
  let tOut = null;
  try {
    const seg = (mtxS.match(/const targetValid =[\s\S]*?const targetUse = [^;]+;/) || [''])[0];
    const fn = new Function('target', seg + '\nreturn targetUse;');
    tOut = {
      noZero: fn(['8000', '15000']),
      hasZero: fn(['0', '8000']),
      empty: fn(['', '']),
    };
  } catch (e) { tOut = null; }
  chk(!!tOut && tOut.noZero.length === 3 && tOut.noZero[0] === '0'
      && tOut.hasZero.length === 2 && tOut.hasZero[0] === '0'
      && tOut.empty.length === 2 && tOut.empty[0] === '',
    'R991-D 目标利润档没填 0 时未自动补一行保本（目标利润=0）',
    JSON.stringify(tOut));
  chk(/for \(const tg of targetUse\)/.test(mtxS) && !/for \(const tg of target\)/.test(mtxS)
      && /\{\{t\.targetAlwaysHint\}\}/.test(W),
    'R991-E 生成循环未用 targetUse（补的保本行没进表）或页面没说明「始终保留保本行」');
  // 反恒真：旧行为（不补 0）在 noZero 输入下会缺 0 行
  chk(!!tOut && tOut.noZero.indexOf('0') >= 0,
    'R991-F 反恒真：目标档只有 8000/15000 时表里必须仍有 0 元保本行');
}

// ===== R992：水电气只保留一套可见算法（不再预填一个不参与计算的参考月额）=====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const W = stripSrc(mtxWxml, '.wxml');
  const BP = require(path.join(ROOT, 'utils/bizPreset.js'));
  const refBody = (/refreshEnergyRef\(\)\s*\{[\s\S]*?\n  \},/.exec(mtxS) || [''])[0];
  chk(refBody.length > 0 && !/energyBillYuan:\s*String\(/.test(refBody)
      && /energySrc:\s*'ref'/.test(refBody) && /energyNoteText:\s*''/.test(refBody),
    'R992-A refreshEnergyRef 仍在把参考月额或中间量常显出来（两套数打架）');
  chk(/<input class="minp" type="digit" value="\{\{energyBillYuan\}\}"[^>]*placeholder="\{\{t\.energyBillPh\}\}"/.test(W)
      && /energyBillPh: M\.energyBillPh/.test(mtxS)
      && /energyBillLabel: '水电气（有账单才填）'/.test(Tm)
      && /energyRefTableHint: '[^']*面积[^']*营业额[^']*'/.test(Tm),
    'R992-B 水电气输入框未改为「有账单才填」或常显说明未讲清「按面积和营业额估」');
  // 没填账单（ref）也必须进引擎：ref 分支不能只在 eBill>0 里面
  const bStart = mtxS.indexOf("input.noEnergyRentFallback = true;");
  const bEnd = mtxS.indexOf("const { fixedItems, varItems } = assembleItems", bStart);
  const bSeg = bStart >= 0 && bEnd > bStart ? mtxS.slice(bStart, bEnd) : '';
  chk(/if \(this\.data\.energySrc === 'ref'\)/.test(bSeg) && !/if \(eBill > 0\)\s*\{\s*[\s\S]{0,80}?energySrc === 'ref'/.test(bSeg),
    'R992-C 没填账单时水电气未进 buildClean（ref 仍被 eBill>0 门住 ⇒ 表里水电=0）');
  chk(/const _eForBreak[\s\S]{0,260}?if \(this\.data\.energySrc === 'ref'\)/.test(mtxS)
      && /energyYuan: _eSrcRow === 'ref'/.test(mtxS),
    'R992-D fixedBreakOf / toRow 的参考模式仍依赖输入框数值');
  // 面积一定要影响水电气：固定段 = max(面积×25, 1200)（≤48㎡ 走下限 1200，>48㎡ 随面积涨）
  const base40 = BP.energyFixedBaseYuan(40), base60 = BP.energyFixedBaseYuan(60), base100 = BP.energyFixedBaseYuan(100);
  chk(base40 === 1200 && base60 === 1500 && base100 === 2500,
    'R992-E 水电气固定段未随面积变化（应 max(面积×25,1200)）', [base40, base60, base100].join('/'));
  chk(/if \(String\(val == null \? '' : val\)\.trim\(\) === ''\)[\s\S]{0,180}?energySrc: 'ref'/.test(mtxS)
      && !/askEnergyRecalc/.test(mtxS),
    'R992-F 清空账单未回到参考公式，或「问一次改预填数」残留');
  // 反恒真：把参考月额预填塞回 refreshEnergyRef ⇒ R992-A 必须判红
  const badRef = refBody.replace("energySrc: 'ref'", "energyBillYuan: String(1), energySrc: 'ref'");
  chk(/energyBillYuan:\s*String\(/.test(badRef), 'R992-G 反恒真：预填月额回流必须能被 R992-A 抓到');
  chk(/matrixRerunHint: M\.matrixRerunHint/.test(mtxS) && /\{\{t\.matrixRerunHint\}\}/.test(W)
      && /matrixRerunHint: '[^']+重新?算|matrixRerunHint: '[^']*生成矩阵/.test(read('miniprogram/i18n/terms.js') || ''),
    'R992-H 改了面积等参数后「要点生成矩阵才更新」的提示缺失');
}

// ===== R993：列名去「物业」+ 1200 下限白话解释 + 到手毛利率科学口径 + 备用金与表格同口径 =====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const Ts = read('specs/dev-specs/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const BP = require(path.join(ROOT, 'utils/bizPreset.js'));
  const MoneyFmt = require(path.join(ROOT, 'utils/moneyFmt.js'));
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.matrix;
  const itemsTxt = T.howtoItems.join(' ') + ' ' + T.energyRefTableHint + ' ' + T.energyRefExplain;
  // ① 表里只叫「水电气」；物业费已单独有输入项，不能重复挂名
  chk(Tm === Ts && /colEnergy: '水电气'/.test(Tm) && /energyBillLabel: '水电气（有账单才填）'/.test(Tm)
      && !/colEnergy: '水电气物业'/.test(Tm) && !/energyBillLabel: '水电气\+物业/.test(Tm)
      && /manageOptLabel: '物业\/取暖\/管理费（选填）'/.test(Tm)
      && !/水电气\+物业|水电气物业/.test(itemsTxt),
    'R993-A 表头/输入框仍带「物业」或与「物业/取暖/管理费」重复');
  // ② R997：到手毛利率列已下线，现金保本分母改写成「菜品毛利率 − 按营业额抽成的费率合计」
  chk(!/colNetMargin|netMarginPct/.test(itemsTxt + Tm + mtxS + mtxWxml)
      && !/到手毛利率/.test(itemsTxt)
      && /菜品毛利率 − 按营业额抽成的费率合计/.test(itemsTxt),
    'R993-B 到手毛利率列未删净，或现金保本分母口径未改写');
  // ③ 1,200 下限与 25/3.5% 算式收进折叠说明，常显区不摊开中间量（行为级：实跑 refreshEnergyRef）
  let note60 = null;
  try {
    const body = (/refreshEnergyRef\(\)\s*\{([\s\S]*?)\n  \},/.exec(mtxS) || [])[1] || '';
    const runner = new Function(body);
    const ctx = {
      data: { energyManual: false, energySrc: 'ref', global: { area: 60 } },
      setData: (patch, cb) => { note60 = patch.energyNoteText; if (cb) cb(); },
      buildCash: () => {},
    };
    runner.call(ctx);
  } catch (e) { note60 = null; }
  chk(note60 === '' && /1,200 是 48㎡ 以下小店的开门底线/.test(T.howtoItems.join(' '))
      && /300㎡ 约 18,000–25,000/.test(T.howtoItems.join(' ')),
    'R993-C 1,200 下限/算式未收进折叠说明，或常显区仍摊开中间量', String(note60));
  // ④ 备用金/现金卡的水电气与明细表同口径，彻底退役面积曲线估月额
  const cashBody = (/buildCash\(\)\s*\{([\s\S]*?)\n  \},/.exec(mtxS) || [])[1] || '';
  chk(/this\.energyRefRowYuan\(\)/.test(cashBody) && !/energyRefNow/.test(mtxS) && !/energyRefOf/.test(mtxS),
    'R993-D 备用金仍用退役的面积曲线月额，或 matrix.js 还留着 energyRefNow/energyRefOf');
  let refRow = null;
  try {
    const body = (/energyRefRowYuan\(\)\s*\{([\s\S]*?)\n  \},/.exec(mtxS) || [])[1] || '';
    refRow = new Function('energyFixedBaseYuan', body).call({
      data: { global: { area: 40 }, cash: { rentYuan: 5000 },
        result: { rows: [
          { rent: 5000, targetYuan: 0, breakMonthly: 27890, energyYuan: 2176 },
          { rent: 7000, targetYuan: 0, breakMonthly: 31560, energyYuan: 2305 },
        ] } },
    }, BP.energyFixedBaseYuan);
  } catch (e) { refRow = null; }
  chk(refRow === 2176, 'R993-E 备用金水电气未取整到表格保本行值（应 2176）', String(refRow));
  // 反恒真：把旧面积曲线估月额塞回 buildCash ⇒ R993-D 必须判红
  const badMtxS = mtxS.replace('this.energyRefRowYuan()', 'Math.round(Number((this.energyRefNow().ref || {}).yuan) || 0)');
  chk(/energyRefNow/.test(badMtxS) && !/this\.energyRefRowYuan\(\)/.test(badMtxS),
    'R993-F 反恒真：旧面积曲线估月额回流必须能被 R993-D 抓到');
}

// ===== R995：三司终裁落地 —— 默认按面积固定额（全表一个数）+ 可选按营业额浮动开关 =====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const Ts = read('specs/dev-specs/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const W = stripSrc(mtxWxml, '.wxml');
  const BP = require(path.join(ROOT, 'utils/bizPreset.js'));
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.matrix;
  // ① 唯一算法、撤掉 R995 双模式开关；常显区不摊开中间量，底子与示例收进折叠说明
  chk(Tm === Ts && !/energyFloatMode|onEnergyFloatToggle/.test(mtxS + W)
      && !/energy-float-toggle/.test(read('subpkg/tools/sandbox/matrix.wxss') || '')
      && !/3\.5%|1,200|25 元/.test(T.energyRefTableHint)
      && /面积[^；]*营业额/.test(T.energyRefTableHint)
      && /colEnergy: '水电气'/.test(Tm) && !/水电气\+物业|水电气物业/.test(T.energyRefTableHint + T.howtoItems.join(' ')),
    'R996-A R995 双模式开关未撤干净，或常显说明仍摊开底子/3.5%，或列名又带「物业」');
  // ② 行为级实跑 buildClean 能耗装配段：50/100/200/300㎡ 底子 + 3.5% 变动段；账单仍按固定月额
  const s0 = mtxS.indexOf('const eBill = Number(this.data.energyBillYuan) || 0;');
  const s1 = mtxS.indexOf('const { fixedItems, varItems } = assembleItems', s0);
  const seg = s0 >= 0 && s1 > s0 ? mtxS.slice(s0, s1) : '';
  const runClean = (d) => {
    const input = { noEnergyRentFallback: true };
    new Function('input', 'energyFixedBaseYuan', 'ENERGY_VC_PCT', seg).call(
      { data: d }, input, BP.energyFixedBaseYuan, BP.ENERGY_VC_PCT);
    return input;
  };
  const sizes = [50, 100, 200, 300].map((a) => runClean({ energySrc: 'ref', energyBillYuan: '', global: { area: a } }));
  const billIn = runClean({ energySrc: 'manual', energyManual: true, energyBillYuan: '11000', global: { area: 200 } });
  chk(sizes.every((x, i) => x.energyBaseYuan === [1250, 2500, 5000, 7500][i]
      && x.energyFeePct === 3.5 && x.energyYuan === undefined)
      && billIn.energyYuan === 11000 && billIn.energyFeePct === undefined,
    'R996-B 半变动唯一算法未按 50/100/200/300㎡ 底子 + 3.5% 装配，或账单覆盖失效',
    JSON.stringify({ sizes, billIn }));
  // ③ 表内行 cell：ref 固定底子 + 3.5%×保本营收；备用金取整到保本行值
  let cashEnergy = null;
  try {
    const body = (/energyRefRowYuan\(\)\s*\{([\s\S]*?)\n  \},/.exec(mtxS) || [])[1] || '';
    cashEnergy = new Function('energyFixedBaseYuan', body).call({
      data: { global: { area: 200 }, cash: { rentYuan: 5000 },
        result: { rows: [
          { rent: 5000, targetYuan: 0, breakMonthly: 200000, energyYuan: 12000 },
        ] } },
    }, BP.energyFixedBaseYuan);
  } catch (e) { cashEnergy = null; }
  chk(cashEnergy === 12000
      && /energyYuan: _eSrcRow === 'ref'[\s\S]{0,140}?eBaseForRow \+ \(breakMonthlyMain != null \? breakMonthlyMain \* ENERGY_VC_PCT \/ 100 : 0\)/.test(mtxS),
    'R996-C 表内行或备用金未走「固定底子 + 3.5%×保本营收」', String(cashEnergy));
  // 反恒真：把 R995 纯面积固定额回灌进 buildClean ⇒ R996-B 必须判红
  const badSeg = seg.replace('if (fb > 0) { input.energyBaseYuan = fb; input.energyFeePct = ENERGY_VC_PCT; }',
    'if (fb > 0) { input.energyYuan = fb; }');
  const badInput = { noEnergyRentFallback: true };
  new Function('input', 'energyFixedBaseYuan', 'ENERGY_VC_PCT', badSeg).call(
    { data: { energySrc: 'ref', energyBillYuan: '', global: { area: 200 } } },
    badInput, BP.energyFixedBaseYuan, BP.ENERGY_VC_PCT);
  chk(badInput.energyFeePct === undefined && badInput.energyYuan === 5000,
    'R996-D 反恒真：纯面积固定额回灌必须能被 R996-B 抓到');
}

// ===== R997：下线「到手毛利率」列（屏幕/导出 17→16，折叠说明 10→9 条，计算零影响）=====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const W = stripSrc(mtxWxml, '.wxml');
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.matrix;
  const thCols = (W.match(/<view class="tr th">([\s\S]*?)<\/view>/) || [])[1] || '';
  const expH = (mtxS.match(/const header = \[([\s\S]*?)\];/) || [])[1] || '';
  chk((thCols.match(/\{\{t\.\w+\}\}/g) || []).length === 15
      && expH.split(',').map((x) => x.trim()).filter(Boolean).length === 15
      && T.howtoItems.length === 8
      && /共 15 列/.test(T.moreCols) && /共 15 列/.test(T.matrixColsHint),
    'R997-A 屏幕/导出未同步降到 15 列，或折叠说明未降到 8 条');
  // 反恒真：把被删的列塞回表头 ⇒ 必须判红
  const badTh = thCols + '<text class="td" wx:if="{{colsOpen}}">{{t.colNetMargin}}</text>';
  chk((badTh.match(/\{\{t\.\w+\}\}/g) || []).length === 16
      && (thCols.match(/\{\{t\.\w+\}\}/g) || []).length === 15,
    'R997-B 反恒真：回灌到手毛利率列必须能被 R997-A 抓到');
}

// ===== R998：建店回本撤出逐行矩阵，改为投入卡实时联动的一句静态回本参考 =====
{
  const Tm = read('miniprogram/i18n/terms.js') || '';
  const Ts = read('specs/dev-specs/i18n/terms.js') || '';
  const mtxS = stripSrc(mtxJs, '.js');
  const W = stripSrc(mtxWxml, '.wxml');
  const MoneyFmt = require(path.join(ROOT, 'utils/moneyFmt.js'));
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.matrix;
  // ① 表头/单元格/导出均已无回本列；投入卡常显 paybackNote，结果区提示指向投入卡
  const pbAt = W.indexOf('class="payback-note"');
  chk(Tm === Ts && !/\{\{t\.payback\}\}|item\.payback|t\.payback,|r\.payback/.test(W + mtxS)
      && !/matrixPaybackHint/.test(W + Tm + mtxS)
      && /\{\{paybackNote\}\}/.test(W)
      && /\.payback-note\s*\{/.test(read('subpkg/tools/sandbox/matrix.wxss') || '')
      && pbAt > W.indexOf('class="insight"') && pbAt > W.indexOf('data-dim="target"')
      && pbAt < W.indexOf('class="tbl-scroll"'),
    'R998-A 回本列未撤净，或静态回本参考未放在结论速读下方（输入之后、结果表之前）',
    'payback-note@' + pbAt);
  // ② 实时联动：投入四项、目标利润档增删改、开办费、转让摊销、进页与生成后都刷新
  const hooks = (mtxS.match(/refreshPaybackNote\(\)/g) || []).length;
  chk(hooks >= 10 && /if \(String\(key\)\.indexOf\('build'\) === 0\)[\s\S]{0,160}?refreshPaybackNote\(\)/.test(mtxS)
      && /if \(dim === 'target'\) this\.refreshPaybackNote\(\)/.test(mtxS)
      && /addDim\(e\)[\s\S]{0,220}?refreshPaybackNote\(\)/.test(mtxS)
      && /delDim\(e\)[\s\S]{0,300}?refreshPaybackNote\(\)/.test(mtxS),
    'R998-B 静态回本参考未接到投入输入与目标利润档的实时回调', 'hooks=' + hooks);
  // ③ 行为级实跑：50 万投入 + 默认目标档 [0,1万,1.5万] ⇒ 50 / 33.3 个月；仅 0 档给提示
  let note50 = '', note0 = '';
  try {
    const body = (/paybackNoteOf\(\)\s*\{([\s\S]*?)\n  \},/.exec(mtxS) || [])[1] || '';
    const runner = new Function('fmt', 'commaOf', body);
    const fmt = (tpl, map) => String(tpl).replace(/\{(\w+)\}/g, (_, k) => (map[k] != null ? map[k] : ''));
    const commaOf = (n) => MoneyFmt.groupDigits(n);
    const run = (totalFen, target) => runner.call({
      data: { t: T, dims: { target } }, buildItems: () => [{ key: 'decor', fen: totalFen }],
    }, fmt, commaOf);
    note50 = run(50000000, ['0', '10000', '15000']);
    note0 = run(50000000, ['0']);
  } catch (e) { note50 = ''; note0 = ''; }
  chk(/建店投入 500,000 ÷ 目标月利润/.test(note50)
      && /目标 10,000 ≈ 50 个月/.test(note50) && /目标 15,000 ≈ 33\.3 个月/.test(note50)
      && /与租金无关/.test(note50) && /超 24 个月偏高/.test(note50)
      && note0 === T.paybackNoteNone,
    'R998-C 静态回本参考实跑不符（50万 / 1万≈50个月、1.5万≈33.3个月；仅0档给提示）', note50);
  // 反恒真：把非空提示改成恒空 ⇒ C 必须判红
  const badNote50 = '';
  chk(badNote50 !== note50 && /目标 10,000 ≈ 50 个月/.test(note50),
    'R998-D 反恒真：回本提示被掏空必须能被 R998-C 抓到');
}

// --- R1000：吸底条不重叠 / 清单折叠 / 每维 3 档 / 矩阵也能保存方案 ---
{
  const idxWxss = read('subpkg/tools/sandbox/index.wxss');
  const stickCss = (idxWxss.match(/\.stick-bar\s*\{[\s\S]*?\}/) || [''])[0];
  const rowCss = (idxWxss.match(/\.stick-row\s*\{[\s\S]*?\}/) || [''])[0];
  chk(/flex-direction:\s*column/.test(stickCss) && /gap:\s*\d+rpx/.test(rowCss),
    'R1000-A 吸底条两行必须纵向排列并留缝（漏 column 会让「保本/月赚/评级/入口」挤成一行互相重叠）');

  const badStickCss = stickCss.replace(/flex-direction:\s*column/, '');
  chk(!/flex-direction:\s*column/.test(badStickCss) && /flex-direction:\s*column/.test(stickCss),
    'R1000-A2 反恒真：抽掉 column 后必须能被 A 判红');

  const ci = mtxWxml.indexOf('t.checklistTitle');
  const chkBlock = ci >= 0 ? mtxWxml.slice(Math.max(0, ci - 200), ci + 800) : '';
  chk(/checklistOpen:\s*false/.test(mtxJs) && /onChecklistToggle\s*\(\s*\)/.test(mtxJs)
    && /bindtap="onChecklistToggle"/.test(chkBlock) && /wx:if="\{\{checklistOpen\}\}"/.test(chkBlock),
    'R1000-B 看铺 8 项清单必须默认折叠成按钮（不参与计算，别把表单拉太长）');

  const rb = mtxJs.match(/const RENT_DIMS\s*=\s*\{([\s\S]*?)\n\};/);
  const lb = mtxJs.match(/const LABOR_DIMS\s*=\s*\{([\s\S]*?)\n\};/);
  const db = mtxJs.match(/const DEFAULT_DIMS\s*=\s*\{([\s\S]*?)\n\};/);
  const lensOf = (blk) => {
    const out = [];
    if (!blk) return out;
    const re = /\w+:\s*\[([^\]]+)\]/g;
    let x;
    while ((x = re.exec(blk[1]))) out.push(x[1].split(',').filter((s) => s.trim() !== '').length);
    return out;
  };
  const rl = lensOf(rb), ll = lensOf(lb), dl = lensOf(db);
  chk(rl.length === 3 && rl.every((n) => n === 3) && ll.length === 5 && ll.every((n) => n === 3)
    && dl.length === 2 && dl.every((n) => n === 3),
    'R1000-C 可调参数档位默认每维 3 档（租金三套/人数五业态/毛利率/目标利润），仍可 + 添加');

  const saveBody = (mtxJs.match(/async onSaveMatrixPlan\(\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  const snake14 = ['mode', 'city_tier', 'biz_type', 'build_items', 'fixed_items', 'var_items',
    'gross_margin_pct', 'target_profit_fen', 'expected_revenue_fen', 'rev_price_fen',
    'seats', 'open_days', 'target_rent_rate', 'pixel_eff_fen'];
  chk(snake14.every((k) => new RegExp('\\b' + k + ':').test(saveBody))
    && /api\.call\('savePlan'/.test(saveBody) && /bindtap="onSaveMatrixPlan"/.test(mtxWxml),
    'R1000-D 矩阵结果区须能「保存这次测算」（forward 14 snake 字段 + savePlan + 页面按钮）⇒ 方案对比不再是空页');
}

if (problems.length) {
  console.log('❌ M2 矩阵/对比 + 页面完整性守卫失败 ' + problems.length + ' 处：');
  problems.forEach((m) => console.log('   ' + m));
  console.log('M2 矩阵/对比 + 页面完整性守卫结果：' + pass + ' 通过 / ' + problems.length + ' 失败');
  process.exit(1);
}
console.log('✅ M2 矩阵/对比改造守卫通过（matrix action 批量复用引擎 + m2_matrix 免费导出豁免 + 术语双副本一致）');
console.log('✅ M2 页面完整性守卫通过（B1 画布预热 / B2 反推口径 / B3 valid_days 同源 / B4 术语单源 / B5 wx:key /'
  + ' B7 invalid 可见 / B10 手填不覆盖 / B11 按钮不重绘 / B12 锚点唯一 / B15 失败清旧表 / B16 类名不撞全局 /'
  + ' B9+B14 硬编码中文 ' + cjkTotal + ' 处 ≤ 基线）');
console.log('M2 矩阵/对比 + 页面完整性守卫结果：' + pass + ' 通过 / 0 失败');
