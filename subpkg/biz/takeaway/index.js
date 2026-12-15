// subpkg/biz/takeaway/index.js —— M3.17 外卖单均 + M3.32 补贴拆行/固定佣金（纯试算页）
//
// ⚠️ 计算下沉：本页**不做任何金额口径计算**，只把用户录入转成分、喂给纯计算单源
//   `utils/takeawayDerive.js`（calcTakeawayOrder / resolveCommission / reverseListedPrice）。
//   试算结果**不落库**；只把「平台参数默认值」经 saveShopSetting 存 shop_switch。
// ⚠️ 付费域：M3 外卖属付费功能（m3_takeaway）。**A9（2026-11-05）后墙的位置变了**：
//   原为「点计算时拦」（fetchEntitlement 假 ⇒ openPaywall 并 return，用户一个字看不到）——
//   违反规范 v1.1 铁律 R1「算免费、拿走收费」。现为：
//     · 「算」→ 免费，汇总恒出；
//     · 「逐行毛利明细」→ 按权益分层（免费档不下发行数据，不是前端隐藏）；
//     · 「挂牌价反算」→ 仍收费（这是"该定多少钱"，本页最值钱的结论）。
//   三处口径统一走 fetchEntitlement，不自造判断分支（与 R159 一致）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { openPaywall } = require('../../../utils/paywall.js');
const { fetchEntitlement } = require('../../../utils/entitlement.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { calcTakeawayOrder, reverseListedPrice } = require('../../../utils/takeawayDerive.js');
// 🔴 R596：金额「读不成」判定（与 M1/M2/M3/库存/资产/矩阵/团购同一件，见 utils/amountInput.js 头注）
const AmountInput = require('../../../utils/amountInput.js');

const TK = TERMS.ledger.takeaway;
// R615 M3 决策台：外卖瀑布（纯函数，零云函数改动）
const M3D = require('../../../utils/m3Decision.js');

const _ridPrefix = 'k' + Date.now().toString(36) + '_';
let _ridSeq = 0;
function ensureRid(r) {
  if (!r) r = {};
  if (!r.rid) r.rid = _ridPrefix + (_ridSeq++).toString(36);
  return r;
}
function newItem() { return ensureRid({ card_id: '', card_name: '', qty: '1' }); }
function newPack() { return ensureRid({ material_id: '', qty: '1', unit_price_yuan: '' }); }
function defaultParams() {
  return {
    commission_mode: 'rate',
    commission_rate: '6',
    commission_min_yuan: '',
    commission_fixed_yuan: '',
    delivery_fee_yuan: '',
    delivery_subsidy_yuan: '',
    promo_yuan: '',
    pack_fee_yuan: '',
    delivery_customer_yuan: '',
    // 🔴 R716：本单商家实收（选填）。填了就用它算利润，且**不再逐项扣费**（已扣在里面）。
    //   空串 = 未填 = 退回按上面参数估算 —— 不能把 0 当「这单实收 0 元」。
    actual_receipt_yuan: '',
    // 🔴 R926m M5：外卖实付价（顾客下单页价格），选填。实收优先于它（功夫）——因此只在未填实收时显示。
    listed_price_yuan: '',
    s_user: { amount_yuan: '', payer: '' },
    s_merchant: { amount_yuan: '', payer: 'merchant' },
  };
}

Page({
  data: {
    t: {
      title: TK.title,
      modeCash: TK.modeCash,
      modeAccrual: TK.modeAccrual,
      modeCashDesc: TK.modeCashDesc,
      modeAccrualDesc: TK.modeAccrualDesc,
      // 🔴 R780：折叠入口文案（结果区下方，不是页面顶部）
      moreCaliber: TK.moreCaliber,
      moreCaliberHint: TK.moreCaliberHint,
      commissionBaseNote: TK.commissionBaseNote,
      amountBadTip: TERMS.ui.amountBadTip,
      qtyBadTip: TK.qtyBadTip,
      dishTitle: TK.dishTitle,
      dishPriceNote: TK.dishPriceNote,
      dishPick: TK.dishPick,
      dishPickPh: TK.dishPickPh,
      qty: TK.qty,
      addDish: TK.addDish,
      packTitle: TK.packTitle,
      packNote: TK.packNote,
      packTempPh: TK.packTempPh,
      packQty: TK.packQty,
      addPack: TK.addPack,
      paramsTitle: TK.paramsTitle,
      commissionMode: TK.commissionMode,
      commissionModeRate: TK.commissionModeRate,
      commissionModeFixed: TK.commissionModeFixed,
      commissionRate: TK.commissionRate,
      commissionRatePh: TK.commissionRatePh,
      commissionMin: TK.commissionMin,
      commissionMinPh: TK.commissionMinPh,
      commissionFixed: TK.commissionFixed,
      commissionFixedPh: TK.commissionFixedPh,
      deliveryFee: TK.deliveryFee,
      deliverySubsidy: TK.deliverySubsidy,
      promoFee: TK.promoFee,
      packFee: TK.packFee,
      packFeePh: TK.packFeePh,
      deliveryCustomer: TK.deliveryCustomer,
      deliveryCustomerPh: TK.deliveryCustomerPh,
      // R716：本单实收（可选）—— 填了按它算利润，不填按上面费率估
      actualTitle: TK.actualTitle,
      actualLabel: TK.actualLabel,
      actualPh: TK.actualPh,
      actualNote: TK.actualNote,
      actualModeTip: TK.actualModeTip,
      // R926m 三司一致方案
      actualTooHighTip: TK.actualTooHighTip,
      listedPriceLabel: TK.listedPriceLabel,
      listedPricePh: TK.listedPricePh,
      listedPriceNote: TK.listedPriceNote,
      paramsFoldTitle: TK.paramsFoldTitle,
      marginNote: TK.marginNote,
      marginNoteEstimate: TK.marginNoteEstimate,
      estimateNote: TK.estimateNote,
      accrualUnavailable: TK.accrualUnavailable,
      subsidyTitle: TK.subsidyTitle,
      subsidyUser: TK.subsidyUser,
      subsidyMerchant: TK.subsidyMerchant,
      payer: TK.payer,
      payerUnset: TK.payerUnset,
      payerMerchant: TK.payerMerchant,
      payerPlatform: TK.payerPlatform,
      resultTitle: TK.resultTitle,
      payment: TK.payment,
      // R716：实测模式下同一行改叫「标准单应付」（那个数不再是顾客实付）
      stdPayment: TK.stdPayment,
      receipt: TK.receipt,
      profit: TK.profit,
      receiptRate: TK.receiptRate,
      wfTitle: TK.wfTitle,
      wfReceipt: TK.wfReceipt,
      dishCost: TK.dishCost,
      packCost: TK.packCost,
      revenue: TK.revenue,
      expense: TK.expense,
      reverseTitle: TK.reverseTitle,
      targetProfit: TK.targetProfit,
      reverseBtn: TK.reverseBtn,
      reverseResult: TK.reverseResult,
      rateLowHint: TK.rateLowHint,
      save: TERMS.buttons.save,
      cancel: TERMS.buttons.cancel,
      cur: '¥',
      loading: TERMS.ui.loading,
      // R889：顶部短提示（批量导销量去菜单分析）
      tabCalcHintLine: TK.tabCalcHintLine,
      // P1 · 逐行毛利（外卖单订单 套餐毛利）
      itemGrossTitle: TK.itemGrossTitle,
      // R716：实测模式下逐行毛利之和会大于本单利润（行毛利没扣平台抽成），必须先讲清
      itemGrossActualNote: TK.itemGrossActualNote,
      itemGrossProfit: TK.itemGrossProfit,
      itemGrossMargin: TK.itemGrossMargin,
      // A9（2026-11-05）：明细锁定条文案（漏映射 ⇒ 渲染成空白且零报错，R124 同族）
      itemGrossLocked: TK.itemGrossLocked,
      itemGrossUnlockBtn: TK.itemGrossUnlockBtn,
      itemComboTag: TK.itemComboTag,
    },
    // 🔴 R780：口径不再做成顶部 tab —— 默认就是到手算法；总额法只在结果区下方折叠里看。
    //   mode 保留恒为 'cash'（下游 view 与守卫仍读它），不要再给用户切。
    mode: 'cash',
    moreOpen: false,       // 「更多：换个算法看」默认收起
    // 🔴 R926m M2：逐项费用（老板填不出的费率/推广/逐券拆分）默认折叠，不挡主流程
    paramsOpen: false,
    actualTooHigh: false,  // M4：实收高于"菜品小计+打包费" ⇒ 只提示不硬拦（豆包）
    dishes: [],            // 候选卡/套餐（含 card_type）
    items: [newItem()],
    packs: [newPack()],
    params: defaultParams(),
    // 承担方 picker：值序 = ['', 'merchant', 'platform']（未选/商家/平台）
    payerOptions: ['', 'merchant', 'platform'],
    payerLabels: [TK.payerUnset, TK.payerMerchant, TK.payerPlatform],
    badAmountCount: 0,     // 🔴 R596：读不成金额的框数（>0 时横幅提示；计算/反算前硬拦）
    badQtyCount: 0,        // 🔴 R598：读不成份数的框数（行还在，但该行金额按 0 算）
    result: null,          // calcTakeawayOrder 双口径输出
    reverseResultFen: 0,
    targetProfitYuan: '',
    loading: true,
    saving: false,
  },

  onLoad() {
    this.load();
  },

  async load() {
    try {
      await api.ensureShop();
      // 候选卡/套餐：非套餐卡（单品）+ 套餐卡都可作为一单的组成项
      const cd = await api.call('getCostCard', {});
      const dishes = (cd.list || []).map((c) => ({
        card_id: c.card_code,
        name: c.name || '',
        card_type: c.card_type,
        unit_cost_fen: c.total_cost_fen || 0,
        price_fen: c.price_fen || 0,
      }));
      // 读回平台参数默认值（shop_switch.m3_takeaway_params）
      let params = defaultParams();
      try {
        const sc = await api.call('getShopContext', {});
        if (sc.takeaway_params) {
          const saved = JSON.parse(sc.takeaway_params);
          params = Object.assign(defaultParams(), saved, {
            s_user: Object.assign(defaultParams().s_user, saved.s_user),
            s_merchant: Object.assign(defaultParams().s_merchant, saved.s_merchant),
          });
        }
      } catch (e) { /* 参数读失败用默认，不阻断 */ }
      this.setData({ dishes, params, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  // ===== 录入事件 =====
  // 🔴 R780：只切折叠显示，绝不改 mode / 不动计算（两套数一次算完）
  // 🔴 R926m M2：逐项费用折叠开关
  onToggleParamsFold() { this.setData({ paramsOpen: !this.data.paramsOpen }); },

  // 🔴 R926m M4：实收校验——只提示、不硬拦（豆包：平台补贴场景实收可高于顾客支付额）。
  //   比较基数 = 菜品小计 + 打包费（功夫：**不含配送费**，避免老板填了不含配送费的实收被误报）。
  checkActualTooHigh() {
    const p = this.data.params || {};
    const fen = (v) => Math.round(Number(((Number(v) || 0) * 100).toFixed(10)));
    const receipts = fen(p.actual_receipt_yuan);
    if (receipts <= 0) { if (this.data.actualTooHigh) this.setData({ actualTooHigh: false }); return; }
    let goods = 0;
    (this.data.items || []).forEach((it) => {
      const d = (this.data.dishes || []).find((x) => x.card_id === it.card_id);
      if (d) goods += (Number(d.price_fen) || 0) * (Number(it.qty) || 0);
    });
    const base = goods + fen(p.pack_fee_yuan);
    const tooHigh = base > 0 && receipts > base;
    if (tooHigh !== this.data.actualTooHigh) this.setData({ actualTooHigh: tooHigh });
  },

  onToggleMore() { this.setData({ moreOpen: !this.data.moreOpen }); },
  onItemPick(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const opt = this.data.dishes[Number(e.detail.value)];
    if (!opt) return;
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { card_id: opt.card_id, card_name: opt.name });
    this.setData({ items });
  },
  onItemQty(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { qty: e.detail.value });
    this.setData({ items });
  },
  addItem() { this.setData({ items: this.data.items.concat([newItem()]) }); },
  delItem(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rest = this.data.items.filter((x, i) => i !== idx);
    this.setData({ items: rest.length ? rest : [newItem()] });
  },
  onPackPrice(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const packs = this.data.packs.slice();
    packs[idx] = Object.assign({}, packs[idx], { unit_price_yuan: e.detail.value });
    this.setData({ packs });
    this.checkAmounts(); // 🔴 R596：改打包单价即体检
  },
  onPackQty(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const packs = this.data.packs.slice();
    packs[idx] = Object.assign({}, packs[idx], { qty: e.detail.value });
    this.setData({ packs });
  },
  addPack() { this.setData({ packs: this.data.packs.concat([newPack()]) }); },
  delPack(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rest = this.data.packs.filter((x, i) => i !== idx);
    this.setData({ packs: rest.length ? rest : [newPack()] });
  },
  onParam(e) {
    const field = e.currentTarget.dataset.field;   // params 顶层字段名
    const params = this.data.params;
    params[field] = e.detail.value;
    this.setData({ params });
    this.checkAmounts(); // 🔴 R596：改费率/补贴/配送/打包即体检
    this.checkActualTooHigh(); // 🔴 R926m M4：实收高于基数只提示不硬拦
  },
  onCommissionMode(e) {
    this.setData({ 'params.commission_mode': e.detail.value });
  },
  onSubsidyAmount(e) {
    const which = e.currentTarget.dataset.which;   // 's_user' | 's_merchant'
    const params = this.data.params;
    params[which].amount_yuan = e.detail.value;
    this.setData({ params });
    this.checkAmounts(); // 🔴 R596：改补贴金额即体检
  },
  onPayer(e) {
    const which = e.currentTarget.dataset.which;
    const idx = Number(e.detail.value);
    const params = this.data.params;
    params[which].payer = this.data.payerOptions[idx] || '';
    this.setData({ params });
  },
  onTargetProfit(e) { this.setData({ targetProfitYuan: e.detail.value }, () => this.checkAmounts()); },

  // 🔴 R596：金额/百分比可读性体检（只判定、不改数、不静默清洗）。
  //   为什么必须：buildOrder 用 `Number(v) || 0` 转分 —— 「1,200」「１２００」「88元」静默变 0；
  //   佣金率读不成 ⇒ 佣金按 0 ⇒ 到手虚高；补贴/配送/打包读不成 ⇒ 到手同样虚高，全程零报错。
  checkAmounts() {
    const p = this.data.params || {};
    const f = {
      commission_rate: p.commission_rate,
      commission_min_yuan: p.commission_min_yuan,
      commission_fixed_yuan: p.commission_fixed_yuan,
      delivery_fee_yuan: p.delivery_fee_yuan,
      delivery_subsidy_yuan: p.delivery_subsidy_yuan,
      promo_yuan: p.promo_yuan,
      pack_fee_yuan: p.pack_fee_yuan,
      delivery_customer_yuan: p.delivery_customer_yuan,
      // 🔴 R716：实收必须进体检。读不成（「22.5元」「1,200」）时 buildOrder 会静默转 0
      //   ⇒ 老板以为按实收算了，实际退回估算 —— 两个数都不报错，只差一截，最难发现。
      actual_receipt_yuan: p.actual_receipt_yuan,
      subsidy_user_yuan: (p.s_user || {}).amount_yuan,
      subsidy_merchant_yuan: (p.s_merchant || {}).amount_yuan,
      targetProfitYuan: this.data.targetProfitYuan,
    };
    const packs = this.data.packs || [];
    for (let i = 0; i < packs.length; i++) f['pack' + i] = packs[i] && packs[i].unit_price_yuan;
    const bad = AmountInput.findUnreadable(f);
    // 🔴 R598：份数（items[].qty / packs[].qty）读不成 ⇒ `Number(qty)||0` ⇒ 该行金额按 0 算。
    //   行还在（金额变 0），比"整行消失"可见，但仍会少算收入/成本 ⇒ 与金额分开计数、分开讲。
    let q = 0;
    const chkQ = (v) => { if (!AmountInput.classifyAmount(v).readable) q++; };
    const items = this.data.items || [];
    for (let i = 0; i < items.length; i++) chkQ(items[i] && items[i].qty);
    for (let i = 0; i < packs.length; i++) chkQ(packs[i] && packs[i].qty);
    if (bad.length !== this.data.badAmountCount) this.setData({ badAmountCount: bad.length });
    if (q !== this.data.badQtyCount) this.setData({ badQtyCount: q });
    return bad.length + q;
  },

  // 🔴 R599b：读不成时**不能静默 return** —— 横幅在按钮上方，老板滑到按钮就看不见，
  //   点了没反应 = 以为"按钮坏了"。照成本卡页（R547/R597）的做法弹窗，金额/份数分开讲。
  warnBadAmounts() {
    const tips = [];
    if (this.data.badAmountCount > 0) tips.push(this.data.t.amountBadTip);
    if (this.data.badQtyCount > 0) tips.push(this.data.t.qtyBadTip);
    wx.showModal({ content: tips.join('\n'), showCancel: false, confirmText: TERMS.buttons.gotIt });
  },

  // ===== 组装订单（元→分） =====
  buildOrder() {
    const fen = (v) => Math.round(Number(((Number(v) || 0) * 100).toFixed(10)));
    const p = this.data.params;
    const items = this.data.items.filter((it) => it.card_id).map((it) => ({ card_id: it.card_id, qty: Number(it.qty) || 0 }));
    const packs = this.data.packs.filter((pk) => fen(pk.unit_price_yuan) > 0).map((pk) => ({ qty: Number(pk.qty) || 0, unit_price_fen: fen(pk.unit_price_yuan) }));
    const params = {
      commission_mode: p.commission_mode,
      commission_rate: Number(p.commission_rate) || 0,
      commission_min_fen: fen(p.commission_min_yuan),
      commission_fixed_fen: fen(p.commission_fixed_yuan),
      delivery_fee_fen: fen(p.delivery_fee_yuan),
      delivery_subsidy_fen: fen(p.delivery_subsidy_yuan),
      promo_fen: fen(p.promo_yuan),
      pack_fee_fen: fen(p.pack_fee_yuan),
      delivery_customer_fen: fen(p.delivery_customer_yuan),
      // R716：实收（选填）。空串⇒0⇒calcTakeawayOrder 走估算，不把 0 当「实收 0 元」
      actual_receipt_fen: fen(p.actual_receipt_yuan),
      // 🔴 R926m M5：外卖实付价（顾客下单页价格）——只在**未填实收**时注入，避免两个收入基数并存致结果跳变（功夫）。
      //   calcTakeawayOrder 会把 item.price_fen 覆盖到售价基数（见下方 overrideListedPrice），零算法改动。
      listed_price_yuan: p.actual_receipt_yuan ? '' : p.listed_price_yuan,
      s_user: { amount_fen: fen(p.s_user.amount_yuan), payer: p.s_user.payer || null },
      s_merchant: { amount_fen: fen(p.s_merchant.amount_yuan), payer: p.s_merchant.payer || null },
    };
    return { items, packs, params };
  },
  lookup(id) {
    const d = this.data.dishes.find((x) => x.card_id === id);
    if (!d) return {};
    // 🔴 R926m M5：外卖实付价覆盖成本卡堂食价——只改 lookup 出参的 price_fen，
    //   生产引擎 calcTakeawayOrder 一行不动（零算法改动承诺）；两处调用点（onCalc/onReverse 挂牌价反算）同效。
    //   功夫裁决：实收已填时忽略售价框（buildOrder 已把 listed_price_yuan 置空）⇒ 不会两个基数并存。
    // 🔴 R926s（自我审计真缺口）：实收已填时**忽略售价框**——与 buildOrder 同源。
    //   原实现 buildOrder 清空了 order.params.listed，但 lookup 读的是 this.data.params（没清），
    //   ⇒ 老板先填售价再填实收后，顶层利润对（实收-成本），但逐行毛利 lines 仍按旧售价虚高。
    const prm = this.data.params || {};
    const lp = prm.actual_receipt_yuan
      ? 0
      : Math.round(Number(((Number(prm.listed_price_yuan) || 0) * 100).toFixed(10)));
    return {
      unit_cost_fen: d.unit_cost_fen,
      price_fen: lp > 0 ? lp : d.price_fen,
      card_type: d.card_type,
      name: d.name,
    };
  },

  // ===== 计算（A9：算免费，逐行明细按权益分层）=====
  // 🔴 A9（2026-11-05 · 规范 v1.1 §1 铁律 R1「算免费、拿走收费」）：
  //   原实现在这里**直接 openPaywall 并 return** ⇒ 老板一个字都没看到就被弹窗。
  //   拦在「算」上，等于在价值产生那一刻收钱，而用户什么都没拿到 —— 这是 R1 明确禁止的位置。
  //   现改为：**汇总恒出**（付款/实收/毛利/到手率/成本，都是"这一单挣不挣"的直接判断依据），
  //   **逐行毛利明细**按权益分层 —— 那才是加工结论（哪道菜在亏、哪个套餐给平台白干）。
  // 🔴 仍保留 `fetchEntitlement` 调用，但它的角色从「拦截」变成「分层判据」，**不许删**：
  //   守卫 L8-① 要求「调用付费能力纯函数的方法体，必须在同一方法体内过 fetchEntitlement」，
  //   删了会让"同页面有的入口拦、有的不拦"这条不变量失去看护。
  async onCalc() {
    const ent = await fetchEntitlement().catch(() => null);
    const isPaid = !!(ent && ent.is_active);
    // 🔴 R596：金额读不成 ⇒ 不出数（否则 0 会被当真实金额算出一份"假结果"）
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    const result = calcTakeawayOrder(order, (id) => this.lookup(id));
    const fmt = (fen) => (fen / 100).toFixed(2);
    // 🔴 P1 · 逐行毛利明细：本单每道菜/套餐的毛利额与毛利率（套餐行单独特「套餐」标签）。
    //   A9：免费档**不返回**这些行（不是前端隐藏，是压根不下发 —— 前端隐藏能被调试工具看到）。
    const items = !isPaid ? [] : (result.lines || []).map((ln) => ({
      name: ln.name || '',
      is_combo: ln.is_combo,
      qty: ln.qty,
      gross_profit: fmt(ln.gross_profit_fen),
      gross_margin: ln.gross_margin_pct,
    }));
    this.setData({
      result,
      view: {
        payment: fmt(result.cash.payment_fen),
        receipt: fmt(result.cash.receipt_fen),
        profit: fmt(result.cash.profit_fen),
        receipt_rate: result.cash.receipt_rate,
        dish_cost: fmt(result.cash.dish_cost_fen),
        pack_cost: fmt(result.cash.pack_cost_fen),
        // 🔴 R716：实测实收 ⇒ 总额法不可用。**给空串不给 '0.00'** —— 0.00 会被读成
        //   「这单总额法算出来是 0」，而真相是「这套输入下算不了」。缺口要说出来。
        revenue: result.accrual.available ? fmt(result.accrual.revenue_fen) : '',
        expense: result.accrual.available ? fmt(result.accrual.expense_fen) : '',
        profit_accrual: result.accrual.available ? fmt(result.accrual.profit_fen) : '',
        // R716：实收是老板手填 ⇒ 换展示分支；并给出「估算实收」做对照（差多少＝加价与折让总量）
        is_actual: result.cash.is_actual,
        actual_receipt: fmt(result.cash.actual_receipt_fen),
        estimated_receipt: fmt(result.cash.estimated_receipt_fen),
        accrual_available: result.accrual.available,
        // R716：{est} = 按参数估算的实收 —— 一句话同时答「费率有没有重复扣」和「你的参数估得准不准」
        actualModeTip: String(TK.actualModeTip).replace('{est}', fmt(result.cash.estimated_receipt_fen)),
        // 到手率可能是 null（实测模式 / 顾客支付为 0）⇒ 不能 `null < 70` 那样隐式判
        rate_low: result.cash.receipt_rate != null && result.cash.receipt_rate < 70,
        // P1 · 逐行毛利（外卖单订单 套餐毛利）
        items,
        // A9：明细未下发 ⇒ 出「已算出汇总 + 展开入口」，不出空白区（空白区会被当成"坏了"）
        itemsLocked: !isPaid,
        // R615 M3 决策台 Q3：把「到手率」拆成瀑布 —— 佣金/配送/补贴/推广各占几个点，
        //   并给「到手率再低几个点就白干」。占比 + 到手率 ≡ 100%（守卫 B-⑩ 钉住）。
        waterfall: (() => {
          // 🔴 R716：实测实收时不画瀑布。瀑布每段的分母是 `payment`（标准单应付），
          //   而实收里已经混进了加价/满减 —— 各项占比重加起来对不上 100%，
          //   条会显示成「佣金 14% + 实收 76%」这种自相矛盾的图。宁可不画。
          if (result.cash.is_actual) return null;
          const wf = M3D.buildTakeawayWaterfall(result.cash);
          if (!wf.ok) return null;
          const LABEL = {
            commission: TK.wfItemCommission, delivery: TK.wfItemDelivery,
            deliverySubsidy: TK.wfItemDeliverySubsidy,
            subsidyMerchant: TK.wfItemSubsidyMerchant, promo: TK.wfItemPromo,
          };
          return {
            receiptPct: wf.receiptRatePct,
            breakEvenText: wf.breakEvenDropPct == null ? ''
              : String(TK.wfBreakEven).replace('{pct}', String(wf.breakEvenDropPct)),
            items: wf.items.filter((x) => x.pct > 0)
              .map((x) => ({ key: x.key, pct: x.pct, label: LABEL[x.key] || x.key })),
          };
        })(),
      },
    });
  },

  // A9：从「明细锁定条」进升级。**不重算**（汇总已在页面上，重算等于把免费的东西再收费一次）。
  onUnlockItems() {
    openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
  },

  // ===== 挂牌价反算（P* = 商品挂牌总价，不含打包费）=====
  // 🔴 R299（缺陷 T3 · 静默错数且**直接害钱**）：原实现读 `this.data.result`（只有点过「计算」才有值）
  //   ⇒ 两条错路：
  //     ① **没点过「计算」直接点「反算」** ⇒ `dish_cost_fen` / `pack_cost_fen` 都取 0
  //        ⇒ `reverseListedPrice` 的分子 = `0 + 0 + 目标利润 + 补贴 + 配送 + 顾客配送费 − 打包费`
  //        ⇒ **完全没有食材成本与包装成本** ⇒ 反算出的挂牌价**严重偏低**，
  //        而界面照常显示「反算挂牌价：¥X」⇒ **老板照它定价就是亏本卖**（零报错）。
  //     ② 点过「计算」后**改了菜品 / 数量 / 打包**再点反算 ⇒ 用的是**上一次的旧成本**。
  //   修法：**按当前录入自算**（同一份纯单源 `calcTakeawayOrder`，零新增口径），不再读 `this.data.result`。
  // 🔴 R299（缺陷 T4 · 付费墙缺口）：本入口原先**不过付费墙**（同页「计算」过了 `fetchEntitlement`）
  //   ⇒ 未开通用户可直接用反算 —— 而反算属**同一个**付费能力 `m3_takeaway`。
  //   口径与 `onCalc` **逐字对齐**（不自造判断分支，守 R159）。
  async onReverse() {
    const ent = await fetchEntitlement().catch(() => null);
    if (!ent || !ent.is_active) {
      openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
      return;
    }
    // 🔴 R596：金额读不成 ⇒ 不反算（否则 0 会被当真实金额，反算出的挂牌价直接把人带向亏本定价）
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    // 🔴 未选菜品 ⇒ 与「计算」**同一句提示**且**不产出数**（否则会用零成本算出一个看着合理的挂牌价）
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    const cur = calcTakeawayOrder(order, (id) => this.lookup(id));
    const subsidyMerchantFen =
      (order.params.s_user.payer === 'merchant' ? order.params.s_user.amount_fen : 0) +
      (order.params.s_merchant.payer === 'merchant' ? order.params.s_merchant.amount_fen : 0);
    const pStar = reverseListedPrice({
      dish_cost_fen: cur.cash.dish_cost_fen,
      pack_cost_fen: cur.cash.pack_cost_fen,
      target_profit_fen: Math.round(Number(((Number(this.data.targetProfitYuan) || 0) * 100).toFixed(10))),
      subsidy_merchant_fen: subsidyMerchantFen,
      delivery_fee_fen: order.params.delivery_fee_fen,
      delivery_customer_fen: order.params.delivery_customer_fen,
      pack_fee_fen: order.params.pack_fee_fen,
      // 🔴 R547（M4）：这三项原实现**一个都没送** —— 而它们都在到手口径里扣钱：
      //   推广费（promo）与配送补贴直接减少实收，固定佣金模式下 `commission_rate` 恒 0
      //   ⇒ 反算出的挂牌价系统性偏低（老板照它定价就少赚），而界面照常显示"反算挂牌价 ¥X"。
      //   取值一律走**同一份** `calcTakeawayOrder` 出参（`cur.cash.*`），不自算第二份真相源。
      delivery_subsidy_fen: cur.cash.delivery_subsidy_fen,
      promo_fen: cur.cash.promo_fen,
      commission_mode: order.params.commission_mode,
      commission_fixed_fen: order.params.commission_fixed_fen,
      commission_rate: order.params.commission_rate,
    });
    this.setData({ reverseResultFen: pStar, reverseResultYuan: pStar > 0 ? (pStar / 100).toFixed(2) : '' });
  },

  // ===== 保存平台参数默认值（shop_switch，试算结果不落库）=====
  async onSaveParams() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    try {
      await api.call('saveShopSetting', { takeaway_params: JSON.stringify(this.data.params) });
      wx.showToast({ title: TERMS.ui.savedDone, icon: 'success' });
    } catch (e) { api.toastError(e); }
    this.setData({ saving: false });
  },

});
