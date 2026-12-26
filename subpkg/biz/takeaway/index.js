// subpkg/biz/takeaway/index.js —— M3.17 外卖每单赚多少（纯试算页）
//
// 🔴 R976（李老师 2026-12-26 拍板 · 方案 B）：砍掉「按费率估算」，只留实收一条路 ——
//   · 收入只有一个来源：老板从外卖后台抄来的「商家实收」（必填）；
//   · 本单菜品/套餐只取成本卡里的「单份成本」（不用成本卡售价当外卖价）；
//   · 这单赚多少 = 商家实收 − 菜品成本 − 包材成本（金额口径由 utils/takeawayDerive.js 单源算，页面只做展示换算）；
//   · 页面不再有 堂食价 / 外卖加价 / 满减 / 标准单应付 / 佣金 / 配送 / 补贴 / 瀑布 / 到手率 / 总额法；
//   · 试算结果不落库：不保存实收、不保存平台参数；只读 getCostCard 取候选菜/套餐（含成本）。
// ⚠️ 付费域（m3_takeaway · A9「算免费、拿走收费」）：算与汇总恒出；
//     逐行菜品成本明细（哪个菜占了多少成本）与目标利润反算按权益分层（fetchEntitlement / openPaywall）。
const api = require('../../../utils/api.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { openPaywall } = require('../../../utils/paywall.js');
const { fetchEntitlement } = require('../../../utils/entitlement.js');
const { calcTakeawayOrder, requiredReceipt } = require('../../../utils/takeawayDerive.js');
// 🔴 R596：金额「读不成」判定（与 M1/M2/M3/库存/资产/矩阵/团购同一件，见 utils/amountInput.js 头注）
const AmountInput = require('../../../utils/amountInput.js');

const TK = TERMS.ledger.takeaway;

const _ridPrefix = 'k' + Date.now().toString(36) + '_';
let _ridSeq = 0;
function ensureRid(r) {
  if (!r) r = {};
  if (!r.rid) r.rid = _ridPrefix + (_ridSeq++).toString(36);
  return r;
}
function newItem() { return ensureRid({ card_id: '', card_name: '', qty: '1', unit_cost_yuan: '', line_cost_yuan: '' }); }
function newPack() { return ensureRid({ material_id: '', qty: '1', unit_price_yuan: '' }); }

Page({
  data: {
    t: {
      tabCalcHintLine: TK.tabCalcHintLine,
      leadNote: TK.leadNote,
      dishTitle: TK.dishTitle,
      dishPickPh: TK.dishPickPh,
      unitCostLab: TK.unitCostLab,
      dishCostTotal: TK.dishCostTotal,
      qty: TK.qty,
      qtyBadTip: TK.qtyBadTip,
      addDish: TK.addDish,
      packTitle: TK.packTitle,
      packTempPh: TK.packTempPh,
      packQty: TK.packQty,
      addPack: TK.addPack,
      actualTitle: TK.actualTitle,
      actualLabel: TK.actualLabel,
      actualPh: TK.actualPh,
      actualNote: TK.actualNote,
      calcBtn: TK.calcBtn,
      resultTitle: TK.resultTitle,
      receipt: TK.receipt,
      dishCost: TK.dishCost,
      packCost: TK.packCost,
      profit: TK.profit,
      resultNote: TK.resultNote,
      itemCostTitle: TK.itemCostTitle,
      itemCostLocked: TK.itemCostLocked,
      itemCostUnlockBtn: TK.itemCostUnlockBtn,
      itemComboTag: TK.itemComboTag,
      reverseTitle: TK.reverseTitle,
      targetProfit: TK.targetProfit,
      reverseBtn: TK.reverseBtn,
      reverseResult: TK.reverseResult,
      amountBadTip: TERMS.ui.amountBadTip,
      cur: '¥',
      loading: TERMS.ui.loading,
    },
    dishes: [],            // 候选卡/套餐（含成本）
    items: [newItem()],    // 本单菜品：card_id + qty
    packs: [newPack()],    // 包材
    actualReceiptYuan: '', // 商家实收（唯一收入入口，必填）
    targetProfitYuan: '',
    reverseResultYuan: '',
    dishCostTotalYuan: '0.00',
    hasDish: false,
    costRows: [],          // 本单各菜品成本明细（付费分层）
    itemsLocked: false,
    view: null,            // 结果区展示值
    badAmountCount: 0,     // 🔴 R596：读不成金额的框数（>0 时横幅提示；计算/反算前硬拦）
    badQtyCount: 0,        // 🔴 R598：读不成份数的框数（行还在，但该行金额按 0 算）
    loading: true,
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
      }));
      this.setData({ dishes, loading: false });
      this.recalcItems(this.data.items);
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  // 菜品行：每份成本（来自成本卡，只做分→元展示换算）+ 行小计 + 合计
  recalcItems(nextItems) {
    const dishes = this.data.dishes || [];
    let totalFen = 0;
    let has = false;
    const rows = (nextItems || []).map((it) => {
      const d = dishes.find((x) => x.card_id === it.card_id);
      const unitFen = d ? (Number(d.unit_cost_fen) || 0) : 0;
      const qtyNum = Number(it.qty) || 0;
      const lineFen = Math.round(unitFen * qtyNum);
      if (d) { has = true; totalFen += lineFen; }
      return Object.assign({}, it, {
        card_name: d ? d.name : '',
        unit_cost_yuan: d ? api.fenToYuan(unitFen) : '',
        line_cost_yuan: d ? api.fenToYuan(lineFen) : '',
      });
    });
    this.setData({ items: rows, dishCostTotalYuan: api.fenToYuan(totalFen), hasDish: has });
  },

  // ===== 录入事件 =====
  onItemPick(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const opt = this.data.dishes[Number(e.detail.value)];
    if (!opt) return;
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { card_id: opt.card_id, card_name: opt.name });
    this.recalcItems(items);
  },
  onItemQty(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { qty: e.detail.value });
    this.recalcItems(items);
  },
  addItem() { this.recalcItems(this.data.items.concat([newItem()])); },
  delItem(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rest = this.data.items.filter((x, i) => i !== idx);
    this.recalcItems(rest.length ? rest : [newItem()]);
  },
  onPackPrice(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const packs = this.data.packs.slice();
    packs[idx] = Object.assign({}, packs[idx], { unit_price_yuan: e.detail.value });
    this.setData({ packs });
    this.checkAmounts(); // 🔴 R596：改包材单价即体检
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
  onActual(e) { this.setData({ actualReceiptYuan: e.detail.value }); this.checkAmounts(); },
  onTargetProfit(e) { this.setData({ targetProfitYuan: e.detail.value }, () => this.checkAmounts()); },

  // 🔴 R596：金额/份数可读性体检（只判定、不改数、不静默清洗）。
  //   为什么必须：buildOrder 用 `Number(v) || 0` 转分 —— 「1,200」「１２００」「88元」静默变 0；
  //   实收读不成 ⇒ 退回 0 ⇒ 拒算（不产出数），而不是"按 0 元实收"算出一个假利润。
  checkAmounts() {
    const f = {
      actual_receipt_yuan: this.data.actualReceiptYuan,
      targetProfitYuan: this.data.targetProfitYuan,
    };
    const packs = this.data.packs || [];
    for (let i = 0; i < packs.length; i++) f['pack' + i] = packs[i] && packs[i].unit_price_yuan;
    const bad = AmountInput.findUnreadable(f);
    // 🔴 R598：份数（items[].qty / packs[].qty）读不成 ⇒ `Number(qty)||0` ⇒ 该行金额按 0 算。
    let q = 0;
    const chkQ = (v) => { if (!AmountInput.classifyAmount(v).readable) q++; };
    const items = this.data.items || [];
    for (let i = 0; i < items.length; i++) chkQ(items[i] && items[i].qty);
    for (let i = 0; i < packs.length; i++) chkQ(packs[i] && packs[i].qty);
    if (bad.length !== this.data.badAmountCount) this.setData({ badAmountCount: bad.length });
    if (q !== this.data.badQtyCount) this.setData({ badQtyCount: q });
    return bad.length + q;
  },

  // 🔴 R599b：读不成时**不能静默 return** —— 横幅在按钮上方，老板滑到按钮就看不见，点了没反应 = 以为"按钮坏了"。
  warnBadAmounts() {
    const tips = [];
    if (this.data.badAmountCount > 0) tips.push(this.data.t.amountBadTip);
    if (this.data.badQtyCount > 0) tips.push(this.data.t.qtyBadTip);
    wx.showModal({ content: tips.join('\n'), showCancel: false, confirmText: TERMS.buttons.gotIt });
  },

  // ===== 组装订单：菜品只传 card_id + qty（成本从成本卡查）；收入只认商家实收 =====
  buildOrder() {
    const actualFen = api.yuanToFen(this.data.actualReceiptYuan);
    const items = this.data.items.filter((it) => it.card_id).map((it) => ({ card_id: it.card_id, qty: Number(it.qty) || 0 }));
    const packs = this.data.packs
      .filter((pk) => api.yuanToFen(pk.unit_price_yuan) > 0)
      .map((pk) => ({ qty: Number(pk.qty) || 0, unit_price_fen: api.yuanToFen(pk.unit_price_yuan) }));
    return { items, packs, params: { actual_receipt_fen: actualFen } };
  },

  lookup(id) {
    const d = this.data.dishes.find((x) => x.card_id === id);
    if (!d) return {};
    // R976：外卖只取成本——price_fen 恒 0，不再拿成本卡售价当外卖价
    return { unit_cost_fen: d.unit_cost_fen, price_fen: 0, card_type: d.card_type, name: d.name };
  },

  // ===== 计算（A9：算免费，逐行明细按权益分层）=====
  async onCalc() {
    const ent = await fetchEntitlement().catch(() => null);
    const isPaid = !!(ent && ent.is_active);
    // 🔴 R596：金额读不成 ⇒ 不出数
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    // R976：实收是唯一收入来源 ⇒ 没填（或填 0）不出利润数，直说先填实收
    if (!(order.params.actual_receipt_fen > 0)) { api.say(TK.needActualTip); return; }
    const result = calcTakeawayOrder(order, (id) => this.lookup(id));
    const view = {
      receipt: api.fenToYuan(result.cash.receipt_fen),
      dish_cost: api.fenToYuan(result.cash.dish_cost_fen),
      pack_cost: api.fenToYuan(result.cash.pack_cost_fen),
      profit: api.fenToYuan(result.cash.profit_fen),
    };
    // P1 · 逐行菜品成本（付费档下发；免费档不下发行数据，不是前端隐藏）
    const costRows = isPaid ? (result.lines || []).map((ln) => ({
      name: ln.name || '',
      is_combo: ln.is_combo,
      qty: ln.qty,
      unit_cost: api.fenToYuan(ln.unit_cost_fen),
      line_cost: api.fenToYuan(ln.line_cost_fen),
    })) : [];
    this.setData({ view, costRows, itemsLocked: !isPaid });
  },

  // A9：从「明细锁定条」进升级。**不重算**（汇总已在页面上）。
  onUnlockItems() {
    openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
  },

  // ===== 目标利润反算（实收口径的逆运算）：想这单赚 X 元 ⇒ 商家实收至少要到 X + 菜品成本 + 包材成本 =====
  async onReverse() {
    const ent = await fetchEntitlement().catch(() => null);
    if (!ent || !ent.is_active) {
      openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
      return;
    }
    // 🔴 R596：金额读不成 ⇒ 不反算
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    // 未选菜品 ⇒ 与「计算」同一句提示且不产出数
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    const targetFen = api.yuanToFen(this.data.targetProfitYuan);
    if (!(targetFen > 0)) { api.say(TK.reverseEmpty); return; }
    // 按**当前录入**自算成本（同一份 calcTakeawayOrder 出参，不读上次计算结果）
    const cur = calcTakeawayOrder(order, (id) => this.lookup(id));
    const needFen = requiredReceipt({
      dish_cost_fen: cur.cash.dish_cost_fen,
      pack_cost_fen: cur.cash.pack_cost_fen,
      target_profit_fen: targetFen,
    });
    this.setData({ reverseResultYuan: needFen > 0 ? api.fenToYuan(needFen) : '' });
  },

});
