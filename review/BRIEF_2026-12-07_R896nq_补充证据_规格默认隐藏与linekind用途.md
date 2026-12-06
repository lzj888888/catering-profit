# R896nq 补充证据（我方会诊期间独立核查，供澄清轮）

> 这两条修正主 brief 的两个"无证据/存疑"点，两家第一轮若在跑则未看到本文件，澄清轮单独发。

## A. 规格区**默认不显示**——"页面拉长"的归因要修正

- `subpkg/biz/card/edit.js:374`：`inputMode: 'novice'`（初始默认）。
- `edit.js:451`：`inputMode = patchMode ? 'novice' : (loadInputMode() || 'novice')`——从本地记忆读，没有记忆就 novice。
- `edit.wxml:451`：`spec-box` 显示条件 `cardType === '1' && (inputMode === 'pro' || showMore)`。
- `edit.js:503-504`：切模式时 `showMore: false`；`novice` 下有"展开更多"入口（`edit.wxml:431`）。

**结论**：老板在**默认（新手）模式下看不到规格区**，只有他主动切"专业模式"或点"展开更多"才会出现。若老板说"页面拉长、很乱"，可能指的不是规格而是别的区块（组件 chip 每行都有、明细行本身）。请重新判断"砍规格"对改善他体验的实际贡献——这是**对我方方案不利的事实**。

## B. `line_kind` 除规格缩放外，没有第二个活用途

- `cloudfunctions/syncCostCard/service.js:36` 注释说 line_kind 是"规格缩放与分组的唯一依据"，但我方核查：
  - `group_name` 在**前端没有任何录入/展示入口**（`subpkg/biz/card/edit.js` / `edit.wxml` 里只在"原料选择页按分类分组"的无关注释里出现，不是成本卡明细的分组 UI）；
  - `group_name` 在云端只是透传（`getCostCard/service.js:60`、`saveCostCard/index.js:243`），不参与任何计算。
- 因此 `line_kind` **实际唯一活用途 = 规格缩放**。若砍规格，它确实只剩"数据字段"，删 UI chip 不会丢任何计算能力。
- 但删除仍是**大改动面**：至少 10 个守卫含 `line_kind`、3 份引擎副本（calcBom/saveCostCard/syncCostCard）、5 份 `cx_specDerive.js` 扁平副本、`validate.js` 白名单校验。请裁"UI 拿掉、数据层保留（半砍）"是否是更稳的中间态。

## C. 请澄清轮回答（只答这三条，别重述整份）

**Q1'**：知道规格区默认隐藏后，你还建议砍规格吗？如果改判，给出"不砍但让老板不添乱"的最小方案。

**Q2'**：知道 `line_kind` 唯一活用途是规格、group_name 无前端入口后，UI 拿掉 chip + 数据层保留的"半砍"是否是你推荐的最终形态？还是连字段一起删？

**Q5'**：基于 A/B，实施次序是否要调整——比如把"露价 bug 修复 + 标准配方卡导出"提到砍规格之前（纯增量、低风险）？
