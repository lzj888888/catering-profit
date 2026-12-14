// cloudfunctions/getDishReview/service.js —— M3.33 单品毛利复盘 · **纯计算层**（零 db / 零云依赖）
//
// 为什么拆出来（R232f）：本函数原先把「聚合 + 匹配 + 毛利计算 + 排名 + totals」全部内联在
//   `exports.main` 里 ⇒ 算法**无法被独立 require**，因而**环上零判据**。
//   姊妹函数 `importSalesBill` 是本仓的标准形态（index 鉴权 + service 纯算法 + validate），
//   本文件把 getDishReview 对齐到同一形态，让 6 处口径第一次可被机器复算。
//
// 🔴 口径（§2.4 写死，一字不改 —— 与拆分前逐行等价）：
//   单品总物料成本 = 销售份数(qty 整数) × 该卡 total_cost（卡内锁定标准成本，整数分）
//   单品毛利       = 单品营收(amount 整数分) − 单品总物料成本
//   单品毛利率     = 毛利 ÷ 营收（营收为 0 ⇒ 记 0，不产生 NaN/Infinity）
//   排名           = 毛利降序
//   未匹配         = 无同名成本卡的 dish_key ⇒ **单列返回，绝不静默归零**（红线 17）
//   最新版本       = 同 card_code 取 version 最大者（软删由适配层过滤，本层不见软删行）
//
// 🔴 本层**必须**零外部依赖（不 require wx-server-sdk / 不碰 db），否则又变成不可测。
//   名称归一 / 月份格式化由调用方注入（index.js 从 common 单源取），保证单源不扩散。
//
// 🔴 R917 例外说明：菜名→卡号索引也搬到了单源 `common/dishCardIndex.js`。
//   原因见该文件头注（读侧读 aliases、导入预览只读 name ⇒ 两套口径）。
//   这里**不**写 require('../common')（云端不存在该兄弟目录，必 MODULE_NOT_FOUND）；
//   改为 require 同目录**扁平副本** './cx_dishCardIndex'（由 tools/sync_common.js 派生，
//   与单源逐字一致，漂移由 sync --check 判红）—— 这与各云函数 `require('./common')` 同一范式。
//   同时仍允许调用方经 deps.buildDishCardIndex 注入（便于单测替身），注入优先于副本。
'use strict';

let _buildDishCardIndex = null;
try {
  // eslint-disable-next-line global-require
  _buildDishCardIndex = require('./cx_dishCardIndex').buildDishCardIndex;
} catch (e) {
  // 副本缺失（例如只 checkout 了单源目录）：保持 null，由 rankReview 显式抛错 ——
  //   ❌ 不在这里写一份内联兜底：那就又变回「两份实现」，正是本文件要根治的病。
  _buildDishCardIndex = null;
}

/**
 * 核心：把一组销量行聚合 → 匹配成本卡 → 算毛利 → 排名 → 合计（两条路共用，不复制）。
 * @param {Array<{dish_key:string, qty:*, amount:*}>} sales 一组销量行
 * @param {Array<{card_code:string, version:number, name:string, total_cost:*, created_at:*}>} cards 成本卡（全版本）
 * @param {{normalizeDishName:Function, toMonth:Function, lookupCardCode?:Function}} deps 单源注入
 *   `lookupCardCode(dishKey, platform) => card_code|''`（可空）：菜名映射表查询（R253 决策 2）。
 * @returns {{ranked:Array, unmatched:Array, totals:Object}}
 */
function rankReview(sales, cards, deps) {
  const normalizeDishName = deps.normalizeDishName;
  const toMonth = deps.toMonth;

  // ===== 1~2. 取各 card_code 最新版本 + 建「归一名称 → card_code」索引 =====
  // 🔴 R913q（功夫会诊点破的命门 + 李老师「菜名对不上」）：**别名此前存了却从不读 = 死字段**。
  //   现在把别名一并注册进索引（同一 card_code）。
  // 🔴 R917：第 1、2 步**一起收敛到单源** `common/dishCardIndex.js` ——
  //   原先这里自己取最新版本、自己建索引，导入预览 checkCardMatch 又内联一份（只读 name），
  //   两处口径必然分叉（预览说「没卡」，分析页却算得出）。现在两侧共用同一函数，
  //   连「取最新版本」也只剩那一处（两份取法迟早会分叉，比如版本号是字符串时比较规则不同）。
  //   单源内仍是**先到先得 + 记入 dupNames**（后者覆盖前者 = 销量静默算到错的菜上）。
  //   ⚠️ deps.normalizeDishName 由调用方注入（本层必须零外部依赖，故仍走注入）。
  const buildIdx = (deps && deps.buildDishCardIndex) || _buildDishCardIndex;
  if (typeof buildIdx !== 'function') {
    // fail-closed：宁可整单报错，也不许静默退化成「只匹配主名」——
    //   那会让老板以为「我填的别名没用」却又没有任何提示（R913q 之前的原病）。
    throw new Error('[getDishReview] 缺少 buildDishCardIndex（应为 ./cx_dishCardIndex 扁平副本或 deps 注入）');
  }
  const idx = buildIdx(cards, { normalizeDishName });
  const nameToCode = idx.nameToCode;
  const latestByCode = idx.latestByCode;
  const dupNames = idx.dupNames;

  // 未匹配菜名 → 疑似成本卡（给老板「一键确认」用，而不是让他自己一条条挂）
  //   为什么需要：老板把「红烧肉」写成「本店红烧肉」「红烧肉(大份)」这类变体极常见，
  //   而 normalizeDishName 只做 trim+NFKC、**保留括号与修饰** ⇒ 必然落 unmatched。
  //   这里只给**建议**（score 过 0.5 才给），绝不自动匹配 —— 猜错比不猜更伤人。
  const stripDeco = (s) => String(s || '')
    .replace(/[（(][^）)]*[）)]/g, '')      // 去括号内容（规格/备注）
    .replace(/[\s·・\-_—/\\]/g, '');       // 去分隔符
  const suggestFor = (rawName) => {
    const n = normalizeDishName(rawName);
    if (!n) return null;
    const ns = stripDeco(n);
    let best = null;
    for (const [nm, cc] of nameToCode) {
      if (!nm) continue;
      let score = 0;
      const ms = stripDeco(nm);
      // 🔴 顺序很重要：「红烧肉(大份)」与「红烧肉」**只差括号里的规格**，这是最常见的写法差异。
      //   若先按"包含"算长度比 ⇒ 3/7=0.43 被阈值滤掉（实测漏判）。
      //   所以先判"去掉括号/分隔符后是否完全相等"，那才是强信号。
      if (n === nm) score = 1;
      else if (ns && ms && ns.length >= 2 && ns === ms) score = 0.95;   // 只差规格括号/分隔符
      else if (n.length >= 2 && nm.length >= 2 && (n.indexOf(nm) >= 0 || nm.indexOf(n) >= 0)) {
        // 纯包含（如「可乐」⊂「可乐鸡翅」）**故意给低分** —— 那可能是两道不同的菜，不能强推
        score = Math.min(n.length, nm.length) / Math.max(n.length, nm.length);
      } else if (ns && ms && ns.length >= 2 && (ns.indexOf(ms) >= 0 || ms.indexOf(ns) >= 0)) {
        score = 0.6;
      }
      if (score > 0.5 && (!best || score > best.score)) {
        const c = latestByCode.get(cc) || {};
        // 相似度取两位（不是金额 ⇒ 不用 *100 写法，避免撞 money-precision 守卫）
        best = { card_code: cc, name: c.name || nm, score: Number(score.toFixed(2)) };
      }
    }
    return best;
  };

  // ===== 3. 按 dish_key 聚合销量 =====
  // 🔴 R253：聚合桶带上 `platform` —— 映射表唯一键是 (shop_id, platform, external_ref_id)
  //   ⇒ 同一 dish_key 在不同平台可挂不同卡，查表必须带平台，否则跨平台串卡。
  const agg = new Map();
  for (const s of (sales || [])) {
    const k = (s.dish_key == null ? '' : String(s.dish_key)).trim();
    if (!k) continue;                                    // 空 dish_key 跳过（不计入、不报错）
    const a = agg.get(k) || { qty: 0, amountFen: 0, platform: '' };
    a.qty += (Number(s.qty) || 0);
    a.amountFen += (Number(s.amount) || 0);
    // 同 dish_key 跨平台混入时以首个非空平台为准（rankReview 的调用方已按平台分组，正常不会混）
    if (!a.platform) a.platform = (s.platform == null ? '' : String(s.platform)).trim();
    agg.set(k, a);
  }

  // ===== 4. 匹配 + 计算（未匹配单列，不归零）=====
  // 🔴 R253（决策 2）：匹配**先查菜名映射表**，查不到再回落同名归一匹配。
  //   为什么需要映射表：菜名匹配走 `normalizeDishName`（trim + NFKC），**保留规格后缀与括号** ⇒
  //   平台侧写「耙牛肉(小份)」而成本卡叫「耙牛肉」时，两边归一后依然不等 ⇒ 静默落 unmatched。
  //   映射表（shop_dish_mapping）是人工一次性挂钩（平台菜品 → 本地卡），比字符串猜名可靠。
  //   🔴 回落是**必须**的：映射表为空（新店／尚未挂钩）时行为须与改动前**逐行等价**，
  //      否则本次改动会让所有存量用户"忽然全菜不匹配"。
  //   🔴 键用 `dishKey` 而**不是**销量行的 external_ref_id：两者语义不同 ——
  //      销量行 = 'DISH:<platform>:<biz_date>:<dish_key>'（**含日期**，逐日变），
  //      映射表 = 平台侧菜品 ID / dish_key（**稳定**）。用 external_ref_id 作键会天天匹配不上。
  const lookupCardCode = deps.lookupCardCode;            // 可空 ⇒ 无映射表时退化为纯名称匹配
  const ranked = [];
  const unmatched = [];
  // 🔴 R786：卡的成本不可信（全行成本为 0 / 0 元卡）⇒ 不进排名，单列
  const noCost = [];
  // 🔴 R913v（最严审计发现）：qty=0 但有销售额的菜（口味询问/赠品/录入错）原来会进榜 ——
  //   totalCost = qty×成本 = 0 ⇒ 毛利 = 全部销售额 ⇒ 毛利率 100% ⇒ **排第一**。
  //   这是 R786「0 元成本不准进榜」的同类错，只是原因不同（那边是成本缺，这边是没卖）。
  //   现在单列 zeroQty，页面必须说出来（缺数 ≠ 0，红线）。
  const zeroQty = [];
  for (const [dishKey, a] of agg) {
    let cardCode = '';
    if (typeof lookupCardCode === 'function') {
      cardCode = lookupCardCode(dishKey, a.platform) || '';
    }
    if (!cardCode || !latestByCode.has(cardCode)) {
      cardCode = nameToCode.get(normalizeDishName(dishKey)) || '';   // 回落：同名归一（原口径）
    }
    const card = cardCode ? latestByCode.get(cardCode) : null;
    if (!card) {
      unmatched.push({ dish_key: dishKey, name: dishKey, qty: a.qty, amountFen: a.amountFen,
        // R913q：疑似同一道菜的现有卡（score>0.5 才给，只作建议不自动匹配）
        suggest: suggestFor(dishKey) });
      continue;
    }
    // 🔴 R786（交叉审计 F2）：**0 元成本的卡不进排名**。
    //   改前：Number(card.total_cost) || 0 ⇒ 成本 0、毛利 = 营收、毛利率 100%
    //   ⇒ 它会被排在**毛利榜第一**，而四象限直接吃这份 ranked
    //   ⇒ 老板看到一道「明星菜」，实际是没填原料单价。
    //   判据两条取或：① 写入时记的 cost_untrusted（R786 起新卡才有）② total_cost<=0（存量卡兜底）。
    //   为什么不许给 0：0 是「成本是 0 元」的断言，而我们并不知道 —— 缺数 ≠ 0（本仓红线）。
    const untrusted = (card.cost_untrusted === true) || !(Number(card.total_cost) > 0);
    if (untrusted) {
      noCost.push({
        dish_key: dishKey,
        name: card.name || dishKey,
        qty: a.qty,
        amountFen: a.amountFen,
        card_code: cardCode,
        reason: (card.cost_missing && card.cost_missing[0]) || '成本未填全',
      });
      continue;
    }
    // qty<=0 ⇒ 算不出「每份毛利」，不许进榜（否则毛利/毛利率全失真）
    if (!(Number(a.qty) > 0)) {
      zeroQty.push({ dish_key: dishKey, name: card.name || dishKey, qty: Number(a.qty) || 0,
        amountFen: a.amountFen, card_code: cardCode });
      continue;
    }
    const unitCostFen = Number(card.total_cost) || 0;
    const totalCostFen = Math.round(a.qty * unitCostFen);
    const grossFen = a.amountFen - totalCostFen;
    const marginPct = a.amountFen > 0 ? Math.round((grossFen / a.amountFen) * 10000) / 100 : 0;
    ranked.push({
      dish_key: dishKey,
      name: card.name || dishKey,
      card_code: cardCode,
      qty: a.qty,
      amountFen: a.amountFen,
      totalCostFen,
      grossFen,
      marginPct,
      // 🔴 R781：分类目比需要它（主菜跟主菜比，不跨类目）—— 缺省空串走「未分类」组。
      category: card.category == null ? '' : String(card.category),
      snapshot_month: toMonth(card.created_at),
    });
  }
  ranked.sort((x, y) => y.grossFen - x.grossFen);         // 毛利降序

  // ===== 5. 合计（qty/amount 含未匹配；cost/gross 只算已匹配 —— 未匹配无成本可算）=====
  const totals = {
    qty: ranked.reduce((s, x) => s + x.qty, 0) + unmatched.reduce((s, x) => s + x.qty, 0),
    amountFen: ranked.reduce((s, x) => s + x.amountFen, 0) + unmatched.reduce((s, x) => s + x.amountFen, 0),
    costFen: ranked.reduce((s, x) => s + x.totalCostFen, 0),
    grossFen: ranked.reduce((s, x) => s + x.grossFen, 0),
    dishCount: ranked.length,
    unmatchedCount: unmatched.length,
    // R786：成本待补（不进排名、不进四象限）的道数 —— 页面必须说出来，否则「少了 N 道」像丢数据
    noCostCount: noCost.length,
  };

  return { ranked, unmatched, noCost, totals, dupNames, zeroQty };
}

/**
 * 构建堂食单品毛利复盘（platform='pos'）。
 * @param {Array} sales 堂食销量行
 * @param {Array} cards 成本卡（全版本）
 * @param {{normalizeDishName:Function, toMonth:Function}} deps
 * @returns {{dine_in:Array, unmatched:Array, totals:Object}}
 */
function buildDishReview(sales, cards, deps) {
  const { ranked, unmatched, noCost, totals, dupNames, zeroQty } = rankReview(sales, cards, deps);
  return { dine_in: ranked, unmatched, noCost, totals, dupNames: dupNames || [], zeroQty: zeroQty || [] };
}

/**
 * 构建外卖单品毛利复盘（platform !== 'pos'，多平台混合）。
 * 🔴 与堂食**同构**：复用 rankReview，按平台分组各跑一遍，不复制算法。
 * 🔴 zeroAmount 标记：amountFen=0 且 qty>0 的行照常计入排名（确实卖了），但加 `zeroAmount:true`
 *    供前端加「口味询问类 SKU，不计营收」标注（v1.7 C-5）；不剔除、不归 unmatched。
 * @param {Array<{dish_key:string, qty:*, amount:*, platform:string}>} sales 非 pos 销量行
 * @param {Array} cards 成本卡（全版本）
 * @param {{normalizeDishName:Function, toMonth:Function}} deps
 * @returns {{by_platform:Object<string,{ranked,unmatched,totals}>, totals:Object}}
 */
function buildTakeawayReview(sales, cards, deps) {
  // 按 platform 分组（外卖可能同时有美团/饿了么/淘宝闪购）
  const byPlatform = new Map();
  for (const s of (sales || [])) {
    const p = (s.platform == null ? '' : String(s.platform)).trim();
    if (!p || p === 'pos') continue;
    const list = byPlatform.get(p) || [];
    list.push(s);
    byPlatform.set(p, list);
  }

  const by_platform = {};
  const totals = { qty: 0, amountFen: 0, costFen: 0, grossFen: 0, dishCount: 0, unmatchedCount: 0, noCostCount: 0 };
  for (const [p, list] of byPlatform) {
    const { ranked, unmatched, noCost, totals: t } = rankReview(list, cards, deps);
    // v1.7 C-5：零价高销量行照常入榜，仅加标记
    for (const r of ranked) r.zeroAmount = (r.amountFen === 0 && r.qty > 0);
    by_platform[p] = { ranked, unmatched, noCost, totals: t };
    totals.qty += t.qty;
    totals.amountFen += t.amountFen;
    totals.costFen += t.costFen;
    totals.grossFen += t.grossFen;
    totals.dishCount += t.dishCount;
    totals.unmatchedCount += t.unmatchedCount;
    totals.noCostCount += (t.noCostCount || 0);
  }
  return { by_platform, totals };
}

/**
 * 合并两份 totals（堂食 + 外卖）为「全渠道合计」（纯函数 · 零 db · 可复算）。
 *
 * 🔴 R254 真云缺陷：顶层 totals 原本**只取堂食那一份**
 *    （index.js 原写法 `const {...totals} = buildDishReview(...)`，外卖的 `takeawayResult.totals` 被丢弃），
 *    而前端主结论卡渲染的正是这个顶层 totals（pages/m3/dishreview/index.wxml `{{totals.qty}}` 等）
 *    ⇒ 纯外卖店铺（堂食 0 行，本仓真云现状）主结论卡恒显示
 *      「份数 0 / 营收 ¥0.00 / 成本 ¥0.00 / 毛利 ¥0.00」，
 *      而同一屏的平台块里却明明白白列着 51 道菜、¥1823 的销量
 *      ⇒ 用户视角 =「导进来了但合计是 0」—— 比空态更误导（空态至少不会让人以为算错了）。
 *
 * 🔴 口径（与 rankReview 的 totals 同源，逐字段相加，**不取平均、不去重**）：
 *    qty / amountFen 含未匹配（卖了就算营收）；costFen / grossFen 只算已匹配（未匹配无成本可算）；
 *    dishCount = 已匹配菜品数；unmatchedCount = 未匹配菜品数。
 *
 * @param {Object} a 堂食 totals（缺省视为全 0）
 * @param {Object} b 外卖 totals（缺省视为全 0）
 * @returns {{qty:number, amountFen:number, costFen:number, grossFen:number, dishCount:number, unmatchedCount:number}}
 */
const TOTALS_FIELDS = ['qty', 'amountFen', 'costFen', 'grossFen', 'dishCount', 'unmatchedCount', 'noCostCount'];

function mergeTotals(a, b) {
  const out = {};
  for (const f of TOTALS_FIELDS) {
    const x = (a && typeof a[f] === 'number' && isFinite(a[f])) ? a[f] : 0;
    const y = (b && typeof b[f] === 'number' && isFinite(b[f])) ? b[f] : 0;
    out[f] = x + y;
  }
  return out;
}

/**
 * 按业务日期区间过滤销量行（**纯函数** · 零 db · 可复算）。
 *
 * 🔴 R301 · 为什么必须有（**契约与实现分歧**的实锤，不是新加需求）：
 *   契约 `specs/dev-specs/core/10_云函数清单与接口契约.md` 的 `getDishReview` 一行
 *   **一直**声明入参 `{ shop_id, biz_date_from, biz_date_to, platform?, ... }`，
 *   而实现**从未读取过 `biz_date_from/to`** ⇒ 复盘榜把该店**历次导入的多个月份全部累加**
 *   当成一份榜，而页面按"当前月"呈现 ⇒ 「这道菜这个月卖过」是**错的**（静默错数）。
 *   真样本就是 **7 天表**（`importSalesBill/service.js` 注释：淘宝闪购 355 行 = 7 天 × 51 商品）
 *   ⇒ **"一段"冒充"整月"**。
 *
 * 口径：
 *   · `biz_date` 是 `YYYY-MM-DD` 字符串 ⇒ **直接按字符串比较**（等长前缀可比，零时区风险）。
 *   · **两端都给** ⇒ 过滤；**任一端缺** ⇒ **不过滤**（与改动前**逐行等价** ⇒ 旧客户端不被打断），
 *     并由出参 `range` 如实回报（`from/to` 为空串）⇒ 前端据此显示"全部期间"，**不许假装是单月**。
 *   · ⚠️ 不做"单边过滤"：半开区间算出来的榜既不是本月也不是全部，**比不过滤更糟**。
 *   · 区间反了（`from > to`）⇒ **空集**（不静默当全量）。
 *
 * @param {Array<{biz_date:string}>} sales
 * @param {string} from `YYYY-MM-DD`
 * @param {string} to   `YYYY-MM-DD`
 * @returns {{rows:Array, from:string, to:string, days:number}} `days` = 结果集内**实际有数据的天数**（去重）
 */
/**
 * 区间表跨月分摊（纯函数 · 零 IO · 可复算）—— R748
 *
 * 🔴 为什么必须有（2026-11-17 交叉审计 G1，实跑反例）：
 *   堂食《菜品销售统计》是 7 天区间汇总表，落库 `biz_date` = 区间**末日**
 *   （`importSalesBill/service.js::extractBizDate`，为幂等刻意如此）。
 *   而本文件此前**只按 `biz_date` 单点过滤** ⇒ 一张 `2026-10-28 ~ 2026-11-03` 的表
 *   在**10 月查不到（0 行）**、在 **11 月整段计入（700）**：
 *   ```
 *   实测：查 10 月 ⇒ rows=0；查 11 月 ⇒ rows=1, qty=700
 *   ```
 *   ⇒ 每月约一张跨月表，那 4~6 天的堂食销量与毛利**静默错月**，零报错零提示。
 *   同仓 `getSalesBills` 用的是**区间双端**判定（service.js:100/137）⇒ 两处口径分叉。
 *
 * 口径（与摊销的"尾差倒挤"同一定式，保证跨月守恒）：
 *   · 区间整段落在查询内 ⇒ **原样返回**（不改一个数，老的整月查询逐字等价）。
 *   · 与查询**完全不相交** ⇒ 剔除。
 *   · **部分相交** ⇒ 按月切开：中间月按 `round(值 × 该月天数 / 区间天数)`，
 *     **最后一个月取「总量 − 前面已分之和」**（尾差倒挤）⇒ 各月相加恒等于原值，不多不少。
 *   · 切出来的每一段把 `period_from/period_to` 收窄到该月内的相交部分，
 *     `biz_date` 取该段末日 ⇒ `countDataDays` / `coverageStats` 在两个月里各算各的天数，
 *     不会把 7 天重复计两次。
 *
 * @param {{period_from:string,period_to:string,qty:*,amount:*}} row
 * @returns {Array<{ym:string,days:number,qty:number,amount:number,from:string,to:string}>}
 */
function splitIntervalByMonth(row) {
  const pf = String((row && row.period_from) || '');
  const pt = String((row && row.period_to) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pf) || !/^\d{4}-\d{2}-\d{2}$/.test(pt) || pf > pt) return [];
  const totalDays = spanDaysInclusive(pf, pt);
  if (!totalDays) return [];
  const qty = Number(row.qty) || 0;
  const amount = Number(row.amount) || 0;
  const months = monthsBetween(pf, pt);
  const parts = [];
  let usedQ = 0;
  let usedA = 0;
  for (let i = 0; i < months.length; i++) {
    const mb = monthBounds(months[i]);
    const a = pf > mb[0] ? pf : mb[0];
    const b = pt < mb[1] ? pt : mb[1];
    const days = spanDaysInclusive(a, b);
    const isLast = i === months.length - 1;
    let q = 0;
    let am = 0;
    if (days > 0) {
      if (isLast) { q = qty - usedQ; am = amount - usedA; }
      else { q = Math.round((qty * days) / totalDays); am = Math.round((amount * days) / totalDays); }
      usedQ += q;
      usedA += am;
    }
    parts.push({ ym: months[i], days: days, qty: q, amount: am, from: a, to: b });
  }
  return parts;
}

/** `pf..pt` 覆盖到的年月列表（含两端） */
function monthsBetween(pf, pt) {
  const out = [];
  let y = Number(pf.slice(0, 4));
  let m = Number(pf.slice(5, 7));
  const yEnd = Number(pt.slice(0, 4));
  const mEnd = Number(pt.slice(5, 7));
  let guard = 0;
  while ((y < yEnd || (y === yEnd && m <= mEnd)) && guard++ < 600) {
    out.push(y + '-' + String(m).padStart(2, '0'));
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** `YYYY-MM` → 该月首末日的日期区间 */
function monthBounds(ym) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  if (!y || !m) return ['', ''];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [ym + '-01', ym + '-' + String(last).padStart(2, '0')];
}

function filterByRange(sales, from, to) {
  const rows0 = sales || [];
  const f = (from == null ? '' : String(from)).trim();
  const t = (to == null ? '' : String(to)).trim();
  if (!f || !t) {
    // 🔴 R913n（李老师 2026-12-12 点破）：「餐饮老板导入的表格本身就是**一个时间段**」。
    //   不传区间 ⇒ 不过滤，且 **from/to 回数据真实首末日**（原来回空串）。
    //   为什么必须改：回空串 ⇒ 前端没法如实显示期间，R301 只好强制前端传自然月
    //   ⇒ **跨月导入被月份边界切断**（实测：导 11-20~12-05 只算 12-01~05，11 月那半月静默丢掉）。
    //   现在：数据是什么段，统计就是什么段，页面照实说（含 period_from/to 的汇总表）。
    const ds = [];
    for (const s of rows0) {
      const d = (s && s.biz_date == null ? '' : String(s.biz_date)).trim();
      if (d) ds.push(d);
      const pf = (s && s.period_from ? String(s.period_from) : '').trim();
      const pt = (s && s.period_to ? String(s.period_to) : '').trim();
      if (pf && pt) { ds.push(pf); ds.push(pt); }
    }
    ds.sort();
    return {
      rows: rows0,
      from: ds.length ? ds[0] : '',
      to: ds.length ? ds[ds.length - 1] : '',
      days: countDataDays(rows0),
    };
  }
  if (f > t) return { rows: [], from: f, to: t, days: 0 };
  const rows = [];
  for (const s of rows0) {
    const d = (s && s.biz_date == null ? '' : String(s.biz_date)).trim();
    const g = (s && s.granularity ? String(s.granularity) : '').trim();
    const pf = (s && s.period_from ? String(s.period_from) : '').trim();
    const pt = (s && s.period_to ? String(s.period_to) : '').trim();
    const isInterval = g === 'interval' && pf && pt && pf <= pt;
    if (!isInterval) {
      if (!!d && d >= f && d <= t) rows.push(s);
      continue;
    }
    if (pf >= f && pt <= t) { rows.push(s); continue; }   // 整段在范围内 ⇒ 原样（逐字等价）
    if (pt < f || pf > t) continue;                        // 完全不相交
    for (const part of splitIntervalByMonth(s)) {
      if (part.days <= 0) continue;
      if (part.to < f || part.from > t) continue;
      rows.push(Object.assign({}, s, {
        qty: part.qty,
        amount: part.amount,
        biz_date: part.to,
        period_from: part.from,
        period_to: part.to,
        prorated: true,
      }));
    }
  }
  return { rows: rows, from: f, to: t, days: countDataDays(rows) };
}

/**
 * 一组销量行里**实际有数据的天数**（按 `biz_date` 去重）。
 * 🔴 它的唯一用途是**把"这是 7 天段，不是整月"直接暴露给老板** ——
 *   期间口径不能只说"YYYY-MM"，还得说"这个月里其实只有 N 天有数据"。
 */
function countDataDays(rows) {
  const set = new Set();
  for (const s of (rows || [])) {
    const d = (s && s.biz_date == null ? '' : String(s.biz_date)).trim();
    if (d) set.add(d);
  }
  return set.size;
}

// ===================== R574 / #110：真实覆盖天数（粒度感知） =====================

/** `YYYY-MM-DD` 含首尾的天数；非法/反向 ⇒ 0，上限 366（防脏数据把数组撑爆）。 */
function spanDaysInclusive(a, b) {
  const t0 = Date.parse(String(a) + 'T00:00:00Z');
  const t1 = Date.parse(String(b) + 'T00:00:00Z');
  if (!isFinite(t0) || !isFinite(t1) || t1 < t0) return 0;
  return Math.min(Math.round((t1 - t0) / 86400000) + 1, 366);
}

/** 合并重叠/相邻区间（输入 `[[from,to],...]`；`YYYY-MM-DD` 字符串可直接比较）。 */
function mergeRanges(ranges) {
  const list = (ranges || [])
    .filter((r) => r && r[0] && r[1] && r[0] <= r[1])
    .map((r) => [String(r[0]), String(r[1])])
    .sort((x, y) => (x[0] < y[0] ? -1 : (x[0] > y[0] ? 1 : 0)));
  const out = [];
  for (const r of list) {
    const last = out[out.length - 1];
    if (!last || r[0] > last[1]) out.push([r[0], r[1]]);
    else if (r[1] > last[1]) last[1] = r[1];
  }
  return out;
}

/**
 * 按**粒度**统计真实覆盖天数与构成（纯函数 · 零 db · 可复算）。
 *
 * 🔴 R574 / #110 为什么需要它（这是"1 天"与"7 天"的分野，不是美化文案）：
 *   `countDataDays` 只按 `biz_date` 去重。堂食《菜品销售统计》是**7 天区间汇总**、
 *   落库时 36 行共用同一个 `biz_date`（= 区间末日）⇒ `days` 会报 **1**，
 *   而实际覆盖 **7 天**。同一屏的外卖是逐日 7 行 ⇒ 两栏都显示"7"，看着可以直接比，
 *   其实一个是「7 天的汇总被记在 1 天」、一个是「7 天逐日」。
 *
 * 口径：
 *   · `days`        = 按 `biz_date` 去重的**有数据日期数**（**保持旧语义**，不动既有断言/展示）。
 *   · `coveredDays` = 真实覆盖天数：`interval` 行按区间并集算，`daily` 行记 1 天，
 *                     两者重叠**不重复计**；`unknown`（含无字段的旧数据）按单日计。
 *   · `hasInterval` = 存在区间行 ⇒ 前端必须提示"其中含汇总表"，不许当逐日比。
 *   · `hasUnknown`  = 存在粒度未知的行（**主要是历史数据**）⇒ 前端提示可重导以补齐口径。
 *
 * @param {Array<{biz_date:string, granularity?:string, period_from?:string, period_to?:string}>} rows
 * @returns {{days:number, coveredDays:number, hasInterval:boolean, hasUnknown:boolean,
 *            intervalRows:number, unknownRows:number}}
 */
function coverageStats(rows) {
  const daily = new Set();
  const intervals = [];
  let intervalRows = 0;
  let unknownRows = 0;
  for (const s of (rows || [])) {
    const g = (s && s.granularity == null ? '' : String(s.granularity)).trim();
    const pf = (s && s.period_from == null ? '' : String(s.period_from)).trim();
    const pt = (s && s.period_to == null ? '' : String(s.period_to)).trim();
    const bd = (s && s.biz_date == null ? '' : String(s.biz_date)).trim();
    if (g === 'interval' && pf && pt && pf <= pt) { intervals.push([pf, pt]); intervalRows++; continue; }
    if (g === 'daily') { if (bd) daily.add(bd); continue; }
    // unknown / 字段缺失（历史行）/ 非法取值 ⇒ 一律按单日计，并计入 unknownRows（不静默）
    if (bd) daily.add(bd);
    unknownRows++;
  }
  const merged = mergeRanges(intervals);
  let covered = 0;
  for (const [a, b] of merged) covered += spanDaysInclusive(a, b);
  // 单日行若落在某个区间内 ⇒ 已计过，不重复加
  let extra = 0;
  for (const d of daily) {
    let inside = false;
    for (const [a, b] of merged) { if (d >= a && d <= b) { inside = true; break; } }
    if (!inside) extra++;
  }
  return {
    // ⚠️ `days` **必须**与 countDataDays(rows) 逐值相等（旧语义：所有行按 biz_date 去重）。
    //   不能改用下面那个 daily 集合 —— 它刻意不含 interval 行，用它会让"有数据天数"暗降。
    days: countDataDays(rows),
    coveredDays: covered + extra,
    hasInterval: merged.length > 0,
    hasUnknown: unknownRows > 0,
    intervalRows,
    unknownRows,
  };
}

/**
 * 把全量销量行**在 service 层**分流（可复算；不在 index 做业务判断）。
 * @param {Array<{platform:string}>} sales
 * @returns {{dineIn:Array, takeaway:Array}} dineIn = platform==='pos'；takeaway = 其余非空平台
 */
function splitSales(sales) {
  const dineIn = [];
  const takeaway = [];
  for (const s of (sales || [])) {
    const p = (s.platform == null ? '' : String(s.platform)).trim();
    const category = classifyDishKey(s.dish_key);
    const tagged = Object.assign({}, s, { category });
    if (p === 'pos') dineIn.push(tagged);
    else if (p) takeaway.push(tagged);
  }
  return { dineIn, takeaway };
}

// ===== R272：销售行分类（制作类 / 零售转售 / 自助餐）=====
// 为什么需要：覆盖率 C 档的分母要剔除零售、自助计入分子；自助餐另走「人均食材成本」口径。
// 🔴 关键字匹配（可调）：快餐/自助/随便吃=自助；烟/酒/饮料/槟榔等=零售转售；其余=制作类。
//   用户 2026-10-10 确认：快餐=一份钱随便吃，不建单品成本卡，改人均食材成本口径。
//   🔴 缺省全归「made」：无关键字命中的行保持原口径，C 档退化为 A 档（零破坏，对其余店无影响）。
const CATEGORY_KEYWORDS = {
  buffet: ['快餐', '自助', '随便吃', '小火锅'],
  retail: ['烟', '酒', '饮料', '槟榔', '啤酒', '可乐', '雪碧', '奶茶', '矿泉水'],
};
function classifyDishKey(name) {
  const n = (name == null ? '' : String(name)).trim();
  if (!n) return 'made';
  for (const kw of CATEGORY_KEYWORDS.buffet) if (n.indexOf(kw) >= 0) return 'buffet';
  for (const kw of CATEGORY_KEYWORDS.retail) if (n.indexOf(kw) >= 0) return 'retail';
  return 'made';
}

/**
 * 计算覆盖率 A 档 / C 档 + 自助餐聚合（纯函数 · 零 db · 可复算）。
 * @param {Array} allSales 已打 category 标签的全部销量行（splitSales 产物合并）
 * @param {Set<string>} matchedKeys 已匹配到成本卡的 dish_key 集合
 * @param {number|null} buffetFoodCostTotalFen 本月自助餐线食材消耗总额（分），来自店铺设置；null=未填
 * @returns {{coverageA:Object, coverageC:Object, buffet:Object}}
 */
function computeCoverage(allSales, matchedKeys, buffetFoodCostTotalFen, opts) {
  let madeRevenue = 0, madeMatchedRevenue = 0;
  let buffetRevenue = 0, buffetMeals = 0;
  let retailRevenue = 0;
  let totalRevenue = 0, matchedRevenue = 0;
  const mk = matchedKeys || new Set();
  for (const s of (allSales || [])) {
    const key = (s.dish_key == null ? '' : String(s.dish_key)).trim();
    const cat = s.category || 'made';
    const amt = Number(s.amount) || 0;        // external_sales_daily.amount 为分
    const qty = Number(s.qty) || 0;
    totalRevenue += amt;
    if (mk.has(key)) matchedRevenue += amt;
    if (cat === 'made') {
      madeRevenue += amt;
      if (mk.has(key)) madeMatchedRevenue += amt;
    } else if (cat === 'buffet') {
      buffetRevenue += amt; buffetMeals += qty;
    } else if (cat === 'retail') {
      retailRevenue += amt;
    }
  }
  // A 档：分母=全部营收（含零售+自助），分子=已匹配营收
  const coverageA_pct = totalRevenue > 0 ? Math.round((matchedRevenue * 100) / totalRevenue) : 0;
  // C 档：分母=制作类+自助（剔除零售转售），分子=制作类已匹配+自助（自助按人均成本口径计入）
  const denomC = madeRevenue + buffetRevenue;
  const numC = madeMatchedRevenue + buffetRevenue;
  const coverageC_pct = denomC > 0 ? Math.round((numC * 100) / denomC) : 0;
  // 自助餐人均口径
  const perCapitaPriceFen = buffetMeals > 0 ? Math.round(buffetRevenue / buffetMeals) : 0;
  const perCapitaCostFen = (buffetFoodCostTotalFen && buffetFoodCostTotalFen > 0 && buffetMeals > 0)
    ? Math.round(buffetFoodCostTotalFen / buffetMeals) : null;
  const grossMarginPct = (perCapitaCostFen != null && perCapitaPriceFen > 0)
    ? Math.round(((perCapitaPriceFen - perCapitaCostFen) * 100) / perCapitaPriceFen) : null;
  // ===== R272b：行业基准人均食材成本（网上平均数据，供「数字是否合理」对照）=====
  // 来源（2024-2025 行业平均）：
  //   · 餐饮O2O 2025 暑期实测食材成本率 41%（较 2024 升 5pp）；美团/红餐《自助餐发展报告2024》：40%–60%；
  //   · 15 元低价自助 食材 5–7 元/人（成本率 35%–45%）；60 元自助 18–24 元/人（~30%–40%）；
  //   · 美式自助 Food cost 30%–45% of revenue。综合取中位数 ~40%、合理区间 30%–55%。
  // 🔴 用户原话（2026-10-11）：每个店客人不同——重体力劳动者吃得多、蓝领吃得少；鲜肉与冻肉价差 ~2 倍。
  //   ⇒ 做成【低/中/高】三档带：低=冻品/蓝领为主、高=鲜肉/重体力为主，正对应用户的门店差异。
  const BENCH = { low: 0.30, mid: 0.40, high: 0.50 };
  const benchCostLowFen = perCapitaPriceFen ? Math.round(perCapitaPriceFen * BENCH.low) : 0;
  const benchCostMidFen = perCapitaPriceFen ? Math.round(perCapitaPriceFen * BENCH.mid) : 0;
  const benchCostHighFen = perCapitaPriceFen ? Math.round(perCapitaPriceFen * BENCH.high) : 0;
  // 用户实际成本率（仅在已填月消耗时判）
  // 🔴 R298 契约机械化：本函数只回**机器码**（'' | high | low | ok），中文文案由前端 terms 映射
  //   （`TERMS.card.buffetFlag`）—— 术语单源。旧版回中文字符串、前端再拿中文字符串比较 ⇒
  //   任一端改文案，「成本偏高」的警示色会**静默丢失**（无报错，老板看不到告警）。
  let actualRatePct = null, actualFlagCode = '';
  if (perCapitaCostFen != null && perCapitaPriceFen > 0) {
    actualRatePct = Math.round((perCapitaCostFen * 100) / perCapitaPriceFen);
    if (actualRatePct > 55) actualFlagCode = 'high';        // 食材成本吃紧，注意控损/调价
    else if (actualRatePct < 25) actualFlagCode = 'low';    // 冻品为主或数据待核
    else actualFlagCode = 'ok';
  }
  return {
    coverageA: { pct: coverageA_pct },
    coverageC: {
      pct: coverageC_pct,
      madeRevenueFen: madeRevenue,
      buffetRevenueFen: buffetRevenue,
      retailRevenueFen: retailRevenue,
      matchedMadeRevenueFen: madeMatchedRevenue,
    },
    buffet: {
      revenueFen: buffetRevenue,
      meals: buffetMeals,
      perCapitaPriceFen,
      perCapitaCostFen,
      grossMarginPct,
      hasCostInput: !!(buffetFoodCostTotalFen && buffetFoodCostTotalFen > 0),
      // 🔴 R738：把**已填的总额**与**录入时间**一并回给前端。
      //   起因：R272 写的提示是「请在『设置』页填写本月自助食材消耗总额」，
      //   而店铺设置页（subpkg/tools/shop/setting）**从来没有这个输入框** —— 全仓零写入入口，
      //   这条提示把老板指到了一块空地（「死指路」）。后端 saveShopSetting 一直支持该键，
      //   消费端 getDishReview 也在读，唯独缺前端入口 ⇒ 本轮回产把入口放到**看见缺口的那一页**。
      //   `foodCostTotalFen` 供输入框回显（null=未填）；`foodCostUpdatedAt` 供页面提示「录于何时」
      //   —— 该键是**店铺级单值**、不按月存，跨月不更新会拿旧数算本月人均，必须让老板看得见。
      foodCostTotalFen: (buffetFoodCostTotalFen && buffetFoodCostTotalFen > 0) ? buffetFoodCostTotalFen : null,
      foodCostUpdatedAt: Number((opts && opts.updatedAt) || 0),
      // R272b：行业基准带（低/中/高），供对照「你的实际是否合合理」
      benchmark: {
        rateLowPct: Math.round(BENCH.low * 100),
        rateMidPct: Math.round(BENCH.mid * 100),
        rateHighPct: Math.round(BENCH.high * 100),
        costLowFen: benchCostLowFen,
        costMidFen: benchCostMidFen,
        costHighFen: benchCostHighFen,
        actualRatePct,
        actualFlagCode,        // '' | 'high' | 'low' | 'ok'（机器码；文案见前端 terms.card.buffetFlag）
      },
    },
  };
}

/**
 * R729：按实际销量加权的「标准菜单毛利率」——**只回一个聚合标量**。
 *
 * 🔴 为什么单独写、不改 rankReview：rankReview 的 ranked 元素是付费档的逐菜明细
 *   （含 totalCostFen / grossFen / marginPct），免费档刻意剥掉这些字段。本函数复用
 *   **全量 ranked**（不是 Top10 截断后的数组）与**全量 cards**（云端原始 doc，
 *   售价字段 = price_list、成本 = total_cost），只在服务端算完返一个数，
 *   不把任何逐菜成本/毛利/售价带回免费档出参。
 *
 * 🔴 与 utils/reconDerive.js::calcMenuMarginWeighted 口径一致：
 *   1 − Σ(qty × unitCost) / Σ(qty × price)。
 *   分母用**成本卡标价 price_list**，绝不用销量行 amountFen（实收含优惠 ⇒ 那算的是
 *   「实际毛利率」，不是「标准毛利率加权」）—— 这是两家外部会诊都漏掉的字段级差异。
 *
 * 🔴 三道护栏（会诊裁定）：
 *   ① 只用全量 ranked；② 覆盖率 = 已匹配销量 qty / 全部销量 qty，< 0.9 ⇒ pct=null
 *      且 reason='low_match'（绝不拿半截样本给老板结论）；③ 无销量/无价 ⇒ pct=null。
 * @param {Array<object>} ranked rankReview 的**全量**返回（含 card_code / qty）
 * @param {Array<object>} cards shop_cost_card 原始行（含 card_code / version / price_list / total_cost）
 * @param {number} totalSalesQty 全店当月销量份数（含未匹配），用于算覆盖率
 * @returns {{pct:number|null, reason:string, coverage:number, matchedQty:number, totalQty:number}}
 */
function calcWeightedMenuPct(ranked, cards, totalSalesQty) {
  // 取各 card_code 最新版本（与 rankReview 步骤 1 同口径）
  const latest = new Map();
  for (const c of (cards || [])) {
    const cc = c && c.card_code;
    if (!cc) continue;
    const cur = latest.get(cc);
    if (!cur || (c.version || 0) > (cur.version || 0)) latest.set(cc, c);
  }
  let revenueFen = 0, costFen = 0, matchedQty = 0;
  for (const r of (ranked || [])) {
    const c = latest.get(r && r.card_code);
    if (!c) continue;
    const q = Number(r && r.qty) || 0;
    if (!(q > 0)) continue;
    const p = Number(c.price_list) || 0;
    const cost = Number(c.total_cost) || 0;
    if (p <= 0) continue;                 // 没填售价的卡不参与，绝不静默按 0 计入
    revenueFen += q * p;
    costFen += q * cost;
    matchedQty += q;
  }
  const totalQty = Number(totalSalesQty) || 0;
  const coverage = totalQty > 0 ? Math.round((matchedQty / totalQty) * 10000) / 100 : 0;
  const base = { coverage, matchedQty, totalQty };
  if (matchedQty === 0) return Object.assign({ pct: null, reason: 'no_match' }, base);
  if (revenueFen === 0) return Object.assign({ pct: null, reason: 'no_price' }, base);
  if (coverage < 90) return Object.assign({ pct: null, reason: 'low_match' }, base);
  return Object.assign({ pct: Math.round((1 - costFen / revenueFen) * 10000) / 100, reason: '' }, base);
}

/**
 * R194-A 同根修复：免费档「销量榜 Top N + 已建卡数」必须**全渠道**（堂食 + 各平台外卖）。
 * 原实现只用堂食 ranked ⇒ 纯外卖店空榜 / 已建卡 0、混合店漏掉外卖菜。
 * 合并口径：按 dish_key 汇总跨渠道同菜（qty / amountFen 相加）；纯堂食输入下与旧行为**逐行等价**
 *   （rankReview 已按 dish_key 聚合，堂食 ranked 内 dish_key 唯一 ⇒ 合并即恒等）。
 * @param {Array} rankedDineIn 堂食 ranked（buildDishReview().dine_in）
 * @param {{by_platform?:Object}} takeawayResult buildTakeawayReview() 的返回
 * @param {number} n Top N
 * @returns {{top:Array, totalDistinct:number}}
 */
function buildFreeTop(rankedDineIn, takeawayResult, n) {
  const merged = new Map();
  const add = (r) => {
    const k = (r && r.dish_key == null ? '' : String(r.dish_key)).trim();
    if (!k) return;
    const q = Number(r.qty) || 0, a = Number(r.amountFen) || 0;
    const cur = merged.get(k);
    if (cur) { cur.qty += q; cur.amountFen += a; }
    else merged.set(k, {
      dish_key: r.dish_key, name: r.name, card_code: r.card_code,
      qty: q, amountFen: a, snapshot_month: r.snapshot_month,
    });
  };
  for (const r of (rankedDineIn || [])) add(r);
  const bp = (takeawayResult && takeawayResult.by_platform) || {};
  for (const p of Object.keys(bp)) {
    const arr = bp[p] && bp[p].ranked;
    if (Array.isArray(arr)) for (const r of arr) add(r);
  }
  const mergedArr = Array.from(merged.values());
  const byQty = mergedArr.slice().sort((x, y) =>
    (y.qty - x.qty) || (y.amountFen - x.amountFen) || String(x.name).localeCompare(String(y.name)));
  const top = byQty.slice(0, n).map((x) => ({
    dish_key: x.dish_key, name: x.name, card_code: x.card_code,
    qty: x.qty, amountFen: x.amountFen, snapshot_month: x.snapshot_month,
  }));
  return { top, totalDistinct: mergedArr.length };
}

module.exports = { buildDishReview, buildTakeawayReview, rankReview, splitSales, mergeTotals, TOTALS_FIELDS, computeCoverage, classifyDishKey, filterByRange, countDataDays,
  calcWeightedMenuPct, buildFreeTop,
  // R574 / #110：粒度感知的覆盖天数（守卫直接验）
  coverageStats, spanDaysInclusive, mergeRanges,
  // R748：跨月区间分摊（纯函数，守卫/探针直接验）
  splitIntervalByMonth, monthsBetween, monthBounds };
