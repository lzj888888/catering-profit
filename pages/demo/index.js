// pages/demo/index.js —— R969 模拟示范店（本地交互沙盒）
// 一进去就是一家「已在营业」的虚拟店：月度账、成本卡、原料库、沙盘全预填真数，
// 点按钮调用三份生产纯引擎即时出结果，改一个数字当场重算。
// 🔴 零云函数、零网络请求、零写库、零本地存储；仅 owner 可进，成本录入员直接回 M3。
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const store = require('../../utils/demo/store');
const seed = require('../../utils/demo/seed');
const app = getApp();

const T = TERMS.card.demoPage;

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
    t: {
      badge: T.badge,
      shopName: T.shopName,
      lead: T.lead,
      guide: T.guide,
      restoredTip: T.restoredTip,
      ctaCalc: T.ctaCalc,
      ctaCalcHint: T.ctaCalcHint,
      ctaReset: T.ctaReset,
      ctaResetConfirm: T.ctaResetConfirm,
      ctaResetDone: T.ctaResetDone,
      ctaStart: T.ctaStart,
      ctaStartHint: T.ctaStartHint,
      restoreOne: T.restoreOne,
      incomeTitle: T.incomeTitle,
      expenseTitle: T.expenseTitle,
      expenseCatStore: T.expenseCatStore,
      expenseCatLabor: T.expenseCatLabor,
      expenseCatMarket: T.expenseCatMarket,
      expenseCatOther: T.expenseCatOther,
      materialCostTitle: T.materialCostTitle,
      resultTitle: T.resultTitle,
      resultNote: T.resultNote,
      resultIncome: T.resultIncome,
      resultExpense: T.resultExpense,
      resultMaterial: T.resultMaterial,
      resultProfit: T.resultProfit,
      resultGross: T.resultGross,
      resultBreakeven: T.resultBreakeven,
      resultDiffDown: T.resultDiffDown,
      resultDiffUp: T.resultDiffUp,
      resultPlain: T.resultPlain,
      cardTitle: T.cardTitle,
      cardHint: T.cardHint,
      cardCost: T.cardCost,
      cardGross: T.cardGross,
      cardMargin: T.cardMargin,
      cardLoss: T.cardLoss,
      cardAux: T.cardAux,
      cardPrice: T.cardPrice,
      cardUnit: T.cardUnit,
      sandboxTitle: T.sandboxTitle,
      sandboxHint: T.sandboxHint,
      sandboxFixed: T.sandboxFixed,
      sandboxVar: T.sandboxVar,
      sandboxTarget: T.sandboxTarget,
      sandboxBreakEven: T.sandboxBreakEven,
      sandboxTargetRev: T.sandboxTargetRev,
      materialTitle: T.materialTitle,
      materialHint: T.materialHint,
      materialPrice: T.materialPrice,
      diagTitle: T.diagTitle,
      diagHint: T.diagHint,
      diagOk: T.diagOk,
      diagTight: T.diagTight,
      diagLoss: T.diagLoss,
      yuan: T.yuan,
      pct: T.pct,
    },
    tab: 'month',
    tabList: [
      { key: 'month', name: T.tabs[0] },
      { key: 'result', name: T.tabs[1] },
      { key: 'card', name: T.tabs[2] },
      { key: 'sandbox', name: T.tabs[3] },
    ],
    guided: false,
    curCard: seed.CARDS[0].card_code,
    incomeRows: [],
    expenseGroups: [],
    directYuan: '',
    result: {},
    cardChips: [],
    card: null,
    sandbox: {},
    materialRows: [],
  },

  onLoad() {
    // 仅 owner 可进；成本录入员按角色隔离直接回 M3，不接触营收/利润
    if (app && app.globalData && app.globalData.role === 'cost_clerk') {
      wx.switchTab({ url: '/pages/m3/hub', fail: () => {} });
      return;
    }
    // fail-closed：边界不自洽直接回原始样例，绝不显示脏数
    if (!store.checkBoundary().ok) store.reset();
    if (store.markEntered()) this.setData({ restoredTip: T.restoredTip });
    this.refresh();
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
      { title: T.expenseCatStore, rows: this.rowsOf(st.expenseItems, 'expense_store_', seed.RENT_KEY) },
      { title: T.expenseCatLabor, rows: this.rowsOf(st.expenseItems, 'expense_labor_', '') },
      { title: T.expenseCatMarket, rows: this.rowsOf(st.expenseItems, 'expense_market_', '') },
      { title: T.expenseCatOther, rows: this.rowsOf(st.expenseItems, 'expense_other_', '') },
    ];

    const cur = (st.cards || []).find((c) => c.card_code === this.data.curCard) || st.cards[0];
    const calcCard = (r.cards || []).find((c) => c.card_code === cur.card_code) || r.cards[0];
    const card = {
      card_code: cur.card_code,
      name: cur.name,
      unitCostYuan: fenToYuan(calcCard.unit_cost_fen),
      grossYuan: fenToYuan(calcCard.gross_profit_fen),
      marginText: pctText(calcCard.gross_margin_pct),
      priceYuan: fenToYuan(cur.price_fen),
      auxYuan: fenToYuan(cur.aux_fen),
      lossText: String(cur.loss_pct),
      lines: (cur.lines || []).map((ln, i) => ({
        name: matName[ln.material] || ln.material,
        yuan: String(ln.quantity),
        index: i,
      })),
    };

    let diag = T.diagOk;
    if (m.operationRefProfitFen <= 0 || m.operationRefProfitFen < sb.break_even_monthly_fen - m.incomeTotalFen) {
      diag = m.operationRefProfitFen <= 0 ? T.diagLoss : T.diagTight;
    } else if (m.grossMarginRatePct < 55 || m.expenseTotalFen > m.incomeTotalFen * 0.55) {
      diag = T.diagTight;
    }

    const plain = T.resultPlain
      .replace('{v}', fenToYuan(m.operationRefProfitFen))
      .replace('{p}', pctText(Math.round((m.operationRefProfitFen / (m.incomeTotalFen || 1)) * 10000) / 100));

    this.setData({
      incomeRows: (st.incomeItems || []).map((it) => ({
        item_key: it.item_key, item_name: it.item_name, yuan: fenToYuan(it.amountFen), hot: false,
      })),
      expenseGroups,
      directYuan: fenToYuan(st.directConsumeFen),
      result: {
        profitYuan: fenToYuan(m.operationRefProfitFen),
        incomeYuan: fenToYuan(m.incomeTotalFen),
        expenseYuan: fenToYuan(m.expenseTotalFen),
        materialYuan: fenToYuan(m.materialCostFen),
        grossYuan: fenToYuan(m.grossProfitFen),
        gmText: pctText(m.grossMarginRatePct),
        breakEvenYuan: fenToYuan(sb.break_even_monthly_fen),
        diffYuan,
        diffLab: diff < 0 ? T.resultDiffDown : T.resultDiffUp,
        plain,
        diag,
      },
      cardChips: (st.cards || []).map((c) => ({ card_code: c.card_code, name: c.name })),
      card,
      sandbox: {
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

  rowsOf(items, prefix, hotKey) {
    return (items || []).filter((x) => x.item_key.indexOf(prefix) === 0).map((it) => ({
      item_key: it.item_key, item_name: it.item_name, yuan: fenToYuan(it.amountFen), hot: it.item_key === hotKey,
    }));
  },

  onTab(e) { this.setData({ tab: e.currentTarget.dataset.key }); },
  onPickCard(e) { this.setData({ curCard: e.currentTarget.dataset.code }); this.refresh(); },

  onAmount(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen < 0) return;
    const d = e.currentTarget.dataset;
    if (store.setItemAmount(d.section, d.key, fen)) {
      this.setData({ guided: true });
      this.refresh();
    }
  },
  onTopAmount(e) {
    const fen = yuanToFen(e.detail.value);
    if (fen < 0) return;
    const st = store.getState();
    st[e.currentTarget.dataset.top] = fen;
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
  onRestoreField(e) {
    const d = e.currentTarget.dataset;
    if (store.restoreField(d.section, d.key)) this.refresh();
  },

  onCalc() {
    wx.showToast({ title: T.ctaCalcHint, icon: 'none' });
    this.setData({ tab: 'result' });
  },
  onReset() {
    wx.showModal({
      title: T.ctaReset,
      content: T.ctaResetConfirm,
      success: (res) => {
        if (!res.confirm) return;
        store.reset();
        this.setData({ guided: false });
        this.refresh();
        wx.showToast({ title: T.ctaResetDone, icon: 'none' });
      },
    });
  },
  onStart() {
    // 结束本次 demo 会话并回首页；真店保持原样，示范数字绝不带入
    store.reset();
    wx.switchTab({ url: '/pages/index/index', fail: () => {} });
  },
});
