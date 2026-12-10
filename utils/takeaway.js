// utils/takeaway.js —— 外卖段**仅剩的一个**对客文案模板函数（纯函数，可单测）
//
// 🔴 R897：本文件原本 459 行、19 个函数（模式推断 / 快照还原 / 分项小计 / 订单数 / 单均 /
//   智能粘贴解析 / 补贴带出 / 到手账反算 / 分平台佣金小计 / 结算汇总）。
//   R896nzz 把「外卖录入」从**分项（商品总价 + 打包费 + 补贴 + 订单数 + 粘贴 + 配平）**
//   整体收敛成**每平台一个「本月到手」净额框**之后，那 19 个函数全部没有任何调用方：
//     · 生产面（subpkg/ miniprogram/ utils/ cloudfunctions/）零引用；
//     · 门禁面只有 `check_takeaway_net` 的 N3b 在反向断言它们**不得复活**；
//     · `subpkg/biz/month/result.js::buildSettle` 净额口径下**不再做到手账反算**
//       （收入本身就是到手额，再扣一次佣金＝同一笔费用扣两遍）。
//   ⇒ 函数体物理删除，不留空壳。**留着的只有 filledLabel**（真机还在用）。
//
// ⚠️ 想恢复分项模式前先读这两条，别以为是"删错了"：
//   ① 一并删掉的是 `check_money_precision` 里本文件的 3 条 `* 100` 登记
//      （对账差额 / 打包费合计 / 到手率）—— 那三处都在被删的函数体里，不是漏登记；
//   ② `TERMS.ledger.takeawayMode` 下 fast/detail/track/gross/paste/配平/orders/perOrder
//      等键同样已成历史遗留（见 terms.js 该节注释）。
//
// 🔴 本注释**故意不写那 18 个已删函数的名字**：`tools/check_takeaway_net.js` 的 N3b
//   是对**全文**做符号扫描（不区分注释与代码）—— 注释里提一次就算"复活"，这是有意的严格：
//   留着名字的注释本身就在暗示"这个能力还在这里"。要查删了什么，看 git 历史或
//   `review/R897_外卖段梳理与未完成清单.md`。

/**
 * 「已填 N / M 个平台」串。
 * ⚠️ M ≤ 1 时返回 '' —— 真机实测：外卖组只填了 1 个平台时，
 *   显示「已填 1 / 1 个平台」纯属噪音；这句话只在**多平台**场景才有信息量。
 * @param {string} tpl i18n 模板（含 {n} / {m}）
 * @param {number} filled 已填平台数
 * @param {number} total 平台行总数
 */
function filledLabel(tpl, filled, total) {
  if (!(Number(total) > 1)) return '';
  return String(tpl || '').replace('{n}', String(filled)).replace('{m}', String(total));
}

module.exports = {
  filledLabel,
};
