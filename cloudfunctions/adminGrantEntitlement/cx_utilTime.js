// cloudfunctions/common/utilTime.js
// 服务端 UTC 时间工具（批次 0 §2.5）。⚠️ 禁止使用前端传入时间。
// 铁律：时间统一 Unix 毫秒 BIGINT / UTC；月份 YYYY-MM 字符串。

// 当前服务端 UTC 毫秒
function nowUtc() {
  return Date.now();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

// 月中固定锚点：用 UTC 中午 15 号，防时区/夏令时跳变（批次 0 §2.5 原意 new Date(year, month, 15, 12, 0, 0)）
function monthAnchor(year, monthIndex0) {
  return new Date(Date.UTC(year, monthIndex0, 15, 12, 0, 0));
}

// 任意 Date / 毫秒 → YYYY-MM（按**东八区**归月）
//
// 🔴 R785：修 R232 C-10 那个登记了但一直没修的缺陷。
//   改前用 `getUTCFullYear()/getUTCMonth()` 取月份 ⇒ 「北京 2027-01-01 00:01」会被归成
//   "2026-12"（那一刻 UTC 还是 12-31 16:01），即**每月 1 日 00:00–07:59 建的成本卡，
//   snapshot_month 差一个月**；跨年时更糟（显示成"去年"的快照）。
//   `tools/check_excel_date_utc.js` 头注 C-10 早就写明这件事，但当时为守「时间统一 UTC」
//   的铁律选择了保留 —— 这一轮判**业务口径优先**：snapshot_month 是给老板看的提示
//   （"该卡成本为 X 月快照"），他心里的月份就是北京时间的月份，不认 UTC。
//
// 实现：真 UTC 毫秒 +8h 后取 UTC 字段 ≡ 直接取北京时区字段（不依赖服务器本地时区，云端永远是 UTC）。
// ⚠️ 边界：本函数**只服务真 UTC 毫秒**（nowUtc() / created_at）。
//   不要把 SheetJS `cellDates:true` 造出来的 **本地** Date 喂进来 —— 那类必须用 get*（见该守卫头注）。
const CN_OFFSET_MS = 8 * 60 * 60 * 1000;
function toMonth(input) {
  const d = input == null ? new Date() : (typeof input === 'number' ? new Date(input) : input);
  const cn = new Date(d.getTime() + CN_OFFSET_MS);
  return `${cn.getUTCFullYear()}-${pad2(cn.getUTCMonth() + 1)}`;
}

module.exports = { nowUtc, toMonth, monthAnchor };
