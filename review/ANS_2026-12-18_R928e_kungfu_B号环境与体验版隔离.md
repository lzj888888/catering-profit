HTTP 200
## 逐条结论

---

### 1. 建不建第二套云环境？

**选方案 B：窗口 1 先在 prod 做，窗口 2 结束后再建 test 环境。**

现在的 prod 是空库（无真实用户），等效于一个干净的测试环境。窗口 1/2 结束、开关翻开前建 test，时机刚好：有了真实业务逻辑的参照，test 库结构可以一次对齐，不用建两遍。

代价：窗口 1/2 的测试订单写进 prod 真库。用「测试店」隔离（见第 3 条），可控。  
风险：如果你在开关翻开前忘了建 test，以后每次迭代都拿 prod 当测试场，积累脏数据。**所以"翻开收费开关"和"test 环境建好"必须捆绑为同一次发布的前提条件，写进 deploy checklist，不能靠记。**

---

### 2. env.js 路由方案

**用 AppID + envVersion 自动路由，不手工改 ACTIVE_ENV。**

```js
const { appId, envVersion } = wx.getAccountInfoSync().miniProgram;
const ENV_MAP = {
  'wx33c110...': { develop: 'dev',  trial: 'dev',  release: 'dev'  },
  'wxe6e6e7...': { develop: 'prod', trial: 'test', release: 'prod' },
};
export const ACTIVE_ENV = ENV_MAP[appId]?.[envVersion] ?? (() => { throw new Error('env routing failed') })();
```

test 环境建好前，`trial` 临时映射 `prod`（现状），建好后改为 `test`，改一行代码。

机器守卫：在 `deploy:prod` 脚本里加一步校验——读 `project.config.json` 的 `appid`，如果不是 `wxe6e6e7...` 直接 exit 1。防止把 A 号代码部署到 B 号环境。手工改 `ACTIVE_ENV` 没有任何校验，早晚串库。

---

### 3. 虚拟支付能不能在 test 环境测？

**这是 brief 里最大的想当然：同一 AppID 下新建第二套云环境，虚拟支付回调（xpayNotify）的 notify URL 配置是 AppID 级的，不是云环境级的。** 微信官方文档和虚拟支付控制台只允许为一个 AppID 配一条回调地址。test 环境的云函数无法独立接收 xpayNotify 回调。

**结论：真支付联调只能在 prod 做，没有绕路。**

隔离方案：
- 建一个 `test_shop_id`（如 `SHOP_TEST_001`），所有测试订单挂这个 shop_id。
- 窗口 1/2 结束后，对这个 shop_id 下的所有订单批量退款（微信后台），然后软删（`is_deleted: true`）。
- 在 `shop_entitlement` 和 `shop_diagnosis_credit` 里给 test shop 加 `is_test: true` 字段，正式版查询时过滤掉，报表不计入。

test 环境建好后，它承载的是**代码逻辑回归**（数据库读写、业务规则），不是支付链路。支付联调永远在 prod 做，测试店隔离。

---

### 4. 窗口 1 可照做清单

**部署前（李老师操作）**
1. 微信云开发控制台 → B 号 prod 环境 → 确认环境变量 `WX_XPAY_OFFER_ID` / `WX_XPAY_APPKEY` / `WX_XPAY_ENV` 已填，`WX_XPAY_ENV` 值为 `cater-prod-d8ghfpb540d516bed`。
2. 虚拟支付控制台 → 核对测试 1 元 SKU 的 `offerType` 是 `1`（消耗型），道具状态"已上架"。
3. Git 确认在 main，`git status` 干净，打 tag：`git tag v0.window1-start`。这是回滚锚点。

**部署（AI 辅助执行）**
4. `npm run deploy:prod`（脚本校验 appid = wxe6e6e7... 通过后继续）。
5. 云开发控制台确认 61 个云函数全部部署成功，版本号一致。

**联调（李老师真机）**
6. 微信开发者工具 → B 号 → 上传代码 → 生成体验版二维码，真机扫码进入体验版（`envVersion = trial`，自动连 prod）。
7. 进套餐页 → 选 1 元 SKU → 拉起 `wx.requestVirtualPayment` → 确认支付。
8. 检查 prod 库：`orders` 有记录，`shop_entitlement` 该 test shop 已解锁，`shop_diagnosis_credit` 余额正确。
9. 切换 test shop → 确认另一个店的权益**未变化**（隔离验证）。
10. 选 19.9 SKU → 重复 7-8 → 进报告生成流程 → 验报告可正常展示。
11. 微信商户后台对 1 元订单发起退款 → 验 `shop_diagnosis_credit` 余额回收。

**清理与锚点**
12. 所有测试订单软删（`is_deleted: true`），test shop 标记 `is_test: true`。
13. 打 tag：`git tag v0.window1-done`。
14. 若任何步骤失败：`git revert` 到 `v0.window1-start`，重新部署云函数，不改数据库结构（软删已经是安全的）。

---

### 5. 正式上线后的迭代规则

规则，不是口号，必须能机器执行：

| 场景 | 规则 |
|------|------|
| 日常开发 | 只在 A 号（dev）写码、测试 |
| B 号体验版回归 | 代码改动合并 main → `npm run deploy:prod` → 上传体验版 → 扫码回归 → tag |
| 正式发布 | 体验版 tag 存在 + deploy checklist 全勾 → 微信后台提审 → 审核通过后发布 |
| 回滚 | 找上一个 release tag，git revert，重新部署云函数，30 分钟内完成 |
| test 环境同步 | 每次正式发布后，同步 prod 库结构变更到 test（写进 deploy checklist） |

deploy checklist 是一个 markdown 文件提交进仓库，每次发布前必须创建 PR 勾完才能合并 main。不靠人记，靠文件。

---

### 6. 有没有比建第二套环境更简单的方案？

**没有同等安全的替代方案。**

方案 C（白名单 + 测试店 + 开关）的致命问题：test 环境缺失后，每次迭代的体验版回归都在 prod 上制造脏数据，时间久了测试订单和真实订单混在一起，报表和权益计算都会受干扰。软删只是推迟问题，不解决问题。

test 环境的一次性建库成本：约 2 小时（云开发新建环境 → 跑 `initDb` → 导入种子数据 → env.js 改一行）。这是有边界的一次性投入，不是持续负担。

---

## 指出 brief 里的错误想法

1. **「体验版和正式版天然隔离」——错。** 两者跑同一套云环境和数据库，体验版的写操作完全真实。
2. **「建 test 环境很简单，可以现在就建」——想当然。** 现在建意味着窗口 1/2 要在 test 环境调通支付——但支付回调不支持按云环境路由，所以 test 环境根本接不到 xpayNotify，白建。先做支付联调，再建 test，顺序不能颠倒。
3. **「手工改 ACTIVE_ENV 上传前检查一下就行」——不够。** 1 人团队最容易在疲劳时漏掉手工步骤，串库后果是订单和权益污染。自动路由 + 脚本校验才是不靠人记的机制。
---DONE---
