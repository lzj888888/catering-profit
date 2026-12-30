// subpkg/tools/promo/index.js —— 活动换算 · 回本测算（R757 建 / R759 重构 / R764 补口径+效果评估）
//
// 🔴 R759 纠偏（李老师 2026-11-25 原话）：
//   「我本意是做个计算工具，比如 2送1 相当于打几折，最终大部分都去到『是打了几折』这个问题；
//    然后有一个是做活动降低毛利率了，需要多少回到原来的利润水平。」
//   ⇒ 页面**有主次**：
//     ① 主：活动规则 → 相当于几折 + 推导式。**不需要毛利率**，进来就会。
//     ② 次：活动后毛利率降了 → 要做多少流水/多少单才回到原来的利润。这段才要毛利率。
//
// 🔴 R764（豆包会审缺口，李老师「赔多少赚多少」原话）：
//   · 满减分「单档 / 每满」并可封顶 —— 「满100减30」和「每满100减30」不是一回事；
//   · 赠品独立口径：赠品标价 30、成本率 30% ⇒ 真实让利只有 9 元/百元，
//     按标价当让利会高估 3 倍多，且会让客流倍数算错（赠品不降价，流水倍数=客流倍数）；
//   · 保本线同时给「实收」和「原价」两个口径，老板才和自账对得上；
//   · 新增第四段：填活动后预计流水/天数/投入 ⇒ 直接出「预计多赚或少赚多少元」。
//
// 🔴 零数据依赖：不 require api.js、不调云函数，没建店的老板也能用（拉新入口）。
// 🔴 输入即重算（李老师）：bindinput 即时出数，不设「计算」按钮。

const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { promoCalc, promoConvert, reverseFromMargin, promoEffect, promoEquivalent, round2 } = require('../../../utils/promoCalc.js');

const t = TERMS.card;

// 活动形式清单（顺序＝页面 picker 顺序；显示名全走 terms）
const KINDS = [
  { key: 'off', nameKey: 'promoKindOff' },
  { key: 'threshold', nameKey: 'promoKindThreshold' },
  { key: 'gift', nameKey: 'promoKindGift' },      // R764
  { key: 'bogo', nameKey: 'promoKindBogo' },
  { key: 'nth', nameKey: 'promoKindNth' },
  { key: 'voucher', nameKey: 'promoKindVoucher' },
  { key: 'share', nameKey: 'promoKindShare' },
  { key: 'stored', nameKey: 'promoKindStored' },
  { key: 'offset', nameKey: 'promoKindOffset' },
  { key: 'direct', nameKey: 'promoKindDirect' },
];

Page({
  data: {
    t: {
      promoIntro: t.promoIntro,
      // 第一段：换算
      promoSecConvert: t.promoSecConvert,
      promoKindLabel: t.promoKindLabel,
      promoParamDiscount: t.promoParamDiscount,
      promoParamOrigPrice: t.promoParamOrigPrice,
      promoParamFinalPrice: t.promoParamFinalPrice,
      promoDirectToggle: t.promoDirectToggle,
      promoDirectToggleHide: t.promoDirectToggleHide,
      promoBadRulePrice: t.promoBadRulePrice,
      promoParamThreshold: t.promoParamThreshold,
      promoParamCut: t.promoParamCut,
      promoParamBuy: t.promoParamBuy,
      promoParamFree: t.promoParamFree,
      promoParamN: t.promoParamN,
      promoParamFace: t.promoParamFace,
      promoParamFaceHint: t.promoParamFaceHint,
      // 🔴 R1008：券的「抵额」与「用券门槛」分离
      promoParamVoucherFaceValue: t.promoParamVoucherFaceValue,
      promoParamMinSpend: t.promoParamMinSpend,
      promoParamMinSpendHint: t.promoParamMinSpendHint,
      promoParamLimitHint: t.promoParamLimitHint,
      // R763/R764：满减客单价 + 单档/每满 + 封顶
      promoParamAvgPrice: t.promoParamAvgPrice,
      promoParamAvgPriceHint: t.promoParamAvgPriceHint,
      // 🔴 R896nzf4：每单金额口径（不是人均）+ 等效折扣主结果（券按客单+张数）
      promoEquivTitle: t.promoEquivTitle,
      promoEquivFace: t.promoEquivFace,
      promoEquivNeedAvg: t.promoEquivNeedAvg,
      promoEquivBelow: t.promoEquivBelow,
      promoEquivNote: t.promoEquivNote,
      promoGoStress: t.promoGoStress,
      promoConclBreakEven: t.promoConclBreakEven,
      promoConclHint: t.promoConclHint,
      promoConclGoStress: t.promoConclGoStress,
      promoMoreCalc: t.promoMoreCalc,
      promoMoreHide: t.promoMoreHide,
      promoNoAvgPrefix: t.promoNoAvgPrefix,
      promoNoAvgSuffix: t.promoNoAvgSuffix,
      promoBelowThreshold: t.promoBelowThreshold,
      promoModeLabel: t.promoModeLabel,
      promoModeOnce: t.promoModeOnce,
      promoModeEach: t.promoModeEach,
      promoParamCap: t.promoParamCap,
      promoParamCapHint: t.promoParamCapHint,
      promoCappedPrefix: t.promoCappedPrefix,
      promoCappedSuffix: t.promoCappedSuffix,
      // R764：赠品口径
      promoParamGiftValue: t.promoParamGiftValue,
      promoParamGiftValueHint: t.promoParamGiftValueHint,
      promoParamGiftCostPct: t.promoParamGiftCostPct,
      promoParamGiftCostPctHint: t.promoParamGiftCostPctHint,
      promoGiftPrefix: t.promoGiftPrefix,
      promoGiftMid: t.promoGiftMid,
      promoGiftSuffix: t.promoGiftSuffix,
      promoParamLimit: t.promoParamLimit,
      promoLimitPrefix: t.promoLimitPrefix,
      promoLimitSuffix: t.promoLimitSuffix,
      promoParamPeople: t.promoParamPeople,
      promoParamPrincipal: t.promoParamPrincipal,
      promoParamBonus: t.promoParamBonus,
      promoParamPayable: t.promoParamPayable,
      promoParamOffset: t.promoParamOffset,
      promoZheUnit: t.promoZheUnit,
      promoResDiscount: t.promoResDiscount,
      promoFormulaPrefix: t.promoFormulaPrefix,
      promoConvertEmpty: t.promoConvertEmpty,
      promoConvertBad: t.promoConvertBad,
      // R764：统一对比口径
      promoResLossPer100: t.promoResLossPer100,
      promoLossUnit: t.promoLossUnit,
      // 第二段：回本
      promoSecBack: t.promoSecBack,
      promoBackIntro: t.promoBackIntro,
      promoBackGoStress: t.promoBackGoStress,
      promoMarginLabel: t.promoMarginLabel,
      promoMarginHint: t.promoMarginHint,
      promoRevenueLabel: t.promoRevenueLabel,
      promoRevenueHint: t.promoRevenueHint,
      promoPriceLabel: t.promoPriceLabel,
      promoPriceHint: t.promoPriceHint,
      promoYuanUnit: t.promoYuanUnit,
      promoOrdersUnit: t.promoOrdersUnit,
      promoBackEmpty: t.promoBackEmpty,
      promoBackBad: t.promoBackBad,
      promoResTitle: t.promoResTitle,
      promoResNewMargin: t.promoResNewMargin,
      promoResRevenue: t.promoResRevenue,
      promoResRevenueList: t.promoResRevenueList,
      promoResOrders: t.promoResOrders,
      promoResOrdersNow: t.promoResOrdersNow,
      promoResTraffic: t.promoResTraffic,
      promoResCritical: t.promoResCritical,
      promoResCriticalHint: t.promoResCriticalHint,
      // R764 赠品的临界值是「每百元让利上限」而不是折扣，文案要分开
      promoResCriticalLoss: t.promoResCriticalLoss,
      promoResCriticalLossHint: t.promoResCriticalLossHint,
      // 第三段：填活动后毛利率反算（R761）
      promoSecReverse: t.promoSecReverse,
      promoReverseIntro: t.promoReverseIntro,
      promoTargetMarginLabel: t.promoTargetMarginLabel,
      promoTargetMarginHint: t.promoTargetMarginHint,
      promoReverseEmpty: t.promoReverseEmpty,
      promoReverseBad: t.promoReverseBad,
      promoResReverseDiscount: t.promoResReverseDiscount,
      promoResReverseNeed: t.promoResReverseNeed,
      // 第四段：活动效果评估（R764）
      promoSecEffect: t.promoSecEffect,
      // 🔴 R779：①段防误导 + 基线缺失提示
      promoDiscountNote: t.promoDiscountNote,
      promoBaselineMissing: t.promoBaselineMissing,
      promoEffectIntro: t.promoEffectIntro,
      promoEffectExpLabel: t.promoEffectExpLabel,
      promoEffectExpHint: t.promoEffectExpHint,
      promoEffectDaysLabel: t.promoEffectDaysLabel,
      promoEffectDaysUnit: t.promoEffectDaysUnit,
      promoEffectOnceLabel: t.promoEffectOnceLabel,
      promoEffectOnceHint: t.promoEffectOnceHint,
      promoEffectFixedLabel: t.promoEffectFixedLabel,
      promoEffectFixedHint: t.promoEffectFixedHint,
      promoEffectEmpty: t.promoEffectEmpty,
      promoEffectBad: t.promoEffectBad,
      promoEffectTitle: t.promoEffectTitle,
      promoEffectProfit: t.promoEffectProfit,
      promoEffectLoss: t.promoEffectLoss,
      promoEffectOriginal: t.promoEffectOriginal,
      promoEffectPromo: t.promoEffectPromo,
      promoEffectGrossDiff: t.promoEffectGrossDiff,
      promoEffectInvest: t.promoEffectInvest,
      promoEffectBreakEven: t.promoEffectBreakEven,
      promoEffectBreakEvenHint: t.promoEffectBreakEvenHint,
      promoFoot: t.promoFoot,
    },
    kindNames: [],
    kindIndex: 0,
    kind: 'off',
    modeNames: [t.promoModeOnce, t.promoModeEach],
    modeIndex: 0,
    rule: {
      discount: '', origPrice: '', finalPrice: '',
      threshold: '', cut: '', avgPrice: '', cap: '', mode: 'once',
      giftValue: '', giftCostPct: '',
      buy: '', free: '', n: '', face: '', limit: '', minSpend: '', people: '',
      principal: '', bonus: '', payable: '', offset: '',
    },
    // 第二段三填（李老师要的"都他自己填"）
    marginPct: '',
    revenueYuan: '',
    avgPriceYuan: '',
    // 第三段两填（R761：直接填活动后毛利率反算）
    targetMarginPct: '',
    // 第二段（合并原④）：活动后预计流水 / 天数 / 一次性投入
    // 🔴 R779：删掉「日均固定成本」——做不做活动房租都要付，扣它等于扣两次（会诊+案例一致）
    expectedRevenueYuan: '',
    days: '',
    oneTimeCostYuan: '',
    // 各段结果彼此独立
    showMore: false, // R896nzi：首屏只留速算窗；回本/倒推/赔赚默认折叠
    showDirectDiscount: false, // 🔴 R896nzj：直接打折的「我知道折扣直接填」折叠开关
    conv: null,     // 第一段：折扣换算（不依赖毛利率）
    // 🔴 R896nzf4：代金券真实等效折扣（算账主结果），与 conv 券面口径并存
    equiv: null,
    showEquiv: false, // 只有券类才显示等效块
    back: null,     // 第二段：回本测算（依赖毛利率+折扣）
    reverse: null,  // 第三段：填活动后毛利率反算（R761）
    effect: null,   // 第四段：活动效果评估（R764）
    show: {},
    // 🔴 R1022：真算示范（可整块摘除；只填本页表单，不写库）
    caseOpen: false,
    tCase: {
      title: t.promoCaseTitle,
      open: t.promoCaseOpen,
      close: t.promoCaseClose,
      fill: t.promoCaseFill,
      body: t.promoCaseBody,
      note: t.promoCaseNote,
    },
  },

  onLoad() {
    this.setData({
      kindNames: KINDS.map((k) => t[k.nameKey]),
      show: this.showOf('off'),
    });
  },

  showOf(kind) {
    const m = {
      // 🔴 R896nzj：直接打折改成「原价/折后收多少」，折扣输入收进折叠
      off: { origPrice: true, finalPrice: true },
      // R763/R764：满减的等效折扣依赖客单价；每满还要封顶
      threshold: { threshold: true, cut: true, avgPrice: true, mode: true, cap: true },
      // R764：赠品要客单价 + 赠品标价 + 赠品成本率
      gift: { avgPrice: true, giftValue: true, giftCostPct: true },
      bogo: { buy: true, free: true },
      nth: { n: true },
      // 🔴 R896nzf4：券的真实等效折扣依赖每单金额 ⇒ 提为主参数（不再折叠）
      voucher: { face: true, threshold: true, minSpend: true, limit: true, avgPrice: true },
      share: { people: true, free: true },
      stored: { principal: true, bonus: true },
      offset: { payable: true, offset: true },
      direct: { origPrice: true, finalPrice: true },
    };
    return m[kind] || {};
  },

  onKindChange(e) {
    const i = Number(e.detail.value) || 0;
    const k = KINDS[i] || KINDS[0];
    this.setData({ kindIndex: i, kind: k.key, show: this.showOf(k.key) }, () => this.recalc());
  },

  // 🔴 R896nzm（双裁一致，豆包+功夫都主张做）：跳压力测试时把这一档折扣带过去。
  //   老板在 A 页算完「这活动相当于 8 折」，点按钮就是想看 8 折赚不赚 —— 让他重填一遍等于白算。
  //   用 URL 查询串（不用 globalData/Storage：否则下次正常进入会带入旧折扣）。
  goStress() {
    const d = this.data;
    // 🔴 券类只认**等效折扣**（真实让利）；缺每单金额 ⇒ equiv.ok=false ⇒ 不带参。
    //   绝不拿券面折扣冒充（与本仓铁律一致：券类缺每单金额时主结果和回本两段都断路）。
    let zhe = 0;
    if (d.kind === 'voucher') {
      if (d.equiv && d.equiv.ok) zhe = Number(d.equiv.d);
    } else if (d.conv && d.conv.ok) {
      zhe = Number(d.conv.d);
    }
    const url = (zhe > 0 && zhe < 1)
      ? '/subpkg/tools/promo/stress?zhe=' + Math.round(zhe * 1000) / 1000
      : '/subpkg/tools/promo/stress';
    wx.navigateTo({ url: url });
  },

  // 🔴 R896nzl：原 toggleMore（折叠回本/倒推/赔赚）已删 —— 三段整体搬到压力测试页，
  //   A 页不再有折叠区，首屏即全部内容。

  // 🔴 R896nzn：点空白收键盘（数字键盘没有「完成」按钮，confirm-type 不生效）
  onTapBlank() { if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} }); },
  // 输入框自身点按：阻止冒泡
  noop() {},

  // 🔴 R896nzj：键盘「完成」= 收键盘 + 滚回顶部（大字结果在顶部，别被键盘挡着）
  onConfirm() {
    if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} });
    if (wx.pageScrollTo) {
      wx.pageScrollTo({ scrollTop: 0, duration: 300, fail() {} });
    }
  },

  // 🔴 R896nzj：直接打折的「我知道折扣直接填」折叠开关
  toggleDirectDiscount() {
    this.setData({ showDirectDiscount: !this.data.showDirectDiscount });
  },

  // 🔴 R1022：展开/收起真算示范
  toggleCase() { this.setData({ caseOpen: !this.data.caseOpen }); },
  // 一键填入满 100 减 20 这组真算数字（只改本页表单，不写任何店铺数据）
  // 🔴 R1028：填入压力测试同源真算例子（8000 / 55% / 每单80 → 直接打折 80→64 = 8折），
  //   一键后三段结果与压力测试 8 折行一致（43.75% / 10057 元 / 158 单），只填本页表单、不写库。
  fillCase() {
    const idx = KINDS.findIndex((k) => k.key === 'direct');
    const rule = Object.assign({}, this.data.rule, {
      origPrice: '80', finalPrice: '64', avgPrice: '80',
    });
    this.setData({
      kindIndex: idx >= 0 ? idx : 0, kind: 'direct',
      show: this.showOf('direct'), rule,
      marginPct: '55', revenueYuan: '8000', avgPriceYuan: '80',
      expectedRevenueYuan: '10057', days: '1',
      caseOpen: false,
    }, () => this.recalc());
    wx.pageScrollTo({ scrollTop: 0, duration: 300, fail() {} });
  },

  onModeChange(e) {
    const i = Number(e.detail.value) || 0;
    const rule = Object.assign({}, this.data.rule);
    rule.mode = i === 1 ? 'each' : 'once';
    this.setData({ modeIndex: i, rule: rule }, () => this.recalc());
  },

  onInput(e) {
    const f = (e.currentTarget.dataset.f || '');
    if (!f) return;
    const v = e.detail.value;
    // 顶层字段（不属于活动规则的）
    const TOP = ['marginPct', 'revenueYuan', 'avgPriceYuan', 'targetMarginPct',
      'expectedRevenueYuan', 'days', 'oneTimeCostYuan'];
    if (TOP.indexOf(f) >= 0) {
      const patch = {}; patch[f] = v;
      this.setData(patch, () => this.recalc());
      return;
    }
    const rule = Object.assign({}, this.data.rule);
    rule[f] = v;
    this.setData({ rule: rule }, () => this.recalc());
  },

  /** 折扣展示：0.8 →「8 折」；用 toFixed 不吞小数（0.8333 不能显示成 8 折） */
  asZhe(x) {
    const n = Number(x);
    if (!isFinite(n) || n <= 0) return '';
    return String(Number((n * 10).toFixed(2))) + t.promoZheUnit;
  },

  /**
   * 各段分离重算（彼此独立，一段坏不影响另一段）：
   *   ① conv：只要活动规则填齐就算出折扣 —— **毛利率无关**，这是主入口。
   *   ② back：conv.ok 且毛利率 >0 才算回本；毛利率空 ⇒ back=null。
   *   ③ reverse：R761 填活动后毛利率反算 —— 只要两个毛利率填了就算，不依赖活动规则。
   *   ④ effect：R764 填活动后预计流水+天数 ⇒ 出预计赔赚（依赖 back 的活动后毛利率）。
   */
  recalc() {
    const d = this.data;
    // 第一段：独立折扣换算（不被毛利率卡住）
    const cv = promoConvert(d.kind, d.rule);
    // R763/R764：把引擎的 note 标记翻成老板看得懂的话
    let noteText = '';
    if (cv.ok) {
      if (cv.note === 'below_threshold') noteText = t.promoBelowThreshold;
      else if (cv.note === 'no_avg_price') {
        noteText = t.promoNoAvgPrefix + (Number(d.rule.threshold) || 0) + t.promoNoAvgSuffix;
      } else if (cv.note === 'gift_list_price') {
        // 🔴 赠品最关键的一条提示：折扣是宣传口径，算账看成本
        noteText = t.promoGiftPrefix + cv.giftCostYuan + t.promoGiftMid + cv.lossPer100 + t.promoGiftSuffix;
      }
      if (cv.capped) noteText += t.promoCappedPrefix + cv.cutTotal + t.promoCappedSuffix;
    }
    const conv = cv.ok
      ? { ok: true, d: cv.discount, discountText: this.asZhe(cv.discount), formula: cv.formula,
          note: cv.note, noteText: noteText, limitInfo: cv.limitInfo,
          lossPer100: cv.lossPer100, giftCostYuan: cv.giftCostYuan,
          mode: cv.mode, cutTotal: cv.cutTotal, capped: cv.capped,
          // 🔴 R896nzj：零数据通用结论 —— 你家毛利率高于这个数，卖一单就不亏现金。
          //   推导：折后毛利率 = (m − 折扣率) ÷ 折扣系数 > 0 ⇒ m > 折扣率。
          breakEvenMarginPct: round2((1 - cv.discount) * 100) }
      // 🔴 R896nzj：折后价 ≥ 原价给专门提示，不用通用「填得不对」糊弄
      : { ok: false, errText: (cv.reason === 'badRule' &&
          (d.kind === 'off' || d.kind === 'direct')) ? t.promoBadRulePrice : '' };

    // 🔴 R896nzf4：券类算账主结果 = 真实等效折扣（按每单金额+用券张数）。
    //   conv 的券面折扣仍保留（守卫/宣传口径），两者并存不覆盖；
    //   没填每单金额 ⇒ equiv.ok=false + need_avg_price，页面走引导分支，绝不拿券面 3.9 折冒充真实折扣。
    let equiv = null;
    let showEquiv = false;
    if (d.kind === 'voucher') {
      showEquiv = true;
      const er = promoEquivalent({
        avgPrice: Number(d.rule.avgPrice), face: Number(d.rule.face),
        threshold: Number(d.rule.threshold), minSpend: Number(d.rule.minSpend || 0),
        limit: Number(d.rule.limit),
      });
      if (er && er.ok) {
        equiv = {
          ok: true, d: er.d, discountText: this.asZhe(er.d), formula: er.formula,
          used: er.used, cutTotal: er.cutTotal, faceText: this.asZhe(er.faceDiscount),
        };
      } else {
        equiv = { ok: false, reason: er && er.reason };
      }
    }

    // 第二段：回本（依赖第一段折扣 + 毛利率）
    // 🔴 R896nzg 交叉审计 B（P0，功夫+我方独立同向）：券类缺每单金额 ⇒ 等效折扣不成立，
    //   必须在这里断路 back=null —— 绝不回落券面折扣算出「卖越多亏越多」的反向结论。
    //   主结果段（:292-306）已 fail-closed，两段口径必须一致：缺一份输入就都别给结论。
    let back = null;
    const m = Number(d.marginPct);
    const voucherBlocked = (d.kind === 'voucher' && !(equiv && equiv.ok));
    if (conv.ok && m > 0 && !voucherBlocked) {
      const common = {
        marginPct: m,
        revenueYuan: Number(d.revenueYuan) || undefined,
        avgPriceYuan: Number(d.avgPriceYuan) || undefined,
      };
      // 🔴 R764：赠品走 engine 的独立 gift 模型（不套折扣口径，否则客流倍数失真）
      // 🔴 R896nzf4：券类回本必须用**等效折扣**（真实让利），不用券面 3.9 折——否则保本线严重低估
      const calcDiscount = (d.kind === 'voucher' && equiv && equiv.ok) ? equiv.d : cv.discount;
      const r = (d.kind === 'gift')
        ? promoCalc(Object.assign({ kind: 'gift', rule: d.rule }, common))
        : promoCalc(Object.assign({ discount: calcDiscount }, common));
      if (r && r.ok) {
        // 🔴 R764：赠品的临界值是「每百元让利上限」百分数，不是折扣系数 —— 不能套 asZhe
        if (d.kind === 'gift') {
          r.criticalShow = r.criticalLossPct + '%';
          r.criticalIsLoss = true;
        } else {
          r.criticalShow = this.asZhe(r.criticalDiscount);
          r.criticalIsLoss = false;
        }
      }
      back = r;
    }

    // 第三段（R761）：填活动后毛利率反算 —— 只需现毛利率 + 目标毛利率，不依赖活动规则。
    let reverse = null;
    const gm = Number(d.marginPct);
    const tm = Number(d.targetMarginPct);
    if (gm > 0 && tm > 0) {
      const rr = reverseFromMargin({
        marginPct: gm, targetMarginPct: tm,
        revenueYuan: Number(d.revenueYuan) || undefined,
        avgPriceYuan: Number(d.avgPriceYuan) || undefined,
      });
      if (rr && rr.ok) rr.discountText = this.asZhe(rr.discount);
      reverse = rr;
    }

    // 第二段下半（R764建/R779并）：赚赔评估 —— 必须已有活动后毛利率（back.ok）+ 预计流水 + 天数
    let effect = null;
    const expRaw = String(d.expectedRevenueYuan == null ? '' : d.expectedRevenueYuan).trim();
    const daysRaw = String(d.days == null ? '' : d.days).trim();
    const baseRaw = String(d.revenueYuan == null ? '' : d.revenueYuan).trim();
    // 🔴 R779：基线（现在日流水）是增量口径的必要条件 —— 缺它就让 effect 保持 null，
    //   页面走 !effect 分支显示「填现在日流水才能算赚还是赔」；不能丢个 ok:false 让老板以为是算错了。
    if (back && back.ok && baseRaw !== '' && Number(baseRaw) > 0 && expRaw !== '' && daysRaw !== '') {
      const eff = promoEffect({
        marginPct: m,
        newMarginPct: back.newMarginPct,
        newMarginPctExact: back.newMarginPctExact,
        baselineRevenueYuan: Number(d.revenueYuan),
        expectedRevenueYuan: Number(expRaw),
        days: Number(daysRaw),
        oneTimeCostYuan: d.oneTimeCostYuan,
      });
      if (eff && eff.ok) {
        eff.netText = (eff.netDiff > 0 ? '+' : '') + eff.netDiff;
        eff.grossDiffText = (eff.grossDiff > 0 ? '+' : '') + eff.grossDiff;
      }
      effect = eff;
    }

    // 🔴 一次 setData 设各段：嵌套回调在 evaluate/真机快速连填时会丢结果（R759 实拍踩到）
    //   R896nzf4：equiv/showEquiv 也同帧落，不拆第二次 setData（守卫 E-① 盯「仅一次」）
    this.setData({ conv: conv, equiv: equiv, showEquiv: showEquiv,
      back: back, reverse: reverse, effect: effect });
  },
});
