// subpkg/biz/groupon/index.js —— M3.37/R190 到店团购渠道层（纯试算页）
//
// ⚠️ 计算下沉：本页**不做任何金额口径计算**，只把用户录入转成分、喂给纯计算单源
//   `utils/grouponDerive.js::calcGrouponOrder`。试算结果**不落库**。
// ⚠️ 付费域：**A9（2026-11-05）起团购永久免费，不再挂任何付费墙。**
//   原实现「点『算到手』时过 fetchEntitlement，未开通走 openPaywall('groupon')」已删除。
//   为什么不保留一道墙（这不是让利，是判据）：
//     ① 团购页**只有一个产出**「这一单到手多少」，而它恰好是老板点进来的唯一目的。
//        锁住唯一结论 = 什么都不给；它又没有「汇总 vs 明细」可分层，硬拆只能拆成"算一半"，比不做更糟。
//     ② 团购与外卖是**同一条决策链的上下游**（外卖算线上、团购算到店）。外卖已按 R1「算免费」，
//        团购继续拦会出现「同一个动作，一个给数一个弹窗」的口径撕裂 —— 老板只会认为你随机收钱。
//   能力收益已由「成本卡配额 / 导出 / 单品复盘 / 挂牌价反算」承接，不靠团购这道墙。
// 🔴 原注释说「复用外卖权益 m3_takeaway」，但代码实际调的是 openPaywall('groupon') ——
//   两者本来就不一致（权益键与墙键对不上），这次一并消除。
// 🔴 R190：团购是 M3 的**第二个渠道**（外卖是第一个）。成本侧只在选卡时取一次
//   （card_type 仅 1/3），到手侧按渠道算多次；本页只补「到手侧」——**不新增卡类型**。
// 🔴 红线（与 grouponDerive.js 头部一致）：
//   ① 佣金基数 = 顾客实付团购价（不是原价）；② 费率无默认值（R128，不填按 0）；
//   ③ 与堂食对比只在给了挂牌价时才出；④ 结果不进 M1（输出不含任何 monthly 字段）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
// A9：团购已转永久免费 ⇒ openPaywall / fetchEntitlement 均不再需要（不留死引用，防误判"还有墙"）
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { calcGrouponOrder } = require('../../../utils/grouponDerive.js');
const dh = require('../../../utils/dataHealth.js'); // R299：getCostCard 出参 truncated 必须透传（选卡清单可能不全）
// 🔴 R443：金额「读不成」判定（与 M1/M2/成本卡同一件，见 utils/amountInput.js 头注）
const AmountInput = require('../../../utils/amountInput.js');

const G = TERMS.card; // groupon* 文案挂在 TERMS.card 下

Page({
  data: {
    t: {
      title: G.grouponTitle,
      hint: G.grouponHint,
      pick: G.grouponPick,
      pickPh: G.grouponPickPh,
      price: G.grouponPrice,
      pricePh: G.grouponPricePh,
      rate: G.grouponRate,
      ratePh: G.grouponRatePh,
      rateNote: G.grouponRateNote,
      rateConfirm: G.grouponRateConfirm,
      rateConfirmKeep: G.grouponRateConfirmKeep,
      rateConfirmFix: G.grouponRateConfirmFix,
      promo: G.grouponPromo,
      promoNote: G.grouponPromoNote,
      costSnapshot: G.grouponCostSnapshot,
      costBadTip: G.grouponCostBadTip,
      costBad: G.costBad,   // 「成本待补」——picker 选项后缀，与成本卡列表页同键
      commissionFormula: G.grouponCommissionFormula,
      staleTip: G.grouponStaleTip,
      calc: G.grouponCalc,
      result: G.grouponResult,
      commission: G.grouponCommission,
      net: G.grouponNet,
      profit: G.grouponProfit,
      netRate: G.grouponNetRate,
      // 🔴 R452（B 项）：毛利率**与到手率并列摆**（两个都摆）；两键逐键登记——漏登记 ⇒ 真机静默空白。
      //   分母口径见 utils/grouponDerive.js:38（毛利率分母 = 到手额，不是团购价），说明文案挂在页面下方。
      profitRate: G.grouponProfitRate,
      twoRateNote: G.grouponTwoRateNote,
      lossHint: G.grouponLossHint,
      dataTruncated: TERMS.ui.dataTruncated,
      amountBadTip: TERMS.ui.amountBadTip,
      pickEmpty: G.reviewMapNoCard,
      // 🔴 R1001：原写 G.emptyBtn，但 TERMS.card 无此键 ⇒ 真机蓝按钮空白；
      //   复用枢纽页已定稿文案「新建成本卡」，点了仍进成本卡列表页（顶部「+ 新增」带配额预检）
      goCard: TERMS.hub.emptyBtn,
      heroLoadError: TERMS.ui.heroLoadError,
      heroLoadErrorHint: TERMS.ui.heroLoadErrorHint,
      retry: TERMS.pay.retry,
      cur: '¥',
      loading: TERMS.ui.loading,
    },
    dishes: [],          // 候选卡/套餐（含 card_type、unit_cost_fen）
    cardIndex: -1,       // 当前选中的候选下标
    priceYuan: '',       // 团购价（元，录入）
    ratePct: '',         // 佣金率（%，无默认）
    promoYuan: '',       // 推广费（选填，元）
    result: null,        // calcGrouponOrder 输出
    view: null,          // 展示用（分→元）
    resultStale: false,  // R893d：输入变化后旧结果仅作参考（灰显），点算后复位
    showCostSnapshotNote: false, // R893d：成本快照提示仅套餐卡（card_type=3）显示
    truncated: false,    // R299：成本卡列表可能被服务端截断
    badAmountCount: 0,   // R443：读不成的金额/百分比栏数（>0 ⇒ 不计算）
    loading: true,
    loadError: false,
  },

  onLoad() { this.load(); },
  onRetryLoad() { this.load(); },
  goCard() { wx.navigateTo({ url: '/subpkg/biz/card/index' }); },

  async load() {
    this.setData({ loadError: false });
    try {
      await api.ensureShop();
      ui.setTitle(G.grouponTitle);
      // 候选卡/套餐：单品卡 + 套餐卡都可作为一单的组成项（与外卖页同构）
      const cd = await api.call('getCostCard', {});
      const dishes = (cd.list || []).map((c) => ({
        card_id: c.card_code,
        // 🔴 R894：零价卡在 picker 选项上直接标「（成本待补）」——老板选卡时就知道这张算不了，
        //   不用等点算才被拦。名字后缀只影响显示，card_id/成本字段不受影响。
        name: (c.trustworthy === false
          ? (c.name || '') + '（' + G.costBad + '）'
          : (c.name || '')),
        card_type: c.card_type,
        // 🔴 成本口径（R443 核验，勿再"修"）：total_cost_fen = 卡引擎 unit_cost_fen
        //   = (Σ原料明细 + 辅料) ÷ (1 − 损耗率)，**不含任何包材/打包费**（见
        //   cloudfunctions/saveCostCard/service.js:66-96）。外卖的包材是 packs 独立行、
        //   由 takeawayDerive 单独算 pack_cost_fen；到店团购本就无包材（R190）⇒ 此处直接取用即正确。
        unit_cost_fen: c.total_cost_fen || 0,
        price_fen: c.price_fen || 0,
        // 🔴 R894（缺数≠0 红线）：零价卡（有原料没填价）成本算 0，若不拦会得出「毛利率 100%」。
        //   与成本卡页 card/index.js:254 同判据（trustworthy===false ⇒ 不给毛利率）；
        //   这里透传，供 picker 标注与 onCalc 前置拦截。存量卡缺字段 ⇒ undefined ⇒ 按可信处理（fail-soft）。
        trustworthy: c.trustworthy !== false,
      }));
      // 🔴 R299：列表达上限会被服务端截断 ⇒ 候选卡不全 ⇒ 选卡清单静默缺行，必须可见降级。
      this.setData({ dishes, truncated: dh.isTruncated(cd), loading: false });
    } catch (e) {
      // 取数失败 ≠ 没有成本卡：显式错误态 + 重试，别把空卡库当原因
      this.setData({ loading: false, loadError: true, dishes: [] });
      api.toastError(e);
    }
  },

  // 🔴 R893d（三家一致）：切卡 = 换了一笔生意 ⇒ 旧结果张冠李戴必须整块作废；
  //   但**不清输入**（老板可能在比对两张卡的同一团购价）。成本快照提示只对套餐显示。
  onPick(e) {
    const i = Number(e.detail.value);
    const c = this.data.dishes[i];
    this.setData({
      cardIndex: i,
      result: null, view: null, resultStale: false,
      showCostSnapshotNote: !!(c && c.card_type === 3),
    });
  },
  // 🔴 R893d：改输入只标 stale（灰显旧结果供对比），不清结果、不清输入——
  //   两家一致反对"整块消失逼重填"，那会毁掉"微调费率看变化"的核心工作流。
  onPrice(e) { this.setData({ priceYuan: e.detail.value, resultStale: !!this.data.result }); },
  onRate(e) { this.setData({ ratePct: e.detail.value, resultStale: !!this.data.result }); },
  onPromo(e) { this.setData({ promoYuan: e.detail.value, resultStale: !!this.data.result }); },

  // 🔴 R893d：费率软确认判据（功夫「小数位≥2」口径，豆包「不弹 0.5」共识）——
  //   0.06（想填 6%）触发；0.5（合法低费率）不触发；6 不触发。
  //   只判定，不自动改数（猜错比不猜更糟，与 AmountInput 同口径）。
  rateNeedsConfirm(v) {
    const r = Number(v);
    if (!(r > 0 && r < 1)) return false;
    const s = String(v);
    const dot = s.indexOf('.');
    return dot >= 0 && s.length - dot - 1 >= 2;
  },

  // 🔴 R443：金额/百分比「读不成」必须在算之前说出来（与 M1/M2/成本卡同一口径）
  //   为什么：下面 `fen()` 实现是 `Number(v) || 0` ——
  //     · 「1,200」/「１２００」/「88元」⇒ 静默变 **0**（到手 0、毛利 = −成本 ⇒ 会弹"这单亏损"，
  //       但原因其实是读不成，老板会以为自己算错了团购价）；
  //     · 「-88」⇒ 佣金为负 ⇒ 到手反而高于团购价，**连提示都没有**。
  //   只判定、不改数（不替老板去逗号：`1,5` 可能是欧洲写法 15 或 1.5，猜错比不猜更糟）。
  checkAmounts() {
    const list = [this.data.priceYuan, this.data.ratePct, this.data.promoYuan];
    const n = list.filter((v) => !AmountInput.classifyAmount(v).readable).length;
    if (n !== this.data.badAmountCount) this.setData({ badAmountCount: n });
    return n;
  },

  // ===== 计算（A9：团购永久免费，不挂墙）=====
  async onCalc() {
    const idx = this.data.cardIndex;
    if (idx < 0 || !this.data.dishes[idx]) { wx.showToast({ title: this.data.t.pick, icon: 'none' }); return; }
    // 🔴 R894（缺数≠0）：零价卡（有原料没填价，trustworthy:false）成本算 0 ⇒ 不拦就会出「毛利率 100%」，
    //   老板据此定价必亏。与成本卡页 card/index.js:254 同一判据：不可信就不出数，并指明去哪补。
    if (this.data.dishes[idx].trustworthy === false) {
      wx.showToast({ title: this.data.t.costBadTip, icon: 'none', duration: 3000 });
      return;
    }
    if (!this.data.priceYuan) { wx.showToast({ title: G.grouponNeedPrice, icon: 'none' }); return; }
    // 🔴 R443：先判「读得成吗」——读不成就不出数（否则 0 会被当真实金额算出一份"假结果"）
    if (this.checkAmounts() > 0) return;
    // 🔴 R893d：费率软确认（0.06 想填 6% ⇒ 少算 97.5 倍）。只确认不改数：
    //   cancel ⇒ 改成 ×100（0.06→6）；confirm ⇒ 按原值算（真签 0.06% 的合法商家）。
    if (this.rateNeedsConfirm(this.data.ratePct)) {
      const shown = this.data.ratePct;
      const fixed = String(Number(shown) * 100);
      wx.showModal({
        title: this.data.t.rateConfirm,
        content: this.data.t.rateConfirm + ' ' + shown + '%?',
        confirmText: this.data.t.rateConfirmKeep,
        cancelText: this.data.t.rateConfirmFix.replace('{v}', fixed),
        success: (r) => {
          if (r && r.cancel) this.setData({ ratePct: fixed });
          this.doCalc(idx);
        },
      });
      return;
    }
    this.doCalc(idx);
  },

  // 真正的计算（软确认后也走这里）——R893d 抽出；堂食对比留到第二批下线
  doCalc(idx) {
    const fen = (v) => Math.round(Number(((Number(v) || 0) * 100).toFixed(10)));
    const r = calcGrouponOrder({
      priceFen: fen(this.data.priceYuan),
      costFen: this.data.dishes[idx].unit_cost_fen,
      ratePct: Number(this.data.ratePct) || 0,
      promoFen: fen(this.data.promoYuan),
      dineFen: 0, // R893d 第二批：堂食挂牌价下线，不再传给计算单源（单源 vsDine 能力保留供回滚）
    });
    const fmt = (v) => (v / 100).toFixed(2);
    this.setData({
      result: r,
      resultStale: false,
      view: {
        price: fmt(r.priceFen),
        commission: fmt(r.commissionFen),
        promo: fmt(r.promoFen),
        net: fmt(r.netFen),
        profit: fmt(r.profitFen),
        netRate: r.netRatePct,
        profitRate: r.profitRatePct,
        // 佣金公式回显（豆包：让老板能反推验证口径）
        formula: fmt(r.priceFen) + ' × ' + (Number(this.data.ratePct) || 0) + '%',
      },
    });
  },
});
