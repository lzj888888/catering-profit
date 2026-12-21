// cloudfunctions/common/indicatorRef.js —— M2 餐饮指标参考库（分业态 × 分城市层级）· 口径单源
//
// ⚠️ 与 M1.6「经营红线阈值口径」是**两个口径**，职责不同，不得互相覆盖：
//   · M1.6 唯一声明处（specs/dev-specs/core/开发规范v1.0_ModuleM1_月度盈利核算.md）
//     = 通用**警戒线**，单一值，用于"越线预警"（房租 ≤15% / 人工 ≤20% / 毛利率 ≥55% / 损耗 ≤5%）。
//   · 本文件 = 分业态**参考带**，区间值，用于"你在行业里大概什么位置"。
//   展示时两者并列；警戒线数值**只在 M1.6 声明**，本文件 REDLINE 段是**引用副本**，
//   由守卫 tools/check_indicator_ref.js 双向校验两边数字一致（改任一侧都会判红）。
//
// ===== 口径铁律：对用户**一律用「毛利率」，不出现「食材成本率」（round111 李老师拍板）=====
//   客户是餐饮小白，"食材成本率"听不懂；"毛利率"是餐饮人日常语言。
//   ⇒ **对外一切展示面（参考带 / 你的值 / 术语 / 规范正文）全部是毛利率**，
//     本文件 BANDS 的 grossMargin 段就是**毛利率区间**（不是成本率）。
//   ⚠️ 引擎内部仍需"食材成本率"这一个**中间量**（`100 − 毛利率`，在 service.js 算
//     「综合变动成本率 = 食材成本率 + Σ 挂钩费率」用）—— 那是**数学必需**，但**不出前端**：
//     · service.js 的 `food_cost_pct` 出参保留（内部/对账用），前端页面**不再渲染它**；
//     · 前端曾有的"食材成本占售价 35%"小字已改为「每卖 100 元，毛利 X 元」。
//     改这一层时注意：删 `food_cost_pct` 会**算错保本点**（它是综合变动成本率的加数），勿删。
//
// 数据出处（勿删，后续换真实样本时要能溯源）：
//   [D1] TrueSight《连锁餐饮企业成本控制：餐饮费用占营业额比例》—— 四业态 × 六成本项区间表
//   [D2] 帆软 E 数通《餐饮店门店盈利诊断报表》—— 五大成本健康区间 + 警戒线
//   [D3] 餐赢计《餐饮连锁品牌单店盈利模型测算体系》—— 固定/可变成本分类、外卖抽佣 15%~25%
//   [D4] 用户既有交付件 deepseek空间/餐饮闭店决策模型 v1.0 —— **城市系数** + **食材/人工/房租基线**
//        （原文：一线 ×1.2、二三线 ×1.0、县城 ×0.75，用于房租警戒线；
//          参数库食材 快餐36/正餐40/火锅45/茶饮35（含损耗），人工+房租+食材=三项刚性）
//   [D5] round111 行业多源校准（毛利率口径 · 2026-09-23 查证）：
//        · 火锅 55%~68%（掌邦调味品 2026 口径 55-68 / 餐饮财税大全 60-68 / 外卖科技社 55-65）
//        · 烧烤 50%~65%（外卖科技社 50-60 / 爱企查 50-70 多数 50-60 / 中年急救包 60-70）
//        · 正餐 50%~65%（不动卷 60-65 / 餐饮财税大全 55-60 / 丝路资讯 50-65 / 爱企查 50-60）
//        · 快餐 50%~65%（餐饮财税大全 60-65 / 不动卷 55-60 / 丝路资讯 40-55 / 爱企查 50-60）
//        · 茶饮 60%~75%（不动卷 60-70 / 餐饮财税大全 65-75）
//        · 火锅人工 18%~24%（餐饮财税大全 20-24 / 外卖科技社 18-22 / [D4] 参数库 18）
//   [E1] 经验推算（无直接出处）—— 标注处须在真实样本校准后替换
//
// 契约：金额一律「分」整数；占比一律**百分数**（65 表示 65%），展示保留 1 位小数。

// ===== 一、城市层级（[D4] 房租系数为原值；labor 为 [E1] 推算）=====
// [E1] 依据：一线城市服务员税前月薪突破 7000 元 vs 全国均值 4884 元（约 1.43 倍），
//      但占比受营收基数同步抬高影响，故取保守值 1.15（下沉取 0.85），待真实样本校准。
const CITY_TIERS = [
  { key: 'tier1', coef: { rent: 1.20, labor: 1.15 } },   // 一线 / 新一线
  { key: 'tier23', coef: { rent: 1.00, labor: 1.00 } },  // 二三线（基准）
  { key: 'county', coef: { rent: 0.75, labor: 0.85 } },  // 县城 / 乡镇
];
const CITY_KEYS = CITY_TIERS.map((t) => t.key);

// ===== 二、业态（[D1] 四类；hotpot 的**显示名**是"火锅烧烤"，覆盖两类，见带值说明）=====
//   🔴 round276 增 `other`：**通用兜底业态**（4 类带的**保守并集**，纯单源派生，不引外部数据）。
//     用途：老板开的店不在 6 个预设里时，选「其他 / 通用餐饮」落到这里，按"通用经验区间"粗估，
//     而不是静默回落到某一具体业态（旧实现 `findPreset('')` 会回退 fastfood 参数包 ⇒ 指标按错业态出）。
//     带值均取自上面 4 类带的并集（lo 取各带最小、hi 取各带最大），保证：① 不漏判 ② 不误清 ③ 满足 C-⑫ 不变式。
const BIZ_KEYS = ['fastfood', 'dining', 'hotpot', 'cafe', 'other'];

// ===== 三、参考带（**毛利率口径** · **二三线基准** · 单位 %）=====
// 六项：grossMargin 菜品毛利率 / labor 人工占比 / rent 房租占比 /
//       mkt 平台推广费占比 / energy 能耗（水电气）占比 / manage 管理费用占比
//
// ⚠️ grossMargin 是**越高越好**（dir: 'gain'），其余五项**越低越好**（dir: 'cost'）。
//    这是本库唯一一个方向相反的指标 —— 展示时必须分区，不可与成本项混排判级。
//
// grossMargin 段的定法（round111）：以 [D4] 参数库基线为中心，用 [D5] 行业多源区间校准
//   · fastfood [58,68]：[D4] 64（食材36）居中；[D5] 快餐 50-65 上沿
//   · dining   [55,65]：[D4] 60（食材40）居中；[D5] 正餐 50-65 共识中段 ⇒ 与 [D1] 原带一致，未改
//   · hotpot   [52,67]：[D4] 55（食材45）在带内偏下；[D5] **火锅 55-68 与 烧烤 50-65 并集折中**
//                      ⚠️ 该业态名合并了火锅与烧烤两类，两者毛利率基准**不同**（火锅更高、烧烤更低），
//                         故带比单一业态宽（15pp）。**若将来要分列，新增 bbq 业态即可**，不要硬塞进本带。
//   · cafe     [62,72]：[D4] 65（食材35）在带内；[D5] 茶饮 60-75 中段
//   （原 [D1] 成本率带换算成毛利率后为 快餐65-75/正餐55-65/火锅60-70/茶饮70-80 ——
//     快餐、火锅、茶饮三项**偏高**，会把行业正常水平误判成"偏低"，故按 [D5] 校准下移。）
// ---- labor 段的定法（round113 · 2026-09-24）----
// 依据 [D4] 参数库「人工成本率-警戒上限」：fastfood 20% / dining 22% / hotpot 18% / cafe 18%
// 定法：**hi = 警戒线**（到达警戒即不再算"合理"）、**lo = floor(警戒 × 0.8)**（优秀线须显著优于警戒）
//   ⇒ fastfood [16,20] / dining [17,22] / hotpot [14,18] / cafe [14,18]
//
// 🔴 为什么改（原值的病）：原 dining [25,35]、cafe [20,30] 的 **lo 竟高于警戒线**（25>22 / 20>18）
//    ⇒ 人工 23% 的正餐店（[D4] 已判"警戒"）在本库被判 `good`；更硬的是 dining lo=25 还高于
//    本仓 REDLINE.labor=20 ⇒ 同一条指标会**同时** `level=good` 与 `redlineHit=true`（自相矛盾）。
//    同类隐患：fastfood [20,25] 与 hotpot [18,24] 的 lo 恰好**等于**警戒线（零余量）——
//    "优秀线 == 警戒线"在语义上不成立（若 20% 就是警戒，20% 不能叫"优秀"）⇒ 一并下移。
//    ⚠️ 病根：round111 只按 [D5] **行业常见区间**定 labor，**没与 [D4] 警戒线对表** ——
//       "行业常见区间"（宽）与"警戒线"（严）是两个不同的东西，不可混用。
// ⚠️ 城市系数会再放大（tier1 ×1.15）：dining.labor@tier1 = [19.6, 25.3]，其 hi 超通用警戒线 20
//    属**允许**（一线人工绝对成本高；系数本身是 [E1] 待校准项，见 CITY_TIERS 注）。
// ⚠️ 不变式（由 tools/check_indicator_ref.js C-⑫ 守）：基准档 cost 类 **lo ≤ REDLINE**、
//    gain 类 **hi ≥ REDLINE** —— 否则会出现「既优秀又命中警戒线」这种自相矛盾。
// 🔴🔴 A16（2026-11-05）**参考带一次校准 8 项** —— 依据 `review/占比口径校准_房租人工毛利率_20261104.md`
//   §3（三套数据 A/B/C 对照 + Web 实证 + 豆包票）与 `HANDOFF_2026-11-04_占比口径交接单.md` §2.1 终值表。
//   改的是**参考带层**（"你在行业什么位置"），**没动红线/健康单点层**（[D4] 单点仍管闭店硬判定）——
//   两层并列不互覆盖，这是文件头的既有设计（详见 HANDOFF §2）。
//
//   | 项 | 旧 | 新 | 为什么 |
//   |---|---|---|---|
//   | fastfood.rent      | [5,10]  | [8,15]  | 白皮书房租 8–15；旧 hi=10 会把正常铺面判成"偏高" |
//   | dining.rent        | [8,15]  | [9,15]  | lo 8→9（合理下限 9），hi=15 通用警戒 |
//   | cafe.rent          | [5,12]  | [9,18]  | 旧带整体偏低：茶饮点位租金真实 12–18；lo 5 → 9 |
//   | hotpot.labor.lo    | 14      | 15      | 14% 太容易得"优秀" |
//   | cafe.labor.lo      | 14      | 15      | 同上 |
//   | fastfood.grossMargin | [58,68] | [60,66] | lo 偏低（会漏判"偏低"店）+ hi 过宽 |
//   | dining.grossMargin   | [55,65] | [60,66] | 正餐健康毛利 60–70，旧 lo 55 太低 |
//   | hotpot.grossMargin   | [52,67] | [55,65] | 火锅/烧烤并集过宽，收窄到 55–65 |
//   | cafe.grossMargin.hi  | 72      | 70      | hi 偏高（咖啡 75 另计，茶饮 70 到顶） |
//
//   ⚠️ 未改（有意为之，别"顺手对齐"）：`fastfood.labor` / `dining.labor` / `hotpot.rent` —— 三方（本库/[D4]/行业通值）本就一致。
//   ⚠️ 未改：`labor` 城市系数 1.15/1.00/0.85 —— 李老师 2026-11-04 拍板**保留** [E1] 经验值，闭卷不再议。
//   🔴 **级联影响（改带值必查这四处，漏一处就静默漂移）**：
//     ① `utils/bizPreset.js` 的 `rentPct`（= 指标中值 ÷ rent 中值 × 100）⇒ 5 业态各 2 项要重算；
//     ② `specs/.../ModuleM2_选址沙盘.md` §M2.4b 权威 JSON（A-③ 双向校验，不改即红）；
//     ③ `tools/check_indicator_ref.js` 的钉死样本（C-④/C-⑤/C-⑧/C-⑬/C-⑯）；
//     ④ `tools/sync_common.js` 重生成 51 份 `cx_` 副本（不重生 ⇒ 云端仍跑旧带）。
const BANDS = {
  // 🔴 R947：勇哥样本校准（B 类 157 条 / A 类 82 条）—— 小店毛利率中位 50%、能耗率中位 10% ⇒ 原连锁口径带偏紧
  // 🔴 R952（R951 三司终裁落地）：人工带上沿统一 22；房租带 8–12（正餐/茶饮 9–12）；能耗带 2–6 / 火锅 3–7；毛利率仅展示不再硬判
  fastfood: { grossMargin: [50, 62], labor: [16, 22], rent: [8, 12], mkt: [3, 8], energy: [2, 6], manage: [4, 8], promo: [3, 8] },
  dining: { grossMargin: [50, 62], labor: [17, 22], rent: [9, 12], mkt: [5, 10], energy: [2, 6], manage: [4, 8], promo: [5, 10] },
  hotpot: { grossMargin: [50, 60], labor: [15, 22], rent: [8, 12], mkt: [5, 10], energy: [3, 7], manage: [4, 8], promo: [5, 10] },
  // 🔴 R777：cafe.rent 上沿 18→22。上沿就是『健康线』，必须与诊断引擎 BIZ_HARD.rentHealthy 同值
  //   （R776 把茶饮健康线放宽到 22/警戒 25，本表没跟上 ⇒ M1 说茶饮 20% "偏高"、诊断说"健康"，同期两结论）。
  // 🔴 R944-2b：cafe.grossMargin 上沿 70→68（70% 小店几乎做不到，老板看到会高估利润；茶饮默认 67 仍在带内）
  cafe: { grossMargin: [55, 66], labor: [15, 22], rent: [9, 12], mkt: [3, 8], energy: [2, 6], manage: [4, 8], promo: [3, 8] },
  // 🔴 通用兜底（4 类带**并集**，随上面 8 项改值同步重算）：grossMargin[55,70]/labor[15,22]/rent[8,18]/mkt[3,10]/energy[1,6]/manage[4,8]
  //   —— 满足 C-⑫（gain.hi≥55、cost.lo≤警戒线：rent.lo8≤15 / labor.lo15≤20）；前端标注"未细分行业，仅供粗估"。
  //   ⚠️ 它是**派生量不是独立口径**：4 类带任一改动后，必须按「lo 取各类最小、hi 取各类最大」重算，否则兜底会收紧到漏判。
  //   🔴 R777：rent 上沿 18→22（cafe 放宽到 22 后，按"hi 取最大"必须跟到 22；不改会收紧成漏判）。
  // 🔴 R944-2b：other.grossMargin 随 cafe 上沿同步 70→68；新增 promo（推广/广告费占比）带，取四类并集
  // other = 4 类并集（R947 同步）：grossMargin[48,62] / energy[2,9]
  other: { grossMargin: [50, 62], labor: [15, 22], rent: [8, 12], mkt: [3, 10], energy: [2, 6], manage: [4, 8], promo: [3, 10] },
};

// 🔴 R386（AI 解释锚点）：BANDS 必须有**版本号**，否则同一句「你的毛利率低于行业带」
//   在改过区间之后就变成两句话，事后无法解释（PLAN_AI §6 第 1 条）。
//   做法：对 BANDS 内容做 FNV-1a 短哈希 ⇒ **改了自动变、不用人维护**（手写版本号必腐）。
//   ⚠️ 只依赖 JSON.stringify 的**声明顺序**（对象字面量顺序稳定）；改 BANDS 请保持这个文件内改。
function _fnv1a(str) {
  let h = 0x811c9dc5;
  for (let k = 0; k < str.length; k++) {
    h ^= str.charCodeAt(k);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}
const BANDS_VERSION = 'bands-' + _fnv1a(JSON.stringify(BANDS));
const BAND_KEYS = ['grossMargin', 'labor', 'rent', 'mkt', 'energy', 'manage', 'promo'];

// ===== 四、指标元数据 =====
// dir: 'cost' 越低越好 / 'gain' 越高越好
// citySensitive: true 才乘城市系数（毛利率**不乘** —— 一线采购贵约 15% 但售价同步高，
//   占比/毛利率不必然变，[D2]）
// from: 该指标由哪一类输入算出（'grossMargin' 直接取用户填的毛利率；'platform' 为派生
//   挂钩费率合计；'fixed:<key>' 为该月固定项 ÷ 营业额的占比）
const INDICATORS = [
  { key: 'grossMargin', band: 'grossMargin', dir: 'gain', citySensitive: false, from: 'grossMargin' },
  { key: 'rent', band: 'rent', dir: 'cost', citySensitive: true, from: 'fixed:rent' },
  { key: 'labor', band: 'labor', dir: 'cost', citySensitive: true, from: 'fixed:labor' },
  { key: 'energy', band: 'energy', dir: 'cost', citySensitive: false, from: 'fixed:utility' },
  { key: 'manage', band: 'manage', dir: 'cost', citySensitive: false, from: 'fixed:manage' },
  { key: 'mkt', band: 'mkt', dir: 'cost', citySensitive: false, from: 'var:platform' },
  // 🔴 R944-2b：新增「推广/广告费占比」指标（from fixed:promo）—— 旧 mkt（平台扣点+杂支合计）**不改义**，旧快照不受影响
  { key: 'promo', band: 'promo', dir: 'cost', citySensitive: false, from: 'fixed:promo' },
];
const IND_KEYS = INDICATORS.map((i) => i.key);

// ===== 五、红线警戒线（🔴 引用 M1.6 唯一声明处；本段是副本，勿顺手改数）=====
// 注：grossMargin 在此是**毛利率警戒线**（低于它才告警），与 BANDS.grossMargin 同向同义
//     ⇒ round111 起两侧语义已统一，不再有"100 − 毛利率"的换算桥。
// 🔴 R952：毛利率退出硬判定 → REDLINE 不再含 grossMargin（50/55 仅作展示参考）；人工 20→25；房租 15 为二三线基准（随城市系数，见 redlineOf）
const REDLINE = { rent: 15, labor: 25, loss: 5 };
const REDLINE_KEYS = ['rent', 'labor', 'loss'];

// ===== 五-2、A17（2026-11-05）三项刚性成本率（V钱-4）=====
// 定义：`食材成本率 + 人工占比 + 房租占比`（占营业额 %）。**零新增输入字段** —— 三项 M1 台账里都有。
//
// 🔴 为什么必须分业态、不能一刀切 70%：三司（巴迪/豆包/DeepSeek）**零分歧** ——
//   正餐 73% 按 70% 会被判"危险"，而 [D4] 权威警戒线是 75% ⇒ 把合规门店误判成倒闭边缘，
//   这是比"不判"严重得多的错误（老板会因为一个错数去砸店/换铺）。
//
// 数值出处：`[D4]` 闭店决策模型 v1.0 参数库 C16（`review/evidence/closedown_model_v1_param_snapshot.md`）
//   警戒：快餐 68 / 正餐 75 / 火锅 74 / 茶饮 71；健康线 ≈ 警戒 × 0.93（63/70/69/66）；危险线统一 80。
//   `other` 无 [D4] 值 ⇒ 取四类中**最宽**（正餐/火锅的 75/70），理由同 BANDS.other：兜底宁可漏判不可误判。
//
// ⚠️ 与 `diagnosisEngine.js::BIZ_PARAMS.threeCostWarn` 是**同一个数**，两处都在用：
//   后者给诊断引擎的现金流/成本项打分，前者给 M1 页面判级。守卫 `check_m1_three_cost.js`
//   强制两边逐业态相等（改一处不改另一处即判红）—— 同一指标两个阈值是最典型的静默分裂。
// 🔴 R952（R951 终裁）：勇哥 v6 样本校准 —— 统一 80 稳 / 90 警戒 / 100 危险（不分业态：样本无业态字段；≤90 亏 6~8%、90–100 跳 79%、>100 全亏）
const THREE_COST = {
  fastfood: { healthy: 80, warn: 90, danger: 100 },
  dining: { healthy: 80, warn: 90, danger: 100 },
  hotpot: { healthy: 80, warn: 90, danger: 100 },
  cafe: { healthy: 80, warn: 90, danger: 100 },
  other: { healthy: 80, warn: 90, danger: 100 },
};

// 🔴 R952：固定三费（房租+人工+水电气）—— 只做软提示、不进硬判定；缺任一项不评（不按 0 补）
// 🔴 R954：物业费不并入能耗/固定三费（200㎡ 店约 1,000 元/月，影响很小；老板手动记的物业费只进总支出/净利润）
const FIXED_FEES_BANDS = { healthy: 40, warn: 50, danger: 60 };
function fixedFeesOf(o) {
  const opt = o || {};
  const rent = pctOrNull(opt.rentPct);
  const labor = pctOrNull(opt.laborPct);
  const energy = pctOrNull(opt.energyPct);
  const missing = [];
  if (rent == null) missing.push('rent');
  if (labor == null) missing.push('labor');
  if (energy == null) missing.push('energy');
  const base = { healthy: FIXED_FEES_BANDS.healthy, warn: FIXED_FEES_BANDS.warn, danger: FIXED_FEES_BANDS.danger, extreme: false, missing };
  if (missing.length) return Object.assign(base, { pct: null, level: 'na', extreme: false });
  const pct = round1(rent + labor + energy);
  let level = 'good';
  if (pct >= FIXED_FEES_BANDS.warn) level = 'bad';
  else if (pct > FIXED_FEES_BANDS.healthy) level = 'warn';
  return Object.assign(base, { pct, level, extreme: pct >= FIXED_FEES_BANDS.danger });
}
const INDICATOR_VERSION = 'V2026-12-21';

/**
 * 三项刚性成本率判级。**任一输入缺失 ⇒ pct=null / level='na'，并列出缺哪几项**。
 *
 * 🔴 不做"缺一项就按 0 补"的降级：缺房租 ⇒ 三项和必然偏低 ⇒ 永远显示"健康"，
 *   这是把"没数据"包装成"没问题"，比不显示更坏（本仓「缺项 ≠ 0」红线第 N 例）。
 * @param {string} bizKey 业态
 * @param {{grossMarginPct:number|null, rentPct:number|null, laborPct:number|null}} o
 * @returns {{pct:number|null, level:string, healthy:number, warn:number, danger:number,
 *            warnHit:boolean, dangerHit:boolean, missing:string[]}}
 */
function threeCostOf(bizKey, o) {
  const opt = o || {};
  const t = THREE_COST[bizKey] || THREE_COST.other;
  const gm = pctOrNull(opt.grossMarginPct);
  const rent = pctOrNull(opt.rentPct);
  const labor = pctOrNull(opt.laborPct);
  const missing = [];
  if (gm == null) missing.push('grossMargin');
  if (rent == null) missing.push('rent');
  if (labor == null) missing.push('labor');
  const base = {
    healthy: t.healthy, warn: t.warn, danger: t.danger,
    warnHit: false, dangerHit: false, missing,
  };
  if (missing.length) return Object.assign(base, { pct: null, level: 'na' });
  // 食材成本率 = 100 − 毛利率（**内部中间量，对外只说毛利率**；这里只用于求和，不单独出参）
  const pct = round1((100 - gm) + rent + labor);
  let level = 'ok';
  if (pct >= t.danger) level = 'bad';
  else if (pct > t.warn) level = 'warn';
  else if (pct <= t.healthy) level = 'good';
  return Object.assign(base, {
    pct, level,
    warnHit: pct > t.warn,
    dangerHit: pct >= t.danger,
  });
}

// ===== 五-2b、M2 净利率参考（2026-11-05 · 中小单体门店口径，**不是行业平均**）=====
// 用途：M2 沙盘老板填「目标月利润 + 预计月营业额」后，派生目标净利率，判这个预期是否脱离实际。
// 只判「偏不偏」，**不判对错、不改用户填的数**（M2 是前瞻沙盘，参考值必须由老板自己判断）。
//
// 🔴 口径裁定（这一条最容易被后人"修正"成错的方向，改前务必读完）：
//   M2 服务的是**中小单体老板**，不是连锁总部。用行业平均（含头部连锁）去要求他，
//   会把「净利率 3%」判成不及格 —— 而 3% 恰恰是当下中小门店的常态。
//   故本表取**中小单体门店**区间，头部连锁的高位数一律**不收**。
//
// 数据交叉验证（2026-11-05，三方独立，结论一致）：
//   ① 中国饭店协会《2025中国餐饮业年度报告》：头部连锁净利率 5%~10%，大量中小门店跌破 3% 生存线；
//   ② 豆包盲测（未告知本方结论，只问"各业态净利率区间 + 标注依据"）：
//      中小门店 快餐 3~7 / 正餐 1~5 / 火锅 3~8 / 茶饮咖啡 0~8，且明确"头部比中小高 2~5 个百分点"；
//   ③ **已剔除**招商加盟类网站数字（正餐 5~10、快餐 10~15、火锅 8~12）——
//      招商标的有系统性高估动机（数字好看才招得到商），与①②差 2 倍，不具备参考性。
//
// ⚠️ `other` 取四类**并集**（下界取最小 0、上界取最大 8），理由同 BANDS.other：
//   兜底宁可漏报（不误伤）不可误报（把正常判成离谱）。
//
// 🔴 刻意**不进 `INDICATORS` 数组**（与 A17-scope 同一纪律）：
//   进去会让 M2「综合健康度 = 取最差项」多出第 7 行，而 M2 的分母是**保本营业额**、
//   与真实营业额不同义 ⇒ 会静默改变开店测算的结论。此处只作**独立软提示**。
const NET_MARGIN_REF = {
  fastfood: [3, 7],
  dining: [1, 5],
  hotpot: [3, 8],
  cafe: [0, 8],
  other: [0, 8],
};

/**
 * 目标净利率合理性判定。**任一侧缺数/非正 ⇒ pct=null / level='na'（不判）**。
 *
 * 🔴 缺数不按 0 补：没填预计营业额时若按 0 算，会得出「净利率 0% ⇒ 偏低」的假结论，
 *   而真相是"还没填，算不出来"（本仓「缺项 ≠ 0」红线第 N 例）。
 * 🔴 上界只做**提示**，不做拦截 —— 老板确实可能靠独特选址做到 15%，
 *   我们的职责是提醒他"这高于同行"，不是替他把数改小。
 *
 * @param {string} bizKey 业态
 * @param {number|null} profitFen 目标月利润（分）
 * @param {number|null} revenueFen 预计月营业额（分）
 * @returns {{pct:number|null, level:string, lo:number, hi:number}}
 */
function netMarginRefOf(bizKey, profitFen, revenueFen) {
  const b = NET_MARGIN_REF[bizKey] || NET_MARGIN_REF.other;
  const base = { lo: b[0], hi: b[1] };
  const p = Number(profitFen);
  const r = Number(revenueFen);
  if (profitFen == null || revenueFen == null || !isFinite(p) || !isFinite(r) || r <= 0) {
    return Object.assign({ pct: null, level: 'na' }, base);
  }
  const pct = round1((p / r) * 100);
  let level = 'ok';
  if (pct > b[1]) level = 'high';
  else if (pct < b[0]) level = 'low';
  return Object.assign({ pct, level }, base);
}


// ===== 五-3、A18（2026-11-05）会员销售占比（V客²-1）=====
// 规格：`会员销售额 ÷ 总销售额 < 20%` 报警（标杆：锅圈会员占比 63.7%）。
// 🔴 留空（老板没会员体系）**必须"不判"**，不得按 0 分 —— 否则「没填 = 严重扣分」，
//   等于惩罚一个连会员系统都没有的小店老板，这是本仓最伤人的一类语义反转。
const MEMBER_RATIO_WARN = 20;
const MEMBER_RATIO_GOOD = 40;   // 40% 以上算"做得不错"（不到标杆 63.7% 的一半，属保守定档）

/**
 * 会员销售占比判级：null（没填）⇒ 'na'；< 20% ⇒ 'warn'；< 40% ⇒ 'ok'；≥ 40% ⇒ 'good'。
 * @param {number|null} pct
 * @returns {{pct:number|null, level:string, warnAt:number}}
 */
function memberRatioOf(pct) {
  const p = pctOrNull(pct);
  if (p == null) return { pct: null, level: 'na', warnAt: MEMBER_RATIO_WARN };
  let level = 'ok';
  if (p < MEMBER_RATIO_WARN) level = 'warn';
  else if (p >= MEMBER_RATIO_GOOD) level = 'good';
  return { pct: round1(p), level, warnAt: MEMBER_RATIO_WARN };
}

// ===== 六、对外参数（供 validate 白名单复用，避免两处枚举漂移）=====
const FIXED_KEYS = ['rent', 'labor', 'utility', 'manage', 'other', 'promo'];   // 🔴 R944-2b：加 promo（推广/广告费）
// 🔴 R558：加 `energy` —— 水电燃气从「固定金额」改成「占营业额费率」时用这个 key。
//   引擎 service.js 已经把它当普通挂钩费率求和（进分母），这里只是放开白名单。
//   ⚠️ 加完必须重跑 tools/sync_common.js 并部署 calcSandbox，否则云端仍按旧白名单拒成「填写有误」。
const VAR_KEYS = ['takeawayComm', 'grouponComm', 'cardFee', 'other', 'energy'];
// 🔴 R296 新段（李老师 2026-10-14：「转让费确实是个大头需要摊销」）：建店白名单**新增 `transfer`（转让费）**。
//   为什么单列（而非埋进 `other`）：转让费是开店最大的一笔一次性支出（常见 5~30 万），
//   ★ 摊销年限语义与「证照/首批物料」等小额杂项不同（按**剩余租期**摊，通常 3 年）⇒ 埋一起会让回本周期算不准。
//   ⚠️ 代价：改本白名单需 `tools/sync_common.js` 重生成 51 份 `cx_` 副本，
//      且**只需重部署 calcSandbox**（`validate.js` 是唯一消费 BUILD_KEYS 的函数）。
const BUILD_KEYS = ['franchise', 'decor', 'equip', 'transfer', 'other'];
// 摊销年限默认值（[E1] 经验值：加盟按合同期、装修按翻新周期、设备按直线折旧、转让费按剩余租期）
const BUILD_DEFAULT_YEARS = { franchise: 3, decor: 3, equip: 5, transfer: 3, other: 3 };

// ===== 七、M1 台账细项 → 指标归属（round115 · 2026-09-24）=====
//
// 为什么需要这一段（李老师当轮原话：「这些指标后期要变动，所以看小程序怎么写方便以后变更升级」）：
//   M1 台账的支出**只有 4 个大类**（operation 运营 / labor 人工 / marketing 营销 / other 其他），
//   而指标要把「房租」「水电气」从 operation 里**拆出来** —— 大类与指标是**错位**的。
//   台账落库存的是**细项名字符串**（`sub_item`），所以归属只能按名字建映射。
//
// 🔴 本表最大的风险：**名字是用户可见文案**（terms.js 里改一个字，这里就静默失配，且不会报错）。
//   ⇒ 由守卫 `tools/check_m1_indicator_view.js` 强制校验「本表每个名字都真实存在于
//     terms.js 对应大类的 items 中」—— 改名会让守卫**转红**，而不是悄悄算不出数。
//   ⇒ 改文案时的正确动作：改 terms.js **同时**改本表（漏改会被守卫拦下）。
//
// 归属规则（按优先级）：
//   ① 细项名命中本表 ⇒ 按本表归属；
//   ② 细项名**未**命中 ⇒ 回落到**大类归属**（CATEGORY_TAG）——
//      例：用户在「人工费用」下自建细项「临时工」，仍应计入 labor，不能漏算；
//   ③ 大类也无归属（operation / other）⇒ **不归属**。代价是该细项不参与对照
//      （例：「垃圾清运费」「宽带网费」「代账费」本就不属于 rent/energy/labor/mkt 任一项）。
//
// ⚠️ **operation 大类整额未拆细项时不猜**：该大类混着房租+水电+物业，拆不出单项
//   ⇒ rent / energy 一律**不出数**（前端显示「—」）。宁可少一项，
//   也不能把 15000 的运营费用整笔当成房租算 —— 那会直接给出错误的警戒线结论。
const ITEM_TAGS = {
  rent: ['房租'],
  labor: ['工资绩效', '社保', '员工宿舍', '员工餐', '工装福利'],
  energy: ['水费', '电费', '燃气费'],
  mkt: [
    // 🔴 R896nzz：佣金/配送服务费/活动补贴/配送补贴已删（收入改填实收净额，平台已扣过）
    '外卖推广费',
    '团购平台佣金', '线上广告推广', '宣传物料印刷', '其他营销费',
  ],
  // ⚠️ 故意**无 manage**：李老师 2026-09-24 拍板「M1 不做管理费这一项」
  //    （M1 无对应科目，硬凑会把房租或人工重复计入，比少一项更糟）
};
// 大类级归属：只有 labor / marketing 是**单项大类**，可整额归属；
// operation（房租+水电+物业混装）与 other 不可整额归属 ⇒ 故意不列在此表。
const CATEGORY_TAG = { labor: 'labor', marketing: 'mkt' };

// 反向索引：细项名 → 指标 key（构建期展开一次，避免每次逐项遍历）
const TAG_BY_ITEM = (() => {
  const m = {};
  for (const k of Object.keys(ITEM_TAGS)) for (const n of ITEM_TAGS[k]) m[n] = k;
  return m;
})();

// M1 口径的指标集合（**5 项**）：排除 manage —— 见上方拍板注释。
// 出参按本集合过滤（单源），前端不自己筛。
const M1_IND_KEYS = ['grossMargin', 'rent', 'labor', 'energy', 'mkt'];

// 指标 key → evaluateIndicators 的 `fixedFen` 入参键。
// ⚠️ 唯一陷阱：指标叫 `energy`，而 fixedFen 的键是 `utility`（见 INDICATORS.from: 'fixed:utility'）。
//    这层映射**必须在单源里出**，调用方**不许自己猜**（猜错会静默算成 null，表现为"这项永远没评级"）。
const FIXED_FEN_KEY = { rent: 'rent', labor: 'labor', energy: 'utility', manage: 'manage' };
function indFenKeyOf(indKey) { return FIXED_FEN_KEY[indKey] || null; }

const num0 = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** 按优先级定归属：细项名优先，未识别则回落到大类（见 ITEM_TAGS 注）。*/
function tagOfItem(name, category) {
  const t = TAG_BY_ITEM[name];
  if (t) return t;
  return CATEGORY_TAG[category] || null;
}

/**
 * 按指标归属汇总 M1 台账支出（单位：**分**）。
 * @param {Array} expenseItems [{ category, name, amountFen, subItems:[{subItem, amountFen}] }]
 * @returns {object} { rent: 分, labor: 分, energy: 分, mkt: 分 }
 *   ⚠️ **没有数据的项不出键**（而不是出 0）：0 会被当成「占比 0%」⇒ 判成"优秀"，
 *      而真实含义是"这项没填"。二者的区别**必须由「键是否存在」承载**，
 *      否则会得出「房租占比 0%，优秀」这种荒谬且危险的结论。
 */
function sumByTag(expenseItems) {
  const out = {};
  const add = (k, fen) => { if (k) out[k] = (out[k] || 0) + num0(fen); };
  for (const cat of (expenseItems || [])) {
    const category = (cat && cat.category) || '';
    const subs = (cat && cat.subItems) || [];
    if (subs.length) {
      for (const si of subs) add(tagOfItem((si && si.subItem) || '', category), si && si.amountFen);
    } else {
      add(CATEGORY_TAG[category] || null, cat && cat.amountFen);   // operation / other 不猜
    }
  }
  return out;
}

/** 把 sumByTag 结果转成 evaluateIndicators 需要的 `fixedFen` 键（energy → utility）。*/
function toFixedFen(byTag) {
  const src = byTag || {};
  const out = {};
  for (const k of Object.keys(src)) {
    const fk = indFenKeyOf(k);
    if (fk) out[fk] = src[k];
  }
  return out;
}

/** M1 结果页用：只取 M1 口径的指标（过滤掉 manage）。*/
function m1IndicatorsOf(list) {
  const allow = M1_IND_KEYS;
  return (list || []).filter((r) => r && allow.indexOf(r.key) >= 0);
}

// ⚠️ 保留 1 位小数必须带**十进制容差** —— 纯 Math.round(n*10)/10 会栽在浮点表示上：
//    25 × 1.15 = 28.749999999999996（不是 28.75）⇒ 裸 round 得 28.7，与手算 28.8 差 0.1。
//    加 1e-9（远小于 0.1 的精度步长、远大于双精度误差 3.6e-15）即可修正方向，且不误伤正常值。
//    本坑由 selftest E3 实测抓出（2026-09-23）。
const round1 = (n) => Math.round(n * 10 + 1e-9) / 10;

/** 取某业态某指标在指定城市层级下的参考带（已乘城市系数）。 */
function bandOf(bizKey, indKey, cityKey) {
  const row = BANDS[bizKey] || BANDS.dining;
  const raw = row[indKey];
  if (!raw) return null;
  const ind = INDICATORS.find((i) => i.key === indKey);
  let c = 1;
  if (ind && ind.citySensitive) {
    const t = CITY_TIERS.find((x) => x.key === cityKey) || CITY_TIERS[1];
    c = tickCity(indKey, t);
  }
  return { lo: round1(raw[0] * c), hi: round1(raw[1] * c), coef: c };
}
function tickCity(indKey, tier) {
  if (!tier || !tier.coef) return 1;
  return indKey === 'rent' ? tier.coef.rent : indKey === 'labor' ? tier.coef.labor : 1;
}

/**
 * 评级。cost（成本类）：低于下限=good、带内=ok、超上限 25% 内=warn、再高=bad。
 * gain（毛利率类）：高于上限=good、带内=ok、低于下限 15% 内=warn、再低=bad。
 */
function levelOf(pct, lo, hi, dir) {
  if (pct == null || !isFinite(pct)) return 'na';
  if (dir === 'gain') {
    if (pct >= hi) return 'good';
    if (pct >= lo) return 'ok';
    if (pct >= lo * 0.85) return 'warn';
    return 'bad';
  }
  if (pct <= lo) return 'good';
  if (pct <= hi) return 'ok';
  if (pct <= hi * 1.25) return 'warn';
  return 'bad';
}

/**
 * 严格取百分比：**区分「没填」与「填了 0」**。
 *
 * 🔴 为什么不能直接用 `Number()`：`Number(null)` 与 `Number(undefined)` **都等于 0**
 *    ⇒ 没填的指标会被算成「0%」⇒ 毛利率判 `bad`（过低）、推广费判 `good`（0% 最低 = 优秀），
 *    而真实含义是"这项没数据"。这就是「**缺项 ≠ 0**」这条红线在**入参层**的落点。
 *    （2026-09-24 round115 由 `_probe_r115.js` 用例 9 实测抓出：不传 grossMarginPct ⇒ 得 0%/bad。
 *      同族于 round114 的 P0 —— 都是"没填"被当成了"填了 0"。）
 * ⚠️ 注意 `fixedFen` 各项与 `revenueFen` **不受影响**：它们走 `Number(x)` 后还有
 *    `isFinite` / `rev > 0` 兜底，`undefined → NaN → null` 本来就安全。
 */
function pctOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * 生成指标对照表。
 * @param {object} o
 *   - bizKey / cityKey
 *   - revenueFen   分母（分）—— 由调用方给定（保本营业额 / 目标利润营业额各调一次）
 *   - fixedFen     { rent|labor|utility|manage|other: 分 }
 *   - grossMarginPct 菜品毛利率（%）—— **直接就是对照值**（round111 起不再换算成成本率）
 *   - platformPct  「跟营业额挂钩」合计费率（%）
 * @returns {Array<{key,pct,lo,hi,level,redline,redlineHit}>}
 */
function evaluateIndicators(o) {
  const opt = o || {};
  const rev = Number(opt.revenueFen);
  const fixed = opt.fixedFen || {};
  const gm = pctOrNull(opt.grossMarginPct);
  const plat = pctOrNull(opt.platformPct);
  const out = [];
  for (const ind of INDICATORS) {
    let pct = null;
    if (ind.from === 'grossMargin') {
      // 毛利率：直接用用户填的值对照毛利率带（口径统一，不做 100−x 换算）
      pct = gm;
    } else if (ind.from === 'var:platform') {
      pct = plat;
    } else if (ind.from.indexOf('fixed:') === 0) {
      const k = ind.from.slice(6);
      const fen = Number(fixed[k]);
      // 🔴 R558：能耗有两种形态 —— ①固定金额（老板填账单，fixed.utility）
      //   ②挂钩费率（矩阵按费率算，var.energy%）。改成费率后 utility=0，此处必须把两者相加，
      //   否则「能耗占比」会显示 0%、评级永远"优秀"（比不显示更糟）。
      // ⚠️ 必须用 `varE > 0` 判"有没有能耗费率"：
      //   service 侧的 energyVarPct 默认是 **0**（不是 NaN），拿 isFinite 判会把它当成
      //   "老板填了 0% 能耗费率" ⇒ 未填也从 null 变 0%（D13 就是这么抓到的）。
      const varE = (k === 'utility') ? Number(opt.varEnergyPct) : NaN;
      const hasVar = isFinite(varE) && varE > 0;
      const fenTotal = (isFinite(fen) ? fen : 0) + (hasVar ? rev * varE / 100 : 0);
      pct = (isFinite(rev) && rev > 0 && (isFinite(fen) || hasVar)) ? (fenTotal / rev) * 100 : null;
    }
    const band = bandOf(opt.bizKey, ind.key, opt.cityKey);
    const p = pct == null ? null : round1(pct);
    const lv = band ? levelOf(p, band.lo, band.hi, ind.dir) : 'na';
    const rl = redlineOf(ind.key, opt.cityKey);
    out.push({
      key: ind.key,
      pct: p,
      lo: band ? band.lo : null,
      hi: band ? band.hi : null,
      level: lv,
      redline: rl,
      // 命中警戒线：成本类"超过"、毛利率类"低于"
      redlineHit: rl == null || p == null ? false
        : (ind.dir === 'gain' ? p < rl : p > rl),
    });
  }
  return out;
}

/**
 * 列出某业态 × 城市下的**全项参考带**（供填表页"行业参考"预览）。
 * ⚠️ 与 evaluateIndicators 的关键区别：本函数**只依赖 业态 × 城市**，与用户填了什么（金额/毛利率）**无关**
 *    ⇒ 页面一打开、用户还没填任何数时就能显示"行业参考区间" —— 这正是 M2 的主要流失点
 *      （开店前用户手里没有任何数字，"不知道这项该填多少"⇒ 干脆不填、不用）。
 * @returns {Array<{key,dir,lo,hi,redline}>} 中文名由前端 terms 映射（本层不存中文）
 */
function listBands(bizKey, cityKey) {
  const out = [];
  for (const ind of INDICATORS) {
    const b = bandOf(bizKey, ind.key, cityKey);
    if (!b) continue;
    out.push({ key: ind.key, dir: ind.dir, lo: b.lo, hi: b.hi, redline: redlineOf(ind.key, cityKey) });
  }
  return out;
}

/** 取某指标对应的警戒线（rent/labor/grossMargin 有值；其余返回 null）。 */
/**
 * 反算「各项月度费用的参考金额」—— 把"行业参考区间"从**区间**升级为**起点**。
 *
 * 场景（round114 · 2026-09-24 李老师"这个直接加"）：M2 开店测算页，用户手里**没有任何数字**，
 *   只给"房租 8~15%"这种区间仍然回答不了"那到底该填多少"。给一个预计月营业额，
 *   本函数按各指标参考带的**中值**反算金额 ⇒ 用户拿它当起点去核对行情。
 *
 * ⚠️ 只覆盖 from 为 `fixed:*` 的指标（房租/人工/能耗/管理费）—— 只有它们对应"填金额"的输入行。
 *    毛利率由用户直填、挂钩费率本身是"率"、其他投入无占比带 ⇒ 一律不反算（**不编造**）。
 * ⚠️ 语义边界：这是**参考起点**，不是建议值、更不是承诺。前端只可用作 placeholder（灰字），
 *    **绝不自动填值** —— 否则用户不核对就得到一份"自证的合理"，反而误事。
 * ⚠️ 金额 = 营业额 × 中值%（中值 = (lo+hi)/2，不加权）；城市系数已含在 bandOf 内（只调房租/人工）。
 *
 * @param {string} bizKey 业态
 * @param {string} cityKey 城市层级
 * @param {number} revenueFen 预计月营业额（分）；非有限数或 ≤0 ⇒ 返回 []（不编造）
 * @returns {Array<{key,indKey,pct,fen}>}
 *   key    = 固定项 key（rent|labor|utility|manage），供**输入行**匹配
 *   indKey = 指标 key（rent|labor|energy|manage），供**参考区间卡**匹配
 *   （两边都回，是为了让"固定项 ↔ 指标"的映射单源留在本层 —— 前端不做映射、不编公式）
 */
function suggestAmounts(bizKey, cityKey, revenueFen) {
  const rev = Number(revenueFen);
  if (!isFinite(rev) || rev <= 0) return [];
  const out = [];
  for (const ind of INDICATORS) {
    if (ind.from.indexOf('fixed:') !== 0) continue;
    const b = bandOf(bizKey, ind.key, cityKey);
    if (!b) continue;
    const mid = round1((b.lo + b.hi) / 2);   // ⚠️ 先定标到 1 位小数**再**算金额：否则展示的
                                             // pct(22.5%) 与 fen(按 22.45% 算) 互相反算对不上
    out.push({
      key: ind.from.slice(6),
      indKey: ind.key,
      pct: round1(mid),
      fen: Math.round(rev * mid / 100),
    });
  }
  return out;
}

function _round2(n) { return Number(Number(n).toFixed(2)); }
/** 警戒线：房租/人工随城市系数（与 bandOf 同源）；毛利率不再有硬红线（仅展示参考 50/55）。 */
function redlineOf(indKey, cityKey) {
  const t = CITY_TIERS.find((x) => x.key === cityKey) || CITY_TIERS[1];
  if (indKey === 'rent') return _round2(REDLINE.rent * (t.coef.rent || 1));
  if (indKey === 'labor') return _round2(REDLINE.labor * (t.coef.labor || 1));
  return null;
}

module.exports = {
  CITY_TIERS, CITY_KEYS,
  BIZ_KEYS,
  BANDS, BANDS_VERSION, BAND_KEYS,
  INDICATORS, IND_KEYS,
  REDLINE, REDLINE_KEYS,
  FIXED_KEYS, VAR_KEYS, BUILD_KEYS, BUILD_DEFAULT_YEARS,
  bandOf, levelOf, evaluateIndicators, redlineOf, listBands, suggestAmounts,
  // A17/A18：三项刚性成本率（V钱-4）· 会员销售占比（V客²-1）
  THREE_COST, threeCostOf, FIXED_FEES_BANDS, fixedFeesOf, INDICATOR_VERSION, MEMBER_RATIO_WARN, MEMBER_RATIO_GOOD, memberRatioOf,
  // M2 净利率参考（中小单体门店口径，只作软提示、不进 INDICATORS）
  NET_MARGIN_REF, netMarginRefOf,
  // round115：M1 台账细项归属（见 §七）
  ITEM_TAGS, CATEGORY_TAG, M1_IND_KEYS, FIXED_FEN_KEY,
  indFenKeyOf, tagOfItem, sumByTag, toFixedFen, m1IndicatorsOf,
};
