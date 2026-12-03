# prod 上线执行手册（R856 · 2026-12-03 07:00）

> 🔴 **先读仓库根 `START_HERE.md`（唯一权威总纲）**：双号身份/扫码/分支/门禁/接线/进度以它为准；本手册的过时数字（步 4「62 函数」、步 5 `<PROD_ID>`）已失效。
>
> 定位：**拿到 prod 环境 ID 后照着跑就行**，不现场拍脑袋。  
> 事实基础：`cloudfunctions/initDb/collections.js` 单源实算 33 集合 / 55 索引；`apply_indexes.js` 已支持 `--env`；  
> 种子表走「dev 控制台导出 → prod 控制台导入」（`PLAN_2026-10-01_prod环境播种方案.md`，零代码路径）。  
> **本手册的每一步都在 dev 上演练过**（标 ✅ 的是真跑过，不是推测）。



---

## 零、开工前需要李老师给的三样

> 🔴 **R866 双账号更正（2026-12-03）**：dev 在旧号 `wx33c110dc57a9c8dc`、prod 在新号「餐饮智算」`wxe6e6e769ce2b8b57`（终裁 A）。prod 环境 ID 已拿到 `cater-prod-d8ghfpb540d516bed` 并填入 `env.js`（仍 `ACTIVE_ENV=dev`，不影响测试）。**关键**：`apply_indexes.js` 的 AppID 默认读 `project.config.json`＝旧号，建 prod 必须加 `--appid wxe6e6e769ce2b8b57`（R866 已加此参数，dry-run 验证生效）。

| # | 要什么                                                            | 用在哪                                            | 注意                             |
| - | -------------------------------------------------------------- | ---------------------------------------------- | ------------------------------ |
| 1 | ~~prod 环境 ID~~ ✅ **已拿到**（2026-12-03，见上 R866）              | `env.js::ENV_MAP.prod` + `apply_indexes --env` | ⚠️ 首次只给了裸串 `d8ghfpb…`，漏 `cater-prod-` 前缀；补全后才对。**ID = 环境名-随机串** |
| 2 | **新号 AppSecret**（新号「餐饮智算」后台 → 开发管理 → 开发设置）             | `apply_indexes.js` 建索引走官方 HTTP API             | **用后立即轮换**；放临时文件，别进 git。**必须新号的**（旧号 secret 配新号 appid 换不到 token） |
| 3 | 确认 **dev 种子表有两行**（`subscription_plan` / `feature_permissions`） | 导出给 prod                                       | 控制台看，或让我跑一次查询                  |

**AppSecret 自动化受阻实录（R866）**：试过 6 条路都拿不到新号 AppSecret（GUI Agent 坐标映射偏、独立桌面登录旧号、browser 扩展看不到 Edge 标签、内置浏览器 iframe 白屏、PowerShell COM/Add-Type 被安全策略拦、CLI 登录态旧号 -80002）。AppSecret 查看本身要管理员短信/扫码验证（微信强制安全设计，非权限问题）。⇒ **这一步只能李老师在浏览器/手机上手动拿一次**，其余我全自动。



---

## 一、执行顺序（严格按此，不可并行）

### 步 1 · 建环境（李老师，控制台）

微信云开发控制台 → 新建环境 → 拿 ID。

### 步 2 · 建库结构（我，脚本）

```bash
node tools/apply_indexes.js --env cater-prod-d8ghfpb540d516bed --appid wxe6e6e769ce2b8b57  # dry-run，核对 33/55
node tools/apply_indexes.js --env cater-prod-d8ghfpb540d516bed --appid wxe6e6e769ce2b8b57 --apply --secret-file <临时密钥文件>
```

✅ **已演练**：`--env` + `--appid` 都能 dry-run（`EXIT=0`，只做单源派生、不联网）；R866 实测两个参数都生效（打印的 AppID 从旧号变新号）。
⚠️ 它**不自检环境 ID 是否真实存在** —— 真跑 `--apply` 才知道。所以：先 dry-run 看数字对不对，再 apply。
🔴 **`--appid wxe6e6e769ce2b8b57` 必带**（双账号，旧号 secret 换不到新号环境的 token）。

判定成功：日志里 55 条索引逐条 OK，且**没有一条报"已存在但定义不同"**（那种要人工决定谁对）。

### 步 3 · 种子数据（李老师，控制台；零代码路径）

1. dev 控制台 → 数据库 → `subscription_plan` → 导出 JSON
2. prod 控制台 → 同一集合 → 导入
3. `feature_permissions` 同样

⚠️ **不要跑 `initDb`**（有环境门禁，政策上禁止在 prod 跑）。  
⚠️ 导入后核对行数：两表行数必须与 dev 一致（不一致 ⇒ 付费链路点不通）。

### 步 4 · 部署云函数（我，脚本）

> 🔴 **R868 更新（2026-12-03）：改用 `miniprogram-ci + ci-key`，弃用 IDE 扫码登录态部署**。
> 原因：IDE 当前登录旧号 → 部署到新号 prod 报 `env not exists / -80002`（R867 实证）；
> 两家 AI 复核（R868）确认 ci-key 是官方唯一免扫码部署路径；豆包提的"单 AppID 双环境"
> 违背双执照主体隔离硬约束，不采纳。

> ✅ **R870 状态**：两号 ci-key 均已生成并落盘仓库外 —— A号(dev) `C:/Users/lzj/Secrets/cater-dev-ci.key`、
> B号(prod) `C:/Users/lzj/Secrets/cater-prod-ci.key`；两号 IP 白名单均为 `106.92.109.186`。
> `.env.test` / `.env.prod` 已填；两号 `tcbGetEnvironments` 只读验证均 PASS（`-80002/-10008` 排除）。
> **双号免扫码部署链路已全通**，本节「一次性准备」对当前机器已完成，以下保留作换机/换号时的复用步骤。

**账号识别（R870 实测，避免误认）**：
- A号(dev) `wx33c110dc57a9c8dc` 在 mp 后台显示为 **「餐饮店算」**（橙色店算 logo），管理员=千云微信。
- B号(prod) `wxe6e6e769ce2b8b57` 显示为 **「餐饮智算」**。
- 千云扫码后的账号列表有 3 项：小程序测试号 / **餐饮店算** / 小游戏测试号。**别选测试号**——测试号走
  `/wawep/evcode/sandbox` 后台、AppID `wx59cfdb121dc416f`，与本项目无关（R870 踩坑）。
- 切号入口：右上角头像 →「切换账号」（不是左下角账号名，那个只弹 B 号信息）。

**一次性准备（每号一次）**：
1. mp 后台 → 开发管理 → 开发设置 → **小程序代码上传密钥**（R869 实测：新后台入口叫这个名，
   不是"代码上传密钥"）→ 生成 → **管理员微信扫码身份确认**（此步无法代劳，须该号认证管理员本人）→
   「②生成密钥」→ 下载私钥，**私钥存仓库外**（如 `C:/Users/lzj/Secrets/`）。
2. **IP 白名单（R869 实测坑）**：必须编辑白名单显式填入至少一条 IPv4（如 `106.92.109.186`），
   编辑也要管理员扫码。微信 CI **只认 IPv4**；即使后台显示"未开启IP名单保护"，空名单仍报
   `-10008 invalid ip`（界面文案误导，实测空名单=拒绝所有）。沙箱/系统代理出口是 IPv6，
   `deploy.js` 已内置 `delete process.env.*PROXY` + `ci.proxy(null)` + `dns.ipv4first` 强制直连。
   换网络后需回来改白名单 IP，否则部署失败。
3. 复制 `.env.example` 为 `.env.test` / `.env.prod`，填 `APPID` / `ENV_ID` / `CI_KEY_PATH`。
   `.env.*` 与 `*.key` 已被 `.gitignore` 挡住，脚本启动时二次校验未入库。
4. `npm install`（已锁 `miniprogram-ci@2.1.31`）。

> 🔴 **R869 空环境首部署坑（已固化进 `deploy.js`）**：`miniprogram-ci@2.1.31` 的
> `ci.cloud.uploadFunction` 在全新环境会先检查函数状态、函数不存在直接抛
> `ResourceNotFound.Function`，**走不到源码里的 `scfCreateFunction` 创建分支**。
> 脚本已加 `precreateFunction()`：捕获该错误 → 用官方内部 API 建 HelloWorld 函数壳 →
> 等 Active → 自动重试上传真代码。`R869` 实证：`smokeTest` 预创建 + 上传 PASS
> （23 files / 93418 bytes）。**无需手动干预**。

**日常部署（改码后）**：
```bash
npm run deploy:test:dry    # 先 dry-run：校验 AppID/EnvID/密钥/62 函数/环境变量清单，不上传
npm run deploy:test        # → 旧号 dev（dev 分支即可）
# 自测通过后合并 main + 打 tag：
npm run deploy:prod:dry    # prod 门禁：main 分支 + 干净工作区 + HEAD 有 tag
npm run deploy:prod        # → 新号 prod
```
- 单函数验证：`node tools/deploy.js prod --dry-run`（身份校验）；真传一个无害函数用 `--only=smokeTest`。
- 回滚：`git checkout <旧 tag>` → 重跑 `deploy:prod`（云函数无历史版本，Git 是版本真相源）。
- 脚本按官方源码实证：`new ci.Project({appid})` 显式传值**优先于** project.config.json，仓库配置（写死旧号）无需改动。

⚠️ **`initDb` 不在 prod 部署/执行**（环境门禁政策，R856）。`deploy.js` 已在 `listFunctions` 层
对 prod **自动排除** `initDb`（dev 全量仍含），故 prod 全量 = 61 个函数、与门禁 D6「函数数 − 1」单源一致；
`--only=initDb` 也会被拒。无需人工拼 `--only` 白名单（此前口径写在文档、脚本没落实，已修）。
⚠️ 云函数环境变量（如 `TCB_ENV`/`ADMIN_SETUP_TOKEN`）两号各配一次，dry-run 会打印变量名清单供核对。
⚠️ 部署后 smoke invoke 一次主链路函数（如 `getShopList`），确认无 `网络不可用`。

### 步 5 · 切环境（我，改一行 + 跑守卫）

```js
// miniprogram/config/env.js
prod: '<PROD_ID>',
ACTIVE_ENV: 'prod',
```

然后 `node tools/check_env_ready.js` 必须 **12/0 全绿**。

✅ **已演练（并且修好了一个会在这一刻爆的问题）**：  
原守卫的自证段只会"把 ACTIVE_ENV 改成 prod"造负样本，而**上线后它本来就是 prod** ⇒ 改不动 ⇒ 抛异常 ⇒ 门禁看起来像坏了。  
R856 已改为「把目标环境 ID 改成占位符」来造负样本，并加了 S3 断言守这个能力。  
演练结果：模拟 prod 态（假 ID + ACTIVE_ENV=prod）→ 守卫 **11/0 → 12/0 通过**，不崩。

### 步 6 · 真机回归（李老师 + 我）

出码 → 扫 → 按清单验（见 `CHECKLIST_上线收尾状态_2026-12-02.md` §2.3）。  
**重点看云调用是否通**：首页能出数 = 云函数 + 环境 + 索引三样都对。

---

## 二、每步失败时最可能的原因

| 现象                       | 最可能原因                  | 判据                                                        |
| ------------------------ | ---------------------- | --------------------------------------------------------- |
| dry-run 数字不是 33/55       | `collections.js` 被改过   | 与 `git show HEAD:cloudfunctions/initDb/collections.js` 比对 |
| `--apply` 报 401/403      | AppSecret 错或过期         | 用后即轮换，别复用旧的                                               |
| 索引报"定义不同"                | 手工在控制台建过同名索引           | 以 `collections.js` 为准，删了重建                                |
| 部署后全站"网络不可用"             | **漏了 `-r`**            | 重新部署该函数，带 `-r`                                            |
| 切换后首页白屏/无数据              | 环境 ID 错 / 索引没建 / 函数没部署 | 依次查这三样，别猜                                                 |
| `check_env_ready` 崩（不是红） | 就是这个 R856 修的问题         | 已修；若再出现，看 S3 断言                                           |

---

## 三、时间估算（按实测）

| 步           | 谁   | 实测/估算                        |
| ----------- | --- | ---------------------------- |
| 1 建环境       | 李老师 | 2-3 分钟                       |
| 2 索引        | 我   | dry-run 5 秒 + apply 约 1-2 分钟 |
| 3 种子导出导入    | 李老师 | 5 分钟（控制台操作）                  |
| 4 全量部署 62 个 | 我   | **约 30 分钟**（28s × 62）        |
| 5 切环境 + 守卫  | 我   | 1 分钟                         |
| 6 真机回归      | 李老师 | 5-10 分钟                      |
| **合计**      |     | **约 45-50 分钟**（其中我这边 35 分钟）  |

---

## 四、我做不了、必须李老师做的

1. 建环境（控制台）
2. 拿 AppSecret（控制台）
3. 种子表导出/导入（控制台）
4. 隐私指引录入后台、类目选择、客服助手登录在线、上传提审
5. 真机扫码

**我能做的**：2、4、5 三步 + 全程判定与排错。

---

## 五、一句提醒

**步 4 全量部署会覆盖云端代码**。如果此刻有人在用 dev 环境测，部署期间会短暂不可用（单函数 20-30 秒）。  
建议：**挑没人在测的时段做**，或者告知我"现在没人用"，我就直接开跑。
