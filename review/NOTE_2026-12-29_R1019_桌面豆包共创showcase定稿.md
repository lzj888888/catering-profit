# R1019 · 桌面豆包共创「能算什么」showcase 整套页面定稿

> 李老师 2026-12-29 22:29 指令：用**桌面豆包**（不是直连 API）把实拍图与想法发过去，让它设计整套页面，来回修改直到双方满意。直连桥当日 403 `AccountOverdueError`（账户欠费）不可用，全程走 `win-desktop-control` 配方 16/R218/R223/R244 驱动桌面豆包。

## 四轮往返记录

| 轮 | 我方投喂 | 豆包产出 | 我方裁定 |
|---|---|---|---|
| R1 | 合成实拍图 + 整套页面设计 brief（硬约束：不换色系、不改文案原意、≥28rpx、≥88rpx、375pt、要 PPT 提案感） | 《能算什么 showcase 页·视觉重构方案 v1.0》13,341 字文档产物；概念「一本账·六页纸」、页码 01–06、眉标+短金线+标题+页码四件套、金句锚点、5 卡方印 | 方向采纳，但抓出 5 处硬伤 |
| R2 | 5 条精确纠偏：① 逐字保原文（它把第二段缩写了）② 删全部低透明度文字色（对比度门禁 ≥4.5:1）③ 去页码与翻页隐喻 ④ 装饰收敛到 3 锚点、去水印/大引号/荧光笔/反色卡/三格标签 ⑤ 收窄到只改「信+适合谁」两块 | v2.0 对话内方案；回问 2 个确认点：眉标四字保留否、5 卡是否可点 | 定「眉标保留、5 卡不可点纯展示」；按 v2 落地真机代码 |
| R3 | v2 两张真机实拍 + 2 个确认点答复；主动指出眉标短横线像「一」字 | 只给 1 处精确改动表：`.sc-eyebrow::before` 从 `width:32rpx;height:2rpx;margin-right:12rpx` 改为 `width:4rpx;height:28rpx;margin-right:14rpx`（横短线→竖小条）；并要求截图确认 05 卡 | 改完 + 补截 05 卡 |
| R4 | v3 两张真机实拍（信件金句+竖条眉标、05 卡与模块衔接） | 「01–05 同款方印、05 无反色、与下模块间距正常，**无必须再改项，可以封版**」 | 双方满意，定稿 |

## 最终落地

- `miniprogram/i18n/terms.js` + `specs/dev-specs/i18n/terms.js`：`showcaseLetter` / `showcaseFit` 各加 `eyebrow`（一封信 / 对号入座），双副本逐字节一致。
- `pages/showcase/index.wxml` / `index.wxss`：眉标 4rpx×28rpx 竖描金条 + 实色文字（#8C5A16）；信件 44rpx 深蓝标题、首段 34rpx 金竖条引文、第 3 段 strong 句上下细金线锚点、4 段原文一字未改；「适合谁」5 张纯展示卡 56rpx 深蓝方印序号 + #E3C08A 数字、34rpx 深蓝粗 tag、28rpx #6B6157 实色 desc，无反色卡；首屏/示范店条/三模块/末屏均未动。
- 门禁：全量 **370/370**，`verify_all_r1019_final.log`。

## 证据

- 豆包 v1 全文：`review/evidence/r1018_pay_probe/83_doubao_r1_doc_full.txt`
- 四轮投喂载荷与回执：`doubao_desk_payload_r1..r4.txt`、`70~109_*.png`（尤其 `97_r3_table_zoom.png`、`99_r3_table_fullscreen.png` 为豆包精确修改值、`108_r4_sent.png` 为定稿请求）
- 真机走查：`92_showcase_v2_top.png`、`93_showcase_v2_fit.png`、`100_showcase_v3_letter.png`、`101_showcase_v3_fit05.png`、`106_showcase_v3_combined.png`
