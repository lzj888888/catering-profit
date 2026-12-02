// cloudfunctions/getLedger/changes.js —— 本月变更记录组装（纯函数 · R845）
//
// 为什么需要它：老板/会计事后要问「这个月结账之后改过没有、改了什么、为什么改」。
//   光有结果（当前账面）答不出来 —— 这正是「留痕」要解决的问题。
//
// 为什么用 audit_log 而不是新建快照集合：
//   ① audit_log 本来就**只增不改**（铁律 8），且有 shop_id / created_at 索引；
//   ② `common/audit.js::writeAudit` 早就支持 before_data —— 之前只是调用方没传；
//   ③ 为「对账」单独建一张按月快照表属过度设计（老板多数是个人算账，不是多人审计）。
//   ⇒ 把已有的能力填上，比新造一层更省、更不容易走样。
//
// ⚠️ 只认四类动作：其它 audit（登录、管理端、配额）与月度账无关，
//   混进来会让老板在一堆技术噪音里找不到「营销费什么时候改的」。

// R845：ASSET_CHANGED 是 saveAsset 专为留痕写的独立一条（幂等那条只回 asset_id，看不出改了什么）
const CHANGE_ACTIONS = ['SAVE_LEDGER', 'ASSET_CHANGED', 'SAVE_ASSET', 'ARCHIVE_MONTH', 'UNARCHIVE_MONTH'];

/**
 * @param {Array} rows audit_log 行（已按 created_at desc 取回）
 * @param {string} month YYYY-MM
 * @returns {Array<{action,at,remark,before,after}>} 最多 30 条
 */
function monthOf(r) {
  const a = (r && r.after_data) || {};
  const b = (r && r.before_data) || {};
  return String(a.month || a.start_month || b.month || b.start_month || '');
}

function buildChanges(rows, month) {
  const m = String(month || '');
  return (rows || [])
    .filter((r) => r && CHANGE_ACTIONS.indexOf(String(r.action)) >= 0)
    // 归属月份：账本与归档写 `month`，资产写 `start_month`（资产的正常归属就是起摊月）。
    // 🔴 取不到月份就**丢弃**，绝不能兜底成「当前月」—— 探针实测过这个坑：
    //   资产记录没有 month 字段时，兜底会让它在**每一个月**的变更记录里都出现，
    //   老板翻 9 月看到 11 月的改动，直接毁掉留痕的可信度。宁可漏一条，不可乱归。
    .filter((r) => monthOf(r) === m)
    .slice(0, 30)
    .map((r) => ({
      action: String(r.action),
      at: Number(r.created_at) || 0,
      remark: String(r.remark || ''),
      // 只回摘要：前端要的是「改前改后几个关键数」，不是整份明细
      before: r.before_data || null,
      after: r.after_data || null,
    }));
}

module.exports = { buildChanges, monthOf, CHANGE_ACTIONS };
