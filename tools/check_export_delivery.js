// tools/check_export_delivery.js ——【R265】「导出文件真能拿到手」守卫
// 运行： node tools/check_export_delivery.js      （EXIT 0 = 全绿）
//
// 背景（李老师 2026-10-10 真机反馈，原文）：
//   「经营结果里 导出月度报表 点击后显示 导出完成，然后没有反馈了，不知道去哪里看导出的文件，
//     格式也不知道」；「菜品成本毛利核算 那里 的 导出 打印 点击后显示 导出完成，然后没有反应」。
//
// 根因（不是没生成，是**用户永远拿不到**）：
//   云函数 exportData 默认落 **CSV**，前端 `wx.openDocument({ fileType: 'csv' })`；
//   而微信 fileType 合法值只有 doc/docx/xls/xlsx/ppt/pptx/pdf —— **csv/json 一律打不开** ⇒ 必走 fail；
//   当时三处 fail 回调**全是空的** ⇒ 用户只看到一句「导出完成」，文件躺在小程序沙箱里。
//
// 为什么必须机器守（失效方式是**静默**的，且肉眼看不出来）：
//   · 把默认 format 改回 'excel'（=CSV）⇒ 界面照样弹「导出完成」，零报错，用户又回到原点；
//   · 在 OPENABLE 里加 'csv' ⇒ 自以为"支持了"，实际 openDocument 照样 fail（白名单必须由官方合法值钉死）；
//   · `showMenu: true` 被删 ⇒ 文件能打开但**存不下也转不走**；
//   · fail 回调写回 `() => {}` ⇒ 打不开时**完全无声**，正是本轮事故形态；
//   · 云函数漏装 xlsx 依赖却**静默回退 CSV** ⇒ 部署环境一变就退化，且不报错。
//
// 判据四组（S 扫描面 / A 云函数出真档 / B 前端投递 / C 文案三处 / D 自检）：
//   S1 六个扫描面文件存在且非空          S2 关键锚点在场（SheetJS + openDocument + deliver）
//   A1 默认 format = xlsx                A2 SheetJS 生成且 bookType=xlsx + base64 输出
//   A3 返回 encoding（xlsx ⇒ base64）    A4 文件名后缀随 format（.xlsx）
//   A5 package.json 声明 xlsx 依赖       A6 依赖缺失必须响亮失败（SYSTEM_ERROR），不许静默回退 CSV
//   B1 投递单源存在且导出 deliver         B2 OPENABLE 恰为官方 7 值且**不含 csv/json**
//   B3 三处调用点全走单源（无第二份实现） B4 三处请求 format='xlsx'
//   B5 openDocument 必带 showMenu        B6 fail 回调非空（打不开 ⇒ 转发兜底）
//   B7 pages/utils 内不得残留 csv/json 的 fileType 字面
//   C1 两份 terms.js md5 全等            C2 expFile 七键齐全非空
//   C3 两个页面 t:{} 登记 exportHint      C4 两个 wxml 真渲染 exportHint
//   E1 报表四张表（利润/明细/摊销来源/口径说明）
//   E2 摊销在场：利润表有「当月摊销」行且金额 = 库内权威值
//   E3 摊销来源：读 shop_amortize 台账 + **不重算摊销公式**（禁第四个引擎副本）
//   E4 明细带细项   E5 口径说明含两个开关   E6 金额单位是「元」不是「分」
//   E7 真跑 buildMonthlySheets：表上加减 ≡ 引擎口径（能对上账）
//   D1 OPENABLE 正负样本（csv/json/txt 必 undefined；xlsx/pdf 必命中）
//   D2 判据非退化：断言数 ≥ 实测保守下沿
(function () {
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');

  const ROOT = path.resolve(__dirname, '..');
  const P = {
    fn: path.join(ROOT, 'cloudfunctions', 'exportData', 'index.js'),
    pkg: path.join(ROOT, 'cloudfunctions', 'exportData', 'package.json'),
    util: path.join(ROOT, 'utils', 'exportFile.js'),
    m1: path.join(ROOT, 'subpkg', 'biz', 'month', 'result.js'),
    m3: path.join(ROOT, 'subpkg', 'biz', 'card', 'index.js'),
    m2: path.join(ROOT, 'subpkg', 'tools', 'sandbox', 'list.js'),
    m1w: path.join(ROOT, 'subpkg', 'biz', 'month', 'result.wxml'),
    m3w: path.join(ROOT, 'subpkg', 'biz', 'card', 'index.wxml'),
    termsA: path.join(ROOT, 'miniprogram', 'i18n', 'terms.js'),
    termsB: path.join(ROOT, 'specs', 'dev-specs', 'i18n', 'terms.js'),
  };

  let pass = 0, failN = 0;
  const bad = [];
  function check(name, cond, detail) {
    if (cond) { pass++; console.log('✅ ' + name + (detail ? ' · ' + detail : '')); }
    else { failN++; bad.push(name); console.log('❌ ' + name + (detail ? ' · ' + detail : '')); }
  }
  function md5(p) { return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex'); }
  // 剥注释：注释里写着老写法（正是被禁的反例），不剥会自伤
  function stripComments(s) { return String(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1'); }
  function read(p) { return fs.readFileSync(p, 'utf8'); }

  const fnSrc = read(P.fn);
  const fnCode = stripComments(fnSrc);
  const utilSrc = read(P.util);
  const utilCode = stripComments(utilSrc);
  const TERMS = require(P.termsA).TERMS;
  const expFileTerms = TERMS.expFile || {};

  // ================= S 扫描面（自失效护栏）=================
  console.log('\n===== S · 扫描面非退化（防"扫空 ⇒ 恒绿"）=====');
  const faces = [P.fn, P.pkg, P.util, P.m1, P.m3, P.m2];
  // ⚠️ package.json 本就只有百来字节 ⇒ 按类型分档：json 只要求「存在且可解析」，js 要求 >200 字节
  const facesOk = faces.every((p) => {
    try {
      if (/\.json$/.test(p)) { JSON.parse(read(p)); return true; }
      return fs.statSync(p).size > 200;
    } catch (e) { return false; }
  });
  check('S1 六个扫描面文件存在且非空', facesOk, 'exportData/index.js · package.json · exportFile.js · month/result.js · card/index.js · sandbox/list.js');
  const anchors = [
    // R924：写入器由 SheetJS 换成 exceljs ⇒ 锚点改 addWorksheet
    //   （作用不变：证明扫的是真文件、判据真跑了，不是扫空恒绿）
    ['addWorksheet', fnCode.includes('addWorksheet')],
    ['wx.openDocument', utilCode.includes('wx.openDocument')],
    ['deliver', utilCode.includes('function deliver')],
  ];
  const anchorsOk = anchors.every((a) => a[1]);
  check('S2 三个关键锚点在场（证明根路径没写错、判据真跑了）', anchorsOk,
    anchors.map((a) => a[0] + (a[1] ? '(在)' : '(缺)')).join(' / '));

  // ================= A 云函数：必须出真 xlsx =================
  console.log('\n===== A · 云函数默认产真 xlsx（不是 CSV）=====');
  // A1：不传 format / 传未知值 ⇒ 落到 xlsx（显式 else 分支，不允许隐式兜底）
  const fmtLine = /const format = [^;]*'xlsx'[^;]*;/.exec(fnCode);
  check('A1 默认 format 为 xlsx（‘excel’=CSV 只作旧兼容通道）',
    !!fmtLine && /v\.format === 'excel' \? 'excel' : 'xlsx'/.test(fmtLine[0]), fmtLine ? fmtLine[0].slice(0, 80) : '未找到 format 判定行');
  // 🔴 R924（李老师：「字多的看不到完整，这种表格也没法打印」）：写入器由 SheetJS **换成 exceljs**。
  //   为什么必须换：SheetJS 社区版**写不了任何单元格样式**（wrapText/边框/字体/页面设置都是 Pro），
  //   只能写列宽 ⇒ 长文本在窄列里溢出或被截，也设不了 A4 横向/缩放到一页宽。
  //   ⇒ A2 改为钉**能力**（不再钉某个库的写法）：真 xlsx + base64 + 换行/列宽/页面设置三样在。
  check('A2 生成真 xlsx 且 base64 输出（exceljs 单源写入器）',
    /wb\.addWorksheet\(/.test(fnCode) && /xlsx\.writeBuffer\(\)/.test(fnCode)
    && /toString\('base64'\)/.test(fnCode), 'addWorksheet → writeBuffer → base64');
  // R924：这三样是「能看全 + 能打印」的最低要求，缺一样就退回"字被截/打不了"的老状态
  check('A2b 🔴 长文本自动换行真的开了（wrapText）', /wrapText:[ ]*true/.test(fnCode));
  check('A2c 🔴 列宽真的设了（getColumn(..).width）', /getColumn\([^)]+\)[.]width[ ]*=/.test(fnCode));
  check('A2d 🔴 页面设置真的设了（A4 横向 + 缩放到一页宽）',
    /orientation:[ ]*'landscape'/.test(fnCode) && /fitToWidth/.test(fnCode), '纸型/横向/缩放');
  check('A2e 跨页重复标题行（printTitlesRow）', /printTitlesRow/.test(fnCode));
  // 🔴 R924（真机验收抓到的真缺陷）：前端把 widths/merges/headerRow 传给云端，
  //   而 `normSheet` 只返回 {name, header, rows} ⇒ **版式字段在中间层被静默丢弃**，
  //   生成出来列宽默认、合并 0 处 —— 表现是"设了也没用、字还是看不全"。
  //   ⚠️ 光判"写入器里有 getColumn().width =" 抓不到这个（我第一版就是这么漏的，
  //      变异测试"把 widths 改成 undefined"仍全绿）。必须钉**归一化层透传**。
  check('A2g 🔴 归一化层透传 widths/merges/headerRow（防中间层丢版式）',
    /widths:[ ]*nums[(]/.test(fnCode) && /merges,/.test(fnCode) && /headerRow:/.test(fnCode),
    'normSheet 返回体须带这三个字段');
  // 🔴 R925（李老师：「右侧预览很清晰，但导出来的不这样」）：**行高必须按内容算**。
  //   实测根因：合并单元格 Excel **绝不自动调高**，而说明行/区块头/处理方案全是合并行
  //   ⇒ 一行高，字被裁掉一半。普通单元格虽会自动撑高，但 WPS/预览器不一定。
  //   ⇒ 生成时按「文本宽度 ÷ 可用列宽」算行数写死 row.height（三端显示才一致）。
  check('A2i 🔴 行高按内容计算并写入（row.height = 行数 × 行高）',
    /row\.height\s*=/.test(fnCode) && /LINE_HEIGHT/.test(fnCode), '合并行尤其需要');
  check('A2j 合并区从格必须跳过（否则同一句话按窄列各算一遍 ⇒ 标题被判 2 行）',
    /cell\.isMerged\s*&&\s*cell\.master\s*!==\s*cell/.test(fnCode));
  check('A2k 中文按 2 字符宽估算（Excel 列宽单位是"字符"，汉字占两位）',
    /textWidth\(/.test(fnCode) && /0x2E80|0x4E00/.test(fnCode));
  check('A2h 表头去重开关（headerInRows 时不再插一次表头，防导出两个表头）',
    /headerInRows/.test(fnCode) && /s\.headerInRows \? \[\] : \[s\.header\]/.test(fnCode));
  check('A2f 冻结窗格按表头行（views state:frozen）', /state:[ ]*'frozen'/.test(fnCode));
  check('A3 返回 encoding 字段，且 xlsx 时为 base64（前端据此按二进制落盘）',
    /^\s*encoding,/m.test(fnCode) && /encoding = 'base64';/.test(fnCode));
  // ⚠️ 模板串 `${...}` 里的美元花括号不适合写进正则（转义易错）⇒ 取行后做子串判定
  const fnLine = /const filename = .*/.exec(fnCode);
  check('A4 文件名后缀由 format 推出（xlsx ⇒ .xlsx）',
    /const ext = [^;]*'xlsx'[^;]*;/.test(fnCode) && !!fnLine && fnLine[0].includes('fileBase') && fnLine[0].includes('{ext}'),
    fnLine ? fnLine[0] : '未找到 filename 行');
  let pkgDeps = {};
  try { pkgDeps = JSON.parse(read(P.pkg)).dependencies || {}; } catch (e) { pkgDeps = {}; }
  check('A5 package.json 已声明 xlsx 依赖（require 与依赖声明必须同源）',
    Object.prototype.hasOwnProperty.call(pkgDeps, 'xlsx'), JSON.stringify(Object.keys(pkgDeps)));
  // A6：依赖缺失 ⇒ 响亮失败；绝不能静默回退成 CSV（那正是本轮事故的原点）
  const guardLine = /if \(!content\) return fail\(ERROR_CODES\.SYSTEM_ERROR/.test(fnCode);
  check('A6 xlsx 依赖缺失 ⇒ 响亮失败（禁止静默回退 CSV）', guardLine);

  // A7~A9（R818）：空账月份必须 fail-closed，不许生成「全 0 真 Excel」。
  //   🔴 这是「看起来在导出、实际在骗人」的一类：文件是真的 xlsx、店名月份都对，
  //      只有数字全是 0 —— A1~A6 全绿也拦不住（它们只管格式，不管内容有没有意义）。
  const emptyGuard = /if \(!r \|\| !r\.data \|\| !r\.data\.length\) \{[\s\S]{0,200}?return fail\(ERROR_CODES\.RESOURCE_NOT_FOUND/.test(fnCode);
  check('A7 R818 空账月份 ⇒ fail(RESOURCE_NOT_FOUND)，不再喂空对象出零报表', emptyGuard);
  check('A8 R818 提示文案直说「这个月还没录账」（不是「导出失败」这类无用话）',
    /这个月还没录账/.test(fnCode));
  check('A9 R818 不再用 `|| {}` 兜底空账行',
    !/r && r\.data && r\.data\[0\] \|\| \{\}/.test(fnCode));

  // D 组自检里追加一条变异：把 fail-closed 改回 `|| {}` ⇒ A7/A9 必须判红
  // （写在 D 组，因为那里专门证明「判据有分辨力」）

  // ================= B 前端投递单源 =================
  console.log('\n===== B · 前端投递单源（落盘 + 打开 + 转发兜底）=====');
  let OPENABLE = {};
  let deliverFn = null;
  try {
    const mod = require(P.util);
    OPENABLE = mod.OPENABLE || {};
    deliverFn = mod.deliver;
  } catch (e) { /* 由 B1 报红 */ }
  check('B1 utils/exportFile.js 可加载且导出 deliver + OPENABLE', typeof deliverFn === 'function' && !!OPENABLE);
  const keys = Object.keys(OPENABLE).sort();
  const OFFICIAL = ['doc', 'docx', 'pdf', 'ppt', 'pptx', 'xls', 'xlsx'];   // 微信官方合法值全集
  const sameSet = keys.length === OFFICIAL.length && keys.every((k, i) => k === OFFICIAL[i]);
  check('B2 OPENABLE 恰为微信官方 7 个合法值（多一个就假、少一个就漏）', sameSet, keys.join('/'));
  check('B2-② OPENABLE 不含 csv / json / txt（加了也是白加：openDocument 照样 fail）',
    !('csv' in OPENABLE) && !('json' in OPENABLE) && !('txt' in OPENABLE));
  const callers = [
    ['M1', read(P.m1)], ['M3', read(P.m3)], ['M2', read(P.m2)],
  ];
  const requireOk = callers.every((c) => /require\('[^']*utils\/exportFile\.js'\)/.test(c[1]));
  const deliverOk = callers.every((c) => /exportFile\.deliver\(/.test(c[1]));
  check('B3 三处导出调用点全走单源（require + deliver 都到位）', requireOk && deliverOk,
    callers.map((c) => c[0] + (/exportFile\.deliver\(/.test(c[1]) ? '(单源)' : '(未接)')).join(' / '));
  const noSecondImpl = callers.every((c) => !/downloadContent\s*\(/.test(stripComments(c[1])));
  check('B3-② 页面内不得残留第二份投递实现（downloadContent）', noSecondImpl);
  const fmtOk = callers.every((c) => /format:\s*'xlsx'/.test(c[1]));
  check('B4 三处请求 format 均为 xlsx（不是 ‘excel’=CSV）', fmtOk);
  check('B5 openDocument 必带 showMenu: true（不给「…」= 存不下也转不走）', /showMenu:\s*true/.test(utilCode));
  // B6：fail 必须真做事（fallbackShare），不能是空回调
  const failBody = /fail:\s*\(\)\s*=>\s*\{\s*\}/.test(utilCode);
  check('B6 打开失败的回调非空（打不开 ⇒ 转发兜底，不许静默）',
    !failBody && /fail:\s*\(\)\s*=>\s*fallbackShare\(/.test(utilCode));
  check('B6-② 兜底走 wx.shareFileMessage（既有路可走：发给自己 / 电脑）', /wx\.shareFileMessage\(/.test(utilCode));
  // B7：反向查残留
  const dirs = ['pages', 'utils'];
  const leftovers = [];
  dirs.forEach((d) => {
    const abs = path.join(ROOT, d);
    (function walk(dir) {
      fs.readdirSync(dir).forEach((f) => {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) { walk(p); return; }
        if (!/\.(js|wxml)$/.test(f)) return;
        const code = stripComments(read(p));
        if (/fileType:\s*'(csv|json|txt)'/.test(code) || /fileType,\s*fail:\s*\(\)\s*=>\s*\{\s*\}/.test(code)) leftovers.push(d + '/' + f);
      });
    })(abs);
  });
  check('B7 pages/ 与 utils/ 内无 csv/json/txt 的 fileType 残留', leftovers.length === 0, leftovers.join(', ') || '零残留');

  // ================= C 文案三处齐 =================
  console.log('\n===== C · 文案三处齐（i18n 双副本 + 页面登记 + wxml 渲染）=====');
  check('C1 两份 terms.js md5 全等（i18n 双副本不得漂移）', md5(P.termsA) === md5(P.termsB), md5(P.termsA).slice(0, 8));
  const need = ['opened', 'openFailTitle', 'openFailContent', 'forward', 'close', 'forwardFail', 'writeFail', 'hint'];
  const miss = need.filter((k) => !expFileTerms[k] || String(expFileTerms[k]).trim() === '');
  check('C2 TERMS.expFile 八键齐全且非空', miss.length === 0, miss.length ? '缺：' + miss.join('/') : need.length + ' 键齐');
  check('C2-② 兜底文案含文件名占位符 {name}（用户得知道文件叫什么）', /\{name\}/.test(String(expFileTerms.openFailContent)));
  const tOk = [/exportHint:\s*TERMS\.expFile\.hint/.test(read(P.m1)), /exportHint:\s*TERMS\.expFile\.hint/.test(read(P.m3))];
  check('C3 两个导出页 t:{} 均登记 exportHint', tOk[0] && tOk[1], 'month/result.js ' + (tOk[0] ? '在' : '缺') + ' / card/index.js ' + (tOk[1] ? '在' : '缺'));
  const wOk = [/\{\{t\.exportHint\}\}/.test(read(P.m1w)), /\{\{t\.exportHint\}\}/.test(read(P.m3w))];
  check('C4 两个 wxml 真渲染 exportHint（登记了不用 = 静默空白）', wOk[0] && wOk[1],
    'result.wxml ' + (wOk[0] ? '渲染' : '未渲染') + ' / card/index.wxml ' + (wOk[1] ? '渲染' : '未渲染'));

  // ================= E 月度报表内容（R266：摊销必须在场 + 每个数有出处 + 加减能对账）=================
  console.log('\n===== E · 月度报表内容（摊销在场 · 来源可追溯 · 加减对得上账）=====');
  // wx-server-sdk 在 node 环境不存在 ⇒ 注入空桩只为取出**纯函数** buildMonthlySheets（明示用桩，不冒充真依赖）
  const ModuleX = require('module');
  const origLoad = ModuleX._load;
  ModuleX._load = function (req) {
    if (req === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'x', database: () => ({}), getWXContext: () => ({}) };
    return origLoad.apply(this, arguments);
  };
  let buildMonthlySheets = null;
  try { buildMonthlySheets = require(P.fn).buildMonthlySheets; } catch (e) { buildMonthlySheets = null; }
  ModuleX._load = origLoad;
  check('E1 云函数导出纯函数 buildMonthlySheets（零 IO ⇒ 可直测；wx-server-sdk 以空桩注入）',
    typeof buildMonthlySheets === 'function');
  // 静态：结构与依赖面
  check('E2 main 里真的调用了 buildMonthlySheets（不是写了不用）',
    /sheets = buildMonthlySheets\(/.test(fnCode));
  check('E3 四张表名齐全（利润表 / 收入费用明细 / 摊销来源 / 口径说明）',
    /name: '利润表'/.test(fnCode) && /name: '收入费用明细'/.test(fnCode)
    && /name: '摊销来源'/.test(fnCode) && /name: '口径说明'/.test(fnCode));
  check('E4 利润表带「说明」列（每个数都写清怎么来的）', /说明（这个数怎么来的）/.test(fnCode));
  check('E5 摊销来源读的是 shop_amortize 台账（来源是台账，不是拍脑袋）',
    /da\.list(?:All)?\('shop_amortize'/.test(fnCode));
  // E5-②：光「读了台账」不够 —— 还得**真的传进纯函数**（写成 assets: [] 照样不红，表就整段空了）
  check('E5-② main 把台账读出的行真的传进纯函数（传空数组 ⇒ 摊销来源表整段消失）',
    /assets: \(aRes && aRes\.data\) \|\| \[\]/.test(fnCode));
  // 🔴 E6 原来是「禁止在导出里重算摊销公式」——那条原则在 R737 被**有据地**破例了一次，这里改成精确约束。
  //   为什么破例：摊销规则 v2（2026-11 起一律计入）让「落库值」不再是唯一真相源。
  //     R736 部署**之前**保存过的月份，落库 amortize_fen 是按老逻辑（开关关 ⇒ 0）写的；
  //     页面走 getLedger 重算显示 5,277.78，导出件却念 0 ⇒ 导出件与页面永久打架，且利润表加减不平。
  //     老板是拿导出件对账的，这个不一致比「多一份副本」危险得多。
  //   ⇒ 允许内嵌，但必须满足三条硬约束（缺一条即红）：
  //     ① 函数体与摊销引擎 `getAmortSchedule/service.js` **逐字同源**（只许差下划线前缀）
  //     ② 导出侧只有**这一份**实现（出现第二组函数名 ⇒ 真的成了第四个真相源 ⇒ 红）
  //     ③ 行为面有真值测试（由 tools/check_amort_rule_v2.js 的 F 段跑，逐月比对）
  function _extractFn(src, name) {
    const i = src.indexOf('function ' + name + '(');
    if (i < 0) return null;
    const j = src.indexOf('{', i);
    let depth = 0;
    for (let k = j; k < src.length; k++) {
      if (src[k] === '{') depth++;
      else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); }
    }
    return null;
  }
  const _norm = (s) => (s || '').replace(/_amountForMonth/g, 'amountForMonth')
    .replace(/_monthIndex/g, 'monthIndex').replace(/\s+/g, ' ');
  const schedSvc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/getAmortSchedule/service.js'), 'utf8');
  const fSchedAmount = _extractFn(schedSvc, 'amountForMonth');
  const fExpAmount = _extractFn(fnCode, '_amountForMonth');
  const fSchedIdx = _extractFn(schedSvc, 'monthIndex');
  const fExpIdx = _extractFn(fnCode, '_monthIndex');
  const sameSource = !!fSchedAmount && !!fExpAmount && _norm(fSchedAmount) === _norm(fExpAmount)
    && !!fSchedIdx && !!fExpIdx && _norm(fSchedIdx) === _norm(fExpIdx);
  check('E6 导出侧摊销取数与摊销引擎**逐字同源**（允许内嵌一份，但必须可逐字验证；各写一套即红）',
    sameSource,
    `amountForMonth=${!!fExpAmount} 同源=${sameSource}`);
  // E6-②：只有一份 —— 出现 `amortizeForMonth`（另一套命名）就说明有人在导出里另起了一套
  check('E6-② 导出侧只有这一份摊销实现（不得另起 amortizeForMonth / 第二套命名）',
    !/amortizeForMonth\s*\(/.test(fnCode));
  // E6-③ 内嵌副本必须带出处注释（将来收进 common 单源时，得知道该删哪一段）
  //   ⚠️ 必须用**原文** fnSrc 判断：fnCode 已 stripComments，注释在那儿根本不存在，
  //     拿 fnCode 判这条会永远红（第一版就是这么写的，当场被自己抓到）。
  check('E6-③ 内嵌副本标注了出处与「收进 common 时一并删除」的提示',
    /收进 cloudfunctions\/common/.test(fnSrc));
  check('E7 明细表展开 sub_items（大类下面的细项也要能看见）', /sub_items/.test(fnCode));
  check('E8 口径说明里带两个服务端开关状态（库存 / 摊销）',
    /库存开关/.test(fnCode) && /摊销开关/.test(fnCode));
  check('E9 金额展示单位是「元」（老板看「分」没有意义）',
    /金额\(元\)/.test(fnCode) && !/金额\(分\)/.test(fnCode));

  // 真跑：表上加减 ≡ 引擎口径（S1 锚点 9160 的同构样例）
  const SAMPLE = {
    shopName: '探针店', month: '2026-09', stamp: Date.UTC(2026, 8, 1),
    row: {
      income_items: [
        { name: '堂食', amount_fen: 4000000, sub_items: [{ sub_item: '午餐', amount_fen: 2500000 }, { sub_item: '晚餐', amount_fen: 1500000 }] },
      ],
      expense_items: [{ name: '房租', amount_fen: 1200000, sub_items: [] }],
      direct_consume_fen: 2200000, real_consume_fen: 2500000, amortize_fen: 333333, lump_sum_fen: 0,
      income_total_fen: 4000000, expense_total_fen: 1200000, gross_profit_fen: 1500000, gross_margin_pct: 37.5,
      operation_ref_profit_fen: 600000, total_factor_real_profit_fen: -33333, profit_diff_fen: 633333,
      switch_used: { inventorySwitchOn: true, amortizeSwitchOn: true },
    },
    assets: [
      { asset_id: 'a1', name: '装修', value_fen: 12000000, start_month: '2026-01', total_months: 36, mode: 'amort' },
      { asset_id: 'a2', name: '小工具', value_fen: 80000, start_month: '2026-09', total_months: 1, mode: 'lump' },
    ],
  };
  let S2 = null;
  try { S2 = buildMonthlySheets(SAMPLE); } catch (e) { S2 = null; }
  const okSheets = S2 && S2.length === 4;
  check('E10 真跑：产出 4 张表', okSheets, S2 ? S2.map((s) => s.name).join(' / ') : '运行失败');
  const byName = {};
  if (okSheets) S2.forEach((s) => { byName[s.name] = s; });
  const prof2 = (byName['利润表'] || {}).rows || [];
  const rowOf = (rows, key) => (rows.find((x) => String(x[0]).indexOf(key) >= 0) || []);
  const r2 = (x) => Math.round(Number(x) * 100) / 100;
  const amRow2 = rowOf(prof2, '当月摊销');
  check('E11 利润表真有「当月摊销」行，且金额 = 库内权威 3333.33 元', amRow2.length > 0 && r2(amRow2[1]) === 3333.33,
    JSON.stringify(amRow2));
  const inc2 = rowOf(prof2, '营业收入')[1], exp2 = rowOf(prof2, '费用合计')[1];
  const dir2 = rowOf(prof2, '食材消耗（本月填写）')[1], lump2 = rowOf(prof2, '一次性投入（本月）')[1];
  const op2 = rowOf(prof2, '经营参考利润')[1], gap2 = rowOf(prof2, '消耗差异')[1];
  const real2 = rowOf(prof2, '全要素真实利润')[1], diff2 = rowOf(prof2, '两口径差额')[1];
  check('E12 表上加减：经营参考 = 收入 − 费用 − 填写消耗 − 一次性',
    r2(inc2 - exp2 - dir2 - lump2) === r2(op2), `${inc2}-${exp2}-${dir2}-${lump2} = ${r2(inc2 - exp2 - dir2 - lump2)} vs ${op2}`);
  check('E13 表上加减：全要素真实 = 经营参考 − 消耗差异 − 当月摊销',
    r2(op2 - gap2 - amRow2[1]) === r2(real2), `${op2}-${gap2}-${amRow2[1]} = ${r2(op2 - gap2 - amRow2[1])} vs ${real2}`);
  check('E14 两口径差额 = 消耗差异 + 当月摊销（差额不再是个谜）',
    r2(diff2) === r2(gap2 + amRow2[1]), `${diff2} vs ${r2(gap2 + amRow2[1])}`);
  const amRows2 = (byName['摊销来源'] || {}).rows || [];
  check('E15 摊销来源表列出台账每笔资产（装修 12 万 / 36 月）',
    amRows2.some((x) => x[1] === '装修' && x[2] === 120000 && x[4] === 36), '行数=' + amRows2.length);
  check('E16 摊销来源表给出「本月摊销合计」（逐笔实际额以它为准）',
    amRows2.some((x) => String(x[1]).indexOf('本月摊销合计') >= 0 && r2(x[6]) === 3333.33));
  // 🔴 R835：表内自平 —— 表1「减：一次性投入（本月）」必须 ≡ 表3「一次算清」明细行金额之和。
  //   为什么单独立这条：E12 只用表1 自身各行的值验加减，如果实现整体退回到「读落库快照」，
  //   表1 的一次性和经营参考会**一起**退回旧值，等式照样成立 ⇒ E12 抓不到这个回归。
  //   而老板是真会拿计算器把表3 明细加一遍去核表1 的（这次审计就是这么发现的）。
  const lumpDetail2 = amRows2
    .filter((x) => String(x[0]) === '一次算清')
    .reduce((s, x) => s + (Number(x[2]) || 0), 0);
  check('E16b 表1 一次性投入 ≡ 表3「一次算清」明细之和（表内自平，不依赖落库快照）',
    r2(lump2) === r2(lumpDetail2), `表1 ${lump2} vs 明细和 ${r2(lumpDetail2)}`);
  const det2 = (byName['收入费用明细'] || {}).rows || [];
  check('E17 明细表含细项（午餐 / 晚餐）且合计与利润表一致',
    det2.some((x) => x[1] === '午餐' && x[2] === '细项')
    && det2.some((x) => x[0] === '收入' && x[2] === '合计' && Number(x[3]) === inc2));
  const note2 = (byName['口径说明'] || {}).rows || [];
  const noteGet2 = (k) => String((note2.find((x) => x[0] === k) || [])[1] || '');
  check('E18 口径说明写出两条利润公式 + 库存开关状态 + 摊销开关已取消',
    noteGet2('库存开关') === '开' && /不适用/.test(noteGet2('摊销开关'))
    && /不含摊销/.test(noteGet2('经营参考利润')) && /当月摊销/.test(noteGet2('全要素真实利润')));

  // ================= E · 署名页覆盖（R724k / 台账 R3-2）=================
  // 背景：署名页「关于本表」原来**只加在 M2 免费引流件**上，而 M1 月报 / M3 成本卡
  //   是**付费件、含成本与利润核心数据**，外传风险更高，反而没有署名 —— 口径反了。
  //   ⚠️ 技术上拦不住本地文件被转发（showMenu 必开是 R265 硬要求，否则老板存不下文件），
  //      ⇒ 署名页是唯一不损可用性的「可追溯」手段。
  console.log('\n===== E · 署名页覆盖所有 xlsx 导出（付费件同样署名）=====');
  const aboutCount = (fnCode.match(/aboutSheet/g) || []).length;
  check('F1 xlsx 分支构造了 aboutSheet（署名页对象）', /const aboutSheet\s*=/.test(fnCode), '出现 ' + aboutCount + ' 次');
  check('F2 🔴 sheets 有值时也 concat 署名页（月度报表是多 sheet，同样要带）',
    /sheets\.concat\(\[aboutSheet\]\)/.test(fnCode));
  check('F3 单表导出同样带署名页（定义 1 + concat 1 + 单表 1 ⇒ 至少 3 处引用）',
    aboutCount >= 3, '出现 ' + aboutCount + ' 次');
  check('F4 🔴 不得残留旧口径「仅 isM2FreeExport 才加署名」（那正是付费件漏署名的原因）',
    !/isM2FreeExport\s*&&\s*!sheets/.test(fnCode));

  // ================= D 自检（证明判据有分辨力）=================
  console.log('\n===== D · 判据自检（正负样本）=====');
  const neg = ['csv', 'json', 'txt', 'CSV'].every((f) => OPENABLE[f] === undefined);
  const pos = ['xlsx', 'pdf', 'doc'].every((f) => OPENABLE[f] === f);
  check('D1 OPENABLE 有分辨力：csv/json/txt 判否 · xlsx/pdf/doc 判是', neg && pos);
  check('D2 判据非退化：本守卫断言数 ≥ 20（实测 24 的保守下沿）', pass + failN >= 20, '累计 ' + (pass + failN) + ' 条');

  // D3（R818）变异证伪：把 fail-closed 整段改回旧版 `|| {}`，A7/A9 必须判红。
  //   ⚠️ 只删 fail 那一行不够（会让 row 未定义但源码形态仍像「守着」）⇒ 整段替换。
  const emptyMut = fnCode.replace(
    /if \(!r \|\| !r\.data \|\| !r\.data\.length\) \{[\s\S]{0,240}?\}\n/,
    'const row = r && r.data && r.data[0] || {};\n'
  );
  const mutStillGuarded = /if \(!r \|\| !r\.data \|\| !r\.data\.length\) \{[\s\S]{0,200}?return fail\(ERROR_CODES\.RESOURCE_NOT_FOUND/.test(emptyMut);
  check('D3 R818 变异「恢复空账 || {} 兜底」被判红（A7 有牙，不是恒真）',
    emptyMut !== fnCode && !mutStillGuarded,
    '变异后仍守着=' + mutStillGuarded);

  // 🔴 R1017：统一排版（老表自动列宽/金额格式/斑马纹）+ logo + 导入导出格式标注
  check('R1017-A 老表自动估列宽 + 金额右对齐千分位 + 明细斑马纹',
    /function inferWidths\(s\)/.test(fnCode) && /cell\.numFmt = '#,##0\.00'/.test(fnCode)
    && /FFF7F9FC/.test(fnCode) && /const widths = inferWidths\(s\)/.test(fnCode),
    '统一排版三件套在场');
  check('R1017-B 「关于本表」嵌餐饮智算 logo（放右侧空列，不挪动单元格坐标）且失败降级',
    /LOGO_B64 = require\('\.\/logo_b64'\)/.test(fnCode) && /ws\.addImage\(imgId/.test(fnCode)
    && /tl: \{ col: colCount \+ 1, row: 0 \}/.test(fnCode) && /logo: true/.test(fnCode)
    && fs.existsSync(path.join(ROOT, 'cloudfunctions/exportData/logo_b64.js')),
    'logo_b64.js 存在 + 右侧空列插图');
  check('R1017-C 关于本表统一标注导出格式与导入支持格式（Excel/CSV UTF-8/xls/csv）',
    /\['导出格式'/.test(fnCode) && /\['导入格式'/.test(fnCode) && /CSV UTF-8/.test(fnCode) && /xlsx \/ xls \/ csv/.test(fnCode),
    '格式标注在场');

  console.log('\n===== R265 导出投递守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  if (failN) bad.forEach((b) => console.log('   ❌ ' + b));
  process.exit(failN === 0 ? 0 : 1);
})();
