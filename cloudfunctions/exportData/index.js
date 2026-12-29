// cloudfunctions/exportData/index.js —— 批次 7 · 用户端数据导出（Controller 层 · 读）
//
// ⚠️ 导出权限解耦（批次 7 §2.8）：**只读 shop_entitlement.expire_at** 判定（付费档才可导出），
//   **不读 plan_id**；开关/文案由后端控制（免费用户由前端弹付费窗，后端返回 FEATURE_LOCKED 兜底）。
// ⚠️ 异步导出 + 进度（§2.4）：本函数生成内容并返回（v1.0 简版：云函数内同步生成，前端显示
//   「正在导出…」进度提示条 + loading，不阻塞 UI；超大数据量的任务队列排 v1.1 选做）。
//   · scope = 'm1_report'（M1 月度报表）| 'm3_cards'（M3 成本卡批量）
//   · format = 'xlsx'（**默认**，真 Excel 二进制·base64 下发）| 'excel'（=CSV+BOM，旧兼容）| 'json'
//   · 文件名含店铺名 + 月份（对齐 §2.4）
//
// 🔴 R265（2026-10-10 真机反馈修复）：v1.0 默认落 **CSV**，前端 `wx.openDocument({fileType:'csv'})`
//    而微信 fileType 合法值只有 doc/docx/xls/xlsx/ppt/pptx/pdf —— **csv/json 一律打不开**，
//    openDocument 必走 fail；当时的 fail 回调是空的 ⇒ 用户只看到一句「导出完成」，
//    **文件躺在小程序沙箱里永远找不到，也不知道是什么格式**。
//    ⇒ 默认改为真 xlsx：SheetJS 生成 → base64 下发 → 前端落盘后 fileType:'xlsx' 打开（右上角可保存/转发）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
// 🔴 R641（本仓最贵的一类错误）：频控器必须**在 common 的 require 之后**创建。
//   上一版把它插在 `const db = cloud.database()` 紧跟的下一行 —— 那时 `common` 还在 TDZ，
//   模块加载直接抛 `Cannot access 'common' before initialization` ⇒ **整个云函数起不来**
//   （导入 / 诊断 / 导出三个功能全部不可用，而静态判据只看'有没有声明'，看不出来）。
//   同时仍须是**模块级单例**：写在 exports.main 里等于每次调用新建，频控无效。
const rlCheck = common.rateLimit.makeDbRateLimiter(db);
const { resolveAuth, assertShopOwner } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { hasFeature } = common;                      // 付费判定单源（M3.28 批次 Q3）

// ===================== CSV 纯函数（可单测）=====================
function csvEscape(v) {
  // 🔴 R922：CSV 防公式注入 —— Excel/WPS 打开 CSV 会把 `=...` 当公式执行。
  //   走 csvGuardCell（单源），再加 CSV 自身的引号转义。
  const sv = csvGuardCell(v);
  const s = String(sv == null ? '' : sv);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function csvFromRows(header, rows) {
  return '\uFEFF' + [header].concat(rows).map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

// ===================== XLSX 纯函数（R265·可单测）=====================
// 惰性 require：万一云端漏装依赖，也只让「导出」这一条路失败并明确报错，
//   不会因顶层 require 崩掉整个云函数（连 CSV/JSON 一起陪葬）。
function loadXlsx() {
  try { return require('xlsx'); } catch (e) { return null; }
}
// R266：多工作表（月度报表 = 利润表 / 收入费用明细 / 摊销来源 / 口径说明 四张）。
//   起因（李老师真机反馈）：导出能出 Excel 了，但「月度报表」里**没有摊销**，
//   两个利润数字并列却看不出差在哪、每个数怎么来的 ⇒ 拿到表也对不上账。
// R298·B3-W2：工作表名去重。SheetJS 的 `book_append_sheet` 遇重名会**抛 `already exists`**，
//   而重名有两处天然制造法：`slice(0, 31)` 把两个长名截成同一个、`(name || 'Sheet1')` 让两个
//   缺名表都落成 `Sheet1`。⇒ 统一入口改名：先按 Excel 硬限截到 31 字符，再对已存在名追加 `_2`/`_3`…
function uniqueSheetName(wb, rawName) {
  const base = String(rawName || 'Sheet1').slice(0, 31) || 'Sheet1';
  if (wb.SheetNames.indexOf(base) < 0) return base;
  for (let i = 2; i <= 9999; i++) {
    const suffix = '_' + i;
    const cand = base.slice(0, 31 - suffix.length) + suffix;
    if (wb.SheetNames.indexOf(cand) < 0) return cand;
  }
  return base.slice(0, 29) + '_x';   // 理论不可达（万张同名表）：保底留痕
}
// R298·B3-W1：本函数契约是「只返回字符串」——`loadXlsx` 缺失已 fail-soft 成 `''`，
//   但 SheetJS 自身也会抛（空工作簿 `Workbook is empty` / 非法表名等）。若让异常逃逸，
//   `main` 里那句「导出服务未安装 xlsx 依赖」人话就轮不到说，前端只会拿到 undefined。
//   ⇒ 一并兜成 `''`，交 `main` 的 `if (!content) return fail(...)` 统一转人话。
// 🔴 R922（功夫提出「Excel 公式注入」）：**只有 CSV 需要加前缀，xlsx 不需要。**
//
//   ⚠️ 这条是实测出来的，不是照抄建议 —— 功夫原话是「如果导出是 CSV 或 xlsx，写入时给这类单元格加前缀」，
//      但实测（`xlsx@0.18.5` 真写回读）SheetJS 把 `=1+1` 写成 **文本单元格 `t='s'`**，
//      xlsx 的 OOXML 里单元格类型是显式声明的，**不会被当公式执行**
//      ⇒ 给 xlsx 加 `'` 只会让菜名前面多一个**可见的撇号**（显示错），安全性零收益。
//   ✅ CSV 才是真风险：CSV 是纯文本、没有类型信息，Excel/WPS 打开时会把 `=...` 当公式执行
//      （`=HYPERLINK` 甚至能外联）。所以前缀只加在 CSV 通道。
//
//   ⚠️ `-` 要区别对待：`-19` 是数字（正常菜名/负毛利），加前缀会变成文本；
//      只有 `-1+1` 这种"负号后面还带运算"才是公式。判据用"整体是不是纯数字"。
//   ⚠️ 制表符/回车开头也是 OWASP 列的注入向量（会把内容挤到下一格）。
function csvGuardCell(v) {
  if (typeof v === 'number') return v;                 // 真数字原样写（不经文本通道）
  const s = String(v == null ? '' : v);
  if (!s) return s;
  const c = s.charAt(0);
  if (c === '=' || c === '+' || c === '@' || c === '\t' || c === '\r') return "'" + s;
  // `-` 只在"不是纯数字"时才危险：`-19` 保留原样，`-1+1` 加前缀
  if (c === '-' && !/^-\d+(\.\d+)?$/.test(s)) return "'" + s;
  return s;
}

// 🔴 R924（李老师：「字多的都看不到完整，这种表格也没法打印」）：
//   **换 exceljs**。原因（实测，不是听说）：
//     · SheetJS 社区版 `xlsx@0.18.5` 写 xlsx **不带任何单元格样式** —— 换行(wrapText)、
//       边框、字体、列宽样式、页面设置全是 Pro 功能；它只能写 `!cols` 宽度，写不了换行。
//       没有换行 ⇒ 长文本在窄列里要么溢出要么被截，「字多看不全」就是它。
//     · exceljs 支持 `wrapText` / 列宽 / 合并 / 冻结窗格 / 页面设置(A4 横向·缩放到一页宽) /
//       打印重复标题行 —— 这四样正是「能打印」的最低要求。
//   ⚠️ 依赖缺失**响亮失败**（返回 ''，由 main 转成 SYSTEM_ERROR 人话），绝不静默回退 CSV
//      —— 回退就等于回到「导出完成但打不开」的老坑（R298·B3-W1 同一条纪律）。
const DEFAULT_WIDTH = 14;

// 🔴 R925（李老师：「右侧预览很清晰，但导出来的不这样」）：**行高必须按内容算**。
//   实测根因两条叠加：
//     ① 「现状诊断」列 69 字符宽（中文按 2 宽 ≈ 35 个汉字）塞进 52 宽的列 ⇒ 需要 2 行；
//        而全部行高都是"未设"（默认单行）。
//     ② 普通单元格 Excel 打开会按 wrapText 自动撑高，但**合并单元格 Excel 绝不自动调高**
//        —— 说明行/区块头/处理方案全是合并行 ⇒ 一行高，字被裁掉一半。
//   ⇒ 生成时就按「文本宽度 ÷ 可用列宽」算出需要几行，写死 row.height。
//      这样 Excel / WPS / 预览器三者显示一致，不靠打开方自觉。
const LINE_HEIGHT = 15;      // 一行磅值（Excel 默认单行高）
const LINE_PAD = 2;          // 上下留白

/** 估算显示宽度：中日韩全角按 2 个字符宽，其余按 1（Excel 列宽单位是"字符"） */
function textWidth(s) {
  let n = 0;
  for (const ch of String(s == null ? '' : s)) {
    const c = ch.codePointAt(0);
    // CJK 统一表意/兼容、全角标点、中文标点区
    n += ((c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xF900 && c <= 0xFAFF)
      || (c >= 0xFF00 && c <= 0xFFEF) || (c >= 0x3000 && c <= 0x303F)) ? 2 : 1;
  }
  return n;
}
function loadExcelJS() {
  try { return require('exceljs'); } catch (e) { return null; }
}

// 🔴 R1017：品牌 logo 单源（缩至 160px PNG 的 base64，插图失败自动降级纯文字署名）
const LOGO_B64 = require('./logo_b64');

// 🔴 R1017：老表没传 widths 时，按表头 + 前 30 行自动估列宽，老板不用自己拖列
function inferWidths(s) {
  if (Array.isArray(s.widths) && s.widths.length) return s.widths;
  const rows = [s.header].concat((s.rows || []).slice(0, 30));
  const max = {};
  for (const row of rows) {
    (row || []).forEach((v, c) => {
      if (v == null || v === '') return;
      const w = textWidth(v) + 2;
      if (!max[c] || w > max[c]) max[c] = w;
    });
  }
  return Object.keys(max).map((k) => Math.min(56, Math.max(10, max[k])));
}
function isMoneyCol(label) {
  return /元|金额|价格|单价|成本|毛利|营收|收入|费用|利润|摊销|余额/.test(String(label || ''));
}
function isPctCol(label) {
  return /%|率|占比|比例/.test(String(label || ''));
}

// 单元格值：数字/布尔原样（Excel 才能排序求和），其余转文本
function cellValue(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'boolean') return v;
  return String(v == null ? '' : v);
}

/**
 * 生成多工作表 xlsx（base64）。
 * @param {Array<{name:string, header:string[], rows:any[][], merges?:number[][], headerRow?:number,
 *                widths?:number[], wrapCols?:number[], titleRows?:number[]}>} sheets
 *   merges   —— [[r1,c1,r2,c2], …] 0 基闭区间；只用于**非数据行**（数据行合并会破坏排序筛选）
 *   headerRow—— 表头所在行（0 基）：据此冻结窗格 + 设置打印重复标题行
 *   widths   —— 每列字符宽（Excel 的 wch）
 *   wrapCols —— 需要自动换行的列下标（长文本列）
 *   titleRows—— 加粗放大的抬头行（报表标题）
 */
async function xlsxSheetsBase64(sheets) {
  const ExcelJS = loadExcelJS();
  // 🔴 R935（真机 2026-12-19「导出月度报表→系统异常」）：exceljs 在云端运行时可能加载失败/序列化抛错，
  //   旧实现静默返回 '' ⇒ 统一映射成「系统异常」看不出原因。现改为：exceljs 不可用或失败时
  //   自动降级用 SheetJS(xlsx) 写多表（同依赖清单内、R924 前一直在云端用过的通路），不丢功能。
  if (!ExcelJS) return sheetsToSheetJSBase64(sheets);
  // 🔴 R924：**空 sheets 必须返回空串**（契约见守卫 E2b）。
  //   实测：exceljs 对 0 工作表会**正常生成一个空工作簿**（而 SheetJS 是抛异常被 try 兜成 ''）。
  //   若不显式拦住 ⇒ 老板会拿到一个打不开的 .xlsx，而界面显示"导出成功"—— 比报错更坏。
  if (!Array.isArray(sheets) || !sheets.length) return '';
  try {
    const wb = new ExcelJS.Workbook();
    wb.created = new Date();
    const used = [];
    (sheets || []).forEach((s) => {
      const name = uniqueSheetName({ SheetNames: used }, s && s.name);
      used.push(name);
      const ws = wb.addWorksheet(name, {
        // 报表默认 A4 横向 + 缩放到一页宽 —— 老板导出来直接就能打
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
          margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
        views: [{ state: 'frozen', ySplit: Math.max(0, Number(s.headerRow) || 0) + 1 }],
      });

      // 列宽（R1017：老表没传 widths 时按内容自动估宽，不再一律默认 14/32）
      const widths = inferWidths(s);
      const colCount = Math.max(
        (Array.isArray(s.header) ? s.header.length : 0),
        ...(s.rows || []).map((r) => (Array.isArray(r) ? r.length : 0)),
        1);
      for (let c = 0; c < colCount; c++) {
        ws.getColumn(c + 1).width = Number(widths[c]) > 0 ? Number(widths[c]) : DEFAULT_WIDTH;
      }
      // 金额/百分比列按列头识别（只改显示格式，不改数值本身）
      const hdr = Array.isArray(s.header) ? s.header : ((s.rows || [])[Number(s.headerRow) || 0] || []);
      const moneyCols = {};
      const pctCols = {};
      hdr.forEach((h, c) => {
        if (isPctCol(h)) pctCols[c] = true;
        else if (isMoneyCol(h)) moneyCols[c] = true;
      });
      const wrapSet = {};
      (Array.isArray(s.wrapCols) ? s.wrapCols : []).forEach((c) => { wrapSet[Number(c)] = true; });
      const titleSet = {};
      (Array.isArray(s.titleRows) ? s.titleRows : []).forEach((r) => { titleSet[Number(r)] = true; });

      // R924：表 1 的表头**已经在 rows 里**（上面还有标题/口径行）⇒ headerInRows 时不再重复插表头。
      //   不处理就会导出两个表头（真机验收实测：第 1 行与第 6 行都是「菜名/角色/…」）。
      const aoa = (s.headerInRows ? [] : [s.header]).concat(s.rows || []);
      // 🔴 R925（真机导出回读抓到第 38 行）：**合并行必须换行**。
      //   合并单元格不能像普通单元格那样"溢出到右边空列"——超出部分直接被裁。
      //   实测「数据口径：…加权平均。」= 151 字符宽，合并总宽 116 ⇒ 不换行就**裁掉约 17 个字**，
      //   而那句正是最该看全的（口径说明）。
      //   ⚠️ 换行标记必须在**合并之前**打上：行高计算只认 wrapText 的格。
      const mergeMaster = {};            // "r:c" → true（合并区左上角）
      (Array.isArray(s.merges) ? s.merges : []).forEach((m) => {
        if (Array.isArray(m) && m.length === 4) mergeMaster[Number(m[0]) + ':' + Number(m[1])] = true;
      });
      aoa.forEach((row, ri) => {
        const r = ws.getRow(ri + 1);
        (row || []).forEach((v, ci) => {
          const cell = r.getCell(ci + 1);
          cell.value = cellValue(v);
          // 抬头/表头/长文本三类要换行 —— 这是「字多看得全」的**唯一**手段
          const isHeader = (Number(s.headerRow) || 0) === ri;
          if (isHeader || titleSet[ri] || wrapSet[ci] || mergeMaster[ri + ':' + ci]) {
            cell.alignment = { wrapText: true, vertical: 'top', horizontal: ci === 0 ? 'left' : 'center' };
          } else {
            cell.alignment = { vertical: 'top', horizontal: ci === 0 ? 'left' : 'center' };
          }
          // 边框：数据行全画，说明行不画（报表观感）
          cell.border = { top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
            left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
            bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
            right: { style: 'thin', color: { argb: 'FFE0E0E0' } } };
          if (isHeader) {
            cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
          } else if (titleSet[ri]) {
            cell.font = { bold: true, size: 16 };
          } else {
            // R1017：金额/百分比列右对齐 + 千分位；斑马纹让长表不串行
            if (typeof cell.value === 'number') {
              if (moneyCols[ci]) { cell.numFmt = '#,##0.00'; cell.alignment = { vertical: 'top', horizontal: 'right' }; }
              else if (pctCols[ci]) { cell.numFmt = '#,##0.00'; cell.alignment = { vertical: 'top', horizontal: 'right' }; }
            }
            const isData = ri > (Number(s.headerRow) || 0) && !titleSet[ri];
            if (isData && (ri % 2 === 1)) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F9FC' } };
            }
          }
        });
      });

      // 合并（只合并非数据行：说明/方案/区块标题）
      (Array.isArray(s.merges) ? s.merges : []).forEach((m) => {
        if (!Array.isArray(m) || m.length !== 4) return;
        const [r1, c1, r2, c2] = m.map(Number);
        if (!(r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1)) return;
        try { ws.mergeCells(r1 + 1, c1 + 1, r2 + 1, c2 + 1); } catch (e) { /* 重叠合并：跳过，不影响其它行 */ }
      });

      // 🔴 R925：按内容算行高（必须在**合并之后**算 —— 合并行的可用宽度是整段合并宽度）。
      //   合并后非左上角单元格的值会被清空 ⇒ 只需按左上角算，天然不会重复计。
      const spanStart = {};                 // "r:c" → 合并跨度（列数）
      (Array.isArray(s.merges) ? s.merges : []).forEach((m) => {
        if (!Array.isArray(m) || m.length !== 4) return;
        const [r1, c1, r2, c2] = m.map(Number);
        if (!(r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1)) return;
        spanStart[r1 + ':' + c1] = c2 - c1 + 1;
      });
      const colW = (c) => (Number(widths[c]) > 0 ? Number(widths[c]) : DEFAULT_WIDTH);
      // 🔴 R925（真机回读抓到两处）：行高必须按 **aoa（= 文件里真实的行序）** 算，不能按 s.rows。
      //   ① 表 2/3 的表头是云端插的 ⇒ 数据行从第 2 行起；按 s.rows 下标算会把行高贴到**上一行**，
      //      最后一行反而没人管（表2 各行说明相同，才只暴露一行）。
      //   ② 表头本身也会被裁 —— `低毛利关注(阈值30%)` 19 字符宽塞进 17 宽的表头列。
      //      ⇒ 连表头一起量。用 aoa 天然对齐，不会再错位。
      for (let ri = 0; ri < aoa.length; ri++) {
        const row = ws.getRow(ri + 1);
        let lines = 1;
        for (let ci = 0; ci < colCount; ci++) {
          const cell = row.getCell(ci + 1);
          // 🔴 R925：合并后 exceljs 让**合并区内每个从格都读回主格值**（同一句话出现 6 次），
          //   若按各列窄宽各算一遍 ⇒ 会说"要 2 行"（标题 7 个字也被判 2 行）。
          //   ⇒ 只算主格（左上角），跳过从格。
          if (cell.isMerged && cell.master !== cell) continue;
          const v = cell.value;
          if (v == null || v === '') continue;
          if (typeof v === 'number') continue;
          // 不换行的列会横向溢出显示，不需要撑高
          if (!(cell.alignment && cell.alignment.wrapText)) continue;
          const span = spanStart[ri + ':' + ci] || 1;
          let avail = 0;
          for (let k = 0; k < span; k++) avail += colW(ci + k);
          avail = Math.max(2, avail - 1);    // 留 1 字符边距，避免刚好卡在临界多算一行
          const need = Math.ceil(textWidth(v) / avail);
          if (need > lines) lines = need;
        }
        if (lines > 1) row.height = lines * LINE_HEIGHT + LINE_PAD;
      }

      // 🔴 R1017：署名页嵌「餐饮智算」logo（放表格右侧空列，不挪动任何单元格坐标；插图失败降级纯文字）
      if (s.logo && LOGO_B64) {
        try {
          const imgId = wb.addImage({ base64: LOGO_B64, extension: 'png' });
          ws.addImage(imgId, { tl: { col: colCount + 1, row: 0 }, ext: { width: 64, height: 64 } });
        } catch (e) { /* 插图失败不阻断导出 */ }
      }

      // 打印重复标题行（跨页每页都带表头）
      const hr = Number(s.headerRow);
      if (hr >= 0 && isFinite(hr)) {
        try { ws.pageSetup.printTitlesRow = (hr + 1) + ':' + (hr + 1); } catch (e) { /* 旧版忽略 */ }
      }
    });
    if (!wb.worksheets.length) return '';   // 全部 sheet 被跳过 ⇒ 同空 sheets
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf).toString('base64');
  } catch (e) {
    console.error('[exportData] xlsx 序列化失败：' + ((e && e.message) || e));
    const fb = sheetsToSheetJSBase64(sheets);
    return fb;
  }
}

/**
 * R935：SheetJS 兜底写多表（exceljs 不可用/抛错时用）。只保内容与基本列宽/合并 —— 模板版式可后补。
 * @param {Array} sheets 同 xlsxSheetsBase64 的 sheets 结构
 */
function sheetsToSheetJSBase64(sheets) {
  const XLSX = loadXlsx();
  if (!XLSX) return '';
  if (!Array.isArray(sheets) || !sheets.length) return '';
  try {
    const wb = XLSX.utils.book_new();
    const used = { SheetNames: [] };
    (sheets || []).forEach((s) => {
      const name = uniqueSheetName(used, s && s.name);
      used.SheetNames.push(name);
      const aoa = (s.headerInRows ? [] : [s.header]).concat(s.rows || []);
      const ws = XLSX.utils.aoa_to_sheet(aoa.map((r) => (r || []).map((v) => {
        if (typeof v === 'number' && isFinite(v)) return v;
        if (typeof v === 'boolean') return v;
        return String(v == null ? '' : v);
      })));
      if (Array.isArray(s.widths) && s.widths.length) {
        ws['!cols'] = s.widths.map((w) => ({ wch: Number(w) > 0 ? Number(w) : DEFAULT_WIDTH }));
      }
      if (Array.isArray(s.merges) && s.merges.length) {
        const ms = [];
        s.merges.forEach((m) => {
          if (!Array.isArray(m) || m.length !== 4) return;
          const r1 = Number(m[0]); const c1 = Number(m[1]); const r2 = Number(m[2]); const c2 = Number(m[3]);
          if (r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1) ms.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
        });
        if (ms.length) ws['!merges'] = ms;
      }
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    if (!wb.SheetNames || !wb.SheetNames.length) return '';
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    return Buffer.from(buf).toString('base64');
  } catch (e) {
    console.error('[exportData] SheetJS 兜底序列化失败：' + ((e && e.message) || e));
    return '';
  }
}
async function xlsxBase64(header, rows, sheetName) {
  return xlsxSheetsBase64([{ name: sheetName, header: header, rows: rows }]);
}
// 工作表名（≤31 字符，Excel 硬限）
// 🔴 R877：m3_dishreview 走 sheets 多表分支（表名由前端 sheets[].name 给出），不占这里四键。
const SHEET_NAME = { m1_report: '月度报表', m3_cards: '菜品成本卡', m2_compare: '方案对比', m2_matrix: '场景矩阵',
  // 🔴 R896r（三司会诊 S3）：原料导入模板 —— 导出的表老板改完可直接粘回批量导入页
  m3_material_tpl: '原料导入' };

// ===== A7（2026-11-05 · 规范 v1.1 §1）：M2 免费导出的署名页 =====
//   免费导出是为了**传播**（老板拿去跟合伙人商量、跟房东谈租、给加盟商看、去银行谈贷），
//   不是为了白送 ⇒ 每一份出去的件都要能指回我们，否则免费导出等于纯流失。
//   ⚠️ 为什么不是「往表里嵌小程序码图片」（如实交代，别当成做完了）：
//     ① 本函数用的是 SheetJS **社区版**（xlsx@0.18.5），插图属于 Pro 版能力，社区版写不进图片；
//     ② 小程序当前**尚未发布**，没有可调 `wxacode.getUnlimited` 拿到的码图。
//   ⇒ 现阶段落「文字引导」；真码图待发布后由前端 canvas 图片出口绘制（挂账 A7-b，见规范 §11）。
function buildAboutRows(c) {
  const shopName = (c && c.shopName) || '';
  const stamp = (c && c.stamp) || 0;
  const t = stamp ? new Date(stamp).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '';
  return [
    ['本表由', '餐饮智算 · 餐饮盈亏平衡测算'],
    ['生成时间', t],
    ['测算对象', shopName || '—'],
    ['数据来源', '全部来自你自己填写的测算参数；未做任何外部取值、未编造任何数字'],
    ['继续测算', '微信搜一搜「餐饮智算」'],
    ['口径说明', '单位：元；毛利率/占比为百分比数值；空值一律显示「—」，不填 0（0 与「没填」含义不同）'],
    ['导出格式', '本文件为 Excel(.xlsx)，手机上点右上角「…」可保存或转发到微信；不用自己调列宽、排版'],
    ['导入格式', '原料进价表：Excel 整块复制粘贴，或点「从微信聊天选表」选 CSV/TXT（Excel 请「另存为 → CSV UTF-8」）；销售表支持 xlsx / xls / csv'],
    ['免责', '本表为经营测算参考，不构成经营决策建议'],
  ];
}

// R266：分 → 元（**仅导出展示用**；库内与引擎一律「分」整数）
function yuan(fen) { return Math.round(Number(fen) || 0) / 100; }

// 🔴 R737 → R740：导出件必须与**页面**同口径，不能只念落库快照。
//   起因：页面走 getLedger「从台账重算」，导出件却读 `row.amortize_fen`。而 R736 部署
//      **之前**保存过的月份，那个字段是按老逻辑（开关关 ⇒ 0）落的 ⇒ 同一家店同一个月：
//      页面说扣了 5,277.78，导出的 Excel 说 0，且利润表加减不平。
//   做法：**未归档月一律从台账重算**（与 getAmortSchedule::amountForMonth 逐字同源）；
//      归档月读落库冻结值（归档 = 封账，不许被后来的台账改动倒灌）。
//   R740 之前这里还有一层 `month >= '2026-11'` 的闸门，已随全局一起拆掉 —— 它挡住的月份
//      是**永久蒸发**（不是延后），理由见 calcMonthlyProfit/service.js 顶部长注释。
//   ⚠️ 这是**第五份**副本（calcMonthlyProfit / saveLedger / getLedger / getAmortSchedule / 本文件）。
//     微信云开发每个云函数独立打包，跨函数 require 在云端 MODULE_NOT_FOUND ⇒ 现阶段只能多副本 + 守卫。
//     守卫 `tools/check_amort_no_gate.js` 逐字比对函数体，漂移即红。

function _monthIndex(ym) { const [y, m] = String(ym || '').split('-').map(Number); return y * 12 + (m - 1); }

// 单资产某月摊销（分整数；区间外=0；到期末月尾差倒挤；提前终止末月仍按 base）
function _amountForMonth(asset, month) {
  const start = _monthIndex(asset.start_month);
  const naturalEnd = start + asset.total_months - 1;
  let end = naturalEnd;
  if (asset.terminate_month) { const t = _monthIndex(asset.terminate_month); if (t < naturalEnd) end = t; }
  const mi = _monthIndex(month);
  if (mi < start || mi > end) return 0;
  const k = mi - start + 1, N = end - start + 1;
  const base = asset.total_months > 0 ? Math.round(asset.total_value / asset.total_months) : 0;
  if (k < N) return base;
  if (end === naturalEnd) return asset.total_value - base * (N - 1);
  return base;
}


// ===== R744：提前报废「资产处置损失」（同源函数，四副本逐字同构，守卫 check_amort_metamorphic 钉死）=====
// 规范 02_模拟测试数据集.md:185/205 + 开发规范v1.0_M1:90/94 + 04_核对清单:24 明文：
//   「终止月后未摊销余额（原值 − 已摊合计）作为资产处置/报废损失一次性计入当期」。
// R743 独立审计抓出：calcAmortize(POC) 算了 residual_loss，但它是死代码，生产链路从未消费
//   ⇒ 老板点「提前报废」、弹窗说「未摊余额将作为处置损失计入」，这笔钱实际从未进过利润表（永久蒸发）。
// 判据（三条同时成立才计）：
//   ① 资产提前终止（terminate_month 早于自然到期月）；
//   ② 且本月 === terminate_month（只在报废当月一次性计，绝不逐月重复）；
//   ③ 金额 = 原值 − base × 已摊期数（已摊期数含终止当月，因「终止当月仍摊」）。
// 闭包：历史逐月摊销和 + 本函数处置损失 ≡ 原值 ⇒ 整笔投入全部体现，不多不少。
function _disposalLossForMonth(assets, month) {
  let sum = 0;
  for (const a of (assets || [])) {
    if (a.mode === 'lump' || !a.start_month || !a.terminate_month) continue;
    const start = _monthIndex(a.start_month);
    const naturalEnd = start + (Number(a.total_months) || 0) - 1;
    const term = _monthIndex(a.terminate_month);
    if (term < start) continue;                        // 防呆：terminate<start 的脏行不得产生 > 原值的处置损失（paidPeriods 会 ≤0）
    if (!(term < naturalEnd)) continue;                 // 非提前终止（自然到期无残值）
    if (term !== _monthIndex(month)) continue;        // 只在报废当月计一次
    const paidPeriods = term - start + 1;
    const base = a.total_months > 0 ? Math.round(a.total_value / a.total_months) : 0;
    const residual = (Number(a.total_value) || 0) - base * paidPeriods;
    if (residual > 0) sum += residual;
  }
  return sum;
}

function _amortizeTotalForMonth(assets, month) {
  return (assets || [])
    .filter((a) => a.mode !== 'lump' && a.start_month)
    .reduce((s, a) => s + _amountForMonth(a, month), 0);
}

// 🔴 R835：一次性投入必须与摊销**对称** —— 未归档月按台账现算，归档月读落库冻结值。
//   缺陷原状：全函数只有 amort 做了归档分支（下面 isArchiveRow ? row.amortize_fen : 现算），
//   而 lump 无条件读 row.lump_sum_fen ⇒ 老板「先存账、后登记一次性投入」时：
//     · 页面（getLedger，R744 已按台账现算）本月真实利润已扣这笔 36 万
//     · 导出件仍读旧快照（0）⇒ 导出利润 +127,000、页面利润 −233,000，**同一月差一整笔投入**
//     · 更难看：同一份导出件里，表3 的「摊销来源」明细列着这笔 36 万，
//       而表1「减：一次性投入（本月）」印 0 ⇒ 老板拿计算器核这张表，表内自己就不平。
//   口径与 getLedger 的 ledgerLumpFromRows 逐字同构：mode==='lump' 且起算月 === 本月，金额取 total_value。
function _lumpForMonth(assets, month) {
  return (assets || [])
    .filter((a) => a.mode === 'lump' && a.start_month === month)
    .reduce((s, a) => s + (Number(a.total_value) || 0), 0);   // ⚠️ 不能用 nz：它是 buildMonthlySheets 内的局部 const
}

// R266：月度报表四张表的**纯构造**（零 IO ⇒ 探针可直测「表上加减是否对得上账」）。
//   main 只负责读库并调用它；所有算式与文案都在这一处，避免「表里写的」与「引擎算的」分叉。
function buildMonthlySheets(c) {
  const row = (c && c.row) || {};
  const assets = (c && c.assets) || [];
  const shopName = (c && c.shopName) || '';
  const month = (c && c.month) || '';
  const stamp = (c && c.stamp) || 0;
    const income = row.income_items || [];
    const expense = row.expense_items || [];
    const sw = row.switch_used || {};
    const invOn = !!sw.inventorySwitchOn;
    // 🔴 R740：摊销一律计入 ⇒ 不再从快照读开关值。快照是**历史参数**，规则是**本月生效的口径**。
    const nz = (x) => (Number(x) || 0);
    const sumFen = (arr) => (arr || []).reduce((s, it) => s + nz(it && it.amount_fen), 0);
    // 汇总一律优先取**引擎已落库的值**（服务端权威）；老数据缺字段才回退明细累加（口径与引擎一致）
    const incTotal = row.income_total_fen != null ? nz(row.income_total_fen) : sumFen(income);
    const expTotal = row.expense_total_fen != null ? nz(row.expense_total_fen) : sumFen(expense);
    const direct = nz(row.direct_consume_fen);
    const real = row.real_consume_fen != null ? nz(row.real_consume_fen) : direct;
    // 🔴 R737：v2 月份从台账重算（与页面 getLedger 同源）；老月份仍读落库值（历史事实）。
    //   不这么做的后果（本轮 fixture 实测）：R736 部署前保存的 2026-11，
    //   页面显示摊销 5,277.78、导出件印 0.00，且利润表「收入−费用−消耗−一次性」算出来
    //   跟「＝全要素真实利润」那一行对不上 —— 老板拿导出件复核，会认定系统算错。
    // 🔴 R743（独立审计 P0-2）：字段优先级必须与页面三处**同向** —— `value_fen` 优先，
    //    `total_value` 仅作旧数据回落。原写法反过来（`total_value` 优先），
    //    根因：`specs/dev-specs/prototype/seed_demo.js:198` 写 `total_value`，而 `saveAsset/index.js`
    //    编辑时只写 `value_fen`、**不删旧的 total_value` ⇒ 两字段并存且值不同是真实可达的。
    //    后果：本行利润表按旧值算，下方「摊销来源」表3（:277）按新值列 ⇒ 同一份导出件自相矛盾，
    //    老板拿去复核会认定系统算错。`check_amort_no_gate.js` D 段钉死五份一致的正是这条。
    // 🔴 R744：本月计入额 = 台账摊销 + 提前报废处置损失（与 getLedger / getAmortSchedule 同源）。
    //   并入这一个变量后，利润表「减：当月摊销」、表3 合计、realP / diffFen 全部自动跟随，
    //   不存在「某一条线忘了加」的漏点（与 R740 拆闸门同一条纪律：判据收敛到一个出口）。
    //   ⚠️ 归档月读落库 amortize_fen（封账时已含当时的处置损失），历史不追。
    const assetsForCaliber = assets.map((a) => Object.assign({}, a, {
      total_value: a.value_fen != null ? a.value_fen : nz(a.total_value),
    }));
    const disposalLoss = _disposalLossForMonth(assetsForCaliber, month);
    const amortLedger = _amortizeTotalForMonth(assetsForCaliber, month) + disposalLoss;
    // 🔴 R740：归档月不重算 ⇒ 读落库冻结值；未归档月一律从台账重算（与页面 getLedger 同源）。
    //   归档 = 封账，那个月的数字连同「算它用的台账」一起冻结；归档后改台账不许倒灌旧账。
    const isArchiveRow = !!row.is_archive;
    const amort = isArchiveRow ? nz(row.amortize_fen) : amortLedger;
    // 🔴 R835：lump 与 amort 对称走归档分支（原实现无条件读快照 ⇒ 与页面差一整笔投入，见 _lumpForMonth 注释）。
    const lump = isArchiveRow ? nz(row.lump_sum_fen) : _lumpForMonth(assetsForCaliber, month);
    const opRefStored = nz(row.operation_ref_profit_fen);
    // ⚠️ `realP` / `diffFen` 依赖「消耗差异」，必须等 gapFen 算出来再定 —— 见下方 R737 段。
    const gross = row.gross_profit_fen != null ? nz(row.gross_profit_fen) : incTotal - real;
    const gmPct = row.gross_margin_pct != null ? nz(row.gross_margin_pct)
      : (incTotal === 0 ? 0 : Math.round(((gross / incTotal) * 100 + Number.EPSILON) * 100) / 100);
    // 🔴 R479：参考口径用的**不一定**是你填的那个消耗 —— R477 之后，库存模式没填消耗时
    //   参考口径已回落到倒轧值（real），此时"消耗差异"应为 0，而不是 real − direct。
    //   若仍按 real − direct 算 ⇒ 利润表里的「经营参考 − 消耗差异 − 摊销」等式**对不上账**，
    //   且导出的"消耗差异"与页面显示的差异互相矛盾（页面走 getLedger 重算、导出读落库快照）。
    //   落库字段 `ref_material_source` 由 saveLedger 写入；**旧账没有该字段** ⇒ 一律按 'direct'
    //   （与它当时落库的值自洽 —— 不许拿新口径去解释旧数字）。
    const refSrc = row.ref_material_source === 'reverse' ? 'reverse' : 'direct';
    const refMat = refSrc === 'reverse' ? real : direct;
    const gapFen = real - refMat;
    // 🔴 R835：opRef（经营参考利润）里**含一次性投入** ⇒ 未归档月必须跟着 lump 一起重算。
    //   原注释「opRef 不含摊销 ⇒ 落库值可靠，直接用它当锚点」只对**摊销**成立：
    //   R744 已让页面按台账现算 lump，但落库 opRef 仍是「当时那笔 lump」算出来的旧值。
    //   老板先存账、后登记 800 元一次性投入 ⇒ 表1「减：一次性投入」印 800，
    //   而「＝经营参考利润」只少了 0 ⇒ 表内自己就不平（守卫 E12/C2 就是照这条抓的）。
    //   归档月仍读冻结值（封账不改历史），与 amort/lump 的判据严格同源。
    const opRef = isArchiveRow ? opRefStored : Math.round(incTotal - expTotal - refMat - lump);
    // 🔴 R740：未归档月摊销从台账重算 ⇒ 落库的「真实利润」「两口径差额」是旧口径值
    //   （可能按 amortize_fen=0 落的）⇒ 表内立刻不平：
    //     「＝经营参考利润 − 消耗差异 − 当月摊销」算一遍，跟「＝全要素真实利润」那行差一整笔摊销。
    //   所以这两个数必须**跟着摊销走**，恒等式才在纸上成立（老板是拿计算器核这张表的）。
    //   归档月读落库值（封账），与上一行的 amort 判据严格同源。
    //   opRef 不含摊销 ⇒ 落库值可靠，直接用它当锚点。
    const realP = isArchiveRow ? nz(row.total_factor_real_profit_fen) : Math.round(opRef - gapFen - amort);
    const diffFen = isArchiveRow
      ? (row.profit_diff_fen != null ? nz(row.profit_diff_fen) : gapFen + amort)
      : gapFen + amort;

    // 🔴 R732（演练 D-⑧ 判红修复）：金额与备注必须**同源**。
    //   旧写法：金额取 row.amortize_fen，备注只看开关 ⇒ 老账（switch_used 缺失、本字段上线前归档的月份）
    //   会出现「这一行显示 ¥4,333，备注却写『摊销开关关闭 ⇒ 本月不计入』」—— 一句话否掉同一行左边的数。
    //   现在按**金额实际有没有计入**措辞，各种组合各自说得清，不再有自相矛盾的行。
    const amortNote = amort > 0
      ? '资产台账按分摊月数逐笔计算（见「摊销来源」）'
      : (amortLedger > 0
        // 归档月读的是落库冻结值；若台账现在算出来有应摊、而落库是 0，说明那是旧口径封的账。
        ? '该月已封账：台账现有应摊额，但落库值按当时口径为 0（历史月不改）'
        : '本月台账无应摊资产（无在摊资产，或已全部摊完）');

    // —— 表1：利润表（从上往下加减，能对上账）——
    const profitRows = [
      ['营业收入', yuan(incTotal), '收入明细逐项累加（见「收入费用明细」）'],
      ['减：费用合计', yuan(expTotal), '费用明细逐项累加（见「收入费用明细」）'],
      [refSrc === 'reverse' ? '减：食材消耗（库存倒轧）' : '减：食材消耗（本月填写）',
        yuan(refMat),
        refSrc === 'reverse'
          ? '库存模式下没填消耗 ⇒ 按「期初 + 采购 − 期末」倒轧（与页面同源）'
          : '本月填写的食材总消耗'],
      ['减：一次性投入（本月）', yuan(lump), '资产台账里「一次算清」且计入本月的投入（见「摊销来源」）'],
      ['＝ 经营参考利润', yuan(opRef),
        refSrc === 'reverse'
          ? '= 收入 − 费用 − 倒轧消耗（期初 + 采购 − 期末） − 一次性投入（不含摊销·现金流视角）'
          : '= 收入 − 费用 − 本月填写消耗 − 一次性投入（不含摊销·现金流视角）'],
      ['', '', ''],
      ['〔全要素调整〕', '', '把「这个月没掏钱、但确实花掉了的成本」加进来'],
      ['　消耗差异（真实 − 参考口径用的消耗）', yuan(gapFen),
        // 🔴 A12（2026-11-05）：`refSrc==='direct' && invOn` 这个组合**永不成立**
        //   （库存开恒给 'reverse'；direct 只出现在库存关，此时两者相等）。
        //   保留该分支只为不改变既有输出宽度，但它实际不可达 —— 别据此以为「库存开会有消耗差」。
        refSrc === 'reverse'
          ? '参考口径已用倒轧值 ⇒ 两者相等，无差异'
          : (invOn ? '库存开关开：真实消耗 = 期初 + 采购 − 期末' : '库存开关关：两者相等，无差异')],
      ['　减：当月摊销', yuan(amort), amortNote],
      ['＝ 全要素真实利润', yuan(realP), '= 经营参考利润 − 消耗差异 − 当月摊销'],
      ['', '', ''],
      ['〔补充指标〕', '', ''],
      ['毛利（收入 − 真实消耗）', yuan(gross), '食材成本 = 真实消耗'],
      ['毛利率(%)', gmPct, '毛利 ÷ 营业收入'],
      ['两口径差额', yuan(diffFen), '= 消耗差异 + 当月摊销（经营参考 − 全要素真实）'],
    ];

    // —— 表2：收入/费用明细（大类 → 细项，与利润表合计对得上）——
    const detailRows = [];
    const pushDetail = (kind, items) => {
      (items || []).forEach((it) => {
        detailRows.push([kind, it.name || '', '大类', yuan(nz(it.amount_fen)), '本月录入']);
        (it.sub_items || []).forEach((s) => {
          detailRows.push([kind, s.sub_item || '', '细项', yuan(nz(s.amount_fen)), '本月录入']);
        });
      });
      detailRows.push([kind, kind + '合计', '合计', yuan(kind === '收入' ? incTotal : expTotal), '与利润表对应行一致']);
    };
    pushDetail('收入', income);
    pushDetail('费用', expense);

    // —— 表3：摊销来源（摊销这笔钱是从哪几笔资产来的）——
    // 🔴 R737：本段原注释写着「本函数**不重算摊销公式**（这里再写一份 = 第四个真相源）」。
    //   那条原则本身没错，但它在规则变更之后**保不住导出件的正确性**了：
    //   落库值只在「用新代码保存过」时才符合新规则；老板完全可能打开旧账直接导出（不重存），
    //   此时落库 amortize_fen 是 0 而页面是 5,277.78。
    //   ⇒ 两害相权：多一份副本（有守卫逐字比对 + 真值测试兜住尾差分叉）
    //     胜过「导出件与页面永久打架且表内不平」。守卫 `check_amort_no_gate.js` D 段钉死五份一致。
    //   ⚠️ 若将来把 amountForMonth 收进 cloudfunctions/common/ 单源派生，请一并删除本副本。
    const assetRows = assets.map((a) => {
      const valFen = a.value_fen != null ? nz(a.value_fen) : nz(a.total_value);
      const months = nz(a.total_months);
      const perYuan = months > 0 ? yuan(Math.round(valFen / months)) : 0;
      return [
        a.mode === 'lump' ? '一次算清' : '分期摊销',
        a.name || '', yuan(valFen), a.start_month || '', months || '', a.terminate_month || '', perYuan,
      ];
    });
    // 🔴 R847：老板拿 Excel 核对这张表时，第一件事就是**按列加总**。
    //   原表的问题：明细行只有「原值」和「月均参考」两列有数，而四条统计行（本月摊销合计 /
    //   台账应收 / 处置损失 / 一次性投入）把金额全塞在「月均参考」列 ⇒
    //     ① 按「原值」列加总 = 0（根本没合计行）；
    //     ② 按「月均参考」列加总 = 明细之和 + 四种语义不同的统计行，这个数没有任何意义。
    //   ⇒ 加一条醒目分隔说明行 + 一行真正的「台账合计」（原值、月均各自可加总），
    //     统计行留在分隔线下方，标签已写明各是什么，不与上方明细相加。
    const sumValFen = assets.reduce((t, a) => t + (a.value_fen != null ? nz(a.value_fen) : nz(a.total_value)), 0);
    const sumPerFen = assets.reduce((t, a) => {
      const v = a.value_fen != null ? nz(a.value_fen) : nz(a.total_value);
      const mo = nz(a.total_months);
      return t + (mo > 0 ? Math.round(v / mo) : 0);
    }, 0);
    assetRows.push(['合计', '台账原值合计 / 月均参考合计（与上方明细逐笔相加一致）', yuan(sumValFen), '', '', '', yuan(sumPerFen)]);
    assetRows.push(['—', '↓ 以下为统计行，口径各不相同，不与上方明细相加 ↓', '', '', '', '', '']);
    assetRows.push(['合计', '本月摊销合计（实际计入）', '', '', '', '', yuan(amort)]);
    // 🔴 R732（演练 D-⑥ 判红修复）：开关关闭时，上面每笔资产的「月均参考」仍有数字（台账是事实），
    //   而合计行是**实际计入** 0 ⇒ 老板拿计算器把明细一加，得 4,333.33，跟合计行 0 对不上，
    //   会以为导出件算错了（实际是"台账该摊多少"与"本月真扣了多少"两件事）。
    //   ⇒ 不一致时补一条**差异行**，把台账应收额单独列出来，两份数各自都能对上。
    //   ⚠️ 只在「开关关 且 台账确实有应摊额」时插入 ⇒ 开关打开时表结构与既往完全一致（不扰既有对账）。
    //   🔴 R737：这里原来用 `round(原值 / 月数)` 估算，**没看起摊月与到期月** ——
    //     已摊完的资产照样被算进去、未开始的也被算进去、末月尾差也不算 ⇒ 差异行与「摊销来源」
    //     逐笔明细注定对不上（老板一加就发现）。改为与合计行同一个精确函数。
    // 🔴 R740：判据从「开关关」改为「**本月计入额 ≠ 台账应收额**」—— 更通用，且正是真正会让
    //   老板算不平的那种情形（典型：归档月按旧口径封账，落库 0，而台账现在算得出应摊额）。
    //   未归档月两者恒等 ⇒ 不插入，表结构与既往完全一致（不扰既有对账）。
    // 🔴 R743（独立审计 P0-3）：去掉 `&& amortLedger > 0` —— 它漏报了两类方向相反的漂移：
    //   ① 归档月落库有值、台账现算 0（资产事后被删/改期）；
    //   ② 落库冻结值为负（脏数据）。这两种都是「本月计入额 ≠ 台账应收额」，都应报。
    //   未归档月 amort 恒等于 amortLedger，故判据收紧为「归档月 + 不等」仍不扰既有对账。
    if (isArchiveRow && amort !== amortLedger) {
      assetRows.push(['合计', '台账应收摊销（与本月计入额不一致，原因见「口径说明」）', '', '', '', '', yuan(amortLedger)]);
    }
    // R744：提前报废处置损失单列一行，让老板拿计算器能核对「本月计入额」的构成。
    //   disposalLoss 为 0 时不插入 ⇒ 既有账目的表结构一字不变。
    if (!isArchiveRow && disposalLoss > 0) {
      assetRows.push(['合计', '其中：提前报废资产处置损失（未摊余额，一次性计入）', '', '', '', '', yuan(disposalLoss)]);
    }
    assetRows.push(['合计', '本月一次性投入（本月计入）', '', '', '', '', yuan(lump)]);

    // —— 表4：口径说明（每个数怎么来的 + 两个开关状态）——
    const nowTxt = new Date(stamp).toISOString().replace('T', ' ').slice(0, 19);
    const noteRows = [
      ['店铺', shopName || ''],
      ['月份', month],
      ['生成时间', nowTxt],
      ['金额单位', '元（库内与引擎一律以「分」整数计算，本表展示保留 2 位小数）'],
      ['库存开关', invOn ? '开' : '关'],
      ['摊销开关', '不适用（摊销一律计入利润，开关已取消）'],
      // 🔴 R490：R479 只条件化了「减：食材消耗」与「消耗差异」两行，这两处**公式说明**仍写死「本月填写」
      //   ⇒ 库存模式（倒轧）下，同一张表上一行说「库存倒轧」、下一行说「本月填写」，导出件自相矛盾。
      //   说明必须跟着 refSrc 走：老板拿这张表复核时，公式行就是他的核对依据。
      ['经营参考利润', refSrc === 'reverse'
        ? '= 营业收入 − 费用合计 − 倒轧食材消耗（期初 + 采购 − 期末） − 一次性投入（不含摊销，现金流视角）'
        : '= 营业收入 − 费用合计 − 本月填写食材消耗 − 一次性投入（不含摊销，现金流视角）'],
      ['全要素真实利润', '= 营业收入 − 费用合计 − 真实食材消耗 − 当月摊销 − 一次性投入'],
      ['真实食材消耗', invOn ? '库存开关开 ⇒ 期初库存 + 本月采购 − 期末库存' : '库存开关关 ⇒ 等于本月填写值'],
      ['当月摊销', '由资产台账逐笔按分摊月数计算（末月尾差倒挤）；一律计入利润'],
      ['资产处置损失', '资产提前报废时，未摊余额（原值 − 已摊合计）在报废当月一次性计入；已归档月按封账时的落库值，不追溯'],
      ['一次性投入', '资产台账中处置方式 = 「一次算清」，且计入月份 = 本月的投入'],
      ['月均参考', '= 资产原值 ÷ 分摊月数，仅供估算；逐笔实际金额以「本月摊销合计」为准'],
      ['待结算', '本表不列：待结算是现金流指标，不进入毛利与利润'],
    ];

    const sheets = [
      { name: '利润表', header: ['项目', '金额(元)', '说明（这个数怎么来的）'], rows: profitRows },
      { name: '收入费用明细', header: ['类别', '项目', '层级', '金额(元)', '来源'], rows: detailRows },
      { name: '摊销来源', header: ['处置方式', '名称', '原值(元)', '起始月', '分摊月数', '提前终止月', '月均参考(元)'], rows: assetRows },
      { name: '口径说明', header: ['项目', '内容'], rows: noteRows },
    ];
  return sheets;
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;
  // R634：导出：生成文件 + 批量取数，限 5/分 + 50/天（老板偶尔连导几张，5/分够用但不至于刷）
  const _rl = await rlCheck(userId, 'export');
  if (_rl.limited) return fail(_rl.code);

  const v = (event && event.input) || event || {};
  // M2v1.3：对比表导出（Excel 付费，复用 'export' 能力键）。前端已用 calcSandbox 重算好
  //   compare 表（且图片/Excel 两出口共用同一份已算结果），本函数只做事后序列化 + 归属校验。
  // G1（2026-10-11）：场景矩阵导出同样「前端已算好 table 传进来」，但**免费**（见下方 isM2FreeExport）。
  const isCompare = v.export_type === 'm2_compare';
  const isMatrix = v.export_type === 'm2_matrix' || v.scope === 'm2_matrix';
  // 🔴 R877：新增 m3_dishreview（堂食量利四象限，付费）——与 m3_cards 同一付费墙 hasFeature('export')。
  const scope = isMatrix ? 'm2_matrix'
    : (isCompare ? 'm2_compare'
      : (v.scope === 'm3_cards' ? 'm3_cards'
        : (v.scope === 'm3_dishreview' ? 'm3_dishreview'
          : (v.scope === 'm3_material_tpl' ? 'm3_material_tpl'
            : (v.scope === 'm3_recipe_detail' ? 'm3_recipe_detail' : 'm1_report')))));

  // R896nr：标准配方卡走「按权属分档」——未付费也能导出**自录投料数据**（免费），
  //   付费列/成本汇总/A4 排版数值**物理不写入**。故本 scope 跳过统一付费墙拦截，
  //   改为在取数时以 canExport 决定写入档位（见下方 isRecipeCard 分支）。
  const isRecipeCard = scope === 'm3_recipe_detail';
  // R896ns：同一 scope 内按模板分流（不新增 scope —— 少一个 scope 就少一处白名单/selftest/文案连带）：
  //   template='gram' ⇒ 克数表（不露价，免费）；其余（含缺省）⇒ 含价成本卡（付费分档），**旧入口行为不变**。
  //   为什么缺省走 cost：R896nr 已上线 dev 的调用方不传 template，默认必须与改前一致。
  const recipeTemplate = (String(v.template || '').trim() === 'gram') ? 'gram' : 'cost';
  const isGramCard = isRecipeCard && recipeTemplate === 'gram';

  // 🔴 G4（2026-10-11 李老师拍板·引流豁免）：M2 场景矩阵导出**免费**，不读付费墙。
  //   理由：M2 整体定位「免费 Excel 盈亏平衡/选址测算引流 → 付费 H5 转化」，
  //   矩阵与对比表导出一律免费。这是**有意的引流产品决策**，不是付费墙漏洞 ——
  //   后续复审请勿把它当 bug 修掉。矩阵数据全部来自前端已算结果、不读店铺资产，
  //   故也不校验店铺归属（避免把免费引流工具误绑成「需先开店铺」）。
  // 🔴 A6（2026-11-05 李老师拍板·规范 v1.1 §1）：M2 **对比表导出同样免费** ——
  //   此前只有矩阵免费、对比表仍收费，同一模块两个口径，本身不自洽（矩阵导出早已免费）。
  //   判据是「拿走的东西用来传播还是用来留档」：对比表是拿去跟合伙人/房东/银行谈的传单，
  //   锁住它等于锁住唯一的口碑路径；M1 月报（留档）与 M3 成本卡（核心资产）仍收费。
  const isM2FreeExport = scope === 'm2_matrix' || scope === 'm2_compare';
  // 🔴 R896r（三司会诊 S3 定案）：**原料导入模板免费**。判据与 M2 免费导出同源 ——
  //   这份表是「把老板自己的数据还给他」，锁住它等于数据绑架；且它是批量改价的前置
  //   （不让他导出，就只能在小程序里一条条点）。免费不会损失收入：真正的付费价值在
  //   成本卡/月报（留档件），原料表只是它的输入。
  const isMaterialTplFree = scope === 'm3_material_tpl';
  const isFreeExport = isM2FreeExport || isMaterialTplFree;

  const isRecipeFree = isRecipeCard;   // 标准卡未付费也可导（只给自录数据）——跳过统一付费墙
  // ⚠️ 与上面**必须分开**：只有矩阵是「连店铺都不需要」。
  //   对比表数据虽也来自前端 table，但仍要按 plan_ids 校验方案归属（下方 m2_compare 分支会
  //   `da.list('shop_sandbox')`）—— 若把它并进 isM2NoShop，shopId/da 都不会被赋值，该分支直接崩。
  const isM2NoShop = scope === 'm2_matrix';

  let da, shopDoc, shopName, shopId;
  if (isM2NoShop) {
    shopName = (typeof v.shop_name === 'string' && v.shop_name) ? v.shop_name : '选址测算';
  } else {
    shopId = event && event.shop_id;
    const owner = await assertShopOwner(db, shopId, userId);
    if (owner.error) return fail(owner.error, owner.msg);
    da = makeAdapter(db);
    shopDoc = await da.get('shop', shopId);
    shopName = shopDoc ? (shopDoc.name || '') : '';
  }

  // R265：不传 format 时默认 **xlsx**（真 Excel），'excel' 保留为 CSV 旧兼容通道。
  const format = v.format === 'json' ? 'json' : (v.format === 'excel' ? 'excel' : 'xlsx');
  const month = (typeof v.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v.month)) ? v.month : '';
  if (!isCompare && !isMatrix && scope === 'm1_report' && !month) return fail(ERROR_CODES.INVALID_PARAM, 'm1_report 需提供 month（YYYY-MM）');
  // M2 对比：plan_ids 必须 1~3 个非空字符串
  if (isCompare) {
    const planIds = Array.isArray(v.plan_ids) ? v.plan_ids.filter((s) => typeof s === 'string' && s) : [];
    if (planIds.length === 0 || planIds.length > 3) {
      return fail(ERROR_CODES.INVALID_PARAM, 'm2_compare 需 1~3 个 plan_ids（不泄漏他人方案是否存在）');
    }
  }

  // ===== 2. 导出权限（只读 expire_at）=====
  // M3.28（批次 Q3）：判定下沉到单源 common/entitlement.js —— 理由见该文件头注。
  //   ⚠️ 不许在本函数里写第二遍 `expireAt > nowUtc()`：付费语义一旦分叉，"导出"与"S1 套餐"就会给出两个答案。
  //   🔴 M2 导出（矩阵 + 对比表，isM2FreeExport）**跳过**此判定（引流免费，见上方 A6 注释）。
  if (!isM2FreeExport && !isMaterialTplFree && !isRecipeFree) {   // 免费 scope 跳过付费墙（M2 引流件 + 原料模板 + 标准卡自录档）
    const canExport = await hasFeature(db, shopId, 'export');
    if (!canExport) return fail(ERROR_CODES.FEATURE_LOCKED, '导出需开通真实利润');
  }
  // R896nr：标准卡无论付费与否都到此——付费状态只决定写入档位，不拦截。
  const recipePaid = isRecipeCard ? await hasFeature(db, shopId, 'export') : false;

  const stamp = nowUtc();

  // ===== 3. 取数并生成 =====
  let header, body, fileBase;
  let sheets = null;            // R266：多工作表（m1_report / R896nr 标准卡）
  let amortTruncated = false;   // 审计#8：m1_report 摊销台账取全触护栏的可见降级标记
  if (isRecipeCard) {
    // R896nr：只导当前一张卡 —— card_code 必传，按 shop_id 归属校验（不泄漏他人卡）。
    const cardCode = String((v.card_code == null ? '' : v.card_code)).trim();
    if (!cardCode) return fail(ERROR_CODES.INVALID_PARAM, 'm3_recipe_detail 需提供 card_code（只导当前一张卡）');
    const all = await da.listAll('shop_cost_card', { shop_id: shopId, card_code: cardCode });
    const versions = ((all && all.data) || []).filter((c) => c && !c.is_deleted);
    if (!versions.length) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, '未找到该成本卡（或不属于本店）');
    const card = versions.reduce((a, b) => ((b.version || 0) > (a.version || 0) ? b : a), versions[0]);
    // 🔴 明细行在独立集合 shop_cost_card_line（卡 doc 本身只存汇总；见 saveCostCard/index.js:402-425），
    //   按 cost_card_row_id = 最新版本卡的 _id 关联（getCostCard/service.js:81-86 同口径）。
    const lineRes = await da.listAll('shop_cost_card_line', { shop_id: shopId, cost_card_row_id: card._id });
    const rawLines = ((lineRes && lineRes.data) || []);
    const recipe = require('./recipeCard');
    // 🔴 R896ns 审计补（真跑发现）：R896ns 之前保存的卡，行快照**没有 base_unit**
    //   （该字段 R896ns 才加进快照）。这类行若按采购单位族回落，会印错单位：
    //   老板采购「瓶」、换算填「1瓶=500毫升」⇒ 真实基准是毫升，回落成「个」⇒「生抽 15 个」。
    //   这里对缺 base_unit 的行**批量现查原料档案**补齐（一次查完，不按行发请求）。
    //   查不到（料已删）就保持空 ⇒ 回落逻辑兜底，不因缺料整张卡失败（fail-soft）。
    if (isGramCard) {
      const missing = rawLines.filter((l) => l && l.input_type !== 2 && l.material_id && !l.base_unit);
      if (missing.length) {
        try {
          const ids = Array.from(new Set(missing.map((l) => String(l.material_id))));
          const matRes = await da.listAll('shop_material', { shop_id: shopId });
          const matList = ((matRes && matRes.data) || []);
          const byId = new Map();
          for (const m of matList) if (m && m._id) byId.set(String(m._id), m);
          for (const l of missing) {
            const m = byId.get(String(l.material_id));
            if (m && m.base_unit) l.base_unit = m.base_unit;
          }
        } catch (e) {
          // 查询失败不阻塞导出：保持空 base_unit，回落到采购单位族（与改前行为一致）
          console.error('[exportData] 补齐 base_unit 失败（不影响导出）:', e && e.message);
        }
      }
    }
    const dataDate = card.updated_at ? String(card.updated_at).slice(0, 10) : '';
    const exportDate = new Date(stamp).toISOString().slice(0, 10);
    if (isGramCard) {
      // R896ns：克数表——**零价格**，不读付费状态（免费），不写任何金额列。
      const grams = recipe.buildGramCard({ card, lines: rawLines, dataDate, exportDate });
      sheets = recipe.buildGramSheets(grams, { card, dataDate, exportDate });
      header = grams.header;
      body = grams.body;
      fileBase = `${shopName || '店铺'}_克数表_${String(card.name || cardCode).slice(0, 20)}`;
    } else {
      const built = recipe.buildRecipeCard({
        card, lines: rawLines, paid: recipePaid, stamp,
        dataDate, exportDate,
      });
      sheets = recipe.buildRecipeSheets(built, {
        card, paid: recipePaid, dataDate, exportDate,
      });
      header = built.header;
      body = built.body;
      fileBase = `${shopName || '店铺'}_标准配方卡_${String(card.name || cardCode).slice(0, 20)}`;
    }
  } else if (scope === 'm1_report') {
    const r = await da.list('shop_monthly_account', { shop_id: shopId, month });
    // 🔴 R818：查不到账 **fail-closed**。旧版 `|| {}` 把空对象喂给 buildMonthlySheets，
    //   生成一份盖着自家店名、月份正确、但营收/费用/利润全 0 的「真 Excel」并返回 ok ——
    //   老板选错月份时会以为「系统把我这月的账清空了」，比直接报错危险得多。
    //   前端 doExport 的 catch 已统一走 api.toastError，这条中文会原样显示给他。
    if (!r || !r.data || !r.data.length) {
      return fail(ERROR_CODES.RESOURCE_NOT_FOUND, '这个月还没录账，先去核算页填一遍再导出');
    }
    const row = r.data[0];
    // 🔴 审计#8：摊销台账改用 listAll 分页取全（原 list 单页 1000 硬上限 ⇒ 超量行静默少算摊销）。
    const aRes = await da.listAll('shop_amortize', { shop_id: shopId });
    amortTruncated = !!(aRes && aRes.truncated);
    sheets = buildMonthlySheets({
      shopName: shopName, month: month, stamp: stamp,
      row: row, assets: (aRes && aRes.data) || [],
    });
    // json/csv 兼容通道只出第一张表（利润表）
    header = sheets[0].header;
    body = sheets[0].rows;
    fileBase = `${shopName || '店铺'}_${month}_月度报表`;
  } else if (scope === 'm2_matrix') {
    // G1（2026-10-11）：场景矩阵导出 —— 前端已用 calcSandbox(matrix) 算好 table，
    //   本函数只做序列化（与 m2_compare 同模式）。免费（isM2FreeExport 已跳过付费墙）。
    const table = (v.table && Array.isArray(v.table.rows)) ? v.table : { header: [], rows: [] };
    header = Array.isArray(table.header) ? table.header : [];
    body = table.rows || [];
    fileBase = `${shopName || '选址测算'}_场景矩阵`;
  } else if (scope === 'm2_compare') {
    // M2 对比表：前端已用 calcSandbox 重算好 `table`（= 图片/Excel 两出口共用同一份已算结果）。
    // 本函数只做归属校验（不泄漏他人方案）+ 序列化。
    // 🔴 A6（2026-11-05）：本导出已**免费**（isM2FreeExport 含 m2_compare），但归属校验**保留** ——
    //   免费不等于可以导出别人的方案。shop_id 由 utils/api.js 的 call() 自动注入。
    const planIds = v.plan_ids.filter((s) => typeof s === 'string' && s);
    for (const pid of planIds) {
      const r = await da.list('shop_sandbox', { shop_id: shopId, sandbox_id: pid });
      if (!(r && r.data && r.data.length)) {
        return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `方案 ${pid} 不存在或不属于本店`);
      }
    }
    const table = (v.table && Array.isArray(v.table.rows)) ? v.table : { header: [], rows: [] };
    header = Array.isArray(table.header) ? table.header : [];
    body = table.rows || [];
    fileBase = `${shopName || '店铺'}_方案对比`;
  } else if (scope === 'm3_dishreview') {
    // 🔴 R877：堂食量利四象限导出 —— 前端 getDishReview 已算好象限/每份毛利/动作（同 M2「前端算好、
    //   云函数只序列化」模式），这里只做**归属校验 + 付费墙（上方 hasFeature('export')）+ 入参收敛**。
    //   付费：本 scope 不在 isM2FreeExport 内 ⇒ 走统一导出能力键，与 m3_cards 一致。
    //   防御：只认固定两张表的结构，逐行限长/限列，拒绝把任意大对象塞进 Excel。
    // 🔴 R883：从 2 张表扩到 3 张（四象限分区 / 数据明细 / 未挂卡菜品）。
    //   李老师要的是「按象限分组、能打印开会」的表；同时保留平铺明细给财务二次加工。
    const raw = Array.isArray(v.sheets) ? v.sheets.slice(0, 3) : [];
    const normSheet = (s, name) => {
      if (!s || typeof s !== 'object' || !Array.isArray(s.header) || !Array.isArray(s.rows)) return null;
      const hdr = s.header.slice(0, 16).map((h) => String(h == null ? '' : h).slice(0, 40));
      // 🔴 R913s：300 → 2000（原值会静默截断大菜单的未挂卡清单）
      // 🔴 R923（打印验收时抓到）：原写法对**每个单元格**都 `String()` ⇒ 份数/毛利率/每份毛利
      //   全变成**文本**，Excel 里排不了序、求不了和 —— 而表 2 的定位正是「财务二次加工/排序检索」。
      //   修法：**保留真数字**，只对文本走截断（500 字上限仍生效，防超大对象塞进来）。
      //   数字不需要长度上限（它不是字符串）；截断只针对文本。
      const cell = (c) => {
        if (typeof c === 'number' && isFinite(c)) return c;
        if (typeof c === 'boolean') return c;
        return String(c == null ? '' : c).slice(0, 500);
      };
      const rows = s.rows.slice(0, 2000).map((r) => (Array.isArray(r) ? r : []).slice(0, 16).map(cell));
      // 🔴 R924（真机验收抓到）：**版式字段必须原样往下传**。
      //   原写法只返回 {name, header, rows} ⇒ 前端算好的列宽/合并/表头行在这一层被**静默丢弃**，
      //   生成出来列宽一律默认、合并 0 处、打印不重复表头 —— 表现就是"设了也没用、还是看不全"。
      //   这类"字段在中间层被丢掉"的缺陷读代码很难发现，必须靠真导出回读核对。
      const nums = (v, cap) => (Array.isArray(v) ? v.slice(0, cap).map(Number).filter((n) => isFinite(n) && n >= 0) : undefined);
      const merges = Array.isArray(s.merges)
        ? s.merges.slice(0, 500).filter((m) => Array.isArray(m) && m.length === 4
          && m.every((x) => isFinite(Number(x)) && Number(x) >= 0))
          .map((m) => m.map(Number))
        : undefined;
      const hr = Number(s.headerRow);
      return {
        name, header: hdr, rows, merges,
        widths: nums(s.widths, 32),
        wrapCols: nums(s.wrapCols, 32),
        titleRows: nums(s.titleRows, 8),
        headerRow: isFinite(hr) ? hr : undefined,
        headerInRows: s.headerInRows === true,
      };
    };
    const s1 = normSheet(raw[0], '四象限分析');
    const s2 = normSheet(raw[1], '数据明细');
    const s3 = normSheet(raw[2], '未挂成本卡');
    if (!s1 || !s1.rows.length) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, '还没有可导出的四象限数据，先看一遍排行榜');
    sheets = [s1].concat(s2 ? [s2] : []).concat(s3 ? [s3] : []);
    // 🔴 R880：sheets-only 分支此前**只设 sheets、没设 header/body**，而下面 JSON/CSV 通道要
    //   `body.map(...)`、返回处要 `count: body.length` ⇒ 真跑云函数必抛 TypeError
    //   （前端 format:'xlsx' 走默认通道，崩在 count 处 ⇒ 老板点「导出四象限 Excel」只看到系统异常）。
    //   R878 的页面桩只验了请求载荷、没跑云端，所以门禁 353/353 全绿也没抓到。
    //   兼容通道与 m1_report 同口径：只出第一张表（堂食四象限），行动清单仍保留在 xlsx 第二表。
    header = s1.header;
    body = s1.rows;
    fileBase = `${shopName || '店铺'}_堂食四象限_${month || '全部'}`;
  } else if (scope === 'm3_material_tpl') {
    // 🔴 R896r（三司会诊 S3 定案）：**原料导入模板导出** —— 老板拿到表 → Excel 里批量改价/加新品 → 粘回批量导入页。
    //   为什么必须有：现状「改价」只能在小程序里一条条点；导出+导回才是批量维护的正解。
    //   设计（两家审过）：
    //     · 前端拼好 sheets（含现有原料 + 2 条示例行 + 说明页），本函数只做**归属校验 + 序列化**
    //     · 第 1 列「原料ID（勿改）」仅作核对/追溯，导入侧不依赖它（现有导入靠「名称+规格+单价」指纹
    //       匹配，已能正确识别改价/新增/异规格，不需要 ID 才成立）—— 文档里要明说，别让老板以为改了 ID 会怎样
    //     · 单元格长度/列数限死（与 m3_dishreview 同口径），拒绝把任意大对象塞进 Excel
    //   付费：**免费**。判据同 M2：这份表是「把老板自己的数据还给他」，锁住它等于数据绑架；
    //     且它是导入的前置（不让导出，老板永远只能用小程序逐条改）。
    const raw = Array.isArray(v.sheets) ? v.sheets.slice(0, 3) : [];
    const normSheet = (sc, name) => {
      if (!sc || typeof sc !== 'object' || !Array.isArray(sc.header) || !Array.isArray(sc.rows)) return null;
      const hdr = sc.header.slice(0, 16).map((h) => String(h == null ? '' : h).slice(0, 40));
      // R923：同上 —— 保留真数字（原料模板里也有数量/价格列）
      const one = (c) => {
        if (typeof c === 'number' && isFinite(c)) return c;
        if (typeof c === 'boolean') return c;
        return String(c == null ? '' : c).slice(0, 200);
      };
      const rows = sc.rows.slice(0, 600).map((r) => (Array.isArray(r) ? r : []).slice(0, 16).map(one));
      return { name, header: hdr, rows };
    };
    const t1 = normSheet(raw[0], '原料导入');
    const t2 = normSheet(raw[1], '填写说明');
    if (!t1) return fail(ERROR_CODES.INVALID_PARAM, '缺少原料表结构（sheets[0].header/rows）');
    sheets = [t1].concat(t2 ? [t2] : []);
    header = t1.header;
    body = t1.rows;
    fileBase = `${shopName || '店铺'}_原料导入模板_${month || '全部'}`;
  } else {
    // 🔴 R297-⑥（审计 M3-B6）：**必须是 listAll（分页取全）** —— `shop_cost_card` 是版本模型
    //   （只 INSERT 不 UPDATE），行数 = Σ(各 card_code 的版本数)；`list()` 单页硬上限 1000
    //   ⇒ 卡/版本多的店导出会**静默少卡**（导出件是给老板存档、给会计的东西，少行不报错）。
    //   R157 修过列表页那条腿（getCostCard/index.js:41-44），导出这条腿当时漏了 ⇒ 同族两条取数口径不一致。
    const res = await da.listAll('shop_cost_card', { shop_id: shopId });
    const cards = ((res && res.data) || []);
    // 按 card_code 取最新版本
    const latest = new Map();
    for (const c of cards) {
      const cc = c.card_code;
      if (!cc) continue;
      const cur = latest.get(cc);
      if (!cur || (c.version || 0) > (cur.version || 0)) latest.set(cc, c);
    }
    // R266：金额改「元」（老板看「分」没有意义；库内仍以分存储）
    header = ['card_code', '菜品名称', '版本', '单份成本(元)', '建议售价(元)', '毛利率%', '核算模式'];
    body = Array.from(latest.values()).map((c) => [
      c.card_code || '', c.name || '', c.version || 1,
      yuan(c.total_cost != null ? c.total_cost : 0),
      yuan(c.price_list != null ? c.price_list : 0),
      c.gross_margin_pct != null ? c.gross_margin_pct : 0,
      c.calc_mode === 2 ? 'B' : 'A',
    ]);
    fileBase = `${shopName || '店铺'}_成本卡_${month || '全部'}`;
  }

  // ===== 4. 序列化（R265：默认 xlsx；json/csv 为兼容通道）=====
  let content;
  let encoding = 'utf8';
  if (format === 'json') {
    content = body.map((b) => {
      // JSON 键必须唯一（表头可有重复列标签；fromEntries 会覆盖）—— dup 时追加下标
      const o = {};
      header.forEach((k, i) => { let key = String(k); if (o[key]) key = key + '_' + i; o[key] = b[i]; });
      return o;
    });
  } else if (format === 'xlsx') {
    // A7：M2 免费导出附带「关于本表」工作表（署名 + 口径 + 来源指引）。
    //   做成**第二张表**而不是往数据表尾塞行 —— 塞行会把首列撑宽、破坏表格版式，
    //   而这份件正是要拿给外人看的，版式就是专业度。
    //
    // 🔴 R724k（台账 R3-2）：**所有 xlsx 导出**都带署名页，不再只限 M2 免费件。
    //   为什么改：M1 月报与 M3 成本卡是**付费件、含成本与利润的核心数据**，外传风险
    //   比免费引流件更高；而此前**恰恰是它们没有署名**（免费件反而有）—— 口径反了。
    //   为什么不能真的「防转发」：铁律② showMenu 必开（R265），不给右上角「…」老板
    //   拿到文件也存不下来、转不出去，那等于导出白做。本地文件一旦生成，技术上拦不住转发。
    //   ⇒ 署名页是唯一可行且不损可用性的手段：让每一份流出去的件都带着「谁家的、什么时候、
    //     什么口径」，至少可追溯、可溯源，而不是一张无主表。
    const aboutSheet = {
      name: '关于本表',
      header: ['项目', '内容'],
      rows: buildAboutRows({ shopName: shopName, stamp: stamp }),
      widths: [18, 92],
      logo: true,
    };
    // 🔴 R924：写入器已是 async（exceljs）⇒ **必须 await**。
    //   不 await 会把 Promise 当 content 返回给前端 ⇒ 前端 base64 解码失败；
    //   这类"看起来跑了"的异步漏接是本仓反复盯的一类。
    content = sheets
      ? await xlsxSheetsBase64(sheets.concat([aboutSheet]))
      : await xlsxSheetsBase64([
        { name: SHEET_NAME[scope] || 'Sheet1', header: header, rows: body },
        aboutSheet,
      ]);
    // 🔴 依赖缺失必须**响亮失败**：静默回退成 CSV 会让用户又回到「导出完成但打不开」的原点。
    if (!content) return fail(ERROR_CODES.SYSTEM_ERROR, '导出服务未安装 xlsx 依赖，暂时无法生成 Excel');
    encoding = 'base64';
  } else {
    content = csvFromRows(header, body);
  }
  const ext = format === 'json' ? 'json' : (format === 'xlsx' ? 'xlsx' : 'csv');
  const filename = `${fileBase}.${ext}`;

  return ok({
    shop_id: shopId,
    scope,
    format,
    filename,
    encoding,              // R265 新增：前端据此决定「base64 二进制」还是「utf8 文本」落盘
    // 进度提示字段：简版直接生成完毕
    progress: 100,
    status: 'ready',
    content,
    count: body.length,
    generated_at: stamp,
    // 审计#8：m1_report 摊销台账取全触护栏时的可见降级（其余 scope 恒 false）
    truncated: amortTruncated,
    client_request_id: v.client_request_id || '',
  });
};

// 导出供 selftest
exports.csvEscape = csvEscape;
exports.csvFromRows = csvFromRows;
exports.xlsxBase64 = xlsxBase64;
// 🔴 R922：暴露给守卫直调（判"CSV 注入是否真被拦住"，不靠读代码猜）
exports.csvGuardCell = csvGuardCell;
exports.xlsxSheetsBase64 = xlsxSheetsBase64;
exports.sheetsToSheetJSBase64 = sheetsToSheetJSBase64;
exports.yuan = yuan;
exports.buildMonthlySheets = buildMonthlySheets;