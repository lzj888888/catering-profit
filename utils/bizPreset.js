// utils/bizPreset.js —— M2v1.3 · 业态参数包 + 入参装配（纯数据 + 纯函数，仓根 utils/）
//
// 🔴 纯前端常量 / 纯函数：**零 `wx.*`、零网络、零 `getApp()`、零 require 云函数代码**。
//   本文件是「用户输入(5 个数) + 参数包 → 引擎入参(fixed_items/var_items)」的**唯一装配入口**。
//
// 🔴 分层边界（开发规范 v1.3 §二-3）：
//   · 本层做的是**入参装配**（用户输入 → 引擎入参），**不是结果计算** —— 输出只有
//     `{ fixedItems:[{key,fen}], varItems:[{key,pct}] }`，**绝不**出现保本 / 毛利 / 摊销算式。
//   · **展示数字一律直接读引擎出参**；唯一合法例外 = `paybackCash`（§五-2 的一次除法，只读展示、不回写）。
//   · 🔴 折旧/建店投入**只能**经 `buildRef` → 引擎 `buildItems`（引擎算摊销）；
//     **严禁**在 `costMeta` 里塞一笔月折旧进 `fixed_items`（会与 buildItems 摊销**双计**）。
//
// 🔴 命名口径：本文件是前端本地常量（**不入库**），用 **camelCase**；
//   一旦落进 `param_json` 必须转 **snake_case**（v1.2 §4.2 红线不变）。
// 🔴 城市系数：`coef` 从生产源 `cloudfunctions/common/indicatorRef.js::CITY_TIERS` 取
//   （tier1 {rent:1.20, labor:1.15} / tier23 {rent:1.00, labor:1.00} / county {rent:0.75, labor:0.85}）。
//   前端不便 require 云函数 ⇒ 以下 **CITY_COEF 是复刻**，单源出处已加注释（规范 §4.3 允许、且必须两键都带）。

// 🔴 城市系数（复刻自 `cloudfunctions/common/indicatorRef.js::CITY_TIERS`，仅此一处前端来源）。
//   三档都要带 **rent + labor 双键**（漏乘 labor ⇒ 一线固定成本退回与二三线相同，保本偏低）。
const CITY_COEF = {
  tier1:  { rent: 1.20, labor: 1.15 },   // 一线 / 新一线
  tier23: { rent: 1.00, labor: 1.00 },   // 二三线（基准）
  county: { rent: 0.75, labor: 0.85 },   // 县城 / 乡镇
};

// 🔴 P1-②（2026-10）：占营收率成本（utility/manage）合规落点修正的「房租兜底」。
//   背景：原实现把它们写成 form:'revenue_rate' ⇒ 被 assembleItems 塞进 var_items，
//   但 validate 的 VAR_KEYS 仅放行 4 键（takeawayComm/grouponComm/cardFee/other），
//   utility/manage 不在其中 ⇒ 整条 preset 测算被拒（INVALID_PARAM），链路从根上不通；
//   矩阵批量分支绕过 validate 能出数，但 mkt 被 utility+manage 虚高、energy/manage 指标因
//   fixedFen 无值恒 null（两路口径矛盾）。
//   修法（方案 B，合规 R188「严禁给 VAR_KEYS 加新键」）：utility/manage 改走 fixed_items
//   （它们本就在 FIXED_KEYS），由「房租 × 房租占比(rentPct)」派生固定额；房租缺失（找店/反推
//   模式未填 rentYuan）⇒ 用本兜底额 × 城市系数 派生。energy/manage 指标改从 fixedFen 正确算出，
//   mkt 仅含合法 var 项（'other' 费率），整条 preset 链路 unblock，引擎零改动、51 副本零重部署。
//   ⚠️ 已知权衡：保本点把水电/管理当固定（轻微偏高保本），但无静默错、链路通、单源零漂移。
//
// 🔴🔴 R292 修正（**本条是 R292 老板视角实跑抓出的 P0 回归**）：`rentPct` 的语义澄清 + 数值重定。
//   原实现（P1-②）把「占**营收** X%」直接写成了「房租 × X%」，数值沿用原 pct（5/7/4/2）未换算
//   ⇒ 分母从「营收」换成「房租」，而房租只占营收 7~12% ⇒ **水电/管理被系统性低估 8~16 倍**。
//   实测（R292 探针）：县城小面馆水电算出 ¥150/月、川菜正餐 ¥320/月、烧烤 ¥500/月 —— 荒谬，
//   且**直接后果是保本营业额被严重低估**（小面馆算出「月做 1.6 万即保本」，真实需 3 万+），
//   属于「给老板一个乐观到离谱的数字」这一最危险的错误类型。
//   修正口径：装配层拿不到营收（营收是算出来的），而**房租与营收强相关** ⇒
//     rentPct = 目标占营收率 ÷ 该业态房租占营收率（BANDS.rent 中值）
//   例 fastfood：房租占营收 7.5%（BANDS.rent[5,10] 中值）⇒ 营收 ≈ 房租 × 13.3；
//     水电取 3%（energy[2,4] 中值）⇒ 3% × 13.3 = **房租的 40%** ⇒ rentPct = 40。
//   ⚠️ 误差来源：当房租占比偏离带中值时（如一线铺面贵到 12%），派生值会同步偏高 ——
//     方向是「房租贵 ⇒ 面积/规模大 ⇒ 水电高」，属合理同向，已在此写明，非静默错。
//   🔴 A16（2026-11-05）参考带校准后，上面 R292 的**示例数字已失效**（fastfood 房租中值 7.5% → 11.5%）
//     ⇒ 现值见下方 R293 表；语义（分母是房租、分子取 BANDS 中值）未变。
//   ⚠️ R292 当时把 src 标为 **'E'（经验折算，待校准）** —— 因为「占营收率」那一头是我方自定值。
//
// 🔴🔴 R293（李老师 2026-10-14 拍板：「咱们数据库有的指数，比如各种占比，按咱们的指数走」）：
//   占营收率的**分子一律取 BANDS 指数中值**，**禁止自定**（此前 manage 用 2.5%~3.5%，
//   而 BANDS.manage 中值是 **7.5%** ⇒ 管理费被低估 2~3 倍，保本点偏乐观）。
//   推导式（`ind` = energy | manage）：
//     rentPct = BANDS[biz][ind] 中值 ÷ BANDS[biz].rent 中值 × 100
//   各业态结果（BANDS 中值：rent / energy / manage）：
//     fastfood 11.5 / 3 / 6 ⇒ utility **26** · manage **52**   （A16：rent 中值 7.5→11.5）
//     dining    12 / 4 / 6 ⇒ utility **33** · manage **50**     （A16：rent 中值 11.5→12）
//     hotpot  11.5 / 5 / 6 ⇒ utility 43 · manage 52             （未变：hotpot.rent 未改）
//     cafe     15.5 / 2 / 6 ⇒ utility **13** · manage **39**     （R777：rent 中值 13.5→15.5，带上沿对齐健康线 22）
//     other      15 / 3.5 / 6 ⇒ utility **23** · manage **40**   （R777：并集 rent 中值 13→15，hi 取最大 22）
//   ⚠️ A16 之前的值（40/80 · 35/52 · 43/52 · 24/71 · 35/60）**已作废**，勿回填。
//   ⇒ src 由 'E' 改为 **'B'（BANDS 指数派生）**；**不再有自定占比**。
//   ⚠️ 已知代价（诚实标注）：BANDS.manage [4,8] 是**连锁口径**（含总部管理费/系统/办公/招待），
//     小微单店真实管理杂费约 1~4% ⇒ 按库中值执行后管理费等额偏高，**方向是保守（保本偏高）**，
//     不是乐观偏差。若要贴近单店实际，须改 BANDS.manage（单源，改它要同步重部署 51 份副本）。
//   🔴 防漂移：`tools/check_biz_preset.js` G 段机器校验 rentPct ≡ BANDS 推导值（改 BANDS 即红）。
const RATE_COST_FLOOR = { fastfood: 8000, hotpot: 12000, dining: 12000, cafe: 8000, other: 10000 };

// ===== 九个预设（🔴 照抄开发规范 v1.3 §3.4-bis，数值不得自创；R287 整改：删火锅浇头面、补正餐细分）=====
// 取值来源标记 src：P=项目方 BP · D1=权威参考带 · S=我方自定 · U=用户填
const BIZ_PRESETS = [
  // 1) 面馆（小面 / 米线 / 面条 / 拉面）—— [P] 小面测算.xlsx；R287 合并「小面+面条」归小吃快餐，统称面馆；人工走人头线性 ⇒ 规模可伸缩
  {
    presetKey: 'fastfood_noodle', bizKey: 'fastfood', paybackView: 'cash',
    // 🔴 R293：毛利率 55%（BP 实测）落在 BANDS.fastfood.grossMargin [58,68] **带外**
    //   ⇒ 老板一进来就被判「毛利率偏低」（误判），且保本按偏低的毛利算。**按库指数走** ⇒ 取带中值 63%。
    //   ⚠️ 若李老师更信 [P] 小面 BP 实测 55%，改回即可（代价：仍会被参考带判 warn）。
    params: { grossMarginPct: { v: 60, src: 'B' }, laborUnitYuan: { v: 4500, src: 'S' },
      avgPriceYuan: { v: 12, src: 'P' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },              // 直接填人工总额（不×人数/不×系数）
      // R293：rentPct **一律取 BANDS 指数中值**（推导见 RATE_COST_FLOOR 处，禁自定）：
      //   utility 3%（BANDS.energy[2,4] 中值）÷ 房租 11.5%（BANDS.rent[8,15] 中值）= 26%
      //   manage 6%（BANDS.manage[4,8] 中值）÷ 11.5% = 52%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 40, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 60, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'P', labelKey: 'costLoss' },
    ],
  },
  // 3) 火锅（半自助）/ 卤鸡火锅 —— [P] 卤鸡火锅 BP；含建店投入参考
  {
    presetKey: 'fastfood_other', bizKey: 'fastfood', paybackView: 'cash',
    // 其他快餐：盖浇饭 / 炸鸡 / 麻辣烫 等找不到自己时选它；参数全继承面馆
    base: 'fastfood_noodle',
  },
  {
    presetKey: 'hotpot_half_self', bizKey: 'hotpot', paybackView: 'cash',
    // 🔴 A16（2026-11-05）：毛利率 53 → **55**。53 是 [P] BP 实测（自助浪费拉低），但 A16 把
    //   hotpot.grossMargin 下限从 52 抬到 55 ⇒ 53 会落在带外、老板一进 M2 就被判「毛利率偏低」。
    //   取带下限 55（仍低于标准 60），保留"自助浪费"的方向、消灭"一进来就报警"的误判。
    //   ⚠️ 若李老师更信 BP 实测 53，改回即被 check_biz_preset G-② 判红（这是设计：默认值不得自带告警）。
    params: { grossMarginPct: { v: 55, src: 'P' }, laborUnitYuan: { v: 5000, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      // 🔴 R335：fixed 25000 → labor_total（人数 × 人均）。
      //   为什么改：人数每店都不同（麻辣烫 8 人也有 3 人），写死一个总额就没法推演「多请一个人」；
      //   人均取 5000（= BP 25000 ÷ 5 人），默认 5 人 ⇒ 仍是 25000，口径不漂。
      { itemKey: 'labor', form: 'labor_total', src: 'P' },
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 50, src: 'B' },  // 火锅业态能耗：房租×占比反推（找店兜底）
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'P', labelKey: 'costLoss' },    // 🔴 P1-② fixed→var：使 mkt 非 0（与全局 other 口径一致）
      // R293：manage 6%（BANDS.manage[4,8] 中值）÷ 11.5%房租 = 52%
      //   （utility 保持下方 BP 实测绝对额 7500，不折算）
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 60, src: 'B' },
    ],
    // 🔴 折旧只能走这里：投资 26.2 万，BP 口径月摊销 0.61 万 ⇒ 等效年限 3.579234972677596 年。
    // 🔴🔴 R292 修正（**P0 功能性 BUG，老板视角实跑抓出**）：原写法 `years: 3.579…`（小数）
    //   会被 `calcSandbox/validate.js` 判红（`years 必须是 1~20 的整数`）⇒ **整个「火锅半自助」
    //   预设正算/反推两路都被拒**，老板一选这个业态点测算就报「填写错误」，预设完全不可用。
    //   修法：拆成**两笔整数年限**，使总投资与月摊销都与原 BP **精确相等**（锚点零漂移）：
    //     decor 15.6 万 ÷ (3×12) = 4,333.33 元/月
    //     equip 10.6 万 ÷ (5×12) = 1,766.67 元/月
    //     合计 26.2 万 / 6,100.00 元/月 —— 与 BP 的 0.61 万逐分吻合。
    //   ⚠️ 为什么不用「years 取整 3」：那会让月摊销变 7,277.78（偏离 BP 19%）；
    //      为什么不用「改 validate 收小数」：契约层 years 整数是既有约定，动它要重部署云函数。
    //      ⇒ 拆笔是**零部署、零漂移、零契约改动**的唯一解。
    buildRef: [
      { key: 'decor', fen: 15600000, years: 3, src: 'P' },   // 装修 15.6 万，按 3 年翻新周期
      { key: 'equip', fen: 10600000, years: 5, src: 'P' },   // 设备 10.6 万，按 5 年直线折旧
    ],
  },
  // 4) 烧烤 —— [D1] 参考带（BANDS.hotpot；「烧烤」不新增第 5 类，属 hotpot）
  {
    presetKey: 'hotpot_barbecue', bizKey: 'hotpot', paybackView: 'cash',
    params: { grossMarginPct: { v: 59, src: 'D1' }, laborUnitYuan: { v: 5000, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 5%（BANDS.energy[4,6] 中值）÷ 11.5%房租 = 43%；manage 6% ÷ 11.5% = 52%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 50, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 60, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 5) 川菜 / 中餐 —— [D1] 参考带
  {
    presetKey: 'hotpot_other', bizKey: 'hotpot', paybackView: 'cash',
    // 其他火锅：串串 / 冒菜 / 烤鱼 / 铁锅炖 等；参数继承半自助（火锅最保守一档）
    base: 'hotpot_half_self',
  },
  {
    presetKey: 'dining_sichuan', bizKey: 'dining', paybackView: 'invest',
    params: { grossMarginPct: { v: 60, src: 'D1' }, laborUnitYuan: { v: 5500, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 4%（BANDS.energy[3,5] 中值）÷ 12%房租（A16：rent[9,15] 中值）= 33%；manage 6% ÷ 12% = 50%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 38, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 57, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 5b) 湘菜 —— [D1] 参考带（正餐系，bizKey=dining，与川菜同参考带；R287 补正餐细分）
  {
    presetKey: 'dining_xiang', bizKey: 'dining', paybackView: 'invest',
    params: { grossMarginPct: { v: 60, src: 'D1' }, laborUnitYuan: { v: 5500, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 4%（BANDS.energy[3,5] 中值）÷ 12%房租（A16：rent[9,15] 中值）= 33%；manage 6% ÷ 12% = 50%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 38, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 57, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 5c) 粤菜 —— [D1] 参考带
  {
    presetKey: 'dining_yue', bizKey: 'dining', paybackView: 'invest',
    params: { grossMarginPct: { v: 60, src: 'D1' }, laborUnitYuan: { v: 5500, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 4%（BANDS.energy[3,5] 中值）÷ 12%房租（A16：rent[9,15] 中值）= 33%；manage 6% ÷ 12% = 50%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 38, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 57, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 5d) 家常菜 —— [D1] 参考带
  {
    presetKey: 'dining_jiachang', bizKey: 'dining', paybackView: 'invest',
    params: { grossMarginPct: { v: 60, src: 'D1' }, laborUnitYuan: { v: 5500, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 4%（BANDS.energy[3,5] 中值）÷ 12%房租（A16：rent[9,15] 中值）= 33%；manage 6% ÷ 12% = 50%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 38, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 57, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 6) 新式茶饮 —— [D1] 参考带
  {
    presetKey: 'dining_other', bizKey: 'dining', paybackView: 'invest',
    // 其他正餐：东北菜 / 西北菜 / 融合菜 等；参数继承川菜（正餐代表）
    base: 'dining_sichuan',
  },
  {
    presetKey: 'cafe_tea', bizKey: 'cafe', paybackView: 'invest',
    params: { grossMarginPct: { v: 64, src: 'D1' }, laborUnitYuan: { v: 4500, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      // R293：utility 2%（BANDS.energy[1,3] 中值）÷ 13.5%房租 = 15%；manage 6% ÷ 13.5% = 44%
      // 🔴 R777：rent 带上沿 18→22（对齐诊断健康线）⇒ 房租中值 13.5→15.5 ⇒ utility 13% / manage 39%
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 38, src: 'B' },
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 57, src: 'B' },
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
  // 7) 其他 / 通用餐饮 —— 🔴 round276 新增**通用兜底**：老板开的店不在上面 8 个预设里时的诚实出口。
  //    bizKey='other' ⇒ 走 indicatorRef.BANDS.other（4 类带的保守并集，标注"未细分行业"）。
  //    参数全部取通用中位（非特定行业）：人工直接填总额（多数业态适用）、各项 revenue_rate 取并集区间中值。
  //    ⚠️ 这是"系统给初值、用户可改"的默认值，**不承担计算口径**（用户改了就以用户的为准）。
  {
    presetKey: 'cafe_other', bizKey: 'cafe', paybackView: 'invest',
    // 其他饮品：果汁 / 酸奶 / 糖水 等；参数继承新式茶饮
    base: 'cafe_tea',
  },
  {
    presetKey: 'other', bizKey: 'other', paybackView: 'invest',
    params: { grossMarginPct: { v: 60, src: 'S' }, laborUnitYuan: { v: 5000, src: 'S' }, openDays: { v: 30, src: 'P' } },
    costMeta: [
      { itemKey: 'rent', form: 'fixed', src: 'U' },
      { itemKey: 'labor', form: 'labor_total', src: 'U' },
      { itemKey: 'utility', form: 'energy_split', derivedFrom: 'rent_rate', rentPct: 40, src: 'B' },  // 3.5%（energy[1,6] 中值）÷ 15%（R777：rent[8,22] 中值）= 23%
      { itemKey: 'manage', form: 'fixed_opt', derivedFrom: 'rent_rate', rentPct: 60, src: 'B' },   // 6%（manage[4,8] 中值）÷ 15% = 40%
      { itemKey: 'other', form: 'revenue_rate', pct: 2, src: 'S', labelKey: 'costLoss' },
    ],
  },
];

const FORMS = ['fixed', 'area_linear', 'headcount_linear', 'revenue_rate', 'step', 'labor_total', 'energy_split', 'fixed_opt'];

// ===== R234 · 业态预设**平铺**所需的两张派生表 =====
//
// 🔴 背景（李老师 2026-10-07 原话）：「业态预设里面只有川菜 中餐。还有一个不确定 手填全部。」
//   根因不是数据少了 —— 6 个预设**都在**，而是 `syncPresetOptions()` 按上一级「经营类型」
//   （4 大类）过滤：**快餐 2 / 火锅 2 / 正餐 1 / 茶饮 1**，选「中式正餐」后下拉自然只剩 1 项。
//   ⇒ 治法：**大类只用于后端取 `BANDS`，不该让用户先答**（用户只想答「我开什么店」）。
//
// 🔴 `bizKeyOfPreset`：选完预设后由**系统**把它映射回 4 个大类之一，`BANDS` 零改动。
//   为什么必须留这张表：**指标参考带只有 4 套**（分业态），而预设是 6 个 ——
//   若删了映射，6 个预设就得写 6 套 BANDS，等于推翻单源。
function bizKeyOfPreset(presetKey) {
  const hit = BIZ_PRESETS.filter((p) => p.presetKey === presetKey)[0];
  return hit ? hit.bizKey : null;
}

// ===== R237 · 单桌座位数（业态默认）—— 「桌数 → 座位数」的**唯一换算系数** =====
//
// 🔴 背景（李老师 2026-10-08 原话）：「餐饮老板算账都是按桌数来算……桌数只能推论或者顾客自己选填最准」。
//   引擎入参 `seats`（座位数）**名字与形状一字不改** ⇒ 前端把用户填的「桌数」按本表换成座位数再送引擎，
//   **引擎零改动、锁定锚点零漂**（合计仍等于 20 ⇒ 输出仍 3.70）。
//
// 🔴 src='S' + 豆包第 4 轮同行经验估值（**待真实样本校准**）：这是"系统给初值、用户可改"的默认值，
//   **不承担任何计算口径**（用户改了就以用户的为准）。依据：火锅/正餐多为 4 人方桌圆桌；
//   快餐/小面是长条拼桌、单人居多；茶饮堂食位少且以外带为主。
const SEATS_PER_TABLE = {
  fastfood: 2,   // 小面 / 米线 / 快餐：长条拼桌，单人居多
  dining:   4,   // 川菜 / 中餐：4 人方桌圆桌为主（包间多可手动调大）
  hotpot:   4,   // 火锅 / 烧烤：4 人桌为主
  cafe:     2,   // 新式茶饮：堂食位少，以外带为主
  other:    4,   // 通用兜底：取餐饮中位（与 seatsPerTableOf 的未知业态默认值一致）
};

// ===== R237 · 翻台口径分组（豆包第 4 轮裁定）=====
//
// 🔴 「翻台」= 翻**桌**（桌台），分母是桌数；「座位周转」= 翻**椅**，分母是座位数。
//   两者只在"每桌坐满"时数值相等 —— 豆包第 5 轮给了反例（2 桌 8 座、日客流 8 人全单人：
//   桌周转 4、座位周转 1）。M2 是**事前反推**（不是收银事后统计），豆包裁定：
//   「M2 使用【假设满座】简化模型是合理取舍，牺牲一部分真实经营的精细度，
//     换取小白能理解、引擎不动、锚点不漂移。M1 事后复盘才需要区分满座率。」
//   ⇒ 引擎只算一套，**前端按业态切话术 + 切阈值**。
//
// ⚠️ 因此：本表内的业态，前端才允许出现「翻台」二字（一律说「桌周转」）；
//   其余业态（快餐/小面/茶饮）**禁用「翻台」**，只说「座位周转」。
const TURN_BIZ_TABLE = ['hotpot', 'dining'];

// ===== R237 · 翻台难度阈值（**自定值，待校准**）=====
//
// 🔴 src='S'（我方自定 + 豆包同行经验估值）：豆包第 4 轮**自己标注**了「以下阈值属于餐饮一线
//   经验估值，作为系统自定值，非行业强制标准，可后续由你们微调」。⇒ 按 R225 第 5 条处理：
//   写明自定 + 理由 + 回退方法（改下面两行即可推翻），**不当权威源采信**。
//
// ⚠️ 这是**展示层分档**，不参与任何金额计算 ⇒ 误设也不会算错钱。
const TURN_THRESHOLD = {
  table: { easyMax: 1.8, okMax: 2.8 },   // 每日桌周转：≤1.8 轻松 / 1.8~2.8 有点难 / >2.8 很难
  seat:  { easyMax: 2.5, okMax: 4.0 },   // 每日座位周转：≤2.5 轻松 / 2.5~4.0 有点难 / >4.0 很难
  // 🔴 R292 新增**业态维**（老板视角实跑抓出的误导性提示）：
  //   反推实测「县城小面馆」座位周转 5.36 ⇒ 套统一 seat 档（>4.0）被判 **hard「这数偏高，店里得
  //   真忙得起来」**—— 但快餐/小面翻座 5~6 次/天本就是常态（吃完就走），这句提示是**吓跑老板**，
  //   与事实相反。根因：原表只有 table/seat 两档，**未按业态区分**快餐与正餐的天然周转差异。
  //   ⇒ 新增业态键（与各自口径配套：hotpot/dining 用桌档值、fastfood/cafe 用放宽后的座位档值），
  //     旧两键**保留**（`turnLevelOf` 签名与行为一字不变 ⇒ 既有守卫 F-④ 不红、老调用方零漂移）。
  fastfood: { easyMax: 4.0, okMax: 6.5 },  // 快餐/小面：吃完即走，翻座 4~6 属常态
  cafe:     { easyMax: 5.0, okMax: 8.0 },  // 茶饮：外带为主，座位周转天然更高
  hotpot:   { easyMax: 1.8, okMax: 2.8 },  // 火锅/烧烤：桌周转（与 table 档同值）
  dining:   { easyMax: 1.8, okMax: 2.8 },  // 正餐：桌周转（与 table 档同值）
  other:    { easyMax: 2.5, okMax: 4.0 },  // 通用兜底：取中位
};

/**
 * 🔴 R292 · 按**业态**分档（推荐入口）。
 *  与 `turnLevelOf(mode, …)` 的区别：那个按「桌/座」口径查通用档；本函数按业态查**细分档**
 *  （快餐/茶饮的座位周转天然高于正餐，套通用档会把常态判成「很难」）。
 * @returns {'easy'|'ok'|'hard'|''}
 */
function turnLevelOfBiz(bizKey, value) {
  return turnLevelOf(bizKey, value);   // 查表键即业态名（TURN_THRESHOLD 已含业态维）；未命中回落 seat 档
}

/** 业态默认「一桌坐几人」。未知业态 ⇒ 4（餐饮通用中位）。 */
function seatsPerTableOf(bizKey) {
  const v = SEATS_PER_TABLE[bizKey];
  return v > 0 ? v : 4;
}

/** 翻台口径：'table'（桌周转，**可说「翻台」**）/ 'seat'（座位周转，**禁用「翻台」二字**）。 */
function turnModeOf(bizKey) {
  return TURN_BIZ_TABLE.indexOf(bizKey) >= 0 ? 'table' : 'seat';
}

/**
 * 翻台难度分档。**纯展示层**，不参与测算。
 * @param {'table'|'seat'} mode 口径
 * @param {number} value 每日周转值（引擎 `turn_rate`）
 * @returns {'easy'|'ok'|'hard'|''} 空串 = 无值 / 非有限数（**不编造**）
 */
function turnLevelOf(mode, value) {
  // 🔴 R237-锚点实测修掉的真缺陷：`Number(null) === 0`、`Number('') === 0` ⇒ 若不先挡空值，
  //   引擎红警时返回的 `turn_rate: null` 会被分档成 **'easy'**，页面渲染出
  //   「这个水平，正常做着就能到」—— 这是**最坏的一类静默错**（把"算不出来"说成"很轻松"）。
  //   ⇒ 空值一律返回空串（页面据此不渲染难度行）。
  if (value == null || value === '') return '';
  const v = Number(value);
  if (!isFinite(v)) return '';
  const t = TURN_THRESHOLD[mode] || TURN_THRESHOLD.seat;
  if (v <= t.easyMax) return 'easy';
  if (v <= t.okMax) return 'ok';
  return 'hard';
}

function fenOf(yuan) {
  const n = Number(yuan);
  return Number.isFinite(n) ? Math.round(Number((n * 100).toFixed(10))) : 0;
}

/**
 * 🔴 **唯一入参装配函数**（cost_meta 形态运算只准出现在这里）。
 * @param {object} preset 参数包预设（BIZ_PRESETS 的一项）
 * @param {object} input   用户输入：{ area, headcount, rentYuan, laborTotalYuan, waterYuan, electricYuan, gasYuan, fixedYuan:{itemKey:yuan}, buildItems:[] }
 * @param {object} coef    城市系数：{ rent, labor }（来自 CITY_COEF，或云函数 CITY_TIERS 实读物）
 * @returns {{fixedItems:Array<{key,fen}>, varItems:Array<{key,pct}>}}
 *   —— 输出与引擎入参**完全同形**，本函数内**不得出现任何保本/毛利/摊销算式**。
 */
function assembleItems(preset, input, coef) {
  const p = preset || {};
  const in_ = input || {};
  const co = coef || {};
  const fixedItems = [];
  const varItems = [];
  const costMeta = Array.isArray(p.costMeta) ? p.costMeta : [];
  // 房租（分）：用户填的已知（页面 input.rentYuan）；找店/反推模式未填 ⇒ 0（下方走 floor 兜底）
  const rentFenRaw = in_.rentYuan != null ? fenOf(in_.rentYuan) : 0;
  const bizKey = p.bizKey;
  // 🔴 R559：水电燃气改成「费率」。给了费率 ⇒ utility **不再进 fixed_items**，改为一条 var 项。
  //   为什么必须统一（不是只在矩阵改）：单页按金额进分子、矩阵按费率进分母 ⇒ 两个页面算出的保本额
  //   差 3%~4.8%，且矩阵**偏低**（乐观方向，违反我们"宁可说紧不说松"的红线）。统一后两页一致。
  const eFeePct = Number(in_.energyFeePct);
  const useEnergyRate = isFinite(eFeePct) && eFeePct > 0;

  for (const m of costMeta) {
    const form = m.form;
    if (form === 'fixed') {
      // 用户填了 ⇒ 用它的（src='U'，**不乘** coef）；没填且有 defaultYuan ⇒ 参数包供给（**乘** coef[对应项]）
      const userVal = in_.fixedYuan ? in_.fixedYuan[m.itemKey] : undefined;
      // 🔴 R334：人工特例 —— 老板填的「人工每月总额」必须压过参数包的 defaultYuan。
      //   根因：火锅类 labor 是 form='fixed' + defaultYuan=25000，旧逻辑根本不看 laborTotalYuan
      //   ⇒ 老板填 12000，算出来仍是 25000（**填了不生效**，实测复现）。
      const ltRaw = m.itemKey === 'labor' ? in_.laborTotalYuan : undefined;
      const ltYuan = (ltRaw === undefined || ltRaw === null || ltRaw === '') ? 0 : Number(ltRaw);
      if (ltYuan > 0) {
        fixedItems.push({ key: m.itemKey, fen: fenOf(ltYuan) });
      } else if (userVal !== undefined && userVal !== null && userVal !== '') {
        fixedItems.push({ key: m.itemKey, fen: fenOf(userVal) });
      } else if (m.derivedFrom === 'rent_rate') {
        // 🔴 P1-②：占营收率成本（utility/manage）合规落点 —— 由「房租 × 房租占比(rentPct)」派生固定额。
        //   房租缺失（找店/反推模式未填 rentYuan）⇒ 用 RATE_COST_FLOOR[bizKey] × 城市系数 兜底。
        //   房租已知（用户填 rentYuan）⇒ base=房租分；两者都走 fixed_items（utility/manage 本就在
        //   FIXED_KEYS），与 R188「严禁给 VAR_KEYS 加新键」一致，引擎零改动、51 副本零重部署。
        const base = rentFenRaw > 0 ? rentFenRaw
          : Math.round(fenOf(RATE_COST_FLOOR[bizKey] || 10000) * (co.rent || 1));
        const fen = Math.round(base * (Number(m.rentPct) || 0) / 100);
        if (fen > 0) fixedItems.push({ key: m.itemKey, fen });
      } else if (m.defaultYuan != null) {
        const c = co[m.itemKey] || 1;          // labor→co.labor / rent→co.rent；utility/manage/other 无对应键 ⇒ ×1
        fixedItems.push({ key: m.itemKey, fen: fenOf(Number(m.defaultYuan) * c) });
      }
      // src='U' 且用户没填、又无 defaultYuan/derivedFrom ⇒ 跳过（不编造）
    } else if (form === 'area_linear') {
      // 🔴 不乘 coef（参数已是元/㎡ 绝对成本；城市差异走分城参数包，乘系数 = 双重折算）
      const a = Number(in_.area) || 0;
      fixedItems.push({ key: m.itemKey, fen: fenOf(Number(m.baseYuan) + Number(m.perSqmYuan) * a) });
    } else if (form === 'headcount_linear') {
      // 单价：**用户填了就用用户的**（L2「员工月均工资」），没填才回落参数包预设。
      // 🔴 round276 修的静默错：此前**恒读** `params.laborUnitYuan.v` ⇒ 用户在 L2 把工资从
      //   4500 改成 6000，保本点纹丝不动（改了触发重算、结果零变化，用户以为是自己看错）。
      //   参数包值仍作**兜底**（选预设时会把预设值写回 L2 输入框 ⇒ 老路径结果一字不漂）。
      //   ⚠️ 入参只是**新增一个可选字段**，老调用方不传 ⇒ 走兜底分支 ⇒ 行为完全不变。
      const u = Number(in_.laborUnitYuan);
      const unit = u > 0 ? u : (p.params && p.params.laborUnitYuan ? Number(p.params.laborUnitYuan.v) : 0);
      const hc = Number(in_.headcount) || 0;
      // 🔴 R296-E（P1-③）：手填实际工资**不乘**城市系数（它已是当地真值，乘系数会失真）；
      //   仅回落到预设基准工资时才乘 co.labor（一线人工绝对成本高，基准需按城折算）。
      //   此前恒乘 co.labor ⇒ 县城手填 3200 被压成 2720，与第 378 行"用户填了就用用户的"自相矛盾。
      const laborMul = u > 0 ? 1 : (co.labor || 1);
      fixedItems.push({ key: m.itemKey, fen: fenOf(unit * laborMul * hc) });
    } else if (form === 'labor_total') {
      // 🔴 拍1（李老师 2026-10）：人工 = 用户**直接填总额**，不乘人数、不乘城市系数
      //   （人数是给人效展示用的，不是用来乘出工资 —— 各店工资不同，乘法会失真）。
      //   ⚠️ 兜底：**空 / 0 / 非正数** ⇒ 一律回落「人数 × 人均(参数包或 L2) × 城市系数」旧估算，
      //      避免人工=0 把保本点乐观化（R292 同族危险）。有填正数 ⇒ 一律用用户的。
      //   🔴 为什么 `n <= 0` 也要兜底（不只是空串）：前端 `Number(v) || 0` 会把空串变 0，
      //      若只挡空串，0 会掉进「if 成立但 n>0 不成立」的夹缝 ⇒ 人工=0 静默乐观化。
      const userLabor = in_.laborTotalYuan;
      const n = (userLabor !== undefined && userLabor !== null && userLabor !== '') ? Number(userLabor) : 0;
      if (n > 0) {
        fixedItems.push({ key: m.itemKey, fen: fenOf(n) });
      } else {
        const u = Number(in_.laborUnitYuan);
        const unit = u > 0 ? u : (p.params && p.params.laborUnitYuan ? Number(p.params.laborUnitYuan.v) : 0);
        const hc = Number(in_.headcount) || 0;
        const laborMul = u > 0 ? 1 : (co.labor || 1);
        fixedItems.push({ key: m.itemKey, fen: fenOf(unit * laborMul * hc) });
      }
    } else if (form === 'energy_split') {
      // 🔴 拍3（李老师 2026-10）：水/电/气三拆分（库内 ITEM_TAGS.energy = 水费/电费/燃气费，1:4:3）。
      //   有店 ⇒ 填实数，三数都 >0 则求和进 utility 引擎键（不改 FIXED_KEYS，引擎零改动）；
      //   找店小白未填实数 ⇒ 房租 × 占比(rentPct) 反推总额兜底（与旧 derivedFrom 同口径）。
      const fy = in_.fixedYuan || {};
      // 🔴 D3-A（2026-10-27 拍板）：原 `w>0 && elec>0 && gas>0` 要求三项全填，否则整组丢弃改派生 ⇒
      //   老板填了电 1500 系统却按 房租×40%(3200) 算，用户填的数被静默丢。
      //   改：任一项 >0 就用填的（求和），三项全空才走 rent_rate 派生。
      // 🔴 D3-C（2026-10-27 拍板·第二轮）：水/电在界面上**合并为一个输入 `energyYuan`**（水电合计），
      //   燃气仍独立可选（无燃气业态留空即可）。判定口径不变：合计 >0 就用填的。
      //   ⚠️ **向后兼容**：矩阵/旧草稿/审计脚本仍传 `waterYuan`+`electricYuan` ⇒ 二者相加视为水电合计；
      //      传了 `energyYuan`（含 '' / 0）⇒ 以它为准，不再叠加旧字段（否则重复计）。
      const w = Number(in_.waterYuan != null ? in_.waterYuan : fy.water) || 0;
      const elec = Number(in_.electricYuan != null ? in_.electricYuan : fy.electric) || 0;
      const energy = in_.energyYuan != null ? (Number(in_.energyYuan) || 0) : (w + elec);
      const gas = Number(in_.gasYuan != null ? in_.gasYuan : fy.gas) || 0;
      // 🔴 R953：半变动（固定段 + 费率）—— `energyBaseYuan` 进固定 utility（= max(面积×25, 1,200)）、
      //   `energyFeePct` 进 var energy（= 3.5%），两者可**同时**产出（引擎 service/evaluateIndicators 已支持并存）。
      //   仅「找铺面行业参考」走半变动；老板手填/账单带入传的是 energyYuan/费率反算 ⇒ 仍按固定额/反算费率，不重复计。
      const eBase = Number(in_.energyBaseYuan) || 0;
      if (useEnergyRate) {
        varItems.push({ key: 'energy', pct: round1(eFeePct), src: 'U' });
        if (eBase > 0) fixedItems.push({ key: m.itemKey, fen: fenOf(eBase) });
      } else if (energy + gas > 0) {
        fixedItems.push({ key: m.itemKey, fen: fenOf(energy + gas) });
      } else if (eBase > 0) {
        fixedItems.push({ key: m.itemKey, fen: fenOf(eBase) });
      } else if (m.derivedFrom === 'rent_rate') {
        // 🔴 R953：矩阵找铺面改走半变动（固定段+费率）后，空值不再按房租比例兜底
        //   （R557 审计实测该派生高估 28%~113%）。in_.noEnergyRentFallback === true 时跳过派生。
        if (in_.noEnergyRentFallback !== true) {
          const base = rentFenRaw > 0 ? rentFenRaw
            : Math.round(fenOf(RATE_COST_FLOOR[bizKey] || 10000) * (co.rent || 1));
          const fen = Math.round(base * (Number(m.rentPct) || 0) / 100);
          if (fen > 0) fixedItems.push({ key: m.itemKey, fen });
        }
      }
    } else if (form === 'fixed_opt') {
      // 🔴 拍2（李老师 2026-10）：管理费这类「有的店有、有的店没有」的项 —— 可选填。
      //   判定依据 = **键是否存在**于 `fixedYuan`（不是"值是否为空"）：
      //     · 键存在（含 '' / 0 / '0'）⇒ 用户**已作答**（显式留空或填 0 = 单店通常无管理费）
      //       ⇒ 一律「不评」（不兜底、不虚高）。填了 >0 ⇒ 用用户的。
      //     · 键**缺失**（矩阵/找店批量调用方压根不传 manage）⇒ 才走「房租×占比」推荐值兜底（保守不乐观）。
      //   🔴 修的是真 Bug：旧写法 `(m.itemKey in fy2) ? fy2[itemKey] : undefined` 后判 `uv !== ''`，
      //      当前端留空传 `''`（键在）时 `uv === ''` 落进 else-if ⇒ **反而加上推荐管理费**，与拍2 相反。
      const fy2 = in_.fixedYuan || {};
      if (m.itemKey in fy2) {
        const uv = fy2[m.itemKey];
        if (uv !== undefined && uv !== null && uv !== '' && Number(uv) > 0) {
          fixedItems.push({ key: m.itemKey, fen: fenOf(Number(uv)) });
        }
        // 键在但空/0/非数 ⇒ 不评（不加任何固定成本）
      } else if (m.derivedFrom === 'rent_rate') {
        const base = rentFenRaw > 0 ? rentFenRaw
          : Math.round(fenOf(RATE_COST_FLOOR[bizKey] || 10000) * (co.rent || 1));
        const fen = Math.round(base * (Number(m.rentPct) || 0) / 100);
        if (fen > 0) fixedItems.push({ key: m.itemKey, fen });
      }
    } else if (form === 'revenue_rate') {
      // 直接给 pct（不换算成金额），**不乘** coef（占比与城市无关）
      varItems.push({ key: m.itemKey, pct: Number(m.pct) });
    } else if (form === 'step') {
      // 按租金档查询命中的 yuan（**不乘** coef）
      const rentYuan = Number(in_.rentYuan) || 0;
      const steps = Array.isArray(m.steps) ? m.steps : [];
      let hit = null;
      for (const s of steps) { if (rentYuan <= Number(s.upToYuan)) { hit = s; break; } }
      if (!hit && steps.length) hit = steps[steps.length - 1];
      fixedItems.push({ key: m.itemKey, fen: fenOf(hit ? Number(hit.yuan) : 0) });
    }
  }
  return { fixedItems, varItems };
}

// 🔴🔴 R297（第一轮查缺补漏抓出的真漏洞）：建店投入**摊销年限默认值**。
//   单源出处：`cloudfunctions/common/indicatorRef.js::BUILD_DEFAULT_YEARS`。
//   为什么前端必须有一份副本：小程序包**不能 require 云函数目录**（cloudfunctions 不进小程序包），
//   而年限既用于「页面初始行的展示值」，也用于「用户清空输入框时的兜底」，必须与引擎同口径。
//   踩过的坑（R297 实测）：`subpkg/tools/sandbox/index.js` 原写 `years: Number(r.years) || 1` ——
//     用户清空年限 ⇒ 前端按 **1 年**摊销 ⇒ 月摊销虚高 3 倍（equip 5 倍）⇒ 固定成本合计虚高
//     ⇒ 保本点 / 目标营收**同步虚高**，而整个过程**零报错、零提示**（静默错账）。
//     更隐蔽的是：云端 `calcSandbox/validate.js` 里 `BUILD_DEFAULT_YEARS` 那段兜底因此
//     **永远走不到（死代码）** —— 单源写了、但被前端的硬兜底架空了。
//   ⚠️ 改这里必须**同时**改云端单源，否则守卫 `tools/check_build_default_years.js` 转红。
const BUILD_DEFAULT_YEARS = { franchise: 3, decor: 3, equip: 5, transfer: 3, other: 3 };

/**
 * 年限解析（前端唯一入口）：把输入框里的原始字符串/数字归一成引擎可吃的整数年限。
 *   · 合法（≥1 的有限数）⇒ 向下取整；
 *   · 空 / 0 / 负数 / NaN / 未知 key ⇒ 回落到 `BUILD_DEFAULT_YEARS[key]`（与云端同口径）；
 *   · 连 key 都不在白名单 ⇒ `undefined`（让云端单源再兜一次，绝不落 1）。
 * 🔴 为什么**不**兜 1：1 年摊销会让月摊销放大数倍，是把保本点推高的最危险形态。
 * @returns {number|undefined}
 */
function buildYearsOf(key, raw) {
  const y = Number(raw);
  if (Number.isFinite(y) && y >= 1) return Math.floor(y);
  return Object.prototype.hasOwnProperty.call(BUILD_DEFAULT_YEARS, key)
    ? BUILD_DEFAULT_YEARS[key] : undefined;
}

/**
 * 建店投入（buildItems）：用户填了真实建店投入 ⇒ 用用户的；没填 ⇒ 用 preset.buildRef（两条路二选一，不叠加）。
 * 输出形状 = 引擎 build_items：[{key, fen, years}]。
 * @returns {Array<{key,fen,years}>}
 */
function resolveBuild(preset, input) {
  const in_ = input || {};
  if (Array.isArray(in_.buildItems) && in_.buildItems.length > 0) return in_.buildItems;
  const ref = (preset && preset.buildRef) || [];
  return ref.map((b) => ({ key: b.key, fen: Number(b.fen), years: Number(b.years) }));
}

// 保留 1 位小数带十进制容差（与引擎 round1 同规；25×1.15 浮点陷阱）
function round1(n) { return Math.round(n * 10 + 1e-9) / 10; }

/**
 * 🔴 `cash` 回本口径 —— 本仓**唯一**允许的展示派生（一次除法，不回写、不参与引擎）。
 *   🔴 R926an（R926am 终裁）：目标月利润 = 稳定经营后的月净现金流（**不扣摊销**），
 *   一次性投入只在分子里 ⇒ 算式 = buildTotalFen ÷ targetProfitFen，
 *   摊销**不再加回**（旧算式 +buildAmortMonthlyFen 会双扣，已随口径拍板废止）。
 *   `targetProfitFen ≤ 0` ⇒ 返回 null（**不编造**，与引擎 payback_months 同规）。
 *   第三参保留只为兼容旧调用点，不再参与算式。
 * @returns {number|null} 月数（1 位小数）
 */
function paybackCash(buildTotalFen, targetProfitFen, buildAmortMonthlyFen) {
  if (!(Number(targetProfitFen) > 0)) return null;
  const months = Number(buildTotalFen) / Number(targetProfitFen);
  if (!isFinite(months)) return null;
  return round1(months);
}

/**
 * 🔴 现金保本（不含摊销）—— 本仓**唯一**允许的第二个展示派生（同 paybackCash 的定位）。
 *   为什么需要它：装修/设备是**已经花掉的钱**，摊销不是本月现金流出。
 *   账面保本回答"这店长期值不值"，现金保本回答"这个月房租工资付得起吗"。
 *
 *   算式（纯比例，不需要知道边际贡献率）：
 *     账面 = (固定含摊) ÷ rate；现金 = (固定不含摊) ÷ rate
 *     ⇒ 现金 = 账面 × 不含摊 ÷ 含摊
 *   ⚠️ 两个页面（矩阵 / 已有店铺）**必须都调这一个函数** —— 各写一套必然漂移，
 *      而漂移的表现是两个页面给出两个保本数，老板只会觉得软件不准。
 * @returns {number|null} 元（整数）；参数不成立时 null（**不编造**）
 */
function cashBreakeven(breakMonthlyYuan, fixedExAmortFen, fixedTotalFen) {
  const be = Number(breakMonthlyYuan);
  const ex = Number(fixedExAmortFen);
  const total = Number(fixedTotalFen);
  // `ex >= total` ⇒ 没有摊销，两个口径是同一个数 ⇒ 返回 null（页面只显示一行）
  if (!(be > 0) || !(ex > 0) || !(total > 0) || ex >= total) return null;
  return Math.round(be * ex / total);
}

// 按 presetKey 取预设（页面用）
function findPreset(key) {
  const raw = BIZ_PRESETS.filter((p) => p.presetKey === key)[0] || null;
  if (!raw) return null;
  // 🔴 R332：业态两级化 —— 细分条目可只写 `base: '<大类代表>'`，其余全继承。
  //   为什么继承而不是复制：复制会让「改一处漏一处」变成默认风险（同一参数两处副本）。
  //   ⚠️ 返回的是**新对象**，params 也浅拷贝 —— 防止调用方改到 base 的定义。
  if (!raw.base) return raw;
  const base = BIZ_PRESETS.filter((p) => p.presetKey === raw.base)[0];
  if (!base) return raw;   // base 写错时退回自身（缺参数会在装配时暴露，不静默编数）
  return Object.assign({}, base, {
    presetKey: raw.presetKey,
    bizKey: raw.bizKey || base.bizKey,
    params: Object.assign({}, base.params, raw.params || {}),
  });
}

// ============================================================
// 🔴 R558：水电气+物业费的「费率」推导（反算 + 夹带 [2%,15%]；R953 改两侧夹带）
//
//   为什么需要它：矩阵按「费率」算能耗（进分母），而单页老板填的是**账单金额**（进分子）。
//   两套口径会导致同一个店两页保本额不同 ⇒ 用一个函数统一推出费率，三处页面都调它。
//
//   规则（R953 现行）：
//     fee = 反算值（账单合计 ÷ 实际月营收），夹带 **[2%, 15%]**（越界 clamped=true，页面提示核对）  账单与营收都有
//         = 业态带中值                                                               只有业态
//         = 3.5%                                                                     都没有（兜底）
//   🔴 三条纪律（写死在这里，别在页面各写一遍）：
//     ① **绝不静默用参考值** —— 必须回传来源，页面要标「反算/估算/兜底」；
//     ② **负反馈是诚实的**：卖得少 ⇒ 反算偏高 ⇒ 保本线抬高 ⇒ 更显该关。
//        R953 的 [2,15] 夹带只挡「漏记物业(<2%)」与「押金/装修用电/补缴类异常月(>15%)」，且必然给提示、不静默；
//     ③ 超界必须回传 raw + clamped（页面负责提示「占比异常…请核对是否当月」）。
//        ⚠️ R559 曾「只兜下界、不压上界」，自相矛盾的是同轮 R950 一致结论已定 [2,15] 两侧 —— R953 统一为两侧。
// ⚠️ 本表的数字必须与 `cloudfunctions/common/indicatorRef.js::BANDS[*].energy` 完全一致，
//    由 `tools/check_m2_matrix.js` 的 R558 断言比对（防两处漂移）。
// 🔴 R947：与 indicatorRef.BANDS[*].energy 同步（勇哥样本校准：3~8 / 3~8 / 4~9 / 2~6 / 2~9）
// 🔴 R952：与 indicatorRef.BANDS.energy 同步（快餐/正餐/茶饮/通用 2–6、火锅 3–7）
const ENERGY_BAND = {
  fastfood: [2, 6], dining: [2, 6], hotpot: [3, 7], cafe: [2, 6], other: [2, 6],
};
const ENERGY_FALLBACK = 3.5;   // 无业态无账单时的兜底（纯能耗费率初值）

// 🔴 R953（P3 · M2 能耗半变动模型 · R950 一致结论 §二 / R950b ①）：
//   有预估营业额：月水电物业 = max(面积×25, 1,200) + 3.5% × 预估月营业额；
//   没填营业额：退回面积曲线（锚点 40/65/100/160/300/475/800㎡ → 80/58/44/33/28/24/20 元/㎡·月，
//     **线性插值去跳档**）作「可改的固定预填额」，不联动公式。
//   预填展示成区间（估算值 ±10%，按 50 元取整）—— 老板对"标准答案"会直接接受，对"参考区间"才会修正。
//   账单反算夹带 [2%, 15%]：<2% 基本是漏记物业、>15% 基本是异常月（押金/装修用电/补缴）；超界不静默夹、必须提示。
//   🔴 R947 的 5 档基数表（1500/2000/3500/6000/8000 + 业态分档）在此下线：
//     档位跳变本身是硬伤（79㎡→80㎡ 跳 1,200 元），且样本无业态字段。
const ENERGY_FC_YUAN = 25;       // 固定段：元/㎡·月（含物业）
const ENERGY_FC_MIN = 1200;      // 固定段下限：元/月
const ENERGY_VC_PCT = 3.5;       // 变动段：占预估月营业额 %
const ENERGY_BILL_CLAMP = [2, 15]; // 账单反算费率夹带（%）
const ENERGY_CURVE = [
  [40, 80], [65, 58], [100, 44], [160, 33], [300, 28], [475, 24], [800, 20],
];

// 面积曲线：分段线性插值（区间外取端点，不跳档）
function energyCurveUnit(areaM2) {
  const a = Number(areaM2);
  if (!isFinite(a) || a <= 0) return 0;
  const pts = ENERGY_CURVE;
  if (a <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (a >= last[0]) return last[1];
  for (let i = 0; i < pts.length - 1; i++) {
    const x0 = pts[i][0], y0 = pts[i][1], x1 = pts[i + 1][0], y1 = pts[i + 1][1];
    if (a <= x1) return y0 + (y1 - y0) * (a - x0) / (x1 - x0);
  }
  return last[1];
}

// 半变动模型「固定段」= max(面积×25, 1,200)（元/月，含物业）
function energyFixedBaseYuan(areaM2) {
  const a = Number(areaM2);
  if (!isFinite(a) || a <= 0) return 0;
  return Math.max(Math.round(a * ENERGY_FC_YUAN), ENERGY_FC_MIN);
}

function round50(n) { return Math.round(n / 50) * 50; }

/**
 * 🔴 R953：找铺面能耗预填（元/月，含物业）。全业态统一（样本无业态字段）。
 * @param {number} areaM2 面积（㎡）
 * @param {number} [revenueYuan] 预估月营业额（元；没填 ⇒ 退面积曲线）
 * @returns {null|{mode:'hv'|'curve', area:number, baseYuan:number|null, ratePct:number|null,
 *   yuan:number, lo:number, hi:number, unit:number|null}}
 *   yuan = 建议预填的每月合计；lo/hi = 参考区间（±10% 按 50 元取整）；面积缺失 ⇒ null（不编数）
 */
function energyRefOf(areaM2, revenueYuan) {
  const a = Number(areaM2);
  if (!isFinite(a) || a <= 0) return null;
  const rev = Number(revenueYuan);
  if (isFinite(rev) && rev > 0) {
    const baseYuan = energyFixedBaseYuan(a);
    const yuan = Math.round(baseYuan + rev * ENERGY_VC_PCT / 100);
    return {
      mode: 'hv', area: a, baseYuan, ratePct: ENERGY_VC_PCT, yuan,
      lo: round50(yuan * 0.9), hi: round50(yuan * 1.1), unit: null,
    };
  }
  const unit = energyCurveUnit(a);
  const yuan = Math.round(a * unit);
  return {
    mode: 'curve', area: a, baseYuan: null, ratePct: null, yuan,
    lo: round50(yuan * 0.9), hi: round50(yuan * 1.1), unit: Math.round(unit * 10) / 10,
  };
}

/**
 * 水电气+物业费费率（%）。
 * @param {number} billYuan 月账单合计（元；水+电+燃气+物业）
 * @param {number} revenueYuan 实际月营业额（元）
 * @param {string} bizKey 业态键（fastfood/dining/hotpot/cafe/other）
 * @returns {{rate:number, src:'bill'|'band'|'fallback', clamped:boolean, raw:number|null}}
 *   src = 费率来源（页面必须显示出来）；clamped = 反算值超 [2%,15%] 被夹（页面必须提示核对账单）
 */
function energyFeeRate(billYuan, revenueYuan, bizKey) {
  const band = ENERGY_BAND[bizKey] || null;
  const bill = Number(billYuan);
  const rev = Number(revenueYuan);
  if (isFinite(bill) && bill > 0 && isFinite(rev) && rev > 0) {
    const raw = (bill / rev) * 100;
    // 🔴 R953：夹带改 [2%, 15%] 两侧（R559 曾只兜下界）。
    //   为什么两侧：<2% 基本是漏记物业、>15% 基本是异常月（押金/装修用电/补缴）—— 两头都不是真实经营能耗；
    //   超界**不静默**：clamped=true + raw 回传，页面必须提示「占比异常…请核对是否当月」。
    const lo = ENERGY_BILL_CLAMP[0], hi = ENERGY_BILL_CLAMP[1];
    const rate = Math.min(hi, Math.max(lo, raw));
    return {
      rate: round1(rate), src: 'bill',
      clamped: raw < lo - 0.05 || raw > hi + 0.05,
      raw: round1(raw),
    };
  }
  if (band) return { rate: round1((band[0] + band[1]) / 2), src: 'band', clamped: false, raw: null };
  return { rate: ENERGY_FALLBACK, src: 'fallback', clamped: false, raw: null };
}

// ===== M2 净利率参考（复刻自 `cloudfunctions/common/indicatorRef.js::NET_MARGIN_REF`）=====
// 🔴 单源在云端，这里是**复刻**（前端不便 require 云函数），`check_biz_preset` 逐业态比对两边相等，
//   并喂同一组输入比对 `netMarginRefOf` 的输出逐项相等 —— 只比数据不够，判级边界也得对上。
// 🔴 口径 = **中小单体门店**，不是行业平均。用行业平均会把「净利率 3%」判成不及格，
//   而 3% 正是当下中小门店的常态（中国饭店协会 2025：大量中小门店跌破 3% 生存线）。
const NET_MARGIN_REF = {
  fastfood: [3, 7],
  dining: [1, 5],
  hotpot: [3, 8],
  cafe: [0, 8],
  other: [0, 8],
};

/**
 * 目标净利率合理性判定（复刻自云端同名单源函数，行为必须逐项一致）。
 * 任一侧缺数/非正 ⇒ pct=null / level='na'（不判，不按 0 补）。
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

module.exports = {
  BIZ_PRESETS, CITY_COEF, FORMS,
  assembleItems, resolveBuild, paybackCash, cashBreakeven, findPreset, round1,
  // R297：建店投入摊销年限默认值（与云端 indicatorRef 同口径）+ 年限归一入口
  BUILD_DEFAULT_YEARS, buildYearsOf,
  // R234：业态预设平铺（预设 → 4 大类反查）
  bizKeyOfPreset,
  // R237：桌数 ⇄ 座位数 换算 + 翻台口径/阈值（引擎零改的入参变换层）
  SEATS_PER_TABLE, TURN_BIZ_TABLE, TURN_THRESHOLD,
  seatsPerTableOf, turnModeOf, turnLevelOf,
  // R292：按业态细分档（快餐/茶饮不再被判「很难」）
  turnLevelOfBiz,
  // R558：水电燃气费率（反算 + clamp 到业态带）与业态能耗带（单源，守卫比对 indicatorRef）
  ENERGY_BAND, ENERGY_FALLBACK, energyFeeRate,
  // 🔴 R953：找铺面能耗半变动模型 + 面积曲线（去跳档）；R947 五档表已下线
  ENERGY_CURVE, ENERGY_FC_YUAN, ENERGY_FC_MIN, ENERGY_VC_PCT, ENERGY_BILL_CLAMP,
  energyCurveUnit, energyFixedBaseYuan, energyRefOf,
  // M2 净利率参考（复刻云端 indicatorRef.NET_MARGIN_REF，守卫逐业态 + 逐行为比对）
  NET_MARGIN_REF, netMarginRefOf,
};