// verify_all.js —— 仓库根一键串联校验器
// 运行：node verify_all.js
//       + R729 加权双口径接线守卫（R912b 已随对账页删除，守卫下线）
//       + R727 销量样例事实守卫（tools/check_sales_sample_facts.js，四张平台表在仓 + 粒度/规格实跑解析，防「样例待提供」第三次复发）
//       + R726 算钱口径守卫（R912b 已随对账页删除下线；R714 三件口径原由台账四票机器化：
//         名单 ≡ 落地、E-6 真跑非有限 coverage 抑制、E-1/E-2 文案双副本与上屏、含反恒真）
// 串联：370 个套件（🔴 R1017 新增 material-usage「三司终裁原料级标准理论消耗」9 断言 ⇒ 369→370）（🔴 R978 新增 welcome-card「首次进入欢迎卡」20 断言 ⇒ 368→369）（🔴 R968 新增 demo-page「示范店只读样例」22 断言 ⇒ 367→368）（🔴 R912 新增 cost-clerk「成本录入员·一角色+模块白名单」19 断言 ⇒ 366→367）（🔴 R961 审计补 applyRefund selftest ⇒ 365→366）（🔴 R939 新增 pay-boundary-consistency 25 断言 ⇒ 364→365）（🔴 R928g 新增 report-archive「已生成报告永久可看+退款按单收回访问」13 断言 ⇒ 363→364）（🔴 R928f 新增 env-routing「B号环境 AppID+envVersion 自动路由 + deploy btest 防串库」15 断言 ⇒ 362→363）（🔴 R928d 新增 credit-shop-refund「单次诊断额度按店发放/读取/退款扣回一致性」11 断言 ⇒ 361→362）（🔴 R928c 新增 m1-locked-derived「M1 锁定态派生降级：结论带/趋势/异常/摊完后利润/分享利润 在真实利润 null 时隐藏」14 断言 ⇒ 360→361）（🔴 R928a 新增 diag-tier「诊断页免费简诊/完整报告两层：brief 白名单 + wantFull 不偷扣 + 前端两层渲染」24 断言 ⇒ 359→360）（🔴 R926u 删外卖页销量导入 9 个专属守卫 shape-machine-value / picker-platform / bill-import-gate / import-diagnosis / import-scope-claims / dsi1-page-stub / import-ai-fix / import-guidance / paste-import-page ⇒ 368→359）（🔴 R926o 新增 date-parity-r926o 25 断言 ⇒ 367→368）（🔴 R926n 新增 paste-date-compact8 6 断言 ⇒ 366→367）（🔴 R926m 新增 takeaway-r926m 12 断言 ⇒ 365→366）（🔴 R922 新增 r922-export-inject「CSV 公式注入拦截 + xlsx 文本单元格」14 断言 ⇒ 364→365）（🔴 R921 新增 r921-shared-rules「低毛利/样本不足/待确认判定单源」16 断言 ⇒ 363→364）（🔴 R917 新增 dish-card-index「菜名→卡号索引单源」21 断言 + r917-alias-chain「别名链路端到端」26 断言 ⇒ 361→363）（🔴 R915 新增 dishreview-preview「导入前预览：点导入只预览·点确认才落库」（R915b 补通道分发）27 断言 ⇒ 360→361）（🔴 R914 新增 dishreview-tmap「data.t 只许字符串 · 函数型文案直取 TERMS」⇒ 359→360）（R913aa 新增 dishreview-candidates「砍菜候选池」⇒ 358→359）（R913v 新增 dishreview-edge「四象限极端边界」⇒ 357→358）（R913e 注销卡名预填与自助餐成本录入 2 套件 ⇒ 359→357）（R912c 删营收模块 6 套件 revenue-daily/page/store/manual/manual-index-stub/missing-cols ⇒ 365→359）（R912b 再删 4 套件 r714-decisions / weighted-wiring / consume-dualwrite / r723-p0-fixes ⇒ 369→365）（R912b 删除对账页 6 个套件 m3-recon / recon-page-behavior / consume-derive / material-usage / price-variance / consume-store ⇒ 375→369）（R896nzz 新增 takeaway-net-behavior「外卖净收入页面真跑」26 断言 ⇒ 374→375）（R896nzz 再删 r507-profit-parity「net/gross 切换利润恒定」——只剩 net 单一口径，切换前提消失⇒375→374）（R896nzz 再删 takeaway-settle「到手账双公式守卫」——结算卡片已改成净额直出，双公式前提消失⇒376→375）（R896nzz 删 r85-takeaway「外卖分项171断言」+ takeaway-paste-cases「粘贴用例表」，新增 takeaway-net「外卖只填实收18断言」⇒ 377→376）（R896nzf4 新增 promo-rebuild「活动模块重构：等效折扣+压力测试」21 断言 ⇒ 376→377）（R896nzd 新增 full-chain-audit「端到端全链路审计」37 断言 ⇒ 375→376）（R896nzc 新增 unit-cross-matrix「19×19单位全矩阵」+card-mode-cross「模式/保存/导出交叉」⇒ 373→375）（R896ny 新增 spec-trial「规格试算回填/失效/提示」13 断言 ⇒ 372→373）（R896nx 新增 card-layout-order「编辑页填写顺序+分类可删」16 断言 ⇒ 371→372）（R896nw 新增 aux-season-name「提示认得出葱姜蒜辣椒」22 断言 ⇒ 370→371）（R896nv 新增 aux-money-only「辅料分摊只能金额+提示三态」21 断言 ⇒ 369→370）（R896nr 新增 recipe-card-export「标准配方卡导出+克数表」68 断言 ⇒ 368→369）（R896gl 新增 qty-unit-swap「用量单位守恒」17 断言 ⇒ 367→368）（R896gg 新增 convert-final「换算定稿8条」18 断言 ⇒ 366→367）（R896bb 新增 material-convert-display「换算行显示口径」9 断言 ⇒ 365→366）（R896v 新增 card-stale-tag「成本卡旧价标记」39 断言（单品12+套餐11+当前价9+口径用词6））（R896r 新增 material-tpl-export「原料导入模板导出」17 断言 ⇒ 363→364）（R896q 新增 material-convert-guard「缺换算原料不许进成本卡」10 断言 ⇒ 362→363）（R896j 新增 unit-display「净料成本单位词随原料计量族」16 断言 ⇒ 361→362）（R895 新增 combo-subcard-r895「新建套餐选不上子菜·切套餐补拉」15 断言 ⇒ 360→361）（R893d 第二批 groupon-r893b「堂食对比下线·页面层删除」18 断言 ⇒ 359→360）（R893d 新增 groupon-r893「团购页防算错+防串数+成本提示页面桩」35 断言 ⇒ 358→359）（R888c 下线 share-split「占比拆分参考榜」套件 ⇒ 359→358）（🔴 R887d 新增 dishreview-page-r887「四象限页面 handler 真跑」24 断言 ⇒ 358→359）（🔴 R885b 新增 paste-import-page「粘贴导入页面 handler 真跑」18 断言 ⇒ 357→358）（🔴 R885 新增 paste-import「粘贴导入全链路真跑」27 断言 ⇒ 356→357）（🔴 R883 新增 import-takeaway-roundtrip「导入→覆盖→四象限全链路真跑」32 断言 ⇒ 355→356）（🔴 R881 新增 export-all-scopes「五 scope 云端 main 真跑」34 断言 ⇒ 354→355）（🔴 R880 新增 m3-dishreview-export「页面造表→云函数真跑→真 xlsx 读回」跨月全链守卫 ⇒ 353→354）（🔴 R845 新增 changes-page-stub ⇒ 352→353）（🔴 R838 新增 privacy-authorize-flow ⇒ 351→352）（🔴 R835 新增 error-state-vs-empty ⇒ 350→351）（🔴 R833 新增 cross-shop-ownership ⇒ 349→350）（🔴 R823 新增 breakeven-closure ⇒ 348→349）（🔴 R815 新增 profit-flow-closure ⇒ 347→348）（🔴 R813 新增 verdict-display ⇒ 346→347）（🔴 R808 新增 home-entries ⇒ 345→346）（🔴 R807 新增 showcase-flow ⇒ 344→345）（🔴 R777 新增 redline-sync ⇒ 343→344）（🔴 R765 修归因：343 不是 R758 的结果 —— R758 追加 hub-icons「M3 枢纽页线性图标 + 状态徽标：
//       资源/接线/徽标三面 + 反恒真」是 340→341；R761 追加 promo-three-stage「活动测算第三段 + 代金券实付口径」是 342→343；
//       2026-11-24 R1 追加 pay-flow-contract「订单流水跨函数字段/状态契约」；
//       2026-11-24 R752 追加 consume-derive「耗用核查：理论 vs 实际 恒等式 + 四种算不了必须拦住」；
//       R740 内部一换一：amort-rule-v2 → amort-no-gate；R741 追加 archive-no-fake；R742 追加 amort-invariants；R743 追加 amort-metamorphic；R744 追加 amort-disposal；R746 追加 revenue-missing-cols + bill-prod-sync；R747 追加 net-unit-parity + dsi1-error-channel；R748 追加 db-health-check + import-ext-parity + dishreview-crossmonth；追加 recon-page-behavior；R749 追加 batch5-xpayNotify 虚拟支付发货内核幂等/状态机/分流自测） = 6 个 specs 套件+ 批次0~7 代码自测（batch0/1/2/3/4/5/6/7，
//       含 M1 结果页三态判据守卫 tools/check_m1_result_tristate.js（R298·C1 / #443：未建档月走空态、不挂红带）。
//       含 batch4 六函数补齐 R57）+ 静态路径检查（tools/check_requires.js）+ 页面声明守卫（tools/check_pages.js，R44）
//       + 合规守卫（tools/check_compliance.js，R42）+ 单源派生守卫（tools/check_admincore.js，R50）
//       + 自测形状守卫（tools/check_selftest_shape.js，R66：顶层 IIFE ≤1 / exit 仅在末块）
//       + 幂等覆盖守卫（tools/check_idempotency.js，R73：契约「+幂等」逐函数对照 / 预检早于写的顺序不变量 /
//         登记同源 shopKey / 装饰性 idempotency_key 检出；判据来源 = 契约表本身，不手抄清单）
//       + 建库单源同步守卫（tools/check_schema_sync.js，R74：单源 collections.js ≡ 镜像 init_db.js 的
//         集合与索引清单 / 三份文档里写死的索引计数与逐条对照表 ≡ 单源；字面量解析 fail-closed）
//       + 交接面引用位置守卫（tools/check_handoff_paths.js，R77：协议/手册里的「报告在哪」必须给
//         **可解析绝对路径**且**真实存在**，并显式点名两个同名诱饵；根因=此前从没人验证过那个路径）
//       + 核对单派生守卫（tools/gen_index_checklist.js --check，R79：**整份**派生件重算逐字比对，
//         含剥 BOM + CRLF 归一 + 末尾空白归一；根因=核对单此前不在任何守卫扫描面内，
//         改单源却不重跑 ⇒ 它会静默停在旧计数，而全套 56 个套件全绿）
//       + 已证伪短语守卫（tools/check_stale_claims.js，R85：**已证伪的说法必须带上下文标记**，
//         政策类须带政策标记；按**概念**而非句式命中 ⇒ R84 那种「同一概念换了说法」不会再漏。
//         根因=R60/R77/R82/R84 四次都是审定式断言的时效性没人守、且四次都靠人 grep）
//       + batch7 前端工具套件（tools/selftest_batch7.js，R55 移入 tools/ 以免随小程序包发布）
//       + 状态陈述矛盾守卫（tools/check_stale_status.js，R109：小节标题说「待修/待办」而同节正文
//         已说「已闭环/已修复」⇒ 转红；扫**活文档面** specs/，review/ 为历史档案只作弱面明示。
//         根因=core/13 事项闭环后只改正文、标题/页脚停在旧时态，而同族 16 例全是**数字**漂移、
//         无一是**时态**漂移 ⇒ 用结构判定而非短语表；含 5 组正负样本互证 + 2 道自失效护栏）
//       + 外卖段规范口径守卫（tools/check_waimai_spec_sync.js，R114：规范 ModuleA §A.11 明文声称
//         「严格取自代码单源」的两处**文档抄代码**派生面 —— 平台名与顺序 ≡ terms.js 外卖 items、
//         营销项 key/显示名/顺序 ≡ collections.js 营销项，逐项有序双向比对；
//         根因=round84 新落规范时新增了这两处派生面，而 R110 只守三份代码副本、**根本不看规范正文**）
//       + 金额框同行守卫（tools/check_amount_input_row.js，R119：金额输入框被**同层**的按钮/字段名挤窄 ——
//         李老师真机反馈已三次（09-20 其他收入细项 220rpx / 09-21 堂食分项 240rpx / 09-22 外卖分项 181.7px），
//         前两次只在 wxss 留注释禁令、**零机器判据** ⇒ 新页面照抄旧写法即复发。判据=val-input 不得与 button 同父）
//       + 外卖账单「粘贴形态」用例表守卫（tools/check_takeaway_paste_cases.js，R120：同族病第 24 例 ·
//         **静默算错钱第 3 例** —— extractPaste 的合计护栏写在**行**上，只在「标签与金额同行」时生效；
//         账单常见的「合计」⏎「7140.00」（标签一行、金额下行）护栏完全不触发 ⇒ 合计被当明细加进去，
//         4380+2760+7140 = **14280（翻倍）**且界面照旧提示「已提取并填入」。
//         前两例（R85 firstNumber 截断 / 账期列被当金额）都只改了**一处正则**、所以第三例照旧复发
//         ⇒ 本轮把**账单形态**钉成用例表（tools/paste_cases.js 单源 28 条）并常驻双向校验：
//         有明细 ⇒ 只按明细求和（合计必须排除，两种形态都要排除）；只有合计 ⇒ 兜底填入并换提示）
//       + 费用项清单口径守卫（tools/check_expense_item_seed.js，R121：费用项清单散在**四处副本**
//         —— 云函数种子 `SEED_EXPENSE_ITEMS` / 原型副本 `prototype/init_db.js` / 前端单源
//         `terms.js::ledger.expense` / 术语副本（后者已由 batch8b K11 守逐字一致），另有规范 §A.2
//         人读面。收入侧 2026-09 已被 R110 守上，**费用侧此前零守卫**（R110 的扫描面只解析
//         SEED_INCOME_ITEMS）⇒ round97 按规范 A.2 给营销段补 3 项时才暴露该洞：任一处副本被单独
//         改动都不会有套件转红。判据＝云函数种子 ≡ 原型副本（key|名|类|sort 逐项保序）+
//         前端 terms.expense ≡ 种子（逐 category、项名、保序）+ 规范 §A.2 营销表 ≡ 代码 marketing
//         （集合双向）+ 下界护栏（总项数 ≥ 20 / 每 category ≥ 2））
//       + 全仓 .js 语法编译守卫（tools/check_js_syntax.js，R122：**每个受管 .js 至少能被引擎编译一次**，
//         用 `vm.Script` 同进程编译 675 个文件、不执行不 spawn）。
//         根因=round97 T1 把 `subpkg/biz/month/input.js` 的 require 解构**拆成两条**（第 13 行已 `}` 收尾、
//         第 14 行又接一段）⇒ 微信出码 `Unexpected token (14:32)`、**小程序根本起不来**，
//         而门禁当时报 **94/94 全绿**：check_requires 只查「require 路径**存在**」（存在 ≠ 可编译），
//         全部 selftest/check_* 都是**文本级 grep**，而前端 `pages/`+`miniprogram/` **无任何套件 require**
//         ⇒ **前端语法是零覆盖区**，事故正落在那里。
//         首发即抓到 `tools/apply_indexes.js`：块注释里写下 glob 形态的「通配符星号紧跟斜杠」，
//         **提前闭合了块注释** ⇒ 该建索引工具自 2026-09-17 起**一直编译不过、根本跑不起来**而无人知。
//         扫描面＝仓根 + miniprogram/pages/utils/cloudfunctions/tools/specs；
//         排除面**显式声明**（node_modules/.git/.workbuddy/review —— review 是历史归档面，
//         存有变异期故意写坏的脚本快照）；两条下界护栏（文件数 ≥ 400 + 六个锚点文件必须命中）
//         防扫描面被悄悄写窄）
//       + WXML 结构完整性守卫（tools/check_wxml_structure.js，R123：**WXML 不得把属性暴露成文本**）。
//         根因=round97 T1 的**同一支插入脚本**在把 input.js 的 require 拆成两条（R122 记）之后，
//         **同一轮**又把 subpkg/biz/month/input.wxml 的金额 <input> 从**属性集合中间**用 `/>` 收掉
//         ⇒ 其后的属性行失去归属、成了文本节点；而 WXML 的文本节点**仍会插值 {{}}**
//         ⇒ 真机屏上是**求值后**的 `data-gidx="0"` / `disabled="false"`（所以像"英文报错"
//         却看不到双花括号）。缺口：95 个套件里**没有任何一条读 .wxml** —— R122 只覆盖 .js，
//         前端页面结构此前零机器判据（真机页面只在模拟器里跑）。
//         判据 A＝裸属性行（该行形如 attr="…" 而**上一非空行以 > 或 /> 结尾** ⇒ 属性无归属）；
//         判据 B＝标签配平（骨架化抹 `{{…}}` / `<!--…-->` 后单趟 tag 栈：未闭合 / 错配 / 缺 > 均判红）。
//         骨架化时**保留换行**⇒ 报出的行号与源文件一致、不漂移；
//         下界护栏＝文件数 ≥ 10 + 四个锚点页面（含事故现场 subpkg/biz/month/input.wxml）必须命中）
//       + 页面术语键「引用即存在」守卫（tools/check_page_terms.js，R124：**WXML 拿不到的术语键
//         会静默渲染成空** —— 空白按钮/空白文案/空白 placeholder，而门禁全绿）。
//         根因=round108 李老师真机反馈「再投一笔下面的按钮是纯蓝色、上面没有文字」：
//         `subpkg/biz/month/amortize.js` 写 `TERMS.amortizePage.amortAdd`，而该键**在 terms.js 里不存在**
//         （本体是 `amortizePage.add`）⇒ undefined ⇒ 主按钮只剩底色。顺着这一处全仓扫出**同族 7 处**
//         （空按钮 1 + 空文案 4 + 空 placeholder 2），全部漏在「术语本体是好的、只是没搬进页面的 t」。
//         缺口：R122 只验 .js 能不能编译、R123 只验 WXML 属性有没有错成文本，
//         **没有任何套件检查「页面引用的术语键是否真的存在」** ⇒ 与 R122/R123 同型，都是前端页面这层无覆盖。
//         判据＝① 反查 terms：`TERMS.<组>.<键>` 字面引用必须解析得出（剥注释后扫，防被自己的注释绊红）；
//         ② 反查页面：wxml 里的 `t.<键>` 必须在同页 `t: { … }` 键集合里（锚定行首 `t: {`，防误命中
//         `saveAsset({ asset: {` 里的伪 `t: {`）；两条腿方向相反、对应两种漏法（术语写错 vs 忘映射）。
//         自失效护栏＝S1 扫描面 ≥20 个 .js / S2 `TERMS.` 命中 ≥400 次 / S3 `t.` 用法 ≥300 次且带 t 块页面 ≥8 /
//         S4 四个锚点文件（含事故现场）必须命中）
//       + 流程出口与折叠守卫（tools/check_flow_entry_and_fold.js，R125：**用户能不能走通这条路**）。
//         根因＝round109 李老师真机一次报四件事，全是「代码里明明有路、用户却走不通」，而
//         97 个套件**没有一条读这四处** —— R122 验 .js 能否编译 / R123 验 WXML 属性有没有错成文本 /
//         R124 验术语键引用得出来，**三条都是"能不能跑起来"级别，无一条守"走得通"**：
//           ① 摊销资产删不掉 —— 前端 assetEdit.wxml 把删除键条件写死 `kind === 'lump'`
//              （后端 saveAsset 早就支持删任意资产）⇒ 摊销只能走「提前报废」；
//           ② 摊销页（全流程最后一步）底部只有「+ 新增摊销资产」，**零出口** ⇒ 填完只能按手机顶部返回键退；
//           ③ 外卖「假折叠」—— 标题行一直有 ▾/▸ 而内容块**压根不读 g.expanded**（wx:elif 里没这变量）
//              ⇒ 点了只翻符号、内容纹丝不动；接上真折叠后还要保证折叠态摘要在**分项模式**下不显示旧值
//              （两种模式的钱不在同一处：快速=groups.rows / 分项=takeoutDetailRows）⇒ 必须 js 预计算；
//           ④ 板块无区隔 —— 一级标题 .sec 30rpx/700 与二级 .g-label 30rpx/600 **同字号只差 100 字重**。
//         判据＝A 删除入口（条件解析 + 文案分流 + 后端跨月归档锁）/ B 出口（两个 bindtap + 处理函数 +
//         跳转目标在 app.json 注册）/ C 真折叠（内容块读 expanded + 两态顺序 + 摘要取预计算字段 +
//         定义与调用链 + 默认折叠）/ D 层级（字号数值 **语义级**比较一级 > 二级）+ 渐变竖条 + 禁圈码编号；
//         四条判据全部走**结构解析**（取属性值 / 取函数体 / 解析字号）而非裸字面 grep（注释里大量引用旧写法）；
//         自失效护栏＝S1 十一个锚点可读 / S2 正负样本互证 ×4（旧写法必判红、新写法必判绿）+
//         S2-⑤ bodyOf 锚定义不锚调用（本轮真实误报的钉死样本）/ S3 cssBlock 解析有效 / S4 elifConds 有效 /
//         S5 断言数 ≥20）
//       + 餐饮指标参考库口径守卫（tools/check_indicator_ref.js，R126：M2 v2 新落的「分业态 × 分城市层级」
//         参考带 + 城市系数 + 红线副本**一个事实两处副本** —— 机器面 `cloudfunctions/common/indicatorRef.js`
//         与 M2 规范 §M2.4b 的权威 JSON；改任一侧另一侧静默过期而门禁全绿，与 round61/round64/R111 同族
//         （第 29 例：人工陈述面 ≡ 实然，零机器校验）。本守卫比前 28 例多做两件事：
//         ① **三方对齐** —— `REDLINE` 段是 M1.6 唯一声明处的引用副本 ⇒ code ≡ M2 JSON ≡ M1.6 声明行（含浮点）；
//         ② **行为级口径** —— M2.4b 正文写死的四条语义（食材/能耗/管理/推广**不随城市变**、
//            房租/人工乘城市系数、level 边界「cost 超上限 25% 内 = warn / gain 低于下限 15% 内 = warn」、
//            **未填 ≠ 0 元**）用 JSON 数字比不出来，只能调函数断言行为；
//         另把 round110 E3 的浮点坑钉成固定样本（`25 × 1.15 = 28.749999999999996` ⇒ 必须 28.8 而非 28.7）。
//         自失效护栏 = 比较器正负样本互证 5 组 + 真实数据变异互证 + 逐项比较对 ≥34 + 断言数下界 +
//         两份目标文档须在扫描面内；弱面（其它 .md 提及本库）只 ⚠️ 明示不判红（坑⑭ 裸扫必误杀））
//       + 对外文案面「零食材成本率」守卫（tools/check_m2_no_cost_rate.js，R127：round111 李老师拍板
//         「指标统一到**毛利率**、避免**食材成本率**，客户看不懂」—— 这是**产品口径要求**：改错了
//         **不会让任何数字出错**，只是文案退回老说法 ⇒ 全部数字类判据（selftest / indicator-ref 的
//         A/B/C 段）一个都抓不到。round111 当时只在 check_indicator_ref 的 E 段做了 **4 个文件**的
//         面，**全页面层零覆盖**。判据 = A 三面（pages 60 个 + miniprogram/utils + 术语镜像）剥注释后
//         零「食材成本率 / 食材成本占… / 食材成本比… / 食材占比」+ 双副本逐字节一致
//         + B **反向护栏**（引擎内部中间量 foodCostPct **必须仍在**且仍作综合变动成本率的加数、
//         在前端**必须零出现**、「100 −」那层桥不得回到指标层）
//         + C **正向要求**（术语必须正面叫「菜品毛利率」+ 成本/gain 两张方向表）
//         + D 自失效护栏（**按扩展名派发正确注释语法**的剥注释器 5 例正负互证 —— 含 `"http://…"`
//         不得被切坏、wxml 属性值不得被误剥；词族 5 例；扫描面/锚点/断言数三道下界）。
//         ⚠️ 与 check_indicator_ref 的 E 段是**不重复的两层**：E 段只守与指标库直接相关的 4 个文件，
//         本守卫守**全前端文案面**；两者在 terms.js / sandbox 上重叠是刻意的（E 段就近、R127 兜底）。
//       + M2「参考值不预填」守卫（tools/check_m2_ref_not_prefill.js，R128：round114 新落「预计月营业额
//         锚点」时暴露的**护栏缺口** —— 该功能把参考金额显示成输入框的**灰字起点**，它的边界是
//         「参考值只作提示、**绝不替你填**」（M2 是前瞻沙盘，参考值=行业平均；一旦自动填值，
//         用户不核对就得到「全绿、保本点健康」的**自证合理**，比不给还坏）。
//         而这条边界在 round114 落地时**零守卫**：变异回灌 A10（把参考金额写进 `yuan`）与
//         A11（wxml 输入框 `value` 绑成 `{{item.ph}}`）**跑遍全部相关套件 0 条转红**
//         ⇒ 同族病「文档里写了『绝不』却没有机器判据」（与 round111 的 A9「判据面写窄」同类）。
//         判据 = P 前置（函数体可解析 / input 数下界）+ A `applyRefAmount` 函数体剥注释后**零 `yuan`**
//         + B wxml 每个 `<input>` 的 `value` 必须在**用户值白名单**内
//         + C 正向（确实写 `ph` / 参考值仍有出口）+ D 四组正负样本互证（剥注释器 / 判别器 /
//         `bodyOf` 锚定义不锚调用 / value 提取器）+ E 断言数下界）
//       + M1「台账细项 → 指标归属」守卫（tools/check_m1_indicator_view.js，R129：round115 M1 结果页加「行业对照」时曝露的**静默失效面** —— M1 台账把库存里的**支出细项名字符串**（`sub_item`）当作机器匹配键去汇总 `rent`/`energy`/`labor`/`mkt`；
//       + 写库主键守卫（tools/check_doc_id_write.js，R130：round116 真云暴露的**静默失败** —— `dataAdapter.get()` 在 2026-09-19 只修了**读**（业务主键兜底查），
//         **写仍用业务键**；而真云 `doc(<不存在的 _id>).update()` **静默 0 行不报错** ⇒ 接口回 SUCCESS、库里没改、两端都看不见错）
//         若哪天把 terms 里「房租」改成「租金」，归属表就**匹配不上、指标静默少一项且不报错**（用户可自定义细项名 ⇒ 名字本就不是稳定键）。
//         且 `Number(null) === 0` ⇒ 没填的月会被算成「0%」而判 `bad`/`good`（缺项 ≠ 0，与 round114 的「参考值不预填」同族）。
//         判据 = P 前置 / A 归属表名字**必须真实存在于 terms 支出细项**（改名即转红 —— 本守卫存在理由）+ 不含 `manage` + `energy` 恰三项
//         + B 结果页零硬编码阈值（引号感知剥注释）
//         + C 出参契约（`indicators` / `indicator_scope` 十项）+ D 工具自证（8 组正负样本互证）+ E 断言数下界）
//       + M3 计算引擎多副本行为等价守卫（tools/check_m3_engine_parity.js，R131：round129 全量梳理 M3 时暴露的**零覆盖区** ——
//         M3 的计算内核在 calcBom / saveCostCard / syncCostCard 三处**各有一份副本**，本机一直默认「它们应当一致」，
//         但**没有任何套件真跑三份做比对**；且三份**文本并不逐字等价**（calcBom 抽了 `purchasePerGramYuan` /
//         `lineNetCostYuan` 两个辅助函数、另两份是内联的等价式）⇒「逐字节相等」类判据会误伤，只能判**行为等价**。
//         判据 = A 三副本均可加载（另两份纯映射层已登记）/ B 确定性随机 3000 组 × 三副本 ⇒ 6000 次比对零不一致
//         + C 锚点回归（宫保鸡丁 / 红油底料两组锚点值在三副本上同时成立）
//         + D 反恒真四条（输入敏感 ×2 / 变体引擎偏移 1 分必须判为不等 / mode 非法三副本均抛错）+ E 断言数下界）
//       + showModal 按钮文案长度守卫（tools/check_modal_button_len.js，R145：真机事故 2026-09-26 ——
//         微信 wx.showModal 的 confirmText / cancelText **最多 4 个字符**，而文案走 terms.js 单源，
//         改文案的人不知道它会被塞进弹窗 ⇒ `paywall.*.primary`「开通真实利润」6 字、
//         `exp.privacyAgree`「同意并继续」5 字 **弹窗直接 fail**（后者还是静默按「不同意」处理）。
//         判据 = A 解析器钉死样本 5 条（先证解析器有效）
//         + B 扫 pages/utils/app.js 全部 confirmText|cancelText，按 `||` 拆候选、`def.`/`buttons.` 别名展开后逐个查 TERMS 实际值判 ≤4 字
//         + C 反恒真五条（6/5 字影子必红、3 字必绿、别名表防腐化 ×2）+ D 断言数下界）
//       + 菜品分类「自由定义」守卫（tools/check_dish_category_free.js，R148：李老师反馈 2026-09-26 ——
//         分类按热菜/凉菜分，但火锅要分荤菜/素菜、还有「大口吃肉」这类营销栏目名。查证：
//         v1.0 规范 §菜品分类 明写「支持自定义」，而 edit.wxml 实现是 picker（**只能选 7 个预设**）
//         ⇒ 规范与实现不符。根因=分类横跨 4 个正交维度（出品形态/食材属性/业态专属/营销栏目），
//         加选项永远补不完 ⇒ 只能自由输入。判据 = L1 必须可输入且不得被 picker 锁死
//         + L2 建议池包含基线 7 项（只许追加）+ L3 保存过 trim + L4 原料分类**保持枚举**不许跟着自由化）
//       + 单位换算守卫（tools/check_unit_convert.js，R149：李老师反馈 2026-09-26「菜品和原材料有不同规格」——
//         参考产品把「采购单位」与「用量单位」拆成两个可选下拉（克/千克/毫升/升），同一原料买按斤、用按克。
//         查证：原料侧 brand_spec/convert_factor/yield_rate 已落地，但**成本卡明细行没有单位概念**
//         （用量裸数字、隐含克），且采购单位是自由文本、换算系数得靠老板自己知道填 500。
//         本轮把「买→用」的换算做成可见+可点选，**引擎与云端契约零改动**（单位换算只发生在录入层）。
//         判据 = L1 倍率单源在场 + L2 倍率**行为**正确（实跑真源码，含 0.7 千克浮点回归）
//         + L3 页面不得自抄倍率表 + **L4 换单位必须换数**（只改标签不改数 ⇒ 成本差倍率，界面看不出来）
//         + L5 提交前归一 toBase() + L6 换算关系露在明细行 + L7 采购单位可选
//         + S1~S3 自失效护栏 + C1~C3 反恒真（「只换标签不换数」影子必红、真写法必绿、切分器自检））
//       + 多规格派生层守卫（tools/check_spec_derive.js，R150（= R132 编号）—— M3.14 组件分类 + M3.15 多规格：
//         规范 v1.1 早已定案「多规格 = 入参变换派生」（按 line_kind 缩放用量后喂**同一个** calcCostCard），
//         但**判据一直只写在纸上**：恒等性（系数全 1 ⇒ 派生结果 ≡ 原入参）没有任何机器在守。
//         本轮把「组件分类」与「多规格」一起落地，并立守卫。事故模型五条：
//         ① 系数抄两份（页面 + 服务端）② 派生被内联进某份 service.js（5 副本分叉）
//         ③ 规格成本污染 total_cost ④ line_kind 在入参清洗时被洗掉（「调料不减半」静默退化）
//         ⑤ 前后端键名漂移（系数查不到 ⇒ 规格试算恒等于全份）。
//         判据 = L1 单源在场（specDerive 导出 / 聚合入口 / 扁平副本≡单源）
//         + L2 引擎不被污染（零内联 deriveSpec、引擎副本源码零命中 line_kind·spec_key）
//         + L3 **真跑生产件**：A-d 恒等三条腿（全 1 / 压力样本 / 空系数表）+ A-e 半份五项（用量 100/35/10/21/20、辅料 35、成本 567、毛利 1253、毛利率 68.85）
//         + 反例（半份按 50% 定价 ⇒ 59.5% < 全份 65.18%，坐实「固定成本不减半」）
//         + L4 契约落点（calcBom 保留 line_kind 且出 spec_results / saveCostCard 落 specs_json 且 total_cost 零污染 / getCostCard 往返不丢字段）
//         + L5 键集一致（terms.lineKind ≡ LINE_KINDS、terms.specLabel ≡ SPEC_PRESETS、页面不自抄系数）
//         + S1~S2 自失效护栏 + C1~C4 反恒真（一律 round / 忽略 line_kind / 缺省按 0 三类影子必红 + 真派生必绿））
//       + 单位池 / 计量族 / 单价单位守卫（tools/check_unit_family.js，R151）—— 根因＝2026-09-26 李老师真机三问：
//         ①「换算系数一定是 g 吗」②「采购单位和用量单位那里不是应该带下拉箭头吗」③「临时录入单价还是元/克，不能选吗」；
//         并当场用键鼠实测了参考产品「楠哥餐饮计算器」（证据 _gui/_calc_*.png + review/PLAN_2026-09-26_*）。事故模型五条：
//         ① 单位池漂移（用量池 4 项 vs 采购池 13 项 ⇒「按斤买、按斤用」选不出来）
//         ② 族表缺失 ⇒ familyOf 兜底 weight，非重量单位被当重量算（静默）
//         ③ 基准词写死「→克」⇒ 按「个/箱」采购的老板看到的字面量没有对应含义
//         ④ 单价单位不折算 ⇒ 填「6」（元/斤）被当成 6 元/克，成本差 500 倍
//         ⑤ 跨族无提示 ⇒ 采购「个」× 用量「千克」按 1:1 硬算（参考产品实测跳出 ¥6,000,000 且零告警）
//         判据 = L1 单源在场（UNIT_FAMILY / FAMILY_BASE_WORD / familyOf / baseWordOf / isCrossFamily / priceToBase）
//         + L2 行为（族判定 12 例 / 基准词 4 例 / 跨族真值表 8 例 / 单价折算 6 例）
//         + L3 单源自洽（两池逐项同源 + 倍率表全覆盖 + 族表全覆盖 + 重量族倍率自洽）
//         + L4 落点 9 条（档案页动态标签 / 列表页 spec_line / 手工行折算与单价单位 / 跨族提示 / 术语表中性化）
//         + S1~S2 自失效护栏 + C1~C6 反恒真（写死克 / 池长度不等 / 单价不折算 / 页面自写族判据 四类影子必红 + 真写法必绿）
//       + 列表查询条数上限守卫（tools/check_list_query_limit.js，R154）—— 根因＝2026-09-27 李老师「100 道菜来回查找」追问触发的自查：
//         微信云开发官方口径（ cloud.tencent.com/document/product/590/19368 ）—— 小程序端默认且最多 20 条，
//         **云函数端默认 100 条、最多 1000 条**，必须显式 `.limit()` 才能超过 100。
//       + 列表排序/置顶 · 原料选择页 · 连续录入守卫（tools/check_list_ux.js，R156）—— 根因＝李老师点单的四项优化之第 1 项
//         （「两个列表加 orderBy（最近编辑在前）+ 常用置顶」）与第 2 项（「原料选择器 100 项只能滚」）：
//         四类**静默失效**路径此前零覆盖 —— ① 排序键不由云函数出参带出 ⇒ 前端排序键恒为 undefined、退化成自然序；
//         ② 连续录入不清 `id`/`card_code` ⇒ 第二道被当成「编辑第一道」、**第一道的内容被静默覆盖**（数据正确性）；
//         ③ 原料回退原生 picker ⇒ 搜索/分组全失效；④ WXML 内调方法 ⇒ 置顶标记恒 false。
//         判据 = L1 排序在位（含 applyFilter 真的调它）/ L2 三处出参带 updated_at 且 fail-soft 退回 created_at /
//         L3 置顶落**既有** shop 文档（零新建集合红线）/ L4 选择页四件套+搜索+分组 / L5 按 isEdit 分支+清主键 /
//         L6 模板不得调方法 + S1~S3 自失效护栏 + C1~C6 反恒真影子样本。
//         而本仓 `cx_dataAdapter.js` 两个列表出口写的是 `db.collection(coll).where(cond).get()`
//         ⇒ **第 101 道菜 / 第 101 种原料静默消失，不报错、不告警、日志无线索**。
//         它不是性能问题而是**数据正确性缺陷**，且此前 109 个套件**一条都没覆盖**（它们守「文档≡代码」、
//         不守「查询有没有带 limit」）⇒ 属**门禁盲区**。
//         判据 = L1 单源在位（common/dataAdapter.js 声明 LIST_LIMIT 且 >默认100、≤平台硬上限1000）
//         + L2 行为（list / listIncludingDeleted 两个出口都带 .limit(LIST_LIMIT)）
//         + L3 副本同源（42 份 cx_dataAdapter.js md5 一致且都含 limit，改一漏 41 即红）
//         + L4 全仓扫描（每条 collection(...).get() 要么带 .limit() 要么是 .doc() 单条取）
//         + S1~S2 自失效护栏 + C1~C5 反恒真（裸 get 必红 / 常量与字面量两种写法均绿 / .doc() 单条取豁免 / 解析器自检）
//       + 索引字段对齐守卫（tools/check_index_field_alignment.js，R157）—— 根因＝李老师「1 万用户时版本历史数据量会不会压崩」追问触发的容量审计：
//         自查发现 `shop_cost_card_line` 的索引 `idx_line_card` 建在 `card_id` 上，而生产**写入与查询一律用
//         `cost_card_row_id`**（写入 saveCostCard / 查询 getCostCard）⇒ `card_id` 除索引定义自身外**全树零出现**
//         ⇒ 该索引**从未生效**，每次按卡查配方明细都是全集合扫描（随数据量线性恶化，最终撞云函数 20s 超时）。
//         同根因第二层（与 R154 是同一缺陷换马甲）：**1000 是单页上限，不是「该集合最多 1000 条」** ——
//         成本卡是版本模型（只 INSERT 不 UPDATE）⇒ 每保存一次多一行 ⇒ 版本膨胀把 1000 吃满 ⇒ 列表**静默少卡**。
//         故 `common/dataAdapter.js` 新增 `listAll()`（skip/limit 分页取全）+ `truncated` 可见降级标记，
//         三处「读该店全部成本卡」的调用点（getCostCard / checkQuota / saveCostCard×2）全部切过去。
//         判据 = L1 化石索引（索引字段必须在云函数源码**词表**里以独立标识符出现；**挖掉索引定义段**防"自证"假绿）
//         + L2 锚点精确对齐（shop_cost_card_line 索引字段 ≡ {shop_id, cost_card_row_id} 且不含 card_id）
//         + L3 字段真在用（写入点与查询点都在） + S1~S3 自失效护栏 + C1~C3 反恒真影子样本。
//       + 快照字段完整性守卫（tools/check_snapshot_fields.js，R144）—— S0（round129）在明细行落库了原料侧的 5 个
//         **快照**字段 brand_spec / purchase_unit / purchase_price / convert_factor / yield_rate
//         （意义＝原料后来改价，历史版本仍按当时价算），但**一直没有任何守卫盯它们**（自 round129 挂账至今）。
//         同类事故在 R150 **真实发生过**：getCardVersions 出参漏了 4 个字段 ⇒ 用户从版本历史恢复会**静默丢规格**。
//         ⇒ 判据 = L1 两处读侧映射函数各含 5 字段全集 + L2 两处写侧落库含全集 + L3 **两读侧字段集合 ≡**（专守 R150 形态）
//         + L4 读侧 fail-soft（存量行缺字段给缺省值，不崩）+ L5 写侧 Controller + L6 validate 对 yield_rate 有区间校验
//         + S1~S2 自失效护栏 + C1~C3 反恒真影子样本。
//         ⚠️ 两处读侧的映射函数**名字不同**（getCostCard=lineToOutput / getCardVersions=lineToOut，历史形成），
//         守卫按**各自名字**取；写成同一个名字会取到 null ⇒ 把正确的代码判成"缺 5 字段"（本轮首跑即踩，已修）。
//       + 付费墙覆盖面守卫（tools/check_paywall_coverage.js，R159）—— 规范铁律「**付费墙必须先于付费功能落地**」
//         在工程上一直**无人强制**：common/entitlement.js 登记了 export / m3_combo(套餐) / m3_takeaway(外卖)，
//         而全树**真实调用 hasFeature 的只有 1 处**（exportData/index.js:58，且是 export）；前端 utils/paywall.js
//         此前只放行 saveLimit / export 两类 ⇒ 即便有人调 openPaywall('combo') 也会**静默 return**（表现＝「点了没反应」，
//         与 R145「4 字按钮 fail」同族的**静默**形态）。⇒ 本轮把前端放行集合显式化为 PAYWALL_TYPES、
//         i18n 双副本补 paywall.combo / paywall.takeaway，并把「登记能力 ⇒ 必须配墙」变成机器判据：
//         判据 = L1 三单源可解析（各带下界）+ L2 能力派生键 ⊆ PAYWALL_TYPES（登记即必须弹得出墙）
//         + L3 PAYWALL_TYPES 每键都有 TERMS.paywall[键]（否则 def undefined ⇒ 弹窗崩）+ L4 四字段非空
//         + L5 影子样本（虚构 m3_foobar 塞进清单 ⇒ 必红）+ L6 云函数侧**双向**（代码里拦的能力必须已登记 /
//         清单能力若已存在同名云函数目录则必须接 hasFeature）+ L7 自失效护栏。
//         派生规则 = 去掉 m3_ 前缀（m3_combo → combo），**刻意不写手写映射表**（表本身会与两处清单漂移）。
//         ⚠️ 联动：tools/check_modal_button_len.js 的 ALIASES 必须同步，否则新类型按钮文案超长会漏判；
//         其 A-③/A-④ 已改为**从 ALIASES 派生**断言（写死候选数会逼后人「改断言迎合代码」）。
//       + M3.19 原料变动影响面守卫（tools/selftest_m3_impact.js，R181j：**只读 dry-run 预览**）——
//         原料改价 ⇒ 用同一份 rebuildSnapshotLines + calcCostCard 复算「用到该原料的卡」的新成本/新毛利率，
//         并标出是否跌破该业态参考带下限（下限取自 common/indicatorRef.js::BANDS）。
//         判据 = C-a/C-a2 两组锚点（鸡胸肉 15→20/25 元每斤 ⇒ 976…1208…1444 分）+ dry_run 分支**零写库**（静态扫，
//         排除内存 Map.set）+ C-b **未挂牌价必须回 null 且抑制 below_band**（引擎在 priceFen=0 时返 0，裸比较必误标）。
//       + M3.21 M1↔M3 率对率对账守卫（R912b 已删，R181j 原记录）——
//         原新单源（纯计算，不落库、不进云函数、无 specs 副本）：菜单毛利率 / 实际菜品毛利率 / 对账。
//         判据 = D 锚点（菜单 64.84% / 实际 54.08% / 差 −9.84pp）+ **覆盖率闸门 fail-closed**（<60% 或缺分母 ⇒ 抑制差值）
//         + 套餐默认排除 + 细项名取 TERMS 单源（防改名静默失效）+ 除零/空账回 null（不许返回 0）。
//       + 账单导入解析守卫（tools/selftest_bill_parse.js，R181l：**平台按列名判定，不看文件名**）——
//         纯函数 utils/billParse.js（零依赖、不落库、不碰云）：detectPlatform / guessHeader / parseBillMatrix。
//         判据 = A 平台判定（淘宝/美团表头各自识别 + 不误判）+ B **两锚点原样复现**（淘宝 156 行 / 377965 分；
//         美团全 97 行 → 按「交易类型=外卖订单」筛后 50 行 / 182664 分，excluded 47）+ 复合列×拆分列只取一组。
//       + 数据可信度甲级门禁守卫（tools/selftest_grade_gate.js，R181l）——
//         纯校验 utils/gradeGate.js（不落库、不碰云）：checkGradeA（通道连通 / Schema 校验 / 关键指标非空，三门 fail-closed）。
//         判据 = 正常样本通过 + 每门各一反例（CHANNEL_EMPTY / SCHEMA_PLATFORM / REQUIRED_*）。
//       + 打包体积守卫（tools/check_pack_size.js，R182）—— 根因＝round181o 出码连败 6 轮，
//         真因是入包 118 MB 超微信上限 2 MB（仓库根调试截图堆 `_m3/` 116 MB 未进 packOptions.ignore，
//         而 **.gitignore 对微信打包无效** —— 开发者工具只认 packOptions.ignore）。
//         判据 = S 自失效护栏（扫描面非退化 / 关键入口在包内 / 匹配器四类正负样本互证）
//         + P 体积三维（总量 ≤ 预算 / 预算常量 < 硬上限 / 单顶层条目顶格并点名罪魁）
//         + G 规则完整性（必备 20 条逐条在位 / 条数下界 / type ∈ 官方六种 / 未用 regexp·glob）。
//       + 「每100g」计价规格守卫（tools/check_spec_per100g_identity.js，R141）+ 同族锚点自测
//         （tools/selftest_m3_per100g.js）—— M3.31（v1.2 §0 D21 定案「做」却**静默漏做**：全仓 .js
//         的 `per100g` 零命中、`SPEC_PRESETS` 只有 half/small，而同缺口表内 combo / specs_json /
//         s_user·s_merchant 三项都补了、只漏它，且 review/ 无任何「延后/不做」登记）。
//         判据＝P1 存在性 + P2 coef 五项全 === 1（恒等）+ P3 **反恒真**（合成 coef.main=0.9 必须判不合规
//         ⇒ 只写存在性检查会恒绿）+ P4 unit_label === '100g' + 反向（half/small 未被误改成全 1）；
//         自测侧 require **生产单源 specDerive + 生产引擎 calcBom** 实算，锚点 unit_cost_fen=975 /
//         material_total_fen=876 必须原样复现，且 per100g ≡ 全份（恒等语义）。
//       + 鉴权返回形状守卫（tools/check_auth_guard_shape.js，R194：**越权拦截整体失效** ——
//         `common/auth.js::assertShopOwner` 原用 `fail()` 返回 `{code,msg,data}`（无 error 字段），
//         而 20 处调用点统一判 `owner.error` ⇒ **恒 undefined ⇒ 归属校验形同不存在**，
//         任意用户改 shop_id 即可读写他人店铺数据（真云可达）。判据=G1 扫描面非退化 + G2 每个 return
//         分支都带 error + G3 单源无 ok()/fail() + G4 派生副本同形 + G5 关键锚点在场 + G6 调用点判据与形状一致）
//       + 路由编解码配对守卫（tools/check_uri_codec_pairs.js，R203：**编码了却不解码** ——
//         跳转侧 subpkg/biz/material/index.js 用 encodeURIComponent(m.name) 编过原料名，目标页
//         subpkg/tools/metrics/impact.js 直接 q.name 赋值 ⇒ 顶部渲染 %E7%82%B8%E9%B8%A1%E8%85%BF
//         （真机反馈「涨价影响面前面很多英文和百分号」）。⚠️ 长期存在却从未暴露：上游店铺鉴权 404
//         让这页从没真正渲染出来 —— **修好上游会把下游老毛病一并照亮**。判据=A 编码跳转的目标页必须解码
//         + B 扫描面非退化且至少存在一处编码跳转 + C impact.js 自反锚点在位；含 5 条影子用例）
//       + 原料批量录入守卫（tools/check_material_batch.js，R204：粘贴多行 → 解析 → 预览 → 导入。
//         解析下沉为纯函数 utils/materialBatch.js（无 wx 依赖）⇒ 守卫 require 实跑判行为：六列还原 /
//         表头跳过 / 两列速记 / 元转分 / 计数族缺换算必填（绝不替老板猜）/ 非法单位不叠噪音 /
//         出成率越界 / 名称含空格不拆 / 空行不计；接线面＝四件套 + app.json 注册 + 列表页入口 +
//         复用 saveMaterial（不新增云函数）+ 幂等键每条唯一 + 脏行默认不选 + WXML 不调方法）
//       + 首页 UI（v3）冻结条款守卫（tools/check_home_ui_v3.js，R207：纯视觉决策此前零套件在管 ——
//         只改外观的改动没有类型检查也没有报错，顺手改成旧写法立刻退回老毛病而无人察觉。
//         五组判据 = A 头卡（纯色 / min-height / 店名截断 / 🔴空态绝不显示金额 / 不叫「记一笔」）
//         + B 数据口径（ui.nowMonth 取当月 + getLedger 的 operation_ref_profit_fen 与月度页同字段
//           + 三态 profitKnown 防闪开始 / 失败静默降级）+ C 模块卡（三个模块入口 + 🔴店铺切换与设置
//           入口不许被 UI 改版吃掉 + .ovh 防色条尖角 + 不用颜色区分模块）
//         + D 全局单源（.money 等宽 tabular-nums / .ovh / 原料卡自带 overflow）+ S 自失效护栏；
//       + 店铺生命周期守卫（tools/check_shop_lifecycle.js，R208：**店铺三件事**，全是"不会报错"的缺陷 ——
//         ① 删除配额语义（实跑 decideDelete：🔴只有 1 家时也**必须允许删**，否则免费档永久锁死、
//            deleteConfirm 承诺的"释放额度"永远兑现不了；0 家仍 fail-closed 防幽灵删除）
//         ② 删空不死锁（getShopContext 必须先用 listIncludingDeleted 探测历史店；
//            autoProvision 不得先于 everHad 早退 —— 确定性 _id 撞已软删文档 ⇒ 回读为空 ⇒ **全站报错**）
//         ③ 入口不得藏（⋯/actionSheet ⇒ 行内「改名」「删除」按钮；删空后引导新建 + 复位 shop_id；
//            按钮守触控 ≥88rpx / 字号 ≥28rpx —— 判据**收进 .ops-btn 规则块**，全文搜会被别处同值掩盖）
//         + D 文案口径对齐（不再留「至少要保留一家」这类过期承诺）+ S 自失效护栏）；
//         29 条断言，变异回灌 4/4 全部点名目标断言）
//       + 月份选择器守卫（tools/check_month_picker.js，R209：**picker 下标 ≠ 值** —— 李老师真机反馈
//         「选月份只能停在本月、选以前月份提示填写错误」。根因是 `<picker mode="selector">` 的
//         `e.detail.value` 是**选中项下标数字**，被直接当月份字符串传给 getLedger ⇒ 后端判
//         INVALID_PARAM ⇒ 前端弹「填写有误」。所以 A 组**实跑抠出来的 handler**（判行为不判字面：
//         传出去的必须是 months[i] 字符串 / 重复与越界都不许发请求 / 高亮要跟随），
//         B 组实跑生产 validate.js 证明历史月本来就放行（**不是产品限制**），
//         C 组把全仓 17 处 selector picker 的 handler 做成同类回归 + 关键锚点在场护栏，
//         M3 高亮不跟随→A-⑤）**
//       + 清空月度账守卫（tools/check_shop_reset.js，R210：**给"删除店铺"配一条轻得多的第二条出口** ——
//         起因＝李老师「对于有一个店的餐饮老板，删除店铺是删除不了的」。R208 虽然已把末店放开，
//         但老板点删除九成想要的是「把账重做一遍」，不该被迫把整家店删掉 ⇒ 新增 op=reset / op=stats：
//         **店铺 / 菜品成本卡 / 原料档案全部保留**，只软删月度账三张表。
//         🔴 本守卫最硬的一条：清空的刀必须落在月度账三表上，**绝不能碰到成本卡与原料** ——
//           那是老板一条条录进去的资产，而「顺手再多塞两个集合名」在实现上零痛感、却永久丢数据。
//         判据 = S 自失效护栏 + A 实跑 decideReset（边界成对 / truncated 必拦 / 脏值 fail-closed）
//              + B 实跑 validateInput（🔴负样本必须带合法 name，否则被下一道 name 校验兜住 ⇒ 判据恒真）
//              + C 范围恰三表且不含资产表 + D 前端三按钮与「先查量级再确认」的数据流
//              + E 文案报的是量级不是空话 + F 后端路由与写库纪律（listAll / _id / stats.updated）；
//         51 条断言，变异回灌 12/12 全部点名目标断言）
//       + 会员权益链路守卫（tools/check_entitlement_flow.js，R213：**收钱的那条线必须有机器判据** ——
//         豆包把「会员权限全流程 e2e」列为 P0 阻塞项，而 R212 对账确认仓内**零权益 e2e**
//         （73 个 check_* + 17 个 selftest_* 无一条覆盖权益链路）。判据 = E-A **实跑**单源 isPaid
//         （0 / null / 过期 / 未来 / 注入 now / 等号边界）+ E-B **实跑**配额判定（20→21 翻转点 /
//         硬上限 / 缺配置必抛）+ E-C 链路在场穷尽（额度真相源 / 写侧拦截 / **到期判定单源不扩散** /
//         续费 / 后台调权 / 查询 / 到期通知 / 前端触发键）+ E-D 自失效护栏。
//         🔴 E-C③ 首跑当场抓到**两处手写「到期判定」扩散**（adminQueryUser 的 tier、payQueryEntitlement
//           的 is_active）—— entitlement.js 注释白纸黑字禁止「在函数体内再写一遍」，此前无守卫
//           ⇒ 本轮接回单源；并连带修 `adminQueryUser/selftest.js` 里**复刻的那一份**（付费语义第二源）。
//         🔒 同轮：给 R113 限流守卫补 **A8「必须真接线」**判据（零件齐全 ≠ 限流生效）、给 R159 付费墙
//           守卫补 **L6-②「穷尽分类」**修「扫描面一空即恒绿」；28 条断言，变异回灌 4/4 全部点名目标断言）
//       + 云函数公开面守卫（tools/check_fn_public_surface.js，R215：**入口有没有鉴权/自保，必须有人守** ——
//       + 付费档「账套/卡数不限」解锁守卫（tools/check_paid_quota_unlock.js，R215b：**付费判定必须真的接进配额链路** —— 实测付费用户仍被锁 1 家店；含反向判据「付费不得豁免硬上限」 + 剥注释后再判（JSDoc 同行会把 hit_hard_limit 与 is_paid 写在一起））
//         R214 全链路通跑发现 `payExpireNotify` 的 exports.main **零来源校验**，
//         而它扫 shop_entitlement **全表**并回 user_id + expire_at ⇒ 任意已登录用户
//         在小程序端即可拉走别人的付费状态；同族 `smokeTest`（写库探针）亦然。
//         而既有守卫全抓不到：R194 只看**已有鉴权**函数的返回形状、R62 只守「函数清单
//         ≡ 契约文档」、R68 只守隐私收集项 ⇒「入口鉴权」这一层此前零判据。
//         判据 = S 扫描面 + A **三分穷尽**（A 用户鉴权 / B admin 鉴权 / C 免鉴权）
//         + B C 类逐条登记且双向防腐 + C 定时/探针类必须真判来源
//         （OPENID 后 return 拒绝，含解析器自证正负样本）+ D 自失效护栏。
//         诚实边界：不判鉴权**强度**、不判 payCallback 验签实现、不判 admin 入口的幂等与限额。
//         同轮：给 payExpireNotify 与 smokeTest 补来源校验；17 条断言）
//       + M2 选址反推「房租不重复计租」口径守卫（tools/check_m2_reverse_rent.js，R221：批次 M2v1.1 反推第一期。
//         反推 = 一次入参变换（房租 = 营收 × 目标租金率 ⇒ 随营业额变动，与外卖佣金同性质），
//         🔴 若用户在 fixed_items 里仍填 rent、又给了租金率 ⇒ **房租算两遍** ⇒ R 从 100,000 虚高到 125,000（+25%）。
//         同族病：规范白纸黑字「不得含 rent」却零机器判据 ⇒ 本条按 v1.1 §11 落地（解析**函数体**防注释假绿）。
//         判据 = P 前置（三面文件可读 + 两函数体可解析）+ A 函数体剥注释后必须含 rent 剔除 / 反推 rent 拦截
//         + B 反恒真锚点（R=10,000,000 分 / 房租上限=1,200,000 分 / open_days=26 ⇒ 日均 = R÷26，专打「÷30 硬编码」）
//         + C 反证（不剔 ⇒ 12,500,000 ≠ 10,000,000）+ 契约（含 rent 拒 / 缺 open_days 拒 / 红警全 null / 缺省 forward）
//         + D 自失效护栏（剥注释器与判别器正负样本互证 + 扫描面非退化 + 断言数下界）。21 条断言）
//       + 业态参数包守卫（tools/check_biz_preset.js，M2v1.3：**「小白只填 5 个数」的参数包取值 / 形态 / 城市系数必须有人守** ——
//         参数包此前零机器判据：六预设照抄规范 §3.4-bis、五形态参数完备性、城市系数必须 rent+labor 双键。
//         判据 = S 扫描面非退化 + A 主分类（六预设 bizKey ∈ 四类）+ B 整套独立（预设互不污染）
//         + C 形态合法性（固定须有 defaultYuan / 面积线性须 baseYuan+perSqmYuan / 人头线性须取 params.laborUnitYuan /
//           营收率须有 pct / 阶梯须 steps 非空；缺参 ⇒ 装配出 NaN 喂引擎 ⇒ 整块结果崩）
//         + D L1/L2 禁入项（页面折叠区块**不得**把坪效 / 目标租金率 / 翻台当输入框 —— 红线 §3.6）
//         + E 回本唯一出口（`paybackCash` 是仓内唯一展示派生，pages 内零复算）。
//         + S 城市系数双副本（前端 `CITY_COEF` 逐档逐键 ≡ 生产源 `CITY_TIERS` —— R230 验收后加严，
//           变异实测「改 tier1.rent ⇒ 双守卫全绿」坐实缺口）。15 条断言）
//       + gradeGate 双副本等价守卫（tools/check_grade_gate_dual.js，R232：**同一份「甲级门禁」在内联体制下有两份**
//         —— 前端 utils/gradeGate.js 与云端 cloudfunctions/importSalesBill/service.js（云函数不能 require 小程序 utils/，
//         内联是允许的），但两份之间**零守卫** ⇒ 改 platform enum（v1.6 批次即将加 pos 堂食渠道）时**改一处漏一处＝
//         一侧放行、另一侧拒收，且全程静默**（自测只 require utils/ 那份 ⇒ 永远绿）。
//         判据 = S 两份副本可加载（云端 xlsx 外部依赖本地未装 ⇒ 仅注入空桩，并在输出里**明示**用的是桩）
//         + A SALES_SCHEMA 字段名集合相等 + 逐字段逐属性**值**等价（pattern 归一化为 source+flags，不比字面）
//           + 关键锚点在场（enum ⊇ taobao/meituan/eleme/other、qty.integer=true ⇒ 防「两份都是空壳」）
//         + B **882 组组合电池**（7 平台 × 9 行形态 × 4 合计 × 3 shopId 主面 + 生产调用形态 self/empty）
//           逐组比对 {pass, level, failures}；并自证电池同时产出过 pass=true 与 pass=false
//         + C 自失效护栏（样本数下界 700 / 字段数下界 9）+ **两组影子反例**（结构面「副本 enum 少一项」、
//           行为面「一侧加 pos 另一侧没加」⇒ 必须报差异，且差异**只落在 platform 判别**上）。12 条断言）
//       + 云函数外部依赖声明守卫（tools/check_fn_deps.js，R233：**云端只装 package.json 里声明的包** ⇒
//         漏声明不是报错而是**容器起不来**（前端只看到「网络不可用」—— 本仓 utils/api.js 里段 2026-09-20 诊断注释
//         记的正是这次真机事故）。`xlsx`（R181l 引入于 importSalesBill）是全仓**唯一**非原生依赖 ⇒ 这一类风险刚变活。
//         判据 = S 扫描面（含**锚点** importSalesBill:xlsx，扫描面被写窄即红）+ A require ⊆ deps（正向，缺声明点名）
//         + B deps ⊆ require（反向，防僵尸依赖）+ C 合成样本自证 + 断言数下界。12 条断言）
//       + M3.33 表形态解析守卫（tools/check_m333_parse.js，R231：批次 G 给 importSalesBill/service.js 加了「堂食菜品表」
//         解析 —— 形态判定 A/B/C fail-closed、两行表头 R3/R4、合计行排除、单位转分、qty 取整、dish_key NFKC 归一、
//         external_ref_id 编码 DISH:…:dish_key、幂等 _id SALE_…_seq。三条写库正确性前置（合计行不排 ⇒ qty 虚增 100% /
//         ref_id 不含 dish_key ⇒ 同天只落得下 1 条 / qty 不取整 ⇒ 撞 SALES_SCHEMA::qty integer）此前零机器判据。
//         判据 = S service.js 可加载（xlsx 空桩）+ R231-1 形态常量 ≡ 真表（265 行 / 合计排除 / 单位=元 / Σ锚点）
//         + R231-2 ref_id 必含 dish_key + R231-3 qty 恒整数 + R231-5 幂等 + 未匹配不归零；配反例（纳入合计行 ⇒ 266 /
//         BILL: 形态 ⇒ 判红 / 3280.3 未 round ⇒ 判红）。23 条断言）
//       + 时间口径守卫（tools/check_excel_date_utc.js，R232：批次 G **交付后**做端到端审查才发现的两条 ——
//         门禁 145/145 全绿却漏掉它们，因为守卫只验「解析函数本身」，从没验过「导进去的能否被读出来」。
//         C-11（**潜伏雷 · 实证修前 0/4 全错**）：Node 里 `new Date(1899, 11, 30)` 落在 **GMT+0805** ——
//           1899 年中国尚未采用标准时区，tzdata 保留 LMT 地方平时（比 +0800 少约 5′43″），
//           而 SheetJS(xlsx, cellDates:true) 正是用它做 setTime(serial*86400000 + basedate)
//           ⇒ 整天时间戳落在 **23:54:17** 而非午夜 ⇒ fmtCell 取日历日**系统性早一天** ⇒ 整表 biz_date 错位且零报错。
//           🔴 当前两张样例的日期都恰好是**文本**（形态 A 在 R2 长串里 / 形态 C 全 354 行 str + General）
//           ⇒ 分支从未触发，**只是运气好**；Excel 导出日期列默认就是真日期格式。
//         C-10（**现在就算错**）：getDishReview 重写了一份 monthOf()（本地时区），与单源 utilTime::toMonth(UTC)
//           冲突，违反 utilTime 文件头明文的 UTC 铁律 ⇒ 每月 1 日 00:00~08:00 建的卡 snapshot_month 差一月。
//         🔴 **守卫写法纪律（本轮元教训）**：不得用「扫 `getFullYear()` / `getMonth()` 字面并判红」作判据 ——
//           两种数据来源要求**相反**的读法（created_at 真 UTC 戳必须 getUTC*；SheetJS 本地构造必须 get*）
//           ⇒ 按字面落地会把**正确**实现改成**错误**（反向伤害二型）。本守卫改判**行为**：
//           把真实 Excel 序列号喂进**生产函数**，断言**返回值**（期望值由 Python 侧独立算出，交叉验证）。
//         判据 = ① 模块可达 + fmtCell 已导出（否则修了也无人可验）
//         + ② 5 个真实序列号经 fmtCell 全部读出正确日历日 + 字符串分支不误伤
//         + ③ 自失效护栏（样本确为 Date / 确带 23:54 偏移 / basedate 为 Date.UTC 构造）
//         + ④ 单源仍 UTC + getDishReview **剥离注释后**确从 common.utilTime 取 toMonth（V4 实证：不剥注释会被注释骗过）
//         + 无本地 YYYY-MM 拼装（不查函数名 —— 换名也能抓）+ 真调单源 toMonth 验 UTC 边界 + 样本区分力护栏。14 条断言；
//         变异回灌 5/5 全有效红（含「换名重写 toMonth」「单源改本地时区」两类绕过尝试）
//       + dish_key 单源守卫（tools/check_dish_key_single_source.js，R232 C-9：同批审查发现的**第三条同族病** ——
//         写侧 importSalesBill/service.js 内联一份 normalizeDishName、读侧 getDishReview/index.js 又内联一份
//         normName（注释只写「与 service.js 同口径」），**环上零守卫** ⇒ 任一侧改规则即分叉
//         ⇒ 写进库的 dish_key ≠ 读侧拿去匹配成本卡的 key ⇒ **所有菜都匹配不上**，
//         且**没有任何报错**（只是 unmatched 变多）—— 最坏的一类失效：**静默**。
//         修法：上提到 cloudfunctions/common/dishKey.js，两侧一律从同一处取。
//         🔴 **两条判据纪律（本轮实证，都是我方首跑判据错）**：
//           ① **派生副本不能比函数引用**：守卫 require 的是单源 common/dishKey.js，而 service.js 经
//              require('./common') 拿到的是派生副本 importSalesBill/cx_dishKey.js —— 两个独立文件
//              ⇒ `===` **恒不成立**（首跑就红在这）。只能判**行为等价**（同组样本返回值逐一同）。
//           ② **变体规则必须对中文有作用**：首版用 toLowerCase 做「分叉变体」，但中文无大小写
//              ⇒ 变体结果与单源完全相同、无区分力（假绿）；改用「去括号内容」才真正有区分力。
//         判据 = ① 单源可达 + 聚合入口已导出（genId 教训：漏导 ⇒ 真云 TypeError）+ common 全层零外部依赖
//         + ② 剥注释后两侧均无本地内联（查算法特征串 `.normalize('NFKC')`，改名也抓得住）+ 两侧均从单源取
//         + ③ 写侧与单源**行为等价**（8 样本）+ 聚合入口 ≡ 单源（===）+ 单源口径样本（trim/NFKC/保留括号/null）
//         + ④ 自失效护栏（样本有区分力 / 分叉确致 key 不等 / stripComments 自证有效）。12 条断言；
//         变异回灌 4/4 全有效红（读侧重内联 / 写侧重内联 / 单源改规则 / 聚合入口漏导）
//       + 形态C 判定守卫（tools/check_formc_shape.js，R232 形态 C 样例首次到货后发现的**第四条**：
//         v1.6 §3.4 写死 `C ← '商品名称' + '商品销量'`，而**真样例列名是「销量」** ⇒ 形态 C 永远判不出
//         ⇒ 用户拿外卖表只得到「这张表不认识」（fail-closed 掩盖了「本可识别」）。另有 C-2：形态 C 表头在
//         **R1**（单行），而判定只扫 R3 ⇒ 即使列名改对也仍扫不到。两条叠加才是完整根因。
//         同批订正 v1.7（C-1~C-7，独立成文、锁定版一字不动）：另含 C-3 禁「订单交易额」（整单口径，
//         实测 Σ 2974.91 vs 正确 1823.08 ⇒ 虚增 63%）、C-4 白名单取列、C-5 `amount=0 且 qty>0` 告警
//         （实测占全表销量 36.4%）、C-6 禁止补零、C-7 按行取 biz_date（一表多天 ⇒ 7 组）。
//         🔴 实测订正：提案里说「必须保留区分项『不含销售方式』」，锚点 C-1i~C-1l 证明它是**冗余防御**
//         —— 真正隔离靠两套列名天然不重叠（A 用「销售数量」/C 用「销量」）。仍予保留以防将来列名趋同。
//         判据 = ① 真样例判出 waimai_goods + 形态 A 不误判（数据缺失即红，fail-closed）
//         + ② 自失效护栏（真表头含「销量」且**不含**「商品销量」⇒ 样本有区分力）
//         + ③ 构造表四条边界（仅「销量」判出 / R2 含销售方式不得判 / 旧列名仍判出 / 缺销售额不得判）
//         + ④ 规范条款锚点（§5.2「严禁取用」+ 红线 R232-1，任一被删即红）。15 条断言；
//         变异回灌 6/6 全有效红（收窄列名 / 只扫 R3 / 去销售额条件 / 去区分项 / 删§5.2 / 删红线）
//       + 形态C 解析守卫（tools/check_formc_parse.js，H-1 批次：v1.7 判定已认得出，但**解析尚未实现** ⇒
//         本批补 parseDishSalesC —— 单行表头 R1、白名单取列（13 列丢弃不报错）、行内 biz_date、qty 先 toNum
//         （销量列全文本）、amount=销售额转分（🔴 严禁「订单交易额」）、禁止补零、zeroAmountQty 单列。
//         判据 = S service.js 可加载（xlsx 空桩）+ R-C1 真样例复算（354 行/118 份/1823.08 元/7 组/51 商品/
//         zeroAmountQty 恰 1 条 来点辣椒吗 43）+ R-C2 反例（订单交易额 2974.91≠1823.08 / 补零 357≠354 /
//         销量文本 isFinite("43")=false）+ R-C3 幂等（同表重导 _id 集合逐字节相同）+ R-C4 自失效护栏。16 条断言）
//       + 形态机器值契约守卫（tools/check_shape_machine_value.js，R232j：真机实测 P0 —— 云函数返回
//         `shape='waimai_goods'`，而 page/wxml 曾按字母 `'C'` 比对 ⇒ isC 恒 false ⇒ 形态 C 卡被当账单渲染
//         ⇒ 平台/识别到/归月到全空白 + 无平台 picker + 门禁因 platform 空而必挂「门禁未通过，已阻断导入」
//         （**合计 1823.08 正确 ⇒ 解析层无辜，纯前端契约错位**）。同批修：分→元 `(x||0/100)` 只在假值
//         分支除 100（真值放大 100 倍）；预览期 platform 必空 ⇒ 云函数改回 `platform_missing` 提示位、
//         阻断只留 confirm 分支（否则 picker 与按钮同屏却永远点不到 = 死锁）。
//         判据 = V-1 两侧取值非退化 + V-2 三值逐字相等（契约本身）+ V-3 行为判据（云函数返回 C ⇒ 页面判得出）
//         + V-3-② 自失效护栏（字母 'C' 必须判不出）+ V-4 去注释后源码零残留。12 条断言）
//       + 行内提示折叠守卫（tools/check_hint_fold.js，R234/J1：**月录入页 16 处行内长提示（累计 708 字、
//         最长 92 字）此前全部平铺** ⇒ 与 2026-09-21 李老师对 scope 的反馈同源（「文字太长、占地方」），
//         按同一逻辑处理：收进折叠块，默认只留一行引导语。本仓早有三处成熟折叠实现
//         （fill-guide / scope-fold / 外卖折叠含持久化）⇒ 本批是**推行已验证模式**，不是新发明交互。
//         根因：**平铺的长提示会把人挤走**，而「收起来」如果没人守，下一批改动很容易被悄悄改回
//         `<view class="hint">`（页面照样渲染、只是又变长了 ⇒ 零报错、纯观感回退）。
//         判据 = A 组（9 处折叠块的 data-key↔guide↔body↔wx:if 四处自洽 + 目标 9 项全落地）
//         + B 组（单一 handler 真开关 / dataset.key 取键 / 无 key 早退 / `hintFold:{}` 默认收起 / 箭头字形）
//         + C 组（字号 ≥28rpx、触控行 ≥88rpx —— 本仓红线）+ D 组（terms 双副本逐字节 + 三处登记）
//         + S 组 5 条自失效护栏（wxml 非退化 / 折叠数 ≥ 目标 / 未一刀切（仍存短提示）/ 断言数下限）
//         + V 组负样本互证（旧平铺写法解析出 0 折叠块 ⇒ 判据能识别退化；key≠guide / 缺 wx:if 均可判红）。
//         24 条断言）
//       + R247：**形态 C 平台 picker 一致性守卫**（tools/check_picker_platform.js，R247）
//         —— 根因：形态 C（外卖商品销量）必须由用户**手选平台**，而 picker 的 value 与
//         云端 `SALES_SCHEMA.platform.enum`、术语单源 `reviewPlatformNames` 之间有三个
//         **全静默**的失效点：① 越界 value 被云函数拒收；② 缺术语键 ⇒ `label = NAMES[v] || v`
//         **回落成机器值**（界面直接显示 `jd_sku`，R246 接京东时实测）；③ enum 新增平台而
//         picker 没加 ⇒ 新平台选不到、且门禁全绿零报错。
//         判据 = S 扫描面（三道下界护栏防扫空） + A 正向（picker ⊆ enum 且每项有术语键）
//         + B 反向（enum 成员未进 picker 者必须逐一在显式排除名单内） + C 合成样本自检（4 条）。
//         15 条断言。
//       + R249：**裸写文档必须注入 is_deleted**（tools/check_doc_write_isdeleted.js，R249）
//         —— 根因：适配层读侧（list / listAll / countActive）一律强制注入
//         `is_deleted: false`，而微信云开发 where 是**严格等值**（undefined !== false）；
//         另一侧多处「裸写」（不走 adapter 的 `.doc(id).set({data:..})` / `.add({data:..})`）
//         **不写 is_deleted**，而 set 是 upsert + **整文档替换** ⇒ 文档建出来了但没该字段；
//         而接口照常回 SUCCESS、`written` 照常上涨（它数的是循环次数）
//         ⇒ 读侧静默过滤、前端空态、**两端零报错**。
//         真云实证：导入淘宝闪购《商品销量》⇒ 落库回 `{code:SUCCESS, written:354}`，
//         而生产读路径 `getDishReview` 读回 `takeaway: null`（用户可见 = 「单品毛利复盘·外卖」没变化）。
//         判据 = **交叉判据**（不是「见裸写就红」）：写侧集合 ∩ 「被软删过滤读」集合 非空即红；
//         配 S 扫描面非退化 + 锚点在场两道自失效护栏。
//         ⚠️ `.update()` / `.remove()` 不入判据（字段级部分更新，不会移除已有字段）；
//         `da.get()` 也不在读侧集合内（它的判据是 `doc.is_deleted` 真值，undefined 为 falsy ⇒ 本缺陷免疫）。
//         39 断言。
//       + M3 枢纽页引导守卫（tools/check_hub_guide.js，R263：「三步走 + 分层 + 空状态」——李老师 2026-10-10 真机反馈「进来一脸懵：不知道这个模块能做什么、怎么做、结果去哪里看」；根因＝5 张分区卡**平级**摆着、零先后线索。判据＝三步走块真渲染 + 空状态必须**严格** `cardCount === 0`（写成 `<= 0` 会把"没读到(-1)"误判成空状态）+ 位置不变式（引导块必须在第一张卡之前）+ 卡名 ≡ 页面标题（`hub.takeawayTitle` ≡ `ledger.takeaway.title`）。17 断言 + 3 道自失效护栏）
//       + 导出投递守卫（tools/check_export_delivery.js，R265：真机反馈「点导出只弹导出完成，不知道文件在哪、什么格式」；
//         根因＝云函数落 CSV 后 openDocument(fileType 只认 doc/docx/xls/xlsx/ppt/pptx/pdf 七类) 必 fail，
//         而三处 fail 回调全是空的。判据＝默认出真 xlsx（SheetJS/base64；依赖缺失响亮失败、不许静默回退 CSV）
//         ＋ R266 扩 E 段 18 断言：月度报表必须有「当月摊销」行、每个数写清来源、摊销来源读 shop_amortize
//           台账且**禁止重算摊销公式**（引擎已有三个同源副本，再写一份＝静默错账）、表上加减 ≡ 引擎口径
//         + 前端投递单源（OPENABLE 恰 7 值且不含 csv/json · showMenu 必开 · fail 非空兜底转发）
//         + 三处调用点全走单源（禁第二份 downloadContent）+ 文案三处齐。25 断言 + S/A/B/C/D 五组）
//       🔒 另：本文件对**每个套件的 stdout**做「段标题下零断言即判红」审计（R66 主体，见 auditAssertions）。
// 🔒 上面这句数量由本文件内的 guardSuiteCount() **自动校验**（R59）；改这句以外的任何套件增删都会立刻转红。
//       + 金额精度守卫（tools/check_money_precision.js，R298：「元 → 分」是**唯一必须做浮点乘法的边界**
//         （× 100），而单源 `common/money.js::yuanToFen` 写了、sync 进 51 个云函数包，**业务代码一处都没用**
//         —— 19 处各自裸写 `Math.round(元 * 100)`。裸写在 IEEE754 下半步（真值恰为 x.xx5）会**静默少进 1 分**：
//         三位小数全域 18 万点错 1147 点、成本引擎 qty×(净料万分之元) 600 万组合错 3528 处，方向恒为偏小。
//         ⚠️ 免责面：两位小数（老板日常输入形态）穷举 100 万点原本就 0 错 —— 不是"金额体系全错"。
//         判据 = S 扫描面 + A 行为穷举 + B 前后端双副本等价（合法域逐点 / 差异精确落在非法域）
//         + C **登记清单 fail-closed**（全仓 78 处 `* 100` 按 IDENT/PAREN/LITERAL 三形态桶穷尽对账，
//           逐点具名登记 kind + 语义理由；未登记 / 登记失效 / 计数不符一律判红；money 必十进制安全、
//           带 money 下界防"批量改标成 ratio 绕过"）+ D 正负样本互证 + 断言数下界）
//         🔴 观测覆盖率（立此判据的根因）：旧判据只认**命名像"分"**的标识符 ⇒ 面内 77 处仅见 17 处
//            （22.1%），`promoFen`/`packTotal` 之外的 `c.sum`、`)](`、`448 * 100` 三种书写形态全在盲区；
//            升级为登记清单后 78/78 全登记 —— 覆盖面由**语义**决定而非命名习惯。
//       + M3 毛利率色阶单源守卫（tools/check_m3_margin_bands.js，R298Y：规范 §M3.8 的「≥60 绿 / 40~60 黄 /
//         <40 红」被抄三份且互相打架 —— 筛选 30 / 色带 40 / 文案 30 ⇒ 毛利 35% 的卡**色带判红、筛选取中**
//         （用户可见自相矛盾），而 `marginHigh|marginMid|marginLow` 在 tools/ 下**零命中**（判据只守形态不守行为）。
//         修 = 单源化到 `utils/marginBand.js`（阈值 + 文案 + 色值，页面与 wxml 一律引用；terms 那三个键整体撤掉
//         —— 双副本无法 require 同一相对路径）。判据 = ① 单源取值 ② **行为实跑 22 例**（含反恒真锚点
//         `matchBand('mid',35)===false`、`colorOf(35)==='#e74c3c'`）③ 全仓无游离阈值字面量 ④ 双副本键定义不回流
//         ⑤ 扫描面下界（81 文件）+ 正样本锚点）
//       + M3 成本卡跨页往返保真守卫（tools/check_m3_card_roundtrip.js，R298Y：抓两处零覆盖缺陷 ——
//         ① `onCopy` 把套餐子卡行当手工行送、丢 `sub_card_ref` ⇒ validate 强制要求 ⇒ **复制套餐卡 100% 失败**；
//         ② `version.js::doRestore` 读 `v.card_type`/`v.specs`，而 `load()` 的 list 映射**从未赋值**这两键
//         ⇒ R297-⑥ 注释声称"恢复不再降级"实为**空修复**（行为仍是它描述的 bug）——本仓同族病第 4 型「修了一半」。
//         判据 = ① 卡级往返（doRestore 的每个 `v.X` ⊆ load 映射产物 = 顶层键 ∪ 直接引用，容 `calc_mode_key` 派生键）
//         + ② 行级往返（同族；且必须 ∈ 出参层 lineToOut）+ ③ 复制面（onCopy 的 `l.X` ⊆ getCostCard::lineToOutput）
//         + ④ 函数体抽取 fail-closed / 集合下界 / 正样本。⚠️ **剥注释是判据成立的前提**：不剥则注释里的字段名
//         会喂饱两个集合 ⇒ 缺陷②永远抓不出来（首版实测））
//       + 云函数出参 `truncated` **消费面**守卫（tools/check_truncated_surfaced.js，R299：本仓同族病
//         的**最后一公里** —— `dataAdapter.js::listAll` 明文要求「达上限仍有剩余 ⇒ 调用方**必须**把这个
//         事实透传到出参（**可见降级**）」，四个云函数照做了、**前端曾零消费**（全仓 grep `truncated`
//         在 pages/utils/miniprogram 下为空）⇒ 超 LIST_TOTAL_CAP(20000) 时复盘榜 / 账单列表 / 成本卡列表
//         **静默少行**，页面照常渲染、零提示。判据 = ①**生产者面**（从 `cloudfunctions/*/index.js` 的
//         `ok({...})` 里**实扫**出真的回了 `truncated` 的函数 —— 不写死名单，且必须同时认 `truncated:` 与
//         **简写** `truncated,`，首版只认冒号曾漏掉 getSalesBills）+ ②**契约面**（`dataAdapter` 的
//         「必须透传 / 可见降级 / LIST_TOTAL_CAP 是显式常量」原话仍在）+ ③**消费者面 fail-closed 登记表**
//         （每个碰过 emitter 的页面文件：要么消费 `isTruncated`、要么在 `EXEMPT` 里带 why ⇒ 未表态即判红；
//         且登记表**无僵尸键**（文件改名后豁免悄悄失效）**无空转键**（豁免表变成躲避修复的垃圾桶））
//         + ④**反恒真**（未消费样本必须判不通过）+ 三个真消费点正样本）
// ⚠️ 另有两处在重启键 specs/dev-specs/★知识存储点_2026-09-10.md（§1.1 一键校验入口行 + 「套件数会漂」行），
//    那两处仍是**人工面**，改 SUITES 后须手动跟（A–L 无一组能发现重启键自相矛盾）。
// 用同一个 node（process.execPath）跑子进程，避免多解释器/环境问题。
//       + 分享卡片守卫（tools/check_share_card.js，R395：此前全仓零 onShareAppMessage ⇒ 微信一律
//         拿小程序名当分享标题，对方只看到「店算」两个字；三页（M1 结果 / M2 测算 / M3 菜品）接线
//         `utils/shareCard.js` 单源，判据 = 标题真带本店算出的数 + 页面不自己拼 + 反恒真）
//       + 异常核对清单接线守卫（tools/check_anomaly_wiring.js，R399：规则层 R396 曾**全仓零生产调用**
//         ⇒ 规则再对、老板也看不见。判据 = 真 require + 真调用且**锚在 loadChecklist 函数体内** +
//         目标月快照必须来自本页 getLedger 出参 + 契约面「toSnapshot 需求集 ⊆ getLedger 产出集」+ 反恒真）
//       + AI 授权两函数自测（cloudfunctions/grantAiConsent/selftest.js、revokeAiConsent/selftest.js，R403）：规则层守的是**授权语义**不是接口形状 —— scope 是能力粒度（布尔与未知能力必须拒收）、条款版本必须与服务端当前一致（旧同意不得覆盖新条款）、已过期有效期不许落库、撤回三态与"已撤回不刷新时间戳"、派生结论按 consent_id 清且清不干净必须 clear_pending 显式降级；接线面另判幂等早于首个写与 stats.updated。
//       + AI 授权**读侧**自测（cloudfunctions/getAiConsent/selftest.js，R405）：守的是「记录 → 前端能直接用的状态」这一层翻译 ——
//         四态穷尽（none/active/expired/revoked）、撤回优先于过期、`expire_at=0` 不算过期、条款升级时能力必须为空、
//         出参键集合精确（不外泄 user_id）、读函数**零写库/零审计**、无记录也走 ok（正常态不报错）。
//       + 原料改价「成本卡不会自己跟着变」告知守卫（tools/check_material_price_impact.js，R406 · 队列 #19）：
//         守的是**文案与机制一致** —— O5 原拟文案「所有用该原料的菜成本已自动更新」在本仓是假承诺
//         （成本卡快照隔离，只有 syncCostCard 才生成新版本）⇒ 老板会按没变的成本定价。
//         六条腿：基线真赋值（防"判据在、数据没有"恒真）/ onSave 体内真比对 + 真调用（剥注释 + 锚函数定义体）/
//         tellPriceImpact 内真弹窗 + dry_run 探测 + 跳影响面页 / 话术不得含「已自动更新」且必须点明「还是旧价」/
//         两个弹窗按钮 ≤4 字符（平台硬限制，变量引用时 check_modal_button_len 抓不到）/ 合成样本 + 真实变异反恒真。
//       + 成本卡「追加型写」前端重入保护守卫（tools/check_write_reentry_guard.js，R408 · 队列 #20）：
//         守的是**双击语义** —— 这是「修了但没修好」的典型：R73 服务端幂等注释自称挡「网络重试 / 双击」，
//         但 `findPriorResult` 按 `(shop_id, idempotency_key)` 查，而前端 38 处键全是 `前缀 + Date.now()`
//         ⇒ 每次点击都是新键 ⇒ 双击被认成两次不同请求 ⇒ 照旧 INSERT 第二个版本。
//         而 `showLoading({mask:true})` 的遮罩是**渲染后**才拦点击的，同一帧派发的第二个 tap 早已入队。
//         ⇒ 唯一有效位置是「首个 await 之前同步置位并返回」。五条腿：函数仍在 / 仍含写调用 /
//         守卫早于首个 await / 标志真被置位（否则判据恒假）/ 标志真被复位（否则一次失败永久锁死）；
//         另守幂等键仍在下传（拆掉它连网络重投都失守）。合成样本 5 段 + 真实变异 6 组反恒真。
//       + 发布前清单数字与单源一致守卫（tools/check_release_checklist.js，R410 · 队列 #22）：
//         守的是**活文档与单源之间没有机器契约** —— `review/CHECKLIST_正式版发布前必做.md` 自称活文档、
//         是发布当天照着执行的清单，R410 实测其数字全面漂移且**文件内部自相矛盾**（标题 27 集合 / B1 写 25；
//         云函数 43/42/44 三套并存 vs 单源 55）。照它执行会漏建 4 条索引，其中 `shop_ai_consent` 的
//         `idx_ai_consent_user_shop` 是 unique ⇒ 重复授权产生多条记录、判定取错行（静默错，真机只表现为"慢"）。
//         七条腿：库结构三元组 / §B 标题 / B1 集合数 / B2 索引数 / D1 部署数 / 云函数数与目录数 / **全局反查**；
//         全局反查带「历史快照必须显式标注」的豁免 —— 豁免来自"标注"而非"恰好不匹配"（B8/B9 同形态对照证明）。
//         单源用 require 运行时实读（不数行、不手抄）；合成样本 11 段 + 真实变异 5 组反恒真。
// R412 新增 input-keyboard（`tools/check_input_keyboard.js`，输入框键盘类型必须能表达字段定义域）：
//         小程序 `<input type="number">` 是**纯整数键盘**（无小数点），而「刷卡费率」默认值就是 0.6、
//         平台抽成常见 21.5 / 22.5、「一件 12.5 公斤」的换算量也带小数 ⇒ 老板**填不进真值**，
//         只能填 6 / 22 / 13 ⇒ 挂钩费率被放大 10 倍/抹掉 0.5 个点 ⇒ 保本额静默失真、零报错。
//         判据 = A 与同一父容器 `%` 单位配对的 input 必须 digit（窗口取到下一个 `</view>`，
//         不用固定字符数，否则下一行的百分号会把上一行的整数框误判成百分比框）+ B 换算量必须 digit
//         + C 纯计数字段不得被判成百分比框（反向防过宽）+ D 已知 9 个百分比字段必须全被扫到
//         （空集会让 A 腿恒真）。合成样本 7 段 + 真实变异 4/4 反恒真。28 断言。
//       + wx:key 稳定性守卫（tools/check_wxkey_stable.js，R606-bis：**含 <input>/<textarea> 的 wx:for 循环不得用位置键 index/idx、须稳定键 rid**）。
//         根因=R606 外卖收入「填入总数后下方输入框填不进/丢焦点」：行级 wx:for 用 wx:key="index"（位置键）+
//         每次按键 setData 整体重赋值数组 ⇒ 原生 <input> 按下标复用 DOM 节点 ⇒ 重渲染后节点身份错位。
//         同族 5 处对象数组循环已注入稳定 rid 键并闭环；matrix 五个维度档位经审计为标量按位更新（非 R606 形态），
//         已回退原始标量数组并列入本守卫白名单（详见守卫内 WHITELIST 注释）。本守卫锁死整类缺陷复发
//         （含 6 项影子样本自证 + 扫描面下界 31 文件 + R606 锚点命中 input.wxml 4 处 g.rows 循环均 wx:key="rid"）。
// ⚠️ 不在 CI 之外假定任何 secrets；纯本地静态 + 单测。

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NODE = process.execPath; // 当前执行的 node，子进程复用

// [展示名, 相对根的路径]
const SUITES = [
  ['门禁 A-L',            'specs/dev-specs/prototype/check_error_codes.js'],
  ['verify_seed_data',    'specs/dev-specs/prototype/verify_seed_data.js'],
  ['test_poc1',           'specs/dev-specs/prototype/test_poc1.js'],
  ['test_poc2',           'specs/dev-specs/prototype/test_poc2.js'],
  ['test_poc3',           'specs/dev-specs/prototype/test_poc3.js'],
  ['test_poc4',           'specs/dev-specs/prototype/test_poc4.js'],
  ['batch0 代码自测',     'cloudfunctions/common/__tests__/batch0_selfcheck.js'],
  ['batch1 代码自测',     'cloudfunctions/calcMonthlyProfit/selftest.js'],
  ['batch2 代码自测',     'cloudfunctions/calcAmortize/selftest.js'],
  ['静态路径检查',        'tools/check_requires.js'],
  ['页面声明守卫 R44',    'tools/check_pages.js'],
  ['合规守卫 R42',        'tools/check_compliance.js'],
  ['单源派生守卫 R50',    'tools/check_admincore.js'],
  ['自测形状守卫 R66/67/68', 'tools/check_selftest_shape.js'],
  ['幂等覆盖守卫 R73',    'tools/check_idempotency.js'],
  ['建库单源同步守卫 R74', 'tools/check_schema_sync.js'],
  ['交接面引用位置守卫 R77', 'tools/check_handoff_paths.js'],
  // ===== 核对单派生守卫（R79 · 复审方 round33 裁定「方案②」）=====
  // 用**整份重算逐字比对**覆盖派生件 —— S4 那种"抽数字比对"覆盖不了 §3 那 40 行正文，
  // 而那才是人真正照着操作的部分。硬要求：剥 BOM + CRLF 归一（不归一 ⇒ 入库后首次拉取假红）。
  ['核对单派生守卫 R79', 'tools/gen_index_checklist.js', ['--check']],
  // ===== 已证伪短语守卫（R85 · 复审方 round36 提议，本轮提前做）=====
  // 目的：R60/R77/R82/R84 四次都是「否定式断言的时效性没人守」，且四次都靠人 grep。
  // 判据不是"句子长什么样"，而是"概念 + 上下文标记" —— 已证伪说法必须带豁免标记，
  // 政策类必须带政策标记 ⇒ 引述天然放行，不必要求写作者改写措辞去躲关键词。
  ['已证伪短语守卫 R85', 'tools/check_stale_claims.js'],
  // ===== 批次 3 · POC2 BOM 两层 / 循环拦截 / 快照（7 个云函数各自单测）=====
  ['batch3-calcBom',      'cloudfunctions/calcBom/selftest.js'],
  ['batch3-detectCycle',  'cloudfunctions/detectCycle/selftest.js'],
  ['batch3-saveMaterial', 'cloudfunctions/saveMaterial/selftest.js'],
  ['batch3-saveCostCard', 'cloudfunctions/saveCostCard/selftest.js'],
  ['batch3-syncCostCard', 'cloudfunctions/syncCostCard/selftest.js'],
  ['batch3-getMaterial',  'cloudfunctions/getMaterial/selftest.js'],
  ['batch3-getCostCard',  'cloudfunctions/getCostCard/selftest.js'],
  // ===== 批次 4 · M1 结账归档 + M2 沙盘 + 摊销 + 账保存（各自单测）=====
  ['batch4-archiveMonth', 'cloudfunctions/archiveMonth/selftest.js'],
  ['batch4-calcSandbox',  'cloudfunctions/calcSandbox/selftest.js'],
  ['batch4-getAmortSchedule', 'cloudfunctions/getAmortSchedule/selftest.js'],
  ['batch4-saveLedger',   'cloudfunctions/saveLedger/selftest.js'],
  // ===== batch4 补齐（R57）：此前只有结构类检查覆盖、行为无机器断言 =====
  ['batch4-getLedger',      'cloudfunctions/getLedger/selftest.js'],
  ['batch4-getMonthList',   'cloudfunctions/getMonthList/selftest.js'],
  ['batch4-getShopContext', 'cloudfunctions/getShopContext/selftest.js'],
  ['batch4-getCardVersions', 'cloudfunctions/getCardVersions/selftest.js'],
  ['batch4-saveAsset',      'cloudfunctions/saveAsset/selftest.js'],
  ['batch4-saveShopSetting', 'cloudfunctions/saveShopSetting/selftest.js'],
  // ===== 批次 5 · 付费全流程（配额 + 订单 + 回调 + 权益 + 提醒 + 订单记录）=====
  ['batch5-checkQuota',        'cloudfunctions/checkQuota/selftest.js'],
  ['batch5-payCreateOrder',    'cloudfunctions/payCreateOrder/selftest.js'],
  ['batch5-payCallback',       'cloudfunctions/payCallback/selftest.js'],
  ['batch5-payQueryEntitlement', 'cloudfunctions/payQueryEntitlement/selftest.js'],
  ['batch5-payRenew',          'cloudfunctions/payRenew/selftest.js'],
  ['batch5-payExpireNotify',   'cloudfunctions/payExpireNotify/selftest.js'],
  ['batch5-payOrderList',      'cloudfunctions/payOrderList/selftest.js'],
  // ===== 批次 6 · 管理后台（鉴权 / 调权 / 录单 / 退款 / 导出）=====
  ['batch6-adminInit',          'cloudfunctions/adminInit/selftest.js'],
  ['batch6-adminLogin',         'cloudfunctions/adminLogin/selftest.js'],
  ['batch6-adminRefreshToken',  'cloudfunctions/adminRefreshToken/selftest.js'],
  ['batch6-adminLogout',        'cloudfunctions/adminLogout/selftest.js'],
  ['batch6-adminRevokeToken',   'cloudfunctions/adminRevokeToken/selftest.js'],
  ['batch6-adminQueryUser',     'cloudfunctions/adminQueryUser/selftest.js'],
  ['batch6-adminGrantEntitlement', 'cloudfunctions/adminGrantEntitlement/selftest.js'],
  ['batch6-adminManualOrder',   'cloudfunctions/adminManualOrder/selftest.js'],
  ['batch6-adminOrderList',     'cloudfunctions/adminOrderList/selftest.js'],
  ['batch6-adminRefundMark',    'cloudfunctions/adminRefundMark/selftest.js'],
  ['batch6-adminExport',        'cloudfunctions/adminExport/selftest.js'],
  // ===== 批次 7 · 体验打磨（表单校验 / 防重复 / 多店铺 / 导出 / 注销）=====
  ['batch7-getShopList',     'cloudfunctions/getShopList/selftest.js'],
  ['batch7-exportData',      'cloudfunctions/exportData/selftest.js'],
  ['batch7-deleteAccount',   'cloudfunctions/deleteAccount/selftest.js'],
  ['batch7-utils',           'tools/selftest_batch7.js'],
  // ===== 批次 8 · UI 走查修复（result 三态 / amortize 初值 / 月份占位 / 两 key 拆分 / tab 不满宽 / 按钮抽类）=====
  ['batch8-ui-fix',          'tools/selftest_ui_fix.js'],
  // ===== 批次 8b · 功能补齐（A1 费用四大类 / A2 二级细项 / A3 分类种子 / B1 年月 picker / C1 mine 三 cell / D1 结果下钻 / E1 引导文案 / F1 术语统一）=====
  ['batch8b-features',       'tools/selftest_batch8b.js'],
  // ===== 批次 8c · 用户两大诉求（H1 摊销资产多次采购「二次摊销」/ H2 填表引导：每类口径 + 填写口径折叠块）=====
  ['batch8c-amort-batches',  'tools/selftest_batch8c.js'],
  // ===== 上线前 AD 缺口补齐（G1 字号 / G2 触控 / G3 adjust-position / G4 热更新 / G5 头像昵称 / G6 触觉反馈 / G7 场景值 / G8 断网提示 + debounce 清理）=====
  ['ad-gates',               'tools/selftest_ad_gates.js'],
  // ===== R95 证据文件留证元信息（纯读声明 vs 写入痕迹须自洽 / 前置时刻 ≤ 采集时刻）=====
  ['evidence-meta',          'tools/check_evidence_meta.js'],
  // ===== R97 跨函数数据契约（da.get 的 _id vs 业务主键兜底 / 同义字段在 DB 读取点必须兼容）=====
  ['data-contract',          'tools/check_data_contract.js'],
  // ===== R45 iOS 虚拟支付入口（付费入口必须做 iOS 过滤，防 iOS 端可下单被审核拒）=====
  ['ios-pay-guard',          'tools/check_ios_pay.js'],
  // ===== 环境 ID 就绪（env.js 占位符静默回落缺口：ACTIVE_ENV 切 prod 而 ID 未填 ⇒ 全站云调用瘫痪且无告警）=====
  ['env-ready',              'tools/check_env_ready.js'],
  // ===== 派生件 .docx 内容守卫（round53 补：verify_docx.py 是权威判据却从未挂 SUITES，
  //       导致「66/66 全绿」并不包含 docx 校验；本项把它变成每次门禁必跑。fail-closed：python/docx 缺失即红）=====
  ['docx-derive',            'tools/check_docx_derive.js'],
  // ===== 禁用词表守卫（round56 补：TERMS.forbidden 13 个关键词全仓零守卫引用、SUITES 无术语套件
  //       ⇒ 写进文案也没人知道。扫描面=文案源 TERMS/ERROR_MESSAGES + pages/**/*.wxml 可见文案；
  //       豁免 EXEMPT 与待裁决 DEFERRED 均须带 by/date/reason，且双向防腐（僵尸豁免也判红）。
  //       根因与 R86「索引已建≠生效」、round53「verify_docx.py 未挂 SUITES」同族：判据存在 ≠ 被自动执行）=====
  ['terms-forbidden',        'tools/check_terms_forbidden.js'],
  // SUITES 覆盖守卫 R93（round60）：本仓两次踩「新判据忘了挂 SUITES 且无人报警」——
  //       round53 的 tools/verify_docx.py（权威判据却从未登记）、round55 的 TERMS.forbidden（零守卫引用）。
  //       与 R86「索引已建≠生效」同族：判据存在 ≠ 判据被自动执行。此套件把「覆盖率」本身变成被校验对象
  //       ⇒ 第三次同类疏漏会在门禁当场转红，不再依赖某轮巡检恰好扫到。
  ['suite-coverage',         'tools/check_suite_coverage.js'],
  // 套件数口径守卫（round61）：R59 只守本文件头注 ≡ SUITES.length，而重启键
  //       specs/dev-specs/★知识存储点_2026-09-10.md 的两处「套件数」是**人工维护面**（该文件自己就写着
  //       「改 SUITES 后两处都要跟，否则重启键自相矛盾而 A–L 无一组能发现」）。
  //       round60 新增第 69 个套件后确实漏跟 ⇒ round61 实扫：重启键两处仍写 68、实算 69（漂移已发生且无人报警）。
  //       与 R86「索引已建≠生效」、round53「判据存在≠被执行」同族：权威入口写的数 ≠ 机器实算的数。
  //       此套件把「口径 ≡ 实算」变成常驻断言；历史陈述（review/ 下的旧计数）按只增不改放行，
  //       并用前提守卫证明排除面没打错。
  ['suite-count-claims',     'tools/check_suite_count_claims.js'],
  // 云函数清单守卫 R98（round62）：core/10「云函数清单与接口契约」自称「单一文档列出全部云函数」，
  //       实测双向漂移 —— 8 个已部署函数零出现、4 个表内名字从未落地为目录 ⇒ 写码 AI 拿它当基线会漏 8 个、
  //       并按 4 个不存在的名字造代码。与 R59「套件数」/ R74「索引计数」/ round61「重启键套件数」
  //       同族第 6 例：同一事实两处写、无机器校验。此套件做「契约文档 ≡ 实际目录」双向比对，
  //       并把「全集计数」做成单源声明（裸扫「N 个函数」会误杀 5 处子集/历史口径，已改语义级）。
  ['fn-inventory',           'tools/check_fn_inventory.js'],
  // 隐私政策占位符口径守卫 R99（round63）：上线唯一硬阻塞里唯一要李老师动手的一项，处数在仓里
  //       先后被记成 4 → 7 → 6，round51 修了 4 处陈述却漏跟重启键（round63 实扫发现仍写「7 处未填」）。
  //       与 round61「重启键套件数」/ R98「云函数清单」同族第 7 例：人工陈述面零机器校验。
  //       此套件做「文档口径声明 ≡ 剥反引号后实扫」双向比对，口径以语义标记编码进文本
  //       （裸扫「N 处」会误杀 4 处：19 处跳转计数 + 两处否定式引用「非 4 处」）。
  ['privacy-placeholders',   'tools/check_privacy_placeholders.js'],
  // 红线复核条数口径守卫 R100（round64）：core/04 §C「红线复核表（一票否决）」实算 12 行，
  //       2026-09-12 的校订（04 明写「原写 11 条红线…漏计 1 条」）**只更正了一处** —— round64 回源实扫发现
  //       05 审计单 / 06 工程治理（就在 **v1.0.0 提审发布**那一行）/ 写码阶段启动手册 三处仍写 11 条，零守卫。
  //       与 R59「套件数」/ round61「重启键套件数」/ R98「云函数清单」/ R99「隐私占位符」同族第 8 例。
  //       此套件做「单源声明 ≡ §C 实算行数 ≡ 全仓引用」三方比对；裸扫「N 条红线」会误杀校订说明行，
  //       故口径以语义标记编码进文本 + 历史行靠上下文标记放行，并用前提守卫证明排除面生效。
  ['redline-inventory',      'tools/check_redline_inventory.js'],
  // 功能页面清单口径守卫 R101（round65）：提审材料 §4「功能页面清单」是递交给微信审核的材料，
  //       而 R44（tools/check_pages.js）只守 app.json ↔ pages/ 文件，**不看提审材料一个字**
  //       ⇒ 加/删页面时材料清单静默过期，零守卫。同族第 9 例（人工陈述面 ≡ 实然）。
  //       此套件做「单源声明 ≡ app.json::pages 实算 ≡ §4 表格逐条双向」比对；
  //       裸扫「N 页」会误杀导出分页页数与子集页数，故判据用「全集语义锚点就近」两条腿。
  ['page-manifest',          'tools/check_page_manifest.js'],
  // 第 75 套件（round66 新增，R102）：商业化额度口径守卫 tools/check_quota_limits.js
  //       同族病第 10 例：免费/硬上限额度是**收钱口径**，单源 = initDb/collections.js 的
  //       SEED_FEATURES 中 plan_id='plan_free' 行 limits{shop:1,cost_card:5,hard_shop:200,hard_card:2000}（round121 起**配置化**），
  //       却被抄进 6 份 .md。实扫发现 core/04_核对清单.md:70 仍写「M3 成本卡免费上限 8」（v1.1 旧值，
  //       v1.3 改 3、2026-09-24 M3 v1.1 · D12 再调 5），而**同文件** :55/:64/:117 三处已同步 5 ⇒ 上线前核对清单与配置不一致即红。
  //       裸扫「N 张」必误杀（OBSOLETE 历史版、演进链「8→3→5」、「第 6 张触发」序号、core/12 的云资源「硬上限」）
  //       ⇒ 判据用「类别锚点就近 + 额度语义 + 版本号/单位数排除」三条腿。
  ['quota-limits',           'tools/check_quota_limits.js'],
  // 第 76 套件（round67 新增，R103）：集合权限矩阵口径守卫 tools/check_collection_perms.js
  //       同族病第 11 例：集合权限是**安全边界**口径（AD-9 客户端不直连 DB，默认安全态
  //       = 仅管理端可读写），单源 = collections.js::COLLECTIONS（25 张），人工面 = core/15 §2 表格；
  //       实扫 tools/ 与 prototype/ 零引用 core/15 ⇒ 与单源**零守卫**（R74 的 S1~S5 不看它一个字）。
  //       加/删集合时 R74 会要求同步镜像与文档计数（绿），但 core/15 静默过期 ⇒ 新集合留在默认
  //       「仅创建者可读写」⇒ 客户端可直连越权。判据＝声明 ≡ 表格行数 ≡ 单源三方 + 逐条双向 +
  //       权限模式白名单 + 序号连续 + 三道前提守卫（防列错位零命中假绿）。
  ['collection-perms',       'tools/check_collection_perms.js'],
  ['privacy-collection',     'tools/check_privacy_collection.js'],
  // 第 78 套件（round69 新增，R105）：验收自检通过数口径守卫 tools/check_acceptance_counts.js
  //   根因＝《02_模拟测试数据集》是验收唯一标准，其机器落点 verify_seed_data.js 的**通过数**
  //   被 5 处文档记成 41、实跑已是 48（同一份重启键里 §1.1 行写 48/48、另一处却仍写 41/41；
  //   verify_all.js 收尾注释也早写着 48）⇒ 与 round61 套件数同族第 13 例。
  //   后果＝「期望通过数」被写低即**下界保护失效**：断言从 48 掉回 41 时文档仍说 41 符合预期
  //   ⇒ 7 条断言静默丢失而验收照旧判绿。判据＝**真跑脚本**取实算（不抄字面量，fail-closed）
  //   ≡ 唯一声明处（core/14 语义标记）≡ 全仓锚点就近的当前态引用（N/N 全绿 与 N 通过/M 失败
  //   两种句式分别归一）+ HIST 排除面前提守卫。
  ['acceptance-counts',      'tools/check_acceptance_counts.js'],
  // 第 79 套件（round70 挂入，R106 由并发方 round71 起草、我方独立复核后代为集成）：
  //   后台鉴权安全参数口径守卫 tools/check_admin_auth_params.js
  //   根因＝`_adminCore/adminAuth.js` 的 LOCK_AFTER_FAILS / LOCK_DURATION_MS / TOKEN_TTL_MS 三个
  //   **安全边界常量**被抄进 6 份 .md，而 R50 `check_admincore.js` 只守「11 份副本 ≡ 单源逐字节一致」、
  //   **不看常量取值** ⇒ 把锁阈值放松成 10 次 / token 放宽成 30 天后，文档仍写 5 / 7，
  //   李老师按文档验收与对外承诺的安全强度**与实际运行值不符**。与 round61 套件数同族第 14 例。
  //   ⚠️ 本条由 round60 立的元守卫 `check_suite_coverage.js` **当场抓出**（首报「未挂 SUITES」），
  //   是第 4 例「判据存在 ≠ 被自动执行」的第三次复发、也是元守卫第二次自证价值。
  ['admin-auth-params',      'tools/check_admin_auth_params.js'],

  // 第 80 套件（round73 新增，R107）：套件断言数口径守卫 tools/check_suite_assert_counts.js
  ['suite-assert-counts',    'tools/check_suite_assert_counts.js'],
  // 第 81 套件（round74 新增，R108）：云函数 selftest 通过数口径守卫 tools/check_fn_selftest_counts.js
  //   —— 根因＝POC2 七函数 selftest 实跑 108 项而重启键仍写 83 项，
  //   通过数是**下界**，写低了 ⇒ 25 条断言静默丢失仍判绿（与第 13/15 例同族，向云函数层推广）
  ['fn-selftest-counts',     'tools/check_fn_selftest_counts.js'],
  // 第 82 套件（round76 新增，R109）：状态陈述矛盾守卫 tools/check_stale_status.js
  //   —— 根因＝core/13「决策与待办总览」§6 标题仍写「下一批待修…本轮正式排进"下一批"」，
  //   而同节正文早已写「2026-09-19 round39 已修复」+ 27 行落地明细；页脚两段带日期的警告
  //   也仍称 §5「未决策、未处置」、§6/§7「均为待修」（三者均已于 09-19 闭环）。
  //   即「事项闭环后只改正文、标题/页脚停在旧时态」，同族病第 17 例（前 16 例多为数字漂移，
  //   本例是时态漂移），A–L 无一组可测。判据见该文件头注释。
  ['stale-status-guard',     'tools/check_stale_status.js'],
  // 第 83 套件（round78 新增，R110）：收入渠道字典口径守卫 tools/check_income_channel_seed.js
  //   —— 根因＝前端 terms 堂食 7 项 / 后端种子 SEED_INCOME_ITEMS 堂食 5 项，**已分叉且零守卫**
  //   （selftest_batch8b 只守前端侧；check_schema_sync 只看集合与索引）。分叉自 round69 起挂 5 轮靠人记。
  //   本守卫**不裁定**哪侧为准：只硬判「原型副本 ≡ 云函数副本」「其他业务收入前后端一致」，
  //   堂食分歧走**冻结 + 防扩散**（差异集合 ≡ core/13 在册集合，双向含僵尸防腐）。
  ['channel-seed-guard',     'tools/check_income_channel_seed.js'],
  // 第 84 套件（round80 新增，R111）：经营红线阈值口径守卫 tools/check_redline_thresholds.js
  //   —— 根因＝M1 开发规范 M1.6「四红线」（房租≤15% / 人工≤20% / 毛利率≥55% / 损耗≤5%）
  //   是模块写码基线里的经营预警口径，当前态只在 M1 规范（表 4 行）与 M3 规范（引用行）两处，
  //   而 tools/ + prototype/ 对这两份**零引用**（round80 引用次数扫描实测 0/0）⇒ 改任一侧无人报警。
  //   裸扫「房租|人工|毛利|损耗 + 数字%」当场误杀 49 处合法口径（S3 测试数据 / 用例损耗 /
  //   PRODUCT_PLAN 另一套警戒线）⇒ 走语义标记单源 + 弱面只明示（坑⑭ 第八次印证）。
  ['redline-thresholds',     'tools/check_redline_thresholds.js'],
  // 第 85 套件（round81 新增，R112）：微信审核硬红线口径守卫 tools/check_audit_redlines.js
  //   —— 根因＝`core/11_微信审核自查清单.md` §2「审核硬红线清单」自称「权威计数」且是**提审前逐条勾的面**，
  //   实扫 6 条；而 `tools/`+`prototype/` 对 core/11 **零引用**，既有的 R100 `check_redline_inventory.js`
  //   把 LIST_REL 写死为 `core/04`，**不看 core/11 一个字** ⇒ 该口径长期零守卫（同族病第 19 例）。
  //   ⚠️ 当前实扫**零漂移**（全仓仅清单标题一处提及）⇒ 本守卫是**防复发**，不是修缺陷。
  //   裸扫「N 条红线」会误杀重启键演进链里的历史值（12/11）⇒ 走语义标记 + 锚点就近 ±30（坑⑭/⑯）。
  ['audit-redlines',         'tools/check_audit_redlines.js'],
  // 第 86 套件（round82 新增，R113）：限流阈值口径守卫 tools/check_rate_limit_params.js
  //   —— 根因＝`RATE_LIMITED` 的「写操作 > 60 次/分钟（openid 维度）」是批次 0 投喂基线 §2.2.5 明写的口径、
  //   且落在这份统一错误码表（对外契约）里；代码单源 `common/rateLimit.js` 的 `MAX_WRITES=60`/`WINDOW_MS=60000`
  //   连同 42 份扁平副本 `cx_rateLimit.js` 实扫零漂移，但 `tools/`+`prototype/`+verify_all 对 `MAX_WRITES` **零引用**
  //   ⇒ 把阈值改成 600（限流形同虚设）或 6（正常用户被拒），文档仍写 60、门禁全绿（同族病第 20 例，防护性边界口径）。
  //   ⚠️ 当前实扫**零漂移**（43 处同值）⇒ 本守卫是**防复发**，不是修缺陷。
  //   裸扫「60」会误杀 `60 * 1000` / 60rpx / 7 天 24h 等合法口径 ⇒ 走语义标记 + 锚点就近 ±40（坑⑭/⑯）。
  ['rate-limit-params',      'tools/check_rate_limit_params.js'],
  ['waimai-spec-sync',       'tools/check_waimai_spec_sync.js'],
  // ===== R85 · 月度录入页「外卖段」取数与录入（规范 §A.11：快速/分项模式互斥 · 粘贴提取求和 · 配平软提示 · 活动补贴自动带出）=====
  // ⚠️ 追加在 SUITES 末尾：R92/C3 守卫对既有「第 N 套件」序号声明有硬依赖，中间插入会打乱序号。
  ['takeaway-net',          'tools/check_takeaway_net.js'],
  // 后续批次的套件在此追加即可（如 batch2_selfcheck ...）；追加后记得同步头部注释里的套件数量。
  // ===== R115 主题色单源守卫：app.wxss 头部声明「旧橘黄已全量下线」但 tools/ 零引用 ⇒ 长期零守卫；
  //   round86 R85 当场复发（input.wxss 新引入旧橘黄且门禁 88/88 全绿）⇒ 去注释后扫全仓生效样式。
  ['theme-color', 'tools/check_theme_color.js'],
  // ===== R117 免费店铺数口径穿透守卫（同族病第 21 例，round88）：「M1 免费 1 个账套」在代码侧有
  //   两个互不引用的硬编码点（checkQuota::FREE_LIMIT.shop 与 getShopList::FREE_SHOP_LIMIT）；批次 A1 配置化后两者都读 feature_permissions.plan_free.limits ⇒ 旧判据退化为恒真，
  //   故 R117 改为「三处消费者必须引用同一配置键」+ 反向断言「不得再现额度字面量」（M3.22#9）。
  ['free-shop-limit', 'tools/check_free_shop_limit.js'],
  // ===== R118 归档补录宽限期口径穿透守卫（同族病第 22 例，round89）：「归档后 7 天内可补录、超过 7 天硬锁」
  //       是 core/13 §3 已锁死决策 + 用户可见承诺 + 写操作拦截边界，实扫却有四类互不引用的落点
  //       （计算常量 GRACE_DAYS_MS / 服务端错误文案 / 前端 i18n 四条 / 决策声明），
  //       `tools/` 对该常量零引用 ⇒ 改任一侧门禁全绿无人报警（承诺与拦截分叉）。
  ['archive-grace',        'tools/check_archive_grace.js'],
  // ===== R119 金额框同行守卫（同族病第 23 例，round92）：见头部注释同名条目。
  //   判据只认 val-input，不得扩大到所有 <input> —— 「细项名 + 删除键」同层是合法设计（A4-④ 有样本钉住）。
  ['amount-input-row', 'tools/check_amount_input_row.js'],
  // ===== R120 外卖账单「粘贴形态」用例表守卫（同族病第 24 例 · 静默算错钱第 3 例，round93）：见头部注释同名条目。
  //   用例表单源 = tools/paste_cases.js（28 条 / A~E 五组）；守卫与 selftest_r85 A24 段跑同一张表。
  //   含 A6 前提证明：B/C 组用例对**旧实现**必须转红 ⇒ 证明本表不是恒真（变异 9 组零异常，见 review/evidence）。
  // ===== R121 费用项清单口径守卫（同族病第 25 例，round97）：见头部注释同名条目。
  //   背景：费用项清单四处副本此前**零守卫**（收入侧 R110 守的是 SEED_INCOME_ITEMS，不看费用侧）。
  ['expense-item-seed', 'tools/check_expense_item_seed.js'],
  // ===== R122 全仓 .js 语法编译守卫（round99）：见头部注释同名条目。
  //   背景：round97 T1 的插入脚本把 subpkg/biz/month/input.js 的 require 解构**拆成两条** ⇒
  //   微信开发者工具出码时编译失败、小程序根本起不来，而门禁报 94/94 全绿 ——
  //   因为**全仓没有任何套件编译过 .js**（check_requires 只查「require 路径存在」，
  //   前端 pages/ 与 miniprogram/ 又无任何套件 require，只在真机/模拟器里跑）。
  //   判据 = 每个受管 .js 至少能被引擎编译一次（vm.Script 同进程编译，不执行、不 spawn）。
  ['js-syntax', 'tools/check_js_syntax.js'],
  // ===== R123 WXML 结构完整性守卫（同族病第 26 例，round100）：见头部注释同名条目。
  //   背景：round97 T1 的**同一支插入脚本**（为 R85 补互斥 disabled）在把 input.js 的 require
  //   拆成两条（R122 记）之后，**同一轮**又把 subpkg/biz/month/input.wxml 的金额 <input> 从
  //   **属性集合中间**用 `/>` 收掉 ⇒ 其后属性行成了文本节点，真机渲染出整片英文
  //   （WXML 文本节点仍会插值 {{}} ⇒ 屏上是**求值后**的值，故像"英文报错"）。
  //   判据 A＝裸属性行（上一非空行已闭合）；判据 B＝标签配平（未闭合 / 错配 / 缺 >）。
  ['wxml-struct', 'tools/check_wxml_structure.js'],
  // ===== R351 · 「class 用了但没样式」守卫（2026-10-19）
  //   实扫发现 7 个 class 被 subpkg/tools/sandbox/*.wxml 引用、却从无定义：warn / warn-note /
  //   ipt-num / unit / entry-row / entry-btn / cmp。
  //   **能编译、能跑、零报错，只是长得不对** —— 最关键的那句「让价超过毛利率」的警告
  //   渲染成了普通黑字。既有守卫只看标签/属性/if-else 相邻性，没有一条把 wxml 的 class
  //   与 wxss 选择器做集合比对，本条补的就是这个缺口。
  ['wxml-class-defined', 'tools/check_wxml_class_defined.js'],
  // ===== R296c 页面卡片宽度冲突守卫（2026-10-14）：见头部注释同名条目。
  //   根因：`app.wxss .card { width:48% }`（首页九宫格专用）被 matrix/compare 两页复用而不覆盖
  //   width ⇒ 卡片半宽 ⇒ 卡内 flex 行的 <text> 被挤成「一字一行」（用户：「原来都是竖版的字体」）。
  ['page-card-width', 'tools/check_page_card_width.js'],
  // ===== R124 页面术语键「引用即存在」守卫（同族病第 27 例，round108）：见头部注释同名条目。
  //   根因：WXML 对 `{{undefined}}` **不报错**，静默渲染成空 ⇒「少映射一个术语键」在真机上
  //   表现为**空白按钮 / 空白文案 / 空白 placeholder**。R122 只验 .js 能否编译、R123 只验
  //   属性有没有错成文本，而**没有任何套件检查页面引用的术语键是否真的存在**。
  //   判据 = ① 反查 terms（`TERMS.<组>.<键>` 必须解析得出）+ ② 反查页面 t（wxml 的 `t.<键>`
  //   必须在同页 `t:{}` 里）；配 S1~S4 自失效护栏防扫描面被写窄。
  ['page-terms', 'tools/check_page_terms.js'],
  // ===== R125 流程出口与折叠守卫（同族病第 28 例，round109）：见头部注释同名条目。
  //   根因：李老师一次报四件事（摊销删不掉 / 摊销页零出口 / 外卖假折叠 / 板块无区隔），
  //   全是「代码里明明有路、用户却走不通」。既有前端三守卫（R122 编译 / R123 属性 / R124 术语键）
  //   都只判「能不能跑起来」，**无一条判「走得通」** ⇒ 这四类回归此前是零机器覆盖区。
  //   判据 = A 删除入口（含后端跨月归档锁）/ B 出口（含跳转目标在 app.json 注册）/
  //   C 真折叠（两态顺序 + 摘要按模式分流 + 默认折叠）/ D 一级/二级字号 **语义级**比较；
  //   配 S1~S5 自失效护栏（含 4 组正负样本 + bodyOf 锚定义不锚调用）。
  ['flow-entry-and-fold', 'tools/check_flow_entry_and_fold.js'],
  // ===== R126 餐饮指标参考库口径守卫（同族病第 29 例，round110）：见头部注释同名条目。
  //   背景：M2 v2 新增「分业态 × 分城市层级」参考带 + 城市系数 + 红线副本，落在**两处副本** ——
  //   机器面 cloudfunctions/common/indicatorRef.js 与人读面 M2 规范 §M2.4b 的权威 JSON；
  //   改任一侧另一侧静默过期而门禁全绿（与 round61 套件数 / round64 红线条数 / R111 同族）。
  //   判据 = A 双向逐项（系数 3 档 / 参考带 4×6 / 红线 4，含 key 集合双向）
  //        + B 红线**三方**对齐（code ≡ M2 JSON ≡ M1.6 声明）
  //        + C 行为级（城市敏感性 / 浮点容差钉死样本 / level 边界 / redlineOf / 未填 ≠ 0）
  //        + D 自失效护栏（比较器 5 组正负样本互证 + 真实数据变异 + 对数下界 + 断言数下界）。
  ['indicator-ref', 'tools/check_indicator_ref.js'],
  // ===== R127 对外文案面「零食材成本率」守卫（round111）：见头部注释同名条目。
  //   背景：李老师拍板「指标统一到毛利率、避免食材成本率，客户看不懂」—— 这是**产品口径要求**，
  //   改错了不会让任何数字出错，只是文案退回老说法 ⇒ 数字类判据全抓不到；round111 只在
  //   check_indicator_ref 的 E 段做了 4 个文件的面，全页面层零覆盖。
  //   判据 = A 三面剥注释零命中（pages/miniprogram/utils + 术语镜像）+ 双副本一致
  //        + B 反向护栏（引擎中间量 foodCostPct 必须留 / 前端必须无 / 100− 桥不得回指标层）
  //        + C 正向要求（术语正面叫「菜品毛利率」+ 两张方向表）
  //        + D 自失效护栏（剥注释器 5 例 + 词族 5 例 + 扫描面 ≥70 / 锚点 / 断言数下界）。
  ['no-cost-rate', 'tools/check_m2_no_cost_rate.js'],
  // R128（round114）：M2「参考值只作提示·绝不自动填值」—— round114 的锚点功能把参考金额
  //   显示成输入框灰字起点，而「不自动填值」这条边界当时**零守卫**（回灌 A10/A11 实证）。
  ['ref-not-prefill', 'tools/check_m2_ref_not_prefill.js'],
  // R129（round115）：M1 结果页「行业对照」—— 台账细项 → 指标归属的**静默失效面**。
  //   M1 只有 4 个支出大类（operation/labor/marketing/other），M2 要 5 个成本项 ⇒ 错位；归属靠
  //   `common/indicatorRef.js::ITEM_TAGS` 把**细项名字符串**映射到指标键。
  //   而名字既是可见文案、也是用户可自定义值 ⇒ **用可见文案当机器键 = 改名即静默失效**。
  //   判据 A = 归属表每个名字**必须真实存在于 terms 支出细项**（改名即红）；
  //   另守 `manage` 不进 M1 + `energy` 恰三项 + 结果页零硬编码阈值 + 出参契约。
  ['m1-indicator-view', 'tools/check_m1_indicator_view.js'],
  // R130（round116）：**写库必须用权威主键 `_id`** —— round116 真云实测抠出的**静默失败**。
  //   起因：用户报「M1 行业对照里行业选了没变化」。查下去发现 `saveShopSetting` 的
  //   `doc(shopDoc.id || shopId).update()` 打到了**不存在的 `_id`**：真云 `update()` 对不存在文档
  //   **静默返回 0 行、不抛异常** ⇒ 接口回 SUCCESS、库里一个字没改。
  //   判据：扫全部云函数的 `.doc(<arg>).update|set|remove(`，要求 arg 含 `_id`
  //   或在**所在函数体内**回溯到含 `_id` 的赋值；例外必须白名单且写理由。
  //   同时守：解析器自带钉死样本（含“跨函数同名不串”）+ 白名单无死条目 + 断言数下界。
  ['doc-id-write', 'tools/check_doc_id_write.js'],
  // R131 扩面（round129）：M3 计算引擎多副本行为等价守卫 —— 详见头注 R131 段。
  ['m3-engine-parity', 'tools/check_m3_engine_parity.js'],
  // R145（round130 真机反馈）：showModal 按钮文案长度守卫 —— 详见头注 R145 段。
  ['modal-btn-len', 'tools/check_modal_button_len.js'],
  // R148（round148 李老师反馈）：菜品分类「自由定义」守卫 —— 详见头注 R148 段。
  ['dish-cat-free', 'tools/check_dish_category_free.js'],
  // R149（round149 李老师反馈）：采购单位 / 用量单位换算守卫 —— 详见头注 R149 段。
  ['unit-convert', 'tools/check_unit_convert.js'],
  // R150（round150 李老师反馈）：M3.14 组件分类 + M3.15 多规格派生层守卫 —— 详见头注 R150 段。
  ['spec-derive', 'tools/check_spec_derive.js'],
  // R151（round151 李老师反馈）：单位池 / 计量族 / 单价单位守卫 —— 详见头注 R151 段。
  ['unit-family', 'tools/check_unit_family.js'],
  // R154（round154 李老师「100 道菜」追问触发的自查）：列表查询必须有显式条数上限 —— 详见头注 R154 段。
  ['list-query-limit', 'tools/check_list_query_limit.js'],
  // R156（round156 李老师点单的四项优化之第 1 项）：列表排序（置顶 + 最近编辑在前）· 原料选择独立页 · 连续录入 —— 详见头注 R156 段。
  ['list-ux', 'tools/check_list_ux.js'],
  // R157（round157 容量审计触发的自查）：索引字段必须 ≡ 代码里真在用的字段 + 「要全部行」的读取必须分页 —— 详见头注 R157 段。
  ['index-field-alignment', 'tools/check_index_field_alignment.js'],
  // R144（round158 补挂，自 round129 挂账至今）：S0 落库的快照 5 字段在读写两侧必须齐全 —— 详见头注 R144 段。
  ['snapshot-fields', 'tools/check_snapshot_fields.js'],
  // R159（round159 盘点套餐/外卖时发现）：云端登记了付费能力、前端却弹不出墙 —— 付费能力清单 ≡ 墙的落地面，详见头注 R159 段。
  ['paywall-coverage', 'tools/check_paywall_coverage.js'],
  // R174（批次 B · 2026-09-30 入站数据接入缝预埋）：external_sales_daily / shop_dish_mapping 纯 schema 空表
  //   + 唯一键 + external_ref_id 字段。零业务逻辑、零 OAuth、零出站、零引擎改动。
  ['r174-inbound', 'tools/selftest_r174_inbound.js'],
  // M3.16（批次 C · 套餐成本卡）：A-a 套餐成本 1275 / A-b 锁版本 1508 / A-c 禁嵌套。
  //   必须 require 生产引擎 calcBom/service.js 实算（引擎一行不改）；套餐 = 引用型卡，站在 BOM 之外。
  ['m3-combo', 'tools/selftest_m3_combo.js'],
  // M3.20（批次 B 收尾 · 标准原料词库 + 菜品模板）：L-a~L-g 七组锚点。
  //   只建议绝不替换、绝不带价格、单位池 ∈ PURCHASE_UNITS；模板保存走既有 saveCostCard 配额照扣。
  ['m3-lexicon', 'tools/selftest_m3_lexicon.js'],
  // M3.17 + M3.32（批次 D · 外卖单均 + 补贴拆行/固定佣金）：T-a~T-g 七组锚点。
  //   佣金基数恒为商品总价（不含打包费）；双口径不混；补贴承担方未选不计入（fail-closed）；输出不含 M1 字段。
  ['m3-takeaway', 'tools/selftest_m3_takeaway.js'],
  // M3.37 / R190（R443 批次 · 到店团购＝M3 第二渠道）：G-a~G-f 六组锚点。
  //   佣金基数恒为顾客实付价（不是原价）；费率无默认（R128）；vsDineFen<0 = 团购多赚；输出不含 M1 月度字段。
  ['m3-groupon', 'tools/selftest_m3_groupon.js'],
  // M3.19（批次 E · 原料变动与影响面）：C-a/C-a2 两组锚点 + dry_run 零写库 + 未挂牌价抑制。
  ['m3-impact', 'tools/selftest_m3_impact.js'],
  // M3.21（批次 E · M1↔M3 率对率对账）：D 锚点 + 覆盖率闸门 + 套餐排除 + 细项名单源。
  // 批次 F 阶段①（账单导入 · M3 外部接数）：平台按列名判定（不看文件名）+ 两锚点原样复现 + 复合列只取一组。
  ['bill-parse', 'tools/selftest_bill_parse.js'],
  // 批次 F 甲级门禁（数据可信度 · v1.4 §5.2）：通道连通 / Schema 校验 / 关键指标非空，三门 fail-closed。
  ['grade-gate', 'tools/selftest_grade_gate.js'],
  // round181p 新增，R182：打包体积 / ignore 规则守卫 tools/check_pack_size.js
  ['pack-size', 'tools/check_pack_size.js'],
  // M3.31 / R141（round185 新增 · 补做批次 M3v1.2_B）：「每100g」计价规格 —— 恒等系数守卫 + 锚点自测。
  //   根因＝v1.2 §0 D21 定案「做」而实现零落地（全仓 per100g 零命中、SPEC_PRESETS 只有 half/small），
  //   同表 combo / specs_json / s_user·s_merchant 三项都补了只漏它 ⇒ **静默漏做**。
  ['m3-per100g', 'tools/selftest_m3_per100g.js'],
  ['spec-per100g-identity', 'tools/check_spec_per100g_identity.js'],
  // R194：鉴权返回形状守卫 —— 修「20 处调用点判 owner.error 而单源返回 {code,msg,data}」导致越权拦截整体失效。
  ['auth-guard-shape', 'tools/check_auth_guard_shape.js'],
  // R194：manageShop 云函数自测（店铺增 / 改名 / 删除三 op）—— R67（check_selftest_shape）
  //   与 check_suite_coverage 的 S5 做「树内 selftest.js ↔ SUITES」双向差集，漏挂即判红（整文件静默不跑）。
  ['manageShop 自测', 'cloudfunctions/manageShop/selftest.js'],
  // R571：建店选业态「真送出去了」行为守卫 —— 页面桩真跑 switch.js 生产源码，
  //   截获 wx.cloud.callFunction 的真实载荷断言 biz_type 在场（防「写到了 ≠ 送出去了」R298Y 同族）。
  ['shop-create-biztype', 'tools/check_shop_create_biztype.js'],
  // R200：底部 tabBar 守卫 —— 根因＝R199 落地了底部三入口 tabBar，但**全仓零机器判据守它**：
  //   ① 结构层：R44（check_pages.js）虽把 tabBar.list 的 pagePath 并入 declared，
  //     但**只查文件在不在，不查 list 少两项 / pagePath 不在 pages / 图标缺文件 / 路径重复**；
  //   ② 跳转层（本守卫核心）：tabBar 页**只能用 wx.switchTab 跳**，
  //     用 navigateTo / reLaunch 跳到 tabBar 页**会失败**，而既有死链检查只验「目标文件存在」、**不验跳转方式**
  //     ⇒ 把某页改成 tabBar 页后，全部原有跳转运维静默失效、零守卫报警。
  //   判据 = S 扫描面非退化（S1~S4 防「扫空 ⇒ 恒绿」）+ A 结构（list≥2 / pagePath ∈ pages /
  //   图标在盘 / 路径不重复 / ≤5 上限）+ B 跳转方式（tabBar 页不得被 navigateTo·reLaunch·redirectTo 跳；
  //   switchTab 目标须是 tabBar 页；每 tab 至少一处 switchTab 入口）+ C 自反锚点（关键页在位 + 上限常量自证）。
  ['tabbar',            'tools/check_tabbar.js'],
  // R201：店铺读库口径守卫 —— 根因＝`assertShopOwner` 拿**业务键**当文档 `_id` 读 `shop`（R201 真机实锤）：
  //   `add()` 的 `_id` 由库自动生成、`data` 里写的 `_id` 不生效 ⇒ 真实 `_id` != `shop_id` ⇒ `doc(shopId)` 全 miss
  //   ⇒ 20 个走该函数的云函数统一 `RESOURCE_NOT_FOUND` ⇒ 真机 4 条反馈（改不了店名 / 多模块提示不存在 / 月度暂无账本）同根因。
  //   守三条：where 兜底在位 / 裸 doc 形态不回归 / 建店 data 不再携带 _id（内建影子用例防判据被削弱）。
  ['shop-read-by-bizkey', 'tools/check_shop_read_by_bizkey.js'],
  // R203：路由「编解码配对」守卫 —— 根因＝跳转侧 `encodeURIComponent()` 编过、目标页**没解回来**
  //   ⇒ impact 页顶部直接渲染 `%E7%82%B8%E9%B8%A1%E8%85%BF`（真机反馈「很多英文以及百分号」）。
  //   ⚠️ 该缺陷长期存在却从未暴露，因为上游店铺鉴权 404 让这页从没真正渲染出来 —— **修好上游会照亮下游老毛病**。
  //   守三条：编码跳转的目标页必须解码 / 扫描面非退化 + 至少一处编码跳转 / impact.js 自反锚点在位。
  ['uri-codec-pairs',   'tools/check_uri_codec_pairs.js'],
  // R204：原料批量录入守卫 —— 起因＝李老师追问「原料库能不能导出空表让客户填、再导入」。
  //   结论是**导入做、导出空表暂不做**：微信生态里导出要经 openDocument→转发→电脑 Excel→发回→
  //   chooseMessageFile，五步跨设备；而「粘贴」这条链路只要复制→粘贴两步，覆盖同一场景且零新云函数。
  //   守两类：① 解析行为（require 生产纯函数 `utils/materialBatch.js` 实跑 —— 六列/表头/两列速记/
  //   元转分/计数族不许瞎猜/非法单位不叠噪音/出成率越界/名称含空格不拆/空行不计）
  //   ② 页面接线（四件套 + app.json 注册 + 列表页入口 + 复用 saveMaterial + 幂等键每条唯一 +
  //   脏行默认不选 + 调纯函数不内联 + WXML 不调方法）+ 反恒真（计数族仍无建议值）。
  ['material-batch',        'tools/check_material_batch.js'],
  ['home-ui-v3',            'tools/check_home_ui_v3.js'],
  ['shop-lifecycle',        'tools/check_shop_lifecycle.js'],
  ['month-picker',          'tools/check_month_picker.js'],
  ['shop-reset',           'tools/check_shop_reset.js'],
  ['entitlement-flow',     'tools/check_entitlement_flow.js'],
  ['fn-public-surface',    'tools/check_fn_public_surface.js'],
  ['paid-quota-unlock',    'tools/check_paid_quota_unlock.js'],
  // R221（批次 M2v1.1 · 选址反推第一期）：反推「房租不重复计租」口径守卫 —— 详见头注 R221 段。
  ['m2-reverse-rent',      'tools/check_m2_reverse_rent.js'],
  // ===== 批次 M2v1.2（多方案存储 · 第二期）：savePlan / getPlan 两函数自测（开发规范 v1.2 §7 五组锚点）=====
  ['m2v1.2-savePlan',      'cloudfunctions/savePlan/selftest.js'],
  ['m2v1.2-getPlan',       'cloudfunctions/getPlan/selftest.js'],
  // ===== 批次 M2v1.3（业态参数包 + 回本卡 第三期）：新增工具守卫 check_biz_preset（S/A/B/C/D/E 六组，13 断言）=====
  ['biz-preset',           'tools/check_biz_preset.js'],
  ['grade-gate-dual',      'tools/check_grade_gate_dual.js'],
  ['fn-deps',              'tools/check_fn_deps.js'],
  // R231（批次 G · M3.33）：堂食菜品表解析守卫 —— 见头注 R231 段。
  ['m333-parse',           'tools/check_m333_parse.js'],
  // R232（批次 G 交付后端到端审查）：时间口径守卫 —— Excel 日期单元格失准(C-11) + 月份 UTC 铁律(C-10)。
  //   判据一律「行为」而非「字面」：把真实 Excel 序列号喂进生产函数断言返回值。见头注 R232 段。
  ['excel-date-utc',       'tools/check_excel_date_utc.js'],
  // R232 C-9：菜品名归一(dish_key)单源守卫 —— 写侧 importSalesBill 与读侧 getDishReview
  //   曾各内联一份归一函数且环上零守卫 ⇒ 任一侧改规则即分叉 ⇒ **全菜匹配不上且不报错**（失效静默）。
  //   ⚠️ 判据纪律：剥注释后查算法特征串（改名也抓得住）；派生副本**不能**比函数引用 `===`，只能比行为。
  ['dish-key-single',      'tools/check_dish_key_single_source.js'],
  // R232 形态 C（外卖商品销量）判定守卫 —— v1.6 §3.4 把列名写死成「商品销量」，
  //   而真样例是「销量」⇒ 形态 C **永远判不出**（硬阻断）。v1.7 C-1/C-2 已勘误。
  //   判据一律判行为：拿真样例矩阵 + 构造最小表喂进**生产** detectDishShape。
  ['formc-shape',          'tools/check_formc_shape.js'],
  // R232f（M3.33 阶段② 读侧）getDishReview 算法层守卫 —— 该函数的「聚合/最新版本/匹配/毛利/排名/totals/未匹配」
  //   原全内联在 `exports.main` 里 ⇒ **环上零判据**（C-10 就出在这个函数，靠人工审查才发现）。
  //   R232f 把算法外提为 `service.js::buildDishReview`（纯函数·零 db）⇒ 守卫直接 require 它复算 6 处口径 + C-10 回归。
  ['dishreview-engine',    'tools/check_dishreview_engine.js'],
  // H-1（M3.33 形态 C 解析层）：parseDishSalesC 守卫 —— 见头注 H-1 段。
  ['formc-parse',          'tools/check_formc_parse.js'],
  // R232j（形态机器值契约）：云函数 shape 返回机器值（waimai_goods），前端曾按字母 'C' 比对
  //   ⇒ 形态 C 表格恒走账单分支（全空白 + 门禁必挂）。本守卫钉死两侧 DISH_SHAPES 逐字相等。
  // R234/J1（行内提示折叠）：月录入页 16 处行内长提示（累计 708 字）此前**全部平铺**，
  //   其中最长一条 92 字 ⇒ 与 2026-09-21 李老师对 scope 的反馈同源（「文字太长、占地方」）。
  //   ⚠️ 本批不是新交互：仓内已有 fill-guide / scope-fold / 外卖折叠三处成熟实现，本批是**推行已验证模式**。
  //   根因（为什么要机器守）：把折叠改回 `<view class="hint">` 页面**照样渲染、零报错**，
  //   只是又变长了 ⇒ 纯观感回退，人工走查极易放过（与 R125 的「折叠被改平」同族）。
  //   判据 = A/B/C/D 四组自洽 + S 组 5 条自失效护栏 + V 组负样本互证（旧写法必判出 0 折叠块）。
  //   详见头注 R234/J1 段。
  ['hint-fold',            'tools/check_hint_fold.js'],
  // R234/M2v1.4（M2 小白输入面）：把 R223（2026-10-05）**定案却没落地**的那条铁律变成机器判据。
  //   根因（本轮最痛的一点）：R223 早已定案「L1/L2 严禁以坪效/目标租金率作输入」，
  //   但只写进了 NOTE 和代码注释，**没有任何断言在守** ⇒ 两天后李老师又原样遇到一次。
  //   ⇒ 本套件立的规矩是：**凡写进定案的 UI 约束，必须有一条断言跟着**。
  //   判什么：A 专业指标不得进输入区 / B 业态预设必须平铺 / C 结论先给判定且判定不自造 /
  //           D 术语餐饮化 / V 负样本互证（8 条变异回灌实测 8/8 恰红在目标断言）。
  //   详见 tools/check_m2_biz_inputs.js 头注。
  ['m2-biz-inputs',        'tools/check_m2_biz_inputs.js'],
  // ===== R247 形态 C 平台 picker 一致性守卫（同族病：见头部注释同名条目）=====
  //   根因：形态 C 平台由用户手选，picker 的 value 与云端 enum / 术语单源两处都存在
  //   **静默**失效 —— 越界值被云函数拒收 · 缺术语键 ⇒ label 回落成机器值 · enum 加平台
  //   而 picker 漏加 ⇒ 选不到且零报错。三条此前均无任何套件在守。
  //   判据 = S 扫描面（含三道下界护栏）+ A 正向（⊆ enum + 每项有术语键）
  //        + B 反向（enum \ picker ⊆ 显式排除名单）+ C 合成样本自检（4 条，防恒绿）。
  // ===== R249 裸写文档必须注入 is_deleted（同族病：见头部注释同名条目）=====
  //   根因：`.doc(id).set({data:..})` / `.add({data:..})` 是**整文档替换**，不写 is_deleted
  //   则文档无该字段；而读侧（list/listAll/countActive）强制 `is_deleted:false`
  //   的**严格等值**匹配 ⇒ 写成功、读不出、两端零报错（R249 真云实证）。
  ['doc-write-isdeleted',  'tools/check_doc_write_isdeleted.js'],
  // ===== R252 已导入账单「查看 + 清除」守卫（同族病：见头部注释同名条目）=====
  //   根因：R251 报障第 ④ 问暴露的真缺口 —— `external_sales_daily` **只有写入、没有删除**
  //   （写 3 处 / 读 1 处 / 删 0 处）⇒ 导错了看不见也删不掉。本批补 `getSalesBills`（列账单）
  //   + `clearSalesBills`（软删）。两函数**都要反向解析 `_id`** ⇒ 解析分叉即「列表里看得见、
  //   点清除却删不掉」（静默失效，与 dish-key-single 同族）⇒ 解析上提单源 `common/salesBillId.js`。
  //   判据 = ① 单源被两侧引用（函数引用恒等）② 形态解析行为（含 **BUG-A 回归**：`jd_order`
  //   被 rightmost-'_' 切成 `order`）③ 聚合行为 ④ 清除匹配（含 **BUG-B 回归**：kind 缺省时
  //   构键错误 ⇒「不限形态」全部命中 0 行）⑤ index 源码形状（只读性/软删三件套/幂等位置/上限）
  //   ⑥ validate 独立 ⑦ 自检非退化。两个 BUG 都是本轮实现中**真踩到**的，故各留回归断言。
  ['sales-bills',          'tools/check_salesbills.js'],
  // ===== R252 两新云函数自带 selftest（面 A：`cloudfunctions/<fn>/selftest.js` 零漏网）=====
  //   ⚠️ 本项**由 check_suite_coverage 的 S5 抓出**（首次刷缓存时 rc=1，报「未挂 SUITES」）
  //   —— 即「新增云函数」的**第 6 处同步面**：除 A15 白名单 / core/10 全集+契约行 /
  //   隐私收集项 / 幂等契约之外，**两函数的 selftest 还必须挂进 SUITES**，
  //   否则判据存在却不被自动执行（本守卫存在的理由）。
  ['sales-bills-fn',       'cloudfunctions/getSalesBills/selftest.js'],
  ['clear-sales-bills-fn', 'cloudfunctions/clearSalesBills/selftest.js'],
  // R255：菜名映射写侧 —— ① tools 侧守卫（键口径双向同源 + index.js 五要素源码形状）
  //       ② saveDishMapping 纯函数层自测（K 组钉死「写侧键 ≡ 读侧键」）
  ['dish-mapping-write',   'tools/check_dish_mapping_write.js'],
  ['save-dish-mapping-fn', 'cloudfunctions/saveDishMapping/selftest.js'],
  // R256：摊销资产「增/删/改」三条写路径的归档锁 —— 删除路径锁不回退 + 编辑/新增两路径真上锁
  //   + 锁早于写库 + 区间锁用 >= 而非等值；B 段真调纯函数钉死「编辑取更早起摊月」。
  ['amort-archive-lock',   'tools/check_amort_archive_lock.js'],
  // R257：归档月回读必须用「落库时的开关快照」—— 回读重算的入参里，明细全冻结在 acct 里，
  //   唯独开关读的是实时 shop_switch ⇒ 归档后改一次开关，封账月的利润就漂（「已归档=只读」是假的）。
  ['archive-switch-snapshot', 'tools/check_archive_switch_snapshot.js'],
  // R259：外卖「账单导入」暂停展示的单源开关 —— 🔴 本守卫的核心是防**关多了**：
  //   那个 tab 是统一导入器（云函数按表头判形态），形态 A 堂食《菜品销售统计》与账单
  //   渲染在**同一张卡**（账单不回 shape ⇒ importShape 为空）⇒ 按卡片整块关会连带
  //   砍掉堂食/外卖单品复盘的导入。判据=「有没有 shape」，不是「这是哪张卡」。
  // R263：M3 枢纽页「三步走 + 分层 + 空状态」（真机反馈「进来一脸懵」）。
  //   这一类引导块的失效方式**全是静默的**：判据放宽成 `<= 0` 会在网络抖动时误报
  //   「你还没有卡」；引导块挪到卡片后面 ⇒ 问题原样复现；`flowSteps` 数组漏登记 ⇒ 只剩空标题。
  ['hub-guide', 'tools/check_hub_guide.js'],
  // R265：导出文件「真能拿到手」守卫（同上：落 CSV + 空 fail 回调 ⇒ 用户零反馈）。
  //   🔴 核心是防**退化**：默认 format 改回 excel(=CSV) / OPENABLE 里加 csv / showMenu 被删 / fail 写回空回调，
  //      四种改法**界面都照样弹「导出完成」、零报错**，只有本守卫会红。
  ['export-delivery', 'tools/check_export_delivery.js'],
  // ===== M2 矩阵/对比改造守卫（2026-10-11）=====
  ['m2-matrix-guard', 'tools/check_m2_matrix.js'],
  // ===== R357 矩阵分批中断「行为面」守卫（2026-10-19）=====
  //   静态判据只守代码形状；R357 修的是**失败路径**，正常数据下永不触发
  //   ⇒ 必须真跑：原样 require 页面源码 + 桩 callFunction 按批次抛错，看 setData 真送出了什么。
  ['m2-partial-behavior', 'tools/check_m2_partial_behavior.js'],
  // ===== R284 注入层记忆预算守卫（2026-10-13）=====
  //   「主 MEMORY.md 超 8000 字符即被截断 = 记忆失效」此前**只写在文件抬头里**，靠自律守
  //   ⇒ 2026-10-13 实测 9208 字符（字节 16.4K）仍无人报警，与 round53「判据未挂 SUITES」同族：
  //   **没有机器断言的红线 = 没有红线**（截断是静默的，没人会发现"记忆少了一截"）。
  //   守三件事：预算上限 / 外移指针不断链（防只删不搬）/ 扫空判红（防换机后恒绿假绿）。
  ['memory-budget', 'tools/check_memory_budget.js'],
  // ===== 导入诊断守卫（R286 · 2026-10-13）=====
  // ===== R297 建店投入「摊销年限默认值」单源守卫（2026-10-15 · 第一轮查缺补漏抓出的真漏洞）=====
  //   页面侧原硬兜 `years: Number(r.years) || 1` ⇒ 用户清空年限就按 **1 年**摊销 ⇒ 月摊销虚高 3 倍
  //   ⇒ 保本点/目标营收同步虚高，**零报错**（静默错账）；同时把云端 BUILD_DEFAULT_YEARS 单源兜底
  //   架空成死代码 —— 「写了单源 ≠ 生效」的同族病。
  //   判据 = A 前端副本 ≡ 云端单源（双向）+ B 云端年限表 ≡ BUILD_KEYS 自洽
  //        + C buildYearsOf 九例行为（含"清空 ⇒ ≠1"正向钉死）
  //        + D 页面层零「|| 1 / >0?x:1」年限兜底（剥注释 + 正负样本互证）
  //        + E 变异互证 + 扫描面非空 + 断言数下界。
  ['build-default-years', 'tools/check_build_default_years.js'],
  // ===== R297 M3「出成率」上界守卫（同上轮抓出的第二个真漏洞）=====
  //   净料成本 = 单价 ÷ 出成率，而前端 `Number(yieldRate) || 100` **没有上界** ⇒
  //   填 150 ⇒ 成本被 ÷1.5 ⇒ 实测单份成本 24.00→16.00 元（−33.3%）、毛利率 64.71%→76.47%，
  //   且**零报错**（老板拿到的是一个好看的假数字）。云端 saveCostCard 那条「大于 0 且 ≤100」校验
  //   **永远走不到** —— 前端只送 net_unit_cost 快照，出成率不上云（单源被架空的同族病第二例）。
  //   ⚠️ SUITES 区间内的注释**禁止出现方括号**：check_selftest_shape.js 的括号配平器不剥注释，
  //      注释里出现一个右方括号就会把 SUITES 判成提前闭合 ⇒ 求值失败 ⇒ 该守卫 fail-closed 转红。
  //   判据 = A yieldRateOf 十三例 + 整区间 −10~110 逐点扫描（仅 1~100 放行）
  //        + B 页面层零旧裸兜（剥注释 + 正负样本互证）+ C 反算/保存两条路都前置拦截
  //        + D 云端单源在位 + 变异互证 + 断言数下界。
  ['yield-rate-range', 'tools/check_yield_rate_range.js'],
  // ===== R297 第二轮「场景矩阵」逐行入参校验守卫 =====
  //   calcSandbox 的 action:'matrix'（G1 场景矩阵，免费引流）分支改前**完全绕过 validate**，
  //   直接把前端送来的裸 clean 喂引擎；而矩阵页四档维度是自由文本、只判 isFinite
  //   ⇒ 老板填「毛利率 150」⇒ 保本 46111→18444 元、房租填负数 ⇒ 19444 元，零报错（同族病第三例：
  //   **单源写了、被另一条入口架空成死代码**）。
  //   修：字段级判据抽成 checkClean 单源，wire 入口与 clean 入口共用；算不出的档位给 null + rejected 人话。
  //   判据 = P 接线真实 + A 十负四正行为级 + B 两入口共用单源 + C 变异互证 + D 页面层/断言数下界。
  ['matrix-validate', 'tools/check_matrix_validate.js'],
  // ===== R297 第三轮「M2 两条入口判据等价」守卫 =====
  //   M2 同一套参数有两条入库路径：calcSandbox（算）与 savePlan（**服务端自算快照后落库**）。
  //   savePlan 原实现只判 typeof number && isFinite ⇒ 把 calcSandbox 的范围判据整个绕开
  //   ⇒ 实测毛利率 150 ⇒ 快照保本 42564→18444 元**落库成"方案"**（同族病第四例）。
  //   修：savePlan/validate.js 补 checkParamRanges（口径与 calcSandbox 等价；跨包不能 require，
  //   故用「副本 + 本守卫同表双跑钉等价」）。
  //   判据 = P 接线真实 + A 十六例两入口判决一致 + B 九类越界逐个拒 + C 变异互证 + D 单源/断言下界。
  ['m2-entry-parity', 'tools/check_m2_entry_parity.js'],
  // ===== R298 金额精度守卫（「元 → 分」十进制安全）=====
  //   见头部注释同名条目。根因：`Math.round(元 * 100)` 在 IEEE754 下半步会静默少进 1 分。
  //   判据 = S 扫描面 + A 行为穷举 + B 前后端双副本等价 + C 形态 + D 正负样本互证。
  ['money-precision', 'tools/check_money_precision.js'],
  // ===== R298·B3 导出件「真能读回 + 内容保真」守卫 =====
  //   见头部注释同名条目。根因：check_export_delivery 只判**源码形态**（bookType / base64 / 依赖声明 / 文案），
  //   从没有任何测试真解码过 base64 ⇒ 导出件「行数对不对、金额是不是数字（会计能不能 SUM）、值有没有变」
  //   这一整面环上零判据（同族病：判据只覆盖写法、不覆盖产出物）。
  //   判据 = S 扫描面与依赖三级 fail-closed + A 真写→真读回结构守恒 + B 单元格类型
  //        + C 分↔元往返逐点等值 + D 多 scope 覆盖 + E 边界行为登记 + F 判据分辨力 + W 已知缺口登记。
  ['export-roundtrip', 'tools/check_export_roundtrip.js'],
  // ===== R324 · 开店资金测算（utils/openCash.js）=====
  //   李老师 2026-10-18 当场否掉「预算→能开多大」：店多大由业态/商圈决定，钱只回答「够不够/能撑多久」。
  //   守的三种静默漂移：① 押金/预付没乘租金 ② 装修没乘面积 ③ 有人又写回「按预算反推面积」。
  ['opencash', 'tools/selftest_opencash.js'],
  // ===== R330 · 促销对毛利率/保本线的影响（utils/promoImpact.js）=====
  //   豆包第一版公式漏了分母：把「毛利额占原价」当成毛利率，算 49%，正确 52.13%，而它自称验算过。
  //   守的四种静默漂移：① 漏分母 ② 折扣方向反 ③ 让价超过毛利率仍输出保本 ④ 保本涨幅与客流涨幅混为一谈。
  ['promo-impact', 'tools/selftest_promo.js'],
  // ===== R298Y ·M3 毛利率「色阶 / 区间」阈值单源守卫 =====
  //   见头部注释同名条目。根因：规范 §M3.8 的 60/40 被抄了三份且不一致（筛选 30 / 色带 40 / 文案 30）
  //   ⇒ 35% 的卡色带判红却被「中」筛出，用户可见自相矛盾，而 `marginHigh|marginMid|marginLow` 在 tools/ 下零命中。
  //   修 = 单源化到 `utils/marginBand.js`（阈值 + 文案 + 色值），页面与 wxml 一律引用。
  //   判据 = ① 单源取值 + ② 行为实跑 22 例（含反恒真锚点 matchBand('mid',35)===false）
  //        + ③ 全仓无游离阈值字面量 + ④ terms 双副本键定义不得回流 + ⑤ 扫描面下界与正样本锚点。
  ['m3-margin-bands', 'tools/check_m3_margin_bands.js'],
  // ===== R298Y ·M3 成本卡「出参 → 页面映射 → 提交入参」往返保真守卫 =====
  //   见头部注释同名条目。抓两处零覆盖缺陷：① onCopy 丢 sub_card_ref ⇒ 复制套餐卡 100% 失败；
  //   ② version.js::doRestore 读 `v.card_type`/`v.specs` 而 `load()` 从未赋值 ⇒ R297-⑥ **空修复**。
  //   判据 = ① 卡级往返（doRestore 的 v.X ⊆ load 映射产物：顶层键 ∪ 直接引用）
  //        + ② 行级往返（同族，且必须可出参）+ ③ 复制面 + ④ 函数体抽取 fail-closed 与集合下界、正样本。
  //   ⚠️ 剥注释是判据成立的前提：不剥则注释里的字段名会喂饱集合 ⇒ 缺陷 C 永远抓不出（实测）。
  ['m3-card-roundtrip', 'tools/check_m3_card_roundtrip.js'],
  // ===== R299 ·云函数出参 `truncated` 的**消费面**守卫 =====
  //   见头部注释同名条目。为什么需要：`dataAdapter.js::listAll` 明文要求「达上限仍有剩余 ⇒
  //   调用方**必须**把这个事实透传到出参（**可见降级**）」，四个云函数照做了、**前端曾零消费**
  //   ⇒ 超 LIST_TOTAL_CAP(20000) 时复盘榜/账单/成本卡列表**静默少行**。
  //   判据 = ① 生产者面（从 cloudfunctions 的 ok({...}) 里**扫**出真的回 truncated 的函数，
  //        不写死名单；含简写属性 `truncated,`）+ ② 契约面（dataAdapter 的原话仍在）
  //        + ③ 消费者面 **fail-closed 登记表**（未消费未登记 ⇒ 判红；且登记表无僵尸键/空转键）
  //        + ④ 反恒真（未消费样本必须判不通过）+ 三个真消费点正样本。
  ['truncated-surfaced', 'tools/check_truncated_surfaced.js'],
  // ===== R301 ·云函数「契约入参 vs 实现」守卫 =====
  //   见头部注释同名条目。抓的真缺陷：契约**一直**声明 `getDishReview` 的入参
  //   `biz_date_from/biz_date_to`、出参 `range{from,to}`，而实现**从未读取** ⇒ 复盘榜
  //   把历次导入的多个月份**全部累加**、页面却按"当前月"呈现（静默错数，真样本是 7 天表）。
  //   判据 = ① 契约表解析 + 两处扫描面下界 + ② 每个入参必须被实现引用（否则显式登记 why）
  //        + ③ 登记表双向防腐（无僵尸键 / 无空转键）+ ④ 反恒真（注释喂不饱判据 / 解析器形状自证）。
  ['fn-contract-params', 'tools/check_fn_contract_params.js'],
  // ===== R302 ·M1「外卖到手账」守卫 =====
  //   见头部注释同名条目。抓的第一件事是「**不许出现两份公式**」：到手金额与配平校验
  //   （`reconcile` 的应有应收款）是同一口径 ⇒ 判据钉「reconcile 必须**调用** `expectedReceivable`」
  //   + 该函数必须**单位无关**（元/分共用一份）+ 行为对拍（分与元算出同一到手额）
  //   + 不编数（营收 0 ⇒ 到手率 null 而非 0；无订单数 ⇒ 单均空串而非 0.00）+ 页面消费面。
  // ===== R303 ·导入「承诺面 + 平台范围 + 一级校验」守卫 =====
  //   见头部注释同名条目。防的真危害是**静默错账**：对已知不准的平台（李老师 10-17 口供：
  //   京东/美团表不准确）做确定性承诺 ⇒ 老板导进来、毛利榜照常出数并显示得很确定。
  // ===== R307 ·「占比拆分参考榜」守卫 =====
  //   见头部注释同名条目。外卖销量拿不到时的轻量补位：按老板填的占比 × M1 有效订单数拆参考毛利榜。
  //   守三条铁律：估算不得冒充实测（只挂空态 + 必须声明）· 不替老板编数（>100 拒绝、无订单不算）·
  //   亏损菜原样露出。
  // ===== R308 ·「沿用上月」（只带费用侧）守卫 =====
  //   见头部注释同名条目。M1 手填十几项费用、月月重复 ⇒ 第二个月就懒得填 ⇒ 月度趋势死。
  //   一键带费用侧，省 ~80% 填写量。红线：绝不带收入（诱导忘改=静默错账）· 不许静默覆盖 · 归档拦截。
  ['carry-over', 'tools/check_carry_over.js'],
  // ===== R309 · 成本变动提醒守卫 =====
  //   成本卡版本里已有两版成本 ⇒ 主动告诉老板这道菜涨了多少，不增加任何填写负担。
  //   守不许编数：无上一版回 null（不是 0）· 上版<=0 不显示（不许除零）· 变化<1% 不打扰 · 断号版本取前一版。
  ['cost-drift', 'tools/check_cost_drift.js'],
  // 🔴 R376：**追加在末尾**，不插中间 —— SUITES 是**有序表**，插中间会让后面所有
  //   「第 N 套件」引用整体错位（check_suite_count_claims C3 会一次性点名 4 处）。
  ['batch4-clearMonth',   'cloudfunctions/clearMonth/selftest.js'],
  // ===== R395 · 分享卡片守卫 =====
  //   见头部注释同名条目。此前全仓零 onShareAppMessage ⇒ 微信一律拿小程序名当分享标题，
  //   对方只看得到「店算」两个字。守三条：标题真带本店算出的数 · 三页真接线且不自己拼 · 反恒真。
  ['share-card', 'tools/check_share_card.js'],
  // ===== R396 · 异常核对清单「规则层」守卫（队列 #13 / PLAN_AI §3 §8-P0） =====
  //   见头部注释同名条目。这一层只回答「哪几项跟你自己的历史不一样」，
  //   所以判据必须同时守住**两头**：该报的要报（手算锚点 5 项）· 不该报的不许报（小额/短历史/无偏离）。
  //   反恒真靠改阈值复算（倍数调到 4 ⇒ 同一输入不再报），不是靠"函数能跑"。
  ['anomaly-rules', 'tools/selftest_anomaly_rules.js'],
  // ===== R399 · 异常核对清单「页面接线」守卫（队列 #16） =====
  //   见头部注释同名条目。规则层此前零生产调用，所以这一守的是**接线**不是算法：
  //   真 require、真调用锚在函数体内、目标月快照来自本页 getLedger 出参、契约面两边都从源码抽。
  ['anomaly-wiring', 'tools/check_anomaly_wiring.js'],
  // ===== R403 · AI 授权写侧两函数（队列 #12 步 2）=====
  //   守的是**授权语义**：能力粒度 / 条款版本 / 有效期 / 撤回三态 / 派生数据清理与显式降级。
  ['ai-grant-consent', 'cloudfunctions/grantAiConsent/selftest.js'],
  ['ai-revoke-consent', 'cloudfunctions/revokeAiConsent/selftest.js'],
  // ===== R405 · AI 授权读侧（队列 #18）=====
  //   守的是**状态翻译**：记录里的 scope 是历史事实，页面要的是「现在能不能用」（effective_scope）。
  ['ai-get-consent', 'cloudfunctions/getAiConsent/selftest.js'],
  // ===== R406 · 原料改价「成本卡不会自己跟着变」告知（队列 #19 · O5 遗留子项）=====
  //   见头部注释同名条目。守的是**文案与机制一致**：成本卡是快照隔离，
  //   任何"已自动更新"类说法都会被判红；同时守住「改价后必须告知 + 能给到影响面」这条链路。
  ['material-price-impact', 'tools/check_material_price_impact.js'],
  // ===== R408 · 成本卡「追加型写」前端重入保护（队列 #20）=====
  //   见头部注释同名条目。守的是**双击语义**：幂等键按 Date.now() 每次新造 ⇒ 挡不住"点了两次"；
  //   遮罩是渲染后才拦点击的 ⇒ 守卫必须同步写在首个 await 之前，且标志要真置位、真复位。
  ['write-reentry', 'tools/check_write_reentry_guard.js'],
  // ===== R410 · 发布前清单数字与单源一致（队列 #22）=====
  //   见头部注释同名条目。守的是**活文档与单源之间没有机器契约**这个缺口：
  //   该清单是发布当天照着执行的，数字漂移会直接导致漏建 unique 索引（静默错）。
  //   同时守「历史快照必须显式标注」—— 未来把旧数字写回来会当场转红。
  ['release-checklist', 'tools/check_release_checklist.js'],
  //   金额展示单源（R411：此前 7 份手写实现，其中 1 份会把小数切成千分位、2 份万的小数位还不一致）
  ['money-fmt', 'tools/check_money_fmt.js'],
  ['input-keyboard', 'tools/check_input_keyboard.js'],
  //   渠道占比上限（R414 · 队列 #24：`channelOver100` 文案早就在 terms 里，但 wxml 从不渲染、js 从不判定 ⇒ 死文案）
  ['channel-over100', 'tools/check_channel_over100.js'],
  //   金额输入可读性（R414 · 队列 #25：粘贴「12,000」被 yuanToFen 静默读成 0 ⇒ 保本额少 40% 且零报错）
  ['amount-input', 'tools/check_amount_input.js'],
  //   出站 k-匿名门槛（R423 · 队列 #28：设计稿 §7 步 3 一直空着 —— 有授权就等于能出站，
  //   而聚合值在单店单 SKU 时等于原始值，脱敏失效）。守三关：授权态（消费读侧判定，不判第二遍）
  //   + 用途显式授权 + 样本量（行 ≥5 且 供应商 ≥3）。含两条鉴别力断言：样本足但用途未授权必须拒、
  //   传原始 doc（无 state）必须拒 —— 防「只看样本量就放行」与「偷偷实现第二份四态判定」。
  ['ai-gate', 'tools/selftest_ai_gate.js'],
  // R431：提交前查「整文件行尾翻写」。门禁跑的时候工作树常不干净（迁移/修复中），
  //   所以它能真查；提交后再跑则恒绿，属正常。真正的用途是提交前手工跑一次。
  //   判据是逐字节比 CRLF 计数（HEAD vs 工作树），不是「改动行数占比」那种启发式。
  ['line-endings', 'tools/check_line_endings.js'],
  // R437 · 队列 #6：M3 三页（枢纽/物料/成本卡）风格 B 外壳一致性。
  //   守的是"视觉统一靠人自觉"这个缺口：三页看起来一样，靠的是都引用同一组声明；
  //   任何一页把底色/圆角/阴影写回自己 wxss，界面照样渲染、零报错，只有对比着看才发现。
  //   枢纽页不能加类名（check_hub_guide 的 S2/G4 按字面量 class 定位卡片）
  //   ⇒ 它的统一只能在 app.wxss 的声明组里体现，谁删掉那个选择器就会悄悄回到旧形态。
  ['m3-style-b', 'tools/check_m3_style_b.js'],
  // R456 · 队列状态与代码事实一致性（R449 ⑥ 登记的缺口）：自驱队列是「下一条做什么」的唯一真源，
  //   但 status 是人手写的，而它描述的事实（提交/部署/控制台操作）在仓库里。已实测 3 例不一致：
  //   #45 备注数字与实读不符、#48 标 done 而 blocked 列仍是 yes、#27 页数与 app.json 实读不符。
  //   守 4 件事：status 合法、blocked 必带 why、done 必须有可机器验证的落点（真 commit 或可检索的
  //   轮次号或显式「无代码提交」声明）、自称「已落/已部署」的条目同样要能查到实据。
  //   反恒真：3 组合成样本 + 1 组真实变异（抹掉一条 done 行的全部落点必须转红，且必还原无残污）。
  ['queue-status', 'tools/check_queue_status.js'],
  // ===== R463 · AI 诊断包 + L0 判断（P0：零资质零成本，数字原样搬运、判断不下放给模型）=====
  ['ai-pack', 'tools/check_ai_pack.js'],
  // R469 · 队列 #49：app.json 的 preloadRule（分包预下载）配置守卫。
  //   守的是"配置项与代码分居两处、对不上也不报错"这个缺口：页面搬家/分包改名/字段名写错
  //   三种情况全部**静默** —— 不报错、页面照常能进，只是预下载永不发生（第一次进页慢慢等）。
  //   判据 A 页面对照 / B 分包对照 + 字段名 / C network 白名单 / D 不得预载自身所在包；
  //   E 段 7 条护栏里 5 条是合成负样本（证明 A~D 不恒真，且"规则删空"必须显式判红）。
  ['preload-rule', 'tools/check_preload_rule.js'],
  // ===== R477 · M1 双利润引擎三副本行为等价守卫（本文件头注套件数 209 → 210）=====
  //   起因＝老板真机「口径差异为什么等于食材成本？」，根因是库存模式下参考口径恒取 0
  //   ⇒ 参考利润完全没扣食材。修它要同时改 calcMonthlyProfit / saveLedger / getLedger 三份副本，
  //   而此前**只有 M3 有等价比对守卫**，M1 这一侧零覆盖 ⇒ 先立守卫再改口径（顺序不能反）。
  //   判据 = A 三副本可加载 / B 确定性伪随机 3000 组逐字段对拍 / C S1·S2·S2R 锚点三副本同立
  //   / D 反恒真四条 / E R477 口径专项九条（未填回落倒轧、填正数则口径锁不变、差异恒等式、出参可追溯）。
  ['m1-engine-parity', 'tools/check_m1_engine_parity.js'],
  // ===== R479 · M1「两口径差异」说明的条件化守卫（本文件头注套件数 210 → 211）=====
  //   R477 修完引擎，说明文案还在说旧话：固定写「差异来自食材 + 摊销」，
  //   而回落后差异**只剩摊销** ⇒ 那不是说不清，是**说谎**（外审第二轮点名）。
  //   同族风险在导出侧更狠：页面重算、导出读落库快照 ⇒ 两边会对不上账且都不报错。
  //   判据 = A 结果页按 ref_material_source 分支且两条文案值不同 + 中性兜底 + terms 双副本 md5
  //   / B 导出 refMat 由 refSrc 决定、gapFen 不用旧写法、旧账回落 direct
  //   / C 反恒真三条（固定文案版 · 旧 gapFen 版 · 两文案同值版 都必须被判红）。
  ['m1-diff-explain', 'tools/check_m1_diff_explain.js'],
  // ===== D1 行为守卫（2026-10-27 拍板 + 审计 H1 实证）：空表单不得出保本数 =====
  //   见 tools/check_m2_forward_failclosed.js 头注。根因：引擎 calcSandbox 不 fail-closed（空表单仍算出非空保本），
  //   唯一闸门是页面 const hasFixed = rentFen > 0 && laborFen > 0；审计证明既有 8 守卫对 >0 放宽零告警。
  //   本套件用真实装配 + 真实引擎路径重现页面决策，并做 >0→>=0 变异回灌证明分辨力。
  ['m2-forward-failclosed', 'tools/check_m2_forward_failclosed.js'],
  // ===== D3 行为守卫（2026-10-27 拍板）：水电气任一项>0 即采用 energy_split =====
  ['m2-energy-split', 'tools/check_m2_energy_split.js'],
  // ===== D4 行为守卫（2026-10-27 拍板）：矩阵与单页管理费口径统一（manage 键，不再派生房租×占比）=====
  ['m2-matrix-manage', 'tools/check_m2_matrix_manage.js'],
  // ===== D6 行为守卫（2026-10-27 拍板）：透视表按人工过滤（fixLabor 生效，不再被覆盖）=====
  ['m2-matrix-pivot', 'tools/check_m2_matrix_pivot.js'],
  // ===== P0-2 · 品类默认模板数据守卫（2026-10-29）：11 个品类默认值单源，预填出净率/损耗/调料油火/示例主料，validatePresets 零错误 =====
  ['category-presets', 'utils/categoryPresets.selftest.js'],
  // ===== P0-3 · 估算卡判定单源守卫（2026-10-29）：isEstimatedCard 只认布尔 true，字符串/0/缺失均判 false =====
  ['card-est', 'utils/cardEst.selftest.js'],
  // ===== P0-4 · 批量导入纯逻辑单源守卫（2026-10-29）：解析粘贴清单/分类匹配品类模板/草稿卡骨架/三色状态 =====
  ['dish-import', 'utils/dishImport.selftest.js'],
  // ===== P1 · 毛利预警/成本漂移预警纯计算核心守卫（2026-10-29）：毛利率口径 + 单品达标分级 + 成本涨击穿目标 =====
  ['margin-alert', 'utils/marginAlert.selftest.js'],
  // ===== R568 · 成本卡编辑页行为守卫（2026-10-29）：真跑 onPickCategory —— 空卡必须带出示例主料
  //   （改前 `lines.length === 0` 恒假 ⇒ 38 元的菜只剩调料成本、毛利率 98.66%）+ 全 11 品类 + 变异回灌
  ['m3-page-behavior', 'tools/check_m3_page_behavior.js'],
  // ===== R574 · 菜品明细采集契约守卫（2026-10-31）：
  //   堂食《菜品销售统计》是**区间汇总表**（表头写明营业日期 2026/09/07 至 2026/09/13），
  //   入库却把 36 行全写 biz_date=区间末日 ⇒ 下游按 biz_date 去重数天数时算成 1 天 ⇒
  //   该日堂食收入 = 真实日均的 **7 倍**，且**零报错**。
  //   守卫让「哪条通道能采到什么颗粒度」变成机器可查的事实：行为面 + 实现面 + 元数据面 + 反恒真。
  ['菜品明细契约守卫 R574', 'tools/check_dish_ingest_contract.js'],
  // ===== R576 / 队列 #100：M2 用 M1 真实数据预填（页面桩真跑 loadM1Baseline）
  //   守四类静默失效：① 覆盖老板已填的值；② 缺项按 0 填（保本点算低、结论变乐观）；
  //   ③ 没建档的月也预填（getLedger 对无账月返回默认空账，只判有返回值就恒真）；
  //   ④ 把行业参考值也顺手填进来（R128 明令禁止，边界是数据来源而非字段名）。
  //   含变异回灌：删掉 account_id 判据后无档案月必须真的被填，证明判据非常量。
  ['M2 M1 预填守卫 R576', 'tools/check_m2_m1_prefill.js'],
  // ===== R578 / 队列 #101：月度录入完成度（零采集，两司一致建议的合规路线）
  //   守四类静默失效：① 把「填 0」当成没填（免租期是真实情形，误催会让老板觉得系统瞎报）；
  //   ② 组名缺失时回落成英文 key（dine_in 出现在界面 = 事故）；
  //   ③ 核心组清单与 terms 的 core:true 漂移；④ 被接进保存流程变成硬拦（本功能只提示不阻断）。
  ['录入完成度守卫 R578', 'tools/check_entry_completion.js'],
  // ===== R583：DSI-1 标准导入格式解析（给 AI 看的契约，实现必须跟上）
  //   守三件事：① 格式对认得出、格式错拒得掉且**说人话带行号**；
  //   ② 两条从双司评审学来的硬规则不能被优化掉——销量允许小数（称重类）、退款允许负数；
  //   ③ 顺序/列名即契约，模糊匹配一律不认（改了会让依赖它的 AI 静默失配）。
  ['DSI-1 标准格式解析守卫 R583', 'tools/check_dsi1_parse.js'],
  // ===== R585：DSI-1 导入页装配（桩 Page/wx，真跑页面源码）
  //   为什么需要：静态判据看不出"分支到不到"。本轮实测：云函数加了 S 形态，
  //   页面那份 DISH_SHAPES 副本漏改 ⇒ DISH_SHAPES.S 为 undefined ⇒ 判断恒假 ⇒
  //   DSI-1 掉进账单分支 p.totals 抛 TypeError、被 catch 吞成一句「导入失败」。
  //   门禁 V-1/V-2 当时只在 A/B/C 上成立，抓不到。
  // ===== R590：「让 AI 帮你转格式」逃生口（导入失败时给一段可复制的指令）
  //   守两件事：① 指令是**教 AI 产表**的规格 —— 列名必须与 dsi1.HEADERS 逐字一致、
  //   年份与渠道必须写死（R589 实测 AI 会自己编这两处，渠道错了我们根本发现不了）；
  //   ② 接线真通：按钮真调 setClipboardData、复制失败要摊开正文（只报失败 = 老板卡死）。
  // ===== R298·C1 M1 结果页三态判据守卫（#443 收口）：未建档月（getLedger 默认空账、无 account_id）
  //   必须走空态分支、不挂红带「亏损」；判据 = 账本存在性 !!d.account_id（与首页同源），
  //   WXML 用 wx:elif hasLedger 切结果/空态；含变异回灌反恒真；6 断言。
  ['m1-result-tristate', 'tools/check_m1_result_tristate.js'],
  // ===== R606-bis wx:key 稳定性守卫（同族病第 25 例，round 续作）：见头部注释同名条目。
  //   判据＝含 <input>/<textarea> 的 wx:for 循环不得使用位置键（index/idx），必须稳定键（rid）。
  //   含 6 项影子样本自证（C1 位置键必红 / C2 等价 rid 改正必绿 / C3 字面量 idx 必红 /
  //   C4 无输入循环不误伤 / C5 注释举例不误杀 / C6 嵌套 input 必抓）+ 扫描面下界 31 文件 +
  //   R606 锚点（input.wxml 的 g.rows 4 处循环必 wx:key="rid"）。
  ['wxkey-stable', 'tools/check_wxkey_stable.js'],
  // ===== R507 利润恒可比守卫（既有遗留补挂，2026-11-05）：该文件 11-03 已生成且自测 9/0 全绿，
  //   却一直没登记进 SUITES ⇒ `check_suite_coverage` 判「有守卫未挂载」转红（门禁常年红一条）。
  //   本批顺手收口：它验的是「经营参考利润 vs 会计利润恒可比」+ 变异回灌证伪假绿，属有效守卫。
  // ===== A6/A7 M2 导出免费口径守卫（2026-11-05）：做 A6 变异复核时实测发现——
  //   把 m2_compare 从豁免集合去掉，check_export_delivery / check_paywall_coverage **全照绿**，
  //   即「M2 对比表导出免费」这条口径当时没有任何机器在看。本守卫补这个洞：
  //   A1 豁免集合必须同时含 matrix+compare / A2「无需店铺」必须独立且只含 matrix（并入会崩）/
  //   A3 免费仍做方案归属校验 / A4 必须带「关于本表」署名页；含内存变异回灌证伪恒真。
  ['m2-export-free', 'tools/check_m2_export_free.js'],
  // ===== A4/A5 深度诊断引擎与权益判定（2026-11-05 批次 2）：======
  //   为什么要单立：诊断分数会直接变成老板眼里的结论，它最危险的失效不是崩，
  //   而是**悄悄给一个看起来合理的错数**（缺数据按 0 分算 / 按中位数补 / 把"没数据"当"没命中红线"）。
  //   判据分四组：E 引擎（11 指标/权重 100/缺项不计分母/覆盖率闸门/红线优先/未判定≠未命中）
  //   J 权益判定（分支穷尽 + 顺序不可换：缓存先于权益、限流先于权益）/ F 指纹 / S 数据层一致性。
  ['diag-engine', 'tools/check_diag_engine.js'],
  // 2-D 批次（2026-11-05）：M1 三字段 + A11 摊销三件套 + A20 补录通道的**语义**守卫。
  //   这四件事的共同点：算错了不报错、页面还很好看（拿参考利润算"摊完后利润"、把没填的客流当 0、
  //   保存一次清空老客户数、自抄一份枚举导致"选了却不计分"）。没有断言就永远没人发现。
  //   32 断言，含 4 条反面断言（禁参考利润 / 禁 ?0 兜底 / 禁裸键 / 禁中文枚举进载荷），
  //   变异复核 3/3 全部点名转红（详见文件头）。
  ['m1-extra-fields', 'tools/check_m1_extra_fields.js'],
  // 批次 3（2026-11-05）：
  //   three-cost     = A17/A18 三项刚性成本率（V钱-4）+ 会员销售占比（V客²-1）。
  //                    重点是**两处阈值必须相等**（indicatorRef.THREE_COST ≡ diagnosisEngine.BIZ_HARD）
  //                    与「缺项不按 0 补」——这两条失效时数字全绿、结论却是错的。
  //   copy-compliance= A14/A15/A21 退款规则 + 诊断术语 + 合规话术。
  //                    直接 require terms.js 遍历字符串值扫描（注释天然不计，避免裸扫误杀）。
  ['three-cost', 'tools/check_three_cost.js'],
  ['copy-compliance', 'tools/check_copy_compliance.js'],
  // R609（2026-11-05）：auto-queue = `review/AUTO_QUEUE.md` 自身的自洽性。
  //   这份文件自称「全仓待办只看这张表」⇒ 它是自驱流程的**唯一输入**，写错不是"看着旧"，
  //   而是整条流水线照着错的走。R609 实测出 status=blocked 却 blocked=no（#114/#115）、
  //   status=in_progress 却无人在做（#108，会永久卡死）、done 却仍 blocked=yes 三类。
  //   另有 N 段守**轮次编号**（全局共享资源，靠人记必然撞车 —— R609 本轮自己就撞了 R607）。
  ['auto-queue', 'tools/check_auto_queue.js'],
  ['page-top-bindings', 'tools/check_page_top_bindings.js'],
  //   diag-facts-sync = 诊断补录「前端提交 ≡ 保存端白名单」守卫（R614 补丁 · 第 239 套件）。
  //                    起因＝真机实测：补录页 R612/R614 新增 4 个字段，而
  //                    `saveShopSetting/validate.js` 的 diag_facts 白名单没登记 ⇒
  //                    takeInt/takeEnum 只写白名单内的 key ⇒ 四个字段被**静默丢弃**，
  //                    保存成功 + toast 报成功 + 库里一个字没写 ⇒ 老板看到「补录完全没反应」。
  //                    同族第二例（第一例：R611 三项刚性卡＝云端未部署）。
  //                    判据＝A 前端 facts 键 ⊆ 保存端白名单（+孤儿键）+ B diag/result 必须有
  //                    onShow 且真调 load（防「返回不刷新」）+ C 变异反证（漏一个字段必须点名）。
  ['diag-facts-sync', 'tools/check_diag_facts_sync.js'],
  //   diag-actions    = R615 处方层守卫（第 240 套件）：智库「动作」列接进结论页后，
  //                    防接线断/退化成通用鸡汤/合规红线回潮/S1 口径倒退。判行为不判字面。
  ['diag-actions', 'tools/check_diag_actions.js'],
  //   m2-input-box    = R615 M2 沙盘守卫：矩阵页输入框不得裁字（line-height/min-height）
  //                    + 选填「本月实际营业额」必须落在 ⑤ 之后、⑥ 之前。
  ['m2-input-box', 'tools/check_m2_input_box.js'],
  //   m2-semantic-diff = R615 审计收口守卫：判「结论对不对」而非「代码形状」——
  //                     空档 0 值行 / 杠杆须等于引擎差分 / 装修同屏一致 / 组合数占位符。
  ['m2-semantic-diff', 'tools/check_m2_semantic_diff.js'],
  //   m3-entry-naming  = R615 M3 P0 守卫：全渠道销量入口不得挂外卖名下（#113），
  //                      动态标题 / 三步走同源 / 改价文案不得假承诺。
  ['m3-entry-naming', 'tools/check_m3_entry_naming.js'],
  //   m3-decision      = R615 M3 决策台守卫：该动哪道菜的判据（中位数分界/亏损必低/
  //                      免费档不凑毛利/样本不足 fail-closed）+ 外卖瀑布 + 涨价试算。
  ['m3-decision', 'tools/check_m3_decision.js'],
  //   import-encoding  = R615 导入编码守卫：平台后台下的是 GBK CSV，XLSX 按单字节解 ⇒
  //                      中文全毁 ⇒ 判不出形态 ⇒ 只回「无法识别平台」。守「文本先嗅探再 read」
  //                      与「zip/OLE 不被文本路径吞」，并用仓里真 GBK 美团表端到端验证。
  ['import-encoding', 'tools/check_import_encoding.js'],
  //   revenue-daily    = R615 营收日报表解析守卫：老板手记的 18 列表，营业收入公式
  //                      「现金+充值+扫码+挂账还款」是穷举 4096 组合反推的唯一零误差解。
  //                      守「现在算得对」+「口径一变必须报警」，真 9 月数据端到端。
  //   revenue-page     = R616 渠道营收页面守卫：真跑页面装配，钉死「主数必须是经营营收、
  //                      现金流入只能当副数并带对账标签」；含云函数只读/不回传明细/入口同源。
  //   comment-safety   = R616 注释安全守卫：行注释里写「斜杠+星号」会被各守卫的 stripComments
  //                      当块注释开头、吞掉大段代码（本轮真踩：6 个套件同时红且报错全不指向真因）。
  ['comment-safety', 'tools/check_comment_safety.js'],
  //   new-cards      = 批次 3 三块新 UI 的**运行时**守卫（L2 页面桩：真跑 subpkg/biz/month/result.js）。
  //                    上面两套是静态文本断言，只能证「源码里有这一句」；证不了
  //                    「show 判据写错 ⇒ 卡片永不显示、而字符串一个没少」这类病。
  //                    本套件 5 场景 18 条断言钉住运行时值（正常/缺项/边界 20%/老后端无 three_cost/无账本），
  //                    5 条变异全部点名转红 ⇒ 证明断言有鉴别力；变异体只在 new Function 内存加载、不落盘。
  ['new-cards', 'tools/check_m1_new_cards.js'],
  //   revenue-store  = R619 营收落库守卫（第 249 套件）。落库一旦错就是**静默错账**
  //                    （老板看不出来，下次打开还以为是对的），所以不判"代码写了什么"，
  //                    而是**桩一个 db 真跑落库逻辑**看行为：同文件重复导=幂等不新增 /
  //                    同月换文件不确认=一行不写 / 确认后旧版降级但不物理删 / 跨月与跨店互不干扰 /
  //                    读库只认 active 且不带月时取最近一次。另守两条红线：
  //                    不碰 M1（shop_monthly_income / incomeItems）、不硬封账。
  //                    🔴 判源码关键词前必须剥注释 —— 本轮真踩：C-① 被自己注释里的表名击中。
  //   revenue-manual = R620 手填汇总守卫（第 250 套件）。为「不会做 Excel 的老板」开的路，
  //                    最容易坏在两处：① 口径分叉（手填另写一套营收算法）② 假的好消息
  //                    （没有日明细/没有表可对账，却被显示成「整月齐全」「零差异」）。
  //                    所以既判结构，也**真跑**手工转表 + 解析看数对不对；
  //                    另守一条体验红线：文案里一个会计术语都不许有（老板看不懂等于没写）。
  //   card-live-cost = R624 成本卡「自动重算」守卫（第 251 套件）。改一行料的用量，
  //                    吸底条的成本/毛利率应当自己变，不用再手点。坏法只有三种：
  //                    ① 本页自己凑成本（绕开引擎）② 自动算时弹提示打扰他 ③ 算不出就把已有结果清空。
  ['card-live-cost', 'tools/check_card_live_cost.js'],
  //   card-find = R629 成本卡「100 张怎么找」守卫（第 252 套件）。
  //               老板不是没有查询，是**找不到**：搜索只认菜名；置顶排序的 onPin 写了却从没绑过
  //               ⇒ 置顶永远是空的。另守一个前提事实：100 张不会因上限而消失。
  ['card-find', 'tools/check_card_find.js'],
  //   orphan-handler = R630 「死功能」守卫（第 253 套件）。来自一天内撞到 5 次的同一种病：
  //                   handler 写完了、wxml 从没绑过（例：置顶 onPin 写了带乐观更新的全套，
  //                   界面一次都没接 ⇒ 置顶永远空，而列表排序以它为先）。**比没做更浪费**。
  ['orphan-handler', 'tools/check_orphan_handler.js'],
  // R642：手工行单价「原单位」五层链路端到端（page-stub 真跑 doSave/load + 真 require validate/lineToOutput）
  //   放在**最后**：C3 判据要求每个脚本头注写「第 N 套件」，插在中间会让后面全部序号错位。
  ['card-unit-roundtrip', 'tools/check_card_unit_roundtrip.js'],
  // R643：撞配额三段式·段1 —— 「还能建 N 张」真跑三档（page-stub 跑 afterSaved）
  ['quota-tip', 'tools/check_quota_tip.js'],
  // R644：金额化（率→钱）单份口径 + 「没销量绝不给总额」硬约束
  ['money-hint', 'tools/check_money_hint.js'],
  // R646：诊断包推荐语（pack_id 确定性 + 末尾位置 + 埋点静默 + 不传敏感数据）
  ['ai-pack-advice', 'tools/check_ai_pack_advice.js'],
  // R648：月报业态/地区切换（存 key 不存 _id；逐项存读闭环；云端真收字段）
  ['month-scope', 'tools/check_month_scope.js'],
  // R649：导出「点了有没有反应」（四种结局全有反馈 + 成功必说清文件名/格式/去向）
  ['export-deliver-ux', 'tools/check_export_deliver_ux.js'],
  // R651：保存过程反馈（按钮 loading/禁用 + 失败必复位 saving + 成功回执三件套）
  ['save-feedback', 'tools/check_save_feedback.js'],
  // R652：数据库月度备份（触发器 + 备份面≡建库单源 + 三条红线）
  ['db-backup', 'tools/check_db_backup.js'],
  // R653：摊销分类五段链路（terms → 录入提交 → 校验白名单 → 落库出参 → 页面显示）
  ['asset-kind', 'tools/check_asset_kind.js'],
  // R655：建集合入口（白名单≡单源 + 拒用户端 + 只建不删 + 幂等）
  ['ensure-collections', 'tools/check_ensure_collections.js'],
  // R660：菜品卡字段分层（专业项必收 / 核心项必留 / 活动价与提示同条件 / 文案说真实字段）
  ['card-field-gating', 'tools/check_card_field_gating.js'],
  // R661：月底「N 道菜 M 道在亏」（真跑纯函数：负毛利才算亏 / N<3 不出 / 截断不出 / M=0 换句）
  ['loss-summary', 'tools/check_loss_summary.js'],
  // R663：付费漏斗埋点（能力有没被用 / 三节点 / props 只枚举 / 静默失败）
  ['paywall-tracking', 'tools/check_paywall_tracking.js'],
  // R666：菜品分类候选脏值（脏的挡得住 / 干净的不误挡 / 只过滤历史不过滤当前值）
  ['category-filter', 'tools/check_category_filter.js'],
  // R668：输入框「汉字只露半截」（全局行高兜底 + 已知病灶具体修复 + 横向清点）
  ['input-height', 'tools/check_input_height.js'],
  // R670：菜品模板库契约（不掺价格 / mode B 自证产出 / 锅底必须含打锅辅料 / 套用后提示填售价）
  ['dish-templates', 'tools/check_dish_templates.js'],
  // R671：模板分类与两级选择（分类=M2业态同一套词 / 索引换算不许错 / 两级真渲染）
  ['dish-templates-twolevel', 'tools/check_dish_templates.js'],
  // R678：组件类型自动推断（调料/辅料/主料/半成品判对 + 只在没设过时覆盖）
  ['line-kind', 'tools/check_line_kind.js'],
  // R681：文字对比度（李老师「有些字有点金丝色，看着吃力」⇒ 旧低对比文字色不得回流；
  //       只判 color 属性，色块/描边不管；深色底上的白字走白名单）
  ['text-contrast', 'tools/check_text_contrast.js'],
  // R686：跑通证据守卫（队列 #121 的 B2）—— 真机回填的**数字必须与源码现算对得上**，
  //       否则「跑通」还是自述。补的是「判据被抄写了 ≠ 判据被校验了」这一环，
  //       与 R92「索引已建≠生效」/ round53「判据存在≠被执行」/ R298Y「读到了≠送出去了」同族。
  ['runthrough-evidence', 'tools/check_runthrough_evidence.js'],
  // R688：注销数据清理（queue #152）—— 真跑 main() 验证「该删的删了、不该删的一条没动」。
  //      口径：经营数据 30 天硬删 / 支付流水与审计日志显式保护 / delete_at=0 不得当到期。
  //      覆盖由自测 B 组守：从 initDb 索引**动态推导**所有含 shop_id 的集合，
  //      断言「删除清单 ∪ 保护清单」全覆盖 —— 新增表忘登记会当场转红（不硬抄表名）。
  ['purge-deleted', 'cloudfunctions/purgeDeletedData/selftest.js'],
  // R688：备份轮转（备份原先只增不减 ⇒ 注销后 openid 与经营数据在云存储永久留明文）。
  //      测 shiftStamp 跨年借位 + 保留期常量 + 轮转触发条件（仅本期完全成功才删旧的）。
  ['backup-rotation', 'cloudfunctions/dbBackup/selftest.js'],
  // R689（M3 优化 B）：费用分类占比 —— 除法三种静默错法（分母口径 / 0 分母 / 0 元占行）各有断言，
  //      并断言 label 复用 TERMS.ledger.expense（不新增中文）。变异自证见 D 组。
  ['exp-struct', 'tools/check_exp_struct.js'],
  // R689（M3 优化 A）：四象限 —— 中位数分档 + 免费档拦截 + 菜太少不硬分，含变异自证。
  ['quadrant', 'tools/check_quadrant.js'],
  // R690：跨月归因 —— 五因子之和必须严格等于利润差；对不上就不许编原因（含符号方向断言）。
  ['mom-explain', 'tools/check_mom_explain.js'],
  // R692（易填性）：去建卡预填 —— 均价算对 / 算不出时不许编 / 菜名编码不破坏参数。
  // R695：真实风格账单实测 —— 豆包生成的「美团导出」样本，混广告/保险/退款行，验筛行与 qty。
  ['bill-realworld', 'tools/check_bill_realworld.js'],
  // R700：**老板真表**端到端回归 —— 美团/淘宝闪购的真实导出（早就在仓里、从没进过门禁）。
  //   金额一律独立复算双向核对；覆盖账单链路（退款冲减）+ 菜品链路（真表列序）。
  ['bill-realtables', 'tools/check_bill_realtables.js'],
  // R702：批量导入「整表粘贴体检 + 对账行」接线守卫 —— 守的不是逻辑（那在 dish-import 里），
  //   而是「页面真的接上了」：onParse 真调、拒收真 return、blockTip/reconText 真渲染。
  ['import-paste-guard', 'tools/check_import_paste_guard.js'],
  // R708：补价模式页面行为守卫（L2 页面桩，真跑 edit.js 源码）—— 守静态守卫证不了的事（原五件 + R709 补「存完去哪」两件）：
  //   ① 从「去补价」进来真的进精简态（不是永远 false 的死分支）
  //   ② 普通新建 / 编辑态**没被误伤**（一刀切会把正常建卡也砍成空页，这是最贵的错）
  //   ③ 逃生口能来回切（否则精简态是死胡同）
  //   ④ 本地「专业」偏好不许破掉精简态
  //   ⑤ **隐藏 ≠ 清空**：被收起的损耗率/分类/辅料必须仍在保存载荷里
  ['card-patch-mode', 'tools/check_card_patch_mode.js'],
  ['import-batch-cache', 'tools/check_import_batch_cache.js'],
  ['snapshot-zero', 'tools/check_snapshot_zero.js'],
  // R713：M3 枢纽页第一层「① ② 先做这两个」改**整行横条**（李老师 2026-11-12 真机①：
  //   「这两张卡跟下面五张长得一样，容易混」）—— 守的是**层叠顺序**：lead 组与宫格组
  //   特异性相同（都是两个类），谁生效只取决于源码先后；挪一格就静默变回 50% 窄卡。
  //   判据真跑一遍层叠（匹配→特异性→顺序）算出 flex-direction / width，并含两条反恒真。
  ['hub-lead-strip', 'tools/check_hub_lead_strip.js'],
  // R758：M3 枢纽页图标与状态徽标守卫（李老师 2026-11-25：「一个字当 LOGO，有点单薄、
  //   整体有点素、全是文字感」）⇒ 8 个单字图标换成线性 PNG + 每张卡挂真实语义徽标。
  //   守三条：① 8 个 PNG 在位且是真 PNG（魔数）+ 生成脚本可复现 ② wxml 用 <image> 接线、
  //   terms 路径解析到真文件、没退回单字裸插值 ③ 5 个徽标键三处齐（terms/页面 t/wxml）。
  //   含 3 道反恒真（坏 src / 单字回退 / 坏路径必须判红）。
  ['hub-icons', 'tools/check_hub_icons.js'],
  // R759：活动测算「两段分离」守卫（页面桩真跑 recalc，不依赖 IDE）。
  //   李老师纠偏：折扣换算（买2送1=几折）是主角、不该被毛利率卡住；回本测算是次要。
  //   守：A 换算独立 + B 回本对拍 + C 两段联动 + D 反恒真，14 断言。
  ['promo-two-stage', 'tools/check_promo_two_stage.js'],
  // R761：活动测算三段分离守卫（页面桩真跑 recalc，不依赖 IDE）。
  //   李老师原话补第三段「填活动后毛利率反算」；豆包评审定代金券 face=实付 + 限用不改折扣。
  //   守：A 券口径纠偏 + B 反算对拍 + C 三段独立与反恒真，12 断言。
  ['promo-three-stage', 'tools/check_promo_three_stage.js'],
  // R715：外卖页「词不达意 / 填不了 / 改不回」守卫。李老师 2026-11-12 原话：
  //   「各个语义这个解释，你看看词不达意的地方有没有…不知怎么填数字…入错了数字怎么办，
  //     表格导错了这个时候我们怎么纠正」。
  //   守三条：① 同物异名方向相反（包材=成本 vs 打包费=收入、配送服务费·商家付 vs 配送费·顾客承担）
  //          ② 「顾客支付」必须自述是按成本卡售价算的标准单、不是实收
  //          ③ 清除销量的入口在排行榜页 ⇒ 本页必须指路（否则导错了「没法改」）
  //   ⚠️ 判的是**方向词是否存在**而非字面比对：合法改写只要仍说清方向就通过，
  //      否则守卫会退化成「不许动文案」的橡皮章。含 4 条反恒真。
  ['takeaway-semantics', 'tools/check_takeaway_semantics.js'],
  // R716：外卖页「本单实收」（可选输入）守卫。R715 报告建议 1 ——
  //   外卖页此前只有「标准单应付」（成本卡售价 × 份数 + 打包费 + 顾客配送费），
  //   而外卖普遍加价 2~5 元、还有满减 ⇒ 老板拿到的利润是估的，不是这单真赚的。
  //   守四件容易静默写错的事：① 填了实收不再逐项扣费（重复扣一次，利润平白少一截）
  //                          ② 填了实收不给到手率（分母是标准单，加价单会算出 >100%）
  //                          ③ 填了实收不画瀑布（各项占比重加对不上 100%）
  //                          ④ 总额法标 available:false 且出空串不出 0.00
  //   另守边界：0 / 负数 / 读不成的字，都不许被当成「这单实收 0 元」。
  //   44 断言，页面桩真跑 onCalc + 5 条变异回灌。
  ['takeaway-actual', 'tools/check_takeaway_actual.js'],
  // R717：M3「一眼看懂链条」守卫。李老师 2026-11-12 原话：
  //   「只要整个页面人们知道点哪儿是干什么的，然后不会产生歧义。从哪获得数据，从哪看结果，
  //     整个这一块链条是完整的…一眼就能知道这是干什么的，为什么放有这个按钮，
  //     要不然人点都不敢点进去，你做完这个功能也是放了用不上」。
  //   守两个**静默**断点（都不报错、页面照常渲染，只有真机点一次才发现）：
  //     ① 页内自述指向**已撤掉的入口** —— R707 撤了「销量表导入」卡，可 hub 分区标题仍写
  //        「导入销量后，再看这些」、外卖卡长描述仍写「请用上面的『销量表导入』」⇒ 老板扑空；
  //     ② 入口页不说自己在算什么（对账页一进去就是两个输入框）⇒ 不敢填。
  //   判据：A 死引用 / B 分区标题配「数从哪来」小字 / C 说明先于输入框 + 键真登记 / D 反恒真。
  //   31 断言 + 6 条变异回灌（每条变异都必须被**点名**的断言抓住）。
  //   ⚠️ R717 真机走查后从 27 加到 31：走查当场抓到两处**漏网**的同族问题
  //      （hub 副标题写着四字「销量导入」绕过 A-① 的六字拦截；排行榜空态把人赶去外卖页导入，
  //       而本页自己就有按钮）⇒ 补 A-③/A-⑤ 两条位置判据 + 两条反恒真。
  ['m3-chain-clarity', 'tools/check_m3_chain_clarity.js'],
  // R718：两套餐饮账单「数据会不会重叠」审计守卫。李老师 2026-11-12 原话：
  //   「深度审计 M3 模块，提前准备餐饮账单去跑通，同时数据要输入 2 套不同的账，
  //     看看会不会数据有重叠在一起的情况以及其他情况」。
  //   准备两套**真能导入**的账单（不同店/不同月/不同平台：外卖形态C CSV + 堂食形态A xlsx
  //   + M1 账本 + 成本卡），用生产纯函数真解析 → 真生成 _id → 真落内存库 → 按店/月读。
  //   结论：云端 14 行 _id 全唯一、where(shop) 两账不混入、账单列表/复盘榜/对账各算各（🟢）；
  //   但实锤两条**本地缓存跨店**缺陷：DISH_IMPORT_BATCH 全局 key ⇒ B 店读到 A 店整批进度；
  //   draft_month_input_ 只带 month 不带 shop ⇒ B 店同月覆盖、A 店草稿丢失（🔴，报告已登记待拍板）。
  //   另登记：不传月份区间会两月累加（506 份/805200 分，靠前端自觉的契约缺口 🟡）。
  //   R720 修复后 43 断言（C-②/C-⑤ 反转 + C-⑨）；变异见 R720 提交信息。
  ['two-books-isolation', 'tools/check_two_books_isolation.js'],
  // R719：M3 本地存储隔离「横向全量排查」守卫。李老师 2026-11-12「再跑一轮审计」⇒
  //   接着 R718 的尾巴：上轮只抽查 4 个本地 key，其余只列「修复建议」无取证，
  //   且按红线「不采信任何自述（含我方上轮）」必须脱离上轮报告独立重算。
  //   A 段守卫**自己全量扫产品源码**（41 个 storage 调用逐个提第一实参），
  //     任何未归类登记的新全局 key 直接判红 ⇒ 横向防漏可长期生效；
  //   B 段页面桩真 require 6 个页面、同一份本地 store 里切店，真跑 6 个场景：
  //     S1/S2 独立复核 R718 两条红（成立）；S3 单菜预填跨店带出 A 店菜名+12 元售价；
  //     S4 分类字典跨店 + **跨页同 key**（EDIT_CATS_KEY === LIST_CATS_KEY，写入语义互斥）；
  //     S5 原料缓存首屏短暂串店（后台会纠正，诚实定级 🟡）；S6 对照组 6 个按 shop 的
  //     key 不误伤、切回原样读回 ⇒ 证明修法现成。
  //   C 共同根因：switchShop() 只置 shopLoaded=false，不清缓存不加维度。
  //   R721 交叉审后 36 断言（B-③ 改名 + 补好样本反向腿）；变异见 R720 提交信息。
  ['m3-storage-isolation', 'tools/check_m3_storage_isolation.js'],
  // R721：审计发现台账守卫。李老师 2026-11-12「不停找出短板随时修复……除了正常审计
  //   还有什么方法、用不用去技能库找技能、有没有几个人一起审审完挑毛病这种交叉方式……
  //   你想方案，因为你现在是总设计师」。三根标准：好用 / 省心 / 数据安全。
  //   守的不是「有没有 bug」，是「发现会不会悄悄消失」：
  //     ① 每条发现必须有证据 file:line + 来源 + 核实状态；
  //     ② status=fixed 必须有 fix_evidence，且守卫去**产品源码核对**不是嘴上说说；
  //     ③ status=deferred 必须有 priority + next_action（不许挂着没下一步）；
  //     ④ 准备修的条目必须记录唱反调结论；⑤ 桩型占比 <30% 必须对应一条 P0/P1 待办；
  //     ⑥ 判据自身用合成坏样本反恒真。
  //   台账 review/evidence/r721_findings.json（17 条）+ 方案 review/DESIGN_R721_持续发现漏洞机制.md。
  ['audit-findings-ledger', 'tools/check_audit_findings_ledger.js'],
  // R723：R721 台账三条 P0 修复的行为守卫（李老师 2026-11-12「好的，继续」⇒ 按 P0 顺序自主推进）。
  //   R1-1 元守卫注释喂绿（引号感知剥注释 + S5-② 反恒真）；
  //   R3-1 导出件注销清理（会话清单、清理先于 clearStorageSync、逐文件吞异常）；
  //   R2-1 对账页按 reason 分叉跳转（R912b 已随页面删除）。
  //   A/B/C 用页面桩真跑（不是只判源码形状），D 组反恒真；24 断言 + 7 条真变异回灌点名。
  //   报告 review/AUDIT_R723_P0修复验收.md。
  // R724：R1-5 台账条目的守卫 —— AI 授权同意页（合规页）此前全仓零行为守卫，
  //   只有两处注释提及。这一页最危险的失效不是崩，而是「老板点了同意、到底同意了哪几项、
  //   同意的是哪版条款」没人能看见。四类静默失效：① 判据读 state 枚举（改名即永久显示未开）/
  //   ② grant 不带 policy_version（条款升级照放行）/ ③ 拿不到版本仍发 grant（记录空同意）/
  //   ④ busy 不拦（unique 索引写失败）。A/B/C 组页面桩真跑，D 组 4 条变异回灌点名；
  //   scope 三项 ≡ 云函数 aiGate.PURPOSES 逐项有序比对（同源，不手抄）。
  ['ai-consent-page', 'tools/check_ai_consent_page.js'],
  // R724 · R1-4 台账条目：原料两页（批量录入 batch / 选原料 pick）此前只有静态形状守卫，
  //   没有一处真跑页面代码。形状对不等于分支到得了：
  //   batch 的「整表拦截 / 全坏态 / 脏行默认不勾 / 重解析清旧提示 / 分批并发 + 单条失败隔离 +
  //   幂等键每组唯一」五个分支，静态判据只能看到字符串在不在；pick 的「置顶严格按点选先后 /
  //   置顶项不在分类组重复」是筛选逻辑对不对，不是代码写没写。
  //   🔴 本轮实测当场抓出 R1-7 真缺陷：onToggleRow 的 `Number(dataset.i || -1)` 把第一行
  //   （wx:for 的 0 起索引）吞成 -1 ⇒ 第一行点不动（李老师反复报过的「点不动」同型）。
  //   B 组 17 + P 组 14 + D 组 7 条变异回灌，全部 exit=1 点名。
  ['material-pages-stub', 'tools/check_material_pages_stub.js'],
  // R724c · 台账 R3-4：深度诊断权益判定守卫。补上**注释长期指向但不存在的文件**
  //   （common/diagnosisEntitlement.js 一直写「由 tools/check_diag_entitlement.js 的 S-③ 断言」，
  //   而该文件从没被创建；20 处云端副本都这么写）。
  //   更要紧的是接线现状：canRunDiagnosis 的缓存去重/限流/订阅/单次额度/fail-closed 全写好了，
  //   但 getDiagnosis/index.js 一次都没调用 ⇒ 诊断当前完全免费。这**不是 bug**：
  //   payFlags.FREE_ACCESS = true（提审期全开，与 M1/M2/M3 同一开关）。
  //   真正的风险是将来翻开关时诊断成为唯一漏网的付费品且零报错。
  //   ⇒ 本守卫不擅自接线（那会改变当前产品行为），而是把「FREE_ACCESS=false 时诊断必须接线」
  //     变成机器判据：W-② 现在绿，翻开关那一刻自动红，没人能忘。
  //   A 六分支顺序 / B fail-closed / S 档位前提从 SEED_PLANS 实算 / W 接线一致性 /
  //   R 单源↔副本常量漂移 / D 4 条变异回灌（全部 exit=1 点名）。
  ['diag-entitlement', 'tools/check_diag_entitlement.js'],
  // R724d · 台账 R1-8：首页行为守卫。扫全部 34 个页面，仍有 8 个零桩，首页是流量最高的一个
  //   （每个老板每次打开都第一眼看到），此前只有静态守卫看「文案/结构在不在」。
  //   四类静默错误：① 权益分流接错（免费档必须显示经营参考利润 operation_ref_profit_fen，
  //   接反了与月首页/结果页对不上，零报错——正是 R484/R493 要消灭的困惑）；
  //   ② 三态塌成两态（无账本渲染 ¥0）；③ hero 三列把 0 渲染出来；
  //   ④ tabBar 页用 navigateTo（微信直接失败，R199 踩过）。
  //   A 权益分流 6 / B 三态 4 / C hero 4 / D wanText 5 / E bootstrap 5 / F 跳转与生命周期 4 /
  //   M 4 条变异回灌（M-2 需同时拆**两道** account_id 判据才退化——页面本来是双保险，这一点也被记下来了）。
  ['home-page-stub', 'tools/check_home_page_stub.js'],
  // R724e · 台账 R1-8（剩余零桩页按风险排）：摊销页。摊销额是**直接进利润的费用**，
  //   此前零桩。四类静默错误：① 开关乐观更新失败**不回滚** ⇒ 页面说已开、后端没存
  //   ⇒ 老板对着一份少算了摊销的利润做决定（本页最贵，零报错）；② 归档期没拦住
  //   ⇒ 已出报表被悄悄改写；③ 同一资产再投一笔（group_id 相同）漏聚合 ⇒ 看到两行以为记重；
  //   ④ goHome 只会 navigateBack ⇒ 直接进入本页时栈里只有自己，「回首页」点了没反应。
  //   A 装配 7 / B 分组 7 / C 小工具 2 / D 开关 4 / E 归档与出口 6 / F 报废 4 / M 4 条变异。
  ['amortize-page-stub', 'tools/check_amortize_page_stub.js'],
  // R724f · 台账 R1-8（零桩页按风险排第三）：原料库列表 —— 查价/改价/删档/影响面的总入口。
  //   五类静默错误：① 置顶乐观更新失败不回滚（界面停在「看起来成功」，换手机顺序又变）；
  //   ② 虚拟原料当普通原料（编辑/删除本就不可做，菜单项也必须只留「置顶」一项）；
  //   ③ 换算基准单位写死「克」（round151 真误导：「1 箱 = 24 克」，正解是箱→个）；
  //   ④ 排序丢置顶顺序（置顶在前且按老板点选先后，不是字母序）；
  //   ⑤ pinned 标记没打在数据上（WXML 不支持方法调用，必须在 JS 算好）。
  //   A 装配 9 / B 过滤排序 9 / C 置顶 4 / D 虚拟只读 5 / E 删除 3 / F 导航 3 / M 4 条变异。
  ['material-index-stub', 'tools/check_material_index_stub.js'],
  // R724g · 台账 R1-8（零桩页第四个）：资产编辑 —— 一次性投入/分期摊销的**唯一录入入口**，
  //   落库直接进台账与双利润引擎。四类静默错误：
  //   ① 金额读不成数字被静默按 0 存（#549：yuanToFen 对「12,000」fail-soft 返回 0）
  //      —— 必须保存前硬拦，且要给**指名提示**（拦住≠给对原因：第二道 fen>0 也拦得住，
  //      但只会说「请填金额」，老板不知道是千分位的问题）；
  //   ② 校验顺序（名称 → 金额可读 → 金额>0 → 起始月 → 月数）；
  //   ③ lump 没强制 total_months=1（跟随老板填的值 ⇒ 一次算清被摊成多月，当月利润虚高）；
  //   ④ 删除文案整块覆盖 t（实测丢 33 个词条 ⇒ 界面一片空白）。
  //   A onLoad 6 / B 回填 7 / C 校验 9 / D 载荷 8 / E 删除 3 / M 4 条变异。
  ['asset-edit-stub', 'tools/check_asset_edit_stub.js'],
  // R724h · 台账 R3-5（**模拟器实测发现的真 UI 矛盾**，静态判据看不出来）：
  //   pages/m3/hub.wxml 四张卡片（外卖/团购/复盘/对账）挂着 {{t.payTag}}「需开通」，
  //   而 hub.js 里它是无条件硬编码。当时 PAYWALL_ENABLED=false / 云端 FREE_ACCESS=true
  //   （提审期全开）⇒ 四张卡点进去就能用，标签却说「需要开通」⇒ 老板不敢点。
  //   为什么静态守卫看不出来：字符串「需开通」确实在 wxml 里、确实是产品要的词，
  //   单看源码永远是对的；只有把页面**真跑起来读 data.t.payTag** 才发现当前开关下不该出现。
  //   H-① 关时为空 / H-② 开时非空（分辨力：跟着开关走，不是删掉）/ H-③ 每处带 wx:if /
  //   H-④ 前后端开关互为取反 / H-⑤ 引用单源 / H-⑥ 变异回灌。
  ['hub-paytag', 'tools/check_hub_paytag.js'],
  // R724j · 台账 R1-8（零桩页第五个）：店铺设置。页面只有 71 行，但有一处跨页互踩的雷：
  //   2026-09-20 把「库存/摊销」核算开关迁出本页到月度录入页 ⇒ 本页 onSave **绝不能传 switches**
  //   （saveShopSetting 语义是「未传=不动库」，传了就把老板刚选的核算方式静默冲掉，界面照提示「已保存」）。
  //   另有两条：保存后不重拉 ⇒ 返回上一页还是旧店名；onShow 改读缓存 ⇒ 别处改完回来看到旧值。
  //   A 读回 4 / B 保存载荷 6 / C 生命周期 2 / M 2 条变异。
  ['shop-setting-stub', 'tools/check_shop_setting_stub.js'],
  // R724l · 台账 R1-8 收尾（零桩 8 个全部补齐）：
  //   · pay/orders —— 唯一会表态「售卖虚拟商品」的页。三重门（PAYWALL_ENABLED / !isIOS /
  //     到期窗口）任一漏了都是提审/苹果审核问题；onRenew 还有第二道纵深（防 wxml 改版、
  //     deep link 直达）。30 断言 / 4 变异。
  //   · sandbox/compare + sandbox/list —— 两页共享同一份 getPlan 数据，放同一进程**跨页对拍**
  //     （R297-④ 历史 bug：反推方案两页显示两个数，单页桩永远证不了）。45 断言 / 4 变异，
  //     含勾选态算进数据、实时重算透传、画布预热首击出图、Excel 免费不弹墙。
  ['pay-orders-stub', 'tools/check_pay_orders_stub.js'],
  ['sandbox-pages-stub', 'tools/check_sandbox_pages_stub.js'],
  // R1-8（本轮续补零桩页）· M1 月度经营首页 + 到店团购试算页行为守卫。
  //   month/index：每月必进的总入口，静默错误最伤人 —— 月份下拉并集去重倒序（新店补录上月不缺选项）、
  //     有没有账本 = account_id（R298·C2，d.result 对无账本月恒为对象不能当判据）、onMonthChange 取 picker
  //     下标（R209 真机「点月就报错」回归）、权益失败 fail-closed 到免费档、归档/取消归档/清空载荷正确。
  //     30 断言 / 3 变异（account_id 判据、下标取值、monthIndex 写死）。
  //   groupon/index：唯一产出「这一单到手多少」的页 —— 候选卡成本映射（card_code→card_id / total_cost_fen→
  //     单位成本）、截断可见降级（R299）、金额可读前置拦截（R443 千分位/全角/空格/负号）、onCalc 三道前置、
  //     view 映射保真（vsDine 绝对值 / vsDineMore 符号勿反）、A9 永久免费不重新挂墙。
  //     28 断言 / 4 变异（去金额拦截、翻 vsDineMore 符号、成本写死 0、去填价拦截）。
  ['month-index-stub', 'tools/check_month_index_stub.js'],
  ['groupon-index-stub', 'tools/check_groupon_index_stub.js'],
  ['material-edit-stub', 'tools/check_material_edit_stub.js'],
  // R1-8 续补（零桩页）：营收手录页行为守卫。
  //   revenue/manual/index：串月残留清空（R620 红线）、空保存拦截、重入保护、collect 过滤非数、
  //     need_confirm 不二次落盘/不穿透、recommit 必带 confirm、prefill/ref + prevMonth 边界（1月→去年12月）。
  //   8 断言 / 7 变异（去串月清空、去空保存拦截、去重入保护、去 isFinite、漏 need_confirm return、漏 recommit confirm、prevMonth 朴素写法）。
  // R1-8 续补（零桩页）：涨价影响面页行为守卫。
  //   tools/metrics/impact：dry_run 红线（只预览绝不改卡）、中文名解码（R203）、hundred_delta×100（R615）、
  //     降级提示（亏本/跌破带，marginDrift 单源）、下拉刷新重拉（R379）。
  //   6 断言 / 5 变异（漏 dry_run、漏解码、漏 ×100、漏亏本提示、漏下拉刷新重拉）。
  ['metrics-impact-stub', 'tools/check_metrics_impact_stub.js'],
  // R724l · 台账 R3-3：备份零脱敏的**处置前提**守卫（不修脱敏，守「前提别悄悄变」）。
  //   字段级脱敏会破坏备份可恢复性；真正手段是服务端加密/KMS（产品+运维决策）。
  //   H 组锁：处置口径在场且如实写明权限结论/未测项/重评触发事件；敏感集合从 dbBackup
  //   源码实算与文档双向核对；KEEP_EPOCHS≤2；轮转只在完全成功时；OPENID 自保；CLI 复核证据。
  //   M 组 4 条变异（改大留存期/拆轮转保护/拆自保/漏列敏感集合）全部 exit=1 点名。
  ['backup-data-handling', 'tools/check_backup_data_handling.js'],
  // R726 · R714 算钱口径守卫：三件从「报告末尾一行字」改为台账四票 + 代码真跑核对（防口径漂移）。
  // R727 · 样例事实守卫：把「四张平台表已到货」钉成机器判据（第三次复发的根治）。
  ['sales-sample-facts', 'tools/check_sales_sample_facts.js'],
  // R729 · 加权双口径接线：服务端免费档聚合标量 + 对账页并列展示与降级（页面桩真跑）。
  // R731 · 孤岛页兜底返回：分享卡片 / 最近使用 / 微信重启恢复到子页面时栈深 = 1 ⇒ 无系统「←」箭头，
  //   `utils/islandBack.js` 判据行为面 + 三个分享落地页接线面 + 反恒真 + shareCard.PATH 覆盖面。
  ['island-back', 'tools/check_island_back.js'],
  // R732 · 全站摊销开关生效矩阵：李老师「这么多地方都有摊销，开关到底生没生效，所有页面的摊销」。
  //   七层判据：引擎双侧真跑 / 台账与开关解耦 / 归档快照固化 / 导出三表自洽 /
  //   沙盘测算口径 / 11 个页面接线 / 变异回灌反恒真。
  ['amort-switch-matrix', 'tools/check_amort_switch_matrix.js'],
  // R735 · 摊销「结果位显示口径」：李老师「开关关了，最上面本月摊销合计还有数值显示，不知道正不正常。
  //   设备月摊销也显示数值。摊销这块你处理完，务必多轮审计」。
  //   第三次同病根换皮（R732 呈现层 / R733 入口 / R735 结果位）⇒ 这次把「结果位必须跟开关走」立成判据：
  //   H 页首大数字跟开关（真跑页面读 data）+ I 归档月用落库快照（与 getLedger 同口径）+ J 变异回灌。
  ['amort-display-caliber', 'tools/check_amort_display_caliber.js'],
  // R736 · 摊销规则 v2（时间闸门）：李老师「摊销资产填了总额和期数就是要摊，开关关掉那填的数意义何在？
  //   不摊销的走一次性那里，摊销这区根本不该有开关」—— 三家会诊（豆包 ×2 + DeepSeek）一致同意。
  //   改动会动利润数字 ⇒ 立常驻守卫：A 四份副本同源 + B 真跑四个生产函数 + C 变异回灌 + D 自失效护栏。
  //   ⚠️ 本轮就是靠同类判据抓到 saveLedger/service.js 漏改（落库值恒 0，导出与页面打架）。
  ['amort-no-gate', 'tools/check_amort_no_gate.js'],
  // R738 · 「自助线食材消耗」录入闭环：R272 的提示让老板「去设置页填」，而设置页
  //   **从来没有这个输入框** —— 后端 saveShopSetting 支持该键、getDishReview 也在读，
  //   唯独前端零写入入口 ⇒ 老板按提示去设置页只会扑空（「死指路」：不报错、门禁全绿）。
  //   守：A 接线点 + B 真跑页面（元→分/十进制安全/负数不外发/清空=null/失败不卡死）
  //   + C 后端出参 + D 跨月提醒（店铺级单值 vs 按月统计）+ E 变异回灌。
  //   ⚠️ 追加在列表末尾：C3 判据按**位置**核对「第 N 套件」，中间插队会让后面 8 个
  //      套件的序号声明全部错位（本轮实测踩到，已改回追加）。
  // R739 · 摊销「跨月延续」：李老师「10 月有摊销资产要摊 36 个月，下月数据会自动过去吗？
  //   一直摊销完数据会跟着变吗？中途新增摊销/一次性资产能不能正常叠加？能显示还有多少期未摊吗？」
  //   此前所有摊销守卫都只测**单月**，没有一条把 37 个月串起来跑 —— 而「跨月」是摊销的全部意义。
  //   本轮靠这条串月跑出两个真缺陷：① getLedger 拿 DB 原始行直塞公式（落库是 value_fen、
  //   引擎读 total_value）⇒ NaN ⇒ 2026-11 起结果页/月报摊销恒 ¥0.00，利润被高估；
  //   ② 摊销页「已摊 2/36」与结果页「还剩 35 期」口径都含本月 ⇒ 2+35=37 > 36。
  //   守：A 跨月延续 + B 闭包（求和≡原值）+ C 两页一致 + D 剩余期数 + E 归档冻结 + F 变异回灌。
  //   ⚠️ fixture **只许用真库字段名**（C-④ 专门钉这条）：R737 的 fixture 用 total_value 造数，
  //      等于「按引擎的样子造数据」，所以 P0 被判绿 —— 假绿的根子是 fixture 不真，不是断言不严。
  ['amort-rollforward', 'tools/check_amort_rollforward.js'],
  // R741 · 归档函数「绝不造账」：三司会诊挖出的 P0 —— `archiveMonth` 在目标月没有账时会
  //   **insert 一条全 0 账再标归档**，等于替用户造一笔「利润 0」的零申报，且此后被
  //   ARCHIVED_LOCKED 永久锁死。归档的语义是「确认一个已存在的数」，不是「生成一个数」。
  //   守：A 无建账调用 + fail-closed 分支 + 先判后写 + genId 连带退役 + B 变异回灌。
  //   ⚠️ 既有归档类套件全抓不到 —— 它们都假设「账已经存在」，没人问过"不存在时怎么办"。
  ['archive-no-fake', 'tools/check_archive_no_fake.js'],
  // R742 · 摊销「万无一失」不变量守卫：李老师「跨月/新增/重叠/店铺/数据库」五问，逐条变可判红断言。
  //   A 三份生产引擎逐字同源（防谁改一处忘改另一处） + B 朴素/UTC 两套时区口径结果一致（防实现漂移）
  //   + C 闭包(摊销和+残值≡原值) + D 新增可加性(只从 start_month 起生效) + E 重叠不重复(各明细之和≡total)
  //   + F 店铺纯度(引擎不认 shop_id) + G 模拟对账(重复行/孤儿shop/非法字段/归档漂移四类脏数据都能扫出)。
  //   每条带变异回灌证明非恒真。
  ['amort-invariants', 'tools/check_amort_invariants.js'],
  // R743 · 摊销「跨月数学性质」守卫：不钉某个数，钉对任意输入都成立的恒等式 ——
  //   ① 平移不变（抓隐藏日期常量）② 叠加性（重叠随月份）③ 四副本 25200 点逐分对拍
  //   ④ 闭包含残值（抓永久蒸发）⑤ 边界校验（终止月早于起摊月）。每条带变异回灌。
  //   这是相对 322 个点断言套件「更科学规范」的验证手段：随机 300 组自动覆盖，不必手写用例。
  ['amort-metamorphic', 'tools/check_amort_metamorphic.js'],
  // R744 · 资产处置损失口径守卫：规范 S2b 锚点（提前报废未摊余额一次性计入当期）
  //   + 归档冻结（历史不追）+ 漂移披露 + 四副本同源 + 闭包 200 组 + 变异回灌。
  //   R743 抓出生产链路从未消费 residual_loss ⇒ 这笔钱在利润表里永久蒸发，本轮修复并固化。
  ['amort-disposal', 'tools/check_amort_disposal.js'],
  // R746 · 营收日报表缺列 fail-closed 守卫（GAP-3）：缺「美团外卖」等业务列必须回诊断，
  //   不再静默按 0（真表实测少算 888.88 元且自检照样 pass）；含变异回灌与反误伤。
  //   追加在末尾而非插入中间 —— 不打乱仓内「第 N 套件」序号声明（check_suite_count_claims C3）。
  // R746 · 账单解析生产/自测同源守卫（GAP-1）：真调生产 SV.parseBillMatrix 断言 9081 分，
  //   防 R695/R700 只修 utils 侧导致生产多算 39.85 元（R181m 同族盲区）。
  ['bill-prod-sync', 'tools/check_bill_parse_prod_sync.js'],
  // R747 · 净料成本参数化对拍器：前端完整精度 vs 云端分位截断的差异被钉死，
  //   5 副本逐点等价 + 差异方向可解释 + 主链路契约 + 误传陷阱量化 + 变异回灌。
  ['net-unit-parity', 'tools/check_net_unit_parity.js'],
  // R747 · DSI-1 行级错误通道守卫：解析错误「第 N 行」原被 api.js 覆盖成通用文案，
  //   现改走 ok diagnosis 人话直出（fail-closed 不变），api.js 全局设计不被动。
  ['dsi1-error-channel', 'tools/check_dsi1_error_channel.js'],
  // R748 · 线上健康巡检判据守卫：备份断档 35 天/失败/无记录四态 + 安全自保 + 变异回灌。
  //   上线后唯一持续盯着「备份有没有真的跑成」的机制。
  ['db-health-check', 'tools/check_db_health_check.js'],
  // 对账页行为桩：真跑 calc() 钉住覆盖率上界/抑制文案/套餐排除 + 变异回灌。
  //   import-ext-parity = R748 导入扩展名对等守卫（2026-11-17 交叉审计 G2）：
  //                      `bufferToMatrix` 早已支持 CSV（R615 的编码嗅探就是为真美团 CSV 加的）
  //                      和 xls（OLE），而 picker 只放行 `xlsx` ⇒ 老板手里的 csv **是灰的**，
  //                      页面零报错 ⇒ 被归因成「小程序不支持我的表」。
  //                      守「前端可选格式 ⊇ 后端可解析格式」，并用仓里真 GBK 美团表证明后端能力；
  //                      D 段喂变异体自证判据有牙（改回只有 xlsx / 塞 pdf 都必须转红）。
  ['import-ext-parity', 'tools/check_import_ext_parity.js'],
  //   dishreview-crossmonth = R748 跨月区间分摊守卫（2026-11-17 交叉审计 G1）：
  //                      堂食 7 天汇总表的 biz_date 落在区间**末日**，而 filterByRange 曾只按
  //                      biz_date 单点过滤 ⇒ 跨月时起始月**查不到**、结束月**整段计入**
  //                      （实测 10 月 0 行 / 11 月 700），与 getSalesBills 的区间双端口径分叉。
  //                      守「按月分摊 + 尾差倒挤守恒（200 组随机）」＋「整月内区间/逐日/历史行零回归」
  //                      ＋「覆盖天数不重复」；F 段用旧实现复算自证判据有牙。
  ['dishreview-crossmonth', 'tools/check_dishreview_crossmonth.js'],
  // R749（2026-11-23）：虚拟支付发货内核幂等/状态机/分流自测。
  //   ⚠️ 必须**追加在末尾**：C3 守卫按 SUITES 顺序核对全仓「第 N 套件」声明，
  //      插在中间会让其后所有序号错位（首次落地插在 batch5 段，实测 12 处 C3 转红）。
  ['batch5-xpayNotify', 'cloudfunctions/xpayNotify/selftest.js'],
  // 2026-11-24（R1 修复配套）：订单流水「跨函数字段/状态契约」守卫。
  //   起因：下单侧写 amount/'pending'，发货侧读 amount_fen/'PENDING' ⇒ 真回调必失败，
  //   而 xpayNotify 的 41 条 selftest 用大写夹具自测全绿 ⇒ 门禁发现不了。
  ['pay-flow-contract', 'tools/check_pay_flow_contract.js'],
  // 2026-11-24（李老师提需求）：耗用核查 —— 理论耗用 vs 实际耗用 → 偏差 + 倒推应有采购。
  //   为什么必须进门禁：① 恒等式（耗用偏差 ≡ 采购偏差）靠断言钉住，否则两个问法会给两个答案；
  //   ② 四种「算不了」（没销量/没库存/免费层/覆盖率不足）必须真的拦住 —— 静默当成 0 就是假数；
  //   ③ 文案键必须真实存在于 TERMS.card（本仓「wxml 用了没登记 ⇒ 静默空白」踩过多次）。
  // R754（2026-11-24 第二期）：原料级用量核对（理论 vs 实际）。
  //   守的是两条最容易错的口径：① 理论采购量必须 ÷出成率 还原成毛料（否则少算，冤枉采购）；
  //   ② 无理论值时必须给 null 而不是 0（否则这个料没用是编出来的）。
  // 2026-11-24 第三期：量价拆分。守的是恒等式（价格影响 + 数量影响 ≡ 金额总变化，一分不差），
  //   以及「金额持平时问题被掩盖」这个最关键场景（买贵 +2250 / 少买 −2250 = 0）。
  // R757 T1（2026-11-25）：核查数据持久化（云存储 JSON + 本地兜底）。
  //   守两件：① 坏数据不能让页面白屏（parsePayload 容错）；② 页面必须真的上云（接线断言，防悄悄改回纯本地）。
  // R757 交叉审计固化：双写一致性（水位线 / 字段级覆盖 / 防抖中断三个真丢数据洞）。
  //   页面桩真跑 + 变异回灌，14 条。
  // R757 活动测算（2026-11-25）：纯手填「这活动做完还赚不赚」。
  //   守三件：① 10 类活动折算正确 ② 与国外 Breakeven Sales Uplift 基准对拍（65%打8折=+44%）
  //   ③ 流水倍数 ≠ 客流倍数这个最核心的区分。46 条。
  ['promo-calc', 'utils/promoCalc.selftest.js'],
  // R777（2026-11-27）：redline-sync = 红线**中文文案 ↔ 判据常量**一致性。
  //   背景：R772 把 sigR6 文案改成「不到 1 年、涨三成」，而 R6 判据还是 `m<=3 / inc>=20`
  //   —— 文案改了代码没改，老板看到的解释差三倍；此前 sigR2 的「可扛上限」也是人工才发现的。
  //   判据 = A 抽取器自证（7 种中文表达 + 负样本）
  //        + B 文案数字 ∈ REDLINE_TH 常量（逐条，含食安窗口与补录问法对表）
  //        + C 反向：REDLINES 区内非 0 裸阈值比较必须为零（常量改了判据还留老数字也判红）
  //        + D 覆盖面（引擎/文案/常量三方编号一致 · 双副本一致 · 已撤销概念不得回流）。
  //   ⚠️ 必须追加在**数组末尾**：插在中间会让后续套件的「第 N 套件」序号声明全部位移
  //      （check_suite_count_claims C3 逐行核序号，R777 首次插入即被判红）。
  ['redline-sync', 'tools/check_redline_sync.js'],
  // R807（2026-11-30）：showcase-flow = 详情页首屏「钱流漏斗」数据自洽。
  //   根因：漏斗是**全页唯一经过视觉编码的数据**（条长就是结论）。文案改一个金额却忘了改 pct，
  //   画面会变成"扣的比收的多"，而这种失真**不报错、不白屏、点不出来**，只能靠机器判。
  //   判据 = 6 行结构 + pct 合计 100 + 金额 8-3.2-1.2-2.2-0.6=0.8 自洽 + 仅末行结余
  //        + 单位必须「万」+ wxml 真渲染 pct + wxss 有填充色 + 双副本一致
  //        + FV 三组反恒真（pct 错 / 金额错 / 单位换成元，必须各判红一次）。
  //   ⚠️ 同上：追加在数组末尾，不插中间（否则后续「第 N 套件」序号整体位移）。
  ['showcase-flow', 'tools/check_showcase_flow.js'],
  // R808（2026-11-30）：home-entries = 首页「一行三个圆」入口。
  //   背景：李老师判「这整个页面全是字全太乱了」，撤掉合并入口卡 + 底部那行长解释，
  //   改成 能做什么 / 怎么用 / 设置 三个圆，各自独立页（带返回）。
  //   判据 = 三圆齐全 + handler 顺序 + help 页四件套且已注册 + 圆半径/触控/字号
  //        + **旧形态不得回流**（entry-guide / idx-tip / onToggleGuide）+ 模块卡仍 3 张
  //        + HV 三组反恒真（少一个圆 / 圆改方 / 缩到 60rpx）。
  //   ⚠️ 同样追加在数组末尾，不插中间（否则后续「第 N 套件」序号整体位移）。
  ['home-entries', 'tools/check_home_entries.js'],
  // ð´ R813（队列 #163）：结果页顶部「本月经营结论」判断句 —— 引擎判出什么就说什么。
  //   守的是「毛利为正的亏损店会不会被指反方向」（老文案的真实缺陷），
  //   并盯住 interpretation 新增判断码必须有人认领（处理 或 进 SILENT），否则新判断永远不上屏。
  ['verdict-display', 'tools/check_verdict_display.js'],
  // ð´ R815ï¼ç»æé¡µãé±æ¯æä¹ç®åºæ¥çãäºè¡ç­å¼ââ
  //   å©æ¶¦å¬å¼éæãä¸æ¬¡æ§æå¥ãè¿ä¸é¡¹ï¼èé¡µé¢æ¼äº
  //   â èæ¿ç¹å¼ãé±æ¯æä¹ç®åºæ¥çãç§çåï¼ç®åºæ¥æ¯å©æ¶¦å¡å¤
  //   ä¸ç¬æå¥é¢ãä¸ R810 å¤åå°æè´¦åæï¼åç±» bug ç¬¬äºæ¬¡ã
  ['profit-flow-closure', 'tools/check_profit_flow_closure.js'],
  // 🔴 R823：保本线三数算术闭合 —— 独立重算对拍引擎（不调引擎自己的函数，防自比自）。
  //   页面把保本点/达标线/安全垫并排摆着，没显式等号可验 ⇒ 这是唯一能发现口径漂移的办法。
  ['breakeven-closure', 'tools/check_breakeven_closure.js'],
  // 🔴 R833：云函数管理员权限读库，da.get 不注入 shop_id ⇒ 守「取到后校验归属」。
  //   跨店越权可改/删他店原料与摊销资产，是静默的数据破坏。
  ['cross-shop-ownership', 'tools/check_cross_shop_ownership.js'],
  // 🔴 R835：守「取数失败不许渲染成『你还没有数据』」—— 这一族病复发三次（R820 首页、
  //   R835 月度核算页、R835 成本卡列表），每次都是独立发现、独立修，从未立判据。
  //   老板视角：说「你没有」比说「取不到」严重得多 —— 前者他会以为数据丢了。
  ['error-state-vs-empty', 'tools/check_error_state_vs_empty.js'],
  // 🔴 R838：守「不得向系统谎报用户已同意隐私授权」—— 原来先 resolve({agree}) 再顺手问系统，
  //   真问的结果还被空吞 ⇒ 老板点了同意、接口仍不可用，且无从排查。
  ['privacy-authorize-flow', 'tools/check_privacy_authorize_flow.js'],
  // 🔴 R845：守「变更记录页三态不许互相冒充」—— 留痕页把「查不到」说成「没发生」，
  //   比别处的错误态更危险（它直接否定留痕本身的意义）。
  ['changes-page-stub', 'tools/check_changes_page_stub.js'],
  // 🔴 R880：四象限付费导出「页面造表 → 云函数序列化 → 真 xlsx 读回」跨月真跑守卫。
  //   R878 页面桩只验请求载荷，漏掉云端 sheets-only 分支未设 body ⇒ 导出必崩而门禁全绿。
  //   本套件变动月份两次、真读回 xlsx，并用变异回灌证明判据有牙。
  ['m3-dishreview-export', 'tools/check_m3_dishreview_export.js'],
  // 🔴 R881：R880 只守四象限一个 scope；其余四个 scope 的「闭环」证据是抄表头调 xlsxBase64
  //   （check_export_roundtrip D 段）或只跑 buildMonthlySheets 纯函数（check_delivery E7），
  //   都没跑 exportData.main 的 scope 分支 ⇒ 同类 P0 落在别处时门禁照样全绿。
  //   本套件真跑全部五 scope，含跨月、版本去重、免费/付费、归属 fail-closed、三格式与变异回灌。
  ['export-all-scopes', 'tools/check_export_all_scopes.js'],
  // 🔴 R883：李老师定调「统一按堂食、能分析就分析、只处理覆盖」⇒ 本轮改了导入落库与覆盖语义：
  //   4 列简化表按 pos 落库、同月异区间整段覆盖、合计行过滤、菜名匹配体检。
  //   这些都在云函数写入路径上，只验纯函数不够 ⇒ 本套件用**内存库真跑 importSalesBill.main**，
  //   逐条钉死：落 pos→进四象限 / 7天+整月不翻倍 / 9月10月并存 / 外卖不进堂食 / 菜名体检 / 变异回灌。
  ['import-takeaway-roundtrip', 'tools/check_import_takeaway_roundtrip.js'],
  // 🔴 R885：粘贴导入（AI 转标准文本→主动粘贴，绕开"文件必须进微信"）。新增前端 pasteParser
  //   + 云函数 paste_import 复用现有解析器。本套件真跑「文本→矩阵→6类校验→云函数解析」全链路，
  //   前后端口径对拍（isTotalRow），变异回灌证明判据有牙。
  ['paste-import', 'tools/check_paste_import.js'],
  // 🔴 R885b：纯函数守卫只证 pasteParser 对；页面接没接上是另一回事（读错事件字段/载荷没带 matrix/
  //   确认仍拦 fileID ⇒ 静态 grep 抓不到）。用 global.Page 桩原样 require 生产源码，真跑三个 handler。
  // 🔴 R887d：四象限减负（noteOpen 折叠/toggleNote/goFillOrder/术语注册）此前只有静态守卫
  //   与云端算法守卫，**零 handler 真跑**（折叠条 bindtap 写错、toggleNote 恒等、跳转死循环、
  //   术语漏注册 ⇒ 真机静默空白，静态守卫全照过）。用 global.Page 桩原样 require 生产源码，
  //   真跑三 handler + 双副本字节对拍 + WXML 折叠结构 + 双变异回灌。
  ['dishreview-page-r887', 'tools/check_dishreview_page_r887.js'],
  ['groupon-r893',         'tools/check_groupon_r893.js'],
  ['groupon-r893b',        'tools/check_groupon_r893b.js'],
  ['combo-subcard-r895',  'tools/check_combo_subcard_r895.js'],
  // 🔴 R896j：净料成本单位词必须随原料计量族（重量→克 / 体积→毫升 / 计数→个）。
  //   李老师实测「生抽最终单位是毫升，结果变成克」—— 改前所有文案硬写「元/克」。
  //   ⚠️ 追加在 **SUITES 末尾**：插中间会把后面所有套件的「第 N 套件」声明顶偏，C3 一次点名 15 处。
  ['unit-display',        'tools/check_unit_display.js'],
  ['material-convert-guard','tools/check_material_convert_guard.js'],
  ['material-tpl-export',  'tools/check_material_tpl_export.js'],
  ['card-stale-tag',      'tools/check_card_stale_tag.js'],
  ['material-convert-display', 'tools/check_material_convert_display.js'],
  ['convert-final',          'tools/check_convert_final.js'],
  ['qty-unit-swap',        'tools/check_qty_unit_swap.js'],
  // 🔴 R896nr（三司两轮定案）：标准配方卡导出 —— 只导当前卡、全逐项露价+区块分组、
  //   未付费物理不写付费数值（防取消隐藏白拿）、调料兜底不重复、词表同源防漂移。
  ['recipe-card-export',   'tools/check_recipe_export.js'],
  // 🔴 R896gl（三司终审 A+）：成本卡用量单位守恒，推翻 R798 数字不变。
  // 🔴 R896gg（定稿8条·两家确认）：切单位物理量守恒 + 原始留痕不变 ——
  //   穷举 32,490 组合（改前 45% 错），防第六次复发。
  // 🔴 R896bb（李老师真机反馈「这好乱」）：换算行「（= 500 斤，折 500 克）」三宗罪 ——
  //   冗余/单位写死克/entry_qty拼entry_unit；另修改单位不重算（1 千克 = 500 克）。
  // 🔴 R896v（三司会诊 R896u）：成本卡列表标出「这张卡是按旧价算的」——
  //   列表是决策界面，旧数据不标注=误导定价（巴沙鱼10→100，卡上0.15实际1.50）。
  // 🔴 R896r（三司会诊 S3）：原料导入模板导出 —— 批量改价的唯一高效通路。
  //   守免费（锁住自己数据=绑架）、换算拆三列（不许回自然语言）、示例只在说明页、ID 列在场。
  // 🔴 R896q（三司会诊 S2）：缺换算的原料不许进成本卡（实测会让菜品成本算成 0 分、
  //   毛利虚高且零报错）。按 input_type 精确分支：原料行拦、手工行放、虚拟原料放、混合行原子拒收。
  // 🔴 R896nv（李老师 2026-12-07）：辅料分摊
  //   ①「只能是人民币、不能百分比」；② 上方提示随「有没有调料行」说三种话（防重复计算）。
  //   ⚠️ 必须追加在**数组末尾**：插在中间会让后面每个套件的「第 N 套件」注释全部错位（C3 判据会判红）。
  ['aux-money-only', 'tools/check_aux_money_only.js'],
  // 🔴 R896nw（李老师查证"葱姜蒜算调料"后）：提示层必须认得出葱姜蒜辣椒，
  //   否则老板在原料行录了「葱段」，这格还提示"填这" ⇒ 他会再填一遍、算两遍。
  //   ⚠️ 同 R896nv 教训：**追加在末尾**，插中间会让后续套件「第 N 套件」注释全部错位。
  ['aux-season-name', 'tools/check_aux_season_name.js'],
  // 🔴 R896nx（李老师 5 条版式问题）：成本条位置 / 展开按钮位置 / 团购入口 / 分类可删。
  //   ⚠️ 追加末尾，插中间会让后续套件的「第 N 套件」注释错位。
  ['card-layout-order', 'tools/check_card_layout_order.js'],
  // 🔴 R896ny（李老师真机报的规格试算三连）：填入建议售价点不动 / 改毛利率不失效 / 空明细静默。
  ['spec-trial', 'tools/check_spec_trial.js'],
  // 🔴 R896nzc（李老师要求"最严苛交叉测试"）：19×19 单位全矩阵 + 极端值 +
  //   新手/专业/补价模式交叉 + 保存/导出基准量一致性。抓到并修掉两个真漏洞：
  //   负数换单位差 500 倍、极小用量被 1e-6 归一吞成 0。
  ['unit-cross-matrix', 'tools/check_unit_cross_matrix.js'],
  ['card-mode-cross', 'tools/check_card_mode_cross.js'],
  // 🔴 R896nzd（李老师 02:44「用 GitHub 上最牛的审计」）：端到端全链路——
  //   原料规格 399 组 / 混合行 / 100g / 两套餐 / 抖音2%美团6%扣点 / 变价 / M3算账 / 搜索 / 导出。
  ['full-chain-audit', 'tools/check_full_chain_audit.js'],
  // 🔴 R896nzf4（李老师 2026-12-08 拍板重构 M3 活动模块）：两个工具拆开——
  //   工具A 旧页新增「这一单实际打几折」等效主结果（券按每单金额+张数，券面降为宣传口径）；
  //   工具B 新页 stress 多档折扣并排 + 目标毛利额反推 + 负毛利拦截。
  ['promo-rebuild', 'tools/check_promo_rebuild.js'],
  // 🔴 R896nzz：外卖净收入全链路页面桩（录入→保存载荷→云端校验→利润→结果页 + 3 组变异回灌）。
  ['takeaway-net-behavior', 'tools/check_takeaway_net_behavior.js'],
  // 🔴 R913v：四象限极端边界（最严审计固化）—— 33 条。
  //   必须在**末尾**追加：插在中间会让后面所有套件「第 N 套件」序号错位（C3 一次报 14 条）。
  ['dishreview-edge', 'tools/check_dishreview_edge.js'],
  // 🔴 R913aa：四象限「全局砍菜候选池」11 条（只收占位菜 / 毛利额升序 / 样本不足标记 / 空池不显示）
  //   同样必须在末尾追加（插中间会让后面套件「第 N 套件」序号错位）。
  ['dishreview-candidates', 'tools/check_dishreview_candidates.js'],
  // 🔴 R914：`data.t` 白名单只许放字符串 + 函数型文案必须直取 TERMS（7 断言，含变异回灌）。
  //   真机血案：`TT.decRestText is not a function` 被 catch 兜成「系统异常」，
  //   且只在「有数据 + 决策动作 > 2 条」时触发 ⇒ 空态/无数据自测全绿也照样崩。
  ['dishreview-tmap', 'tools/check_dishreview_tmap.js'],
  // 🔴 R915：导入前预览守卫（25 断言 + 3 变异回灌）。
  //   钉「点导入只预览(confirm:false)、点确认才落库(confirm:true)」，两条通道口径一致。
  //   真机血案：原来一点就落库，表认不出/菜名对不上/覆盖整天数据全要等导完才看到，
  //   老板以为"系统把数据弄丢了"。云端 R883 就支持 confirm=false，前端一直没接。
  ['dishreview-preview', 'tools/check_dishreview_preview.js'],
  // 🔴 R917：菜名→卡号**索引**单源守卫（21 断言）—— dish-key-single 的同族病第二次发作：
  //   读侧 getDishReview 自 R913q 读 aliases，而导入预览 checkCardMatch 只读 name
  //   ⇒ 同一份数据两个判据（预览说「3 行没卡」，分析页却算得出来）。
  //   两侧都不报错，只有业务结果慢慢变错 —— 所以必须机器判红。
  //   ⚠️ 插在**末尾**而不是插在 dish-key-single 旁边：C3 守卫校验 17 处「第 N 套件」序号，
  //      往中间插会让 13 个文件的行内序号全部后移，得改 13 个文件（无意义的工作量）。
  ['dish-card-index', 'tools/check_dish_card_index_single_source.js'],
  // 🔴 R917：别名链路端到端探针（26 断言）—— 写侧清洗 → 落库形态 → 读侧匹配 → 预览/读侧同口径
  //   → 重名先到先得 → 别名抢主名 → 旧格式兼容（别名存数组 vs 存 JSON 串）。
  //   纯函数直调，秒级；含三处变异回灌（别名不读 / 允许覆盖 / 丢数组形态）。
  ['r917-alias-chain', 'review/evidence/probe_r917_alias_chain.js'],
  // R921（三司会诊两家要求「共用同一个判定函数」）：钉住"低毛利/样本不足/待确认"只有一份实现。
  // ⚠️ 必须登记在**末尾** —— 中间插入会让其后所有套件的「第 N 套件」序号声明全部移位（本轮实测撞到）。
  ['r921-shared-rules',    'tools/check_r921_shared_rules.js'],
  // R922（功夫提出的公式注入风险，我方实测后**部分采纳**：CSV 拦、xlsx 天然安全不加前缀）。
  ['r922-export-inject',  'tools/check_r922_export_inject.js'],
  // 🔴 R926m（三司一致方案）：实收主字段 + 费用折叠 + 售价补位 + 口径标注，10 断言 + 反恒真
  ['takeaway-r926m', 'tools/check_takeaway_r926m.js'],
  // 🔴 R926n：前端粘贴解析认紧凑8位日期（20260910），与云端 importSalesBill 同源；6 断言
  ['paste-date-compact8', 'tools/check_paste_date_compact8.js'],
  // 🔴 R926o：前后端日期归一真差异守卫（点号/8位/区间不截首日/口径/折叠），21 断言
  ['date-parity-r926o', 'tools/check_date_parity_r926o.js'],
  // R928a · R927f/R927g 终裁：诊断页「免费简诊 / 完整报告」两层守卫。
  //   免费只下发简诊（等级+分数+覆盖+最严重 1 条信号+11 项标题），完整报告字段不下发；
  //   进页面不偷扣单次额度（wantFull=false ⇒ need_generate），点「生成完整报告」才扣。
  //   A brief 白名单 / B wantFull / C main 真跑六路径 / D 前端两层接线与文案双副本。
  ['diag-tier', 'tools/check_diag_tier.js'],
  // R928c · M1 结果页锁定态派生降级守卫：真实利润 null 后，由它派生的展示（结论带/趋势/异常清单/
  //   摊销摊完后利润/利润卡解释行/分享利润）必须隐藏，绝不用 null||0 算出假「亏损 0 元」。
  ['m1-locked-derived', 'tools/check_m1_locked_derived.js'],
  // R928d · 单次诊断额度按店一致性守卫：xpayNotify 发放 / diagnosisEntitlement 读取消费 /
  //   adminRefundMark 退款回收 三处同集合同主键 shop_id；退款区分未用额度（扣1）与已用（记 used）。
  ['credit-shop-refund', 'tools/check_credit_shop_refund.js'],
  // R928f · B 号环境路由守卫（R928e 三司终裁）：AppID+envVersion 自动路由（A→dev；B trial→btest→
  //   占位符时临时回落 prod；B release→prod）；deploy.js btest 目标 + ENV_ID≡ENV_MAP.btest 防串库。
  ['env-routing', 'tools/check_env_routing.js'],
  // R928g · 报告存档/永久可看/退款收回守卫：报告快照+order_no+used_order_nos；24h 后仍可回看；
  //   退款按单 revoked=true 收回访问；未用退款扣回并移除来源订单号。
  ['report-archive', 'tools/check_report_archive.js'],
  //   R939（2026-12-19）：付费边界/标签/文案 ↔ 服务端真实判定一致性 + xpayNotify 有效期回归（第 365 套件）
  ['pay-boundary-consistency', 'tools/check_pay_boundary_consistency.js'],
  // R961 审计补：applyRefund 幂等/限流自测挂到末尾，避免改变既有套件序号（check_suite_count_claims C3）
  ['applyRefund-selftest', 'cloudfunctions/applyRefund/selftest.js'],
  //   cost-clerk = R912 成本录入员行为级守卫（owner-only 默认拒绝 + m3_edit 白名单 + 首页分流 + 成员三件套）
  ['cost-clerk', 'tools/check_cost_clerk.js'],
  // demo-page = A 方案示范店只读样例守卫（零云函数/零写库 + 数字锚定 seed_data S1/S3/S4 + 双入口 + 示例声明）
  ['demo-page', 'tools/check_demo_page.js'],
  // welcome-card = R978 首次进入欢迎卡（立场层）：文案单源/双副本 + 零索权 + 本机一次 + 行为桩真跑 + 反恒真
  ['welcome-card', 'tools/check_welcome_card.js'],
  // material-usage = R1017 三司终裁：阶段标准理论消耗的原料级展开（全桶守恒/虚拟快照节点/套餐锁版本/独立防环）
  ['material-usage', 'tools/check_material_usage.js'],
];

// 🔒 R59 守卫（自校验）：头部注释「// 串联：N 个套件」必须 ≡ SUITES.length。
// 背景：R21 与 R59 两次都是「增删了套件、忘改注释」⇒ 注释成了不可信的第二个事实源。
// 这里把注释变成被机器校验的对象，从此不再依赖人工记性（同 R50「单源派生」思路）。
(function guardSuiteCount() {
  const src = fs.readFileSync(__filename, 'utf8');
  const m = /^\/\/ 串联：(\d+)\s*个套件/m.exec(src);
  if (!m) {
    process.stdout.write('\n❌ [suite-count] 头部注释缺少「// 串联：N 个套件」一句或格式已变，R59 守卫无法工作\n');
    process.exit(1);
  }
  if (Number(m[1]) !== SUITES.length) {
    process.stdout.write(`\n❌ [suite-count] 头部注释写 ${m[1]} 个套件，实际 SUITES = ${SUITES.length} 个`
      + '（R21/R59：增删套件必须同步该注释）\n');
    process.exit(1);
  }
  process.stdout.write(`\n✅ [suite-count] 头部注释 ≡ SUITES.length = ${SUITES.length}（R59 守卫）\n`);
})();

// 🔒 R92 守卫（自校验）：SUITES 里登记的**每个套件文件都必须已纳入 git 索引**（`git ls-files` 命中）。
// 背景（R92，复审方发现）：AD 缺口 G1~G8 在工作树里全修好了、`verify_all` 也跑出「62/62」，
//   但**代码一个都没提交** ⇒ ① 远端那份是 61 套件且没有 AD 守卫，② 更糟的是它**不会红**：
//   R59 的 guardSuiteCount 比的是「同一份文件内注释数 ≡ SUITES 长度」，未提交时照样 62 ≡ 62。
//   这是 R67 的镜像：那次是「接线了没文件」，这次是「登记了没提交」。
// ⇒ 判据必须是**仓库事实**（git 索引），不能是文件系统事实（存在即算）。
// fail-closed：git 不可用 / 不在仓库内 ⇒ 直接判红（宁可挡住，不放过"证据与被证物分离"）。
(function guardSuiteTracked() {
  let tracked;
  try {
    tracked = new Set(
      execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
        .split('\n').map((s) => s.trim()).filter(Boolean)
    );
  } catch (e) {
    process.stdout.write('\n❌ [suite-tracked] `git ls-files` 执行失败（不在 git 仓库 / git 不可用）'
      + ' —— 无法确认套件文件是否已入库，按 fail-closed 判红。\n');
    process.exit(1);
  }
  const missing = SUITES
    .map((s) => s[1])
    .filter((rel) => rel && !tracked.has(rel.replace(/\\/g, '/')));
  if (missing.length) {
    process.stdout.write(`\n❌ [suite-tracked] 以下 ${missing.length} 个已登记套件**未纳入 git 索引**（R92：登记了没提交 ⇒ `
      + '远端复现不出这些成绩，且 R59 不会红）：\n');
    missing.forEach((rel) => process.stdout.write('   ' + rel + '\n'));
    process.stdout.write('   处置：先 `git add` 并提交这些文件，再跑本校验器。\n');
    process.exit(1);
  }
  process.stdout.write(`✅ [suite-tracked] ${SUITES.length} 个套件文件全部已入库（R92 守卫）\n`);
})();

// 🔒 R66 主体（运行期）：对**每个套件的 stdout** 做「段标题下零断言」审计。
// 背景（R65）：adminExport/selftest.js 曾因「两个顶层 IIFE + 抢先 process.exit」把 R49 段十余条断言腰斩，
//   而该套件 **exit 0、总览全绿** ⇒ 光看退出码/总览**发现不了「断言静默不跑」**。
// 规则：段标题下 ✅ == 0 → 该套件判红并点名标题。
//   ⚠️ 必须豁免「末段汇总行」：每个自测末尾都有 `===== xxx 自测结果：N 通过 / 0 失败 =====`，
//      它本身就是段标题形态、其下天然无 ✅。**按字面规则直接实现会误报 44/52**（本仓实测）。
//   ⚠️ 同理不可写成「任何标题下都必须有 ✅」。豁免条件收紧为：**末段** 且标题含 `N 通过 / M 失败`。
//   兜底：整个套件 ✅ == 0 → 判红（"一条断言都没跑"的终态）。
// 段标题形态仓内并存三种（实测）：`===== x =====` / `========== x ==========` / `--- x ---`（外加门禁用的 ══）。
//   ⚠️ 分隔符与标题之间的空格**可有可无**（仓内两种写法并存：`===== CSV 转义 =====` 与
//      `===== §2.9 角色控权（…）=====`）。首版要求必须有空格 ⇒ 紧贴写法的段**整段识别不到**，
//      故障段恰好落在这一类里 ⇒ 变异回灌仍报绿（实测）。别把 `[ \t]*` 改回 `[ \t]+`。
// 🔒 约定（R66 配套，**已成文**）：套件断言一律以 **✅** 标记。本判据与该符号绑定 ——
//      改用其它符号会被判成「零断言段」= **假红**（方向保守：宁可红，不可漏跑）；
//      写新套件/新段时请沿用 ✅，否则须同时改这里。
const SECTION_HEAD = /^(={3,}|-{3,}|─{3,}|═{3,})[ \t]*(.*?)[ \t]*(={3,}|-{3,}|─{3,}|═{3,})[ \t]*$/;
const SUMMARY_TAIL = /通过\s*\/\s*\d+\s*失败/;
// 🔒 R69（运行期，可选补强）：套件输出必须「走完收尾」—— 末尾 3 个非空行须含 `N 通过`。
//   背景：末块内提前 `process.exit` 时输出被**腰斩在汇总行之前**；若被截断的区间恰好每段都留下过断言，
//   R66 的「段内 ✅==0」就抓不到 ⇒ 需要"收尾行"这个**独立**信号（与 R66 互补）。
//   ⚠️ 实测（2026-09-17，逐套件直采各自 stdout）：**6 个套件不以 `N 通过` 收尾** —— 4 个守卫类各以
//   `✅ …校验通过` 收尾、batch1 用 `✅ 12/12 锚点…全数通过`、门禁 A–L 的 `✅ 全部断言通过` 打在**第 17 行**
//   （明细之前，不在末尾）。⇒ **字面实现会误报 6 个**。
//   处理 = 显式豁免清单 `NO_SUMMARY_TAIL`（逐个写理由），并让**新增套件若既无汇总行又不在清单内 → 判红**
//   （fail-closed：不许"静默不合规"，要么补一条 `N 通过 / M 失败` 收尾行、要么在此显式登记）。
const TAIL_SUMMARY = /\d+\s*通过/;
// ⚠️ 本清单**按路径**登记：移动/改名套件时，若它在此清单内**必须同步改这里的路径**，
//   否则豁免静默失效、该套件转红（方向保守 = 响亮失败而非漏检，但会白折腾一轮）。
//   前例：R55 把 `utils/selftest_batch7.js` 移到了 `tools/`。
//   （复审方 round30 §2 观察；不建议改成按 basename 匹配——那会放松判据。）
const NO_SUMMARY_TAIL = new Set([
  'specs/dev-specs/prototype/check_error_codes.js', // 门禁 A–L：`✅ 全部断言通过` 在第 17 行，其后才是 A–L 逐组明细
  'cloudfunctions/calcMonthlyProfit/selftest.js',   // 收尾 = `✅ 12/12 锚点 + … 全数通过`（写作 12/12，非 "N 通过"）
  'tools/check_requires.js',                        // 收尾 = `✅ 相对 require 全部可解析（扫描 603 个…）`
  'tools/check_pages.js',                           // 收尾 = `✅ 页面声明校验通过（…）`
  'tools/check_compliance.js',                      // 收尾 = `✅ 合规校验通过（…）`
  'tools/check_admincore.js',                       // 收尾 = `✅ 单源派生校验通过：11 份…`
]);
const isDelimOnly = (s) => s === '' || /^[=\-─═]+$/.test(s);
function auditAssertions(out, rel) {
  const text = String(out);
  const secs = [];
  let cur = null;
  for (const ln of text.split(/\r?\n/)) {
    const h = SECTION_HEAD.exec(ln);
    if (h && !isDelimOnly(h[2].trim())) {
      if (cur) secs.push(cur);
      cur = { title: h[2].trim(), marks: (ln.match(/✅/g) || []).length }; // 标题行自身的 ✅ 计入本段
    } else if (cur) { cur.marks += (ln.match(/✅/g) || []).length; }
  }
  if (cur) secs.push(cur);
  const total = (text.match(/✅/g) || []).length;
  const zero = secs.filter((s, i) => s.marks === 0
    && !(i === secs.length - 1 && SUMMARY_TAIL.test(s.title)));
  // R69：末尾 3 个非空行须含 `N 通过`；不在 NO_SUMMARY_TAIL 里又不满足 ⇒ 判"未走完收尾"
  // R70（复审方 round30 提出）：「末尾 3 行」窗口过宽 —— 若某套件**中途**打印过形如 `N 通过` 的行，
  //   且提前退出落在该行之后 3 行以内，窗口仍能命中 ⇒ R69 放行。本仓确有这种中途行：
  //   adminExport 的 `==== adminExport R49 子测：30 通过 / 0 失败 ====` 出现在最终汇总行**之前**。
  //   ⇒ 收紧为「**忽略纯分隔线后的最后 1 行**」，窗口 3 → 1。
  //   零豁免成本（复审方逐套件实测，本侧复核）：剔除纯分隔线后取末行，不满足项恰好仍是原 6 项 ——
  //   verify_seed_data 的末行是纯分隔线 `====…====`，其 `48 通过 / 0 失败` 在上方 2 行，剔掉即自然通过。
  const isDelimRow = (s) => /^[=\-─═\s]{3,}$/.test(s);
  const tail1 = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !isDelimRow(l)).slice(-1);
  const tail = tail1.some((l) => TAIL_SUMMARY.test(l)) || NO_SUMMARY_TAIL.has(rel);
  return { total, zero, sections: secs.length, tail };
}

let failed = 0;
// 第三元素 = 传给该套件的额外 argv（目前只有核对单派生守卫需要 `--check`）。
//   为什么必须显式传：那份文件是**同一份、两种模式** —— 默认模式是"渲染并写出核对单"，
//   若不加 `--check` 就挂进来，每跑一次 verify_all 都会把核对单**覆写一遍**（还顺带
//   改掉时间戳，让"有人偷偷改过"这件事永远无法被发现）。
for (const [name, rel, extra] of SUITES) {
  const fp = path.join(ROOT, rel);
  const argStr = extra && extra.length ? ' ' + extra.join(' ') : '';
  process.stdout.write(`\n===== [${name}] ${rel}${argStr} =====\n`);
  try {
    const out = execFileSync(NODE, [fp].concat(extra || []), { cwd: ROOT, encoding: 'utf8' });
    const audit = auditAssertions(out, rel);   // 🔒 R66/R69：即使 exit 0 也要审「断言是否真跑了 / 是否走完收尾」
    process.stdout.write(out);
    if (audit.zero.length) {
      failed++;
      process.stdout.write(`  [${name}] ❌ FAIL (R66 段标题下零断言：`
        + audit.zero.map((z) => `「${z.title}」`).join('、') + ')  ← 断言疑似静默未跑\n');
    } else if (!audit.tail) {
      failed++;
      process.stdout.write(`  [${name}] ❌ FAIL (R69 输出未走完收尾：末尾 3 行无「N 通过」且不在 NO_SUMMARY_TAIL 内`
        + '  ← 疑似提前退出；要么补一条 `N 通过 / M 失败` 收尾行，要么在 NO_SUMMARY_TAIL 显式登记)\n');
    } else if (audit.total === 0) {
      failed++;
      process.stdout.write(`  [${name}] ❌ FAIL (R66 整段 0 条 ✅ 断言 —— 疑似全程未执行)\n`);
    } else {
      process.stdout.write(`  [${name}] ✅ PASS  (✅ ${audit.total} 条`
        + (audit.sections ? ` / 段 ${audit.sections}` : '') + ')\n');
    }
  } catch (e) {
    failed++;
    const why = e.code ? e.code : ('exit=' + e.status);
    process.stdout.write(`  [${name}] ❌ FAIL (${why})\n`);
    if (!e.stdout && !e.stderr) {
      process.stdout.write(`      ↳ 子进程未产出输出：${String(e.message).split('\n')[0]}\n`);
    }
    if (e.stdout) process.stdout.write(e.stdout.toString());
    if (e.stderr) process.stderr.write(e.stderr.toString());
  }
}

process.stdout.write(`\n===== 总览：${SUITES.length - failed}/${SUITES.length} 套件通过 =====\n`);
process.exit(failed === 0 ? 0 : 1);
