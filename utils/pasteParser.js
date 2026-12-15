// utils/pasteParser.js —— R885：粘贴文本 → 二维矩阵 + 6 类校验（纯逻辑，前端单源）
//
// 为什么有这个文件（李老师定调「AI转标准文本→主动粘贴」）：
//   微信小程序只能从**微信会话**取文件，不能读本地磁盘。与其把 Excel 从电脑搬进微信，
//   不如让 AI 把表转成标准文本、老板复制粘贴——4 步 vs 搬文件的 7 步跨 3 界面。
//
// 设计边界（R885/R885b 三家确认）：
//   ① **纯前端**：不新增后端、不做服务器中转（豆包纠正）。
//   ② **用户主动触发**：绝不自动读剪贴板；页面只提供「解析粘贴内容」按钮（合规）。
//   ③ **只吃纯文本**：前端没有 xlsx 库，不支持 Excel 富文本粘贴（功夫核验）。
//   ④ 复用仓内已有单源：噪声行/合计行/日期归一都调用现成模块，不内联第二份。
//
// 6 类校验（R885b 豆包4类+功夫2项合并）：
//   1 表头/合计/空行  → isNoiseLine + isTotalRow
//   2 日期合法性      → normDate（无法识别标红）
//   3 必填字段        → 菜名空 / 销量销售额非数字 → 该行不进数据
//   4 列语义错位      → 按表头关键词定位列，不只按列序
//   5 千分位/全角     → cleanCell 强制清洗，异常红标
//   6 跨天断档/重复表头 → 预览提示（由调用方显示"识别到 X 天"）
//
// ⚠️ 本文件**不得** require 云函数目录（小程序包打不进 wx-server-sdk 侧代码）。
//    日期/合计判据若需与云端同源，用纯函数副本并在守卫里对拍（见 check_paste_parser.js）。

const { isNoiseLine } = require('./dishImport.js');

// 合计行判据（与 cloudfunctions/importSalesBill/dsi1.js::isTotalRow 同口径；
//   小程序包不能 require 云函数目录，故此处一份纯函数副本，守卫对拍两边一致）。
const TOTAL_ROW_WORDS = ['合计', '小计', '总计', '总额'];
function isTotalRow(name) {
  const n = (name == null ? '' : String(name)).trim();
  if (!n) return false;
  if (TOTAL_ROW_WORDS.indexOf(n) >= 0) return true;
  return /^(合计|小计|总计|总额)\s*[（(].*[）)]$/.test(n);
}

// 单元格清洗：去千分位（半角/全角逗号）、去首尾空格、全角数字→半角
function cleanCell(cell) {
  let s = cell == null ? '' : String(cell);
  s = s.replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); // 全角数字
  s = s.replace(/[,，]/g, '');   // 千分位（R696：制表符场景下逗号留在格内，这里统一清掉）
  return s.trim();
}

// 文本 → 二维矩阵
// 优先制表符（Excel 复制出来的就是列分隔），否则按连续空格（≥2）切。
// ⚠️ 不能用单个空格切：菜名里有空格（「宫保鸡丁 小份」）会被切碎。
function parsePastedText(text) {
  const src = String(text == null ? '' : text).replace(/\r/g, '');
  const lines = src.split('\n');
  const matrix = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = line.indexOf('\t') >= 0
      ? line.split('\t').map(cleanCell)
      : line.split(/\s{2,}/).map(cleanCell).filter((s) => s.length);
    if (cells.length) matrix.push(cells);
  }
  return matrix;
}

// 列语义关键词（R885b 类4：4列模板销量/销售额调换，同列数识别不出 ⇒ 按表头关键词定位）
const COL_HINTS = {
  date: ['日期', '营业日期', '时间'],
  name: ['商品名称', '菜品名称', '商品名', '菜名', '品项名称', 'sku名称'],
  qty: ['销量', '销售数量', '数量', '份数', 'sku数量'],
  amount: ['销售额', '商品销售额', '实收金额', '金额', '收入'],
};
// 按表头行找列索引；找不到返回 -1（调用方决定是否退回按列序）
function detectColumnsByHeader(headerRow) {
  const out = { date: -1, name: -1, qty: -1, amount: -1 };
  (headerRow || []).forEach((c, i) => {
    const s = String(c || '').trim();
    for (const key of Object.keys(COL_HINTS)) {
      if (out[key] < 0 && COL_HINTS[key].some((h) => s.indexOf(h) >= 0)) out[key] = i;
    }
  });
  return out;
}

// 日期归一（与 dsi1.js::normDate 同口径的纯函数副本；无法识别返回 ''）
function normDate(cell) {
  const s = String(cell == null ? '' : cell).trim();
  if (!s) return '';
  // 🔴 R926o（前后端对拍）：区间日期（~ 至 到 等）**原样返回**——交 validateRows 判"日期无法识别"，
  //   绝不截成开头那一天（云端 importSalesBill/service.js::isDateRangeLike 同款防截取）。
  //   原实现会把 `2026-06-12~2026-07-15` 静默变成 `2026-06-12` ⇒ 老板以为只导了一天。
  if (/[~～至到—–]/.test(s)) return s;
  // 支持 YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD / YYYY-M-D
  //   🔴 R926o：补点号分隔（云端 service.js:884 用 `[/.\-]`）——Excel 中文环境常见 2026.09.10，
  //   前端原不认 ⇒ 报错跳过，但云端能导 ⇒ 又一次"半截同源"。
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  // 🔴 R926n：补**紧凑 8 位** `20260910` —— 美团《商品销量》表的真实默认格式。
  //   云端 importSalesBill/service.js:855-888（R245 P8）早已支持，但前端粘贴预览不认 ⇒
  //   真实美团表贴进来 10 行全被判"日期无法识别"，老板根本走不到"确认导入"（云端本来能导）。
  //   ⚠️ 必须与云端同源：后跟非数字或直接结束 ⇒ 7 位/9 位不认（防 202609101 被截断成 20260910）。
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})(?:\D|$)/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  return '';
}

// 数字解析（千分位已由 cleanCell 清掉；这里只判是否为有限数）
function toNum(cell) {
  const s = String(cell == null ? '' : cell).trim();
  if (!s) return null;
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// 6 类校验 → { valid: [], errors: [{row, reason}], stats: { days, rows, skipped } }
// schema: { hasDate: true/false, nameIdx, qtyIdx, amountIdx, dateIdx }（由 detectColumnsByHeader 或默认列序给出）
function validateRows(matrix, schema) {
  const cfg = schema || {};
  const nameIdx = cfg.nameIdx != null ? cfg.nameIdx : 0;
  const qtyIdx = cfg.qtyIdx != null ? cfg.qtyIdx : 1;
  const amountIdx = cfg.amountIdx != null ? cfg.amountIdx : 2;
  const dateIdx = cfg.dateIdx != null ? cfg.dateIdx : -1;
  const valid = [], errors = [];
    // 🔴 R926p：0销售额行（赠品/口味询问类SKU）计数，给预览提示，不剔除。
    let zeroAmount = 0;
  const dates = new Set();
  let skipped = 0;

  (matrix || []).forEach((cells, i) => {
    const row = i + 1;
    const name = String(cells[nameIdx] == null ? '' : cells[nameIdx]).trim();
    // 类1：表头/合计/空行
    // ⚠️ `isNoiseLine` 只认「合计/序号/菜品名称」这类首列词，认不出「日期/商品名称/销量/销售额」
    //    这种标准表头 ⇒ 表头会被当成数据行报「销量不是数字」。这里补一条：
    //    整行所有格都能在列语义关键词里找到 ⇒ 判为表头（R885 实测表头误报）。
    const isHeaderRow = (cells || []).length > 0 && (cells || []).every((c) => {
      const s = String(c == null ? '' : c).trim();
      return Object.keys(COL_HINTS).some((k) => COL_HINTS[k].some((h) => s.indexOf(h) >= 0));
    });
    if (isHeaderRow || isNoiseLine(cells.join('\t')) || isTotalRow(name) || !name) { skipped++; return; }
    const qty = toNum(cells[qtyIdx]);
    const amount = toNum(cells[amountIdx]);
    // 类3+5：必填字段 / 非数字
    if (qty == null || amount == null) {
      errors.push({ row, reason: '销量或销售额不是数字（请检查千分位/货币符号）' });
      return;
    }
    // 类2：日期合法性
    let date = '';
    if (dateIdx >= 0) {
      date = normDate(cells[dateIdx]);
      if (!date) { errors.push({ row, reason: '日期无法识别（要 2026-09-07 这种）' }); return; }
      dates.add(date);
    }
    // 🔴 R298 十进制安全：不能直接 Math.round(amount*100)（IEEE754 会让 8.165 → 816 少 1 分），
    //    必须先 toFixed(10) 消浮点噪声，与云端 yuanToFen 同式。
    // 🔴 R926p：0销售额行照常收下（赠品/询问类SKU确实卖了份数），只统计给预览提示。
    const amt = Math.round(Number((amount * 100).toFixed(10)));
    if (amt === 0 && (Number(qty) || 0) > 0) zeroAmount++;
    valid.push({ date, name, qty, amountFen: amt });
  });

  return {
    valid,
    errors,
    stats: { days: dates.size, rows: valid.length, skipped, errors: errors.length, zeroAmount },
  };
}

module.exports = {
  parsePastedText, cleanCell, detectColumnsByHeader, normDate, toNum, validateRows, isTotalRow,
};
