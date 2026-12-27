// cloudfunctions/importSalesBill/service.js —— xlsx → 矩阵 → 解析 → 甲级门禁（纯逻辑，仅本函数）
//
// ⚠️ 云函数独立打包、不能 require 小程序侧 utils/，故本文件**内联**了
//   utils/billParse.js（detectPlatform/guessHeader/parseBillMatrix/toNum）与
//   utils/gradeGate.js（SALES_SCHEMA/checkGradeA）的**同源实现**。
//   自测 tools/selftest_bill_parse.js / selftest_grade_gate.js 直接 require utils/ 那份，
//   本份是云函数侧的等价副本（口径一致，锚点由自测守）。
const XLSX = require('xlsx');

// 🔴 R232 C-9：菜品名归一**必须**走单源 common/dishKey.js（经扁平派生件 ./common 命中）。
//   此前本文件内联过一份 normalizeDishName，读侧 getDishReview 又内联了一份 normName，
//   环上零守卫 ⇒ 任一侧改规则即分叉 ⇒ **全菜匹配不上**且**无报错**（失效静默）。
//   写法与仓内其它云函数完全一致（const { ... } = require('./common')）；
//   common/ 全层零外部依赖（已实测可直接加载），不污染本文件「纯逻辑」的定位。
const common = require('./common');
const { isDSI1, isDSI1S2, parse: parseDSI1, isTotalRow } = require('./dsi1');   // R584/R585：标准格式；R883：合计行判据单源
const { normalizeDishName } = common;

// ===================== 通用：字符串 → 数值（移植 parse_bill.py::to_num）=====================
function toNum(v) {
  if (v == null) return null;
  const s = String(v).replace(/,/g, '').replace(/¥/g, '').replace(/￥/g, '').trim();
  if (s === '' || s === '-' || s === '--') return null;
  let neg = false, t = s;
  if (t.startsWith('(') && t.endsWith(')')) { neg = true; t = t.slice(1, -1); }
  const n = parseFloat(t);
  if (Number.isNaN(n)) return null;
  return neg ? -n : n;
}

// ===================== 单元格格式化 =====================

// 🔴 Excel 日期序列号基准 —— **必须**是 Date.UTC，不能用 new Date(1899, 11, 30)。
//   后者会落在 GMT+0805：1899 年中国尚未采用标准时区，tzdata 保留的是 LMT 地方平时
//   （比 +0800 少约 5′43″）⇒ 给整天时间戳注入 5′43″ 偏差 ⇒ 取日历日时**系统性早一天**。
//   SheetJS(xlsx, cellDates:true) 内部正是用它做 setTime(serial*86400000 + basedate)，
//   所以**拿到的 Date 本身已经带偏**，必须在入口把它扳正。
//   实证（review/evidence/r232_tz_datecell/fixcheck_datecell.js）：修前 0/4 正确 → 修后 4/4。
const EXCEL_UTC_BASE = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86400000;

function fmtCell(cell) {
  if (cell == null) return '';
  if (cell instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    // 反推序列号并四舍五入 ⇒ 消掉 SheetJS basedate 的历史时区偏移，再按 UTC 取日历日。
    const serial = Math.round((cell.getTime() - EXCEL_UTC_BASE) / MS_PER_DAY);
    const d = new Date(EXCEL_UTC_BASE + serial * MS_PER_DAY);
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  }
  return String(cell).trim();
}

// ===================== CSV 编码嗅探（R615 · 队列 #9）=====================
// 🔴 为什么必须有：老板从平台后台下的是 **GBK 编码的 CSV**（实测美团「商品」表
//   `mt_goods_20260907_20260913.csv`，md5 347fc8ea…，GBK 无 BOM）。
//   `XLSX.read(buffer)` 对无 BOM 的 CSV 走单字节路径 ⇒ GBK 双字节被逐字节当 Latin-1 解，
//   `日期`→`ÈÕÆÚ`、`煮小酥肉`→`ÖóÐ¡ËÖÈâ`，中文全毁 ⇒ 后面形态/列名判据再对也判不出。
//   R242 当时实测「四道阻断」，其中形态别名与 YYYYMMDD 日期后续已修，
//   到本轮**只剩编码这一道**（真跑：修好后能判出 waimai_goods，出 3 组 10 行）。
// 🔴 为什么用 TextDecoder 而不是 iconv-lite：Node 自带全 ICU，`new TextDecoder('gbk')`
//   零依赖、不加包体积、不用改 package.json 与部署清单。运行时不支持时 catch 住降级。
// 🔴 为什么先判 zip/OLE 头：xlsx 是 zip（'PK'）、xls 是 OLE（D0 CF）。二进制走文本解码必坏，
//   必须原路交给 XLSX.read。这条顺序错了会把正常 xlsx 全解成乱码。
function countReplacement(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 0xFFFD) n++;
  return n;
}

/**
 * 若 buffer 是文本类（CSV/TSV），返回 { text, encoding }；是 xlsx/xls 二进制则返回 null。
 * 判据按「替换字符个数」比较，不靠猜：UTF-8 解出的坏字符比 GBK 多 ⇒ 认定原文件是 GBK。
 */
function decodeTextBuffer(buffer) {
  const b = buffer;
  if (!b || b.length < 4) return null;
  // xlsx = ZIP（PK\x03\x04）；xls = OLE（D0 CF 11 E0）⇒ 不是文本，原路返回
  if ((b[0] === 0x50 && b[1] === 0x4B) || (b[0] === 0xD0 && b[1] === 0xCF)) return null;
  // Excel「Unicode 文本」导出是 UTF-16LE + BOM(FF FE)，先认掉，免得被当 GBK
  if (b[0] === 0xFF && b[1] === 0xFE) return { text: b.toString('utf16le').replace(/^\uFEFF/, ''), encoding: 'utf16le' };
  const u8 = b.toString('utf8');
  const bad8 = countReplacement(u8);
  if (bad8 === 0) return { text: u8, encoding: 'utf8' };
  try {
    const gbk = new TextDecoder('gbk').decode(b);
    if (countReplacement(gbk) < bad8) return { text: gbk, encoding: 'gbk' };
  } catch (e) {
    // 运行时不支持 gbk：保持原样，让后面的「缺哪几列」诊断去说话，不假装成功
  }
  return { text: u8, encoding: 'unknown' };
}

/**
 * xlsx Buffer → matrix.json 同构结构 { sheets: { 表名: { rows, max_row, max_col } } }。
 */
function bufferToMatrix(buffer) {
  // 🔴 文本类先做编码嗅探再交给 XLSX：GBK CSV 直接喂 buffer 会中文全毁（见上方说明）。
  const dec = decodeTextBuffer(buffer);
  const wb = dec
    ? XLSX.read(dec.text, { type: 'string', cellDates: true })
    : XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheets = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const rows = (aoa || []).map((row) => (Array.isArray(row) ? row.map(fmtCell) : []));
    sheets[name] = { rows, max_row: rows.length, max_col: rows.length ? rows[0].length : 0 };
  }
  return { sheets };
}

// ===================== billParse 同源（utils/billParse.js）=====================
// 🔴 R245：与 utils/billParse.js **档案驱动**版同步（P1 判据加严 + P2~P6 京东两形态）。
//   改这里之前先改 utils/ 那份并跑 tools/selftest_bill_parse.js（锚点由自测守）。
const C_BILL_DATE  = '账单日期';
const C_TAOBAO_NET = '结算金额';
const C_MEITUAN_NET = '商家应收款';
const C_JD_ORDER_NET = '应结金额';
const C_JD_BIZ_TYPE  = '对账单业务类型';
const C_JD_ACCT      = '账期';
const C_JD_ACCT_TIME = '账期时间';
const C_JD_SKU_ORDER = '到家业务单号';
const JD_ONLY_COLS = [C_JD_ORDER_NET, C_JD_BIZ_TYPE, 'sku名称', '费用类型'];

const PLATFORM_PROFILE = {
  taobao: {
    sheet: '外卖账单明细',
    require: [C_BILL_DATE, C_TAOBAO_NET],
    deny: JD_ONLY_COLS,
    billDate: C_BILL_DATE, net: C_TAOBAO_NET,
    orderType: '订单类型', refund: '退单',
    rowFilter: null,
    qtyRule: 'perRow_exceptRefund',
    excludeLabel: '退单',
  },
  meituan: {
    sheet: '订单明细',
    require: [C_BILL_DATE, C_MEITUAN_NET],
    deny: [],
    billDate: C_BILL_DATE, net: C_MEITUAN_NET,
    bizType: '交易类型', order: '外卖订单',
    // 🔴 R746 / GAP-1：与 utils/billParse.js 同源同步（R695/R700 只修了 utils，生产这份落后两版）。
    //   keepContains：退款行必须留下冲减金额（真表多算 39.85 元 / 44%）。
    //   orderType/refund + refundTypeContains：两种退款形态都不算有效订单（客单价不被拉低）。
    rowFilter: { col: '交易类型', eq: '外卖订单', keepContains: ['退款'] },
    orderType: '订单状态', refund: '已退款',
    refundTypeContains: '退款',
    qtyRule: 'perRow_exceptRefund',
    excludeLabel: '非外卖订单（广告/保险）',
  },
  jd_order: {
    sheet: null,
    require: [C_JD_ORDER_NET, C_JD_BIZ_TYPE],
    deny: [],
    billDate: C_JD_ACCT, net: C_JD_ORDER_NET,
    dateRule: 'acctRange',
    rowFilter: { col: '订单类型', eq: '正向订单' },
    qtyRule: 'perOrderNo',
    orderKey: '主订单号',
    excludeLabel: '非正向订单（推广费/保险单）',
  },
  jd_sku: {
    sheet: 'sku对账单下载',
    require: [C_TAOBAO_NET, 'sku名称', '费用类型'],
    deny: [C_BILL_DATE],
    billDate: C_JD_ACCT_TIME, net: C_TAOBAO_NET,
    dateRule: 'datetime',
    rowFilter: null,
    qtyRule: 'perOrderNo',
    orderKey: C_JD_SKU_ORDER,
    excludeLabel: '',
  },
};
const PLATFORM_ORDER = ['taobao', 'meituan', 'jd_order', 'jd_sku'];

// 🔴 R253：多平台「同时命中」的哨兵值 —— 与 utils/billParse.js 同步（两份独立副本，改一处必改另一处）。
//   成因：各平台档案的 require 是**独立**判据，谁都不排除谁 ⇒ 一张表同时含
//   淘宝 `结算金额` + 美团 `商家应收款`（第三方导出宽表 / 平台改版加列）时两套签名同时成立。
//   旧实现 `for…return p` 命中第一个就返回 ⇒ 闷头按淘宝跑完并给出"算完了"的结果 —— 不报错才是最大的错。
//   ⚠️ 本哨兵是**字符串**（truthy）⇒ `if (p)` / `if (hit)` 式的判空拦截**都拦不住它**，上层必须显式比较。
const PLATFORM_AMBIGUOUS = 'AMBIGUOUS';

// 🔴 R247：原此处的 `COL` / `SHEET` 两个映射表在 R245 平台档案化后**已零引用**
//   （sheet 名与列名全部收进 `PLATFORM_PROFILE[]`，`detectPlatform` / `pickSheet` 直接读档案）
//   ⇒ 作为残骸删除（全仓 grep 零引用；两处副本 utils/billParse.js 同步删）。

function detectPlatform(header) {
  if (!Array.isArray(header)) return null;
  const cols = header.filter(Boolean).map((s) => String(s).trim());
  const has = (n) => cols.indexOf(n) >= 0;
  const hits = [];
  for (const p of PLATFORM_ORDER) {
    const prof = PLATFORM_PROFILE[p];
    if (!(prof.require || []).every(has)) continue;
    if ((prof.deny || []).some(has)) continue;
    hits.push(p);
  }
  if (hits.length === 0) return null;                    // 认不出 ⇒ fail-closed（现状不变）
  if (hits.length === 1) return hits[0];                 // 唯一命中 ⇒ 现状不变
  return PLATFORM_AMBIGUOUS;                             // 🔴 R253：≥2 命中 ⇒ 拒绝代选
}

// 🔴 R250：平台判定**不能先问「哪一行最像表头」**。
//   京东《对账单下载》（订单级）是**两级表头**：R1 = 合并的组表头（"商家基础信息" × 5 / "订单基础信息" × 77，
//   导出时**逐格写满**，不是只写左上角），R2 = 真列名。两者「非空文本格数」都是 82 ⇒ 打平
//   ⇒ guessHeader 的启发式（文本最多 + 严格大于 + 先到先得）取到 **R1**
//   ⇒ detectPlatform(R1) = null ⇒ 一张 117 行数据的表被判「无法识别账单平台」（fail-closed 误杀真数据）。
//   实测（真 SheetJS 走 bufferToMatrix）：guessHeader ⇒ 第 0 行；但**第 1 行本可识别为 jd_order**。
//   修法：平台判定改为**逐候选行试签名**（前 5 行内谁先命中谁赢），与 pickSheet 的扫描口径一致。
function detectPlatformInRows(rows, limit) {
  const list = rows || [];
  const n = Math.min(list.length, limit == null ? 5 : limit);
  for (let i = 0; i < n; i++) {
    const p = detectPlatform(list[i] || []);
    // 🔴 R253：`'AMBIGUOUS'` 是**真值字符串** ⇒ `if (p)` 拦不住它，会被当平台名往下传。
    //   遇到即**立即冒泡**，不继续试后续行去挑一个"更像"的（那正是本条要消灭的「闷头代选」）。
    if (p === PLATFORM_AMBIGUOUS) return { platform: PLATFORM_AMBIGUOUS, headerRow: i };
    if (p) return { platform: p, headerRow: i };
  }
  return null;
}

// 矩阵级：逐 sheet、每 sheet 逐候选行试签名 —— 云端「自动判定平台」的唯一入口。
// （上提成可 require 的纯函数，守卫才能真调它判**行为**，而不是扫源码字面。）
function detectPlatformInMatrix(matrix) {
  const sheets = (matrix && matrix.sheets) || {};
  for (const name of Object.keys(sheets)) {
    const hit = detectPlatformInRows((sheets[name] || {}).rows);
    // 🔴 R253：哨兵同上，跨 sheet 也不代选。
    if (hit && hit.platform === PLATFORM_AMBIGUOUS) return { platform: PLATFORM_AMBIGUOUS, headerRow: hit.headerRow, sheet: name };
    if (hit) return { platform: hit.platform, headerRow: hit.headerRow, sheet: name };
  }
  return null;
}

function rowCols(row) {
  return (row || []).map((v) => (v == null ? '' : String(v).trim()));
}

function guessHeader(rows, platform) {
  const list = rows || [];
  const prof = platform ? PLATFORM_PROFILE[platform] : null;
  if (prof && prof.require) {
    const lim = Math.min(list.length, 5);
    for (let i = 0; i < lim; i++) {
      const cols = rowCols(list[i]);
      if (prof.require.every((c) => cols.indexOf(c) >= 0)) return i;
    }
  }
  let best = -1, bi = 0;
  const n = Math.min(list.length, 5);
  for (let i = 0; i < n; i++) {
    const row = rows[i] || [];
    let txt = 0;
    for (const v of row) if (v && toNum(v) === null) txt++;
    if (txt > best) { best = txt; bi = i; }
  }
  return bi;
}

function pickSheet(sheets, platform) {
  const prof = PLATFORM_PROFILE[platform];
  if (!prof) return undefined;
  const names = Object.keys(sheets || {});
  if (prof.sheet && names.indexOf(prof.sheet) >= 0) return prof.sheet;
  for (const n of names) {
    const rows = (sheets[n] && sheets[n].rows) || [];
    const hi = guessHeader(rows, platform);
    const cols = rowCols(rows[hi]);
    const has = (c) => cols.indexOf(c) >= 0;
    if ((prof.require || []).every(has) && !(prof.deny || []).some(has)) return n;
  }
  return prof.sheet;
}

function normDate(raw, rule) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || !rule) return s;
  let m;
  if (rule === 'acctRange') {
    m = s.match(/^(\d{4})(\d{2})(\d{2})/);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
  }
  if (rule === 'compact8') {
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
  }
  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
}

function parseBillMatrix(matrix, opts) {
  const platform = (opts && opts.platform) || null;
  const prof = PLATFORM_PROFILE[platform];
  const sheets = (matrix && matrix.sheets) || {};
  if (!prof) {
    return {
      platform, sheet: null, headerRow: -1, header: [], rows: [],
      totals: { amountFen: 0, qty: 0, rowCount: 0 }, months: [],
      excluded: { rows: 0, reason: '未知平台' },
    };
  }

  const sheetKey = pickSheet(sheets, platform);
  const sheet = sheets[sheetKey];
  const allRows = (sheet && sheet.rows) || [];
  const headerRow = guessHeader(allRows, platform);
  const header = rowCols(allRows[headerRow]);

  const colIdx = {};
  header.forEach((h, i) => { if (h) colIdx[h] = i; });
  const at = (row, name) => (name == null ? undefined : row[colIdx[name]]);

  let excludedRows = 0;
  const rf = prof.rowFilter;
  const orders = [];
  const seenOrder = new Set();

  for (let i = headerRow + 1; i < allRows.length; i++) {
    const row = allRows[i] || [];
    if (rf) {
      const v = String(at(row, rf.col) == null ? '' : at(row, rf.col)).trim();
      // 🔴 R746 / GAP-1：与 utils/billParse.js 同源 —— keepContains 只放指定关键词（退款冲减），
      //   广告/保险照旧排除。缺这条 ⇒ 退款整行被排掉 ⇒ 收入多算（真表 39.85 元 / 44%）。
      const kept = (rf.keepContains || []).some(function (k) { return v.indexOf(k) >= 0; });
      if (rf.eq != null && v !== rf.eq && !kept) { excludedRows++; continue; }
      if (rf.ne != null && v === rf.ne && !kept) { excludedRows++; continue; }
    }
    const net = toNum(at(row, prof.net));
    if (net == null) continue;
    const bizDate = normDate(at(row, prof.billDate), prof.dateRule);
    let qty = 0;
    if (prof.qtyRule === 'perRow_exceptRefund') {
      const ot = String(at(row, prof.orderType) == null ? '' : at(row, prof.orderType)).trim();
      // 🔴 R746 / GAP-1：与 utils/billParse.js 同源 —— 退款两种形态都要排除出有效订单：
      //   ① 订单状态=已退款；② 交易类型本身含「退款」（如「订单部分退款」，状态却写「订单完成」）。
      //   只判 ① 会把退款算成一单 ⇒ 客单价被拉低 ⇒ 所有按单价的判断跟着偏。
      const bt = prof.bizType
        ? String(at(row, prof.bizType) == null ? '' : at(row, prof.bizType)).trim() : '';
      const isRefundType = !!(prof.refundTypeContains && bt.indexOf(prof.refundTypeContains) >= 0);
      qty = (ot === prof.refund || isRefundType) ? 0 : 1;
    } else if (prof.qtyRule === 'perRow') {
      qty = 1;
    } else if (prof.qtyRule === 'perOrderNo') {
      const key = String(at(row, prof.orderKey) == null ? '' : at(row, prof.orderKey)).trim();
      if (key && key !== '-' && seenOrder.has(key)) {
        qty = 0;
      } else {
        if (key && key !== '-') seenOrder.add(key);
        qty = 1;
      }
    }
    orders.push({ bizDate, qty, amountFen: Math.round(Number((net * 100).toFixed(10))) });
  }

  const byDate = new Map();
  for (const o of orders) {
    const d = byDate.get(o.bizDate) || { bizDate: o.bizDate, qty: 0, amountFen: 0 };
    d.qty += o.qty;
    d.amountFen += o.amountFen;
    byDate.set(o.bizDate, d);
  }
  const rows = Array.from(byDate.values()).sort((a, b) => (a.bizDate < b.bizDate ? -1 : 1));
  const totals = {
    amountFen: rows.reduce((s, r) => s + r.amountFen, 0),
    qty: rows.reduce((s, r) => s + r.qty, 0),
    rowCount: orders.length,
  };
  const months = Array.from(new Set(rows.map((r) => String(r.bizDate).slice(0, 7)))).sort();
  const excludedReason = excludedRows > 0 ? (prof.excludeLabel || '') : '';

  return { platform, sheet: sheetKey, headerRow, header, rows, totals, months,
           excluded: { rows: excludedRows, reason: excludedReason } };
}

// ===================== gradeGate 同源（utils/gradeGate.js）=====================
const SALES_SCHEMA = {
  fields: {
    shop_id: { type: 'string', required: true },
    biz_date: { type: 'string', required: true, pattern: /^\d{4}-\d{2}-\d{2}$/ },
    external_ref_id: { type: 'string', required: true },
    dish_key: { type: 'string', required: true },
    qty: { type: 'number', required: true, integer: true, min: 0 },
    amount: { type: 'number', required: true, integer: true },
    platform: { type: 'string', required: true, enum: ['taobao', 'meituan', 'jd_order', 'jd_sku', 'eleme', 'pos', 'other'] },
    source: { type: 'string', required: true, enum: ['oauth', 'excel', 'manual'] },
    created_at: { type: 'number', required: true, integer: true },
    // 🔴 R574 / #109：粒度三字段（**非必填**，为旧数据留出缺口）。
    //   为什么非必填：库里已有大量没有这三个字段的历史行，设成 required 会让重导旧表直接失败；
    //   缺省语义由读侧定 —— 无 granularity ⇒ unknown ⇒ 按单日计但**打标记**，绝不臆测成 interval。
    //   🔴 本段须与 `utils/gradeGate.js::SALES_SCHEMA.fields` **逐值一致**（check_grade_gate_dual 守）。
    granularity: { type: 'string', required: false, enum: ['daily', 'interval', 'unknown'] },
    period_from: { type: 'string', required: false, pattern: /^\d{4}-\d{2}-\d{2}$/ },
    period_to: { type: 'string', required: false, pattern: /^\d{4}-\d{2}-\d{2}$/ },
  },
};

function checkGradeA(input, schema) {
  const s = schema || SALES_SCHEMA;
  const fields = s.fields || {};
  const failures = [];
  const { platform, rows, totals } = input || {};
  const rowList = Array.isArray(rows) ? rows : [];

  if (rowList.length === 0) failures.push({ code: 'CHANNEL_EMPTY', field: 'rows', msg: '未解析到任何数据行' });
  if (!totals || totals.amountFen == null || !Number.isFinite(totals.amountFen)) {
    failures.push({ code: 'CHANNEL_TOTAL_MISSING', field: 'totals.amountFen', msg: '合计金额缺失或非法' });
  }

  const platformEnum = (fields.platform && fields.platform.enum) || [];
  if (!platform || platformEnum.indexOf(platform) < 0) {
    failures.push({ code: 'SCHEMA_PLATFORM', field: 'platform', msg: `平台未知：${platform}` });
  }
  for (let i = 0; i < rowList.length; i++) {
    const r = rowList[i] || {};
    const pat = (fields.biz_date && fields.biz_date.pattern) || /^\d{4}-\d{2}-\d{2}$/;
    if (typeof r.bizDate !== 'string' || !pat.test(r.bizDate)) {
      failures.push({ code: 'SCHEMA_BIZDATE', field: `rows[${i}].bizDate`, msg: `账单日期格式错误：${r.bizDate}` });
    }
    if (typeof r.amountFen !== 'number' || !Number.isInteger(r.amountFen)) {
      failures.push({ code: 'SCHEMA_AMOUNT', field: `rows[${i}].amountFen`, msg: `金额不是整数分：${r.amountFen}` });
    }
    if (typeof r.qty !== 'number' || !Number.isInteger(r.qty) || r.qty < (fields.qty ? fields.qty.min : 0)) {
      failures.push({ code: 'SCHEMA_QTY', field: `rows[${i}].qty`, msg: `订单数非法：${r.qty}` });
    }
  }

  if (input.shopId === undefined || input.shopId === null || input.shopId === '') {
    failures.push({ code: 'REQUIRED_SHOP_ID', field: 'shop_id', msg: '门店 ID 为空' });
  }
  for (let i = 0; i < rowList.length; i++) {
    if (!rowList[i] || rowList[i].bizDate == null || rowList[i].bizDate === '') {
      failures.push({ code: 'REQUIRED_BIZDATE', field: `rows[${i}].bizDate`, msg: '账单日期为空' });
    }
  }
  if (!totals || totals.amountFen == null) {
    failures.push({ code: 'REQUIRED_AMOUNT', field: 'amount', msg: '金额为空' });
  }

  return { pass: failures.length === 0, level: 'A', failures };
}

// ===================== M3.33 单品毛利复盘（批次 G） 表形态解析 =====================
//
// 依据 specs/dev-specs/core/开发规范v1.6_ModuleM3增量_M3.33阶段二解析与清洗定案.md：
//   三种表形态（§3.4 fail-closed，零命中/多命中不许猜）+ 堂食《菜品销售统计》解析（§4）。
// 🔴 引擎四函数（netUnitCostWan / lineNetCostYuan / calcCostCard / wouldCreateCycle）零改动 —— 本段纯上层。

// ===== R259（2026-10-10）：外卖「账单导入」开关 =====
// 李老师决定**账单导入暂停展示**（理由见 `review/NOTE_2026-10-10_外卖账单导入_暂停展示衔接备忘.md`）。
// 🔴 该开关**只作用账单**（走 `parseBillMatrix` 的订单级/日汇总表），
//    形态 A/B/C（菜品销售统计 / 套餐明细 / **外卖商品销量**）**不受影响** ——
//    那三种是单品/套餐复盘的输入，正是本轮重点，且与账单**同出一个云函数与同一个页面 tab**。
// ⚠️ 前端 `utils/featureFlags.js::BILL_IMPORT_ENABLED` 必须与本值**一致**（守卫同源比对）。
//    为什么不能真单源：云函数是独立部署单元，不能 `require` 仓内 `utils/`（那是小程序侧）。
const BILL_IMPORT_ENABLED = false;

// 表形态（§2.1.1 / §3）
const DISH_SHAPES = {
  A: 'dish_sales',    // 堂食《菜品销售统计》（美团收银 POS）—— 主路径
  B: 'combo_detail',  // 团购《套餐销售明细》—— 仅交叉校验，不入库
  C: 'waimai_goods',  // 外卖「商品销量」—— 🔴 样例已到货（R258/R259 实测：淘宝闪购「商品下载」355 行 = 7 天 × 51 商品）
  // 🔴 R913ad：通用菜品表 —— 老板自己做的表（日期/品名/销量/销售额，4~5 列，1 行表头）。
  //   与 C 的区别**只在识别条件**：C 要求三列齐全（名称+销量+销售额），G 只要求名称+销量。
  //   解析器完全复用 parseDishSalesC（它本来就按列名取，不是按列位）。
  G: 'generic_menu',  // 老板自己做的菜品表（列名可换叫法）
  // R432（队列 #43）：京东外卖「订单导出」—— 20 列，商品混装在一列，无独立销量/销售额列
  D: 'jd_order_export',
  // 🔴 R584：DSI-1 标准导入格式（契约 specs/core/店算标准导入格式_v1.md，解析器 dsi1.js）。
  S: 'dsi1_standard',
  // 🔴 R585：S2（月渠道汇总）**认得但不受理** —— 只用于回一句正确的拒收理由。
  //   它的落库目标是月度账（ledger），与 S1 的 external_sales_daily 是两条链路，
  //   v1 不做。但不认出来就会回「未识别」，老板会以为文件坏了而放弃。
  S2: 'dsi1_summary',
};

// 形态 A 表结构常量（§2.1.2 实测 · 六项必核）
const DISH_A_STRUCT = {
  headerRow1: 3,        // R3 一级表头（1-based）
  headerRow2: 4,        // R4 二级表头（「销售额构成」/「菜品收入构成」各横跨 3 列）
  dataStartRow: 5,      // 数据 R5 起
  totalLabel: '合计',   // 末行首列 = 合计 ⇒ 必须排除（§4.2）
  // 列序（1-based）：名称 / 数量 / 销售额(元) / 收入(元) / 优惠(元)
  colName: 1, colQty: 2, colSales: 4, colIncome: 6, colDiscount: 8,
};

// 🔴 R883：区间重叠判定（纯函数·零 IO ⇒ 守卫/探针可直测）。
//   为什么需要：老板导了 7 天、又导整月（同月不同区间），两份会**叠加**（真跑 3行/35份 → 6行/175份），
//   四象限销量直接翻倍且零提示。修法不是做区间互斥，而是「重叠就提示老板选覆盖」。
//   判定：两个闭区间 [aFrom,aTo] 与 [bFrom,bTo] 是否有交集（字符串 YYYY-MM-DD 可直接比大小）。
//   ⚠️ 任一为空 ⇒ 无法判定 ⇒ 返回 false（宁可少提示，不可误报"覆盖"吓到老板）。
function rangesOverlap(aFrom, aTo, bFrom, bTo) {
  const a1 = aFrom == null ? '' : String(aFrom).trim();
  const a2 = aTo == null ? '' : String(aTo).trim();
  const b1 = bFrom == null ? '' : String(bFrom).trim();
  const b2 = bTo == null ? '' : String(bTo).trim();
  if (!a1 || !a2 || !b1 || !b2) return false;
  // 交集非空 ⇔ a1 <= b2 && b1 <= a2
  return a1 <= b2 && b1 <= a2;
}

// 名称归一（trim + NFKC，保留规格后缀与括号 —— §4.4/§4.7）
// 🔴 R232 C-9：实现已上提到单源 common/dishKey.js，由顶部 `const { normalizeDishName } = common;` 取用
//    （common 全层零外部依赖，写法与仓内其它云函数一致）⇒ 本文件**不得**再内联第二份。
//    伴侣守卫：tools/check_dish_key_single_source.js。

// 🔴 R245 P7：形态 C **列名别名表**（单源）。正名 → 别名清单（按序取第一个命中的）。
//   真样例有两套列名：R232 那份是正名（`商品名称`/`销量`/`销售额`），
//   李老师 2026-10-08 微信来料的美团「商品」表是别名（`商品名`/`商品销量`/`商品销售额`）⇒ 精确等名判不出。
//   🔴 判定与取列**共用这一张表**：判得出就必须取得出，否则「认得出却取不到列」的静默空表。
//   ⚠️ `门店编号` **无下游**（parseDishSalesC 取了也不进 rows）⇒ **不**给「门店id」加别名 ——
//      加了就是死输入（本仓红线：填了没用比填了算错更坏）；将来按门店分流时再补。
const DISH_C_ALIAS = {
  // 🔴 R913z（李老师：表头名称在不同表格里可能不一致）：别名扩充到老板真实会写的叫法。
  //   原则：只收语义唯一的同义词。数量/营业额这类过于宽泛的**故意不收** ——
  //   它们出现在库存表、费用表、营收日报里，收进来会把别的表误判成菜品销售表。
  //   🔴 R984（李老师 2026-12-27）：各收银系统导出叫法差异大（品项名称/菜品/商品 等），继续补齐；
  //   仍坚持「语义唯一」——裸『数量』不收（库存/费用表也有）。
  日期: ['日期', '销售日期', '统计日期', '营业日期', '营业日', '业务日期', '日期(天)'],
  商品名称: ['商品名称', '商品名', '菜品名称', '菜品名', '菜品', '品名', '菜名', '产品名称', '产品名',
    '品项名称', '品项', '项目名称', '出品名称', 'sku名称', 'sku'],
  销量: ['销量', '商品销量', '销售数量', '销售量', '销售份数', 'sku数量', '份数', '数量(份)', '数量（份）'],
  销售额: ['销售额', '商品销售额', '商品售价', '总销售额', '销售金额', '营业额', '菜品销售额', '实收金额'],
  门店编号: ['门店编号', '门店'],
};

// 别名归一（**仅供形态 C 判定使用**）：`商品名`→`商品名称`、`商品销量`→`销量`、`商品销售额`→`销售额`。
// 🔴 绝不能对形态 A/B 的判据做归一 —— A 的判据就靠 `菜品名称` 原样命中（归一会把 A 也吃掉 ⇒ 判不出 A）。
function canonDishCHeader(hdr) {
  const rev = {};
  for (const k of Object.keys(DISH_C_ALIAS)) {
    for (const a of DISH_C_ALIAS[k]) rev[a] = k;
  }
  return (hdr || []).map((c) => (rev[c] == null ? c : rev[c]));
}

// 按正名找列位（先用正名，再用别名；全不中 ⇒ -1 ⇒ 取数归空，不报错）
function findDishCCol(hdr, canon) {
  for (const a of (DISH_C_ALIAS[canon] || [])) {
    const i = hdr.indexOf(a);
    if (i >= 0) return i;
  }
  return -1;
}

// 单 sheet 形态判定（v1.6 §3.4 fail-closed + **v1.7 C-1/C-2 勘误** + **R245 P7 别名**）。sheetRows：0-based 二维 cells。
// 🔴 v1.7 C-2：表头行**按形态不同** —— A/B 在 R3、**C 在 R1（单行表头）**
//   ⇒ 必须同时扫描 R1 与 R3；只扫 R3 则形态 C 的表头永远扫不到。
// 🔴 v1.7 C-1：v1.6 §3.4 写死 `'商品销量'`，而**真样例的列名是 `销量`**
//   ⇒ 原样启用则形态 C **永远判不出**（硬阻断：明明是外卖表却提示「这张表不认识」）。
//   ⇒ 放宽为 `'商品销量' 或 '销量'`，并要求 `'销售额'`（提高判定精度）。
// 规则：
//   A ← 有 '菜品名称' + '销售数量' 且 R2 含 '销售方式'
//   B ← 有 '套餐' + '单品名称'
//   C ← 有 ('商品名称' 或 '菜品名称') + ('商品销量' 或 '销量') + '销售额' 且 R2 **不含** '销售方式'
//       （最后一项是**冗余防御**：实测两套列名天然不重叠，A 用「销售数量」、C 用「销量」，
//         即使删掉也不会误判 —— 见 v1.7 §4.2 与锚点 C-1i~C-1l。保留以防将来列名趋同。）
function detectDishShape(sheetRows, platform) {
  const rows = sheetRows || [];
  // 🔴 R584：DSI-1 **必须最先判**。它同样是「商品名称+销量+销售额」三列齐全，
  //   但形态 C 的判据更松（允许「菜品名称」别名）⇒ 放 C 之后会被抢走，
  //   结果是标准表被当外卖商品表解析、渠道列丢失。判据本身最严，放最前不误吞别形态。
  if (isDSI1(rows[0] || [])) return DISH_SHAPES.S;
  // S2 必须排在 S 之后判（S 的判据更严，两者表头首列都是中文但列名完全不同，不会互相吞）。
  if (isDSI1S2(rows[0] || [])) return DISH_SHAPES.S2;
  const hdr3 = (rows[2] || []).map((x) => (x == null ? '' : String(x).trim()));  // R3（形态 A/B）
  const hdr1 = (rows[0] || []).map((x) => (x == null ? '' : String(x).trim()));  // R1（形态 C）
  const hdr = hdr3.concat(hdr1);
  const hdrC = canonDishCHeader(hdr);   // 🔴 R245 P7：别名归一**只给形态 C 用**（A/B 仍按原列名判）
  const r2 = (rows[1] || []).map((x) => (x == null ? '' : String(x))).join('');  // R2 参数自述
  const has = (c) => hdr.indexOf(c) >= 0;      // A/B 判据：原样列名
  const hasC = (c) => hdrC.indexOf(c) >= 0;    // C 判据：别名归一后的列名
  // 🔴 R913ad：通用表要排除的「别的表专有列」——加宽松判据最大的风险是误吞库存/费用/营收表
  const GENERIC_BLOCK = ['费用类型', '原料', '原料名称', '单价', '班次', '现金', '支出', '成本项目'];
  if (has('菜品名称') && has('销售数量') && r2.indexOf('销售方式') >= 0) return DISH_SHAPES.A;
  if (has('套餐') && has('单品名称')) return DISH_SHAPES.B;
  // 🔴 R272d：京东/其他「订单级结算账单」也带 sku名称/sku数量/商品售价（与商品销量同列名），
  //   若只靠 sku 别名会误判成形态 C（把账单当商品销量导入 ⇒ 绕过账单暂停 ⇒ 静默错账，本仓红线）。
  //   ⇒ 负向守卫：表内含「费用类型」（结算账单专属列）⇒ 一律判为账单(null→暂停路径)，不进 C。
  // 🔴 R913ad：**堂食语境优先判 G**。
  //   为什么必须靠 platform 而不是表头：别名扩充后「品名→商品名称」，老板的堂食表
  //   和外卖「商品销量」表在表头上**长得一模一样**，纯靠列名分不开。
  //   而 platform 是前端显式传的（堂食='pos'），不是猜的 ⇒ 用它分流是可靠的。
  //   放在 C 之前：否则堂食表会被判成外卖表，页面还会问「选哪个外卖平台」。
  if (platform === 'pos'
    && hasC('商品名称')
    && hasC('销量')
    && GENERIC_BLOCK.filter((c) => has(c)).length === 0
    && r2.indexOf('销售方式') < 0) return DISH_SHAPES.G;
  if (hasC('商品名称')
    && hasC('销量')
    && hasC('销售额')
    && r2.indexOf('销售方式') < 0
    && !has('费用类型')) return DISH_SHAPES.C;
  // 🔴 R432（队列 #43）：京东外卖「订单导出」—— 商品混装在「商品信息」一列
  //   为什么单列一支：它根本没有独立的「商品名称/销量/销售额」三列，形态 C 的判据永远不成立；
  //   而在老板眼里「我明明有商品信息」，只说「缺三列」会让人觉得是自己导错了表。
  //   判据取「商品信息」+（「顾客实付」或「订单编号」）—— 这三列是京东外卖订单导出的稳定签名。
  //   ⚠️ 必须放在 C 之后：C 的判据更严（三列齐），先判 C 不会误吞 D。
  if (has('商品信息') && (has('顾客实付') || has('订单编号'))) return DISH_SHAPES.D;

  // 🔴 R913ad（李老师：「有的菜单没分凉菜热菜呢」「品名/菜名/产品名称这些叫法不一致」）：
  //   通用菜品表。为什么需要它：形态 A 是**硬编码列位**（colName=1/colQty=2/colSales=4/colIncome=6），
  //   只认收银机导出的那种「前两行标题 + 第 3 行表头 + 第 5 行起数据」的固定排布；
  //   老板自己做一张 4 列的「日期 品名 销量 销售额」，A 一行都读不进来，改别名也救不了。
  //   判据**只要两列**：有名称类 + 有销量类（销售额可选 —— 只有销量也能出销量榜）。
  //   防误吞（这是加宽松判据最大的风险）：显式排除库存/费用/营收日报的专有列。

  return null;
}

// 从矩阵里找第一个可识别的菜品表（供入口分流用）。返回 { shape, sheet }；识别不出 ⇒ shape null。
function detectDishMatrix(matrix, platform) {
  const sheets = (matrix && matrix.sheets) || {};
  for (const name of Object.keys(sheets)) {
    const shape = detectDishShape((sheets[name] || {}).rows, platform);
    if (shape) return { shape, sheet: name };
  }
  return { shape: null, sheet: '' };
}

// ===== R286：导入失败「缺哪几列」诊断（纯函数 ⇒ 守卫可 require 直调判行为）=====
// 为什么要有它：`utils/api.js:47` 把后端 `fail(code, msg)` 的 msg **覆盖**成 code→i18n 通用文案
//   （原始 msg 只落 `console.warn`）⇒ 写进 fail() 的人话**到不了老板眼前**。
//   ⇒ 诊断必须走 **ok 的 data 通道**（与 R271 重复导入警告同一条路）。
// 为什么只回结构化数据、不回文案：文案是 i18n 单源（`i18n/terms.js`），后端造文案＝第二份单源。
//   后端只回答「缺哪几列 / 表里实际有哪些列」，人话由前端按 terms 拼。
const DIAG_REQUIRED = {
  C: ['商品名称', '销量', '销售额'],   // 形态 C（外卖商品销量）：正名，判定前先过别名归一
  A: ['菜品名称', '销售数量'],         // 形态 A（堂食《菜品销售统计》）：**原样**列名判，不做别名归一
};
// 🔴 R434（队列 #44）：商品明细「挤在一列」的列名清单 —— 与「真缺列」是两回事。
//   为什么必须分开：这类表**不是**少列，而是结构不同（一格里写着「商品名,单价,数量」）。
//   回执只报「缺：商品名称、销量、销售额」时，老板看着自己的表明明有「商品信息」列，
//   只会以为是自己导错了表，反复换文件（R431 实测的误导线）。
//   为什么用**精确等名**而不是子串：`商品编号`/`商品条码`/`商品分类` 都含「商品」二字，
//   子串匹配会把结构正常的表也判成混装列 ⇒ 给出错误的处置建议。
//   顺序 = 具体优先：命中「商品信息」就报它，不报笼统的「商品」。
const MIXED_GOODS_COLS = ['商品信息', '商品明细', '订单商品', '商品'];
const DIAG_MAX_COLS = 30;   // 回显列名上限（防一张 100 列的宽表把回执撑爆）
const DIAG_SCAN_ROWS = 5;   // 表头候选行数（与 detectDishShape 扫 R1/R3 的范围一致）

// 挑「最像表头」的那一行：非空文本格最多者胜（与 `guessHeader` 的无平台兜底分支**同口径**，
// 保证「判不出」与「诊断」说的是同一行，不会出现「按第 3 行判、按第 1 行报」的错位）。
function pickHeaderRow(rows) {
  let best = -1;
  let bi = 0;
  const n = Math.min((rows || []).length, DIAG_SCAN_ROWS);
  for (let i = 0; i < n; i++) {
    const row = rows[i] || [];
    let txt = 0;
    for (const v of row) if (v && toNum(v) === null) txt++;
    if (txt > best) { best = txt; bi = i; }
  }
  return best <= 0 ? -1 : bi;   // 全空表 ⇒ -1（不猜）
}

// 认不出表形态时，回一份可执行的诊断：缺哪几列 / 表里实际有什么。
// 🔴 判定与取列共用 `DISH_C_ALIAS`（R245 P7 单源）⇒ 不会出现「报缺某列、其实有别名能取到」。
function diagnoseColumns(matrix) {
  const missAll = { A: DIAG_REQUIRED.A.slice(), C: DIAG_REQUIRED.C.slice() };
  const sheets = (matrix && matrix.sheets) || {};
  const names = Object.keys(sheets);
  if (!names.length) {
    return { shape: null, sheet: '', headerRow: -1, foundCols: [], missing: missAll, nearest: 'C', reason: 'empty_table', excludedBy: '', mixedCol: '' };
  }
  // 只诊断第一张 sheet：导入是单表操作，多表时取第一张，避免「换张表就换个说法」。
  const name = names[0];
  const rows = (sheets[name] || {}).rows || [];
  const hi = pickHeaderRow(rows);
  const hdr = hi < 0 ? [] : rowCols(rows[hi]).filter(Boolean);
  const hdrC = canonDishCHeader(hdr);                       // C 用别名归一后的列名
  const missC = DIAG_REQUIRED.C.filter((c) => hdrC.indexOf(c) < 0);
  const missA = DIAG_REQUIRED.A.filter((c) => hdr.indexOf(c) < 0);   // A 按原样列
  // R434：混装列（商品明细挤在一格）—— 只在表头**精确等名**命中时才认，取最具体的那一个
  const mixedCol = MIXED_GOODS_COLS.filter((c) => hdr.indexOf(c) >= 0)[0] || '';
  // nearest：缺得少的那个形态更可能是老板的本意；打平时取 C（本页目标形态是外卖销量表）。
  const nearest = missC.length <= missA.length ? 'C' : 'A';
  // 🔴 reason：必须与「缺列清单」**自洽** —— 列齐却报「缺列」是自相矛盾的回执（老板会照着补不存在的列）。
  //   列齐仍判不出的真因只有两种（二者都是 detectDishShape 的**负向条件**，见 R272d）：
  //     · 含「费用类型」 ⇒ 这是订单/结算账单（已暂停导入，不是销量表）
  //     · R2 含「销售方式」 ⇒ 这是堂食销售表的另一种排布，被形态 A 的排它条件挡住
  let reason = 'missing_cols';
  let excludedBy = '';
  if (hi < 0) {
    reason = 'empty_table';
  } else if (missC.length === 0) {
    reason = 'cols_ok_but_excluded';
    if (hdr.indexOf('费用类型') >= 0) excludedBy = '费用类型';
    else if (((rows[1] || []).map((x) => (x == null ? '' : String(x))).join('')).indexOf('销售方式') >= 0) excludedBy = '销售方式';
  } else if (mixedCol) {
    // 🔴 R434（队列 #44）：缺列清单非空，但表里有一列装的是**商品明细**（形如「商品名,单价,数量」）。
    //   ⇒ 这比「缺三列」更接近真相：老板不需要"补列"，需要"分列"。
    //   优先级放在缺列之上、排除态之下：列都齐（missC 为空）却仍判不出，通常是负向条件挡的，
    //   那时报混装列会把人引向错误的处置（去分列一张本来不该导的表）。
    reason = 'mixed_goods_column';
  }
  return {
    shape: null,
    sheet: name,
    headerRow: hi,
    foundCols: hdr.slice(0, DIAG_MAX_COLS),
    missing: { A: missA, C: missC },
    nearest,
    reason,
    excludedBy,
    mixedCol,
  };
}

// 从 R2 参数行提取营业日期（取「至」= 结束日，确定性 ⇒ 幂等）。返回 YYYY-MM-DD，取不到返回 ''。
/**
 * 从表头参数行抽出**营业日期区间两端**（R574 / 队列 #109）。
 *
 * 🔴 为什么必须有（机制，不是新需求）：
 *   堂食《菜品销售统计》的表头参数行原文是
 *   `营业日期：【2026/09/07 至 2026/09/13】` —— 这是**7 天的区间汇总表**，
 *   而本文件此前只取「最后一个日期」当 `biz_date` ⇒ 36 行全部落到区间末日，
 *   `external_sales_daily` 又只有一个 `biz_date` 字段、**没有地方写"这是一段时间"**
 *   ⇒ 下游 `getDishReview::countDataDays` 按 `biz_date` 去重 ⇒ 这份堂食只算 **1 天**
 *   ⇒ 该日堂食收入 = 真实日均的 **7 倍**，且**全程零报错**。
 *
 * 口径（fail-closed）：
 *   · 表头一个日期都没有 ⇒ `{from:'',to:''}`（由调用方判 `bizDate` 缺失并阻断，**不猜**）。
 *   · 只有一个日期 ⇒ `from === to`（单日表，granularity 判 daily）。
 *   · 两个及以上 ⇒ 取**首、末**（区间表的标准写法；中间夹的日期不参与）。
 *   · 首 > 末（写反）⇒ **交换**，不返回空。
 *
 * @param {Array<Array>} sheetRows
 * @returns {{from:string, to:string}} `YYYY-MM-DD`，取不到为空串
 */
function extractPeriod(sheetRows) {
  const r2 = ((sheetRows || [])[1] || []).map((x) => (x == null ? '' : String(x))).join('');
  const dates = r2.match(/\d{4}[/\-]\d{1,2}[/\-]\d{1,2}/g) || [];
  const norm = (s) => {
    const m = String(s).match(/^(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})$/);
    if (!m) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  };
  if (!dates.length) return { from: '', to: '' };
  const first = norm(dates[0]);
  const last = norm(dates[dates.length - 1]);
  if (!first || !last) return { from: '', to: '' };
  return first <= last ? { from: first, to: last } : { from: last, to: first };
}

/**
 * 营业日期（单值）。
 * 🔴 语义**保持不变**（`_id` 与 `biz_date` 都靠它 ⇒ 改了会让同表重导覆盖不到旧文档）；
 *   但实现改为**复用 `extractPeriod`** —— 日期解析只此一份，避免两处正则漂移。
 *   "这段覆盖哪些天"由 `period_from` / `period_to` 表达，不再由它暗示。
 */
function extractBizDate(sheetRows) {
  return extractPeriod(sheetRows).to;
}

/**
 * 粒度判定（纯函数 · 零 IO）。
 * 🔴 三值封闭集，**不许出现第四种**：`external_sales_daily.granularity` 的取值面由此单源。
 *   · `daily`    = 一行的数量金额就是**那一天**的
 *   · `interval` = 一行的数量金额是**一段期间**（堂食《菜品销售统计》标准形态）的汇总
 *   · `unknown`  = 端点缺失 / 历史数据无此字段 ⇒ 下游**按单日计并打标记**，绝不臆测成 interval
 * @param {string} from `YYYY-MM-DD`
 * @param {string} to   `YYYY-MM-DD`
 * @returns {'daily'|'interval'|'unknown'}
 */
function classifyGranularity(from, to) {
  const f = (from == null ? '' : String(from)).trim();
  const t = (to == null ? '' : String(to)).trim();
  if (!f || !t) return 'unknown';
  return f === t ? 'daily' : 'interval';
}

// external_ref_id 编码（§5.1）：必含 dish_key 段 —— 否则唯一索引 (shop_id, biz_date, external_ref_id)
//   会让同平台同天所有菜共用同一三元组 ⇒ 只落得下 1 条。
// 🔴 R854：原来 ref 无 seq —— 同一天同平台出现两行同名菜（早晚班各一份）时，
//   两行 _id 不同但 external_ref_id 相同，撞唯一索引 (shop,biz_date,ref) ⇒ 第二行 set 抛错、
//   第一行已落库 ⇒ 半张表。改为带 seq，与 _id 口径合一（仍是确定性 ⇒ 重导覆盖）。
function dishRefId(platform, bizDate, dishKey, seq) {
  const base = 'DISH:' + platform + ':' + bizDate + ':' + dishKey;
  return (seq === undefined || seq === null || seq === '') ? base : (base + '#' + seq);
}

// _id 确定性形态（§2.2）：SALE_<shop>_<platform>_<biz_date>_<seq> ⇒ 同表重导覆盖同一文档（幂等）。
// 🔴 R984：汇总表（summary）与逐日表（daily）可能同平台同一天落库（例如堂食汇总 9/7~9/13 记在 9/13，
//   外卖逐日 9/13 也记在 9/13）⇒ 若共用 seq 号会**互相覆盖**（实测：导外卖把堂食汇总顶掉一行）。
//   修法：daily 的 seq 加固定偏移（仍为纯数字，getSalesBills 的 _id 解析器照旧认得出平台/日期）。
//   summary / 未传 kind 保持原序（存量老数据同号 ⇒ 重导能覆盖迁移）。
function saleDocId(shopId, platform, bizDate, seq, kind) {
  const off = (kind === 'daily') ? 10000 : 0;
  return 'SALE_' + shopId + '_' + platform + '_' + bizDate + '_' + (Number(seq) + off);
}

const round1 = (n) => Math.round(n * 10) / 10;

// 解析形态 A（堂食《菜品销售统计》）。
// 返回 { shape, bizDate, rows, totals, nonInt, unmatched }。
//   · rows：{ name, dishKey, qty(整数), amountFen(收入元→分整数), salesFen, discountFen, rawQty, nonInt }
//   · amountFen 取「菜品收入(元)」列（= 销售额 − 优惠，§5.3 实际收入口径），不用毛销售额
//   · qty = Math.round(原始 qty)（§5.2）；非整数行进 nonInt（解析报告单列，不静默）
//   · 合计行（首列 == 合计）排除（§4.2）
function parseDishSales(sheetRows, opts) {
  const rows = sheetRows || [];
  const c = DISH_A_STRUCT;
  // 区间端点只抽一次，函数尾部原样带出（见 return 处注释）。
  const period = extractPeriod(rows);
  const out = [];
  const nonInt = [];
  const unmatched = [];
  for (let i = c.dataStartRow - 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const name0 = (r[0] == null ? '' : String(r[0])).trim();
    if (name0 === c.totalLabel) break;                 // 合计行，排除且停（恰在末行）
    const rawQty = toNum(r[c.colQty - 1]);
    const income = toNum(r[c.colIncome - 1]);
    const sales = toNum(r[c.colSales - 1]);
    const discount = toNum(r[c.colDiscount - 1]);
    if (name0 === '' && rawQty == null && income == null && sales == null) continue; // 全空行跳过
    const qty = rawQty == null ? 0 : Math.round(rawQty);   // §5.2 恒整数
    const isNonInt = rawQty != null && !Number.isInteger(rawQty);
    if (isNonInt) nonInt.push({ name: name0, raw: rawQty, rounded: qty });
    const amountFen = Math.round(Number(((income == null ? 0 : income) * 100).toFixed(10)));       // 收入元→分整数
    const salesFen = Math.round(Number(((sales == null ? 0 : sales) * 100).toFixed(10)));
    const discountFen = Math.round(Number(((discount == null ? 0 : discount) * 100).toFixed(10)));
    const dishKey = normalizeDishName(name0);
    // 菜名 '-' 或空（外卖未建映射 / 空行）⇒ 归未匹配（§1.3-2 / 红线 17），不落为菜名
    if (dishKey === '' || dishKey === '-') { unmatched.push({ name: name0, dishKey, rawQty, qty, amountFen }); continue; }
    out.push({
      name: name0, dishKey, qty, amountFen, salesFen, discountFen,
      rawQty: rawQty == null ? 0 : rawQty, nonInt: isNonInt,
    });
  }
  const totals = {
    qty: round1(out.reduce((s, x) => s + x.rawQty, 0)),
    sales: round1(out.reduce((s, x) => s + x.salesFen / 100, 0)),
    income: round1(out.reduce((s, x) => s + x.amountFen / 100, 0)),
    discount: round1(out.reduce((s, x) => s + x.discountFen / 100, 0)),
    amountFen: out.reduce((s, x) => s + x.amountFen, 0),
    rowCount: out.length,
  };
  return {
    shape: DISH_SHAPES.A,
    bizDate: extractBizDate(rows),
    // 🔴 R574 / #109：区间端点必须随解析结果一起出去 —— 否则"7 天汇总"落库后无法复原。
    //   granularity 由端点判定（from<to ⇒ interval），**不让调用方猜**。
    periodFrom: period.from,
    periodTo: period.to,
    granularity: classifyGranularity(period.from, period.to),
    rows: out,
    totals,
    nonInt,
    unmatched,
  };
}

// ===================== M3.33 形态 C（外卖「商品销量」）解析 —— v1.7 C-2~C-7 =====================

// 日期归一：接受 2026/9/7 / 2026-09-07 / 2026.9.7 等形态，统一成 YYYY-MM-DD（月/日补零）。
// 🔴 R245 P8：再接受**紧凑 8 位** `20260910`（美团「商品」表真格式 —— 此前原样返回 ⇒ 被甲级门禁拦）。
// 取不到可解析形态时原样返回（由甲级门禁 fail-closed 拦，不静默改写）。
// 🔴 R913y（三司会诊 P0）：区间汇总表识别。
//   为什么必须有：`normalizeDate` 的正则只抓**开头**一个日期 ⇒
//   「2026-06-12~2026-07-15」会被截成 `2026-06-12` ⇒ **30 天的量记到 1 天**（静默算错，门禁也拦不到，
//   因为它看起来是个合法日期）。功夫/豆包两家都说「先做这件事」。
//   这里只做**识别**，不做解析：识别到就返回原样，让甲级门禁 fail-closed 拦下
//   ——「明确拒绝」是可接受结果，「静默算错」是最坏结果。
//   判据（宁可少判、不可误判普通日期）：
//     · 含 ~ ～ 至 到 — –（明确的区间连接符）
//     · 或「两个完整日期被 - 连起来」⇒ 字符串里 '-' 数量 ≥ 3（单个日期最多 2 个）
const RANGE_LINK = /[~～至到—–]/;
function isDateRangeLike(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return false;
  if (RANGE_LINK.test(t)) return true;
  // 6月12日-7月15日：中文月日 + 任何连接符（'-' 单独有歧义，所以要求同时出现「月」）
  if (/月/.test(t) && /[-~～至到—–]/.test(t)) return true;
  // 2026-06-12-2026-07-15：两条完整日期用 - 连（'-' 出现 ≥3 次）
  if ((t.match(/-/g) || []).length >= 3 && /\d{4}/.test(t)) return true;
  // 2026/06/12-2026/07/15（'/' 日期 + 至）
  if ((t.match(/\//g) || []).length >= 4 && /\d{4}/.test(t)) return true;
  return false;
}

function normalizeDate(v) {
  if (v == null) return '';
  const s = String(v).trim();
  if (!s) return '';
  // 🔴 R913y：区间汇总（如「2026-06-12~2026-07-15」「6月12日-7月15日」）
  //   绝不能被下面的正则截成开头那一天 —— 原样返回，交由甲级门禁明确拦下。
  if (isDateRangeLike(s)) return s;
  let m = s.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})(?:\D|$)/);   // 紧凑 8 位（后跟非数字或直接结束 ⇒ 7 位/9 位不认）
  if (!m) return s;
  const pad = (n) => String(n).padStart(2, '0');
  return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
}

// 形态 C 白名单取列（v1.7 C-4）：只取这几列，其余列一律丢弃且不报错。
// 🔴 R245 P7：列名由别名表派生（判定与取列同一张表 ⇒ 不会出现「认得出却取不到」）。
const DISH_C_COLS = Object.keys(DISH_C_ALIAS);

/**
 * 解析形态 C（外卖「商品销量」）。v1.7 C-2~C-7。
 * @param {Array<Array>} sheetRows 0-based 二维 cells（表头 R1 = sheetRows[0]，数据 R2 起）
 * @param {{platform:string}} opts 🔴 opts.platform 必填（由调用方显式传入，不许按文件名猜，见 v1.7 §10-2）
 * @returns {{shape:string, rows:Array, groups:Array, totals:{qty,amountFen}, nonInt:Array, zeroAmountQty:Array, unmatched:Array}}
 */
function parseDishSalesC(sheetRows, opts) {
  const rows = sheetRows || [];
  const hdr = (rows[0] || []).map((x) => (x == null ? '' : String(x).trim()));   // R1 单行表头（v1.7 C-2）

  // 白名单列位（找不到的列记 -1，取数时按 -1 走 undefined ⇒ 归空，不报错）
  const idx = {};
  for (const c of DISH_C_COLS) idx[c] = findDishCCol(hdr, c);   // R245 P7：正名 → 别名兜底
  const get = (r, col) => (idx[col] >= 0 ? r[idx[col]] : undefined);

  const out = [];
  const nonInt = [];
  const unmatched = [];

  for (let i = 1; i < rows.length; i++) {           // 数据 R2 起（单行表头）
    const r = rows[i] || [];
    const name0 = (get(r, '商品名称') == null ? '' : String(get(r, '商品名称')).trim());
    // 🔴 R883：合计/小计行必须排除 —— 形态 A 早有 `totalLabel` 过滤，C/D 此前没有 ⇒
    //   老板表底那行「合计 1200 份 / 12000 元」会被当成**一道叫"合计"的菜**进排名/四象限。
    if (isTotalRow(name0)) continue;
    const rawQty = toNum(get(r, '销量'));           // 🔴 销量列全为文本 ⇒ 必先 toNum（v1.7 C-6 / R232-4）
    const sales = toNum(get(r, '销售额'));          // 🔴 严禁用「订单交易额」（整单口径 ⇒ 重复计钱，R232-1）
    const qty = rawQty == null ? 0 : Math.round(rawQty);
    const isNonInt = rawQty != null && !Number.isInteger(rawQty);
    if (isNonInt) nonInt.push({ name: name0, raw: rawQty, rounded: qty });
    const amountFen = Math.round(Number(((sales == null ? 0 : sales) * 100).toFixed(10)));   // amount_fen = 销售额 × 100（v1.7 C-3）
    const bizDate = normalizeDate(get(r, '日期'));   // 行内「日期」列（v1.7 C-7：形态 C 无参数行）
    const dishKey = normalizeDishName(name0);        // 单源 common/dishKey（R232 C-9）

    // 空 dish_key（空格名/空 key）⇒ 单列 unmatched，不落 rows / 不计入 totals（与形态 A 同口径）
    if (dishKey === '' || dishKey === '-') {
      unmatched.push({ name: name0, dishKey, qty, amountFen, bizDate });
      continue;
    }
    out.push({ bizDate, name: name0, dishKey, qty, amountFen });
  }

  // 🔴 v1.7 C-5：amount=0 且 qty>0 的行**按名称聚合**单列（口味询问类 SKU），不进 unmatched、不剔除。
  //   聚合而非逐行：同名 SKU 多天各一行，逐行会给用户 7 条冗余告警；按名合并为 1 条（qty 累加）更清楚。
  const zeroMap = new Map();
  for (const r of out) {
    if (r.amountFen === 0 && r.qty > 0) {
      const z = zeroMap.get(r.name) || { name: r.name, qty: 0 };
      z.qty += r.qty;
      zeroMap.set(r.name, z);
    }
  }
  const zeroAmountQty = Array.from(zeroMap.values());

  // 按 bizDate 分组（一表多天 ⇒ N 组，v1.7 C-7）。🔴 禁止补零行（无行 = 无销售，v1.7 C-6 / R232-2）。
  const groupMap = new Map();
  for (const r of out) {
    const g = groupMap.get(r.bizDate) || { bizDate: r.bizDate, rows: [] };
    g.rows.push(r);
    groupMap.set(r.bizDate, g);
  }
  const groups = Array.from(groupMap.values()).sort((a, b) => (a.bizDate < b.bizDate ? -1 : 1));

  const totals = {
    qty: out.reduce((s, x) => s + x.qty, 0),
    amountFen: out.reduce((s, x) => s + x.amountFen, 0),
  };

  return { shape: DISH_SHAPES.C, rows: out, groups, totals, nonInt, zeroAmountQty, unmatched };
}

// ===== R432（队列 #43）：京东外卖「订单导出」形态 D =====
// 为什么需要：京东外卖订单导出的商品是**混装**的 —— 20 列里没有独立的
//   商品名称/销量/销售额，商品全部塞在「商品信息」一列，格式为「商品名,单价,数量」，多商品用 `/` 分隔。
//   现有 4 个平台签名与形态 A/B/C 都认不出 ⇒ 直接拒收（老板会觉得「我明明有商品信息」）。
//
// 🔴 口径（必须写死在这里，否则下一个人会算错钱）：
//   · amount_fen = Σ(单价 × 数量) × 100 —— **原价口径**，与形态 C 的「商品销售额」对齐，便于跨平台对比。
//   · 京东订单的**顾客实付**常只有原价的 40%~60%（大额让利）⇒ 本形态入库的是
//     「卖了什么、卖了多少份」，**不是到手多少钱**。毛利必须拿成本卡另算，不能拿这个金额减成本。
//
// 🔴 一个订单多个商品 ⇒ 拆开后按「日期 + 菜品键」聚合：
//   不聚合的话，同一天同一道菜会出多行，下游按行累加 ⇒ 销量与金额都会重复计。
function parseDishSalesD(sheetRows, opts) {
  const rows = sheetRows || [];
  const hdr = (rows[0] || []).map((x) => (x == null ? '' : String(x).trim()));
  const iDate = hdr.indexOf('日期');
  const iGoods = hdr.indexOf('商品信息');
  const iOrder = hdr.indexOf('订单编号');

  const empty = {
    shape: DISH_SHAPES.D, rows: [], groups: [], totals: { qty: 0, amountFen: 0 },
    nonInt: [], zeroAmountQty: [], unmatched: [],
  };
  // 缺关键列 ⇒ 回空结果，由上层 fail-closed；不在这里造数
  if (iDate < 0 || iGoods < 0) return empty;

  const agg = new Map();       // 'YYYY-MM-DD|dishKey' → { bizDate, name, dishKey, qty, amountFen }
  const nonInt = [];
  const unmatched = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const bizDate = normalizeDate(r[iDate]);
    const goodsRaw = r[iGoods] == null ? '' : String(r[iGoods]);
    if (!bizDate || !goodsRaw.trim()) continue;

    for (const seg0 of goodsRaw.split('/')) {
      const seg = seg0.trim();
      if (!seg) continue;
      // 从右往左切两次（商品名里可能本身带逗号，从左切会切坏）
      const p2 = seg.lastIndexOf(',');
      if (p2 < 0) { unmatched.push({ name: seg, dishKey: '', qty: 0, amountFen: 0, bizDate }); continue; }
      const p1 = seg.lastIndexOf(',', p2 - 1);
      if (p1 < 0) { unmatched.push({ name: seg, dishKey: '', qty: 0, amountFen: 0, bizDate }); continue; }

      const name0 = seg.slice(0, p1).trim();
      // 🔴 R883：合计行排除（京东订单表同样会带合计行）
      if (isTotalRow(name0)) continue;
      const price = toNum(seg.slice(p1 + 1, p2));
      const rawQty = toNum(seg.slice(p2 + 1));
      const qty = rawQty == null ? 0 : Math.round(rawQty);
      if (rawQty != null && !Number.isInteger(rawQty)) {
        nonInt.push({ name: name0, raw: rawQty, rounded: qty });
      }
      // 🔴 金额：先按「元」算行小计，再一次性转分并 round —— 与形态 C 同形态。
      //   不许先 `price * 100` 转分再乘数量：那会带着二进制残差去乘，误差被放大。
      const lineYuan = (price == null ? 0 : price) * qty;
      const amountFen = Math.round(Number((lineYuan * 100).toFixed(10)));
      const dishKey = normalizeDishName(name0);

      if (dishKey === '' || dishKey === '-') {
        unmatched.push({ name: name0, dishKey, qty, amountFen, bizDate });
        continue;
      }
      const k = bizDate + '|' + dishKey;
      const cur = agg.get(k) || { bizDate, name: name0, dishKey, qty: 0, amountFen: 0 };
      cur.qty += qty;
      cur.amountFen += amountFen;
      agg.set(k, cur);
    }
  }

  const out = Array.from(agg.values());
  // 金额 0 但有销量（加料/赠品）—— 与形态 C 同口径：按名聚合单列，不剔除
  const zeroMap = new Map();
  for (const r of out) {
    if (r.amountFen === 0 && r.qty > 0) {
      const z = zeroMap.get(r.name) || { name: r.name, qty: 0 };
      z.qty += r.qty;
      zeroMap.set(r.name, z);
    }
  }
  const groupMap = new Map();
  for (const r of out) {
    const g = groupMap.get(r.bizDate) || { bizDate: r.bizDate, rows: [] };
    g.rows.push(r);
    groupMap.set(r.bizDate, g);
  }
  return {
    shape: DISH_SHAPES.D,
    rows: out,
    groups: Array.from(groupMap.values()).sort((a, b) => (a.bizDate < b.bizDate ? -1 : 1)),
    totals: {
      qty: out.reduce((s, x) => s + x.qty, 0),
      amountFen: out.reduce((s, x) => s + x.amountFen, 0),
    },
    nonInt,
    zeroAmountQty: Array.from(zeroMap.values()),
    unmatched,
  };
}

// ===== R271：跨平台重复导入检测（防「同一份表用两个平台各导一次 ⇒ 销量翻倍」）=====
//
// 🔴 为什么必须拦（不是"讲究"，是真错账）：
//   落库主键 `_id = SALE_<shop>_<platform>_<biz_date>_<seq>` **含 platform**。
//   同一份外卖商品销量表 先以「美团」导一次、再以「淘宝闪购」导一次 ⇒ 两组 _id 不同 ⇒
//   **互不覆盖** ⇒ 同一道菜的销量、营收**翻倍**；更要命的是它们分散在两个平台分组里，
//   单看任一组都"像对的" ⇒ 老板极难发现（本仓红线：静默错账 > 看不到数）。
//
// 🔴 判据为什么要求「日期 + 菜名 + 销量 + 金额」**逐行全等**，而不是只看日期/菜名重合：
//   老板常**同时做美团与淘宝闪购**，两张商品销量表 ① 日期区间必然重叠 ② 菜名也可能同名
//   （"黄喉"两个平台都卖）⇒ 只按日期或菜名判会**误杀合法的多平台真数据**（把真数据挡在门外
//   = 另一种错）。而"逐行销量与金额都一样"几乎只可能是**同一份表导了两次**。
//   ⇒ 宁可漏判（样本太小不判），不可误杀；故设三道下限（扫描数 / 命中数 / 命中率）。
const DUP_MIN_SCAN = 20;   // 扫描行数下限：少于 20 行不判（样本太小，比率不稳定）
const DUP_MIN_HIT = 10;    // 命中行数下限：至少 10 行全等才判重复
const DUP_RATE = 0.8;      // 命中率阈值

/**
 * 判断"这批待导入的销量行，是不是已经用**别的平台**导过一次"。
 * @param {Array<{platform:string,biz_date:string,dish_key:string,qty:number,amount:number}>} existing 库内已有行（同店、已排除软删）
 * @param {Array<{biz_date:string,dish_key:string,qty:number,amountFen:number}>} incoming 本次待导入行（形态 C groups[].rows 扁平化）
 * @param {string} platform 本次选择的平台（同平台的行会被跳过 —— 那是幂等覆盖，不是重复）
 * @returns {{dup:boolean, platform:string, hit:number, scanned:number, rate:number}}
 *          platform = 命中最多的那个已有平台（'' 表示没命中）
 */
function detectDupImport(existing, incoming, platform) {
  const self = String(platform || '');
  const idx = {};
  (existing || []).forEach((e) => {
    if (String(e.platform || '') === self) return;      // 同平台 ⇒ 幂等覆盖，不算重复
    const k = String(e.biz_date || '') + '|' + String(e.dish_key || '');
    (idx[k] = idx[k] || []).push(e);
  });
  let hit = 0;
  let scanned = 0;
  const byPlatform = {};
  (incoming || []).forEach((r) => {
    scanned += 1;
    const k = String(r.biz_date || '') + '|' + String(r.dish_key || '');
    const cand = idx[k] || [];
    for (let i = 0; i < cand.length; i += 1) {
      const e = cand[i];
      if (Number(e.qty) === Number(r.qty) && Number(e.amount) === Number(r.amountFen)) {
        hit += 1;
        const p = String(e.platform || '');
        byPlatform[p] = (byPlatform[p] || 0) + 1;
        break;
      }
    }
  });
  let topPlatform = '';
  let top = 0;
  Object.keys(byPlatform).forEach((p) => { if (byPlatform[p] > top) { top = byPlatform[p]; topPlatform = p; } });
  const rate = scanned > 0 ? (hit / scanned) : 0;
  const dup = scanned >= DUP_MIN_SCAN && hit >= DUP_MIN_HIT && rate >= DUP_RATE;
  return { dup: dup, platform: topPlatform, hit: hit, scanned: scanned, rate: rate };
}

module.exports = {
  bufferToMatrix, detectPlatform, guessHeader, parseBillMatrix, checkGradeA, SALES_SCHEMA, toNum,
  decodeTextBuffer, countReplacement,   // R615：CSV 编码嗅探单源（守卫直接验，防「GBK 又坏了」无人知）
  pickSheet, normDate, PLATFORM_PROFILE,   // R245：P4 按签名找 sheet / 日期归一
  detectPlatformInRows, detectPlatformInMatrix,   // R250：两级表头（京东订单级）⇒ 平台判定逐行试签名，不靠 guessHeader 选行
  PLATFORM_AMBIGUOUS,                            // R253：多平台同时命中哨兵（上层必须显式比较，truthy 陷阱）
  fmtCell, EXCEL_UTC_BASE,   // R232 C-11：fmtCell 导出以便守卫直接验证日期口径（此前漏导，0/4 全错无人知）
  DISH_SHAPES, DISH_A_STRUCT, normalizeDishName, detectDishShape, detectDishMatrix,
  isTotalRow,   // R883：合计/小计行判据（C/D 与 DSI-1 共用，防「合计」被当一道菜）
  rangesOverlap,   // R883：区间重叠判定（覆盖提示用，纯函数可直测）
  DISH_C_ALIAS, canonDishCHeader, findDishCCol,   // R245 P7：形态 C 列名别名单源（守卫用）
  extractBizDate, dishRefId, saleDocId, parseDishSales,
  extractPeriod, classifyGranularity,   // R574 / #109：区间端点与粒度三值单源（守卫直接验）
  detectDupImport, DUP_MIN_SCAN, DUP_MIN_HIT, DUP_RATE,   // R271：跨平台重复导入检测（防销量翻倍）
  normalizeDate, parseDishSalesC,   // v1.7 形态 C（外卖商品销量）
  parseDishSalesD,                  // R432 形态 D（京东外卖订单导出，商品混装在一列）
  BILL_IMPORT_ENABLED,              // R259：账单导入开关（前端 utils/featureFlags.js 同源同值）
  diagnoseColumns, pickHeaderRow, DIAG_REQUIRED, DIAG_MAX_COLS,   // R286：认不出表时「缺哪几列」诊断
};
