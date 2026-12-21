# R958 M3 按钮/布局走查（2026-12-22 早）

## 通道情况（如实记录）
- 模拟器自动化：`cli auto` 成功（AppID wx33…，dev 测试号），但沿 R188 姿势 `wx.evaluate(wx.reLaunch)` 时连续
  `timeout waiting for automator response`，偶发到位后 `mp.screenshot()` 仍给**旧帧**（5 张截图全部是首页画面）。
  ⇒ 本轮**没有可用的真机/模拟器画面证据**；以下结论全部来自真实源码 + 真实 wxss（带 file:line），
  视觉证据待 0.1.21 上体验版后人工确认。

## 真缺陷（已修）
### 1. M3 28 处「小描边/主色按钮」落回微信默认灰按钮
- 根因：`class="btn-small ghost"`（不带 `.btn` 基类），而 `.ghost/.primary` 只写在 `.btn.ghost/.btn.primary` 下
  ⇒ 这些按钮不命中任何背景/文字/边框样式。同功能的 `class="btn ghost btn-small"` 却是墨蓝描边 ⇒ 同功能两种长相。
- 命中面：card/index（查看版本/同步）、card/version、material/index（影响面）、material/batch（复制模板/导出模板/全选/取消全选/返回）、
  card/edit（添加行/原料档案/粘贴解析/套用等，注：部分带 `.btn`）、dishreview（账单清除等）、month/input 等共 28 处 `btn-small ghost`。
- 修法（`app.wxss`）：`.btn-small` 自带完整形态（flex/88rpx/主色渐变白字/阴影），`.btn-small.ghost` 单列描边，
  `.btn-small[disabled]` 沿用 R705 禁用色（浅底中灰字，防深底灰字看不清）。
- 守卫：`tools/check_m3_style_b.js` 增 D 组 5 条（18→23），`check_theme_color` 仍 16/0。

## 优化建议（未改，待拍板）
2. **编辑页双主 CTA**：`card/edit.wxml:585` 页内主保存 + `:607` 吸底条「保存」在完整模式同屏都是蓝色实心主按钮；滚到底两按钮相邻。
   建议统一为吸底条一个入口（或页内改描边/仅 lean 保留）。
3. **旧价卡的「同步」不够醒目**：`card/index.wxml:147` 在 price_stale/combo_stale 时仍是 ghost 等权；建议 stale 时给主色强调。
4. **原料库顶栏三控件偏挤**：`material/index.wxml:3-9` 搜索框 + 两个 200rpx 主/次按钮；750rpx 下搜索框仅 ~270rpx；
   建议「批量录入」改窄按钮或仿卡列表下沉到 meta-row 文字链。
5. **危险操作无统一 danger 样式**：删除/清除类按钮现用 inline 红（7 处）或零散颜色；建议 `.btn.danger/.btn-small.danger` 单源。
6. **只读卡的 ops 行**：只剩「查看版本」时 `flex:1` 会把它拉成 2/3 行宽（material 虚拟原料已有 `ops-spacer` 先例可复用）。
7. **内联样式清理**：10 处 `style="min-height:88rpx;"` 叠在已是 88rpx 的 `.btn-small/.btn` 上，可删（无行为变化）。
