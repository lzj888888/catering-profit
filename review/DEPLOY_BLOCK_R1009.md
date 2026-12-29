# R1009 云函数部署权限阻塞与最小解阻清单

> 取证时间：2026-12-29 00:33–00:34（本机时钟），环境 `cloud1-d4gphpoxy337f2a25`，HEAD `4ebc446`。

## 一、结论

**本地代码已就绪，但当前登录微信号不是 A 号小程序 `wx33c110dc57a9c8dc` 的开发者，A 号云环境不可部署也不可回读。** 这不是代码问题，不能自行绕过，需 A 号开发者在微信开发者工具登录后再部署。

## 二、逐条实证

| 试法 | AppID | 结果 | 证据 |
|---|---|---|---|
| 直接部署 `exportData` / `saveMaterial` | A 号 | `code 10`：错误 登录用户不是该小程序的开发者 | `_m3/deploy_logs/archive_r1009/deploy_exportData_1.log`、`deploy_saveMaterial_1.log` |
| 切 B 号部署（沿用 A 号环境 ID） | B 号 `wxe6e6e769ce2b8b57` | `code 10`：env `cloud1-d4gphpoxy337f2a25` not exists | 干净日志 `_m3/deploy_logs/deploy_exportData_1.log` |
| A 号只读 `cloud functions info` | A 号 | `code 10`：错误 登录用户不是该小程序的开发者 | 本轮终端回显 |

## 三、顺手修掉的判据假绿

`review/evidence/_deploy_fns.py` 此前以 `ab` 追加写日志，而 `_judge_deploy.js` 判「全文存在 `函数名 + true`」⇒ **历史成功行会把本次失败判成 HIT**（本轮第一次汇总「2/2 OK」即假绿，末尾日志实为 `code 10`）。已改为每次尝试前截断日志，并打印首条 `[error]` 行。旧日志已归档至 `_m3/deploy_logs/archive_r1009/`。

## 四、待 A 号开发者操作的最小清单

1. 微信开发者工具切回 A 号小程序 `wx33c110dc57a9c8dc`，用**有 A 号开发者权限**的微信扫码登录。
2. 部署两个函数（一次一个、必带 `-r`，环境 `cloud1-d4gphpoxy337f2a25`）：
   ```bash
   python review/evidence/_deploy_fns.py exportData saveMaterial
   ```
   判据：干净日志命中 `│ <fn> │ true │ N │ 'x KB' │` + `deploy cloudfunctions`；再用 `cli cloud functions info` 回读 `status=Active`、`timeout`（`exportData` 应 60、`saveMaterial` 应 20，部署不会改 timeout）。
   生效内容：`exportData` 署名页「店算→餐饮智算」（R1006）、`saveMaterial` 返回 `action: created/updated/skipped`（R1005 真回执）。
3. 可选（非阻塞）：`audit_log.idx_audit_idem` 改唯一索引 + 捕获唯一键冲突，才能从根上解决跨设备并发原子幂等（现靠前端指纹去重守住正常批内并发）。
4. 真机 A 号环境验收：导出署名、重复导入真回执、R1007 导出改价回导 diff、R1008 代金券 9.9 代 100 满 200 限 1 张。
5. 正式版发布另需按 `review/CHECKLIST_正式版发布前必做.md` 建独立 prod 环境并把 `miniprogram/config/env.js` 切过去；线上当前 0.1.31、0.1.32 审核中，R988–R1009 均未提审。

## 五、R1010 更正与 btest 验证成功（2026-12-29 00:40）

上一轮把部署目标判成 **A 号 dev**（千云环境 `cloud1-d4gphpoxy337f2a25`），是我判错了目标环境，不是账号权限问题。
R1005 / R1006 两处改动属于**正式号 B「餐饮智算」**，目标环境是 B 号 `prod: cater-prod-d8ghfpb540d516bed`
与 `btest: btest-d8g0bppi973b7d85b`。当前微信开发者工具登录的**正式号管理员微信**（`islogin=true`）对 B 号有权限，
**不需要换千云登录**，只需部署时临时切 `project.config.json` 到 B 号、部署完还原 A 号。

btest 实测（干净日志 `_m3/deploy_logs/btest_r1009_*.log`）：

| 函数 | 结果 | filesCount（本地≡云端） | packSize | status / timeout |
|---|---|---|---|---|
| `exportData` | HIT rc=0 29.3s | 29 ≡ 29 | 142.3 KB | Active / 60 |
| `saveMaterial` | HIT rc=0 15.4s | 30 ≡ 30 | 110.5 KB | Active / 20 |

⇒ R1006「餐饮智算」署名与 R1005 真回执代码已在 btest 生效；`project.config.json` 已还原 A 号。
**prod 未动**，待李老师拍板「直接上 prod」或「先在 btest 体验版验一轮再上 prod」。

## 六、R1011 正式号 prod 全量上云成功（2026-12-29 01:09）

李老师拍板「直接 prod」。因 `cloudfunctions/common/` 自 R966 起改过 4 个单源，派生副本覆盖全部 66 个函数目录，
故按部署铁律做**全量 66/66 部署**（逐个 `-r`、干净日志 + `_judge_deploy.js` 判据、`initDb` try1 失败自动 try2 成功），
环境 `cater-prod-d8ghfpb540d516bed`，部署时切 B 号、完毕还原 A 号。
回读：66/66 `Active`，`filesCount` 66/66 本地≡云端；timeout 61×20 / 3×60(`adminExport`/`dbBackup`/`exportData`) / 1×15(`smokeTest`) / 1×3(`initDb`)。
唯一残留 `initDb` timeout=3（首次上 prod 的平台默认），CI 脚本抬 30s 被 `-10008 invalid ip: 106.92.193.224` 拦；
因 `initDb` 的 `gate()` 禁止 prod 调用，不影响正式业务，待控制台手抬或加 CI IP 白名单。
逐函数证据见 `review/evidence/r1011_prod/DEPLOY_R1011.md`。

## 七、R1012 `initDb` timeout 实操取证：套餐墙（2026-12-29 09:51）

李老师授权「这个你操作吧，需要扫码我就扫码」。实际用桌面键鼠走云开发控制台 v2.0.5 全流程：
切到 `cater-prod (cater-prod-d8ghfpb540d516bed)` → 云函数列表首行 `initDb`（最后更新 09:08:01，佐证 R1011 上云）
→ `版本与配置` → `$LATEST` 配置 → 高级配置 → 执行超时数字框（哨兵法回读 `3`）。

写入 `30` 与 `20` 两次点「确定」均弹「**升级套餐**」：
「您当前版本不支持此功能，升级版本可享受更多功能」；当前套餐 **微信体验版（资源点 40,000/月）**，
自定义云函数执行超时需升级到**个人版 ¥19.90/月**。属付费决策，未擅自升级；
CLI `info` 权威回读 `initDb` 仍 `Active / 3s`。因 `initDb` 的 `gate()` 禁止 prod 调用，**不影响正式业务**。

解除条件（二选一，由李老师决定）：① 在云开发控制台把 prod 升到个人版 ¥19.90/月，再用同配方把 initDb 抬到 30s；
② 维持体验版，`initDb` 3s 保持不动（仅控制台测试需要改，正式业务永不调用）。
另外 CI 脚本抬超时的 `-10008 invalid ip` 属公众平台 CI IP 白名单，与套餐墙是两道独立限制。

## 八、R1013 个人版升级完成，initDb timeout 已抬到 30s（2026-12-29 11:07）

李老师拍板升级到个人版 ¥19.90/月并完成微信支付（腾讯云订单 `2026122901000086588802937880184`）。
在控制台点「我已完成支付」刷新后，顶部环境标签由「微信体验版」变为「个人版」。
按配方重走 `cater-prod → 云函数 → initDb → 版本与配置 → $LATEST 配置 → 高级配置`，
哨兵法回读原值 `3` → 写入 `30` → 绿底确定，无套餐弹窗。

权威回读（`review/evidence/r1011_prod/info_after_upgrade.log`）：
**66/66 Active**，timeout 分布 **61×20s / 3×60s / 1×30s(initDb) / 1×15s(smokeTest)**，**≤3s 残留 = 0**。
至此 R1009 登记的唯一 prod 残留彻底闭环。

## 九、R1014 0.1.33 提交审核（2026-12-29 11:56）

门禁 369/369 全绿后，用微信开发者工具 CLI `upload`（临时切 B 号、完毕还原 A 号）上传 **0.1.33**
（TOTAL 2,192,520 B / main 1,467,202 B / biz 450,072 B / tools 275,246 B，产物 `review/evidence/r1014_upload_info.json`）。
mp 后台版本管理显示开发版本 0.1.34（12-27 旧遗留）与 0.1.33（本轮新传），**仅对 0.1.33 提交审核**：
确认覆盖原「审核通过待发布」的 0.1.32 → 勾选平台审核规则 → 安全测试提醒 → 版本描述改为 184/200 字与本版改动一致 →
测试账号「无需登录即可使用」/ 仅企业微信「否」/ 用户隐私保护指引「采集用户隐私」→ 提交审核。

后台回读：**审核版本 0.1.33 · 审核中，提交审核时间 2026-12-29 11:56:04**；线上版本仍 0.1.31（2026-12-26 14:39:30 发布）。
证据 `review/evidence/r1014_submit/audit_status.png`、`audit_desc.png`。

## 十、R1016 代码保护闭环：CI 上传 0.1.35 并提审（2026-12-29 13:15）

李老师扫码授权后，mp 后台把出口 IP `106.92.193.224` 加入代码上传 IP 白名单（原 4 个保留）。
HEAD 打回滚锚点 `prod-ready-2026-12-29-r1016`，CI 通道 `tools/upload_miniprogram.js prod` 上传 **0.1.35**，
请求 URL 带 `codeprotect=1` 且上传成功；撤回审核中的 0.1.33 后提交 0.1.35 审核。
后台回读：**审核版本 0.1.35 · 审核中（2026-12-29 13:15:31）**，线上仍 0.1.31。
证据 `review/evidence/r1015_codeprotect/ci_upload_success.md` 及三张截图。
