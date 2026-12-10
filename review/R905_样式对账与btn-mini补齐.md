# R905 · M1 样式对账：补 `.btn-mini`、清 8 个僵尸类、把对账做成守卫

> 起因：R900~R904 连着 5 轮改 M1 布局。改完我做了一次**机械对账**（wxml 引用的 class vs wxss
> 定义的类），当场抓到两类问题 —— 而这两类，**现有 375 个套件一个都抓不到**。

## 一、抓到的两类问题

### ① `.btn-mini`（「沿用上月」按钮）全仓从未定义过样式

`git log -S "btn-mini" -- "*.wxss"` **零记录** —— 不是被误删，是从一开始就没写过。
所以它一直渲染成**微信默认的灰底按钮**（全宽、浅灰底、黑字、5px 圆角），
和本页「米白底 + 墨蓝字 + 2rpx 描边」完全不是一套。

按 `.btn ghost` + `.btn-small` 的口径补齐，**不新造视觉语言**：

```css
.btn-mini { display:flex; align-items:center; justify-content:center;
  width:100%; min-height:88rpx; margin:0;
  padding:0 24rpx; font-size:28rpx; font-weight:600;
  color:#1e3a5f; background:#FFFDF8; border:2rpx solid #1e3a5f; border-radius:12rpx; }
```

⚠️ 这是个**可见变化**：李老师用了几个月的灰按钮会变成墨蓝描边按钮。方向上更一致，
但**必须真机确认**（新码已出）。

### ② 单行化留下 8 个僵尸类

| 类 | 何时变成僵尸 |
|---|---|
| `.sub-line1` / `.sub-line2` / `.sub-line2 .val-input` | R900 费用行改单行 |
| `.dine-line1` / `.dine-line2` / `.dine-line2 .val-input` / `.dine-note` | R901 渠道/平台行改单行 |
| `.exp-note` / `.exp-note.promo` / `.promo-path` | R900 行内注释搬进组头 |
| `.primary-btn`（`.paste-ops .primary-btn`） | 粘贴面板改版后无人引用 |

全部删除，并在原处留注释说明「删了什么、为什么现在没人用」。
危险点已逐个核对：`.sub-amt` / `.dine-row .dine-amt` / `.dine-amt`（34rpx 基准字号）都**保留**，
金额框的 padding/border/右对齐由它们自己带，不依赖已删的后代选择器。

### ③ 顺手补一处小缺口

`.field .lbl`（「直接消耗」那行的标签）全仓没定义 ⇒ 吃默认 16px/#000。
`app.wxss` 已为 `.cell .lbl` / `.cell-inline .lbl` 定过 `#5F564C`，本页补齐同一档。

## 二、把对账做成守卫（G14，2 条）

`tools/selftest_batch8b.js` 新增：

| 编号 | 判据 |
|---|---|
| G14-① | 页面引用的 class 必须有样式来源（本页 wxss **或** app.wxss） |
| G14-② | 本页 wxss 不许有没人引用的僵尸类 |

**白名单只有 2 个，且是故意的**：
- `copy-bar` —— 纯容器，子元素（`.btn.ghost.btn-small` / `.muted`）各自带样式；
- `subop-btn` —— 「+ 添加细项 / - 删除细项」的语义钩子，布局由 `.group-ops-inline .btn-small` 给。

**提取规则踩过两个坑，都写进注释了**：
1. `{{dineMode === 'detail'}}` 里的 `'detail'` 是**比较值**，不是类名
   ⇒ 只从三元的 `?` **之后**取字符串字面量（第一版把它当类名，报了 2 个假"没样式"）。
2. 注释里出现 `.foo` 不算定义 ⇒ 先剥 `/* */` 再取选择器。

**变异验证（两条都有牙）**：
- 删掉 `.btn-mini` 定义 ⇒ G14-① 报 `无样式: btn-mini` ✅
- 塞一个 `.zzz-dead` ⇒ G14-② 报 `僵尸: zzz-dead` ✅
- 恢复后 189/189 全过。

## 三、为什么这件事值得单独一轮

改布局的轮次最容易留下「看不见的残渣」：写新样式时旧的没删、引用新类时忘记定义。
前者不会报错（只是死码，误导下一个改的人）；后者**会让元素裸奔**（`.btn-mini` 就是活例）。
现有门禁覆盖文案/结构/触控/字号/编码/轮次，**唯独不管"类与样式对不对得上"** —— 这条补上了。

## 四、没有改的（如实登记）

- `.copy-bar` 容器无样式：子元素自带样式，视觉上可接受；**没有截图依据前不擅自加 padding**。
- 真机仍未验：新加的 `.btn-mini` 视觉、`.field .lbl` 颜色变化都属"看得见"的改动，
  需要李老师扫新码确认。自动化通道本轮仍是退化的（`reLaunch` 不生效）。
