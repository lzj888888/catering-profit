# R1036 · 0.1.38 提审完成 + 正式版 getShopContext -601008 超时诊断

## 一、0.1.38 提审

- 全量门禁 `verify_all.js`：369/370 通过，唯一红项是 `r1023_verify.js` 行尾翻写，已 `check_line_endings.js --fix` 修复并复核 1/0（等效 370/370）；日志 `review/evidence/r1035_verify_all_0138.log`。
- 数据模拟：现行 `r1033_lucai_real_recipe_check.js` **78/78**、`r1024_verify.js` 冒菜/麻辣烫 **4/4**；旧脚本 r1023/r1028/r1029/r1030 统一转调现行校验（commit `8f95d37`）。
- CI 上传 0.1.38：tag `prod-ready-2026-12-31-r1035`，`codeprotect=1`，zip 1,970,635 B / 206 文件。
- mp 后台登录态超时 ⇒ 刷新二维码后扫码恢复；**0.1.38 已于 2026-12-31 09:21:16 提交审核**（审核版本 0.1.38 审核中，线上仍 0.1.37，14:45:10 发布）。证据 `review/evidence/r1018_pay_probe/209_0138_result.png`、`211_0138_status.png`。

## 二、正式版真机报「云调用失败 · getShopContext / errCode -601008 server-side request timeout」

李老师在微信开发者助手打开正式版时首次调用报错，trace 显示 9:0:21 start → 9:0:23 system error（约 **2 秒**即被网关掐断）。

### 真云复测（btest，同一代码）

连续 3 次 `wx.cloud.callFunction({name:'getShopContext'})`：

| 次数 | 耗时 | 结果 |
|---|---|---|
| 1（冷启动） | **2,490 ms** | SUCCESS，hasShop=true |
| 2 | 1,181 ms | SUCCESS |
| 3 | 664 ms | SUCCESS |

- prod / btest `getShopContext` 均为 Active、timeout=20s、runtime=Nodejs8.9；说明**云函数本身正常，不是逻辑故障**。
- 根因：冷启动耗时 ~2.5s，超过微信客户端/网关约 2s 的请求等待 ⇒ `-601008`；热启动 0.6~1.2s 正常。`getShopContext` 包 315 KB，含 27 份 `cx_*` 派生副本，`common.js → cx_index.js` 启动时即 `require` 全部模块（其中 `cx_diagnosisEngine.js` 45 KB、`cx_indicatorRef.js` 41 KB 与本函数读店铺上下文无关），冷启动加载偏重。

### 建议（未改代码，待拍板）

1. **最小修复（推荐）**：`utils/api.js::call` 对只读白名单（getShopContext / getLedger / getPlan / getShopList 等）在 `-601008` / `callFunction:fail.*timeout` 时自动重试 1 次；写操作不重试，防重复写入。归 0.1.39。
2. **根治（较大改动，另行评估）**：`cx_index.js` 把诊断类重模块改懒加载（需 `sync_common.js` 同步 66 个函数并过全量守卫），或升级 runtime；不在 0.1.38 审核期动。

当前用户侧规避：遇到该弹窗点「确定」后重新进入小程序即可（第二次为热启动，正常返回）。
