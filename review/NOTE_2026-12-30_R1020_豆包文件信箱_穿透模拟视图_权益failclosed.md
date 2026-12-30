# R1020 · 豆包文件信箱改造 / 穿透模拟视图 / 权益查询 fail-closed

> 日期：2026-12-30 ｜ 状态：**桌面豆包协作线已按李老师指示暂停**（后台抓取守护已停、2 小时只读巡检 automation 已置 PAUSED），本轮仅收口已改代码与台账。

## 一、与桌面豆包通信方式升级（替代旧 GUI 苦等）

旧法脆弱点：按窗口标题定位（会话一换就丢）、长文+截图粘贴、OCR 尾部稳定性判等，慢且易错。

新法（文件信箱，已实跑闭环）：
- 目录：`review/doubao_mailbox/{TO_DOBAO,FROM_DOBAO,logs}`
- `send_short.py`：按 `Doubao.exe` **进程**定位主窗、最大化、显式切到并校验专用会话「智库底座项目规划」、只发一条含任务路径的短指令；发送钮按窗口矩形动态扫描，不写死坐标，绝不误发到用户其它会话。
- `mailbox_daemon.py`：每 20s 只读扫 `FROM_DOBAO/*.md`，按 sha256 去重落 `logs/inbox.jsonl`、`latest.md`、`status.json`，全程不碰 GUI、不抢前台。
- 实跑：`TO_DOBAO/R1020.md` → 桌面豆包回写 `FROM_DOBAO/R1020.md`（含 `[DONE:R1020]`）→ 守护 07:22 自动抓取，全程零 OCR。
- 另建 2 小时只读巡检 automation（豆包信箱 + 0.1.36 审核状态），按暂停指示已置 PAUSED。

## 二、R1020 豆包全页一致性终审与落地

豆包回执要点：信件 + 5 卡与首屏「不做收银、把账算清、小白轻松用」是同一口气；01「怕麻烦 · 没时间」最容易对号入座，05「随时看 · 交数」最弱；唯一建议微调是 `.sc-fit-desc` 28rpx → 30rpx（与信件正文同级、对比度仍过 4.5:1、不改文案与结构）。已落地该一处，样图 `review/evidence/r1018_pay_probe/131_showcase_final_sample.png`（按真实 terms + WXSS 375pt 渲染）。

## 三、原料消耗明细页补完（R1017 终裁第 3 条尾）

- `pages/m3/materialusage/index.{js,wxml,wxss}`：
  - 页首补「堂食 + 各平台外卖一起算」口径句；
  - 虚拟半成品卡下补默认收起的「按当前配方模拟看看」折叠块，接后端已算 `simulation`，固定注明「按当前卡结构模拟，可能与锁定快照不一致，不计入上面的账」；
  - 页尾补「外卖品名对不上？去未匹配菜品一次挂钩 ›」指引，跳回四象限映射入口。
- `miniprogram/i18n/terms.js` + `specs/dev-specs/i18n/terms.js` 双副本新增 7 个 `mu*` 键；`tools/check_material_usage.js` 增 T12 断言（11→12）。

## 四、#166 权益查询异常不再静默降级

- `cloudfunctions/payQueryEntitlement/index.js`：区分「确认无记录」与「读失败」；`readFailed` 时打日志并 `fail('SYSTEM_ERROR', '权益查询暂不可用，请稍后重试')`，不再 `catch→null` 返回 `is_active:false`。
- `utils/entitlement.js`：会话内记住上次**已确认且未过期**的权益；查询失败时沿用并标 `stale:true`，绝不把免费用户抬成付费；云端各付费能力仍逐次实时查库，不误放权。
- `tools/check_paywall_coverage.js` 增 L9-⑪（41→42）。

## 五、验证与当前状态

- 定向守卫全绿：`check_paywall_coverage` 42/0、`check_material_usage` 12/0、`check_page_terms` 34/0、`check_text_contrast` 6/0、`check_wxml_structure` 4/0、`check_copy_compliance` 24/0。
- **0.1.36 仍在审核中**（12-29 19:55:02 提交），线上仍 0.1.35；本轮 R1020 代码与 R1019 showcase 定稿版**尚未上传小程序版本**。
- 桌面豆包协作线暂停；等 0.1.36 审核通过后再统一决定 0.1.37 上传与发布节奏。
