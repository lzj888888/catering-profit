// cloudfunctions/importSalesBill/validate.js —— 入参校验（纯函数）
// 入参 { fileID, platform?, confirm? }（shop_id 由 api.call 注入 event.shop_id）。
const { ERROR_CODES } = require('./common');

function validateInput(event) {
  const err = (m) => ({ error: ERROR_CODES.INVALID_PARAM, msg: m });
  if (!event || typeof event !== 'object') return err('event 必须是对象');
  const src = event.input || event;

  // 🔴 R885：粘贴导入（action='paste_import'）没有 fileID —— 矩阵由前端直接传来，
  //   云函数跳过下载文件那段、复用现有解析器与落库逻辑。其余路径 fileID 仍必填。
  // 🔴 R983：新增 fileBase64 通道 —— 环境未开通云存储桶时 wx.cloud.uploadFile 必报
  //   STORAGE_BUCKET_NOT_FOUND（btest 实测），小程序端可直接把文件读成 base64 随调用传来；
  //   与 fileID 二选一，旧版/大文件仍走 fileID。
  const isPaste = src.action === 'paste_import';
  const b64 = typeof src.fileBase64 === 'string' ? src.fileBase64 : '';
  const isB64 = !!b64;
  if (isB64 && b64.length > 1800000) return err('文件太大（超过约 1.3MB），请导出小一点或另存为 CSV 再试');
  if (!isPaste && !isB64 && (typeof src.fileID !== 'string' || !src.fileID)) return err('fileID 必须是非空字符串');

  // platform 可选：不传则云函数按表头自动检测；传了必须是平台枚举。
  // 🔴 v1.7 §10-2：形态 C 的 platform 必须由调用方显式传入（不许按文件名猜）；此处放宽以放行 eleme/other。
  // 🔴 R245：与 service.js::SALES_SCHEMA.platform.enum 同一平台面（多了 jd_order/jd_sku）。
  // 🔴 R883（李老师定调「统一按堂食、让老板确认」）：**加入 `pos`** —— 4 列简化表的表头与外卖出
  //   形态 C 同构，此前 picker 没有堂食选项 ⇒ 这类表永远进不了四象限（主路径阻断）。
  //   现在老板可在 picker 里选「堂食（本店收银）」→ platform='pos' → 进堂食四象限。
  const PLATFORMS = ['pos', 'taobao', 'meituan', 'jd_order', 'jd_sku', 'eleme', 'other'];
  const platform = PLATFORMS.indexOf(src.platform) >= 0 ? src.platform : '';

  const confirm = src.confirm === true;

  // 🔴 R984：时间三态 —— 表里既没有日期列、表头也没有统计时段时，允许老板在预览里手选起止日期。
  //   只收 YYYY-MM-DD，起点不得晚于终点；不传（空）表示不启用，旧客户端完全兼容。
  const manualFrom = typeof src.manualFrom === 'string' ? src.manualFrom.trim() : '';
  const manualTo = typeof src.manualTo === 'string' ? src.manualTo.trim() : '';
  if (manualFrom || manualTo) {
    const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (!isDay(manualFrom) || !isDay(manualTo)) return err('统计时段格式应为 YYYY-MM-DD 起止两天');
    if (manualFrom > manualTo) return err('统计时段的开始日期不能晚于结束日期');
  }

  return {
    error: null,
    fileID: src.fileID || '',
    fileBase64: isB64 ? b64 : '',
    platform,
    confirm,
    isPaste,
    matrix: isPaste ? src.matrix : null,
    manualFrom,
    manualTo,
    input: { client_request_id: src.client_request_id || '' },
  };
}

module.exports = { validateInput, ERROR_CODES };
