// utils/takeawayDerive.js —— M3.17 外卖单均 + M3.32 外卖补丁（纯计算单源）
//
// 依据：`specs/dev-specs/core/开发规范v1.1_ModuleM3增量_套餐外卖多规格与留存对照.md` §M3.17；
//       `specs/dev-specs/core/开发规范v1.2_ModuleM3增量_三块测算口径统一与外部补丁.md` §M3.32。
//
// 🔴 红线（违反即退回）：
//   ① 本文件**纯计算、不落库、不进云函数** —— 试算结果不落库，只做展示。
//   ② 佣金基数**恒为「商品总价」，不含打包费**（误用含打包费的支付额 = 系统性偏差）。
//   ③ 两套口径（到手 / 总额法）数字**不混进同一个总数**。
//   ④ 补贴承担方未选 ⇒ 该行不计入计算（fail-closed，不是"默认算商家"）。
//   ⑤ 打包费（收入）与包材成本（成本）两条腿都走、不得相抵。
//   ⑥ 外卖单均利润**不得进 M1**（输出对象不含任何 monthly/ledger 类字段，守卫 R135）。
//   ⑦ `commission_mode === 'fixed'` 时保底 min **不生效**（避免两条规则打架）。
//   ⑧ `actual_receipt_fen` 填了就**只认它**，不再逐项扣费；且此时 `receipt_rate` 必须为 null、
//      `accrual.available` 必须为 false（理由见下方 R716 注释块）。

// ===================== 佣金（rate / fixed 两模式） =====================
/**
 * 佣金计算。基数恒为「商品总价」（不含打包费）。
 * @param {object} params 平台参数
 *   - commission_mode: 'rate'（默认）| 'fixed'
 *   - commission_rate: %（rate 模式；0~100）
 *   - commission_min_fen: 保底（rate 模式可选；fixed 模式下**不生效**）
 *   - commission_fixed_fen: 固定金额（fixed 模式）
 * @param {number} goodsTotalFen 商品总价（分）
 * @returns {number} 佣金（分）
 */
function resolveCommission(params, goodsTotalFen) {
  const p = params || {};
  if (p.commission_mode === 'fixed') {
    // fixed：直接取固定金额；🔴 保底 min 不生效
    return Math.round(Number(p.commission_fixed_fen) || 0);
  }
  // rate（默认）
  const rate = Number(p.commission_rate) || 0;
  const base = Math.round((Number(goodsTotalFen) || 0) * rate / 100);
  const min = Number(p.commission_min_fen) || 0;
  return min > 0 ? Math.max(base, min) : base;
}

// ===================== 商家承担补贴合计（fail-closed） =====================
// 拆两行：s_user（用户券，承担方待定 K1）/ s_merchant（商家满减，商家承担）。
// 🔴 承担方未选（payer !== 'merchant'）⇒ 该行不计入（fail-closed，不默认算商家）。
function subsidyMerchant(params) {
  const p = params || {};
  let total = 0;
  if (p.s_user && p.s_user.payer === 'merchant') total += Number(p.s_user.amount_fen) || 0;
  if (p.s_merchant && p.s_merchant.payer === 'merchant') total += Number(p.s_merchant.amount_fen) || 0;
  return total;
}

// 包材成本 Cp = Σ(包材单价 × 数量)。临时包材行无 material_id，直接填 unit_price_fen。
function packCostOf(packs, lookup) {
  let total = 0;
  for (const pk of (Array.isArray(packs) ? packs : [])) {
    const qty = Number(pk && pk.qty) || 0;
    let upf = Number(pk && pk.unit_price_fen) || 0;
    if (!upf && pk && pk.material_id && lookup) {
      const m = lookup(pk.material_id) || {};
      upf = Number(m.unit_cost_fen) || 0;
    }
    total += upf * qty;
  }
  return total;
}

// ===================== 一单双口径计算 =====================
/**
 * 一单 = [卡或套餐 × 份数] + 包材 + 平台参数 ⇒ 两套口径结果（到手 / 总额法）。
 * @param {object} order
 *   - items: [{ card_id | combo_id, qty }]
 *   - packs: [{ material_id?, qty, unit_price_fen? }]
 *   - params: { commission_mode, commission_rate, commission_min_fen, commission_fixed_fen,
 *               delivery_fee_fen, delivery_subsidy_fen, promo_fen,
 *               pack_fee_fen, delivery_customer_fen,
 *               actual_receipt_fen,
 *               s_user: { amount_fen, payer }, s_merchant: { amount_fen, payer } }
 * @param {function} lookup (id) => { unit_cost_fen, price_fen }  卡/套餐解析器
 * @returns {{cash:{...}, accrual:{...}}} 两套口径（绝不混进同一个总数）
 */
function calcTakeawayOrder(order, lookup) {
  const items = (order && Array.isArray(order.items)) ? order.items : [];
  const packs = (order && Array.isArray(order.packs)) ? order.packs : [];
  const params = (order && order.params) || {};

  // 商品总价 + 菜品成本 + 逐行毛利（P1 · 外卖单订单 套餐毛利可读）
  let goodsTotal = 0;
  let dishCost = 0;
  const lines = [];
  for (const it of items) {
    const id = (it && (it.card_id || it.combo_id)) || '';
    const qty = Number(it && it.qty) || 0;
    const card = (lookup && lookup(id)) || {};
    const priceFen = Number(card.price_fen) || 0;
    const costFen = Number(card.unit_cost_fen) || 0;
    const lineAmount = priceFen * qty;
    const lineCost = costFen * qty;
    goodsTotal += lineAmount;
    dishCost += lineCost;
    const lineGross = lineAmount - lineCost;
    const lineMargin = lineAmount > 0 ? Math.round((lineGross / lineAmount) * 10000) / 100 : 0;
    lines.push({
      card_id: id,
      name: card.name || '',
      is_combo: !!card.card_type && Number(card.card_type) === 3,
      qty,
      price_fen: Math.round(priceFen),
      unit_cost_fen: Math.round(costFen),
      // R976：逐行成本（分）—— 外卖页只取成本，不再用成本卡售价算逐行毛利
      line_cost_fen: Math.round(lineCost),
      gross_profit_fen: Math.round(lineGross),
      gross_margin_pct: lineMargin,
    });
  }

  // 包材成本
  const packCost = packCostOf(packs, lookup);

  // 平台参数
  const packFee = Number(params.pack_fee_fen) || 0;              // 打包费（收入）
  const deliveryCustomer = Number(params.delivery_customer_fen) || 0; // 配送费(顾客承担)
  const d = Number(params.delivery_fee_fen) || 0;                // 配送服务费
  const deliverySubsidy = Number(params.delivery_subsidy_fen) || 0; // 配送补贴
  const promo = Number(params.promo_fen) || 0;                   // 推广费
  const commission = resolveCommission(params, goodsTotal);
  const sMerchant = subsidyMerchant(params);                     // 商家承担补贴合计

  // ===== 口径一：到手（现金视角）=====
  const payment = goodsTotal + packFee + deliveryCustomer;       // 顾客支付 P
  // 🔴 H1（2026-10-27 审计）：推广费是**实打实的现金流出**，到手口径也必须扣。
  //   原实现只在总额法 expense 里扣 ⇒ 同一单两个利润数、填了推广费到手利润一分不变。
  const estimatedReceipt = payment - sMerchant - commission - d - deliverySubsidy - promo; // 估算实收 R

  // 🔴 R716（R715 报告建议 1）：允许老板直接填「本单商家实收」。
  //   为什么需要：payment 是**标准单应付**（成本卡售价 × 份数 + 打包费 + 顾客配送费），
  //   而外卖普遍在堂食价上加 2~5 元、还有满减/折扣 ⇒ 实收几乎永远不等于估算值，
  //   老板拿到的是"估的利润"，不是"这单真赚的"。而老板手上确实有这个数：
  //   外卖后台「订单详情 → 预计收入」。
  //
  //   为什么填了实收就**不再逐项扣费**：实收是平台结算后的结果，佣金/配送/推广已在里面扣过。
  //   再扣一次 = 同一笔钱扣两遍，利润平白少一截，且零报错。
  //
  //   为什么此时 `receipt_rate` 必须为 null：这个字段叫「到手率」，分母只能是"顾客实际付了多少"。
  //   payment 不等于顾客实付（加价/满减都在它之外），拿它当分母会算出 >100%（加价单）
  //   或莫名偏低（折扣单）—— 两种都看着像 bug。宁可不给，也不给错的。
  const actualReceipt = Math.max(0, Math.round(Number(params.actual_receipt_fen) || 0));
  const isActual = actualReceipt > 0;

  const receipt = isActual ? actualReceipt : estimatedReceipt;   // 商家实收 R
  const profit = receipt - dishCost - packCost;                  // 单均理论利润
  const receiptRate = (!isActual && payment > 0) ? Math.round((receipt / payment) * 10000) / 100 : null;

  // ===== 口径二：总额法（会计视角 · 与 M1 对得上）=====
  // 🔴 H1：收入 = 顾客实际支付（商品总价 + 打包费 + 顾客承担的配送费）。
  //   原实现把「商家补贴」加进收入、又在费用里减一次（净 0），却让到手口径单边减一次
  //   ⇒ 两口径利润恒差一个补贴额。改为与到手同一收入定义后，两口径利润恒等（T-h 锁死）。
  // 🔴 R716：实测实收时总额法**不可用**（available:false，三个数给 null，不凑数）。
  //   总额法要「顾客实付」才能走完 收入 − 费用；老板填的是商家到手（已扣完）。
  //   拿标准单 payment 凑数会得到一个跟左边不同、且两个都不准的利润 —— 那正是 R714 记录的
  //   「两个口径让人不理解」的加重版。缺口要说出来，不要用数字盖住。
  const accrualAvailable = !isActual;
  const revenue = accrualAvailable ? (goodsTotal + packFee + deliveryCustomer) : null;
  const expense = accrualAvailable ? (commission + d + deliverySubsidy + sMerchant + promo) : null; // 费用 = 佣金 + 配送服务费 + 补贴 + 推广
  const accrualProfit = accrualAvailable ? (revenue - expense - dishCost - packCost) : null;

  return {
    cash: {
      goods_total_fen: Math.round(goodsTotal),
      pack_fee_fen: Math.round(packFee),
      delivery_customer_fen: Math.round(deliveryCustomer),
      payment_fen: Math.round(payment),
      commission_fen: Math.round(commission),
      delivery_fee_fen: Math.round(d),
      delivery_subsidy_fen: Math.round(deliverySubsidy),
      subsidy_merchant_fen: Math.round(sMerchant),
      promo_fen: Math.round(promo),
      receipt_fen: Math.round(receipt),
      dish_cost_fen: Math.round(dishCost),
      pack_cost_fen: Math.round(packCost),
      profit_fen: Math.round(profit),
      receipt_rate: receiptRate,
      // R716：实收是否为老板手填（true ⇒ 利润不是估的，页面据此换展示分支、并停掉瀑布与到手率）
      is_actual: isActual,
      actual_receipt_fen: isActual ? actualReceipt : 0,
      // 不填实收时的估算实收。页面可并排显示「估 X / 实 Y」—— 两者差多大，就是加价与折让的总量
      estimated_receipt_fen: Math.round(estimatedReceipt),
    },
    accrual: {
      // R716：false 表示「这套输入下这条路不成立」（不是缺数据），上层必须据此隐藏而不是显示 0
      available: accrualAvailable,
      revenue_fen: revenue == null ? null : Math.round(revenue),
      expense_fen: expense == null ? null : Math.round(expense),
      dish_cost_fen: Math.round(dishCost),
      pack_cost_fen: Math.round(packCost),
      profit_fen: accrualProfit == null ? null : Math.round(accrualProfit),
    },
    // 🔴 P1 · 逐行毛利明细（外卖单订单 套餐毛利可读）：每道菜/套餐的售价、成本、毛利额、毛利率；
    //   套餐行 is_combo=true（消费方据此打「套餐」标签）；不进 M1（守卫 R135 仅约束聚合输出，明细同理不外溢）。
    lines,
  };
}

// ===================== 挂牌价反算 =====================
/**
 * 挂牌价反算：给定目标到手利润 M，反推商品挂牌总价 P*（不含打包费）。
 *
 * 推导（与 `calcTakeawayOrder` 的到手口径**同一条式子**，反解 P*）：
 *   到手利润 = P* + 打包费 + 顾客配送费 − s − 佣金(P*) − d − 配送补贴 − 推广费 − Cf − Cp = M
 *   ⇒ 分子 = Cf + Cp + M + s + d + 配送补贴 + 推广费 − 打包费 − 顾客配送费
 *
 * 🔴 R547（M4）：分子**必须包含推广费与配送补贴**。二者在到手口径里都是实打实的现金流出
 *   （H1 已把 promo 补进 `receipt`，反算侧却漏了 ⇒ 反算出的挂牌价偏低，
 *   老板照它定价就是「按目标利润定价、实际到手少一块」——且零报错）。
 * 🔴 R547 同批修正：**顾客承担的配送费符号反了**（原式 `+ 顾客配送费`）。它在正算里是**实收**
 *   （`payment = 商品总价 + 打包费 + 配送费(顾客承担)`）⇒ 反解时必须**减**；原符号会让反算价虚高
 *   2×dc。存量用例 dc 恒为 0 ⇒ 长期不可见，由 T-i 回带用例首次暴露。
 *   判据不靠"记得补"，靠 T-i 回带：反算出的价喂回 `calcTakeawayOrder`，到手利润必须 ≡ 目标利润。
 *
 * @param {object} input
 *   - dish_cost_fen / pack_cost_fen / target_profit_fen
 *   - subsidy_merchant_fen（商家承担补贴合计）/ delivery_subsidy_fen（配送补贴）
 *   - promo_fen（推广费）/ delivery_fee_fen（配送服务费 d）/ delivery_customer_fen（配送费顾客承担）
 *   - pack_fee_fen（打包费收入）
 *   - commission_mode（'rate' 默认 | 'fixed'）/ commission_rate（%）/ commission_fixed_fen（fixed 模式的固定佣金）
 * @returns {number} P*（商品挂牌总价，分；round 到分）
 *
 * ⚠️ 已知边界（不修，登记）：`commission_min_fen` 保底佣金在「挂牌价低到比例佣金 < 保底」时才生效，
 *   反算不对该分段求解（分段点是 P = min/c，本函数一律按纯比例）。命中该段时反算价**偏低一档**。
 */
function reverseListedPrice(input) {
  const p = input || {};
  const cf = Number(p.dish_cost_fen) || 0;
  const cp = Number(p.pack_cost_fen) || 0;
  const m = Number(p.target_profit_fen) || 0;
  const s = Number(p.subsidy_merchant_fen) || 0;
  const d = Number(p.delivery_fee_fen) || 0;
  const deliveryCustomer = Number(p.delivery_customer_fen) || 0;
  const packFee = Number(p.pack_fee_fen) || 0;
  const c = Number(p.commission_rate) || 0;
  const deliverySubsidy = Number(p.delivery_subsidy_fen) || 0;
  const promo = Number(p.promo_fen) || 0;
  const isFixed = p.commission_mode === 'fixed';
  const fixedFen = Number(p.commission_fixed_fen) || 0;
  if (!isFixed && c >= 100) return 0;
  // 分子 = 所有「要靠挂牌价收回来的东西」（成本 + 目标利润 + 各项现金流出 − 打包费收入 − 顾客配送费实收）
  const numerator = cf + cp + m + s + d + deliverySubsidy + promo - packFee - deliveryCustomer;
  // 🔴 fixed 模式：佣金是常数（与挂牌价无关）⇒ 不除分母，直接加回固定佣金
  //   （原实现一律 ÷(1−c) 且 c 恒为 0 ⇒ 固定佣金**完全没收回** ⇒ 反算价每个订单少一个固定佣金）
  if (isFixed) return Math.round(numerator + fixedFen);
  return Math.round(numerator / (1 - c / 100));
}

// ===================== 目标利润反算（实收口径 · R976） =====================
// R976（李老师 2026-12-26 · 方案 B）：外卖页砍掉「按费率估算」后，页面不再收佣金/配送/补贴等费率，
//   「挂牌价反算」（reverseListedPrice，需要那套费率）不再上屏；保留函数与自测不删（历史纯计算单源）。
//   反算改为同一口径的逆运算：想这单赚 X 元 ⇒ 商家实收至少要到 X + 菜品成本 + 包材成本。
//   与 calcTakeawayOrder 的利润公式（实收 − 菜品成本 − 包材成本）严格互逆（守卫对拍）。
function requiredReceipt(input) {
  const d = Number(input && input.dish_cost_fen) || 0;
  const p = Number(input && input.pack_cost_fen) || 0;
  const t = Number(input && input.target_profit_fen) || 0;
  if (!(t > 0)) return 0;
  return Math.max(0, Math.round(d + p + t));
}

module.exports = {
  calcTakeawayOrder,
  resolveCommission,
  reverseListedPrice,
  requiredReceipt,
};
