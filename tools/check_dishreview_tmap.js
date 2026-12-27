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
t('D2 示意接线：折叠区「复制 WorkBuddy 提示词 onCopyWbPrompt」有真实现（含 setClipboardData）',
  /bindtap="onCopyWbPrompt"/.test(WXML_NOCMT)
  && /onCopyWbPrompt\(\)\s*\{/.test(srcNoComment)
  && /setClipboardData/.test(srcNoComment));
t('D3 四象限示意两轴说清（销量 / 每份毛利额）+ 四格各带一句（副标题）',
  /销量/.test(String(TERMS.card.drQuadAxisX)) && /毛利额/.test(String(TERMS.card.drQuadAxisY))
  && /drQuadAxisX/.test(WXML_NOCMT) && /drQuadAxisY/.test(WXML_NOCMT)
  && /drQuadStarSub/.test(WXML_NOCMT) && /drQuadCutSub/.test(WXML_NOCMT));
t('D4 粘贴输入框已下线（R981 单通道）：示例只留 drSample 示意表，粘贴相关术语/字段清干净不复活',
  /wx:for="\{\{drSample\}\}"/.test(WXML_NOCMT)
  && !/menu-paste-ta|reviewPastePh|drSampleFill|menuImportBtn|menuOr|menuPasteLabel/.test(WXML_NOCMT)
  && typeof TERMS.card.reviewPastePh === 'undefined'
  && typeof TERMS.card.drSampleText === 'undefined'
  && typeof TERMS.card.menuImportBtn === 'undefined'
  && !/reviewPastePh|drSampleText|drSampleFill|menuImportBtn|menuOr|menuPasteLabel|pasteParser/.test(srcNoComment));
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
const judgePrimary = (w, s) => {
  const nChoose = (w.match(/bindtap="onMenuChooseFile"/g) || []).length;
  return nChoose === 1
    && !/bindtap="onMenuImport"/.test(w)
    && !/<textarea|bindinput="onPasteInput"|menu-paste-ta|menu-paste-lbl|dr-sample-try/.test(w)
    && /async onMenuChooseFile\(\)/.test(s)
    && !/async onMenuImport\(\)|onPasteInput\(\)|onFillSample\(\)/.test(s)
    && !/pasteParser/.test(s)
    && !/粘贴/.test(String(TERMS.card.menuChooseFile));
};
t('F2 R981 单通道：导入只留「从微信选表格文件」一个按钮（粘贴框/示例填入/第二按钮全下线）',
  judgePrimary(WXML_NOCMT, srcNoComment));
const wbPrompt = String(TERMS.card.drWbPrompt || '');
t('F3 R979 WorkBuddy 电脑端三步（下载→导出 CSV→发微信）+「不用也可以」明示',
  /下载/.test(wbPrompt) && /CSV/.test(wbPrompt) && /文件传输助手/.test(wbPrompt)
  && /复制这段话发给 WorkBuddy/.test(String(TERMS.card.drWbCopy || ''))
  && /不用 WorkBuddy/.test(String(TERMS.card.drWbNote || ''))
  && /drWbNote/.test(WXML_NOCMT) && /drWbPrompt/.test(WXML_NOCMT));
const withPasteBack = WXML_NOCMT.replace('<view id="menuFeedbackAnchor"></view>',
  '<button bindtap="onMenuImport">粘贴导入</button><textarea class="menu-paste-ta"></textarea><view id="menuFeedbackAnchor"></view>');
t('F4 反恒真：把旧的粘贴输入框/按钮塞回 WXML ⇒ F2 判据必须判否',
  judgePrimary(withPasteBack, srcNoComment) === false && judgePrimary(WXML_NOCMT, srcNoComment) === true);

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
  srcNoComment.indexOf('summarizePreview(Object.assign({ days: (res && res.days) }, p), localChecked)') >= 0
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
t('G7 单通道覆盖二次确认 + 落库回执可见（pruneFailed/nonInt/zeroAmountQty）',
  (srcNoComment.match(/_confirmCoverIfNeeded\s*\(/g) || []).length >= 2
  && (srcNoComment.match(/_importReceiptText\s*\(res\)/g) || []).length === 2
  && /pruneFailed/.test(srcNoComment) && /nonInt/.test(srcNoComment) && /zeroAmountQty/.test(srcNoComment)
  && /importReceiptText/.test(WXML_NOCMT)
  && /\{n\}/.test(String(TERMS.card.menuReceiptPruneFailed || ''))
  && /\{n\}/.test(String(TERMS.card.menuReceiptNonInt || ''))
  && /\{n\}/.test(String(TERMS.card.menuReceiptZeroAmt || '')));
t('G8 导出抬头与明细统计列写实际数据时段（statPeriod），不再写当前自然月',
  /const statPeriod\s*=\s*this\.data\.month\s*\|\|/.test(srcNoComment)
  && /shopName\s*\+\s*' · '\s*\+\s*statPeriod/.test(srcNoComment)
  && /'统计时段'/.test(srcNoComment)
  && /statPeriod,\s*'按已导入表；订单\/团购不纳入'/.test(srcNoComment)
  && !/仅堂食/.test(String(TERMS.card.quadBoundary || ''))
  && /堂食\/外卖统计表都算/.test(String(TERMS.card.quadBoundary || '')));

// ---- H（R981 · 李老师真机「在菜单分析导进一个文件，没有反应」）----
//   R979 把「从微信选表格文件」主按钮挪到导入卡片顶部后，预览卡 / 报错 / 回执仍长在
//   文字表格与粘贴按钮下面（折叠线以外）⇒ 选文件、上传、识别都成功了，屏幕却没变化；
//   另：wx.chooseMessageFile 原写法直接 await（赌 Promise 化），若基础库只走回调，
//   await 得 undefined ⇒ 读 tempFiles 抛 TypeError ⇒ 被 catch 当「用户取消」静默吞掉。
const judgeCbChoose = (s, w) => !/await\s+wx\.chooseMessageFile\s*\(/.test(s)
  && /chooseMessageFile\(\{/.test(s)
  && /success:\s*\(r\)\s*=>\s*resolve\(r\)/.test(s)
  && /fail:\s*\(e\)\s*=>\s*reject\(/.test(s)
  && /\{\{\s*pvBusy\s*\?\s*t\.menuPvBusy\s*:\s*t\.menuChooseFile\s*\}\}/.test(w);
t('H1 选文件改回调式（不赌 Promise 化）+ 识别中按钮显示「正在识别…」',
  judgeCbChoose(srcNoComment, WXML_NOCMT));
const oldChooseSrc = (() => {
  const a = srcNoComment.indexOf('    let file;\n    try {');
  if (a < 0) return '';
  const b = srcNoComment.indexOf('    if (!file) return;', a);
  if (b < 0) return '';
  const old = "    let file;\n    try {\n      const res = await wx.chooseMessageFile({ count: 1, type: 'file', extension: ['xlsx', 'csv', 'xls'] });\n      file = res.tempFiles && res.tempFiles[0];\n    } catch (e) {\n      return;\n    }\n";
  return srcNoComment.slice(0, a) + old + srcNoComment.slice(b);
})();
t('H2 反恒真：旧写法（直接 await wx.chooseMessageFile）⇒ H1 判据必须判否',
  oldChooseSrc.length > 0 && judgeCbChoose(oldChooseSrc, WXML_NOCMT) === false);
const iAnchor = WXML_NOCMT.indexOf('id="menuFeedbackAnchor"');
const iMenuPv = WXML_NOCMT.indexOf('class="menu-pv"');
t('H3 反馈锚点存在、唯一、在预览卡之前；滚动指向它且带重试（防 onShow→load 重挂时锚点不在树里）',
  iAnchor > 0 && iMenuPv > iAnchor
  && (WXML_NOCMT.match(/id="menuFeedbackAnchor"/g) || []).length === 1
  && /selector:\s*'#menuFeedbackAnchor'/.test(srcNoComment)
  && /_scrollToFeedback\(\)\s*\{[\s\S]{0,600}?left\s*=\s*20[\s\S]{0,400}?fail:\s*\(\)\s*=>\s*\{\s*if\s*\(--left\s*>\s*0\)\s*setTimeout\(go,\s*400\)/.test(srcNoComment));
const scrollHits = (srcNoComment.match(/this\._scrollToFeedback\(\)/g) || []).length;
t('H4 预览三出口 + 选文件两处失败 + 确认成功/失败都滚到反馈区（≥8 处）',
  scrollHits >= 8, 'hits=' + scrollHits);

// ---- I（R981 · 李老师 2026-12-27：「只留从微信选表格文件，告诉他如何拿到文件，如何传到小程序」）----
const twoStep = (tip, fb) => /①/.test(tip) && /拿|下载|导出/.test(tip)
  && /四列|日期|菜名|销量|销售额/.test(tip)
  && /②/.test(fb) && /文件传输助手/.test(fb) && /选/.test(fb);
t('I1 导入卡片只讲两步：① 怎么拿到表（收银导出/四列/时段）② 怎么传到手机（文件传输助手→回来选文件）',
  twoStep(String(TERMS.card.menuColsTip || ''), String(TERMS.card.menuFallback || ''))
  && /menuColsTip/.test(WXML_NOCMT) && /menuFallback/.test(WXML_NOCMT)
  && /menuChooseFile/.test(WXML_NOCMT));
t('I2 反恒真：第二步文案抽掉「文件传输助手」⇒ I1 判据必须判否',
  twoStep(String(TERMS.card.menuColsTip || ''), '② 传到手机：点按钮选文件') === false);

t('I3 选文件回来 onShow 重载不再整页卸载（loading 只首屏）+ 滚动重试 ≥8s + 预览成功有轻提示',
  /if \(!this\._loadedOnce\) this\.setData\(\{ loading: true \}\);/.test(srcNoComment)
  && !/\n    this\.setData\(\{ loading: true \}\);/.test(srcNoComment)
  && /this\._loadedOnce = true;/.test(srcNoComment)
  && /let left = 20;/.test(srcNoComment)
  && /TERMS\.card\.menuPvReady/.test(srcNoComment)
  && typeof TERMS.card.menuPvReady === 'string' && TERMS.card.menuPvReady.length > 0);
t('I4 R982 上传失败不再冒充「没认出这张表」+ cloudPath 不拼原文件名 + 诊断列出表里读到的列',
  /TERMS\.card\.menuUploadFail/.test(srcNoComment)
  && /TERMS\.card\.menuDiagCols/.test(srcNoComment)
  && srcNoComment.indexOf("'sales_bills/' + sid + '/' + Date.now() + '_' + Math.random()") >= 0
  && !/safeName/.test(srcNoComment)
  && typeof TERMS.card.menuUploadFail === 'string' && TERMS.card.menuUploadFail.length > 0
  && typeof TERMS.card.menuDiagCols === 'string' && /\{cols\}/.test(TERMS.card.menuDiagCols)
  && String(TERMS.card.menuImportFail || '').indexOf('有日期 / 菜名') < 0);

// ---- J（R983）：不依赖云存储桶的 base64 直传（btest 实机报 STORAGE_BUCKET_NOT_FOUND，所有文件导入失败）----
const VSB = require(path.join(ROOT, 'cloudfunctions/importSalesBill/validate.js'));
t('J1 base64 直传接线：小程序读文件成 base64 → 预览/确认都传 fileBase64 → 云端 Buffer.from 解码',
  /getFileSystemManager\(\)\.readFile\(\{\s*\n\s*filePath:\s*file\.path,\s*encoding:\s*'base64'/.test(srcNoComment)
  && /_pendingFileB64\s*=\s*b64/.test(srcNoComment)
  && /_runPreview\(\{\s*fileBase64:\s*b64,\s*platform:\s*'pos'\s*\}/.test(srcNoComment)
  && /fileBase64:\s*fileB64,\s*platform:\s*'pos',\s*confirm:\s*true/.test(srcNoComment)
  && /this\._pendingFileID \|\| this\._pendingFileB64/.test(srcNoComment)
  && /Buffer\.from\(v\.fileBase64,\s*'base64'\)/.test(fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/index.js'), 'utf8')));
t('J2 云端校验行为：fileBase64 可替代 fileID（旧 fileID 仍可用），两者皆空 / 超过上限必须拒',
  (() => {
    const a = VSB.validateInput({ fileBase64: 'QUJD', platform: 'pos' });
    const b = VSB.validateInput({ fileID: 'cloud://x/y', platform: 'pos' });
    const c = VSB.validateInput({ platform: 'pos' });
    const d = VSB.validateInput({ fileBase64: 'A'.repeat(1800001), platform: 'pos' });
    return a.error === null && a.fileBase64 === 'QUJD'
      && b.error === null && b.fileID === 'cloud://x/y'
      && !!c.error && !!d.error;
  })());

// ---- K（R984）：无日期表手选时段 + 并发单飞 + 反复导入不互删（前端接线）----
const judgeNoDateStrict = (w, s) => /wx:if="\{\{pv\.needPeriod\}\}"/.test(w)
  && /bindchange="onPvPeriodFrom"/.test(w) && /bindchange="onPvPeriodTo"/.test(w)
  && /disabled="\{\{importBusy \|\| pvBusy \|\| !pv\.canGo\}\}"/.test(w)
  && /pv\.coverLongerText/.test(w) && /pv\.otherKindText/.test(w)
  && /onPvPeriodFrom\s*\(e\)\s*\{/.test(s) && /onPvPeriodTo\s*\(e\)\s*\{/.test(s)
  && /_defaultPvPeriod\(\)\s*\{/.test(s) && /_repreviewForPeriod\(which, val\)/.test(s)
  && /payload\.manualFrom = manual\.manualFrom; payload\.manualTo = manual\.manualTo;/.test(s)
  && /if \(!this\.data\.pv\) return;/.test(s)
  && /_pvSeq = \(this\._pvSeq \|\| 0\) \+ 1/.test(s)
  && /seq !== this\._pvSeq/.test(s)
  && /this\._picking = true;/.test(s) && /this\._confirming = true;/.test(s)
  && typeof TERMS.card.menuPvNeedPeriod === 'string'
  && typeof TERMS.card.menuPvPeriodInvalid === 'string'
  && /\{a\}/.test(String(TERMS.card.menuPvCoverLonger || ''))
  && /\{n\}/.test(String(TERMS.card.menuPvOtherKind || ''))
  && /\{a\}/.test(String(TERMS.card.menuCoverLonger || ''));
t('K1 R984 页面接线：无日期表在预览里手选时段（picker + 校验 + 确认带 manualFrom/To）；并发单飞/旧响应作废',
  judgeNoDateStrict(WXML_NOCMT, srcNoComment));
t('K1b 反恒真：把预览里的时段选择块删掉 ⇒ K1 判据必须判否',
  judgeNoDateStrict(WXML_NOCMT.replace('wx:if="{{pv.needPeriod}}"', 'wx:if="{{false}}"'), srcNoComment) === false);

// H5（行为级）：页面桩实跑 —— chooseMessageFile **只走回调、返回 undefined**（模拟不支持 Promise 化的基础库），
//   断言仍能上传→预览→pv.rows=4 / 确认导入 4 行，且把屏幕滚到反馈锚点。
//   （旧写法在这一桩下必定静默失败 = 判据自带反恒真。）
(async () => {
  let captured = null;
  const logs = [];
  const pc = S.parseDishSalesC(SAMPLE_ROWS, { platform: 'pos' });
  const cloudRes = {
    platform: 'pos', shape: pc.shape, dup: null,
    existing: { rows: 0, from: '', to: '' },
    cardCheck: { total: 2, matched: 0, missing: ['宫保鸡丁', '鱼香肉丝'] },
    preview: { groups: pc.groups, totals: pc.totals, nonInt: pc.nonInt,
      zeroAmountQty: pc.zeroAmountQty, unmatched: pc.unmatched },
  };
  const Module2 = require('module');
  const origLoad = Module2._load;
  Module2._load = function (request) {
    if (/utils[\\/]api\.js$/.test(request)) {
      return { ensureShop: async () => true,
        call: async (name, data) => (data && data.confirm === false ? cloudRes : { written: 4 }),
        toastError: () => {} };
    }
    if (/utils[\\/]ui\.js$/.test(request)) {
      return Object.assign({}, origLoad.apply(this, arguments),
        { setTitle: () => {}, nowMonth: () => '2026-12' });
    }
    if (/utils[\\/]paywall\.js$/.test(request)) return { openPaywall: () => {} };
    return origLoad.apply(this, arguments);
  };
  const savedPage = global.Page; const savedApp = global.getApp; const savedWx = global.wx;
  global.Page = (o) => { captured = o; };
  global.getApp = () => ({ globalData: { shop_id: 'shop_probe', shop_name: '测试店' } });
  global.wx = {
    navigateTo: () => {}, showLoading: () => {}, hideLoading: () => {}, showModal: () => {},
    showToast: () => {},
    pageScrollTo: (o) => { logs.push(o.selector); if (o.success) o.success(); },
    chooseMessageFile: (o) => {
      setTimeout(() => o.success({ tempFiles: [{ path: '/tmp/m.xlsx', size: 20000, name: '菜单销量.xlsx' }] }), 0);
      return undefined;   // 故意不返回 Promise
    },
    cloud: { uploadFile: async () => ({ fileID: 'cloud://env/sales_bills/shop_probe/1_m.xlsx' }) },
    getStorageSync: () => null, setStorageSync: () => {},
  };
  let ok = false; let detail = 'captured=null';
  try {
    try {
      delete require.cache[require.resolve(PAGE)];
      require(PAGE);
    } catch (e) { /* 下面按 captured 判红 */ }
    if (captured) {
      const inst = Object.assign({}, captured);
      inst.data = JSON.parse(JSON.stringify(captured.data));
      inst._alive = true;
      inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
      try {
        await inst.onMenuChooseFile();
        ok = !!(inst.data.pv && inst.data.pv.rows === 4 && inst.data.pv.goText === '确认导入 4 行')
          && inst.data.pvBusy === false && inst.data.importBusy === false
          && logs.indexOf('#menuFeedbackAnchor') >= 0;
        detail = 'pv.rows=' + (inst.data.pv && inst.data.pv.rows) + ' scroll=' + JSON.stringify(logs)
          + ' err=' + JSON.stringify(inst.data.pvErrText || inst.data.importErrText || '');
      } catch (e) { detail = 'THROW ' + (e && e.message); }
    }
  } finally {
    Module2._load = origLoad;
    global.Page = savedPage; global.getApp = savedApp; global.wx = savedWx;
  }
  t('H5 页面桩实跑（chooseMessageFile 只回调无 Promise）：选文件仍出预览 pv.rows=4 且滚到反馈锚点', ok, detail);

  // ---- K2（R984）：页面桩实跑 —— 无日期表 → 自动带默认时段重预览 → 改起止 → 确认带手选时段 ----
  const kNowMonth = '2026-12';
  const cloudNoDateK = (data) => {
    const manual = !!(data && data.manualFrom && data.manualTo);
    const rowsK = [
      { name: '宫保鸡丁', dishKey: '宫保鸡丁', qty: 20, amountFen: 40000 },
      { name: '鱼香肉丝', dishKey: '鱼香肉丝', qty: 15, amountFen: 30000 },
    ];
    return {
      kind: 'summary', periodMissing: true, manualApplied: manual,
      days: manual ? 30 : 0,
      preview: {
        groups: [{ bizDate: manual ? data.manualTo : '', rows: rowsK,
          periodFrom: manual ? data.manualFrom : '', periodTo: manual ? data.manualTo : '' }],
        totals: { qty: 35, amountFen: 70000 },
        periodFrom: manual ? data.manualFrom : '', periodTo: manual ? data.manualTo : '',
      },
      existing: null,
      cardCheck: { total: 2, matched: 0, missing: ['宫保鸡丁', '鱼香肉丝'] },
    };
  };
  async function loadPageK(apiCall, wxOver) {
    let capK = null;
    const origK = Module2._load;
    Module2._load = function (request) {
      if (/utils[\\/]api\.js$/.test(request)) {
        return { ensureShop: async () => true, call: apiCall, toastError: () => {} };
      }
      if (/utils[\\/]ui\.js$/.test(request)) {
        return Object.assign({}, origK.apply(this, arguments), { setTitle: () => {}, nowMonth: () => kNowMonth });
      }
      if (/utils[\\/]paywall\.js$/.test(request)) return { openPaywall: () => {} };
      return origK.apply(this, arguments);
    };
    const prevWxK = global.wx; const prevPageK = global.Page; const prevAppK = global.getApp;
    global.wx = Object.assign({
      navigateTo() {}, showLoading() {}, hideLoading() {},
      showModal(o) { o.success && o.success({ confirm: true }); }, showToast() {},
      pageScrollTo(o) { o.success && o.success(); },
      chooseMessageFile(o) { setTimeout(() => o.success({ tempFiles: [{ path: '/tmp/k.xlsx', size: 12000, name: 'k.xlsx' }] }), 0); },
      getFileSystemManager() { return { readFile(o) { setTimeout(() => o.success({ data: 'QUJD' }), 0); } }; },
      cloud: { uploadFile: async () => ({ fileID: 'cloud://x' }) },
      getStorageSync() { return null; }, setStorageSync() {},
    }, wxOver || {});
    global.Page = (o) => { capK = o; };
    global.getApp = () => ({ globalData: { shop_id: 'shop_k', shop_name: '测试店' } });
    try {
      delete require.cache[require.resolve(PAGE)];
      require(PAGE);
    } catch (e) { /* 判据按 capK 判 */ } finally {
      Module2._load = origK;
      // R984：页面 handler 运行期还要用 global.wx —— 等所有 K 组跑完再统一还原（见下方）
      global.wx = global.wx; // 保留当前桩
    }
    const inst = capK ? Object.assign({}, capK) : null;
    if (inst) {
      inst.data = JSON.parse(JSON.stringify(capK.data));
      inst._alive = true;
      inst._loadedOnce = true;
      inst.load = async function () {};
      inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); };
    }
    return inst;
  }

  let okK2 = false; let detK2 = '';
  try {
    const kCalls2 = [];
    const kApi2 = async (name, data) => {
      kCalls2.push(JSON.parse(JSON.stringify(data)));
      if (data && data.confirm === true) return { written: 2, pruneFailed: 0, nonInt: 0, zeroAmountQty: 0 };
      return cloudNoDateK(data);
    };
    const instK2 = await loadPageK(kApi2);
    if (instK2) {
      await instK2.onMenuChooseFile();
      const pv1 = instK2.data.pv || {};
      const autoManual = kCalls2.filter((c) => c.confirm === false && c.manualFrom).length;
      await instK2.onPvPeriodFrom({ detail: { value: '2026-09-01' } });
      await instK2.onPvPeriodTo({ detail: { value: '2026-09-30' } });
      const pv2 = instK2.data.pv || {};
      await instK2.onMenuConfirm();
      const conf = kCalls2.filter((c) => c.confirm === true);
      okK2 = pv1.needPeriod === true && pv1.days === 30 && pv1.canGo === true
        && pv1.periodFrom === '2026-12-01' && /^2026-12-\d{2}$/.test(String(pv1.periodTo || ''))
        && autoManual >= 1
        && pv2.periodFrom === '2026-09-01' && pv2.periodTo === '2026-09-30' && pv2.days === 30
        && conf.length === 1 && conf[0].manualFrom === '2026-09-01' && conf[0].manualTo === '2026-09-30'
        && /已导入 2 行/.test(String(instK2.data.importDoneText || ''));
      detK2 = JSON.stringify({
        pv1: { need: pv1.needPeriod, from: pv1.periodFrom, to: pv1.periodTo, days: pv1.days, canGo: pv1.canGo },
        pv2: { from: pv2.periodFrom, to: pv2.periodTo, days: pv2.days },
        conf: conf[0] && { m: conf[0].manualFrom, t: conf[0].manualTo },
        autoManual: autoManual,
      });
    } else { detK2 = 'page not loaded'; }
  } catch (e) { detK2 = 'THROW ' + (e && e.message); }
  t('K2 页面桩实跑：无日期表先按默认本月重预览（days=30），改起止后再确认 → 确认载荷带 manualFrom/manualTo',
    okK2, detK2);

  // ---- K3（R984）：并发单飞 —— 连点选文件只预览一次；连点确认只落库一次 ----
  let okK3 = false; let detK3 = '';
  try {
    let previewN3 = 0; let confirmN3 = 0;
    let releaseConfirm = () => {};
    const confirmGate = new Promise((r) => { releaseConfirm = r; });
    const slowApi = async (name, data) => {
      if (data && data.confirm === true) {
        confirmN3++;
        await confirmGate;
        return { written: 1, pruneFailed: 0, nonInt: 0, zeroAmountQty: 0 };
      }
      previewN3++;
      return {
        kind: 'daily', periodMissing: false, days: 1,
        preview: { groups: [{ bizDate: '2026-09-10', rows: [{ name: '宫保鸡丁', dishKey: '宫保鸡丁', qty: 20, amountFen: 40000 }] }],
          totals: { qty: 20, amountFen: 40000 } },
        existing: null, cardCheck: { total: 1, matched: 1, missing: [] },
      };
    };
    const instK3 = await loadPageK(slowApi, {
      chooseMessageFile(o) { setTimeout(() => o.success({ tempFiles: [{ path: '/tmp/k2.xlsx', size: 9000, name: 'k2.xlsx' }] }), 30); },
    });
    if (instK3) {
      await Promise.all([instK3.onMenuChooseFile(), instK3.onMenuChooseFile()]);
      const previewOnce = previewN3;
      const p1 = instK3.onMenuConfirm();
      const p2 = instK3.onMenuConfirm();
      releaseConfirm();
      await Promise.all([p1, p2]);
      okK3 = previewOnce === 1 && confirmN3 === 1
        && /已导入 1 行/.test(String(instK3.data.importDoneText || '')) && instK3.data.importBusy === false;
      detK3 = JSON.stringify({ previewOnce: previewOnce, confirmN3: confirmN3,
        done: instK3.data.importDoneText, busy: instK3.data.importBusy });
    } else { detK3 = 'page not loaded'; }
  } catch (e) { detK3 = 'THROW ' + (e && e.message); }
  t('K3 并发单飞：同时点两次选文件只预览 1 次；同时点两次确认导入只落库 1 次', okK3, detK3);

  // ---- K4（R984）：旧预览响应后到不许盖掉新预览（序列令牌）----
  let okK4 = false; let detK4 = '';
  try {
    const pend = [];
    const dApi = (name, data) => new Promise((r) => { pend.push({ data: data, r: r }); });
    const instK4 = await loadPageK(dApi);
    if (instK4) {
      const run1 = instK4._runPreview({ fileID: 'cloud://old' }, null);
      const run2 = instK4._runPreview({ fileID: 'cloud://new' }, null);
      const mkRes = (n, nm) => ({
        kind: 'daily', periodMissing: false, days: 1,
        preview: { groups: [{ bizDate: '2026-09-10', rows: Array.from({ length: n }, (_, i) => ({ name: nm + i, dishKey: nm + i, qty: 1, amountFen: 100 })) }],
          totals: { qty: n, amountFen: n * 100 } },
        existing: null, cardCheck: { total: n, matched: 0, missing: [] },
      });
      // 先回新（2 行），再回旧（5 行）
      pend[1].r(mkRes(2, '新菜'));
      await run2;
      pend[0].r(mkRes(5, '旧菜'));
      await run1;
      okK4 = !!(instK4.data.pv && instK4.data.pv.rows === 2 && instK4.data.pvBusy === false);
      detK4 = JSON.stringify({ rows: instK4.data.pv && instK4.data.pv.rows, busy: instK4.data.pvBusy });
    } else { detK4 = 'page not loaded'; }
  } catch (e) { detK4 = 'THROW ' + (e && e.message); }
  t('K4 旧响应不乱盖：先发旧表预览、再发新表预览，旧响应后到 ⇒ 页面仍显示新表（2 行，不是 5 行）', okK4, detK4);
  // 还原 K 组期间覆盖的全局桩
  global.wx = savedWx; global.Page = savedPage; global.getApp = savedApp;

  console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('🔴 H5 桩异常：' + (e && e.stack || e)); process.exit(1); });
