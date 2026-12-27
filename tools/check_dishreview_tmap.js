// tools/check_dishreview_tmap.js —— R914 守卫：`data.t` 白名单只能放字符串
//
// 为什么必须有这一套（真机血案 R914）：
//   老板打开「菜单分析」直接弹「系统异常，请稍后重试」，点导入数据下方全白。
//   真因：`restText: decActions.length > 2 ? TT.decRestText(...) : ''`
//     —— `TT` = `this.data.t`，而 `decRestText` 从 R804 起**从未注册进白名单**；
//     且它是**函数**，就算注册进 `data` 也会在 JSON 序列化时被丢掉（本次实测：注册后仍报同一句）。
//   ⇒ 抛 `TypeError: TT.decRestText is not a function` → 被 init/load 的 catch 接住
//     → `api.toastError(e)` 拿不到 code → `msgOf(undefined)` 兜底成「系统异常」。
//   ⚠️ 为什么门禁此前全绿：**空数据时 decActions=0，那行根本不执行**。
//      只有"真导了销量、真算出 >2 条动作"的店才崩 —— 空态自测、页面桩（无数据）都碰不到。
//
// 三条判据（全部静态可判，不依赖数据）：
//   A. `t:{}` 里**不许出现函数**（值必须来自 TERMS 的字符串字段）——否则序列化必丢。
//   B. 代码里凡 `TT.<name>(` 以**调用**形式出现 ⇒ `<name>` 必须能从 `TERMS` 直接取到函数，
//      且**不许**依赖 `data.t`（`TT` 是 data 副本）。
//   C. 变异回灌：把正确写法改回 `TT.<name>(` ⇒ B 必须转红。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');
const src = fs.readFileSync(PAGE, 'utf8');
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;

// 🔴 必须**先剥注释**再扫描：
//   本仓反复踩「被注释喂成恒真/恒假」——本轮首跑就中标：修复注释里写了
//   `TT.decRestText(...)` 作反例，被扫描当成"真有这个调用"⇒ B1/A2 假红。
//   注释不是代码，判据一律只看**去掉注释后的源码**。
//   ⚠️ 别用正则一把梭剥注释（会误伤字符串里的 `//`，如 URL）：这里按字符走一遍。
function stripComments(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  let state = 'code';   // code | line | block | sq | dq | tpl
  while (i < n) {
    const c = code[i], c2 = code[i + 1];
    if (state === 'code') {
      if (c === '/' && c2 === '/') { state = 'line'; i += 2; continue; }
      if (c === '/' && c2 === '*') { state = 'block'; i += 2; continue; }
      if (c === "'") { state = 'sq'; out += c; i += 1; continue; }
      if (c === '"') { state = 'dq'; out += c; i += 1; continue; }
      if (c === '`') { state = 'tpl'; out += c; i += 1; continue; }
      out += c; i += 1; continue;
    }
    if (state === 'line') { if (c === '\n') { state = 'code'; out += c; } i += 1; continue; }
    if (state === 'block') { if (c === '*' && c2 === '/') { state = 'code'; i += 2; } else i += 1; continue; }
    // 字符串内：原样保留，处理转义
    if (c === '\\') { out += c + (c2 === undefined ? '' : c2); i += 2; continue; }
    if ((state === 'sq' && c === "'") || (state === 'dq' && c === '"') || (state === 'tpl' && c === '`')) {
      state = 'code';
    }
    out += c; i += 1;
  }
  return out;
}
const srcNoComment = stripComments(src);
// 行数必须守恒（剥注释不删行）⇒ 报错行号仍对得上
const lineGap = src.split('\n').length - srcNoComment.split('\n').length;
// 行数不必严格守恒（块注释整行被吞就会少几行），只做上限宽松校验
if (lineGap > 30) { console.log('🔴 剥注释后行数差 ' + lineGap + '，剥注释实现有问题'); process.exit(1); }

let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '✅ ' : '🔴 ') + n + (x ? ' —— ' + x : '')); };

// ---- 切出 data.t 块 ----
const tStart = srcNoComment.indexOf('    t: {');
const tEnd = srcNoComment.indexOf('\n    },', tStart);
if (tStart < 0 || tEnd < 0) { console.log('🔴 找不到 data.t 块'); process.exit(1); }
const tBlock = srcNoComment.slice(tStart, tEnd);

// ---- A：t 块里每一项的值形态 ----
// 逐行抓 `key: <expr>,`，判断 expr 是否是「纯 TERMS.xxx 取值」（允许 TERMS.card.xxx / 三元走 TERMS）
const entries = [];
const re = /^\s{6}([A-Za-z_$][\w$]*)\s*:\s*([\s\S]*?),?\s*$/gm;
let m;
while ((m = re.exec(tBlock)) !== null) entries.push({ key: m[1], expr: m[2].trim() });

t('A0 data.t 条目数 > 100（确认切块正确）', entries.length > 100, '条数=' + entries.length);

// 值里出现 `=>`/`function`/`(` 紧跟参数 ⇒ 视为函数
const funcLike = entries.filter((e) => /=>|function\s*\(/.test(e.expr));
t('A1 data.t 里没有箭头函数/function（data 走序列化，函数必丢）',
  funcLike.length === 0, funcLike.map((e) => e.key).join(',') || '无');

// 更实的判据：取值必须落在 TERMS 命名空间（不是直接 require 之外的运行时值）
const notFromTerms = entries.filter((e) => !/^TERMS\.|^'|^"|^[0-9.]+$/.test(e.expr));
t('A2 data.t 的值都直接取自 TERMS（单源，不在这里现算）',
  notFromTerms.length === 0, notFromTerms.map((e) => e.key + '=' + e.expr.slice(0, 40)).join(' | ') || '全部合规');

// ---- B：函数型文案必须直取 TERMS，不许经 TT ----
// 抓所有 `TT.<name>(` 调用（TT 是 data.t 的副本，函数到不了）
const ttCalls = [];
const reCall = /\bTT\.([A-Za-z_$][\w$]*)\s*\(/g;
while ((m = reCall.exec(srcNoComment)) !== null) {
  // 排除 "const TT = this.data.t;" 这类声明本身（不匹配，因带 `(` 才算）
  ttCalls.push({ name: m[1], idx: m.index });
}
t('B1 没有 `TT.xxx(` 形式的调用（TT=data.t 副本，函数型文案必失效）',
  ttCalls.length === 0, ttCalls.map((c) => c.name).join(',') || '无');

// 正向：函数型文案确实从 TERMS 直取，且 TERMS 里真的是函数
const directCalls = [];
const reDirect = /\bTERMS\.card\.([A-Za-z_$][\w$]*)\s*\(/g;
while ((m = reDirect.exec(srcNoComment)) !== null) directCalls.push(m[1]);
const badDirect = directCalls.filter((n) => typeof TERMS.card[n] !== 'function');
t('B2 所有 `TERMS.card.xxx(` 的 xxx 在单源里真是函数',
  badDirect.length === 0, badDirect.join(',') || '共 ' + directCalls.length + ' 处全对');

// 关键回归锚点：R914 的那段死算（R615 决策台）必须**整段不再存在**。
//   ⚠️ 首版这条写的是「decRestText 必须以 TERMS 直取形态存在」—— 后来 R914 收尾时发现
//     那段计算**算完从未进 setData、wxml 零引用**（R913j 删块时只清了 data 字段、漏清计算）
//     ⇒ 正确处置是**整段删除**，不是"修好让它继续白算"。
//   ⇒ 判据改为：`decision` 对象与 buildDishDecision 调用都不得在本页复活。
//     这比钉某个函数调用的写法更稳：只要有人把决策台接回来，A/B 判据管写法，这条管"该不该有"。
t('B3 本页不得复活 R615 决策台（decision 对象 / buildDishDecision 调用）—— R913j 已删、R914 清残留',
  !/\bconst\s+decision\s*=/.test(srcNoComment) && !/buildDishDecision\s*\(/.test(srcNoComment),
  /\bconst\s+decision\s*=/.test(srcNoComment) ? 'decision 对象复活了' : '已清干净');

// ---- C：变异回灌（证守卫有分辨力）----
//   往变异体里塞一句 `TT.decRestText(x)` ⇒ B1 必须转红（证明 B1 不是恒真）。
// 🔴 R919：锚点从「`const totals = this.fmtTotals(d.totals);`」换成**结构性锚点**。
//   原锚点绑死了一行业务代码，R919 把 totals 改成 null 之后锚点失配 ⇒ C1/C2 双双报
//   「变异未注入」，守卫从"有分辨力"退化成"永远说不清"。
//   这是本仓老坑（判据绑死实现细节）：变异注入应该锚**稳定的结构**，不该锚会变的业务行。
//   现在锚 `setData(` 之前那段（load() 里必然存在），并把插入点放到 `const totals` 之前。
{
  const BAD_LINE = "const restText = TT.decRestText(1);";
  const ANCHOR = 'const totals =';
  const mutated = srcNoComment.indexOf(ANCHOR) >= 0
    ? srcNoComment.replace(ANCHOR, BAD_LINE + '\n    ' + ANCHOR)
    : srcNoComment;
  const stillClean = mutated === srcNoComment;
  // 变异体里重算 B1 判据
  const mutCalls = [];
  const reMut = /\bTT\.([A-Za-z_$][\w$]*)\s*\(/g;
  let mm;
  while ((mm = reMut.exec(mutated)) !== null) mutCalls.push(mm[1]);
  t('C1 变异回灌：塞入 TT.decRestText( 后 B1 必须转红（守卫有分辨力）',
    !stillClean && mutCalls.indexOf('decRestText') >= 0,
    stillClean ? '变异未注入（锚点 `const totals =` 未命中，需同步守卫）' : '变异后 TT 调用=' + mutCalls.join(','));
}
// C2：把 decision 对象塞回去 ⇒ B3 必须判红。
{
  const ANCHOR2 = 'const totals =';
  const mutated2 = srcNoComment.indexOf(ANCHOR2) >= 0
    ? srcNoComment.replace(ANCHOR2, 'const decision = {};\n    ' + ANCHOR2)
    : srcNoComment;
  const b3 = !/\bconst\s+decision\s*=/.test(mutated2);
  t('C2 变异回灌：把 decision 对象塞回去 ⇒ B3 必须判红', b3 === false, b3 ? '变异失败' : '变异有效');
}

// ---- D（R977 2026-12-26）：菜单分析首屏两组示意图（纯文字老板看不懂）+ 示例 + WorkBuddy 提示词 ----
const WXML = fs.readFileSync(path.join(ROOT, 'pages/m3/dishreview/index.wxml'), 'utf8');
const WXML_NOCMT = WXML.replace(/<!--[\s\S]*?-->/g, ' ');
const hasGuide = (w) => /class="dr-guide"/.test(w) && /class="dr-tbl"/.test(w) && /class="dr-quad"/.test(w) && /class="[^"]*\bdr-wb\b/.test(w);
t('D1 首屏示意块：输入表(dr-tbl) + 四象限(dr-quad) + WorkBuddy 提示词(dr-wb) 三件都在',
  hasGuide(WXML_NOCMT));
t('D2 示意接线：填入示例 onFillSample + 复制提示词 onCopyWbPrompt 在 js 都有真实现（含 setClipboardData）',
  /bindtap="onFillSample"/.test(WXML_NOCMT) && /bindtap="onCopyWbPrompt"/.test(WXML_NOCMT)
  && /onFillSample\(\)\s*\{/.test(srcNoComment) && /onCopyWbPrompt\(\)\s*\{/.test(srcNoComment)
  && /setClipboardData/.test(srcNoComment));
t('D3 四象限示意两轴说清（销量 / 每份毛利额）+ 四格各带一句（副标题）',
  /销量/.test(String(TERMS.card.drQuadAxisX)) && /毛利额/.test(String(TERMS.card.drQuadAxisY))
  && /drQuadAxisX/.test(WXML_NOCMT) && /drQuadAxisY/.test(WXML_NOCMT)
  && /drQuadStarSub/.test(WXML_NOCMT) && /drQuadCutSub/.test(WXML_NOCMT));
t('D4 输入框占位不再塞样例表（样例行改由 drSample 示意表 + drSampleText 示例承担）',
  !/2026-12-01/.test(String(TERMS.card.reviewPastePh)) && /2026-12-01/.test(String(TERMS.card.drSampleText))
  && /drSampleText/.test(srcNoComment));
// 反恒真：把 dr-guide 类名改掉 ⇒ D1 必须不再成立（证明 D1 不是恒真）
t('D5 反恒真：挖掉 dr-guide ⇒ D1 判据必须判否', hasGuide(WXML_NOCMT.replace('class="dr-guide"', 'class="dr-xx"')) === false);

// ---- E（R977 追加 · 李老师 2026-12-26）：菜单分析要标明数据是「一个时段」而不是一天 ----
const hasPeriod = (w) => /class="dr-period"/.test(w) && /drPeriodNote/.test(w);
t('E1 首屏输入示意卡有醒目的时段声明（dr-period 渲染 + drPeriodNote 已进 t 白名单 + 文案含「不是一天」）',
  hasPeriod(WXML_NOCMT) && /drPeriodNote:\s*TERMS\.card\.drPeriodNote/.test(srcNoComment)
  && /不是一天/.test(String(TERMS.card.drPeriodNote)));
t('E2 导入提示/空态同步时段口径（menuColsTip 与 reviewEmpty 都含「时段」）',
  /时段/.test(String(TERMS.card.menuColsTip)) && /时段/.test(String(TERMS.card.reviewEmpty))
  && /导入销量表/.test(String(TERMS.card.reviewEmpty)));
t('E3 预览少于 7 天出黄字提醒（fewDaysText：days<7 才拼、wxml 渲染、不拦导入）',
  /const fewDaysText\s*=\s*\(days\s*>=\s*1\s*&&\s*days\s*<\s*7\)/.test(srcNoComment)
  && /fewDaysText:\s*fewDaysText/.test(srcNoComment)
  && /pv\.fewDaysText/.test(WXML_NOCMT) && /\{d\}/.test(String(TERMS.card.menuPvFewDays)));
// 反恒真：挖掉 dr-period ⇒ E1 判据必须判否
t('E4 反恒真：挖掉 class="dr-period" ⇒ E1 判据必须判否', hasPeriod(WXML_NOCMT.replace('class="dr-period"', 'class="dr-xx"')) === false);

// ---- F（R979 2026-12-27）：首屏收拢 + 扶正微信选文件 + WorkBuddy 电脑端三步 ----
const judgeFold = (w, s) => /guideOpen:\s*false/.test(s) && /toggleGuide\(\)\s*\{/.test(s)
  && /bindtap="toggleGuide"/.test(w)
  && /<view class="dr-guide" wx:if="{{guideOpen}}">/.test(w);
t('F1 R979 首屏图例与 WorkBuddy 折叠：默认收起 + 可点展开（导入操作第一屏可见）',
  judgeFold(WXML_NOCMT, srcNoComment));
const judgePrimary = (w) => {
  const iChoose = w.indexOf('bindtap="onMenuChooseFile"');
  const iPaste = w.indexOf('bindtap="onMenuImport"');
  return iChoose >= 0 && iPaste > iChoose
    && /推荐/.test(String(TERMS.card.menuChooseFile))
    && /粘贴/.test(String(TERMS.card.menuImportBtn))
    && /menu-paste-ta/.test(w)
    && /menu-paste-lbl/.test(w);
};
t('F2 R979 主通道扶正：选微信文件排在粘贴之前且标「推荐」，粘贴降级为文字表格备选',
  judgePrimary(WXML_NOCMT));
const wbPrompt = String(TERMS.card.drWbPrompt || '');
t('F3 R979 WorkBuddy 电脑端三步（下载→导出 CSV→发微信）+「不用也可以」明示',
  /下载/.test(wbPrompt) && /CSV/.test(wbPrompt) && /文件传输助手/.test(wbPrompt)
  && /复制这段话发给 WorkBuddy/.test(String(TERMS.card.drWbCopy || ''))
  && /不用 WorkBuddy/.test(String(TERMS.card.drWbNote || ''))
  && /drWbNote/.test(WXML_NOCMT) && /drWbPrompt/.test(WXML_NOCMT));
const swapped = WXML_NOCMT.replace('bindtap="onMenuChooseFile"', '__TMP__')
  .replace('bindtap="onMenuImport"', 'bindtap="onMenuChooseFile"')
  .replace('__TMP__', 'bindtap="onMenuImport"');
t('F4 反恒真：把选文件与粘贴按钮顺序对调 ⇒ F2 判据必须判否',
  judgePrimary(swapped) === false && judgePrimary(WXML_NOCMT) === true);

// ---- G（R980 审计修复）：P0 实测兼容 + P1 口径一致性 ----
const { summarizePreview } = require(path.join(ROOT, 'utils/dishReviewPreview.js'));
const S = require(path.join(ROOT, 'cloudfunctions/importSalesBill/service.js'));
const SAMPLE_ROWS = [
  ['日期', '商品名称', '销量', '销售额'],
  ['2026-12-01', '宫保鸡丁', '26', '338'],
  ['2026-12-01', '鱼香肉丝', '18', '252'],
  ['2026-12-02', '宫保鸡丁', '24', '312'],
  ['2026-12-02', '鱼香肉丝', '20', '280'],
];
// 真跑生产解析器：选文件主通道（localChecked=null）拿到 C/G 形态的真实预览出参
const parsedC = S.parseDishSalesC(SAMPLE_ROWS, { platform: 'pos' });
const pvC = { groups: parsedC.groups, totals: parsedC.totals,
  nonInt: parsedC.nonInt, zeroAmountQty: parsedC.zeroAmountQty, unmatched: parsedC.unmatched };
const sumC = summarizePreview(pvC, null);
t('G1 实测 C/G 预览（生产 parseDishSalesC 出参，无 localChecked）⇒ 行数/首末日/天数正确',
  sumC.rowsN === 4 && sumC.from === '2026-12-01' && sumC.to === '2026-12-02' && sumC.days === 2,
  JSON.stringify(sumC));
t('G2 实测 A/B 预览（totals.rows + 云端 granularity）兼容不变',
  (() => {
    const s = summarizePreview({ totals: { rows: 4 }, periodFrom: '2026-11-01',
      periodTo: '2026-11-30', granularity: { days: 30 } }, null);
    return s.rowsN === 4 && s.from === '2026-11-01' && s.to === '2026-11-30' && s.days === 30;
  })());
t('G3 反恒真：旧逻辑只读 p.totals.rows 在 C/G 预览必为 0（证明 G1 非恒真）',
  !Number(pvC.totals && pvC.totals.rows) && sumC.rowsN === 4);
t('G4 页面 _runPreview 用单源 summarizePreview，不再内联读 p.totals.rows',
  /summarizePreview\s*\(\s*p\s*,\s*localChecked\s*\)/.test(srcNoComment)
  && !/p\.totals\s*&&\s*p\.totals\.rows/.test(srcNoComment));
t('G5 onMapUnmatched 直接消费 cardOptions 字符串数组（不再误取 .name 致 undefined）',
  /const cardOptions\s*=\s*codes\.map\(\(cc\)\s*=>/.test(srcNoComment)
  && /const cards\s*=\s*\(this\.data\.cardOptions\s*\|\|\s*\[\]\)\.slice\(0,\s*MAX\);/.test(srcNoComment)
  && !/cardOptions[\s\S]{0,80}\.map\(\(c\)\s*=>\s*c\.name\)/.test(srcNoComment));
t('G6 免费档四象限说明区分「不含毛利」而非「菜太少」（且守合规不提开通/升级/解锁）',
  /isFree\s*&&\s*!quadrant\.ok\s*&&\s*!quadrant\.reason/.test(srcNoComment)
  && /reason:\s*'free_no_margin'/.test(srcNoComment)
  && /不是菜太少/.test(String(TERMS.card.quadFreeNoMargin || ''))
  && !/开通|升级|解锁/.test(String(TERMS.card.quadFreeNoMargin || '')));
t('G7 两通道覆盖二次确认对称 + 落库回执可见（pruneFailed/nonInt/zeroAmountQty）',
  (srcNoComment.match(/_confirmCoverIfNeeded\s*\(/g) || []).length >= 3
  && (srcNoComment.match(/_importReceiptText\s*\(res\)/g) || []).length === 3
  && /pruneFailed/.test(srcNoComment) && /nonInt/.test(srcNoComment) && /zeroAmountQty/.test(srcNoComment)
  && /importReceiptText/.test(WXML_NOCMT)
  && /\{n\}/.test(String(TERMS.card.menuReceiptPruneFailed || ''))
  && /\{n\}/.test(String(TERMS.card.menuReceiptNonInt || ''))
  && /\{n\}/.test(String(TERMS.card.menuReceiptZeroAmt || '')));
t('G8 导出抬头与明细统计列写实际数据时段（statPeriod），不再写当前自然月',
  /const statPeriod\s*=\s*this\.data\.month\s*\|\|/.test(srcNoComment)
  && /shopName\s*\+\s*' · '\s*\+\s*statPeriod/.test(srcNoComment)
  && /'统计时段'/.test(srcNoComment)
  && /statPeriod,\s*'仅堂食；外卖\/团购不纳入'/.test(srcNoComment));

console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
