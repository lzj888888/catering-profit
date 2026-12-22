// cloudfunctions/common/csvGuard.js —— CSV 公式注入防护单源（2026-12-22 审计 P1 #5）
//
// 背景：CSV 是纯文本，Excel/WPS 打开时会把 `=...` 当公式执行（`=HYPERLINK` 甚至能外联）。
//   后台导出（adminExport）此前没有防护，plan_name 等后台配置若含 `=`，打开即执行。
//   ⚠️ 口径与 exportData/index.js::csvGuardCell 逐字一致（本轮不改 exportData，后续可复用本单源）。
//
// ⚠️ `-` 要区别对待：`-19` 是数字（正常菜名/负毛利），加前缀会变成文本；
//    只有 `-1+1` 这种"负号后面还带运算"才是公式。判据用"整体是不是纯数字"。
// ⚠️ 制表符/回车开头也是 OWASP 列的注入向量（会把内容挤到下一格）。
// ⚠️ 真数字原样写（不经文本通道）。
function csvGuardCell(v) {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v);
  if (!s) return s;
  const c = s.charAt(0);
  if (c === '=' || c === '+' || c === '@' || c === '\t' || c === '\r') return "'" + s;
  if (c === '-' && !/^-\d+(\.\d+)?$/.test(s)) return "'" + s;
  return s;
}

module.exports = { csvGuardCell };
