// utils/dishReviewPreview.js —— 导入预览摘要单源（R980）
//
// 背景（P0-1 审计修复）：`importSalesBill` 预览出参随表形态分叉：
//   · A/B（paste_import 归一后的 4 列）：`{totals:{rows}, periodFrom, periodTo, granularity}`；
//   · C/G（直接选 Excel/CSV 原文件走 handleFormCImport）：`{groups:[{bizDate,rows:[]}], totals:{qty,amountFen}}`，
//     **没有** `totals.rows` / `periodFrom` / `periodTo` / `granularity`。
//   前端此前只读 A/B 字段 ⇒ 选文件主通道预览恒印「共 0 行 / 确认导入 0 行」，且 R977 的
//   「只有 N 天」提醒永不触发。这里把兼容计算收成单源，页面与门禁共用，并可用生产解析器实跑验证。
function summarizePreview(p, localChecked) {
  const groups = Array.isArray(p && p.groups) ? p.groups : [];
  const groupRows = groups.reduce((n, g) => n + ((g && g.rows && g.rows.length) || 0), 0);
  const rowsN = Number(p && p.totals && p.totals.rows)
    || ((p && p.rows) || []).length
    || groupRows
    || (localChecked && localChecked.valid && localChecked.valid.length)
    || 0;
  const gDates = groups.map((g) => g && g.bizDate).filter((x) => !!x).sort();
  const from = (p && (p.periodFrom || p.bizDate)) || gDates[0] || '';
  const to = (p && (p.periodTo || p.bizDate)) || gDates[gDates.length - 1] || '';
  let days = Number(p && p.granularity && p.granularity.days) || 0;
  if (!days && localChecked && localChecked.stats) days = Number(localChecked.stats.days) || 0;
  if (!days && gDates.length) days = new Set(gDates).size;
  if (!days && from && to && from === to) days = 1;
  return { rowsN, from, to, days };
}

module.exports = { summarizePreview };
