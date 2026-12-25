#!/usr/bin/env node
/**
 * check_money_precision.js —— 「元 → 分」十进制精度守卫（R298 · B2，round298）
 *
 * ===== 为什么立这条 =====
 * 全仓铁律（core/01 架构总览 §1）：「金额 = 整数分，禁 JS Number 原生浮点运算」。
 * 而「元 → 分」是**唯一必须做一次浮点乘法**的边界（× 100），也就是精度最容易丢的地方。
 * 裸写 `Math.round(<元> * 100)` 在 IEEE754 下的真实后果（实测）：
 *   · 三位小数全域 18 万点，裸写错 **1147 点**（0.145→14 / 0.285→28 / 1.005→100 真值 101 …）
 *   · 成本引擎路径 qty×(净料万分之元) 600 万组合错 **3528 处**
 *   · 方向**恒为偏小**（少算成本/少算收入），且**零报错** —— 典型「静默错账」。
 *   · ⚠️ 免责面：**两位小数（老板日常输入形态）穷举 100 万点原本就 0 错** ⇒ 本判据不是
 *     "整个金额体系都错了"，而是"**非两位小数的边界输入会静默少 1 分**"。
 * 根因：`yuan * 100` 的二进制结果可能**略小于**十进制真值（如 1.005*100 = 100.49999999999999），
 *       `Math.round` 于是向下取整。修法：先 `toFixed(10)` 消掉 1e-13 量级浮点噪声（不动真实半步）。
 *
 * ===== 判据为什么要从「白名单」升级成「登记清单」（R298-B2 补漏，实测教训）=====
 * 初版判据 = 「标识符命中 /yuan|price|amount|money/i 才算」+ 正则要求标识符**紧邻** `* 100`。
 * 实测**观测覆盖率只有 22.1%**（可见 17 处 / 面内真值 77→78 处）：
 *   · 形态漏：`(...) * 100`（括号形态）连正则都不匹配 ⇒ 13 处真·元→分从未被看见；
 *   · 命名漏：`net` / `n` / `c.sum` / `matchedRevenue` … 不在白名单 ⇒ 6 处从未被看见；
 *   · 字面量漏：`448 * 100` 既非标识符也非括号 ⇒ 第 78 处（本补漏脚本对账才暴露）。
 *   ⇒ **判据的实际覆盖面由"命名习惯 / 书写形态"决定，不由语义决定** —— 与 D1「术语值当机器键」、
 *     B2「单源零消费者」**同型**：规范写了，但判据能被实现方式静默绕过。
 * 正解 ⇒ **登记清单（fail-closed）**：扫描面扩到**全部 `* 100`**（三形态桶），**废弃白名单**，
 *   每一处都必须在 REGISTRY 里**具名登记 kind + 语义理由**；未登记 / 登记失效 / 计数不符 ⇒ **一律判红**。
 *   这样"新增一处裸换算"必然转红，命名习惯再也无法让判据静默失效。
 *
 * ===== 判据（S / A / B / C / D 五组）=====
 *   S 扫描面：实现文件在面内 · 单源导出非退化 · 前端可解析 · 文件数/命中数下界 · **三形态桶穷尽**
 *   A 行为：两位小数穷举零漂移 · 三位小数半步十进制正确 · 分↔元往返恒等 · 边界值
 *   B 双副本等价：前端 ≡ 云端（合法域）+ 非法域差异必须存在（fail-soft / fail-closed）
 *   C 登记清单（fail-closed）：未登记⇒红 · 登记失效⇒红 · 总数守恒 · money 类必须安全形态 ·
 *                            防退化下界 · note 不许空话 · kind 只准四值 · 单源/三副本同源
 *   D 自证：喂旧实现判不安全 · 喂新实现判安全 · 反向护栏（分→万分不得判 money）·
 *          **对账函数本身做变异**（漏登记/多登记/计数错必须分辨）+ 断言数下界
 *
 * ⚠️ 判据纪律：判**行为与形态**，不判单一字面 —— 三份成本引擎副本允许排版不同（见 R131 parity）。
 * 运行：node tools/check_money_precision.js          # 校验（exit 0/1）
 *       node tools/check_money_precision.js --list   # 列全部命中点 live 行号（维护用）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CF = path.join(ROOT, 'cloudfunctions');
const SRC_MONEY = path.join(CF, 'common', 'money.js');
const SRC_API = path.join(ROOT, 'utils', 'api.js');

// 扫描面：剔派生副本（cx_* 由 sync_common 从 common/ 派生，判单源只看源）、证据、探针、规格原型
//   `_m3`（R414 补）：`.gitignore` 第 39 行登记的**工作区临时脚本/截图堆**，git 零跟踪（`git ls-files _m3` 空）。
//   它之前被漏扫进来 ⇒ 别人在 `_m3/` 里写的探针/暂存件（未上线的预研）会把本守卫判红，
//   红因与生产金额换算无关（R414 实测：`_r415_probe/probe.js` + `_r415_stage/utils_amountInput.js` 两处 `* 100`）。
//   排除它**不放宽判据**：生产面只要真写出未登记的 `* 100`，下面 MIN_FILES/MIN_HITS 与 C-① 照旧判红。
const SKIP_DIRS = ['node_modules', 'miniprogram_npm', '.git', '.workbuddy', '_probe_tmp', '_m3',
  'prototype', 'review', 'specs', 'tools'];

const MIN_FILES = 200;        // 实测 314 —— 取保守下沿
const MIN_HITS = 70;          // 全部 `* 100` 实测 78 —— 取保守下沿
const MIN_MONEY = 34;         // kind=money 实测 37 —— 取保守下沿（防"批量改标成 ratio"绕过）
const MIN_ASSERT = 30;        // 断言数下界（实测值的保守下沿）

// ============================================================================
// 登记清单（**人工面，逐条写语义理由**）
//   kind 只准四值：
//     money      = 元 ⇄ 分 的金额换算（元→整数分、元→2 位小数）⇒ **必须十进制安全形态**
//     ratio      = 比率/百分数/计数等**非金额**数值的缩放或归一 ⇒ 登记即可
//     scaled_int = **整数分** → 更大整数单位（×100 精确，浮点无损）⇒ 登记即可
//     token      = 非数值用途（造唯一串等）⇒ 登记即可
//   键 = `<形态>|<归一化匹配文本>|#<同键序号>`；形态 ∈ IDENT / PAREN / LITERAL。
//   🔴 键**不含行号**（行号随无关编辑漂移）；增删一处命中会移位后续 #N ⇒ 判红要求重登记（这是有意的）。
//   🔴 登记失效（键在面内已不存在）也让判红 —— 与 `check_idempotency.js::EXEMPT_KEY` 同款机制。
// ============================================================================
const REGISTRY = {
  // ===== R970 模拟示范店：本地交互沙盒 + 四份生产引擎逐字镜像（逐条登记，不放宽扫描面）=====
  'utils/demo/engine_bom.js': {
    'IDENT|yuan * 100|#1': ['money', '生产 calcBom 镜像：行净料成本（元）→ 整数分'],
    'IDENT|detailSumYuan * 100|#1': ['money', '生产 calcBom 镜像：明细高精度合计（元）→ 整数分'],
    'IDENT|rawTotalYuan * 100|#1': ['money', '生产 calcBom 镜像：原辅料合计（元）→ 整数分'],
  },
  'utils/demo/engine_monthly.js': {
    'PAREN|) * 100|#1': ['ratio', '生产 calcMonthlyProfit 镜像：毛利率（分÷分）→ 百分数'],
    'PAREN|) * 100|#2': ['ratio', '生产 calcMonthlyProfit 镜像：rounded2 百分数保留 2 位小数'],
  },
  'utils/demo/combo_derive.js': {
    'PAREN|) * 100|#1': ['scaled_int', '生产 comboDerive 镜像：fenToWan() 整数分 ×100 → 万分之元，精确'],
    'PAREN|) * 100|#2': ['ratio', '生产 comboDerive 镜像：otherSharePct 保留 2 位小数'],
  },
  'utils/demo/engine_sandbox.js': {
    'IDENT|n * 100|#1': ['ratio', '生产 calcSandbox 镜像：round2 反推派生量保留 2 位小数'],
  },
  // R972 示范店本地后端：元→分（toFixed(10) 十进制安全）+ 套餐子卡成本 分→万分之一元（整数标度换算）。
  'utils/demo/api.js': {
    'IDENT|n * 100|#1': ['money', 'fenOfYuan：元→整数分（toFixed(10) 消浮点噪声，同 yuanToFen 口径）'],
    'PAREN|) * 100|#1': ['scaled_int', 'comboOut：子卡单份成本（分）×100 → 万分之一元整数快照（calcBom net_unit_cost 同尺度）'],
    'PAREN|) * 100|#2': ['ratio', 'getLedger 行业对照：营销费占营收比 分÷分 → 百分数（与云端 getLedger 同口径）'],
  },
  // R885 粘贴导入：元 → 整数分（入库单位），与云端 yuanToFen 同口径；Math.round 十进制安全。
  'utils/pasteParser.js': {
    'IDENT|amount * 100|#1': ['money', 'validateRows：清洗后的销售额（元）→ 整数分，Math.round 消浮点噪声'],
  },
  // R615 营收日报表解析：两处 `* 100` 都收在单源函数里（原本四处各写一遍
  //   Math.round(x*100)/100，既重复、又因 `a[b] * 100` 落不进三形态桶而漏登记）。
  //   两处都是**元 ⇄ 分**的金额换算 ⇒ money（必须十进制安全形态，且都是 Math.round 形态）。
  // R616：解析器已 git mv 到云函数目录（不进 common/不分发副本、不进小程序包），登记路径同步
  'cloudfunctions/importSalesBill/revenueDailyParse.js': {
    'IDENT|yuan * 100|#1': ['money', 'fen()：元 → 整数分（入库单位）'],
    'IDENT|v * 100|#1': ['money', 'round2()：元 → 保留 2 位小数（四舍五入，单源）'],
    // 差额桥的百分比：差额 ÷ 现金流入 → 百分数（分子分母同为「元」，比值不是金额）
    'IDENT|cashInflowYuan * 100|#1': ['ratio', '差额百分比：差额 ÷ 现金流入 → 百分数（供页面展示两套口径差多少）'],
  },
  // R644 金额化（会审 R637）：这里的 `* 100` 不是元→分换算，而是**把比值转成百分数**。
  //   分子分母同为「分」⇒ 比值无量纲 ⇒ 乘 100 只是小数点搬家，与金额精度无关（kind=ratio）。
  //   ⚠️ 别把它当 money 类去"修成" yuanToFen —— 那会把 21.1% 算成 0.211 分，语义完全不同。
  // R757 活动测算（utils/promoCalc.js，2026-11-25）：两处 * 100 都是**比值 → 百分数**，
  //   分子分母同为百分数或同为无量纲比 ⇒ 乘 100 只是小数点搬家，与金额精度无关（kind=ratio）。
  //   ⚠️ 不要当 money 类去「修」成 yuanToFen —— 那会把 20% 折扣率算成 0.2 分，语义完全不同。
  // R764 补 4 处（每满/封顶 + 赠品成本 + 效果评估）：全部仍是比值→百分数，kind=ratio 不变。
  'utils/promoCalc.js': {
    'IDENT|base * 100|#1': ['ratio', '赠品每百元让利：赠品成本 ÷ 客单价 × 100（元/百元，无量纲比率）'],
    'PAREN|) * 100|#1': ['ratio', '统一对比口径：折扣率百分数 (1 − 折扣系数) × 100（无量纲，仅展示）'],
    'PAREN|) * 100|#2': ['ratio', '赠品模型客流增幅：(流水倍数 − 1) × 100（无量纲）'],
    'PAREN|) * 100|#3': ['ratio', '赠品宣传口径折扣率：(1 − 客单÷(客单+标价)) × 100（无量纲）'],
    'PAREN|) * 100|#4': ['ratio', '折扣率百分数**精确值**：(1 − 折扣系数) × 100（参与算账，不先取整）'],
    'PAREN|) * 100|#5': ['ratio', '客流增幅百分数：(现毛利率 ÷ (现毛利率 − 折扣率) − 1) × 100（无量纲）'],
    // R896nzf4：券等效折扣的折扣率百分数（1 − 等效系数）× 100，纯比值→百分数，仅展示。
    'PAREN|) * 100|#6': ['ratio', '券等效折扣率百分数：(1 − 等效折扣系数) × 100（无量纲，宣传口径）'],
  },
  'utils/moneyHint.js': {
    'PAREN|) * 100|#1': ['ratio', '毛利率百分数：单份毛利（分）÷ 售价（分）→ 百分数（无量纲，仅展示）'],
  },
  // 🔴 R896nzj：A 页零数据通用结论「通用保本毛利率 = 折扣率」——
  //   (1 − 折扣系数) × 100 是比值→百分数（无量纲），不是元→分换算，kind=ratio。
  'subpkg/tools/promo/index.js': {
    'PAREN|) * 100|#1': ['ratio', '通用保本毛利率百分数：(1 − 折扣系数) × 100（无量纲，仅展示）'],
  },
  // 🔴 R896nzm：A→B 带参时把折扣系数转成「折数」预填自定义框（0.85 → 8.5），比值换算，非金额。
  // 🔴 R896nzp：表格「营业额多卖 / 单量多卖」两列的涨幅百分比 —— (新-旧)/旧×100，无量纲。
  'subpkg/tools/promo/stress.js': {
    'IDENT|zhe * 100|#1': ['ratio', '折扣系数→折数：0.85 × 100 / 10 = 8.5 折（无量纲，仅预填）'],
    // 🔴 R896nzq：老板改自定义折扣框（填 6.5）时同步选中值 —— 折数→折扣系数，无量纲
    'IDENT|z * 100|#1': ['ratio', '折数→折扣系数：6.5 × 100 / 1000 = 0.65（无量纲）'],
    'IDENT|rev * 100|#1': ['ratio', '营业额涨幅百分数：(要卖-现在)/现在×100（无量纲）'],
    'IDENT|baseOrders * 100|#1': ['ratio', '单量涨幅百分数：(新单量-现在单量)/现在单量×100（无量纲）'],
    'IDENT|rev * 100|#2': ['ratio', '自定义档营业额涨幅百分数（同上，另一处调用）'],
    'IDENT|baseOrders * 100|#2': ['ratio', '自定义档单量涨幅百分数（同上，另一处调用）'],
  },
  // R615 M3 决策台 S：涨价影响面的「每卖 100 份毛利少」= 单份成本差（整数分）× 100 份。
  //   是「整数分 × 份数」，不是元→分换算、也不是比率 ⇒ scaled_int（×100 精确、浮点无损）。
  'subpkg/tools/metrics/impact.js': {
    'PAREN|) * 100|#1': ['scaled_int', '每卖 100 份的毛利减少额：单份成本差（整数分）× 100 份 → 整数分，精确无损'],
  },
  // R612：诊断装配层 —— 营销费占营收比（分母分子同为「分」，比值无量纲），仅用于指标对照，
  //   不是元→分换算。与 getLedger 里同一处算法同语义（那里已有同名登记）。
  'cloudfunctions/getDiagnosis/assemble.js': {
    'PAREN|) * 100|#1': ['ratio', '营销费占营收比（分÷分）→ 百分数，供 indicatorRef 对照，非金额换算'],
    // R614：营业额同比 = (本月 − 去年同月) ÷ 去年同月 → 百分数（分子分母同为「分」，不是元→分换算）
    'PAREN|) * 100|#2': ['ratio', '营业额同比 → 百分数（供引擎 traffic 项判级）'],
  },
  // R972 示范店：utils/demo/diag/* 为 cloudfunctions/getDiagnosis 纯函数的逐字节镜像
  //   （同源由 check_demo_page E3-② 守），比率换算语义与云端登记逐项一致、均非元→分换算。
  'utils/demo/diag/assemble.js': {
    'PAREN|) * 100|#1': ['ratio', '镜像 assemble：营销费占营收比（分÷分）→ 百分数，供 indicatorRef 对照'],
    'PAREN|) * 100|#2': ['ratio', '镜像 assemble：营业额同比 → 百分数（供引擎 traffic 项判级）'],
  },
  'utils/demo/diag/actions.js': {
    'PAREN|) * 100|#1': ['ratio', '镜像 actions：处方句失血率 月均净亏损÷月营业额 → 百分数（仅展示填空）'],
  },
  // R615 处方层：处方句里展示用的失血率，与引擎 loss 项 / R2 / 等级封顶同式。
  //   分子分母同为「分」，是比率不是元→分换算；只做字符串填空，不参与任何判定。
  'cloudfunctions/getDiagnosis/actions.js': {
    'PAREN|) * 100|#1': ['ratio', '处方句里的失血率：月均净亏损 ÷ 月营业额 → 百分数（仅展示填空）'],
  },
  // R414（队列 #25）：金额输入可读性判定 —— 这里的 ×100 是**元→整数分**（与 yuanToFen 同语义），
  //   但**不入引擎**，只用来回答「这个框里填的数读得成金额吗」。不登记会被 C-① 判红。
  'utils/amountInput.js': {
    'IDENT|v * 100|#1': ['money', '金额输入可读性：元→整数分（仅判定用，不入引擎）'],
  },
  'utils/promoImpact.js': {
    'IDENT|a * 100|#1': ['ratio', '活动成本率（小数）→ 百分数回显（R370），非金额换算'],
    // R330：这四处是「比值 → 百分数」（展示用），不是元→分；仍逐条登记，防有人往这里塞金额换算。
    'IDENT|ga * 100|#1': ['ratio', '活动期毛利率（小数）→ 百分数，仅展示，非金额换算'],
    'PAREN|) * 100|#1': ['ratio', '毛利率掉了几个点（G0 − GA）→ 百分点，仅展示'],
    'PAREN|) * 100|#2': ['ratio', '活动期保本涨幅（倍数 − 1）→ 百分数，仅展示'],
    'PAREN|) * 100|#3': ['ratio', '打平所需客流（倍数 − 1）→ 百分数，仅展示'],
  },
  'utils/anomalyRules.js': {
    // R396（队列 #13）：两处都是「本月 ÷ 自店历史中位数 − 1 → 百分数」，分母分子同为**分**，
    //   比值无量纲 ⇒ 与元→分换算无关（也不对外给金额差）。
    'PAREN|) * 100|#1': ['ratio', '突增项偏离幅度（本月 ÷ 历史中位数 − 1）→ 百分数，仅方向/幅度'],
    'PAREN|) * 100|#2': ['ratio', '突降项偏离幅度（本月 ÷ 历史中位数 − 1）→ 百分数，仅方向/幅度'],
  },
  'cloudfunctions/calcBom/selftest.js': {
    'LITERAL|448 * 100|#1': ['scaled_int', '虚拟红油底料：448（整数分）×100 → 万分之元；整数乘精确，非元→分'],
    'PAREN|) * 100|#1': ['money', 'R38 变异回验的「逐行 round」错式（lineNetCostYuan 返回元 → 分）'],
  },
  'cloudfunctions/calcBom/service.js': {
    'IDENT|yuan * 100|#1': ['money', '成本引擎：行净料成本（元）→ 整数分'],
    'IDENT|detailSumYuan * 100|#1': ['money', '成本引擎：明细高精度合计（元）→ 整数分，禁止逐行 round'],
    'IDENT|rawTotalYuan * 100|#1': ['money', '成本引擎：原辅料合计（元）→ 整数分（落库值）'],
  },
  'cloudfunctions/calcBom/validate.js': {
    'IDENT|src.auxYuan * 100|#1': ['money', '入参宽松通道：辅料（元）→ 分，与 aux_fen 二选一'],
    'IDENT|src.priceYuan * 100|#1': ['money', '入参宽松通道：售价（元）→ 分，与 price_fen 二选一'],
  },
  'cloudfunctions/calcMonthlyProfit/service.js': {
    'PAREN|) * 100|#1': ['ratio', '毛利率：毛利（分）÷ 收入（分）→ 百分数，分子分母同单位'],
    'PAREN|) * 100|#2': ['ratio', 'rounded2()：百分数保留 2 位小数；⚠️ `+Number.EPSILON` 容差已退化（见下）'],
  },
  'cloudfunctions/calcSandbox/service.js': {
    'IDENT|n * 100|#1': ['ratio', 'round2()：反推派生量（月客流/日均客流/翻台）保留 2 位小数；⚠️ `+1e-9` 容差 >167773 失效'],
  },
  'cloudfunctions/common/comboDerive.js': {
    'PAREN|) * 100|#1': ['scaled_int', 'fenToWan()：整数分 ×100 → 万分之元（1 分 = 100 万分），精确'],
    // R822：otherSharePct = round((100 − Σ占比) × 100) / 100 —— 分子分母同为百分数，
    //   这里是「保留 2 位小数」的比例取整，不是元→分换算（与 #1 的 scaled_int 不同类）。
    'PAREN|) * 100|#2': ['ratio', 'otherSharePct()：辅料/损耗差额占比保留 2 位小数（防 13.329999…% 原样上屏）'],
  },
  'cloudfunctions/common/indicatorRef.js': {
    'PAREN|) * 100|#1': ['ratio', '细项占收入比：分 ÷ 分 → 百分数'],
    // 2026-11-05：M2 目标净利率 = 目标月利润（分）÷ 预计月营业额（分）→ 百分数。
    //   分子分母同为**分**，比值无量纲 ⇒ 与元→分换算无关（这里不做任何金额换算）。
    'PAREN|) * 100|#2': ['ratio', 'netMarginRefOf()：目标月利润 ÷ 预计月营业额 → 净利率%（分/分）'],
  },
  'cloudfunctions/common/money.js': {
    'IDENT|yuan * 100|#1': ['money', '**单源** yuanToFen：全仓元→分唯一权威实现'],
  },
  // A5（2026-11-05 批次 2）：诊断引擎的三处 `* 100` 全部是**比率→百分数**，不涉及元/分换算。
  //   ⚠️ 诊断引擎只吃 M1 已算好的分值与百分比，**本文件内不存在任何金额换算** ——
  //      若将来有人在这里做元→分，必须走 common/money.js::yuanToFen，不许裸乘。
  'cloudfunctions/common/diagnosisEngine.js': {
    'PAREN|) * 100|#1': ['ratio', 'pct() 通用占比：分子 ÷ 分母 → 百分数（净利率等）'],
    // R614：'客流同比'那处已随口径换源删除（营收同比改在 assemble 算），登记同步销掉
    // R615 方案③：新增 3 处失血率（月均净亏 ÷ 营业额），分子分母同为「分」，是比率不是元→分换算。
    'PAREN|) * 100|#2': ['ratio', '失血率（loss 项）：月均净亏损 ÷ 月营业额 → 百分数'],
    'PAREN|) * 100|#3': ['ratio', '失血率（R2 红线）：与 loss 项同式，红线判据不许另算一套'],
    'PAREN|) * 100|#4': ['ratio', '权重覆盖率：已用权重 ÷ 总权重 → 百分数'],
    'PAREN|) * 100|#5': ['ratio', '失血率（等级封顶）：与 loss 项/R2 同式，封顶不许另算一套'],
  },
  'cloudfunctions/exportData/index.js': {
    'PAREN|) * 100|#1': ['ratio', '导出毛利率：毛利 ÷ 收入 → 百分数'],
    'PAREN|) * 100|#2': ['ratio', '导出毛利率位归一保留 2 位；⚠️ `+Number.EPSILON` 容差已退化（见下）'],
  },
  'cloudfunctions/getDishReview/service.js': {
    'IDENT|matchedRevenue * 100|#1': ['ratio', 'A 档覆盖率：已匹配销售额 ÷ 总销售额 → 百分数'],
    'IDENT|numC * 100|#1': ['ratio', 'C 档覆盖率：已建卡道数 ÷ 总道数 → 百分数'],
    'PAREN|) * 100|#1': ['ratio', '人均毛利贡献率：(售价−成本) ÷ 售价 → 百分数（分/分）'],
    'IDENT|perCapitaCostFen * 100|#1': ['ratio', '实际人均成本率：人均成本 ÷ 人均售价 → 百分数'],
    'IDENT|BENCH.low * 100|#1': ['ratio', '成本率基准带下界：比率 → 百分数'],
    'IDENT|BENCH.mid * 100|#1': ['ratio', '成本率基准带中位：比率 → 百分数'],
    'IDENT|BENCH.high * 100|#1': ['ratio', '成本率基准带上界：比率 → 百分数'],
  },
  'cloudfunctions/getLedger/index.js': {
    'PAREN|) * 100|#1': ['ratio', '推广费占收入比：分 ÷ 分 → 百分数'],
  },
  'cloudfunctions/getLedger/service.js': {
    'PAREN|) * 100|#1': ['ratio', '毛利率：毛利 ÷ 收入 → 百分数'],
    'PAREN|) * 100|#2': ['ratio', '毛利率展示值位归一；⚠️ `+Number.EPSILON` 容差已退化（见下）'],
  },
  'cloudfunctions/importSalesBill/service.js': {
    'IDENT|net * 100|#1': ['money', '平台账单「结算金额」（元）→ 分，落库 amount_fen'],
    'PAREN|) * 100|#1': ['money', '形态 C 收入（元）→ 分，落 external_sales_daily.amount_fen'],
    'PAREN|) * 100|#2': ['money', '形态 C 销售额（元）→ 分'],
    'PAREN|) * 100|#3': ['money', '形态 C 优惠额（元）→ 分'],
    'PAREN|) * 100|#4': ['money', '美团销量表 amount_fen = 销售额（元）× 100（v1.7 C-3）'],
    'IDENT|lineYuan * 100|#1': ['money', 'R432 形态 D（京东外卖订单导出）：行小计（单价 × 数量，元）→ 分，落 amount_fen'],
  },
  // 🔴 R926z：原 result.unit_cost_fen×100 在 index 内联处已收起（全部移入 service::virtualMaterialFields），
  //   下面登记新的 2 处（份口径保留旧式；重量/体积按总成本÷总克数/毫升）与 sync 同款。
  'cloudfunctions/saveCostCard/service.js': {
    'IDENT|yuan * 100|#1': ['money', '成本引擎：行净料成本（元）→ 整数分'],
    'IDENT|detailSumYuan * 100|#1': ['money', '成本引擎：明细高精度合计（元）→ 整数分'],
    'IDENT|rawTotalYuan * 100|#1': ['money', '成本引擎：原辅料合计（元）→ 整数分（落库值）'],
    'PAREN|) * 100|#1': ['scaled_int', '虚拟原料·份口径：每份成本（分）×100 → 万分/基准单位'],
    'IDENT|totalFen * 100|#1': ['scaled_int', '虚拟原料·斤/两/克/毫升：整批总成本（分）×100 → 万分 ÷ 总克数/毫升数'],
  },
  // 🔴 R896aa：getCostCard 为算「按当前原料价应为多少」新增了成本引擎第四份扁平派生副本
  //   （逐字复制自 saveCostCard/service.js）。这 4 处 `* 100` 与那份**同源同口径**，
  //   已由 m3-engine-parity（各副本行为等价，实测不一致=0）兜底，此处按同一语义登记。
  'cloudfunctions/getCostCard/service.js': {
    'PAREN|) * 100|#1': ['ratio', 'calcCostCard：毛利率 毛利÷售价 → 百分数（与三副本同源）'],
    'IDENT|yuan * 100|#1': ['money', '成本引擎副本：行净料成本（元）→ 整数分'],
    'IDENT|detailSumYuan * 100|#1': ['money', '成本引擎副本：明细高精度合计（元）→ 整数分'],
    'IDENT|rawTotalYuan * 100|#1': ['money', '成本引擎副本：原辅料合计（元）→ 整数分'],
  },
  'cloudfunctions/saveCostCard/validate.js': {
    'IDENT|card.auxYuan * 100|#1': ['money', '入参宽松通道：辅料（元）→ 分'],
    'IDENT|card.priceYuan * 100|#1': ['money', '入参宽松通道：售价（元）→ 分'],
    'IDENT|card.activity_price_yuan * 100|#1': ['money', '入参宽松通道：活动价（元）→ 分'],
  },
  'cloudfunctions/saveLedger/service.js': {
    'PAREN|) * 100|#1': ['ratio', '毛利率：毛利 ÷ 收入 → 百分数'],
    'PAREN|) * 100|#2': ['ratio', '毛利率展示值位归一；⚠️ `+Number.EPSILON` 容差已退化（见下）'],
  },
  'cloudfunctions/savePlan/service.js': {
    'IDENT|n * 100|#1': ['ratio', 'round2()：反推派生量保留 2 位小数；⚠️ `+1e-9` 容差 >167773 失效'],
  },
  'cloudfunctions/syncCostCard/service.js': {
    'IDENT|yuan * 100|#1': ['money', '成本引擎：行净料成本（元）→ 整数分'],
    'IDENT|detailSumYuan * 100|#1': ['money', '成本引擎：明细高精度合计（元）→ 整数分'],
    'IDENT|rawTotalYuan * 100|#1': ['money', '成本引擎：原辅料合计（元）→ 整数分（落库值）'],
    'PAREN|) * 100|#1': ['scaled_int', '虚拟原料·份口径：每份成本（分）×100 → 万分/基准单位（与 saveCostCard 同源）'],
    'IDENT|totalFen * 100|#1': ['scaled_int', '虚拟原料·斤/两/克/毫升：整批总成本（分）×100 → 万分 ÷ 总克数/毫升数（与 saveCostCard 同源）'],
  },
  'subpkg/biz/card/edit.js': {
    // 🔴 R374：新增 marginTextOf 里的元→分（吸底条毛利率），插入位置在其它位点**之前**
    //   ⇒ 按序号的登记必须整体顺延（守卫 message 会直接点名差几处，别只补一条）。
    'PAREN|) * 100|#1': ['money', 'R374 吸底条：售价（元）→ 分（与后端毛利率同式，toFixed(10) 十进制安全）'],
    // 🔴 R-P1（M3 套餐毛利可读性）：comboSelfMarginOf 新增一处元→分（PAREN 形态、带 toFixed(10) 安全），
    //   插在 marginTextOf 之后 ⇒ 后续 PAREN 序号整体顺延 +1（见 R374 注释：插入位点在前必须顺延，别只补一条）。
    'PAREN|) * 100|#2': ['money', 'comboSelfMarginOf：套餐售价（元）→ 分（沿用 marginTextOf 同式，toFixed(10) 十进制安全）'],
    'PAREN|) * 100|#3': ['scaled_int', '规格行 net_unit_cost：整数分 → 万分（与成本引擎同口径）'],
    'IDENT|yuan * 100|#1': ['money', 'specPriceFen()：规格售价（元）→ 分；⚠️ 第 4 份元→分实现（收敛待判）'],
    'PAREN|) * 100|#4': ['money', '售价低于成本预警：售价（元）→ 分（老板手输）'],
  },
  'subpkg/biz/card/version.js': {
    'PAREN|) * 100|#1': ['ratio', '版本趋势柱高：值 ÷ 最大值 → 百分比高度（纯展示）'],
  },
  'pages/m3/dishreview/index.js': {
    'IDENT|rankedFen * 100|#1': ['ratio', '覆盖率（金额口径）：已匹配 ÷ 全部 → 百分数'],
    // R738：自助线食材消耗「元 → 分」（老板手输，必须整数分入库）
    // R913e：「自助线食材消耗（元）→ 分」随自助餐录入块删除，登记同步注销
  },
  'subpkg/biz/material/edit.js': {
    'PAREN|) * 100|#1': ['money', '原料采购价（元）→ 分（老板手输）'],
  },
  'subpkg/biz/month/result.js': {
    'PAREN|) * 100|#1': ['ratio', '真实占比：真值 ÷ 收入 → 百分数（分/分）'],
  },
  'subpkg/tools/sandbox/index.js': {
    // 🔴 R367：新增两处 `* 100`（目标反推），都在分母位置 ⇒ 翻台率那条从 #1 顺延成 #2。
    //   这不是"改判据求绿"：命中位点确实变了，登记必须跟着序号走，否则下一个人会误以为翻台率没了。
    // 🔴 R525：翻台率整条链已下线（`crowdOf` 不再产出 turn）⇒ 原 `#2` 那条**真实命中已消失**，
    //   登记随之删除（守卫 C-② 明令"登记必须对应一处真实命中"，留着就是失效登记）。
    'PAREN|) * 100|#1': ['ratio', '目标反推：需要的毛利率 = (F+P)/R → 百分数（R367）'],
    'IDENT|d.margin_rate_ratio * 100|#1': ['ratio', '毛利率比率 → 百分数展示（保留 1 位）'],
    'IDENT|m * 100|#1': ['ratio', '目标反推：边际率（小数）→ 百分数，还原菜品毛利率（R367）'],
  },
  'subpkg/tools/sandbox/matrix.js': {
    'IDENT|meta.rent * 100|#1': ['money', '房租（元）→ 分；🔴 原式连取整都没有 ⇒ 分非整数，违约铁律（B2 已修）'],
    'IDENT|targetMonthly * 100|#1': ['ratio', '缓冲率：(目标 − 保本) ÷ 目标 → 百分数'],
    'IDENT|bestRow.targetMonthly * 100|#1': ['ratio', '最佳档缓冲率：(目标 − 保本) ÷ 目标 → 百分数'],
  },
  'subpkg/biz/takeaway/index.js': {
    'PAREN|) * 100|#1': ['money', '外卖组装订单本地 fen()：元 → 分（打包费/单价等老板手输）'],
    'PAREN|) * 100|#2': ['money', '目标利润（元）→ 分（老板手输）'],
    // 🔴 R926m M4/M5：新增两处元→分（实收校验基数 / 外卖实付价覆盖成本卡价）
    'PAREN|) * 100|#3': ['money', 'R926m M5：外卖实付价（元）→ 分，覆盖成本卡堂食价作估算基数'],
    'PAREN|) * 100|#4': ['money', 'R926m M4：实收校验基数（元）→ 分，与菜品小计+打包费比较'],
  },
  'subpkg/biz/groupon/index.js': {
    // 🔴 R893d：新增费率软确认「0.06→6」的×100（ratio：百分数放大，非元→分），
    //   排在 fen() 之前 ⇒ 原 #1 顺延为 #2（守卫星要求「增删命中必须重登记」，防误以为翻台率没了）。
    'PAREN|) * 100|#1': ['ratio', 'R893d 费率软确认：0.06 小数 → 6 百分数（比率放大，不是元→分）'],
    'PAREN|) * 100|#2': ['money', '团购组装订单本地 fen()：元 → 分（团购价/推广费/堂食价老板手输）'],
  },
  'utils/api.js': {
    'IDENT|n * 100|#1': ['money', '**前端单源** yuanToFen：全仓前端元→分唯一权威实现'],
  },
  'utils/billParse.js': {
    'IDENT|net * 100|#1': ['money', '账单解析「结算金额」（元）→ 分；与 importSalesBill 同源重复实现'],
  },
  'utils/bizPreset.js': {
    'IDENT|n * 100|#1': ['money', 'fenOf()：元 → 分；⚠️ 第 3 份元→分实现（前端未走 api.yuanToFen，收敛待判）'],
    // 🔴 R558：水电费率 = 账单金额 ÷ 实际月营收 → 百分数（元/元，不是元→分，故 kind=ratio）
    'PAREN|) * 100|#1': ['ratio', 'energyFeeRate()：水电账单 ÷ 实际月营收 → 费率%（元/元）'],
    // 2026-11-05：netMarginRefOf() 的**前端复刻**，与云端同名函数同语义（分/分 → 百分数）。
    'PAREN|) * 100|#2': ['ratio', 'netMarginRefOf() 复刻：目标月利润 ÷ 预计月营业额 → 净利率%（分/分）'],
  },
  'utils/calc.js': {
    'PAREN|) * 100|#1': ['ratio', '利润率：利润 ÷ 收入 → 百分数'],
    'PAREN|) * 100|#2': ['ratio', '毛利率：毛利 ÷ 收入 → 百分数'],
  },
  'utils/dineChannels.js': {
    'IDENT|c.sum * 100|#1': ['money', '多渠道金额求和多行时归一到 2 位小数（元语义）'],
  },
  'utils/grouponDerive.js': {
    'PAREN|) * 100|#1': ['ratio', '团购净得率：净得 ÷ 售价 → 百分数（分/分）'],
    'PAREN|) * 100|#2': ['ratio', '团购利润率：利润 ÷ 净得 → 百分数（分/分）'],
  },
  'utils/marginAlert.selftest.js': {
    'IDENT|costFen * 100|#1': ['scaled_int', '构造成本引擎对拍夹具：整数分 ×100 → 万分之元（net_unit_cost 单位；1 分 = 100 万分），整数乘精确'],
  },
  'subpkg/biz/material/materialBatch.js': {
    'IDENT|pv * 100|#1': ['money', 'R896e 批量导原料单价（元）→ 分（抽成局部变量 pv 后同名，Excel 导入可带三位小数 ⇒ 真风险面）'],
  },
  'utils/breakeven.js': {
    'IDENT|F * 100|#1': ['ratio', 'R311 占比(%)=F x 100 / R -- 比例归一，不是元->分'],
    'IDENT|F * 100|#2': ['ratio', 'R311 分母效应(pp)=F x 100 x (1/R - 1/Rt) -- 比例，不是元->分'],
    'IDENT|F * 100|#3': ['ratio', 'R311 分子效应分子：(F x 100)/Rt -- 比例，不是元->分'],
    'IDENT|f * 100|#1': ['ratio', 'R311 健康营收需求=(f x 100)/hi -- 比例，不是元->分'],
  },
  'subpkg/biz/card/index.js': {
    'PAREN|) * 100|#1': ['ratio', 'R309 成本变动：变化百分比 = (本版-上版) x 100 / 上版 -- 不是元->分'],
  },
  // R888c：占比估算下线，utils/shareSplit.js 三条登记随之删除（文件已删）
  'utils/importSanity.js': {
    'IDENT|avgYuan * 100|#1': ['ratio', 'R303 一级校验：均价（元）归一到 2 位小数后再回报 —— **不是**元→分换算'],
  },
  // R619 营收落库：差额摘要要把「新总额 − 旧总额」归一到 2 位小数再给老板看，
  //   否则 64547.08 - 65000 这种会露出 0.3000000000000043 之类的浮点尾巴。
  'cloudfunctions/importSalesBill/revenueStore.js': {
    'PAREN|) * 100|#1': ['money', '重导差异摘要：总额差（元）归一到 2 位小数后再展示'],
  },
  // 🔴 R897：`utils/takeaway.js` 原先登记了 3 处 `* 100`
  //   （对账差额归一 / 打包费合计归一 / 到手率百分数），全部在被删的废弃函数体里
  //   —— R896nzz 外卖改净额口径后那 19 个函数已无调用方（详见该文件头注）。
  //   ⇒ 函数体删净，登记一并移除；**不是放宽**：该文件现在只剩 filledLabel（纯字符串替换，
  //     零 `* 100`），若以后有人再往里写未登记的裸换算，C-① 照样判红。
  // 2026-11-24（R752）：耗用核查。四处**全是「比值 → 百分数」**，不是元→分：
  //   本模块金额一律「分」进出（theoreticalFen / actualFen / varianceFen），
  //   全程没有元→分或分→元的乘法换算，所以不可能是 money 类。
  //   ⚠️ 逐条登记而非合并，防以后有人往这里塞金额换算（同 promoImpact 的理由）。
  // 2026-11-24 第二期（R754）：原料用量核对。两处都是「比值 → 百分数/两位小数」，不是元→分：
  //   本模块只处理**数量**（克/斤）与比例，全程不碰金额，故不可能是 money 类。
  // 2026-11-24 第三期（R755）：量价拆分。两处均为「比值 → 百分数 / 两位小数」，不是元→分：
  //   金额一律以「分」进出（amountFen），本模块不做任何元⇄分换算。
};

const KINDS = ['money', 'ratio', 'scaled_int', 'token'];

// ============================================================================
// 扫描器：全部 `* 100`，三形态桶（互斥、须穷尽）
// ============================================================================
const RE_ANY = /\*\s*100(?![\d.])/g;
const FORMS = [
  ['IDENT', /([A-Za-z_$][A-Za-z0-9_$.]*)\s*\*\s*100(?![\d.])/g],
  ['PAREN', /\)\s*\*\s*100(?![\d.])/g],
  ['LITERAL', /(\d+(?:\.\d+)?)\s*\*\s*100(?![\d.])/g],
];
// 十进制安全形态：`Math.round(Number((<乘积>).toFixed(10)))`
// 🔴 不能用"定宽窗口正则"判（R298-B2 首跑踩到）：`Number((lineNetCostYuan(a, b) * 100)...` 里
//    操作数**自身含括号**，按位置取前 24 字符会拿不到包裹前缀 ⇒ 已修好的点被误判"不安全"。
//    正解：先用规范包裹正则求出**内层区间**，再判命中是否**落在区间内**（区间包含，与书写形态无关）。
const SAFE_WRAP = /Math\.round\(\s*Number\(\s*\(([^;]{1,300}?)\)\s*\.toFixed\(\s*10\s*\)\s*\)/g;
const SAFE_HEAD = /^Math\.round\(\s*Number\(\s*\(/;

/** 求全部「规范包裹」的内层区间 [start, end) */
function safeRanges(code) {
  const out = [];
  SAFE_WRAP.lastIndex = 0;
  let m;
  while ((m = SAFE_WRAP.exec(code)) !== null) {
    const head = m[0].match(SAFE_HEAD);
    if (!head) continue;
    const s = m.index + head[0].length;
    out.push([s, s + m[1].length]);
  }
  return out;
}

let pass = 0;
let failN = 0;
const ok = (id, cond, detail) => {
  if (cond) { pass += 1; console.log('  ✅ ' + id + (detail ? '  (' + detail + ')' : '')); }
  else { failN += 1; console.log('  ❌ ' + id + (detail ? '  (' + detail + ')' : '')); }
};
const section = (t) => console.log('\n===== ' + t + ' =====');

function walkJs(dir, out) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    // R423：SKIP 名单是按「仓库根下的目录名」设计的，但分包路径里也有同名目录
    //   （`subpkg/tools`）⇒ 必须只在**根级**生效，否则整个 tools 分包被跳过
    //   （S3 实测：sandbox 移进 subpkg/tools 后，10 条登记全部误判"失效"）。
    if (e.isDirectory()) {
      if (SKIP_DIRS.indexOf(e.name) >= 0 && path.relative(ROOT, p) === e.name) continue;
      walkJs(p, out);
    }
    else if (e.name.endsWith('.js') && e.name.indexOf('cx_') !== 0) out.push(p);
  }
  return out;
}

/** 剥注释（保留行号）—— 判据只看代码，注释里的示例不得顶数 */
function stripComments(src) {
  const s = String(src);
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return noBlock.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n');
}

/**
 * 扫描一个文件的全部 `* 100` 命中点。
 * @returns {{hits:Array, anyCount:number, ranges:Array}} hits: {form,expr,pos,end,line,key,safe}
 */
function scanAll(code, rel) {
  const found = [];
  for (const [form, re] of FORMS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      found.push({ form, expr: m[0].replace(/\s+/g, ' ').trim(), pos: m.index, end: m.index + m[0].length });
    }
  }
  found.sort((a, b) => a.pos - b.pos);
  const ranges = safeRanges(code);
  const seq = {};
  for (const h of found) {
    const base = h.form + '|' + h.expr;
    seq[base] = (seq[base] || 0) + 1;
    h.key = base + '|#' + seq[base];
    h.line = code.slice(0, h.pos).split('\n').length;
    h.rel = rel;                       // 🔴 必须带上 —— 首跑漏了它，失败信息成了 `@undefined:24`
    // 十进制安全判定：命中必须**落在某个规范包裹的内层区间内**
    h.safe = ranges.some((r) => h.pos >= r[0] && h.end <= r[1]);
  }
  RE_ANY.lastIndex = 0;
  let anyCount = 0;
  while (RE_ANY.exec(code) !== null) anyCount++;
  return { hits: found, anyCount: anyCount, ranges: ranges };
}

/** 清单对账（纯函数 ⇒ 可被变异自证直接喂假数据） */
function reconcile(actualMap, expectedMap) {
  const unregistered = [];
  const stale = [];
  actualMap.forEach((v, k) => { if (!expectedMap.has(k)) unregistered.push(k + '  @' + v.rel + ':' + v.line); });
  expectedMap.forEach((v, k) => { if (!actualMap.has(k)) stale.push(k); });
  return { unregistered, stale, sizeOk: actualMap.size === expectedMap.size };
}

/** 从 cloudfunctions/common/money.js 真 require（它只依赖 ./errors，可独立加载） */
function loadCloud() {
  delete require.cache[require.resolve(SRC_MONEY)];
  return require(SRC_MONEY);
}

/** 从前端 utils/api.js 提取 yuanToFen 函数体（该文件顶层依赖 wx / getApp，不能整体 require） */
function loadFrontYuanToFen() {
  const src = fs.readFileSync(SRC_API, 'utf8');
  const m = /yuanToFen\s*\(\s*yuanInput\s*\)\s*\{([\s\S]*?)\n\s{2}\}/.exec(src);
  if (!m) return null;
  return new Function('yuanInput', m[1]);   // eslint-disable-line no-new-func
}

const cloud = loadCloud();
const front = loadFrontYuanToFen();

// ============================================================
section('S. 扫描面（fail-closed 防退化）');
ok('S-① 两份实现文件都在面内',
  fs.existsSync(SRC_MONEY) && fs.existsSync(SRC_API),
  'money.js=' + fs.existsSync(SRC_MONEY) + ' api.js=' + fs.existsSync(SRC_API));
const EXPORTS = Object.keys(cloud).sort();
ok('S-② 单源导出符号非退化（≥4 个）', EXPORTS.length >= 4, EXPORTS.join(' / '));
ok('S-③ 前端 yuanToFen 可解析（非 null）', typeof front === 'function', typeof front);

const allFiles = walkJs(ROOT, []);
ok('S-④ 扫描面文件数下界 ≥ ' + MIN_FILES, allFiles.length >= MIN_FILES, '实测 ' + allFiles.length);

const actualMap = new Map();   // key -> {rel, line, form, expr, safe}
let anyTotal = 0;
let coveredTotal = 0;
const notExhaustive = [];
for (const f of allFiles) {
  let src = '';
  try { src = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  const { hits, anyCount } = scanAll(stripComments(src), rel);
  anyTotal += anyCount;
  coveredTotal += hits.length;
  if (anyCount !== hits.length) notExhaustive.push(rel + '(any=' + anyCount + ',三桶=' + hits.length + ')');
  for (const h of hits) actualMap.set(rel + '::' + h.key, h);
}
ok('S-⑤ 全部 `* 100` 被三形态桶穷尽（IDENT+PAREN+LITERAL）',
  notExhaustive.length === 0 && anyTotal === coveredTotal,
  notExhaustive.length ? ('未穷尽：' + notExhaustive.slice(0, 5).join(' ; ')) : ('共 ' + anyTotal + ' 处，全部归类'));
ok('S-⑥ 全部 `* 100` 命中数下界 ≥ ' + MIN_HITS, actualMap.size >= MIN_HITS, '实测 ' + actualMap.size);

// ============================================================
section('A. 行为：十进制安全（真跑函数，不静态推断）');

// A-① 两位小数穷举零漂移（证"日常输入形态不受影响"）
let a1bad = 0;
const A1N = 200000;
for (let f = 0; f <= A1N; f++) {
  if (cloud.yuanToFen(f / 100) !== f) a1bad++;
}
ok('A-① 两位小数穷举 ' + A1N + ' 点零漂移（云端单源）', a1bad === 0, '偏差 ' + a1bad + ' 点');

// A-② 三位小数半步必须十进制正确
const HALF = [1.005, 8.575, 1.015, 4.015, 5.015, 0.145, 0.285, 0.565, 0.575, 2.675, 12.345, 99.995];
const halfWant = [101, 858, 102, 402, 502, 15, 29, 57, 58, 268, 1235, 10000];
let a2bad = 0;
const a2detail = [];
HALF.forEach((y, i) => {
  const got = cloud.yuanToFen(y);
  if (got !== halfWant[i]) { a2bad++; a2detail.push(y + ' 得 ' + got + ' 应 ' + halfWant[i]); }
});
ok('A-② 三位小数半步十进制正确（' + HALF.length + ' 点）', a2bad === 0, a2bad ? a2detail.join(' ; ') : '全对');

// A-③ 分 → 元 → 分 往返恒等
let a3bad = 0;
for (let f = 0; f <= 300000; f += 13) {
  if (cloud.yuanToFen(cloud.fenToYuan(f)) !== f) a3bad++;
}
ok('A-③ 分↔元往返恒等（步长 13）', a3bad === 0, '偏差 ' + a3bad + ' 点');

// A-④ 边界
const edgeOk = cloud.yuanToFen(0) === 0 && cloud.yuanToFen(1e-7) === 0
  && cloud.yuanToFen(123456789.01) === 12345678901;
ok('A-④ 边界值（0 / 1e-7 / 大额）', edgeOk,
  '0 得 ' + cloud.yuanToFen(0) + ' ; 1e-7 得 ' + cloud.yuanToFen(1e-7) + ' ; 大额 得 ' + cloud.yuanToFen(123456789.01));

// ============================================================
section('B. 双副本等价（前端 ≡ 云端，合法输入域）');
// ⚠️ 测例域必须**含三位小数半步域**：只测两位小数时两份实现天然等价 ⇒ 变异实测**不转红**
//    （技能 §10.6「变异太弱」）。
let b1bad = 0;
const b1sample = [];
for (let f = 0; f <= 500000; f++) {
  const yuan = f / 100;                 // 两位小数（日常形态）
  if (cloud.yuanToFen(yuan) !== front(yuan)) {
    b1bad++;
    if (b1sample.length < 4) b1sample.push('两位 ' + yuan);
  }
}
for (let f = 0; f <= 300000; f++) {
  const yuan = f / 1000;                // 三位小数（含半步 —— 两份实现会分歧的地方）
  if (cloud.yuanToFen(yuan) !== front(yuan)) {
    b1bad++;
    if (b1sample.length < 4) b1sample.push('三位 ' + yuan + ' 云=' + cloud.yuanToFen(yuan) + ' 端=' + front(yuan));
  }
}
ok('B-① 合法域 80 万点（两位 + 三位）两份逐点相等', b1bad === 0, b1bad ? b1sample.join(' | ') : '0 处差异');

// B-② 非法/负值域的行为差异**必须存在**（前端 fail-soft；云端只拦"非数"、不拦负数）
let frontNeg = false;
let frontStr = false;
let cloudStrThrows = false;
let negDiffers = false;
try { frontNeg = front(-1) === 0; } catch (e) { frontNeg = false; }
try { frontStr = front('') === 0; } catch (e) { frontStr = false; }
try { cloud.yuanToFen(''); } catch (e) { cloudStrThrows = true; }
try { negDiffers = front(-1) !== cloud.yuanToFen(-1); } catch (e) { negDiffers = false; }
ok('B-② 差异精确落在非法域（前端 fail-soft 返 0 / 云端非数 fail-closed 抛错）',
  frontNeg && frontStr && cloudStrThrows && negDiffers,
  '前 -1 得 0:' + frontNeg + ' 前空串得 0:' + frontStr + ' 云空串抛:' + cloudStrThrows + ' 负数两端不同:' + negDiffers);

// ============================================================
section('C. 登记清单（fail-closed）：面内每一处 `* 100` 都必须具名登记');
const expectedMap = new Map();
const kindCount = { money: 0, ratio: 0, scaled_int: 0, token: 0 };
const badKind = [];
const badNote = [];
for (const rel of Object.keys(REGISTRY)) {
  const group = REGISTRY[rel];
  for (const inner of Object.keys(group)) {
    const entry = group[inner];
    const kind = entry[0];
    const note = entry[1];
    const key = rel + '::' + inner;
    expectedMap.set(key, { kind, note, rel });
    if (KINDS.indexOf(kind) < 0) badKind.push(key + ' kind=' + kind);
    else kindCount[kind] += 1;
    if (typeof note !== 'string' || note.replace(/\s/g, '').length < 10) badNote.push(key);
  }
}

const rec = reconcile(actualMap, expectedMap);
ok('C-① 面内每一处 `* 100` 都已登记（未登记 ⇒ 红）',
  rec.unregistered.length === 0,
  rec.unregistered.length ? ('未登记 ' + rec.unregistered.length + ' 处：' + rec.unregistered.slice(0, 4).join(' | '))
    : ('已登记 ' + expectedMap.size + ' 处'));
ok('C-② 每条登记仍对应到一处真实命中（登记失效/重复 ⇒ 红）',
  rec.stale.length === 0,
  rec.stale.length ? ('失效登记 ' + rec.stale.length + ' 条：' + rec.stale.slice(0, 4).join(' | ')) : '无失效登记');
ok('C-③ 命中数与登记数守恒', rec.sizeOk,
  '命中 ' + actualMap.size + ' / 登记 ' + expectedMap.size);

const unsafeMoney = [];
actualMap.forEach((h, k) => {
  const e = expectedMap.get(k);
  if (e && e.kind === 'money' && !h.safe) unsafeMoney.push(k + '  @' + h.rel + ':' + h.line);
});
ok('C-④ kind=money 的每一处都是十进制安全形态', unsafeMoney.length === 0,
  unsafeMoney.length ? ('不安全 ' + unsafeMoney.length + ' 处：' + unsafeMoney.slice(0, 4).join(' | '))
    : ('money 类 ' + kindCount.money + ' 处全安全'));

ok('C-⑤ 防退化：money 类下界 ≥ ' + MIN_MONEY + '（防"批量改标成 ratio 绕过"）',
  kindCount.money >= MIN_MONEY, '实测 ' + kindCount.money);
// 🔴 R944：唯一 token 类登记（旧敏感度卡 client_request_id 的 marginPct*100）随敏感度卡删除 ⇒
//   token 类允许为 0；money / ratio / scaled_int 三类必须非空（防"单调一类"绕过照旧）。
ok('C-⑥ 三类 kind 必非空（token 允许 0：R944 删旧敏感度后无 token 命中）',
  ['money', 'ratio', 'scaled_int'].every((k) => kindCount[k] > 0),
  KINDS.map((k) => k + '=' + kindCount[k]).join(' / '));
ok('C-⑦ 登记 kind 只准四值（防打字错）', badKind.length === 0,
  badKind.length ? badKind.slice(0, 4).join(' | ') : '全部合法');
ok('C-⑧ 登记理由不许空话（去空白后 ≥10 字符）', badNote.length === 0,
  badNote.length ? badNote.slice(0, 4).join(' | ') : '全部有理由');

// C-⑨ 单源实现本身必须十进制安全
const moneyCode = stripComments(fs.readFileSync(SRC_MONEY, 'utf8'));
ok('C-⑨ 单源 money.js::yuanToFen 含 toFixed(10)',
  /yuanToFen[\s\S]{0,600}?toFixed\(\s*10\s*\)/.test(moneyCode), '已检');

// C-⑩ 三份成本引擎副本口径同源（都含 toFixed(10) 的元→分）
const ENGINE3 = ['calcBom', 'saveCostCard', 'syncCostCard'];
const engineHit = ENGINE3.map((f) => {
  const p = path.join(CF, f, 'service.js');
  const { hits } = scanAll(stripComments(fs.readFileSync(p, 'utf8')), f);
  const money = hits.filter((h) => h.expr.indexOf('Yuan * 100') >= 0 || h.expr.indexOf('yuan * 100') >= 0);
  return { fn: f, n: money.length, allSafe: money.length >= 3 && money.every((h) => h.safe) };
});
ok('C-⑩ 成本引擎三副本元→分同源且安全', engineHit.every((e) => e.allSafe),
  engineHit.map((e) => e.fn + ' ' + e.n + ' 处').join(' ; '));

// ============================================================
section('D. 自证：判定与对账函数有分辨力（正负样本 + 变异）');
const OLD_IMPL = 'const a = Math.round(yuan * 100);';
const NEW_IMPL = 'const a = Math.round(Number((yuan * 100).toFixed(10)));';
const sOld = scanAll(OLD_IMPL, 'x').hits;
const sNew = scanAll(NEW_IMPL, 'x').hits;
const sOldP = scanAll('const a = Math.round((net == null ? 0 : net) * 100);', 'x').hits;
const sParen = scanAll('const a = Math.round(Number(((net == null ? 0 : net) * 100).toFixed(10)));', 'x').hits;
ok('D-① 喂旧实现（标识符形态）⇒ 判定不安全', sOld.length === 1 && sOld[0].safe === false,
  '命中 ' + sOld.length + ' 处，safe=' + (sOld[0] ? sOld[0].safe : '无'));
ok('D-② 喂新实现（标识符形态）⇒ 判定安全', sNew.length === 1 && sNew[0].safe === true,
  '命中 ' + sNew.length + ' 处，safe=' + (sNew[0] ? sNew[0].safe : '无'));
ok('D-③ 括号形态：旧式判不安全 / 新式判安全（初版守卫**完全看不见**这一形态）',
  sOldP.length === 1 && sOldP[0].safe === false && sParen.length === 1 && sParen[0].safe === true,
  '旧式 ' + sOldP.length + ' 处 safe=' + (sOldP[0] ? sOldP[0].safe : '无')
  + ' / 新式 ' + sParen.length + ' 处 safe=' + (sParen[0] ? sParen[0].safe : '无'));

const sFen = scanAll('const a = Math.round(unit_cost_fen * 100);', 'x').hits;
ok('D-④ 反向护栏：非元语义（分→万分）不得被判 money —— 由登记 kind 决定义务',
  sFen.length === 1 && sFen[0].safe === false && REGISTRY['cloudfunctions/saveCostCard/service.js']['IDENT|totalFen * 100|#1'][0] === 'scaled_int',
  '命中 ' + sFen.length + ' 处，登记 kind=scaled_int ⇒ 不要求安全形态');

// D-⑤ 变异：对账函数本身必须能分辨「漏登记 / 多登记 / 计数不符」
const fakeActual = new Map([['f.js::IDENT|x * 100|#1', { rel: 'f.js', line: 1 }]]);
const fakeExpected = new Map([['f.js::IDENT|x * 100|#1', { kind: 'money', rel: 'f.js' }]]);
const mut1 = reconcile(new Map([...fakeActual, ['f.js::IDENT|y * 100|#1', { rel: 'f.js', line: 2 }]]), fakeExpected);
const mut2 = reconcile(fakeActual, new Map([...fakeExpected, ['f.js::IDENT|y * 100|#1', { kind: 'ratio', rel: 'f.js' }]]));
const mut3 = reconcile(fakeActual, fakeExpected);
ok('D-⑤ 对账分辨力：新增未登记 ⇒ 点名红', mut1.unregistered.length === 1 && mut1.stale.length === 0 && !mut1.sizeOk,
  '未登记 ' + mut1.unregistered.length + ' / 失效 ' + mut1.stale.length);
ok('D-⑥ 对账分辨力：登记失效 ⇒ 点名红', mut2.stale.length === 1 && mut2.unregistered.length === 0 && !mut2.sizeOk,
  '未登记 ' + mut2.unregistered.length + ' / 失效 ' + mut2.stale.length);
ok('D-⑦ 对账分辨力：完全一致 ⇒ 判绿（防"恒红"）', mut3.unregistered.length === 0 && mut3.stale.length === 0 && mut3.sizeOk,
  'sizeOk=' + mut3.sizeOk);
ok('D-⑧ 断言数下界 ≥ ' + MIN_ASSERT, pass + failN + 1 >= MIN_ASSERT, '实测 ' + (pass + failN + 1));

if (process.argv.indexOf('--list') >= 0) {
  section('--list：全部命中点 live 行号');
  const rows = [];
  actualMap.forEach((h, k) => {
    const e = expectedMap.get(k);
    rows.push({ rel: h.rel, line: h.line, kind: e ? e.kind : '<未登记>', safe: h.safe, expr: h.expr });
  });
  rows.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : a.line - b.line));
  rows.forEach((r) => console.log('  ' + (r.kind === 'money' && !r.safe ? '❌' : '  ') + ' ' + r.rel + ':' + r.line
    + '  [' + r.kind + '] ' + r.expr + (r.safe ? '  (safe)' : '')));
}

console.log('\n===== R298 金额精度守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
