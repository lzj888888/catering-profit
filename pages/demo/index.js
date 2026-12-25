// pages/demo/index.js —— R971 模拟示范店 · 整店形态（仿真实首页 + 四块真交互 + 渐进导览）
// 首页照真实店铺首页：deep-blue hero（本月利润 + 三列）+ 三张模块卡 + 仿底栏；
// 四块真交互：月度账→结果、成本卡/原料库、套餐、经营盈亏沙盘。全程本地纯引擎重算。
// 🔴 零云函数、零网络请求、零写库、零本地存储；仅 owner 可进，成本录入员直接回 M3。
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const store = require('../../utils/demo/store');
const seed = require('../../utils/demo/seed');
const app = getApp();

const T = TERMS.card.demoPage;

let guideShown = false; // 本次运行已展示过导览 ⇒ 再次进入不重复强制

function fenToYuan(fen) {
  const n = Number(fen) || 0;
  return String(Math.round(n) / 100);
}
function yuanToFen(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return -1;
  return Math.round(Number((n * 100).toFixed(10)));
}
function pctText(v) {
  return String(Math.round((Number(v) || 0) * 100) / 100);
}

Page({
  data: {
    page: {
      badge: T.badge, backHome: T.backHome, reset: T.reset, switchShop: T.switchShop,
      guideSkip: T.guideSkip, guideNext: T.guideNext,
    },
    t: {
      cur: '¥',
      yuan: '元',
      restoreOne: '↺',
    },
    home: T.home, month: T.month, result: T.result, cards: T.cards,
    cardEdit: T.cardEdit, combo: T.combo, sandbox: T.sandbox, mine: T.mine,
    view: 'home',
    guideStep: 0,
    guideText: '',
    guideIdx: '',
    modified: false,
    incomeRows: [],
    expenseGroups: [],
    directYuan: '',
    res: { profitYuan: '', incomeYuan: '', costYuan: '', gmText: '', expenseYuan: '', materialYuan: '', grossYuan: '', breakEvenYuan: '', diffYuan: '', diffLab: '', plain: '', diag: '', costRows: [] },
    cardList: [],
    materialRows: [],
    curCard: { card_code: '', name: '', unitCostYuan: '', grossYuan: '', marginText: '', priceYuan: '', auxYuan: '', lossText: '', lines: [] },
    comboView: { card_code: '', name: '', priceYuan: '', costYuan: '', grossYuan: '', marginText: '', singleTotalYuan: '', insightText: '', subs: [] },
    sandboxView: { fixedYuan: '', varText: '', targetYuan: '', breakEvenYuan: '', targetRevYuan: '' },
  },

  onLoad() {
    // 仅 owner 可进；成本录入员按角色隔离直接回 M3，不接触营收/利润
    if (app && app.globalData && app.globalData.role === 'cost_clerk') {
      wx.switchTab({ url: '/pages/m3/hub', fail: () => {} });
      return;
    }
    // fail-closed：边界不自洽直接回原始样例，绝不显示脏数
    if (!store.checkBoundary().ok) store.reset();
    store.markEntered();
    this.refresh();
    if (!guideShown) {
      guideShown = true;
      this.setData({ guideStep: 1 });
      this.applyGuide();
    }
  },

  applyGuide() {
    const s = this.data.guideStep;
    const txt = s === 1 ? T.guide.s1 : s === 2 ? T.guide.s2 : s === 3 ? T.guide.s3 : '';
    const idx = s ? T.guideProgress.replace('{i}', String(s)) : '';
    this.setData({ guideText: txt, guideIdx: idx });
  },

  refresh() {
    const st = store.getState();
    const r = seed.calcAll(st);
    const m = r.monthly;
    const sb = r.sandbox;
    const baseline = seed.ANCHORS.operationRefProfitFen;
    const diff = m.operationRefProfitFen - baseline;
    const diffYuan = diff === 0 ? '' : fenToYuan(Math.abs(diff));

    const matName = {};
    for (const x of st.materials) matName[x.key] = x.name;
    const expenseGroups = [
      { title: T.month.catStore, hotKey: seed.RENT_KEY, rows: this.rowsOf(st.expenseItems, 'expense_store_') },
      { title: T.month.catLabor, hotKey: '', rows: this.rowsOf(st.expenseItems, 'expense_labor_') },
      { title: T.month.catMarket, hotKey: '', rows: this.rowsOf(st.expenseItems, 'expense_market_') },
      { title: T.month.catOther, hotKey: '', rows: this.rowsOf(st.expenseItems, 'expense_other_') },
    ];

    // 成本卡编辑当前卡（单品）
    const cur = (st.cards || []).find((c) => c.card_code === this.data.curCard.card_code) || st.cards[0];
    const calcCard = (r.cards || []).find((c) => c.card_code === cur.card_code) || r.cards[0];
    const curCard = {
      card_code: cur.card_code,
      name: cur.name,
      unitCostYuan: fenToYuan(calcCard.unit_cost_fen),
      grossYuan: fenToYuan(calcCard.gross_profit_fen),
      marginText: pctText(calcCard.gross_margin_pct),
      priceYuan: fenToYuan(cur.price_fen),
      auxYuan: fenToYuan(cur.aux_fen),
      lossText: String(cur.loss_pct),
      lines: (cur.lines || []).map((ln, i) => ({
        material: ln.material, name: matName[ln.material] || ln.material, yuan: String(ln.quantity), index: i,
      })),
    };

    // 成本卡列表 = 3 张单品 + 1 张套餐
    const cardList = (r.cards || []).map((c) => ({
      card_code: c.card_code, name: c.name, isCombo: false, tag: T.cards.tagSingle,
      unitCostYuan: fenToYuan(c.unit_cost_fen), grossYuan: fenToYuan(c.gross_profit_fen),
      marginText: pctText(c.gross_margin_pct),
    })).concat((r.combos || []).map((c) => ({
      card_code: c.card_code, name: c.name, isCombo: true, tag: T.cards.tagCombo,
      unitCostYuan: fenToYuan(c.unit_cost_fen), grossYuan: fenToYuan(c.gross_profit_fen),
      marginText: pctText(c.gross_margin_pct),
    })));

    // 套餐
    const cbState = (st.combos || [])[0] || {};
    const cb = (r.combos || [])[0] || {};
    const subs = (cb.subs || []).map((sc) => ({
      name: sc.name, priceYuan: fenToYuan(sc.price_fen), costYuan: fenToYuan(sc.unit_cost_fen),
    }));
    const saveYuan = fenToYuan(cb.insight && cb.insight.customerSaveFen);
    const loseYuan = fenToYuan(Math.abs((cb.insight && cb.insight.merchantLoseFen) || 0));
    const comboView = {
      card_code: cb.card_code || '',
      name: cb.name || '',
      priceYuan: fenToYuan(cb.price_fen !== undefined ? cb.price_fen : cbState.price_fen),
      costYuan: fenToYuan(cb.unit_cost_fen),
      grossYuan: fenToYuan(cb.gross_profit_fen),
      marginText: pctText(cb.gross_margin_pct),
      singleTotalYuan: fenToYuan((cb.subs || []).reduce((s, x) => s + (Number(x.price_fen) || 0), 0)),
      insightText: T.combo.saveVal.replace('{v}', saveYuan) + ' · ' + T.combo.loseVal.replace('{v}', loseYuan),
      subs,
    };

    // 费用结构四类
    const expTotal = m.expenseTotalFen || 1;
    const sumPrefix = (prefix) => (st.expenseItems || []).reduce((s, it) => s + (it.item_key.indexOf(prefix) === 0 ? (Number(it.amountFen) || 0) : 0), 0);
    const costRows = [
      { name: T.month.catStore, val: sumPrefix('expense_store_') },
      { name: T.month.catLabor, val: sumPrefix('expense_labor_') },
      { name: T.month.catMarket, val: sumPrefix('expense_market_') },
      { name: T.month.catOther, val: sumPrefix('expense_other_') },
    ].map((x) => ({ name: x.name, yuan: fenToYuan(x.val), pct: pctText(Math.round((x.val / expTotal) * 10000) / 100) }));

    // 一句话现状（纯本地规则）
    let diag = T.result.diagOkText;
    if (m.operationRefProfitFen <= 0 || m.incomeTotalFen < sb.break_even_monthly_fen) {
      diag = T.result.diagLossText;
    } else if (m.grossMarginRatePct < 55 || m.expenseTotalFen > m.incomeTotalFen * 0.55) {
      diag = T.result.diagTightText;
    }

    const plain = T.result.plain
      .replace('{v}', fenToYuan(m.operationRefProfitFen))
      .replace('{p}', pctText(Math.round((m.operationRefProfitFen / (m.incomeTotalFen || 1)) * 10000) / 100));

    this.setData({
      incomeRows: (st.incomeItems || []).map((it) => ({
        item_key: it.item_key, item_name: it.item_name, yuan: fenToYuan(it.amountFen),
      })),
      expenseGroups,
      directYuan: fenToYuan(st.directConsumeFen),
      res: {
        profitYuan: fenToYuan(m.operationRefProfitFen),
        incomeYuan: fenToYuan(m.incomeTotalFen),
        costYuan: fenToYuan((m.materialCostFen || 0) + m.expenseTotalFen),
        gmText: pctText(m.grossMarginRatePct),
        expenseYuan: fenToYuan(m.expenseTotalFen),
        materialYuan: fenToYuan(m.materialCostFen),
        grossYuan: fenToYuan(m.grossProfitFen),
        breakEvenYuan: fenToYuan(sb.break_even_monthly_fen),
        diffYuan,
        diffLab: diff < 0 ? T.result.diffDown : T.result.diffUp,
        plain,
        diag,
        costRows,
      },
      cardList,
      curCard,
      comboView,
      sandboxView: {
        fixedYuan: fenToYuan(sb.fixed_total_fen),
        varText: pctText(sb.composite_var_rate_pct),
        targetYuan: fenToYuan(st.targetProfitFen),
        breakEvenYuan: fenToYuan(sb.break_even_monthly_fen),
        targetRevYuan: fenToYuan(sb.target_monthly_fen),
      },
      materialRows: (st.materials || []).map((x) => ({
        key: x.key, name: x.name, yuan: fenToYuan(x.purchase_price_fen),
      })),
    });
  },

  rowsOf(items, prefix) {
    return (items || []).filter((x) => x.item_key.indexOf(prefix) === 0).map((it) => ({
      item_key: it.item_key, item_name: it.item_name, yuan: fenToYuan(it.amountFen),
    }));
  },

  // ===== 导航 =====
  closeGuide() {
    if (this.data.guideStep) this.setData({ guideStep: 0, guideText: '', guideIdx: '' });
  },
  goHome() { this.closeGuide(); this.setData({ view: 'home' }); },
  goMonth() { this.closeGuide(); this.setData({ view: 'month' }); },
  goCards() { this.closeGuide(); this.setData({ view: 'cards' }); },
  goCombo() { this.closeGuide(); this.setData({ view: 'combo' }); },
  goSandbox() { this.closeGuide(); this.setData({ view: 'sandbox' }); },
  goMine() { this.closeGuide(); this.setData({ view: 'mine' }); },
  onPickCard(e) {
    const code = e.currentTarget.dataset.code;
    const isCombo = (store.getState().combos || []).some((c) => c.card_code === code);
    if (isCombo) { this.setData({ view: 'combo' }); return; }
    this.setData({ curCard: Object.assign({}, this.data.curCard, { card_code: code }), view: 'cardEdit' });
    this.refresh();
  },
  onSwitchTip() { wx.showToast({ title: T.switchTip, icon: 'none' }); },

  // ===== 导览 =====
  onGuideNext() {
    const s = this.data.guideStep;
    if (s >= 3) { this.closeGuide(); return; }
    this.setData({ guideStep: s + 1 });
    this.applyGuide();
  },
  onGuideSkip() { this.closeGuide(); },

  // ===== 改数 =====
  onAmount(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen < 0) return;
    const d = e.currentTarget.dataset;
    if (store.setItemAmount(d.section, d.key, fen)) {
      if (d.key === seed.RENT_KEY || d.section === 'expenseItems') this.setData({ modified: true });
      this.refresh();
    }
  },
  onTopAmount(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen < 0) return;
    const top = e.currentTarget.dataset.top;
    const st = store.getState();
    st[top] = fen;
    store.patch(() => {});
    this.refresh();
  },
  onMaterialPrice(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen <= 0) return;
    if (store.setMaterialPrice(e.currentTarget.dataset.key, fen)) this.refresh();
  },
  onCardLine(e) {
    const v = Number(e.detail.value);
    if (!Number.isFinite(v) || v < 0) return;
    const d = e.currentTarget.dataset;
    if (store.setCardLine(d.code, Number(d.index), v)) this.refresh();
  },
  onCardField(e) {
    const d = e.currentTarget.dataset;
    const v = d.field === 'loss_pct' ? Number(e.detail.value) : yuanToFen(e.detail.value);
    if (!Number.isFinite(v) || v < 0) return;
    if (store.setCardField(d.code, d.field, v)) this.refresh();
  },
  onComboPrice(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen <= 0) return;
    if (store.setComboPrice(e.currentTarget.dataset.code, fen)) this.refresh();
  },
  onRestoreField(e) {
    const d = e.currentTarget.dataset;
    if (store.restoreField(d.section, d.key)) {
      if (d.key === seed.RENT_KEY) this.setData({ modified: false });
      this.refresh();
    }
  },

  // ===== 动作 =====
  onCalc() {
    wx.showToast({ title: T.month.calcHint, icon: 'none' });
    this.setData({ view: 'result' });
  },
  onCalcCard() {
    wx.showToast({ title: T.cardEdit.saveHint, icon: 'none' });
    this.setData({ view: 'cards' });
  },
  onReset() {
    wx.showModal({
      title: T.reset,
      content: T.resetConfirm,
      success: (res) => {
        if (!res.confirm) return;
        store.reset();
        this.setData({ modified: false, guideStep: 0, guideText: '', guideIdx: '' });
        this.refresh();
        wx.showToast({ title: T.resetDone, icon: 'none' });
      },
    });
  },
  onTrial() {
    wx.navigateTo({ url: '/pages/plans/index', fail: () => {} });
  },
  onStart() {
    // 结束本次 demo 会话并回首页；真店保持原样，示范数字绝不带入
    store.reset();
    wx.switchTab({ url: '/pages/index/index', fail: () => {} });
  },
});
