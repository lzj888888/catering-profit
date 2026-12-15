
## [2026-12-15 09:58] R926g 已落 · 证据：真机 4 图解密→读图定位 + 模拟器截图 qt_dedup3.png / node verify_all.js → 365/365；commit 待填

**已完成**：① 速查表逐行重复建议删除（`qt-action` 从 wxml 移除，数据层 `action` 保留供导出；顶部只留一行 `qtActionWhere` 指路）——模拟器截图确认 13 行只剩六列数字；② 底部「导入新销量表」没反应修好——真因=按钮在页底、展开区在页顶，加 `#menuImportAnchor` + `wx.pageScrollTo`，实测 `menuImportOpen false→true`；③ 守卫 +3（6-㉔~㉖），`check_dishreview_engine` 132；顺带修两处判据脆化（`check_m3_entry_naming` 的 A-④c 锚 class 串→锚条件串且剥注释）。
**未完成**：M1 结果页红字「这个月堂食卖了 13 道菜，2 道在亏本」**未改**——定位结论：放那里没问题，取数走 `getDishReview`（与 M3 同源）但口径由 `utils/lossSummary.js` 单源 + `check_loss_summary.js` 守住，M3 页面层改动不会牵扯；无改动必要。真机手感仍需李老师扫码确认（本轮只到模拟器）。
**下一步**：李老师扫新码验两处——速查表不再刷屏重复话、底部「导入新销量表」点了能滚到导入区；若无问题即可收口本轮。
