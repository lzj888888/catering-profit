# START HERE · 店算项目操作总纲（唯一权威入口）

> **任何人（李老师 / 巴迪 / 其他 AI / 后续接手者）在任何会话接手本项目，先读完本文件再动手。**
> 最后更新：2026-12-14 · R919 · 全量门禁 363/363 PASS
> **冲突裁决顺序：本文件 > `review/RUNBOOK_prod上线执行手册_2026-12-03.md` > 其他 review 文档。**
> 旧文档中的过时描述（RUNBOOK 步 4 的「62 函数」、步 5 的 `<PROD_ID>` 占位符）一律以本文件为准：
> prod 全量 = **61** 函数（自动排除 `initDb`）；prod ID = `cater-prod-d8ghfpb540d516bed` 已填入 `env.js`。

---

## 0. 五条红线（先记住，再谈操作）

1. **「你做决定」≠「授权上线」**。上下文说「还没稳定 / 很多没做好」时，正确解读是「稳妥前提下做技术决策」。发布准入类动作（合 main、打 prod-ready tag、部署 prod、切 `ACTIVE_ENV`、提审）**必须李老师明确给上线窗口**。（R872 越界教训）
2. **门禁绿 ≠ 产品完成**。363/363 只表示「已有判据全过」（必要非充分），证明不了产品做完；真机测试、外部样例、交互完整性不在门禁覆盖内。
3. **先审后合、不采信任何自述**（包括我方上一轮）。每轮收尾先查 `git status` / 日志 / 轮次索引，再下结论；结论要带可复现证据。
4. **不确定的决策先叫两家裁判**（功夫 + 豆包），brief 必须包含「对我不利的事实 / 我的盲点」，否则结论会偏袒；核对输出文件路径，别覆盖旧归档。
   - **🔴 三家一致即自动授权动手（2026-12-05 李老师定）**：豆包 + 功夫 + 我方三方独立会诊结论一致 ⇒ 直接实施（改码、门禁、提交并推送 dev），**不必回来再问李老师拍板**；若三家不一致或有裁判提出未证伪的反对 ⇒ 再做一轮澄清/补问，直到一致才动手。
   - **边界（不可越）**：「动手」仅指**开发侧**（改码、门禁、dev 提交/推送）。合 main、打 prod-ready tag、部署 prod、切 `ACTIVE_ENV`、提审**仍须李老师明确给上线窗口**，三家一致也不构成上线授权（红线 1 优先）。删功能类改动一律独立成批，不与 bug 修复混改。
5. **密钥不入库、不回显、不写记忆**。私钥只在仓库外 `C:/Users/lzj/Secrets/`，`.env.*` / `*.key` 已被 `.gitignore` 挡住；文档只记路径和字节数。

---

## 1. 双账号身份矩阵 —— 「写代码」和「上线」是两套身份，别混

| 维度 | **A 号：写代码 / 日常测试** | **B 号：上线 / 生产** |
|---|---|---|
| 后台显示名 | **餐饮店算**（橙色店算 logo） | **餐饮智算** |
| AppID | `wx33c110dc57a9c8dc` | `wxe6e6e769ce2b8b57` |
| 环境 ID | `cloud1-d4gphpoxy337f2a25`（dev） | `cater-prod-d8ghfpb540d516bed`（prod） |
| 管理员 / 扫码人 | **千云微信** | **公司微信（认证管理员）** |
| 代码上传密钥（ci-key） | `C:/Users/lzj/Secrets/cater-dev-ci.key` | `C:/Users/lzj/Secrets/cater-prod-ci.key` |
| 代码上传 IP 白名单 | `106.92.109.186`（IPv4，两号各自配） | `106.92.109.186`（IPv4，两号各自配） |
| 环境配置文件 | `.env.test` | `.env.prod` |
| 部署命令 | `npm run deploy:test` | `npm run deploy:prod`（需 main + clean + tag） |
| 当前状态 | 主力开发/测试环境 | 未切流量；已有 13 个函数残留（无用户流量，下次全量覆盖） |

**当前激活环境**：`miniprogram/config/env.js` 的 `ACTIVE_ENV = 'dev'` —— **未切 prod，未提审**。

**环境路由（R928f · R928e 三司终裁）**：`env.js` 按 **AppID + `envVersion`** 运行时自动路由 —— A 号任意版本 → `dev`；B 号 `develop`/`trial` → `btest`（`ENV_MAP.btest` 占位符未填前临时回落 `prod`，窗口 1 用）；B 号 `release` → `prod`。`deploy.js` 增加 `btest` 目标（B 号测试环境，排除 `initDb`，要求 `.env.btest` 的 `ENV_ID ≡ ENV_MAP.btest`）。窗口 1 操作见 `review/RUNBOOK_2026-12-18_窗口1_B号支付联调.md`；守卫 `tools/check_env_routing.js`。

**账号识别坑（R870 实测）**：千云扫码后的账号列表有 3 项：小程序测试号 / **餐饮店算** / 小游戏测试号。
**别选测试号**——它走 `/wawep/evcode/sandbox` 后台、AppID `wx59cfdb121dc416f`，与本项目无关。
切号入口：mp 后台右上角头像 →「切换账号」（左下角账号名只弹 B 号信息，不是切号）。

---

## 2. 扫码速查 —— 谁扫哪个码

| 场景 | 谁扫 | 为什么 |
|---|---|---|
| A 号（dev）生成 ci-key / 配 IP 白名单 / 看 AppSecret | **千云微信** | A 号认证管理员 |
| B 号（prod）生成 ci-key / 配 IP 白名单 / 重置 AppSecret | **公司微信（认证管理员）** | B 号认证管理员，千云扫不通 |
| 微信开发者工具登录 A 号做调试 | **千云微信** | A 号就是千云扫码的那个 |
| 真机预览 / 体验版回归（上线前） | **李老师** | 真机不能由自动化替代，模拟器≠真机 |
| 小程序测试号 sandbox | **谁都别扫** | 与本项目无关，R870 踩过坑 |

**CI 两个白名单不是一回事**：「开发者 ID / AppSecret」区 与「代码上传 / ci-key」区是两套。
ci-key 只看**后者**；空名单 = 拒绝所有，即使后台文案写「未开启 IP 名单保护」也会报 `-10008 invalid ip`。
**换网络后两号都要改白名单 IP**（当前锁 `106.92.109.186`）。

---

## 3. 怎么配合、以后不会遗忘

**机制靠文件，不靠记性**：
- 本文件固定在仓库根 `START_HERE.md`，是唯一入口；任何新约定**只往这里加**，旧文档不再各自扩写。
- 每次接手（人或 AI）的**开场提示语句**（可直接复制）：

  > 接手店算项目：先读仓库根 `START_HERE.md`；再查 `git branch/status`、`review/ROUND_INDEX.md` 的 CURRENT/NEXT、最近的 `review/PLAN_*` 裁定。
  > 先报告「当前分支/环境 + 未完成项」，再开始动手；不确定的决策先叫两家裁判。

- 每次收尾固定三件事：① 落盘证据/裁定文档 → ② 更新 `ROUND_INDEX` → ③ 写工作区记忆（长期红线同时更新用户级记忆）。
- 接手开场白里**必须自带**本文件指针：工作区 `MEMORY.md` 与用户级 `MEMORY.md` 都已指向这里。

**分工**：
- **李老师**：决策与拍板；平台控制台（资质/类目/商户号/AppSecret/白名单扫码）；真机测试与功能微调；给出上线窗口。
- **巴迪（AI）**：门禁/套件/sync/git/重启键/判读探针；文本与命令行能搞定的全自动；出问题先取证再报告，不静默合并。

---

## 3.A DEV 调试模式 —— 李老师一说「我要调试小程序」就走这套

**定义**：调试 = **A 号 + dev 环境 + dev 分支 + 不碰任何发布动作**。B 号/prod 只在上线授权后使用。

**触发后我的固定动作（可直接照做）**：
1. 跑 `npm run dev:mode:ensure`（核验 7 项单源；`ACTIVE_ENV` 若被误切会自动改回 dev 并备份，其余不符只报告、不盲改）。只读核验用 `npm run dev:mode`。
2. 确认开发者工具登录 **A 号（千云微信扫码）**；mp 后台 / 云开发控制台也登 **A 号「餐饮店算」**。
3. 开始逐页走查 / 修码 → `node verify_all.js`（356/356）→ 提交 dev → `npm run deploy:test:dry` → `npm run deploy:test`。
4. 结束后报告：改了什么、门禁结果、还有什么没修。

**登录与操作归属（调试期）**：

| 对象 | 用哪个 | 说明 |
|---|---|---|
| 微信开发者工具（模拟器 / 编译 / 预览码） | **A 号，千云微信扫码** | `project.config.json` 的 appid 就是 A 号；B 号登录会导致 dev 环境对不上 |
| mp 后台 / 云开发控制台（看数据、看云函数日志） | **A 号「餐饮店算」，千云扫码** | dev 环境 `cloud1-d4gphpoxy337f2a25` 在 A 号下 |
| 云函数部署 | A 号 `npm run deploy:test` | prod 的 `deploy:prod` 调试期一律不跑 |
| B 号「餐饮智算」 | **调试期不用** | 仅上线授权后用于 ci-key / 白名单 / 提审 |
| 真机预览码 | 李老师扫 | 模拟器 ≠ 真机 |

**`npm run dev:mode` 核验的 7 项**（实测全 OK 才叫就绪）：appid=`wx33c110dc57a9c8dc`、`ACTIVE_ENV=dev`、`ENV_MAP.dev=cloud1-d4gphpoxy337f2a25`、`initDb` 白名单同值、`.env.test` 的 APPID/ENV_ID 同值、当前分支=`dev`。
若 `ACTIVE_ENV` 被误切，用 `npm run dev:mode:ensure` 精确改回（自动备份 + 跑环境守卫）；appid / 环境 ID / 分支不符属人工面，按本文件核对，脚本拒绝盲改。

**调试期禁止**：合 main、打 prod-ready tag、部署 prod、切 `ACTIVE_ENV=prod`、提审——这些是上线面，须李老师明确给窗口（见 §5.B）。

⚠️ **`tools/switch_account.js` 是历史迁移脚本**（旧号→新号），selftest 里还假设 prod 是占位符，**不要拿来当调试切换用**。

---

## 4. 代码管理：万无一失、不灌脏数据

### 4.1 分支模型（当前真实状态）

| 分支/标记 | 位置 | 语义 |
|---|---|---|
| `dev` | 主线，含全部代码（R871/R872） | 日常开发、门禁、提交都在这 |
| `main` | `b56aaec`（已回滚） | 发布锚点，只在李老师授权上线时才动 |
| `prod-ready-*` tag | **不存在**（R872 已删本地+远端） | 只有明确上线窗口才打 |

**门禁**：`node verify_all.js`（363 套件），任何提交前必须全绿。
**合并方向**：在 `dev` 上收编 `main`（`git merge --no-ff main`），使 dev HEAD 成为可快进推 main 的单一锚点；不要在 main 上直接合 dev（main 落后 401 提交会引发未跟踪文件阻碍）。

### 4.2 防脏数据六条（硬约束）

1. **`initDb` 绝不部署/执行到 prod**：带 `DEV_ENV_ID` 白名单；`deploy.js` 已自动排除（dev=62、prod=61，`--only=initDb` 被拒）。种子只走「dev 控制台导出 → prod 控制台导入」两行：`subscription_plan` / `feature_permissions`，**行数必须一致**。
2. **不用 A 号密钥/AppSecret 写 B 号环境**：双主体隔离，旧号 secret 换不到新号 token；`apply_indexes.js` 必须显式 `--appid wxe6e6e769ce2b8b57`。
3. **云函数环境变量两号各配一次**（`TCB_ENV` / `ADMIN_SETUP_TOKEN` 等），dry-run 打印清单供核对。
4. **不本地造数据往 prod 补**：prod 数据只来自控制台导入和真实用户写入；任何"补两行"都要先审口径。
5. **索引以 `cloudfunctions/initDb/collections.js` 为单源**（33 集合 / 55 索引），先 dry-run 核对 33/55 再 `--apply`；报「已存在但定义不同」时人工裁定，不盲删。
6. **`_probe_tmp/` 里的 merge-tree / 长 diff 过程件用完即删**：会被「已证伪短语守卫 R85」当活文档扫，制造假红（R872 踩过，150 万行 diff → 135 处假红）。

### 4.3 回滚

`git checkout <旧 tag>` → 重跑 `deploy:prod`（云函数无历史版本，**Git 是版本真相源**）。当前没有 prod-ready tag，回滚锚点是 `b56aaec`。

---

## 5. 更新流程（两种，别混）

### A. 日常改码 / 测试（不需要上线授权）
```
改码 → node verify_all.js（356/356）→ git commit dev → push origin dev
     → npm run deploy:test:dry → npm run deploy:test（A 号 dev）
     → 自测 / 页面走查 → 问题回到改码
```
推送正解：`git -c url."ssh://git@ssh.github.com:443/".insteadOf="git@github.com:" push origin dev`（origin 是 SSH 形式，老的 https insteadOf 已失效）。

### B. 真正上线（**必须李老师明确授权窗口**，缺一不可）
1. 李老师确认「功能测完、可以上线」→ 给上线窗口
2. `dev` 收编 `main` → fast-forward 推 `main` → 打 `prod-ready-<date>-R<号>` tag
3. `npm run deploy:prod:dry`（门禁三项：main + clean + tag；61 函数已排除 initDb）
4. `npm run deploy:prod`（B 号 ci-key，全量 61 函数）
5. 切 `miniprogram/config/env.js` 的 `ACTIVE_ENV='prod'` → `node tools/check_env_ready.js` 必须 12/0
6. 出码 → **李老师真机扫码回归** → 确认无问题后再提审

**任何一步没得到明确授权就停在第 1 步之前。** R872 就是在第 2/4 步越界。

---

## 6. 接线矩阵：哪些线在哪个环境接

| 线 | 在哪接 / 现状 | 谁做 |
|---|---|---|
| **真实支付** | **未接**。代码 `cloudfunctions/payCreateOrder/service.js` 的 `ENABLE_REAL_PAYMENT=false`，只生成 `pending` 订单 + 人工发放权益。接真支付需：B 号主体执照 + 商户号就绪 → 改开关 + 回调配置；**属于生产发布决策，不在当前"接线"范围** | 李老师给资质/商户号，巴迪改码 |
| **售后 / 退款标记** | 代码侧 `adminRefundMark` 在 dev；真实退款/客服助手在线在平台后台（B 号） | 巴迪改码；李老师后台 |
| **管理员初始化** | `adminInit` 用 `ADMIN_SETUP_TOKEN`（线下密钥）；prod 库已建 33 集合/种子，日常运行**不需要**再跑 | 如真机发现需要，李老师定 |
| **隐私指引 / 类目 / 客服助手 / 提审** | 平台后台（B 号），自动化做不了 | 李老师 |
| **索引 / 种子** | prod 已建（33/55 + 两行种子）；变更走 `apply_indexes.js --env --appid` dry-run → apply | 巴迪（李老师给 AppSecret） |
| **云函数部署** | dev → A 号；prod → B 号 ci-key（main + tag 门禁） | 巴迪 |
| **真机预览码** | 上线前出，扫码归李老师 | 李老师 |

---

## 7. 当前进度快照（R883 · 2026-12-04）

**已完成**：双号 ci-key 全通、两号白名单、B 号 AppSecret 重置、prod 库 33 集合/55 索引/种子、两家终稿复核、`deploy.js` 的 initDb 漏排修复、当时门禁 353/353、R872 越界回滚（main/tag 已还原）。
R878：堂食量利四象限落地 dev（`d7fb629`，四卡片角标 / 全量速查表 / 付费 Excel 两表 / 外卖榜默认收起），`exportData` 已增量部署 A 号 dev。
R879：全站按钮与导出投递横向排查——38 个 WXML / 585 个事件绑定，0 缺失 handler；5 个导出 scope 调用点闭环；round115 行业下拉守卫 11/11；门禁 353/353；零代码改动。
R880：审计推翻 R879「导出内容闭环」结论——四象限导出云端 sheets-only 分支漏设 `body`，xlsx/json 真跑必崩（P0）；已修并在 dev 增量部署 `exportData`；新增跨月真跑守卫 `tools/check_m3_dishreview_export.js`（26 断言，页面造表→云函数→真 xlsx 读回，月份变动 10/11 月，变异回灌）；当时门禁 354/354。

R881：审计 R880 留下的同类方法学盲区——其余四个导出 scope 从未真跑过 `exportData.main`（`check_export_roundtrip` D 段只抄表头调 `xlsxBase64`、`check_delivery` E7 只跑 `buildMonthlySheets` 纯函数）；新增 `tools/check_export_all_scopes.js`（34 断言，五 scope 云端 main 真跑 + 跨月台账 + 版本去重 + 付费墙/归属 + xlsx/json/excel 三通道 + 变异回灌），34/34 PASS，未发现新 P0；门禁 355/355。本轮云函数未改，无需部署。

R883：李老师定调「别防外卖、能分析就分析、只处理覆盖」⇒ 落地五件事（`4ece553`，dev 已部署 `exportData`+`importSalesBill`）：
① **4 列简化表能进堂食四象限**（picker 加「堂食（本店收银）」排第一默认选中；`validate.js` 白名单放行 pos）；
② **区间重叠才提示覆盖**，确认后按重叠区间整段软删再插入（7天→整月：90 份→120 份，不再翻倍成 210）；
③ **合计行过滤**（形态 C/DSI-1 此前完全不过滤，「合计」会被当一道菜 ⇒ 销量金额翻倍）；
④ **菜名匹配体检**（导入预览即点名「哪几道菜成本卡里找不到」+ 去建卡；四象限页加常驻前置提示）；
⑤ **导出改三表**（四象限分区主表+本月结论+会后行动清单 / 数据明细 / 未挂成本卡）。
新增门禁 `tools/check_import_takeaway_roundtrip.js`（32 断言，内存库真跑 `importSalesBill.main`：导入/覆盖/跨月并存/外卖隔离/菜名体检/变异回灌），门禁 **356/356**。
⚠️ 三处旧守卫按新决策翻向（picker 必须含 pos、导入承诺面、validate 白名单），均留注释说明。
R885：粘贴导入落地（`764d74b`，`importSalesBill` 已增量部署 dev）——老板把 AI 整理好的 4 列/7 列文本贴进小程序，绕开「文件必须进微信」限制。前端 `utils/pasteParser.js` 做 6 类校验（表头合计/日期/必填/列语义/千分位/跨天统计），云函数新增 `paste_import` action 复用现有解析器落库（修正了两家「纯前端零后端」的误判：前端没有解析器）。AI 指令放仓内文档不进 UI（防审核擦边）；新增 `check_paste_import` 27 断言含前后端口径对拍+变异回灌；门禁 357/357。

R912（2026-12-11，**讨论轮 · 零代码 · 已冻结**）：角色与权限收敛为**三角色**——管理者 / 成本录入员 / 合伙人（取消收银员、不按岗位命名）。经豆包 + 功夫双裁（12 条一致），李老师判定**暂停冻结、先优化 M3**。
　⇒ 归档：`review/PAUSE_2026-12-11_角色权限.md`（已定结论 + 六档实施顺序 + 重启条件，重启时**不再重议角色设计**）。
　⇒ 判定依据：权限是**增长功能**不是上线门槛；加成员表是纯新增、鉴权加可选参数纯兼容 ⇒ **推迟不增加成本**。
　⇒ 不重启的反向信号：若上线后发现老板普遍共用微信/递手机，则整套不做，改做「PIN 码锁模块」。
　⚠️ `review/SPEC_2026-12-11_角色权限P0设计.md`（四张卡版）**已作废**，仅作演进记录保留。

R912b（2026-12-12 00:10，`2d4f861`，dev 已推）：**删对账页**（`subpkg/tools/recon` 整页 + `reconDerive`/`consumeDerive`/`materialUsage`/`priceVariance`/`consumeStore` 五个 utils + 5 个专属守卫 + 4 个依赖 reconDerive 的守卫）；**渠道营收改名「营收对得上吗」**并补回误删的 `revenue.reconOk/reconBad`、修外卖导入后「去对账」死跳转；门禁 **375→365 全绿**。判断依据（含"为什么不做采购耗用对照"、防重做清单、本次踩坑）见 `review/DECISION_2026-12-11_不做采购耗用对照.md`。

R912c（2026-12-12 01:47，`b020a0c`，dev 已推）：**删营收对账模块**（`subpkg/biz/revenue` + `revenue/manual` 两页 8 文件 + 6 个专属守卫 + terms 的 `revenue` 整段 56 行双副本）。判断：它答的是「钱有没有记漏」（出纳视角），老板三轮追问后定性——老板问的「生意好但钱少」是**成本吃掉**，由月度利润页回答。门禁 **365→359 全绿**。
　⚠️ **云函数侧挂账**：`importSalesBill` 里约 200 行只为该页服务（`revenue_get`/`revenue_save_manual`/日报表识别与落库 + `revenueDailyParse.js`/`revenueStore.js` + `revenue_batch` 集合）—— 需单独一轮清理，理由见 `review/DECISION_2026-12-11_不做采购耗用对照.md` §7.3。

R917（2026-12-14，`9d0dada`，dev 已推）：**菜名匹配 P0 收口**（李老师「你安排」授权下的自主排期）。
　排期判断：**上期对比是「多一个功能」，菜名匹配是「现有功能算错了」** —— 后者错在不出错报错、数还像对的，故先修。
　两条与既有汇报**不一致的失实**（复审核实，不采信任何自述含我方上轮）：
　① **别名是死链路，只有读端没有写端**（R913q 注释称"存了却从不读"，真相是**根本没地方存**：
　  `saveCostCard/validate.js` 字段白名单显式重建、`cardDoc` 无该字段、编辑页无输入框、
　  全仓唯一写 `aliases` 的 `saveMaterial` 写的是**原料表**）。实测带别名匹配 1 道 / 真实落库形态 0 道。
　② **导入预览与读侧早有两套口径**（预览内联 `new Set()` 只读 `c.name`，读侧读 `name+aliases`）
　  ⇒ 预览说「3 行没卡」，分析页却算得出来。
　同族病**第三次发作**（前两次 `dishKey` 归一、本轮索引）：两份内联实现 + 环上零守卫 ⇒ 静默分叉。
　落地：新增单源 `cloudfunctions/common/dishCardIndex.js`（主名两轮注册 ⇒ 主名优先于别名；先到先得不覆盖；
　撞车记 `dupNames`）；读侧 fail-closed 改调单源（**不许写内联兜底**）；导入预览同口径并回吐
　`aliasCount`/`dupNames`；写侧补 `sanitizeAliases` + 落库 + 冲突预检（**只报不拦**）；编辑页别名输入区
　（`{id,v}`+稳定 `wx:key`）；预览卡显示「其中 N 个靠别名对上」。
　新增 `probe_r917_alias_chain`（26）+ `check_dish_card_index_single_source`（21），变异 5 处全被判红；
　门禁 **361→363 全绿**。
　⚠️ **门禁抓到我四个真实错误**（不是判据过时）：`t` 未登记 / CRLF 整篇翻写 / `wx:key="index"`
　（别名核心操作就是删中间一条，位置键必错位）/ 导入守卫的 common 桩自己重写了一份归一算法
　（＝第三条内联实现，已改为桩 require 真实单源并加 A9/A9b 钉死）。
　⚠️ **云端已部署**（2026-12-14 14:03，dev `cloud1-d4gphpoxy337f2a25`）：五个函数 5/5 一次命中，
　timeout 仍 20 / status Active，filesCount 与本地逐一相符 ⇒ **真机可直接验收**。
　（只传 5 个而非 61 个：直接使用新单源的只有这 5 个，其余目录云端旧版 `cx_index.js` 不 require 新文件，各自自洽。）

R919（2026-12-14，`6dc0cb7`，dev 已推）：**外卖榜从「菜单分析」移除**（李老师决策：功能放弃，不是暂缓）。
　原话：「外卖卖的多和少那个外卖平台上自动都显示…那么我们做这个的意义就没有意义了，除非你说是算利润。
　但这算利润的话…牵扯到成本卡，就很多成本卡，因为外卖店一般不会那么给你做成本卡这个事，所以不行这块就放弃吧。」
　⇒ 判断：价值前提（老板愿给外卖菜做成本卡）不成立 ⇒ **不是"做不好"，是"不该做"**。
　改前查清：外卖数据在本页四处参与计算，三处早已不渲染（外卖榜 R913c 删 wxml / 全渠道合计 / 覆盖率），
　只有「未匹配清单」还在显示外卖菜（`index.js:948-951` 把各平台 unmatched 混进同一张表）。
　落地（前端 -38 行）：未匹配不再含外卖 / 外卖榜不装配 / 覆盖率分母只算堂食 / 空态去掉 `!takeaway` /
　`totals` 置 null（原是全渠道合计，留着会被后人当"合计"用） / 删死字段 `takeawayFoldOpen`。
　**云端没动**（`getDishReview` 仍返回 `takeaway`：外卖页导入通道与历史数据都在，随时可恢复）。
　🔴 **守卫翻向**（本轮最关键）：原判据是正向的「外卖榜必须完整渲染」，若只删判据＝拆护栏
　⇒ 全翻成反向：6-② 外卖未匹配不得进本页 / 6-③ 外卖不得参与空态 / 6-④ 不得再装配外卖榜 /
　6-⑫ wxml 不得出现 `{{takeaway}}`。变异验证：把外卖装配加回来 ⇒ 6-④ 红；混回未匹配 ⇒ 6-②③ 红。
　门禁 363/363。报告 `review/R919_外卖榜移除报告.md`。

R918（2026-12-14，`96b1862`，dev 已推）：**重名成本卡清理**（李老师「重名卡你删除了吧」授权）。
　真云 27 张卡里 8 组重名共 22 张 ⇒ 每组留 1 张、**软删 14 张**（`_delete` 分支 → `is_deleted=true`，
　历史版本不物理删，**可恢复**）。
　删前四项核查（少一项就可能删错）：① 重拉真云确认最新（与 R915 快照逐卡一致）；
　② 🔴 **「滑肉」`cc_mxbg9rf9bdsz` 被套餐「双人餐」引用 ⇒ 必须保留**；
　③ `shop_dish_mapping` 实测 0 条，无悬空引用；④ **销量表按 `dish_key`（菜名）记账，不是 card_code**
　⇒ 每组留一张同名卡销量就不丢 —— 这是能安全删的根本原因。
　删后复验：13 张 / 零重名 / 双人餐成本仍 10.71 元 / `unmatchedCount=0`。
　⚠️ **成因查清但不下结论**：`created_at` 呈「三轮、每轮 6 道、间隔约 1 秒」⇒ 是**脚本批量建卡跑了三次**
　（R913 期间），**不是老板连点**（连点是毫秒级）⇒ 本轮只清历史测试残留，**不声称修好产品缺陷**。
　仍存疑点：`subpkg/biz/card/edit.js:2401` 幂等键 `'cc_' + Date.now()` 每次重取，跨页面各存一次会生两张同名卡。
　规划见 `review/PLAN_2026-12-14_R918之后.md`（A 只有李老师能做的真机验收 / B 缺数据的上期对比 / C 我能做的幂等键与撤销覆盖面）。门禁 363/363。

R919 真机验收（2026-12-14，`c78a1df`，dev 已推）：**模拟器 + 真云**跑通，36/36。
　通道：开发者工具自动化 ws `127.0.0.1:9430` + 逻辑层 `wx.reLaunch`（`mp.reLaunch` 因 pageMeta 恒 null 全死）。
　① **R917 别名闭环真机验通**：展开专业项 → 填别名 → 真调 `saveCostCard` →
　 真云读回 `aliases=["本店别名菜"]` 确实落库 → 重进编辑页别名回显 → 软删测试卡。
　 这条「填→存→重进→还在」是 R917 的核心承诺，此前只在本机 node 里验过。
　② R919 外卖移除真机确认：`takeaway=null` / 未匹配无平台标记 / `takeawayFoldOpen` 无 / `totals=null`。
　③ R918 删卡复验：13 张 / `dup_names=[]`。
　⚠️ **只到模拟器**：手机上的触摸手感、字体渲染、真机性能仍验不了。
　⚠️ **发现一个设计后果（不是缺陷）**：别名入口藏在「展开专业项」后（`showMore=false` 不显示，
　 R917 有意如此避免首次建卡负担）。老板从「N 道菜名对不上」点进来补别名时，得先找到那个展开按钮。
　报告 `review/R919_真机验收报告.md` + `review/evidence/r919_realdevice/`。

**未完成（产品未稳定，不碰上线）**：
- 小程序**整体重跑一遍**（李老师发起，逐页走查、该修就修）——机器可查部分已扫完，**真机逐页走查仍待李老师**
- 真机测试、外部销量样例（美团/京东）；按钮无反馈的静态与导出链路排查已完成，真机手感仍需验证
- 功能微调（李老师边测边提）
- 上述补齐 → 重新评审 → 明确授权窗口 → 才重走第 5 节 B 流程

**已叫停**：prod 全量部署停在 13/61（0 失败），prod 残留 13 函数无流量；`ACTIVE_ENV` 仍 dev、未提审，线上用户全程不受影响。

---

## 8. 命令速查

```bash
# 「我要调试小程序」→ 先核验 DEV 模式（7 项单源，只读）
npm run dev:mode
npm run dev:mode:ensure   # 仅当 ACTIVE_ENV 被误切时用；自动备份 + 守卫

# 门禁（必跑）
node verify_all.js

# dev 部署
npm run deploy:test:dry
npm run deploy:test

# prod 部署（仅在明确授权上线后；需 main + clean + tag）
npm run deploy:prod:dry
npm run deploy:prod

# 切环境后守卫
node tools/check_env_ready.js

# git 推送（SSH 443 正解）
git -c url."ssh://git@ssh.github.com:443/".insteadOf="git@github.com:" push origin dev
```

---

## 8.A 打包体积与 ignore 约定（R896nzk 2026-12-08 立）

**微信官方限制**（cli 按 1024 进制显示）：主包 ≤ 2 MiB · 单个分包 ≤ 2 MiB · 主包+全部分包 ≤ 20 MiB。

**🔴 仓库已有权威守卫：`tools/check_pack_size.js`（R182，13 断言，已在 `verify_all` 里跑）。**
它按源码级体积核算，比编译后保守。**体积问题先看它，不要拿仓库外的临时脚本估算。**

**当前实测（两种口径，都合规）**：

| 口径 | 主包 | subpkg/tools | subpkg/biz | 总包 |
|---|---|---|---|---|
| 门禁源码级（`check_pack_size.js`） | 1.370 MB / 预算 1.9 MB | 0.546 MB | 1.092 MB | 3.008 MB / 20 MB |
| CLI 编译后（`cli preview` 输出） | 1.238 MiB | 0.259 MiB | 0.486 MiB | 1.983 MiB |

### 🔴 三条别踩

1. **`prefix "_"` 已覆盖所有下划线开头的东西**，`_归档_过程件_*`、`_terms_head_tmp.js`、`_mut_*.py` 都**不进包**。别再单独加 folder/file 条目——那是冗余配置，只会让 ignore 清单越来越长（豆包 2026-12-08 裁定）。
2. **`folder: "tools"` 只排除根目录 `tools/`**（门禁脚本），**不影响 `subpkg/tools/` 分包**。别看到 ignore 里有 `tools` 就以为分包被排了。
3. **以 `tools/check_pack_size.js` 与微信 CLI「代码包依赖分析」为准**，本地临时脚本只做辅助，且必须实现 `folder/file/suffix/prefix/glob` 全部规则类型。

### 2026-12-08 的教训（别再犯）

出码后我用仓库外的旧脚本 `_pack_calc.py` 估算，报「7.63MB 擦边」，差点让李老师去加两条**根本不需要**的 ignore。两处错：

1. 旧脚本**漏实现 `prefix` 规则** ⇒ 把已忽略的 `_归档`(4.15MB) 算进包；
2. 把 CLI 的 **TOTAL（总包）** 当成**主包**体积 ⇒ 假擦边。

**而仓库里的 `check_pack_size.js` 一直是绿的**——权威判据就在手边，我却没用。**结论：体积告警先跑 `node tools/check_pack_size.js`，它红才是真红。**

---

## 9. 索引与记忆

- 执行细节：`review/RUNBOOK_prod上线执行手册_2026-12-03.md`（注意过时数字以本文件为准）
- 越界教训与两家裁定：`review/PLAN_2026-12-03_R872_上线动作越界复盘与两家裁定.md`
- 双号破案：`review/PLAN_2026-12-03_R870_双号cikey全通与账号迷局破案.md`
- 轮次编号：`review/ROUND_INDEX.md`（CURRENT / NEXT）
- 长期记忆指针：工作区 `.workbuddy/memory/MEMORY.md`、用户级 `~/.workbuddy/.../MEMORY.md`
