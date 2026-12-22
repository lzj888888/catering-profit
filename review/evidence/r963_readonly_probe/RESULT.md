# 成本卡只读态 · 行为探针结果（2026-12-22）

运行：`node review/evidence/r963_readonly_probe/probe.js` → **15 通过 / 0 失败**。

方法：不连真云、不改生产数据；用 Node 桩（`Page/wx/getApp` + 替换 `utils/api.js.call`）加载**真页面 JS**，喂 25 张卡 + `expire_at` 超 14 天的场景；判定层直接调用生产 `cloudfunctions/common/cardAccess.js`。

## 覆盖
- 判定层：到期15天+25张 ⇒ 只读 c21–c25（5 张）；前20可编辑；宽限内/续费/删到20张均不只读。
- 列表页：25 张加载正确、第21张 `read_only=true`、生成「数据截至 X 月 X 日」、顶部只读横幅、wxml 真渲染三处绑定。
- 编辑页：`readOnly=true` 时 `addLine` / `reverseCalc` / `onName` 均不改数据，统一弹 `TERMS.card.readonlyEditBlock`；保存键 `disabled="{{saving || readOnly}}"`，顶部读横幅已绑。
- 版本页：读到 `readOnly=true`，`onRestore` 被拦并弹术语提示。

## 限制
- 未做真机渲染验证（模拟器截图通道给旧帧）；页面文案/绑定由源码 + 桩数据双重确认。
- 未连生产库修改 `expire_at`；真实触发仍需按前述步骤在云开发控制台模拟。
