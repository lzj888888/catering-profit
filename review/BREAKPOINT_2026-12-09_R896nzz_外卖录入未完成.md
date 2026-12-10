# R896nzz 断点记录：外卖录入改「只填实收」（进行中）

> 更新时间：2026-12-09 23:15
> 状态：**js 侧核心已删完，页面可加载（75 方法），门禁待跑。未提交。**
> 定稿见 `review/PLAN_2026-12-09_R896nzy_外卖录入最终改法_定稿会诊.md`

## 一、定稿结论（三家确认）

1. 外卖收入 = **实收净额**（必填，一个数）
2. 营业额（毛额）选填，差额叫「营业额与实收差额」
3. 删 gross 三框、删智能粘贴、删订单数
4. 删 4 个费用项（外卖平台佣金/配送服务费/外卖活动补贴/外卖配送补贴）
5. 加「包装耗材」到运营费用（不改毛利公式）
6. 平台行固定 4 个，分平台提示（美团抄预计收入、京东抄结算金额并提示跨月）

## 二、已完成（工作树，未提交）

### terms（前端 + specs 已同步）
- operation 加「包装耗材」；marketing 删 4 项（9→5）
- `ledger.cancel` 新增
- `takeawayMode.platformHints` 4 条
- ⚠️ 注释必须在 `category:` 之前（解析正则不跨注释）

### 云函数种子
- `initDb/collections.js`：加 `exp_op_packaging`，marketing 删 4 项
- 各类数量：operation 8 / labor 5 / marketing 5 / other 2（与前端一致）

### input.wxml
- 删 gross 分支、模式选择器、粘贴弹层、订单数输入框、订单合计/单均显示
- 加 `tw-plat-hint`
- 残留：0 处 gross 引用

### input.js（**重做过一次**，第一次用 find 区间踩坑）
- `mk()`：takeaway 铺全平台
- `decorateRows()`：takeaway 行挂 hint
- 删 6 个方法：onPickTakeoutTrack / onTwDetail / openPaste / onPasteText / closePaste / onPasteExtract
- 删 4 块：onRecYuan+runReconcile / syncSubsidyCarry / syncTakeoutSelfCheck / buildMkByPlat 等 4 个
- 删 6 个模式记忆方法：takeoutModeKey / saveTakeoutMode / loadTakeoutMode / takeoutTrackKey / saveTakeoutTrack / loadTakeoutTrack
- 删 pickTakeoutMode / buildTakeoutDetail / onPickTakeoutMode
- 清 state（takeoutMode/takeoutTrack/takeoutDetailRows/twPaste*/twRec*/twMk*/twSelfCheck）
- 清 draft 存取、load 段 restoreDetail/takeoutTrack 推断、checkAmounts 的 twd、buildItems 的 gross 分支
- 简化 syncTakeoutSum / syncTakeoutFold（只 rows 口径）
- 页面可加载：**75 个方法**，语法通过

## 三、未完成

| # | 任务 | 说明 |
|---|---|---|
| 1 | **`result.js::buildSettle` 的结算卡片** | 删了费用项后 `fenOf` 返回 0 → 会显示「佣金 0 元」。要改成只显示「到手金额」，不显示佣金/配送/补贴拆分 |
| 2 | 删 `TERMS.semantic.expenseMktSubsidy` 锚点 | **暂不能删**——result.js:752 还在用（改完 1 才能删） |
| 3 | state 残留 `takeoutQtyTotal`/`takeoutPerOrder` | 无害（wxml 已不引用），可保留或清 |
| 4 | **守卫 `selftest_r85.js`**（48 处引用，测 gross 分项） | 要整文件重写 |
| 5 | 守卫 `check_takeaway_paste_cases.js` / `paste_cases.js` | 整文件删 |
| 6 | `utils/takeaway.js` 废弃函数 | 12 个，含 extractPaste 等 |
| 7 | CSS `.tw-plat-hint` | 没加样式 |
| 8 | 门禁跑绿 + 提交 | — |

## 四、踩坑记录（重要，别再踩）

**坑 1：`s.find()` 找区间会匹配到 data 里的同名注释**
- 第一次重做时，`j = s.find('// round109：外卖折叠态摘要')` 匹配到了 data 里的注释（在前面），导致 `s[:i]+new+s[j:]` 把整个方法区复制了一份（117 个方法定义、大量重复）
- **教训**：找区间必须用 `s.find(x, a+1)` 限定起点，或者用完整唯一字符串 `replace`

**坑 2：注释不能夹在 `label` 和 `items` 之间**
- `check_expense_item_seed` 的正则 `\s*` 不跨注释，会让整类解析失败
- **教训**：注释放 `category:` 之前

**坑 3：删方法时 `twG` 变量被连带删掉**
- load 段的 `const twG = ...` 删了，但后面的 takeoutTrack 推断还在引用
- **教训**：删块要连带检查后续引用

## 五、下一步第一件事

**改 `result.js::buildSettle`**：删了 4 个费用项后，结算卡片不能再算「佣金/配送费/补贴」，只显示「本月到手」。
