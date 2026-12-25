// cloudfunctions/getCostCard/index.js —— 批次 3 · POC2 成本卡查询（Controller 层 · 读）
//
// 鉴权中间件（批次 0）→ 校验 → 默认返回「各 card_code 下版本号最大者（最新版本）」；
//   指定 card_code 时返回该卡最新版本详情 + 全部明细行（含净料单位成本快照）。
// 版本只 INSERT 不 UPDATE，最新 = version 最大（无需 is_latest 翻转）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopAccess } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { comboInsight } = common.comboDerive;         // M3.16 套餐（派生层单源）
const { cardToOutput, groupLinesByCard, isPriceStale, isComboStale, calcCurrentCost } = require('./service');
const { validateInput } = require('./validate');
const { resolveEffectiveCards, assessCardTrust } = require('./resolve'); // P0-0 护栏：所有成本计算经此取「生效卡」

// 🔴 R547（M6）：原来这里是 `loadLines` 的**逐卡**版本（在 for 循环里 await），N 张卡 = N 次串行查询
//   ⇒ 20 张卡要 21 次库往返（本函数还要 listAll 全部版本行，本身就慢），手机端首屏肉眼可见地卡。
//   改为**一次取全店明细行 + 内存按 `cost_card_row_id` 分组**（纯函数 `groupLinesByCard` 在 service.js，
//   那条才是能被 node 自测覆盖的地方 —— 放这里 require 了 wx-server-sdk，本机根本跑不起来）。
//   三点必须同时成立才算修好：
//     ① 每张卡仍只拿自己的行（分组键 = 行的 `cost_card_row_id`，与卡 `_id` 对齐）；
//     ② 行**顺序不变**（按库返回顺序 append，不排序 —— 排序属于展示层）；
//     ③ 取全用 `listAll`（短页判据确认到底）而非 `list`（单页 1000）⇒ 顺带消掉「单卡明细 >1000 行静默截断」；
//        且 `truncated` 必须透传到出参（达到 2 万行护栏时仍然显式降级，绝不静默少给）。
//   判据不是"少了几次 await"，而是**行为不变**：`getCostCard/selftest.js` 的 G 组对拍同一份数据。

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const shopId = event && event.shop_id;
  const owner = await assertShopAccess(db, shopId, userId, 'm3_edit');
  if (owner.error) return fail(owner.error, owner.msg);

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  // ===== 3. 读该店成本卡（软删自动过滤）=====
  const da = makeAdapter(db);
  // R157：**必须是 listAll（分页取全）** —— `shop_cost_card` 是版本模型（只 INSERT 不 UPDATE），
  //   行数 = Σ(各 card_code 的版本数)。用 list() 时一旦总行数 > 1000（免费档 20 卡 × 50 版即满），
  //   后面的卡会被**静默丢掉**，而列表无排序 ⇒ 丢哪张随机、老板以为数据没了。
  const cardsRes = await da.listAll('shop_cost_card', { shop_id: shopId });

  // 按 card_code 取版本最大者（统一走 resolveEffectiveCards 入口，连锁后期只在此加 merge）
  const latestByCode = resolveEffectiveCards((cardsRes && cardsRes.data) || [], shopId);

  let targets;
  if (v.card_code) {
    const c = latestByCode.get(v.card_code);
    targets = c ? [c] : [];
  } else {
    targets = Array.from(latestByCode.values());
  }

  // M3.16（批次 C）：全版本映射（card_code#version → card），套餐装配子卡版本用。
  const byVersion = new Map();
  for (const c of ((cardsRes && cardsRes.data) || [])) {
    if (!c.card_code) continue;
    byVersion.set(String(c.card_code) + '#' + (c.version || 0), c);
  }

  // 🔴 R547（M6）：**一次**取全店明细行（见 groupLinesByCard 头注）。空店也要能过（返回空 Map）。
  // 🔴 R896v：**与原料表并行取**（不串行加一次往返）——「这卡是不是旧价」要在列表页算出来。
  const [linesRes, matsRes] = await Promise.all([
    da.listAll('shop_cost_card_line', { shop_id: shopId }),
    da.listAll('shop_material', { shop_id: shopId }),
  ]);
  const linesByRow = groupLinesByCard((linesRes && linesRes.data) || []);
  // 🔴 R896v（三司会诊 R896u 定案）：原料**当前**净料单位成本表（万分之元）。
  //   判「旧价」只能比 **净料单位成本**，不能比采购价 —— 换算率/出成率变了但净料价没变的，
  //   对菜品成本没有影响，标「旧价」就是误报（豆包判据）。
  const curNetByMat = new Map();
  for (const m of ((matsRes && matsRes.data) || [])) {
    const mid = String(m.id || m._id || '');
    if (mid) curNetByMat.set(mid, Number(m.net_unit_cost));
  }

  // 🔴 R955：付费到期超宽限期后的「超额只读」判定（单源 common.cardAccessOf；A 语义：冻结+标注截止日）
  let cardAccess = null;
  try {
    const fpR = await db.collection('feature_permissions').where({ plan_id: 'plan_free' }).limit(1).get();
    const fpD = fpR && fpR.data && fpR.data[0];
    const lim = fpD && fpD.limits;
    if (lim && lim.cost_card !== undefined && lim.cost_card !== null) {
      const expAt = await common.entitlement.loadExpireAt(db, shopId);
      const tNow = Date.now();
      cardAccess = common.cardAccessOf({ cards: (cardsRes && cardsRes.data) || [], expireAt: expAt, paid: common.isPaid(expAt, tNow), now: tNow, freeLimit: Number(lim.cost_card) });
    }
  } catch (e) {
    // 🔴 2026-12-22 审计修复（P1 #6）：读侧不得 fail-open——判定失败时若把 read_only 默认 false，
    //   老板会看到「可编辑」但写侧（saveCostCard/syncCostCard）fail-closed 存不了 = 形同虚设。
    //   与写侧一致：响亮失败 SYSTEM_ERROR，宁可让列表报错也不给出错误的「可编辑」承诺。
    return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '成本卡只读判定失败');
  }

  const list = [];
  for (const card of targets) {
    const out = cardToOutput(card);
    // 🔴 R955：只读标记 + 冻结时间（A 语义：只读卡停止同步，展示「数据截至 X 月 X 日」）
    out.read_only = cardAccess ? common.isCardReadonly(cardAccess, card.card_code) : false;
    out.frozen_at = out.read_only ? (Number(card.created_at) || null) : null;
    // 🔴 R309：成本变动提醒 —— 同一 card_code 的**上一个版本**的单份成本。
    //   为什么在这里算：`shop_cost_card` 只 INSERT 不 UPDATE（版本模型），本函数手里已有**全部版本**
    //   （`da.listAll` 取全）⇒ 顺手带出去，前端不用再逐张查 `getCardVersions`（N 次调用）。
    //   版本号可能**不连续**（1,2,5）⇒ 取「version 小于当前的最大者」，不能死算 version-1。
    //   没有上一版 ⇒ `null`（**不是 0**：0 会被读成"上版成本是 0"，等于虚报涨幅）。
    let prevCost = null;
    for (const [k, v] of byVersion) {
      const m = /^(.*)#(\d+)$/.exec(k);
      if (!m || m[1] !== String(card.card_code)) continue;
      const ver = Number(m[2]);
      if (ver >= (Number(card.version) || 1)) continue;
      if (prevCost === null || ver > prevCost.ver) {
        prevCost = { ver, cost: v.total_cost != null ? v.total_cost : null };
      }
    }
    out.prev_total_cost_fen = prevCost && prevCost.cost != null ? prevCost.cost : null;
    out.lines = linesByRow.get(card._id) || [];
    // 🔴 R786（交叉审计 F2）：把「这张卡的成本可不可信」**当场算出来**（逐行看净料成本）。
    //   为什么要读时也算：写入时记的 cost_untrusted 只覆盖改后新建的卡，**存量卡没有这个字段**
    //   ⇒ 老板手上已有的零价卡会继续显示 100% 毛利率。assessCardTrust 是既有 fail-closed 资产
    //   （R547 就写好、一直只有 selftest 在用），这里第一次真正接上生产链路。
    const trust = assessCardTrust(card, out.lines);
    out.trustworthy = trust.trustworthy;
    out.missing = trust.missing;
    // 🔴 R896v（三司会诊 R896u 定案）：**列表页要告诉老板「这张卡是按旧价算的」**。
    //   为什么必须有：列表是老板的**决策界面**（扫一眼判断要不要调价），
    //   显示一个按旧价算的成本却不标注 = 给出误导性决策依据（功夫判据）。
    //   实测后果：巴沙鱼 10→100，卡上还是 0.15 元，实际该是 1.50 元 ⇒ 老板按 0.15 定价，亏 1.35/份。
    //   判据（fail-closed，宁可少标不可误标）：
    //     · 只比 **net_unit_cost 快照 vs 原料当前 net_unit_cost**（不比采购价，避免换算率变化误报）
    //     · 手工行（input_type=2）无原料档案 ⇒ 跳过
    //     · 套餐子卡行（line_type=2）成本来自子卡 ⇒ 跳过
    //     · 原料已软删/查不到当前净料价 ⇒ **不标**（无法比较时不能瞎标）
    //   性能：原料表与明细行**并行**取，不增加往返次数；不是 N 张卡各查一次。
    //   判断本体在 service.js::isPriceStale（纯函数，本机自测可覆盖；此处只取数喂它）。
    const staleOut = isPriceStale(out.lines, curNetByMat);
    out.price_stale = staleOut.stale;
    out.stale_names = staleOut.names;
    // 🔴 R896z（三司会诊 R896x/R896y 定案·两家认可）：**套餐卡的子卡成本已变、套餐快照还锁在旧版本**。
    //   与 price_stale 分开：单品是「原料涨了卡没同步」，套餐是「子卡变了套餐没重算」——
    //     性质不同、文案也不同（单品「旧价」/ 套餐「成本待同步」），豆包明确反对混用。
    //   判据比「子卡最新已发布版本的成本」，不比版本号（子卡改名/只升版但成本没变不标），
    //     且舍入尾差不提醒（≥0.5 元 或 ≥5% 才算），防噪音（两家都要求）。
    //   出口：列表顶部「批量同步」入口已可见（card/index.wxml:54，与「导入」并列），不是死指路。
    const comboOut = isComboStale(out.lines, latestByCode);
    out.combo_stale = comboOut.stale;
    out.combo_stale_refs = comboOut.names;
    // 🔴 R896aa（李老师拍板「团购定价要的是此刻的真实成本，不是半年前的快照」）：
    //   有标记时**顺手把「按当前原料价应该是多少」算出来**——只算不落库。
    //   为什么必须给这个数：标记只说「旧了」，老板仍要自己去点同步再回来看 ⇒ 不顺畅、也不放心。
    //   给了两个数（现在 / 应为）+ 两个毛利，他一眼就能判断要不要调价、要不要同步。
    //   这同时满足豆包的条件：「批量同步前要看得到成本、毛利前后差异」。
    //   只在有标记时算（没变的卡不显示，避免列表多一行噪音）。
    if (out.price_stale || out.combo_stale) {
      const cur = calcCurrentCost(card, out.lines, curNetByMat, latestByCode);
      out.current_cost_fen = cur ? cur.cost_fen : null;
      out.current_margin_pct = cur ? cur.margin_pct : null;
    } else {
      out.current_cost_fen = null;
      out.current_margin_pct = null;
    }
    // M3.16 套餐：装配三个显示信息（顾客省 / 我少赚 / 成本结构）。
    //   子卡单份成本与挂牌价取**锁定版本**（sub_version）的子卡 doc；子卡已软删 ⇒ 回退明细行快照。
    if (out.card_type === 3) {
      const subCards = out.lines
        .filter((l) => l.line_type === 2 && l.sub_card_ref)
        .map((l) => {
          const sub = byVersion.get(String(l.sub_card_ref) + '#' + (l.sub_version || 0));
          return {
            name: (sub && sub.name) || (l.material_name || ''),
            unit_cost_fen: (sub && sub.total_cost != null) ? sub.total_cost : Math.round((l.net_unit_cost || 0) / 100),
            price_fen: (sub && sub.price_list != null) ? sub.price_list : 0,
            quantity: l.quantity,
          };
        });
      out.combo = comboInsight(subCards, out.price_fen, out.total_cost_fen);
    }
    // 🔴 R912 成本录入员字段保护（服务端唯一防线）：成员只看「菜名→配料→原料进价→单份成本」，
    //   售价/促销价/毛利/反算售价/套餐省钱测算一律不下发（R912 三条红线：利润 · 成本结构 · 诊断）。
    //   前端隐藏只做体验，绝不能替代本处剥离；owner 分支一字不动。
    if (owner.role && owner.role !== 'owner') {
      for (const k of ['price_fen', 'price_promo_fen', 'gross_profit_fen', 'gross_margin_pct',
        'reverse_price_fen', 'current_margin_pct', 'combo']) {
        delete out[k];
      }
    }
    list.push(out);
  }

  return ok({
    shop_id: shopId,
    // R157：可见降级标记 —— 达到 LIST_TOTAL_CAP（2 万行）仍有剩余时为 true。
    //   正常店铺恒为 false；一旦为 true，说明该店数据量已触护栏 ⇒ 前端可据此提示，
    //   而不是像以前那样"看着少了几张卡"却无从判断。
    //   🔴 R547（M6）：成本卡与**明细行**两条读取都可能触护栏 ⇒ 两个 truncated 取或，缺一条就会
    //   "卡齐了、行少了"而页面显示一切正常（静默少料 = 成本偏低）。
    truncated: !!cardsRes.truncated || !!(linesRes && linesRes.truncated),
    // 🔴 R955：只读概况（列表页横幅用；null = 配额配置缺失时不显示）
    card_access: cardAccess ? {
      paid: cardAccess.paid, grace_active: cardAccess.graceActive, grace_until: cardAccess.graceUntil,
      free_limit: cardAccess.freeLimit, total: cardAccess.total, readonly_count: cardAccess.readonlyCount,
    } : null,
    client_request_id: v.input.client_request_id || '',
    list,
  });
};