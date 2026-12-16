# 店算·盈利分析 — 项目长期记忆（curated，跨会话索引）

## 审计基线
- **2026-11-14 M2/M3 独立交叉审计**（engine-truth-audit）：真实引擎锚点 **59/59** 全过；8 守卫 **391 断言全绿**（m2_semantic_diff14 / biz_preset42 / m3_engine_parity25 / m3_decision23 / m3_margin_bands15 / takeaway_actual44 / m2_reverse_rent23 / m2_matrix191）；变异回灌 2 处转红证非假绿（M2 保本 ÷→×、marginBand HIGH 60→50）。**未发现新真缺口**，生产代码零功能改动。证据 `review/evidence/r195_audit_m2m3_engines.js`；报告 `review/AUDIT_2026-11-14_M2M3_交叉审计.md`。
- **R194-A（加权标量通道口径错配）已修复（2026-11-14）**：免费档加权标量分子原为「仅堂食 ranked」、分母为「全渠道 totals.qty」→ 纯外卖店恒 `no_match`、混合店被 `low_match` 抑制。修复：`cloudfunctions/getDishReview/index.js` 改传「堂食+各平台外卖 ranked 合并」的 `allChannelRanked`（分母仍全渠道）。新增守卫 `check_r729` D-①…D-⑤（真实引擎行为 + 源码锁 + 反恒真）。复现脚本 `review/evidence/r196_repro_r194a.js`。
- **R194-A 同根残项已闭合（2026-11-14）**：免费档 `freeTop`（销量 Top10）与 `free_ranked_total`（已建卡数）原先也是「仅堂食 ranked」→ 纯外卖店空榜/已建卡 0。修复：新增 `service.js buildFreeTop()`，**全渠道按 dish_key 合并跨渠道同菜**（纯堂食逐行等价、跨渠道同菜去重不重复），`index.js` 免费档改用之。守卫 `check_r729` E-①…E-⑥（行为+源码锁）；复现 `review/evidence/r197_repro_r194a_freetop.js` 4/4。
- **R730 门禁基线：`node verify_all.js` 全部套件通过、EXIT=0**（2026-11-14，合 main 前的可用基线）。⚠️ 写记忆时**别用「N/N 全绿」这种斜杠计数**——`check_acceptance_counts` 会把它当成验收计数声明（对比的是 `verify_seed_data` 的实算值）从而判红。套件总数以 verify_all 输出为准。
- **R731 真机三条已修（2026-11-14，提交 `7db350f`）**：① 孤岛页无返回出口（判据 `utils/islandBack.js` + 三落地页「回首页」条）；② 沙盘开店投入输入行（`.row-in-wrap.yr` 110→132rpx + input 右内边距 + unit 间距）；③ 成本卡模板套用无撤销（`tplApplied` 标记 + `onClearTpl`，只清配料行、保留菜名/售价、已填单价先确认、模式复位）。行为验证 `review/evidence/r731_verify_fixes.js` 14 项全过（模拟器真跑读 data）。
- **R732 全站摊销开关演练（提交 `c280124`）**：摊销有**三条互不相干口径**——A 台账分期摊销（`shop_amortize` mode='amort'，受 `shop_switch.amortize_switch` 管）、B 沙盘建店投入折算（手填 fen+years，**测算口径不读开关**）、C 一次性投入（mode='lump'，不受开关控制）。引擎/台账/归档快照全对；**4 处呈现层没把开关生干净**已修：导出「摊销来源」表补差异行、导出「减：当月摊销」备注按四态措辞、摊销页标题条件化、录入页摘要分两版。守卫 `tools/check_amort_switch_matrix.js`（48 条，含变异回灌）。
- **R733 库存开关横向排查（2026-11-14）**：库存开关**健康**（引擎双侧对、`profitLabel.hasStockTake()` 三态 basis 比摊销做得扎实、导出跟 `invOn`、切换入口不双向卡住）。但查出月报页两个**功能入口**被开关 gate（`switches.xxxSwitchOn`）⇒ 开关一关按钮消失，且 R732 的 F-⑨ 只验页内按钮、没验**入口可达性**。已修：月报页两入口去 gate + 库存页补「未启用」说明（17 字 `.muted`，不撞折叠线）；守卫补 F-⑪⑫⑬（变异回灌证非恒真）。
- **R735 摊销「结果位」显示口径（2026-11-15）**：李老师二次反馈「开关关了，最上面本月摊销合计还有数值显示」「设备月摊销也显示数值」。取证结论：**钱没被扣**（`effectiveAmortizeFen=0`，两侧利润差正好一整笔）；页面那个数是**台账应摊额**、与开关无关（开/关页面 `totalYuan` 一模一样）。修：页首大数字改 `shownTotalYuan`（关 ⇒ `0.00`，台账额下移附注 `monthTotalOffNote`）；每笔资产「月摊销」**保留**（台账属性）；区块标题分台账口径版。**连带挖出真缺陷**：`getAmortSchedule` 读实时开关、`getLedger` 走归档快照 ⇒ 归档后改开关会让同月两页互相打脸，已给 `getAmortSchedule` 补 `resolveArchiveSwitches`（与 `getLedger/service.js` **正文逐字同源**）+ 出参 `switch_source`。守卫 `tools/check_amort_display_caliber.js`（20 条：H 页首真跑 10 / I 归档 7 / J 变异 3），套件 316→**317**。
- **同一病根已三次换皮**：R732 呈现层漏开关 → R733 功能入口被开关 gate → R735 **结果位**仍报台账额。判断任何新页面时先问一句：**这个位置的数字代表"本月结果"还是"台账事实"？前者必须跟开关走，后者必须留。**

## 🔴 红线 / 易错点（防复发）
- ❌ **`calcSandboxReverse` 不是死路径**：被 `cloudfunctions/savePlan/index.js:92`（保存 `mode='reverse'` 方案写 `snapshot.reverse`）与守卫 `tools/check_m2_reverse_rent.js`（B-⓪…B-⑤）**真实消费**。**绝不可删**——删之打挂守卫 + 生产快照。唯一不可达的是 `cloudfunctions/calcSandbox/index.js:83-85` 前端→calcSandbox 反向入口（前端反向改走矩阵页）；仅可加注释澄清（已加，2026-11-14）。
- ❌ **台账 status 只许 `fixed` / `deferred`**（R730）：`review/evidence/r721_findings.json` 里写成 `open` 等第三种值会**从 L-⑤/L-⑥ 全部完整性规则里静默漏过**（R729b 实际踩过：R3-9 被写成 open，只有 `check_r714_decisions` 的 STATUS_RULE 撞红才暴露）。现已加 `STATUS_VOCAB` 白名单 + 反恒真腿（L-②/L-⑭）。**待办但未修 ⇒ `deferred` + `priority` + `next_action`，不要用 `open`。**
- **轮次编号必须进位**：本轮用掉 `review/ROUND_INDEX.md` 的 `NEXT` 号后，**同一提交**里把 NEXT +1；注释里写 `RNNN` 会触发 `check_auto_queue` N-③/N-④ 撞号判红（R730 实际踩过一次）。
- ❌ **开关的语义是「计不计入利润」，不是「能不能管理台账」**（R732/R733）：`amortize_switch` / `inventory_switch` **绝不可**当成功能闸门或台账闸门——① 不可写成 `<button wx:if="{{switches.xxxSwitchOn}}">` 挡入口（R733 修：月报页两入口开关一关按钮凭空消失，且与录入页不一致）；② 不可挡住「新增资产/填盘点数」（R732 F-⑨：老板想先登记后开就没门）。**正确形态 = 入口常开 + 进去当场说明「未启用，这笔没在算」**。守卫 `check_amort_switch_matrix` F-⑪⑫⑬ 钉住，改回 gate 立即红。
- 🔴 **断言必须覆盖「入口可达性」，不能只验页内**（R733 教训）：R732 的 F-⑨ 断言「开关关闭仍能登记资产」只测了摊销页内部按钮，而**到达该页的门被开关封住**——页内成立、入口不通，等于只验了一半。新增交互断言时先问「用户怎么走到这里」，再问「到了这里能不能操作」。
- **沙盘 vs 月报的口径定位（李老师 2026-11-14 定案）**：**月报必须分毫不差**（正儿八经算月度账、涉及报税对账）；**沙盘是推演性质，只要数据对就行，不做精细**。⇒ 不在沙盘页加「与月报口径不同」之类的会计解释，那会用复杂度换解释、反而让老板不敢用。两处摊销数值**可以不一样且都正确**（沙盘按手填年限折算、月报按台账逐笔摊）。
- **审计纪律**："不采信任何自述、含我方上轮"——动手前用 grep/源码二次核验接线与死路径断言。曾误判线索 B 为死路径，已更正（见报告 §五）。
- **精度纪律**：金额全分整数、中间高精度、净料单位成本 round 到万分、防浮点 `Math.round(x.toFixed(10))`；算不出给 `null`/`red_alert`（fail-closed，不编造）。
- ❌ **`check_text_contrast` 是「黑名单」不是「算比值」**：它只拦 34 个历史坏色（拼字符串写，避免自命中），**新增的低对比色一律漏过**。`#a16207` 在页面真实底色 `#F6F3EC` 上仅 **4.44:1**（AA 门槛 4.5）就是这样过门的。⇒ **改任何 `color:` 前必须自己按真实底色算 WCAG 比值**：页面底 `#F6F3EC`、卡片底 `#FFFDF8`、正文 28rpx≈14px 门槛 4.5:1。R730 已把外卖页 `base-note` 改为 `#9a5c06`（页面底 4.85 / 卡片底 5.29，双过）。
- ❌ **微信系统「←」箭头只在页面栈深度 > 1 时渲染**（R731 实测）：从**分享卡片 / 最近使用 / 微信后台回收后恢复**进入子页面时栈深 = 1 ⇒ 没有箭头，微信只给一个不直观的房子图标；页面自身若无出口 ⇒ 老板被困（李老师原话「好多人不知道怎么返回」）。判据单源 `utils/islandBack.js::need()`（栈深 ≤1，fail-closed），三个**分享落地页**（`utils/shareCard.js::PATH` 全部：m1 `month/result`、m2 `sandbox/index`、m3 `card/index`）都接了「回首页」条，正常路径不渲染。守卫 `tools/check_island_back.js`（25 条，含 E 覆盖面：将来加 m4 漏接会红）。**新加分享落地页必须同步接入，否则 E-① 判红。**
- ❌ **`miniprogram/i18n/terms.js` 有双副本**：`miniprogram/i18n/terms.js` 与 `specs/dev-specs/i18n/terms.js` **必须逐字节一致**（改一份必红：`check_terms_forbidden` T1b + `check_hint_fold` D1）。改完立即 `cp miniprogram/i18n/terms.js specs/dev-specs/i18n/terms.js`。
- **新套件三处一起动**：① 加进 `verify_all.js::SUITES` ② 头注「串联：N 个套件」+1 ③ `specs/dev-specs/★知识存储点_2026-09-10.md` 的 §1.1 一键校验入口 与 「套件数会漂」两行 +1。**且必须 `git add` 新守卫文件**，否则 `[suite-tracked]`（R92）判红「登记了没提交 ⇒ 远端复现不出」。
- **变异回灌**：改坏核心公式/阈值后对应守卫必须转红；回测后 `git checkout` 精确还原，保持 tracked 文件干净。**只验「函数被调用」不够，要钉「赋值来源」**——R735 实测：把出参改回 `swGet('amortize_switch')`（函数照旧被调用、结果被覆盖）时，I-⑤ 仍绿，直到补 I-⑦ 钉住赋值来源才抓住。
- 🔴 **注释里别写「开关键名带引号」的示例**（R735 踩过）：`getShopContext/selftest.js` 的 R298X-J3c 用正则 `switch_key\s*(?:===|:)\s*'([^']+)'` 扫字面，**注释里的示例也会被当成真字面**，判「未登记键」。要在注释里举例就写「开关名字面」不带引号。
- 🔴 **Python 改文本文件必须防行尾翻写**（Windows）：`io.open(p,'w')` 会把 `\n` 转成 `\r\n` ⇒ 整文件 CRLF ⇒ `check_line_endings` 判红（R735 实测 `check_suite_assert_counts.js` 被翻成 464 行 CRLF）。**优先用 Edit 工具**；非用 Python 不可时写 `io.open(p,'w',encoding='utf-8',newline='')`。踩了就跑 `node tools/check_line_endings.js --fix`。

## 模块要点（速查）
- M2 引擎 `cloudfunctions/calcSandbox/service.js`（`ENGINE_VERSION='m2-1.2.0'`）：保本/目标利润/回本周期；红警（综合变动成本率≥100%）保本返回 null。前端 `subpkg/tools/sandbox/index.js` 用 `mode:'forward'|'reverse'` 分治。
- M3 引擎：`cloudfunctions/calcBom/service.js`（宫保锚点净料 0.0333 元）、`utils/takeawayDerive.js`（双口径恒等式 + 反算回带）、`utils/breakeven.js`、`utils/marginBand.js`（HIGH=60/MID=40 全局单源）、`utils/m3Decision.js`。
- 毛利率色阶阈值只在 `utils/marginBand.js` 出现一次，页面一律引用本模块（守卫 `check_m3_margin_bands` 扫 68 文件确认无游离字面量）。

## 上线前统一处理（R926ah · 2026-12-16 挂起）
- 李老师决定：四问（收费细则 / 代码规模 / 代码被爬 / 增长卡顿）的三司会诊结论**先记录、暂不执行**，等小程序调试完成、上线前再会诊一次统一处理。调试期不改 LICENSE / 构建配置 / 性能架构 / 收费页。
- 终裁与 12 条雷区：`review/ANS_2026-12-16_R926ah_三司终裁与下一步.md`；brief 与三家原文同目录 `review/{ASK,ANS}_2026-12-16_R926ah_*`。本文件只留指针，不扩写细则。
- 必须带住的修正：`uploadWithSourceMap` 不进正式包（误报排除）；MIT 改私有无溯及力；只有自动续费协议是审核硬门槛；规模改述「逻辑中型、物理虚高」；卡顿来自 B 端数据累积＋V1 冷启动，不线性来自用户数。
- 待拍板三件：收费模式、是否不开源、主体与结算账户。支付资料 2026-12-16 已填完提交，审核中（不再等银行卡）。

## 导出卡两形态（R896ns 定案，李老师方向变更）
- **克数表**（`template='gram'`，免费，主入口）：给厨房贴灶台，**零价格**。列=原料名（规格）｜用量｜单位，按【主料】【辅料】【调料】分段。
- **含价成本卡**（`template='cost'`，付费，次入口）：给老板/财务，8 列含采购单价/净料单价/行成本+汇总毛利。缺省 template 走 cost（旧入口不破坏）。
- **🔴 口径必标**：整锅模式（calc_mode=2）下 `quantity` 是**整锅投料量**（引擎只把成本÷份数、克数不除，`saveCostCard/service.js:112-121`）⇒ 表头必须写「整锅投料量（一锅出 N 份）」；单份写「每份用量」。**绝不**把整锅量除成单份（真跑证据 `review/evidence/r896ns/batch_semantics_probe.js`）。
- **单位按族**：`base_unit`（克/毫升/个）随卡行快照落库（saveCostCard + syncCostCard 两路径同字段集）；导出 `base_unit` 优先、老数据回落 `baseWordOf(purchase_unit)`。不能用采购单位推（「瓶/箱」是 count 族 ⇒ 会把「生抽15毫升」印成「15个」）。
- **分类手选优先**：`line_kind_source`（manual/auto）。手选 ⇒ 原样用；auto/空 ⇒ 按名推断；旧数据 `!=='main'` 视为手选、`==='main'` 按推断。**四处接缝都不许再兜 `|| 'main'`**（validate / 快照拼装两处 / 落库），否则「未分类」与「明确主料」永久不可区分、自动推断永不生效。
- 守卫 `tools/check_recipe_export.js` **66 断言**；`template` 分流不新增 scope（少一处白名单/文案连带）。

## M3「做活动划算吗」两工具（R896nzf4 重构 / R896nzh 修复 / R896nzi 首屏返工 / R896nzj 7项改造，2026-12-08）
- 拆成两工具、零店铺数据：① 折扣速算窗 `subpkg/tools/promo/index`（选活动→嘣出「这一单实际打几折」）② 独立压力测试 `subpkg/tools/promo/stress`（填现在流水/毛利率/每单金额→7/6/5/4 折并排，含保本、要卖几单、目标毛利反推）。目标毛利额=活动期总毛利、老板自填不预填；每单金额=一单平均收多少（非人均）。
- 🔴 **券的真实让利必须按「每单金额+用券张数」算**（`utils/promoCalc.js::promoEquivalent`，39代100/每单360/2张=6.61折）；券面折扣（3.9折）降级为宣传口径、不参与算账。券缺每单金额 ⇒ 主结果和回本**两段都断路**（`index.js::voucherBlocked`），绝不回落券面给反向结论。
- 保原利润档 = 同档保本额，直接复用 `r.revenueNeededYuan`（同源逐分相等），不走反推函数二次取整；恰好10%毛利判 danger（`<=10`）。
- 🔴 **R896nzi 首屏返工（真机截图打脸）**：上轮 R896nzf4 的大字主结果只做给券类（`showEquiv` 仅 voucher），满减/买赠走老 conv 块 ⇒ 李老师真机看「和以前没区别、满屏字」。改成首屏只留速算窗——回本/赔赚/倒推整段 `wx:if="{{showMore}}"` 默认折叠（`index.js::toggleMore`），intro 缩短、长 hint 收进折叠；首屏 = 一句引导 + 活动形式 + 2-3 输入 + 蓝色大字折 + 两入口。**教训：改 UI 必须模拟器实拍，不能只跑页面桩**。守卫 26→31 断言；全门禁 377/377；模拟器实拍 `review/evidence/r896nzi_promo_lean/01_首屏_满100减30_8折.png`（切满减填数出 8 折、下方留白）。
- 守卫 `tools/check_promo_rebuild.js` 43 断言（页面桩真跑+变异回灌）；`verify_all.js` 377/377。纯前端改动无需部署云函数；未上线。豆包欠费（AccountOverdueError）形式复核待补；真机再确认待李老师重扫码。
- 🔴 **R896nzj 7 项改造（双裁定案，提交 `02ebd17`）**：①**B 页临界保本档动态插入**——`1−毛利率` 不在固定 7/6/5/4 里时插一行，金黄「保本线」，折后毛利恰 0 判「刚好打平」（不能判「卖越多亏越多」，这两句必须分开）；另加「自己填一档折扣」（填 8.5 = 8.5 折，非法值判 bad 不静默当 0）。解决 25% 毛利店四档全「—」的可用性问题。②**「直接打折」改「原价/折后收多少」**——`d=折后价÷原价`，老板知道收多少钱不知道几折，让他填 0.8 是循环论证；熟手保留「我知道折扣直接填」（填 8 = 8 折，`discount>1` 自动折算）。③31 个 placeholder 全改「例：xxx」+ 淡灰小一号（防被误认为已填）。④`cursor-spacing=100`+`confirm-type=done`+`bindconfirm`（收键盘+pageScrollTo 到结果）。⑤A 页删①回本段结果展示（与 B 页 100% 重复），保留三输入+跳转引导。⑥A 页加「**通用保本毛利率 = 折扣率**」零数据结论 + 蓝色按钮跳 B 页。⑦列名「保本流水」→「**要卖流水**」+ 口径说明（是保住原毛利额，不是覆盖房租人工的全成本保本）。
- R896nzj 实拍：25%毛利 ⇒ 7.5折 0%「刚好打平（保本线）」；自定义 8.5 折=11.76%；A 页原价100/折后70 ⇒ 7折+`70÷100`+通用保本毛利率30%。证据 `review/evidence/r896nzj_ui/`。
- 🔴 **R896nzj 教训（8 个坑全是断言/守卫自身问题，无一产品缺陷）**：①加档位后 `rows.length` 断言过期 ②我自己手算错（8.5折折扣率是15%不是20%）③断言范围过宽误伤倒推段同名字段 ④真 bug：wxml 用 `t.promoZheUnit` 但 js 的 t 映射没挂 ⑤**守卫 bug：`attrOf` 用 `indexOf('type="')` 会被 `confirm-type="done"` 截胡**，必须改正则要求属性名前是空白 ⑥取证脚本未登记豁免 ⑦新增 `* 100` 未登记 ratio ⑧断言计数声明未同步。⇒ 以后加 `confirm-type` 类属性要留意解析型守卫。
- 遗留次优点：券缺每单金额空态文案 `promoBackEmpty` 指向不准（用户文案须双裁，首段 `promoEquivNeedAvg` 已给正确指引）。
