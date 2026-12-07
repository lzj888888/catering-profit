// utils/units.js —— 「采购单位 / 用量单位」的单源（round149）
//
// 起因（李老师 2026-09-26 真机反馈 + 参考图）：店里的原料**采购按一种单位、做菜按另一种单位**
//   —— 牛腩按「斤/千克」买、菜谱按「克」写；油按「升」买、按「毫升」用。
//   参考产品的做法是：采购单位、用量单位**各自可选**，系统负责换算。
//
// 🔴 红线：**引擎口径一字不改**。
//   净料单位成本 = round4(采购单价 ÷ 换算系数 ÷ (出成率/100))（万分之一元/克），
//   明细成本 = Σ(用量 × 净料单位成本) —— 这两条公式在 5 份 service.js 里，本文件**不碰**。
//   本文件只做两件事：
//     ① 给出「采购单位 → 建议换算系数」的映射（换算系数仍是用户在原料档案页可改的一个数）；
//     ② 给出「用量单位 → 基准单位(克)」的倍率，供**录入层**做入参变换。
//   ⇒ 引擎拿到的永远是「克 + 万分/克」，单位切换只发生在录入层（入参变换，非引擎改动）。
//
// ⚠️ 数值单源：本文件是单位倍率的**唯一**声明处；页面不得再抄一份表。
//   守卫 tools/check_unit_convert.js 反查「页面里出现单位倍率字面量」即判红。

// 采购单位建议池（**只许追加，不许删改**：旧原料档案里存的是自由文本，
//   删掉一个值会让老数据在 chips 上找不到对应项 —— 与 dishCats 同族纪律）。
// round151：追加「两」（调料按两买很常见；与参考产品实测池对齐）。顺序 = chips 展示序，按计量族聚拢。
// round155：追加「公斤」（**倍率/族表本来就认它**，只是没放进可选池 ⇒ 老板按"20 公斤"说的时候
//   在 chips 里只找得到「千克」，得自己拐个弯）与「件」（李老师原话「很多采买都是一件为单位，
//   一件多少公斤 一件多少钱」⇒「件」是整包采买的**主语**，池里没有它时整包口径无处落）。
//   ⚠️ 这两个字加进来必须有 QTY_FACTOR + UNIT_FAMILY 的对应项，否则守卫 L3 覆盖判据立刻转红。
// 🔴 R896e（李老师实测「面粉按袋、八角按盒、油按罐」）：补 袋/盒/罐 —— 这三种是餐饮最常见的包装单位之一，
//   池里没有它们 ⇒ 批量导入直接判红「单位不在可选池」，老板只能改用「件」凑，语义就丢了。
//   ⚠️ 与本文件头两条注释同一纪律：加字必须同时有 QTY_FACTOR + UNIT_FAMILY 对应项，否则 L3 覆盖判据转红。
const PURCHASE_UNITS = ['斤', '两', '千克', '公斤', '克', '毫升', '升', '个', '只', '条', '瓶', '包', '份', '箱', '桶', '件', '袋', '盒', '罐'];

// 1 采购单位 = ? 基准单位（净料口径）。仅作**建议值**：选中单位后自动带出，用户可手改
//   （「箱/桶/件」这类没有通用换算，必须由老板按自家包装填）。
// round151：补「两」= 50。⚠️ 计数族（个/只/条/瓶/包/份/箱/桶）**故意不给建议值** ——
//   一箱装 24 个还是一箱装 6 瓶，只有老板知道，程序不许瞎猜。
const CONVERT_SUGGEST = {
  '斤': 500,
  '两': 50,
  '千克': 1000,
  '公斤': 1000,
  '克': 1,
  '毫升': 1,
  '升': 1000,
};

// 用量单位枚举 = **与采购单位同池**（round151）。
//   ⚠️ 为什么改成同池：原实现只有 ['克','千克','毫升','升'] 4 项 ⇒ 老板「按个买鸡蛋、按个用」
//   「按斤买肉、按斤腌」时**选不出来**，只能被迫换算成克再心算（第 149 轮真机反馈 + 第 151 轮
//   参考产品实测：它就是同一池）。改成 `PURCHASE_UNITS.slice()` 后，两池在**构造上**不可能漂移
//   —— 比"加一条守卫断言两池一致"更强（守卫只能查出漂移，同源则无从漂移）。
const QTY_UNITS = PURCHASE_UNITS.slice();

// 单位 → 基准单位倍率。⚠️ 缺项 fail-soft 返回 1（宁可当基准，也不能算成 1000 倍）。
//   round151 补齐：重量族加 两；计数/包装族一律 **1:1 当量**。
//   ⚠️ 「个 = 1」不是"猜"，是**定义**：引擎以「基准单位」记数，按个买+按个用时 1 个就是 1 个
//      （单价 ¥1.2/个、用量 2 个 ⇒ 成本 ¥2.4 —— 数学上自洽，不需要知道"1 个多少克"）。
const QTY_FACTOR = {
  '克': 1, '千克': 1000, '公斤': 1000, '斤': 500, '两': 50,
  '毫升': 1, '升': 1000,
  '个': 1, '只': 1, '条': 1, '瓶': 1, '包': 1, '份': 1, '箱': 1, '桶': 1, '件': 1, '袋': 1, '盒': 1, '罐': 1,
};

const BASE_UNIT = '克';

// ===== 计量族（round151）=====
// 用途有二：
//   ① 「换算系数」的**基准单位词**随族走 —— 重量族说「1 斤 = 500 克」、体积族说「1 升 = 1000 毫升」、
//      计数族说「1 箱 = 24 个」。改前无论什么单位都写「→克」，按个买的老板直接看不懂。
//   ② 跨族混用时给**提示**（不是拦截）—— 参考产品在这里栽过：采购「个」× 用量「千克」
//      它静默按 1:1 硬算，界面上跳出 ¥6,000,000.00 且**一个字都不提示**（实测）。
//   ⚠️ 口径声明：引擎内部以「基准单位」记数。重量族基准 = 克（引擎红线，一字不改）；
//      体积族按 1 毫升 ≈ 1 克（水/油/酱油密度≈1，既有口径）；计数族基准 = 个（1:1 当量）。
const UNIT_FAMILY = {
  '克': 'weight', '千克': 'weight', '公斤': 'weight', '斤': 'weight', '两': 'weight',
  '毫升': 'volume', '升': 'volume',
  '个': 'count', '只': 'count', '条': 'count', '瓶': 'count',
  '包': 'count', '份': 'count', '箱': 'count', '桶': 'count', '件': 'count',
  '袋': 'count', '盒': 'count', '罐': 'count',
};
const FAMILY_BASE_WORD = { weight: '克', volume: '毫升', count: '个' };

// 未知单位按重量族兜底（引擎基准恒为克 ⇒ 这是最不容易错的方向）
function familyOf(unit) {
  return UNIT_FAMILY[String(unit == null ? '' : unit).trim()] || 'weight';
}

// 该单位的基准单位词（页面文案用；页面不得自己再写一份族表）
function baseWordOf(unit) {
  return FAMILY_BASE_WORD[familyOf(unit)];
}

// 是否跨族（计数族 ↔ 非计数族）。重量↔体积**不算跨族**（既有 1 毫升≈1 克口径，水油通用）；
//   只有"计数"与"计量"之间没有通用换算 ⇒ 那才是需要提示的情形。
function isCrossFamily(a, b) {
  const fa = familyOf(a);
  const fb = familyOf(b);
  if (fa === fb) return false;
  return fa === 'count' || fb === 'count';
}

// 单价折算：¥/采购单位 → ¥/基准单位（手工录入行的「单价单位」用）。
//   非正数原样返回 0（调用方据此判空）；页面禁止自己除倍率。
function priceToBase(price, unit) {
  const n = Number(price);
  if (!isFinite(n) || n <= 0) return 0;
  return n / factorOf(unit);
}

// 用量单位 → 基准单位倍率（未知单位按 1 处理，fail-soft：宁可当克，也不能算成 1000 倍）
function factorOf(unit) {
  const f = QTY_FACTOR[String(unit == null ? '' : unit).trim()];
  return typeof f === 'number' && f > 0 ? f : 1;
}

// 数值 + 单位 → 基准单位(克) 的数量。提交/试算前一律走这里，禁止页面自己乘系数。
// ⚠️ 末位归一到 1e-6：`0.7 × 1000 = 700.0000000000001`（IEEE754），不归一会把这种毛刺
//   写进明细数量里（成本差 1e-13 元虽不影响分位，但落库值脏、且看日志时容易被当成 bug）。
function toBase(qty, unit) {
  const n = Number(qty);
  if (!isFinite(n)) return 0;
  // 🔴 R896nzc（全矩阵交叉测试抓到）：1e-6 会把 0.0001 克这类极小用量直接归零
  //   ⇒ 老板填了数、成本却凭空变 0。提到 1e-9；引擎公式不变，只是不再吞掉有效位。
  return Math.round(n * factorOf(unit) * 1e9) / 1e9;
}

// 采购单位 → 建议换算系数；无建议时返回 null（页面据此决定是否覆盖用户已填的值）
function suggestConvert(unit) {
  const v = CONVERT_SUGGEST[String(unit == null ? '' : unit).trim()];
  return typeof v === 'number' && v > 0 ? v : null;
}

/**
 * 🔴 R896bb（李老师真机反馈「改单位不自动算」）：这个换算系数是不是**系统给的标准值**。
 *
 * 为什么需要它：改采购单位时要不要重算换算，取决于这个系数是谁给的 ——
 *   · 系统按单位建议带出来的（斤=500 / 千克=1000 / 克=1 …）⇒ 老板换了买法，它就该跟着变；
 *   · 老板手填的特殊规格（每箱 20 公斤 ⇒ 20000）⇒ 那是他的真实规格，**绝不能冲掉**
 *     （这条保护是 round155 立的守卫 check_unit_family::L4 在守的）。
 * 只有分得清这两种，才能既"改单位自动算"又不"冲掉老板填的 20 公斤"。
 *
 * ⚠️ 已知边界：如果老板手填的数恰好等于某个建议值（比如手填 500 克，而 500 也是「斤」的建议值），
 *   改采购单位时会被当成标准值重算。这是刻意的取舍 —— 改了采购单位本来就该重算，
 *   且结果会 toast 告知，不是静默改。
 */
function isStandardConvert(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return false;
  for (const k of Object.keys(CONVERT_SUGGEST)) {
    if (CONVERT_SUGGEST[k] === n) return true;
  }
  return false;
}

/**
 * 🔴🔴 R297（第一轮查缺补漏抓出的 M3 真漏洞）：**出成率归一**（前端唯一入口）。
 *
 * 背景：`subpkg/biz/card/edit.js` 的手工行用「单价 ÷ 出成率」算净料单位成本，原写法是
 *   `const y = Number(yieldRate) || 100;`
 * 只兜了 0 / NaN / 空串，**没有上界**。老板填 150（或 200、1000）⇒ 净料成本被 ÷1.5（÷2、÷10）
 * ⇒ **成本被系统性低估、毛利虚高**，而整个过程零报错（静默错账）。
 *
 * 更隐蔽的是：`saveCostCard/validate.js` 里那条 `yield_rate ∈ (0,100]` 的校验
 * **永远走不到** —— 前端只送 `net_unit_cost` 快照，出成率根本不上云 ⇒ 云端守不住
 * （与 R297 建店年限同一族：「单源写了，但被前端架空」的死代码）。
 * ⚠️ 原料档案侧（saveMaterial/validate.js）**有**这条校验，所以那边是「报错」而不是静默错账。
 *
 * @param {string|number} raw 输入框原始值
 * @returns {number|null} 合法出成率（(0,100]）；未填 = 100（不折损，与预填默认值同义）；
 *                        非法 / 越界 = **null**（🔴 不静默回落 100 —— 那等于替老板编一个数）
 */
function yieldRateOf(raw) {
  const s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (s === '') return 100;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null;
  return n;
}

// 单位换算用于「换单位时保住物理量」：1000 克 → 1 千克。
// 返回字符串（与页面输入框的 string 值同型），末尾多余 0 去掉，整数不留小数点。
function convertQtyText(qtyText, fromUnit, toUnit) {
  // 🔴 R896nzc（19×19 全矩阵抓到）：原判据 `n <= 0` 直接原样返回，
  //   而调用方传进来的是**基准量**不是目标单位数 ⇒ `-1 两 → 斤` 基准 -50 被当成 -50 斤，
  //   换完 -25000 克，**差 500 倍**。空串/非数字仍原样返回，负数与 0 必须参与换算。
  const raw = qtyText == null ? '' : String(qtyText).trim();
  if (!raw) return raw;
  const n = Number(raw);
  if (!isFinite(n)) return raw;
  const base = n * factorOf(fromUnit);
  const out = base / factorOf(toUnit);
  const rounded = Math.round(out * 1e9) / 1e9;      // 去浮点毛刺，保住极小用量
  return String(rounded);
}

/**
 * 手工行 → **净料单位成本快照**（`net_unit_cost`，单位「万分之元」= ¥/基准单位 × 10000）。
 *
 * 公式：round( 单价元/基准单位 × 10000 ÷ (出成率/100) )
 *   `priceToBase` 先把「6 元/斤」折成「0.012 元/克」，再除以出成率得净料成本。
 *
 * 🔴 单源（R566）：本函数原为 `subpkg/biz/card/edit.js::manualNetUnitWan` 私有实现，
 *   批量导入页也要把草稿行换成同一快照 ⇒ 若不收归此处就会长出**第二份公式**。
 *   出成率越界一律返回 0（由 `yieldRateOf` 判非法），调用方据此提示，**不静默按 100 算**。
 */
function netUnitWanOf(unitPriceYuan, yieldRate, priceUnit) {
  const p = priceToBase(unitPriceYuan, priceUnit || BASE_UNIT);
  const y = yieldRateOf(yieldRate);
  if (!(p > 0) || y === null) return 0;
  return Math.round((p * 10000) / (y / 100));
}

module.exports = {
  PURCHASE_UNITS,
  CONVERT_SUGGEST,
  QTY_UNITS,
  QTY_FACTOR,
  BASE_UNIT,
  UNIT_FAMILY,
  FAMILY_BASE_WORD,
  factorOf,
  toBase,
  suggestConvert,
  isStandardConvert,
  convertQtyText,
  // round151
  familyOf,
  baseWordOf,
  isCrossFamily,
  priceToBase,
  // R566：单价+出成率 → net_unit_cost 快照（万分之元）。编辑页与批量导入页共用。
  netUnitWanOf,
  // R297：出成率归一（上界校验的唯一入口，防「填 150 ⇒ 成本被 ÷1.5 ⇒ 毛利虚高」）
  yieldRateOf,
};
