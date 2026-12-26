// subpkg/biz/month/result.js —— 批次 4/5 · M1 结果展示页（收入/费用/毛利/毛利率/一个利润）
//
// ⚠️ R484 起：本页**只出一个利润**（会计利润 total_factor_real_profit_fen），不再并排参考口径；
//   🔴 R488：这个数的标题/副标题由 utils/profitLabel.js 按"盘没盘点"生成，与首页/月首页同名。
//
// ⚠️ 计算下沉：所有数值来自 getLedger 后端重算返回的分整数，前端仅格式化展示（分→元）。
// ⚠️ 批次 5 · 到期提醒双渠道：① 结果页**常驻提示条**（到期前 7 天内，读 payQueryEntitlement 的
//   days_left，前端只读 expire_at 系）；② 订阅消息（请求授权，用户拒绝不影响常驻条兜底）。
// ⚠️ 归档态展示：归档月显示只读提示，不提供任何编辑入口。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const entitle = require('../../../utils/entitlement.js');
const moneyFmt = require('../../../utils/moneyFmt.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// 🔴 R311：体检算法（纯函数）—— 保本区间/归因/健康营收/结构性诊断
const BE = require('../../../utils/breakeven.js');
// R443：现金存本机（不上云 —— 这是老板最敏感的数，先本地）
// R444 收口：金额可读性判定（纯函数）—— 不静默清洗，读不成必须说出来（与 #25 同口径）
// 🔴 R488：利润标题/副标题的**单一来源** —— 与首页、月首页同一份判断（名随数走）
const profitLabel = require('../../../utils/profitLabel.js');
// 🔴 R731：孤岛页兜底返回 —— 本页是 m1 分享卡片的落地页（shareCard.PATH.m1），
//   从分享 / 最近使用直接落地时页面栈深度 = 1 ⇒ 微信不给「←」箭头，必须自己补出口。
const islandBack = require('../../../utils/islandBack.js');
// 🔴 R661（Phase 2b）：「在亏」的判定必须与菜品卡列表页同一个来源，不许在本页再定义一次
const lossSum = require('../../../utils/lossSummary.js');
// ⚠️ 截断判定复用本文件已有的 dh(=dataHealth)：我一开始另引一个 dishReview 也叫 dh ⇒ 重复声明，已删。

// 🔴 R313：上一个月（跨月对比用）。纯字符串运算，不依赖 this / ui。
function prevMonthOf(m) {
  const mt = /^(\d{4})-(\d{2})$/.exec(String(m || ''));
  if (!mt) return '';
  let y = Number(mt[1]); let mo = Number(mt[2]) - 1;
  if (mo === 0) { mo = 12; y -= 1; }
  return y + '-' + String(mo).padStart(2, '0');
}
const exportFile = require('../../../utils/exportFile.js');   // R265：导出投递单源（落盘 + 打开 + 转发兜底）
// 🔴 R302：外卖到手账 —— 口径全部在 `utils/takeaway.js`（纯函数单源），页面只做「名字→数字」解析与格式化
// 🔴 R395：分享卡片标题装配（纯函数单源）—— 见 `utils/shareCard.js` 头注
const shareCard = require('../../../utils/shareCard.js');
// 🔴 R464（PLAN_AI P0-①）：AI 诊断包 —— 纯函数装配，不调模型、不联网（见 utils/diagnosisPack.js 头注）
const pack = require('../../../utils/diagnosisPack.js');
// 🔴 R813：L0 判断（机器码）与它的措辞。两者分离 ⇒ 守卫能用真出参测「会不会指错方向」。
const interp = require('../../../utils/interpretation.js');
const verdictView = require('../../../utils/verdictView.js');
// 🔴 R466：truncated 的单源判据（不许在页面里自己读 `d.truncated`）——
//   本页不渲染截断横幅，但**必须消费**：诊断包会把「明细被截断」写进文本（可见降级）。
const dh = require('../../../utils/dataHealth.js');
// 🔴 R399（队列 #16）：异常核对清单「规则层」—— 纯函数，只跟本店自己的历史比（见 `utils/anomalyRules.js` 头注）。
//   本页只做两件事：① 编排取数（月份列表 + 逐月账本）② 把规则层的出参译成页面文案。
//   ⚠️ 阈值/中位数/排序一律在规则层，页面零阈值、零金额差（PLAN_AI §3 口径红线）。
const anomaly = require('../../../utils/anomalyRules.js');
// R690：跨月归因（纯函数单源）—— 「比上月多赚 840 元」之后那句「为什么」。
//   五个因子之和必须严格等于利润差，对不上就返回 ok:false **不编话**，详见该文件头注。
const momExplain = require('../../../utils/momExplain.js');

// 清单最多显示几项（其余折叠成一句「另有 N 项」）：老板一次最多看 5 条，再多等于没看。
//   与规则层的 maxItems(=20) 不是同一件事：那是**算多少**，这是**显示多少**。
const ANOM_SHOW_MAX = 5;

Page({
  data: {
    // R731：孤岛页标记（页面栈深度 = 1 时为 true ⇒ 渲染「回首页」条，见 onShow）
    island: false,
    // 🔴 R314：体检卡「依据」默认收起（老板先看结论/动作，想追依据再展开）
    beMore: false,
    // A11：摊销三件套（getLedger.amort_extra 的展示态）/ A13：客流与会员
    amortView: { show: false },
    // 🔴 R952：固定三费 / 房租天数 / 能耗偏低提示（setData 前先给初值，check_page_top_bindings 要求顶层绑定都有定义）
    fixedFeesView: { show: false, has: false, pct: '', level: 'na', lvText: '', missText: '' },
    // R977：人效 / 坪效（月营业额 ÷ 人数 / 面积）
    effView: { show: false, pixel: '', perHead: '', needArea: false, needStaff: false },
    rentDaysText: '',
    energyLowWarn: false,
    t: {
      beMoreShow: TERMS.card.beMoreShow,
      beMoreHide: TERMS.card.beMoreHide,
      // R731：孤岛条文案（判据在 utils/islandBack.js）
      islandBack: TERMS.nav.islandBack,
      islandBackTip: TERMS.nav.islandBackTip,
      // R433：行业指标对照卡文案
      indTitle: TERMS.modules.m1.indTitle,
      indBandLbl: TERMS.modules.m1.indBandLbl,
      indEmpty: TERMS.modules.m1.indEmpty,
      indFoot: TERMS.modules.m1.indFoot,
      // R443：结果页「下一步」—— 去看是哪道菜在拖毛利
      nextDishReview: TERMS.m2.nextDishReview,
      lossSummaryGo: TERMS.resultPage.lossSummaryGo,   // R661：月底汇总的直达入口文案
      // R443：现金流体检
      // A11：摊销三件套 / A13/A19：客流与会员
      amortTitle: TERMS.modules.m1.amortTitle,
      amortRemainPre: TERMS.modules.m1.amortRemainPre,
      amortRemainSuf: TERMS.modules.m1.amortRemainSuf,
      amortEndPre: TERMS.modules.m1.amortEndPre,
      amortEndSuf: TERMS.modules.m1.amortEndSuf,
      amortAfterLbl: TERMS.modules.m1.amortAfterLbl,
      amortAfterHint: TERMS.modules.m1.amortAfterHint,
      amortOff: TERMS.modules.m1.amortOff,
      amortNone: TERMS.modules.m1.amortNone,
      amortLast: TERMS.modules.m1.amortLast,   // R739：末月边界（剩余期数不含本月后 remain=0）
      // 🔴 R614：深度诊断专属区块（页面最末，不用 card2）
      diagKicker: TERMS.modules.m1.diagKicker,
      diagEntry: TERMS.modules.m1.diagEntry,
      diagEntrySub: TERMS.modules.m1.diagEntrySub,
      diagEntryAct: TERMS.modules.m1.diagEntryAct,
      // A17/A18（2026-11-05）：三项刚性 + 会员占比报警
      threeTitle: TERMS.modules.m1.threeTitle,
      threeHint: TERMS.modules.m1.threeHint,
      // 🔴 R952：固定三费 / 房租天数 / 能耗提示 / 老板工资提示
      fixedFeesTitle: TERMS.modules.m1.fixedFeesTitle,
      fixedFeesHint: TERMS.modules.m1.fixedFeesHint,
      fixedFeesBand: TERMS.modules.m1.fixedFeesBand,
      // R977：人效 / 坪效
      effTitle: TERMS.resultPage.effTitle,
      effPixelLbl: TERMS.resultPage.effPixelLbl,
      effPixelUnit: TERMS.resultPage.effPixelUnit,
      effPerHeadLbl: TERMS.resultPage.effPerHeadLbl,
      effPerHeadUnit: TERMS.resultPage.effPerHeadUnit,
      effNeedArea: TERMS.resultPage.effNeedArea,
      effNeedStaff: TERMS.resultPage.effNeedStaff,
      effHint: TERMS.resultPage.effHint,
      rentDaysTpl: TERMS.modules.m1.rentDaysTpl,
      energyLowHint: TERMS.modules.m1.energyLowHint,
      laborOwnerHint: TERMS.modules.m1.laborOwnerHint,
      indMarginSrcNote: TERMS.resultPage.indMarginSrcNote,
      trMemberWarn: TERMS.modules.m1.trMemberWarn,
      // A21：结论页合规兜底（单源在 terms.diag，不在页面硬编码）
      disclaimer: TERMS.diag.disclaimer,
      bePathText: TERMS.card.bePathText,
      bePathRevOnly: TERMS.card.bePathRevOnly,
      beMomMore: TERMS.card.beMomMore,
      beMomLess: TERMS.card.beMomLess,
      beYuanUnit: TERMS.card.beYuanUnit,
      beMarginDrop: TERMS.card.beMarginDrop,
      beMarginRise: TERMS.card.beMarginRise,
      beHealthyText: TERMS.card.beHealthyText,
      // 🔴 R529（2026-10-27 审计）：`result.js:542` 读 `T.beHealthyScope`，但这里**一直没映射**这个键
      //   ⇒ `|| ''` 兜底 ⇒ 那句「按「业态 · 城市」的行业区间算」**恒空白、零报错**（R480 修完的可见凭证是空的）。
      //   守卫只守「terms 里有这个键」，不守「页面把它映射进了 data.t」⇒ 盲区。现补上。
      beHealthyScope: TERMS.card.beHealthyScope,
      beRangeText: TERMS.card.beRangeText,
      beWan: TERMS.card.beWan,
      beGmText: TERMS.card.beGmText,
      beVerdictLoss: TERMS.card.beVerdictLoss,
      beVerdictWin: TERMS.card.beVerdictWin,
      beAttrLead: TERMS.card.beAttrLead,
      beAttrDenom: TERMS.card.beAttrDenom,
      beAttrNumer: TERMS.card.beAttrNumer,
      beTitle: TERMS.card.beTitle,
      beBreakeven: TERMS.card.beBreakeven,
      // R482：确定的盈亏平衡点（结论层用）+ 区间来源标注（不许让老板以为是"算不准"）
      bePoint: TERMS.card.bePoint,
      bePointNote: TERMS.card.bePointNote,
      beMargin: TERMS.card.beMargin,
      beHealthy: TERMS.card.beHealthy,
      beStructural: TERMS.card.beStructural,
      beNoData: TERMS.card.beNoData,
      beUnknown: TERMS.card.beUnknown,
      title: TERMS.resultPage.title,
      monthTotal: TERMS.resultPage.monthTotal,
      income: TERMS.resultPage.income,
      expense: TERMS.resultPage.expense,
      // R689：费用分类占比的两条文案（页面零中文 ⇒ 必须走 t 映射，否则守 P2-1 判空白）
      expStructTitle: TERMS.resultPage.expStructTitle,
      expStructNoBase: TERMS.resultPage.expStructNoBase,
      grossProfit: TERMS.resultPage.grossProfit,
      grossMargin: TERMS.resultPage.grossMargin,
      materialCost: TERMS.resultPage.materialCost,
      realConsume: TERMS.resultPage.realConsume,
      effectiveAmortize: TERMS.resultPage.effectiveAmortize,
      refProfit: TERMS.resultPage.refProfit,
      trendTitle: TERMS.resultPage.trendTitle,
      trendNote: TERMS.resultPage.trendNote,
      trueProfit: TERMS.resultPage.trueProfit,
      // R485：不盘点月份给提示（WXML 引用 t.noStockTakeTip ⇒ 必须在这里注册，否则 page-terms 判红）
      noStockTakeTip: TERMS.resultPage.noStockTakeTip,
      realLockedTitle: TERMS.resultPage.realLockedTitle,
      realLockedBody: TERMS.resultPage.realLockedBody,
      realLockedCta: TERMS.resultPage.realLockedCta,
      profitLockLine: TERMS.resultPage.profitLockLine,
      memberOnly: TERMS.resultPage.memberOnly,
      noneDash: TERMS.resultPage.noneDash,
      profitDiff: TERMS.resultPage.profitDiff,
      profitDiffWhy: TERMS.resultPage.profitDiffWhy,
      // C：钱去哪了 故事线（专业术语保留 + 白话流向）
      flowTitle: TERMS.resultPage.flowTitle,
      // 🔴 R579 / #108：利润≠卡里的钱 说明卡（文案全在 terms 单源，页面不写中文）
      cashExplainTitle: TERMS.resultPage.cashExplainTitle,
      cashExplainItems: TERMS.resultPage.cashExplainItems,
      cashExplainAction: TERMS.resultPage.cashExplainAction,
      flowSell: TERMS.resultPage.flowSell,
      flowMaterial: TERMS.resultPage.flowMaterial,
      flowExpense: TERMS.resultPage.flowExpense,
      flowAmort: TERMS.resultPage.flowAmort,
      // R815：「一次算清」这一项只在有投入的月份出现（缺项不编 0，也不摆空行）
      flowLump: TERMS.resultPage.flowLump,
      flowLand: TERMS.resultPage.flowLand,
      flowPer100: TERMS.resultPage.flowPer100,
      flowHint: TERMS.resultPage.flowHint,
      // 暖化：结果页顶部「一句话结论 + 红黄绿带」（装饰性，判定只看真利润正负 + 毛利率）
      bandLabel: TERMS.resultPage.bandLabel,
      bandRed: TERMS.resultPage.bandRed,
      bandYellow: TERMS.resultPage.bandYellow,
      bandGreen: TERMS.resultPage.bandGreen,
      refNote: TERMS.resultPage.refNote,
      trueNote: TERMS.resultPage.trueNote,
      archiveLocked: TERMS.resultPage.archiveLocked,
      // R302：外卖到手账（M1 已录数反算）—— 逐条列举，漏登记 = 页面静默空白（本仓红线，守 check_page_terms）
      settleTitle: TERMS.resultPage.settleTitle,
      settleIncome: TERMS.resultPage.settleIncome,
      settlePlatformFee: TERMS.resultPage.settlePlatformFee,
      settleNet: TERMS.resultPage.settleNet,
      settleNetRate: TERMS.resultPage.settleNetRate,
      settlePerOrder: TERMS.resultPage.settlePerOrder,
      settleUnfilled: TERMS.resultPage.settleUnfilled,
      settleNote: TERMS.resultPage.settleNote,
      settleMissingFee: TERMS.resultPage.settleMissingFee,
      // R810（队列 #107）：把「平台扣费」拆成「平台收走的」与「自己贴的补贴」两行
      settlePlatformTotal: TERMS.resultPage.settlePlatformTotal,
      settleCommission: TERMS.resultPage.settleCommission,
      settleSubsidy: TERMS.resultPage.settleSubsidy,
      // 🔴 R399（队列 #16）：异常核对清单（文案口径 = 只跟自店历史比，不给金额差/行业均值）
      anomTitle: TERMS.resultPage.anomTitle,
      anomSub: TERMS.resultPage.anomSub,
      anomBasis: TERMS.resultPage.anomBasis,
      anomEmpty: TERMS.resultPage.anomEmpty,
      anomMore: TERMS.resultPage.anomMore,
      anomGo: TERMS.resultPage.anomGo,
      anomUp: TERMS.resultPage.anomUp,
      anomDown: TERMS.resultPage.anomDown,
      anomMissing: TERMS.resultPage.anomMissing,
      anomNew: TERMS.resultPage.anomNew,
      anomMarginUp: TERMS.resultPage.anomMarginUp,
      anomMarginLow: TERMS.resultPage.anomMarginLow,
      anomHighTag: TERMS.resultPage.anomHighTag,
      loading: TERMS.ui.loading,
      heroLoadError: TERMS.ui.heroLoadError,
      heroLoadErrorHint: TERMS.ui.heroLoadErrorHint,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
      retry: TERMS.pay.retry,
      cur: '¥',
      pendingArchive: TERMS.ui.pendingArchive,
      // 🔴 R489：倒轧依据那行的可点提示（「本数按期末库存 ¥X 倒轧 · 去核对」）
      basisGo: TERMS.resultPage.basisGo,
      expireSoonTitle: TERMS.pay.expireSoonTitle,
      renewEntry: TERMS.pay.renewEntry,
      subscribeTip: TERMS.pay.subscribeTip,
      subscribeDenied: TERMS.pay.subscribeDenied,
      exportBtn: TERMS.exportBtn.m1Report,
      aiPackBtn: TERMS.exportBtn.aiPackBtn,
      aiPackHint: TERMS.exportBtn.aiPackHint,
      aiPackHelpTitle: TERMS.exportBtn.aiPackHelpTitle,
      aiPackHelpItems: TERMS.exportBtn.aiPackHelpItems,
      aiPackCopied: TERMS.exportBtn.aiPackCopied,
      aiPackLoading: TERMS.exportBtn.aiPackLoading,
      exportIng: TERMS.exp.exportIng,
      exportDone: TERMS.exp.exportDone,
      fileSaved: TERMS.exp.fileSaved,
      viewFile: TERMS.exp.viewFile,
      exportHint: TERMS.expFile.hint,
      resultEmpty: TERMS.uiFix.resultEmpty,
      resultEmptyGoInput: TERMS.uiFix.resultEmptyGoInput,
      subItem: TERMS.ledger.subItem,
      // round115：行业指标对照 —— 文案复用 M2 术语（indNames/indLevels/indLevelsGain/indBand/indMine），
      // 本页只新增「区块标题 + 缺项说明 + 两项口径小字 + 默认范围提示」这几条 M1 特有文案。
      indTitle: TERMS.resultPage.indTitle,
      indSub: TERMS.resultPage.indSub,
      indMissing: TERMS.resultPage.indMissing,
      indMarginNote: TERMS.resultPage.indMarginNote,
      indMktNote: TERMS.resultPage.indMktNote,
      indScopeTip: TERMS.resultPage.indScopeTip,
      indScopeChange: TERMS.resultPage.indScopeChange,
      indBand: TERMS.m2.indBand,
      indMine: TERMS.m2.indMine,
      indNames: TERMS.m2.indNames,
      indLevels: TERMS.m2.indLevels,
      indLevelsGain: TERMS.m2.indLevelsGain,
      indGainKey: TERMS.m2.indGainKey,
    },
    month: '',
    isArchive: false,
    loading: true,
    loadError: false,  // 取数失败 ≠ 本月没账本
    // R661：月底「N 道菜 M 道在亏」，懒加载；空串 = 不显示
    lossSummaryText: '',
    lossSummaryHasLoss: false,
    showPer100: false,
    bandClass: '',
    bandText: '',
    r: null,       // 展示用已格式化数据
    // 🔴 三态判据（R298·C1）：必须是「账本存在性」，**不能**用 r —— getLedger 对无账本记录月
    //   返回「默认空账」（getLedger/index.js:4），result 恒存在 ⇒ r 在成功路径恒真 ⇒ 空态分支不可达。
    hasLedger: false,
    incDetail: [],
    expDetail: [],
    // R689（M3 优化 B）：费用按分类聚合 —— 「这个月钱去哪了」
    expStruct: [],
    showIncDrill: false,
    showExpDrill: false,
    expireSoonDays: 0,
    expireSoonText: '',
    // 🔴 R935/R939：顶层绑定字段必须给初值（page-top-bindings P-①）
    packHelpOpen: false,
    memberLocked: false,
    subscribeAsked: false,
    // round115：行业指标对照（后端出 pct/lo/hi/level，中文名与评级文案在前端补）
    inds: [],
    scope: {},
    // R302：外卖到手账的展示对象（`has:false` ⇒ 不渲染该卡；没做外卖的店不显示空卡）
    settle: { has: false },
    // 🔴 R399：核对清单的展示对象（`has:false` ⇒ 整卡不渲染）。
    //   为什么历史不足时连卡都不出：只有 1 个月不叫「历史」，摆一张空卡会让人以为"没问题"。
    anom: { has: false },
    trend: [],   // R443：近 6 个月走势 [{month,label,text,h,up,isCur}]
    profitCalcOpen: false,   // R515：利润卡内「这笔钱怎么算的」折叠态（默认收起，点开原地展开）
    cashExplainOpen: false,  // R579 / #108：「利润和卡里的钱对不上」折叠态（默认收起）
    bizTypes: TERMS.m2.bizTypes,
    cityTiers: TERMS.m2.cityTiers,
    bizIdx: 1,      // 默认「中式正餐」（bizTypes[1]），与后端 bandOf 的兜底口径一致
    cityIdx: 1,     // 默认「二三线」（cityTiers[1]）
    bizText: '',
    cityText: '',
    // 🔴 R299：取数是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
  },

  onLoad(q) {
    const month = (q && q.month) || ui.nowMonth();
    this.setData({ month });
    this.load();
  },

  // R731：孤岛页判据（页面栈深度 = 1 ⇒ 无系统「←」箭头）。
  //   必须放 onShow 而不是 onLoad：本页 navigateTo 到子页再返回时栈深会变，需每次重算。
  onShow() {
    this.setData({ island: islandBack.need() });
  },

  // R731：孤岛态点「回首页」—— 本页属 M1，回「核算」tab
  onIslandBack() { islandBack.goHome('m1'); },

  onRetryLoad() { this.load(); },

  async load() {
    this.setData({ loading: true, loadError: false, truncated: false });
    try {
      await api.ensureShop();
      ui.setTitle(TERMS.resultPage.title);
      const d = await api.call('getLedger', { month: this.data.month });
      // 🔴 R299：摊销台账取全触护栏 ⇒ 利润数可能不全，先把事实透传到页面
      this.setData({ truncated: dh.isTruncated(d) });
      const res = d.result || {};
      const fen = (v) => api.fenToYuan(v || 0, 2);
      // 🔴 R928c：未付费锁定态 —— 服务端把真实利润/真实消耗/摊销额/摊完后利润置 null（R927g 白名单）。
      //   所有**由真实利润派生**的展示（结论带/趋势/异常清单/摊完后利润/利润卡金额行/分享利润）
      //   一律降级隐藏，绝不能用 `null || 0` 算出一个假的「亏损 0 元」。
      const realLocked = !!(d && d.feature_unlocked && d.feature_unlocked.real_profit === false);
      // 🔴 R931（三司终裁）：免费/会员边界重划 ——
      //   · 免费：参考利润 + 结论 + 费用结构 + **保本点**（照常算出）+ 你填的输入（期末库存/摊销额/一次算清）
      //   · 会员：真实利润 + 行业对照(indicators/three_cost) + 达标营业额与归因 + 摊完后利润
      //   industryLocked 只控行业对照（服务端不下发 indicators/three_cost/indicator_scope）；
      //   memberLocked 控「会员进阶分析」合并锁定卡（一页只出一张）。
      const industryLocked = !!(d && d.feature_unlocked && d.feature_unlocked.industry === false);
      const memberLocked = realLocked || industryLocked;
      // C：每卖 100 元约落袋多少（纯前端换算，前端不重算利润口径）
      const incomeFen = res.income_total_fen || 0;
      const trueFen = realLocked ? 0 : (res.total_factor_real_profit_fen || 0);
      const ratio = incomeFen > 0 ? Math.round((trueFen / incomeFen) * 100) : 0;
      const per100Text = (ratio < 0 ? '−' : '') + Math.abs(ratio);
      // 暖化：顶部「一句话结论 + 红黄绿带」（装饰性，仅判后端真利润正负 + 毛利率，不碰引擎）
      //   红=亏损；黄=赚钱但毛利率<30%偏薄；绿=赚钱且毛利率达标。阈值 30 仅作白话提示，非业务红线。
      // 🔴 R813：这一句的**措辞**不再由本页决定 —— 见下方 `buildVerdict` 覆盖逻辑。
      const gmPct = res.gross_margin_pct != null ? res.gross_margin_pct : 0;
      let bandClass = 'green', bandText = this.data.t.bandGreen;
      // 🔴 R928c：锁定态不出结论带（它判的是真实利润正负；null 不能当 0 判「亏损」）
      if (realLocked) { bandClass = ''; bandText = ''; }
      else if (trueFen <= 0) { bandClass = 'red'; bandText = this.data.t.bandRed; }
      else if (gmPct < 30) { bandClass = 'yellow'; bandText = this.data.t.bandYellow; }
      // D1：保存原始明细（snake_case，含 sub_items），供下钻面板展示（前端不重算金额）
      const incDetail = this.buildDetail(d.income_items || []);
      const expDetail = this.buildDetail(d.expense_items || []);
      // R689：费用分类聚合（同源同一次出参，不额外调云函数）
      const expStruct = this.buildExpStruct(d.expense_items || []);
      // R302：外卖到手账 —— 由 M1 **已录**的数反算（详见 buildSettle 头注）
      const settle = this.buildSettle(d.income_items || [], d.expense_items || []);
      // round115：行业指标对照 —— 后端只回 key/数值/level 枚举，中文名与评级文案在前端补齐（术语单源在前端）
      // 🔴🔴 R480 修（真机暴露，2026-10-25）：**inds 必须先于 be 定义**。
      //   原因：`buildBreakeven` 的「达标营业额」要取 inds 里的业态区间（房租/人工上限）。
      //   原实现把 `const inds` 写在 `const be` **之后** ⇒ 同一块作用域内的 TDZ
      //   （Cannot access 'inds' before initialization）⇒ be 拿不到业态区间、回落写死常数
      //   ⇒ **改业态时保本营收/达标营业额纹丝不动**（李老师真机反馈"现在是没有变化的"）。
      //   ⚠️ 顺序本身就是判据：别再把这三行挪回 be 后面（已由 check_m1_indicator_view H-⑨ 守）。
      const inds = industryLocked ? [] : this.decorateInds(d.indicators || []);
      const scope = d.indicator_scope || {};
      const sv = this.scopeView(scope);
      // 🔴 R311：体检（纯读 M1 结果做解释，**不改任何既有计算**）
      // 🔴 R313：上月真钱利润（跨月对比）。**只读、失败不阻断**——拿不到就当没上月，
      //   绝不编 0（编 0 会让"比上月多赚"凭空出现）。
      let prevProfitFen = null;
      // R690：上月**完整账本** —— 归因要五个因子，不能只有利润一个数
      let prevLedger = null;
      // 🔴 R928c：锁定态不拉上月账 —— 上月真实利润同样是 null，拉回来只会得到「无对比」或假 0 对比
      if (!realLocked) {
        try {
          const curM = d.month || this.data.month || '';
          const pm = prevMonthOf(curM);
          if (pm) {
            const pd = await api.call('getLedger', { month: pm });
            // 🔴 R510：`getLedger` 的利润在 `data.result` 里（ok() 不摊平、api.call 只解到 data），
            //   原实现读顶层 `pd.total_factor_real_profit_fen` 恒 undefined ⇒ 上月对比从不生效。
            const pdr = (pd && pd.result) || {};
            if (pd && pd.account_id && pdr.total_factor_real_profit_fen != null) {
              prevProfitFen = Number(pdr.total_factor_real_profit_fen);
              prevLedger = pd;   // R690：复用同一份出参做归因，不额外再请求一次
            }
          }
        } catch (e) { prevProfitFen = null; prevLedger = null; }
      }
      // R931：保本点回免费 ⇒ 照常算（行业对照锁定时 inds=[]，buildBreakeven 自动不产「达标营业额/归因」）
      const be = this.buildBreakeven(d, res, prevProfitFen, inds, prevLedger);
      // 🔴 R813（队列 #163）：把**引擎已判好的结论**送上屏。
      //   为什么放在这里：`buildBreakeven` 刚把 `this._beRaw` 落好（保本线是判断的必需入参），
      //   而下面的 setData 还没发生 ⇒ 顶部那句「一句话结论」可以**一次成型**，不会先显示旧句再跳变。
      //   为什么不新增界面块：R808 刚把首页收成三个圆，结果页再塞一块就又乱了 ——
      //   而顶部那句本来就该说这件事，只是过去说的是通用建议。
      //   异常清单（`_anomRaw`）此刻还没取回来，**故意传空**：本句只讲利润与保本线，
      //   异常项在下面那张卡里单独列，不在这一句里混说。
      // 🔴 R928c：锁定态不跑引擎结论（它的入参是真实利润；null 会被当成 0 ⇒ 误判亏损）
      const bandVerdict = realLocked ? { text: '', level: '' } : this.buildVerdict(res);
      // 🔴 R395（队列 #11）：分享卡片取数 —— 只留**原始分**。分享时不再从展示串反解：
      //   展示串经过 `fenToYuan(2)` ⇒「9,160.00」，反解回分必然带格式误差，也会在分享路径上再算一遍业务。
      // ⚠️ 这里**不放** `hasLedger`：它的单源是下面 setData 里那句（R298 定的 `d.account_id` 判据），
      //   在这里再写一遍 `!!(d && d.account_id)` 就是同一语义两份实现 —— 分享时由 handler 读 `data.hasLedger`。
      const shareFacts = {
        month: d.month || this.data.month || '',
        breakEvenFen: (be && be.ok) ? (Number(be.breakevenFen) || 0) : 0,
        // 🔴 R928c：锁定态不把真实利润（null）写成 0 发到分享卡 —— 传 undefined ⇒ 分享卡只说保本线
        profitFen: realLocked ? undefined : (Number(res.total_factor_real_profit_fen) || 0),
      };
      // （inds / scope / sv 已在上方定义 —— 见上面 R480 顺序注释，勿挪动）
      // 🔴 R612：原先此处调 `this.recalcRunway()` 重算「可撑月数」。
      //   该指标已迁入「深度诊断」并改用新口径（现金 ÷ 月均净亏损），本页不再计算，故删除调用。
      // R464：诊断包只搬「已经算好的数」—— 原始分口径单独留一份，避免从展示串反解
      this._res = res;
      this._ledger = d;
      // 🔴 R488：利润卡的「标题 / 副标题 / 没盘点提示」统一由单一来源产出 ——
      //   以前这里是 `inventorySwitchOn ? 本月利润 : 估算利润`，只看开关、不看**有没有真盘点**，
      //   而且和首页、月首页各判一套 ⇒ 同一个数出现三个名。现在三处共用这一份。
      const lab = profitLabel.pickProfitLabel(d, 'real');
      // 🔴 R479：差异说明 / 参考口径注释必须按「参考口径用的哪份食材消耗」**条件化** ——
      //   固定写「食材 + 摊销」在两种情形下会说谎：
      //     ① R477 后库存模式没填消耗 ⇒ 参考已回落倒轧 ⇒ 差异**只剩摊销**，没有食材项；
      //     ② 库存关 ⇒ 两个口径用同一份消耗 ⇒ 差异同样只剩摊销。
      //   取不到来源（旧账/脏数据）⇒ 回落到不点名食材的中性兜底文案，绝不硬猜。
      const _src = (res && res.ref_material_source) || '';
      const _tp = TERMS.resultPage;
      const t = Object.assign({}, this.data.t, {
        profitDiffWhy: _src === 'reverse' ? _tp.profitDiffWhyAmort
          : (_src === 'direct' ? _tp.profitDiffWhyConsume : _tp.profitDiffWhy),
        refNote: _src === 'reverse' ? _tp.refNoteReverse : _tp.refNoteDirect,
      });
      this.setData({
        isArchive: !!d.is_archive,
        t,
        // ===== A11（2026-11-05）：摊销三件套 =====
        //   「还剩几期 / 哪个月摊完 / 摊完后月利润」全部由 getLedger 算好（amort_extra），
        //   本页只拼展示串 —— 摊销公式**不许**在前端再算一遍（两处各算一套必然打架）。
        amortView: (() => {
          const ae = d.amort_extra;
          if (!ae) return { show: false };
          const on = !!ae.switch_on;
          const has = on && Number(ae.remaining_periods) > 0;
          return {
            show: true,
            on,                       // 摊销开关（关 ⇒ 显示"不适用"，不显示"0 元提升"）
            has,                      // 真的还有在摊的投入
            // 🔴 R739：末月边界 —— 剩余期数改为「不含本月」后，最后一期 remain=0，
            //   但本月这笔钱确实扣了。若沿用 has=false 会显示「还没有在摊的投入」（假话）。
            last: on && !has && Number(ae.this_fen) > 0,
            remain: has ? Number(ae.remaining_periods) : 0,
            endMonth: has ? (ae.end_month || '') : '',
            // 🔴 R931：本月摊销额属输入派生（投入÷期数）⇒ 免费显示；「摊完后利润」是结论 ⇒ 仍归会员
            thisFen: (on && ae.this_fen != null) ? fen(ae.this_fen) : '',
            afterFen: (on && !realLocked && ae.after_profit_fen != null) ? fen(ae.after_profit_fen) : '',
          };
        })(),
        // 🔴 R614（2026-11-06 李老师定案）：原 `trView`（本月客流 / 老客 / 复购率 / 会员占比卡）
        //   **已从结果页整体下线** —— 客流数据不再在录账时采集，改由「深度诊断」统一承载
        //   （营业额同比自动算 + 主观三档兜底 + 会员占比填百分比）。
        //   本页只回答"这个月赚多少/钱去哪了"，不再掺经营观测值，避免东一块西一块的割裂感。
        // A17：三项刚性成本率（后端 threeCostOf 单源；本层只拼串，不重算）
        //   ⚠️ 与 trView 一样的纪律：**缺项 ≠ 0** —— 缺房租时 pct 恒 null，只提示缺什么。
        threeView: (() => {
          const tc = d.three_cost || {};
          const m = TERMS.modules.m1;
          const has = tc.pct != null;
          const nameMap = { grossMargin: m.threeMissGm, rent: m.threeMissRent, labor: m.threeMissLabor };
          const miss = (tc.missing || []).map((k) => nameMap[k] || k).join('、');
          const lvMap = { good: m.threeLevelGood, ok: m.threeLevelOk, warn: m.threeLevelWarn, bad: m.threeLevelBad };
          return {
            // show 也看 three_cost 是否下发：老后端/缓存里没有这个键时，
            //   只露出「—」+ 空提示会让人以为是"算不出来"，宁可不显示这张卡（灰度期友好）。
            show: !!d.account_id && !!d.three_cost,
            has,
            pct: has ? String(tc.pct) : '',
            level: has ? (tc.level || 'na') : 'na',
            lvText: has ? (lvMap[tc.level] || '') : '',
            bandText: (tc.healthy != null && tc.warn != null)
              ? m.threeHealthyAt(tc.healthy) + ' · ' + m.threeWarnAt(tc.warn) : '',
            missText: miss ? (m.threeMissingPre + miss + m.threeMissingSuf) : '',
            hint: has && tc.dangerHit ? m.threeDangerHint : (has && tc.warnHit ? m.threeWarnHint : ''),
          };
        })(),
        // 🔴 R952：固定三费（房租+人工+水电气+物业费；软提示、缺项不评、不按 0 补）
        fixedFeesView: (() => {
          const ff = d.fixed_fees || {};
          const m = TERMS.modules.m1;
          const show = !!d.account_id && !!d.fixed_fees;
          const has = ff.pct != null;
          const nameMap = { rent: m.fixedFeesMissRent, labor: m.fixedFeesMissLabor, energy: m.fixedFeesMissEnergy };
          const miss = (ff.missing || []).map((k) => nameMap[k] || k).join('、');
          const lvMap = { good: m.fixedFeesLevelGood, warn: m.fixedFeesLevelWarn, bad: m.fixedFeesLevelBad };
          return {
            show,
            has,
            pct: has ? String(ff.pct) : '',
            level: has ? (ff.level || 'na') : 'na',
            lvText: has ? (ff.extreme ? m.fixedFeesExtreme : (lvMap[ff.level] || '')) : '',
            missText: miss ? (m.fixedFeesMissPre + miss + m.fixedFeesMissSuf) : '',
          };
        })(),
        // 🔴 R977：人效 / 坪效（月营业额 ÷ 人数 / 面积）—— 与沙盘「已有铺面」同一公式、同口径：
        //   坪效 = 月营业额 ÷ 营业面积（店铺设置里填一次）；人效 = 月营业额 ÷ 在岗人数（本月录入里填）。
        //   R223 红线：两项无行业分位数据 ⇒ 只出数值、不评级；缺哪项说哪项（不按 0 补）。
        effView: (() => {
          const revFen = res.income_total_fen || 0;
          const revYuan = revFen / 100;
          const area = Number(d.shop_area_sqm) || 0;
          const staff = Number(d.staff_count) || 0;
          const pixel = (revYuan > 0 && area > 0) ? String(Math.round(revYuan / area)) : '';
          const perHead = (revYuan > 0 && staff > 0) ? String(Math.round(revYuan / staff)) : '';
          return {
            show: !!(d.account_id && revYuan > 0),
            pixel, perHead,
            needArea: !pixel, needStaff: !perHead,
          };
        })(),
        // 🔴 R952：房租 ≈ 你 X 天营业额（占比 × 30，仅展示）
        rentDaysText: (d.rent_days_equiv != null)
          ? String(TERMS.modules.m1.rentDaysTpl || '').replace('{x}', String(d.rent_days_equiv)) : '',
        // 🔴 R952：水电气+物业费 < 2% ⇒ 提示漏记物业（不判好，判异常）
        energyLowWarn: (() => {
          const e = (d.indicators || []).find((x) => x && x.key === 'energy');
          return !!(e && e.pct != null && Number(e.pct) < 2);
        })(),
        // R298·C1：账本存在性单源判据 —— 与首页 pages/index/index.js:98 同一字段、同一含义。
        //   缺它 ⇒ 「无账本」这个正常态永远走结果分支 ⇒ 未建档月份显示红带「亏损」+ 全 ¥0.00 + 可导出空报表。
        hasLedger: !!(d && d.account_id),

        incDetail,
        expDetail,
        expStruct,
        settle,
        be,
        // 🔴 R931：一页一张「会员进阶分析」合并锁定卡（文案单源在 terms.resultPage.m1Lock*）
        memberLocked,
        m1Lock: {
          title: TERMS.resultPage.m1LockTitle,
          lead: TERMS.resultPage.m1LockLead,
          items: TERMS.resultPage.m1LockItems,
          free: TERMS.resultPage.m1LockFree,
          cta: TERMS.resultPage.m1LockCta,
          sub: TERMS.resultPage.m1LockSub,
        },
        shareFacts,
        r: {
          income: fen(res.income_total_fen),
          expense: fen(res.expense_total_fen),
          // 🔴 R934（2026-12-19 真机反馈）：锁定态这三项（食材成本=真实消耗/真实消耗/毛利额/毛利率）不下发或=0，
          //   直接显示 ¥0.00 让人以为「这月食材没花钱」——锁定态改为「会员可看」，不渲染假 0。
          grossProfit: realLocked ? '' : fen(res.gross_profit_fen),
          grossMargin: realLocked ? '' : (res.gross_margin_pct != null ? res.gross_margin_pct : '—'),
          materialCost: realLocked ? '' : fen(res.material_cost_fen),
          realConsume: realLocked ? '' : fen(res.real_consume_fen),
          // 当月摊销=你填的投入÷期数（免费可见）；真为 0（没资产在摊）显示「—」而不是 ¥0.00
          effectiveAmortize: Number(res.effective_amortize_fen || 0) > 0 ? fen(res.effective_amortize_fen) : '—',
          // 🔴 R815：「一次算清」的投入**不在 res 里**，它在 getLedger 出参的顶层
          //   （`cloudfunctions/getLedger/index.js:369 effective_lump_sum_fen`），
          //   所以这里必须从 d 取，不能从 res 取 —— 从 res 取恒为 undefined ⇒ 页面永远不显示这一项，
          //   而利润里已经扣了它 ⇒ 五行等式差出正好一笔投入额（本轮的 bug 就是这么藏住的）。
          effectiveLumpSum: fen(d.effective_lump_sum_fen),
          showLump: (Number(d.effective_lump_sum_fen) || 0) > 0,
          refProfit: fen(res.operation_ref_profit_fen),
          // 🔴 R927g：未付费时服务端不下发真实利润（置 null）⇒ realLocked=true 展示内联锁定卡（不渲染真值）
          realLocked,
          trueProfit: realLocked ? '' : fen(res.total_factor_real_profit_fen),
          // 🔴 R488：标题按"盘没盘点 + 摊销开没开"选，副标题说清算的是哪种账；
          //   没有真盘点时才给提示（有盘点还给提示 = 噪音）。判断全在 utils/profitLabel.js。
          profitTitle: lab.title,
          profitNote: lab.note,
          // 🔴 R931：这些是「你填的输入/输入派生」（是否盘点提示、摊销金额、一次算清、期末库存依据）
          //   ⇒ 免费可见（三司终裁：不藏老板自己的数；锁的是真实利润/倒轧消耗/摊完后利润等结论）
          noStockTakeTip: lab.tip,
          // 🔴 R489：钱扣在哪 + 倒轧用了哪个期末库存（都是"解释这个数"，与标题同一来源）
          //   · amortText：实际扣掉的摊销金额（开关关/没摊销时为空或"本月没有摊销"）
          //   · lumpText：「一次算清」的投入，只在当月扣、不受摊销开关控制
          //   · profitBasis：把老板填的期末库存摆出来 —— 系统不判断准不准，让他自己看
          amortText: lab.amortText,
          lumpText: lab.lumpText,
          profitBasis: (lab.basis === 'stocktake' && lab.closingFen != null)
            ? TERMS.resultPage.basisStock(fen(lab.closingFen)) : '',
          per100: realLocked ? '' : per100Text,
        },
        loading: false,
        showPer100: !realLocked && incomeFen > 0,
        // R813：引擎有话说就用引擎的（`text` 为空表示引擎不判 ⇒ 保留上面按正负/毛利率给的原句）。
        //   level 只换颜色，不参与判断：红色亏损、黄色「有利润但离保本线很薄」。
        bandClass: bandVerdict.text ? (bandVerdict.level || bandClass) : bandClass,
        bandText: bandVerdict.text || bandText,
        inds, scope,
        bizIdx: sv.bizIdx, cityIdx: sv.cityIdx, bizText: sv.bizText, cityText: sv.cityText,
      });
      // 🔴 R399：核对清单在**主数据渲染完之后**再取（最多 6 次 getLedger）——
      //   `this.loadChecklist` 内部自带 try/catch 且**不返回 Promise 给调用方**：
      //   结果页先出，清单后到；清单失败只丢这张卡，不影响任何已算出的数。
      // 🔴 R928c：锁定态不拉趋势/异常清单（两者都由真实利润派生；拉了只会得到全 0 柱与假对比）
      if (!realLocked) this.loadChecklist(d);
      else this.setData({ anom: { has: false }, trend: [] });
      // 🔴 R661（Phase 2b）：月底「这个月卖了 N 道菜，M 道在亏」。
      //   与 loadChecklist 同一模式 —— 内部自带 try/catch、不返回 Promise：
      //   结果页先出、这句后到；取不到就**不显示**（锦上添花，不许因它弹错/拖慢首屏）。
      this.loadLossSummary();
      // 批次 5：到期前 7 天常驻提示条（双渠道兜底）
      try {
        const ent = await entitle.fetchEntitlement();
        const soon = entitle.expireSoonDays(ent);
        this.setData({ expireSoonDays: soon, expireSoonText: soon > 0 ? TERMS.pay.expireSoonBody(soon) : '' });
      } catch (e) { /* 权限查询失败不阻断结果页 */ }
    } catch (e) {
      // 🔴 下拉刷新/跨月取数失败必须清掉上一个月的利润，显式进错误态并给重试，
      //   不能让老板继续看到旧月的数，也不能退化成「本月还没有账本」。
      this.setData({ loading: false, loadError: true, hasLedger: false, r: null });
      api.toastError(e);
    }
  },

  /**
   * 🔴 R813（队列 #163）：顶部「本月经营结论」那句话 —— 交给引擎判，本页只取话。
   *
   * 为什么必须改（这不是"加功能"，是**修一句会指反方向的话**）：
   *   改之前，顶部只有三种固定说法（`bandRed` / `bandYellow` / `bandGreen`），亏损时说
   *   「建议从食材成本或售价上找空间」。但 `interpretation.js` 的 PROFIT_ATTRIBUTION 明确把亏损分成两路：
   *     毛利 ≤ 0 ⇒ 定价/配方；毛利 > 0 而净利 < 0 ⇒ 房租/人工这类固定开销。
   *   后者（毛利是正的、钱被房租吃掉）照原话说"从食材成本或售价上找空间"，**指的正好是反方向** ——
   *   老板照做会去砍本来就在赚钱的菜品成本，房租纹丝不动。同 R809「把有条件写成无条件」是同一族病：
   *   说的是通用建议，不是这家店的判断。
   *
   * 分工（本仓一贯）：
   *   · 判断 ⇒ `utils/interpretation.js`（12 条确定性规则，不调模型）
   *   · 措辞 ⇒ `utils/verdictView.js`（按 code 选句，不判断、不算钱）
   *   · 本函数只做「装 facts + 调一次」——**不在这里写第二个 if**，否则页面又成了一套口径。
   *
   * @param {object} res `getLedger` 的 ok 出参（分）
   * @returns {{text:string, level:string}} text 空 ⇒ 调用方保留原句
   */
  buildVerdict(res) {
    try {
      // facts 的字段映射与诊断包**同一份**（`pack.buildFacts`）——
      //   抄一份到这里就会两处分叉，正是 R813 这次要灭的坑。
      const facts = pack.buildFacts({
        hasLedger: true,
        ledger: res || {},
        breakeven: this._beRaw || {},
        anomalies: {},   // 见调用点注释：本句不混说异常项
      });
      return verdictView.pick(interp.buildInterpretation(facts));
    } catch (e) {
      // 判断层异常不许拖垮结果页：退回原句（`text:''`），页面照常显示数字。
      return { text: '', level: '' };
    }
  },

  // 🔴 R311：体检结论（**只解释、不重算利润**）
  //   食材成本**不在 expense_items 里**（calcMonthlyProfit/service.js:22-27 明写其属费用非食材成本），
  //   而它是最**大**的变动成本 ⇒ 必须显式传，否则保本线会大幅偏低（最危险的方向）。
  buildBreakeven(d, res, prevProfitFen, inds, prevLedger) {
    const T = this.data.t;
    // 🔴 R312：分 → "X.X万"（一位小数）。老板看"10.8万"比"¥108,491.00"快得多。
    const wan = (fen) => (Math.round((Number(fen || 0) / 100 / 10000) * 10) / 10) + String(T.beWan || '万');
    const rows = [];
    for (const it of (d.expense_items || [])) {
      const subs = it && it.sub_items;
      if (subs && subs.length) {
        for (const si of subs) rows.push({ name: (si && si.sub_item) || (it && it.name) || '', amountFen: (si && si.amount_fen) || 0 });
      } else if (it && it.amount_fen) {
        rows.push({ name: it.name || '', amountFen: it.amount_fen });
      }
    }
    const revFen = (res && res.income_total_fen) || 0;
    const matFen = (res && res.material_cost_fen) || 0;
    const sp = BE.splitFixedVariable(rows, { materialCostFen: matFen });
    const bk = BE.breakeven({ revenueFen: revFen, fixedFen: sp.fixedFen, variableFen: sp.variableFen });
    this._beRaw = bk;   // R464：诊断包取原始出参（页面展示用的是加工后的 be）
    if (!bk.ok) {
      return { ok: false, reason: bk.reason, needRevenue: bk.needRevenue,
        noDataText: bk.needRevenue ? '' : (matFen > 0 ? '' : T.beNoData) };
    }
    const rentFen = this._sumByName(rows, '房租');
    const laborFen = this._sumByName(rows, '工资') + this._sumByName(rows, '社保');
    // 🔴 R931：行业对照（业态×城市参考带）归会员 ⇒ 未解锁时 inds=[]，
    //   「达标营业额 / 房租归因 / 毛利率差多少」这些依赖行业带的行一律不出（保本点/安全垫/回本路径照常免费）。
    const industryAvailable = !!(inds && inds.length);
    // 🔴 R480：达标营业额必须用**与下方指标卡同一套**「业态 × 城市」区间。
    //   原先房租 15% / 人工 22% / 房租目标 12% 是**前端写死**的常数，而下方指标卡的参考带
    //   来自后端 indicatorRef（分业态 × 分城市）⇒ **同一页两个"正常"口径**：
    //   老板改业态时只有下面那块跟着变，上面这块纹丝不动（真机：一块能改、一块不能改，不知信哪个）。
    //   现在统一从后端 indicators 取；**取不到才回落旧常数**（零回归，绝不硬崩）。
    const indOf = (k) => (inds || []).find((x) => x && x.key === k) || null;
    const hiOf = (k, fb) => {
      const it = indOf(k);
      return (it && typeof it.hi === 'number') ? it.hi : fb;
    };
    const rentIt = indOf('rent');
    const rentHi = hiOf('rent', 15);
    const laborHi = hiOf('labor', 22);
    // 房租目标率 = 该业态区间**中点**（原来是写死的 12，即 8~15 的中点）
    const rentTarget = (rentIt && typeof rentIt.lo === 'number' && typeof rentIt.hi === 'number')
      ? (rentIt.lo + rentIt.hi) / 2 : 12;
    const healthyFen = industryAvailable ? BE.healthyRevenue([
      { amountFen: rentFen, hiPct: rentHi },
      { amountFen: laborFen, hiPct: laborHi },
    ]) : 0;
    // 🔴 R311③：归因 —— 房租占比偏高里，"营收不足"与"房租本身贵"各占多少点。
    const at = industryAvailable ? BE.attribution({ revenueFen: revFen, itemFen: rentFen, targetRatePct: rentTarget, targetRevenueFen: healthyFen }) : null;
    // ⚠️ 只在**占比确实偏高**（diffPp > 0）时才给归因：
    //   若房租本来就在区间内，说"有 X 点来自营收不足"是**误导**（它没偏高，不需要解释）。
    //   分母/分子**保留符号**（不取绝对值）：两者可能一正一负，取绝对值会让"加起来等于率差"不成立。
    const attr = (industryAvailable && at && !at.needTarget && at.diffPp > 0)
      ? { rate: String(at.ratePct), denom: String(at.denomPp), numer: String(at.numerPp) }
      : null;
    // 🔴 R311-A：毛利率差距 → **金额化**（全页面唯一"带得出确定金额、又不怨营业额"的建议）。
    //   为什么只做毛利率：不受营业额影响的四个指标里（毛利率/单份毛利/租金单价/人均人工成本），
    //   只有毛利率 M1 自己就有（res.gross_margin_pct + d.indicators 的 grossMargin 区间）。
    //   ⚠️ 匹配必须用**机器键** `key === 'grossMargin'`，**不能**用中文名（改名会静默失效）；
    //   ⚠️ fail-soft：找不到 / 已达下限 / lo 缺失 ⇒ null（**不显示**），绝不凑一条假建议。
    let gm = null;
    if (industryAvailable) {
      const list = (d && d.indicators) || [];
      const g = list.find((it) => it && it.key === 'grossMargin');
      const gPct = g ? Number(g.pct !== undefined ? g.pct : g.mine) : NaN;
      const gLo = g ? Number(g.lo) : NaN;
      if (g && g.has !== false && Number.isFinite(gPct) && Number.isFinite(gLo) && gPct < gLo) {
        const gapPp = Math.round((gLo - gPct) * 10) / 10;
        const moneyText = api.fenToYuan(Math.round((revFen * gapPp) / 100), 2);
        gm = { text: String(T.beGmText || '').replace('{a}', String(gPct)).replace('{b}', String(gapPp)).replace('{c}', moneyText) };
      }
    }
    // 🔴 老板视角：标题直接给"亏/赚"结论 —— 老板不该自己从"安全边际 -19.3%"换算"我在亏"。
    //   ⚠️ 判据 = 安全边际 < 0（营收低于保本线，按定义就是亏）；**不给**"接近保本"这种模糊话。
    let title = (bk.safeMarginPct != null && bk.safeMarginPct < 0) ? T.beVerdictLoss : T.beVerdictWin;
    // 🔴 R313：跨月对比 —— 只在**上月账本存在**时追加；差额 < 1 元视为"没变"，不打扰。
    if (prevProfitFen != null && Number.isFinite(Number(prevProfitFen))) {
      const nowP = Number((res && res.total_factor_real_profit_fen) || 0);
      const diff = nowP - Number(prevProfitFen);
      if (Math.abs(diff) >= 100) {
        const money = api.fenToYuan(Math.abs(diff), 0) + String(T.beYuanUnit || '元');
        title += (diff > 0
          ? String(T.beMomMore || '').replace('{a}', money)
          : String(T.beMomLess || '').replace('{a}', money));
      }
    }

    // 🔴 R690：跨月归因 —— 光说"多赚了 840 元"不够，老板下一句一定是"为什么"。
    //   只在**五因子之和严格等于利润差**时才给（对不上就不说，见 utils/momExplain.js 头注）：
    //   按错误的原因去调经营，比不知道更糟。
    let momText = '';
    if (prevLedger) {
      const mx = momExplain.explain(d, prevLedger);
      if (mx.ok && mx.text) momText = mx.text;
    }
    return {
      ok: true,
      // R690：跨月归因文案（空串 = 对不上账/无显著变化，页面据此不显示这一行）
      momText: momText,
      // 🔴 R395：保本额的**原始分**（分享标题要整数元，不能从 `lowText` 这种带千分位的串反解）
      breakevenFen: Number(bk.breakevenFen) || 0,
      title,
      gm,
      attr,
      revText: api.fenToYuan(revFen, 2),
      fixedText: api.fenToYuan(sp.fixedFen, 2),
      varText: api.fenToYuan(sp.variableFen, 2),
      lowText: api.fenToYuan(bk.lowFen, 2),
      highText: api.fenToYuan(bk.highFen, 2),
      // 🔴 R312：不再叫"安全边际 xx%"。直接说人话。
      // 🔴 R315：**亏损月份不再显示这一行**（只给"要涨 X%"是一条路），改显示"回本两条路"；
      //   赚钱的月份保留"营收再掉 X% 就亏"——那时老板问的是抗风险，不是回本。
      marginText: (bk.safeMarginPct == null || bk.safeMarginPct < 0) ? ''
        : String(T.beMarginDrop || '').replace('{p}', String(bk.safeMarginPct)),
      pathText: (() => {
        if (!(bk.safeMarginPct != null && bk.safeMarginPct < 0)) return '';
        const rp = BE.recoverPaths({ revenueFen: revFen, fixedFen: sp.fixedFen, variableFen: sp.variableFen });
        if (!rp.ok) return '';
        // 🔴 固定成本已超过营收 ⇒ 降变动成本永远回不了本，**只给营收一条路**（不编"压到 0%"）。
        if (!rp.varPathPossible) {
          return String(T.bePathRevOnly || '').replace('{a}', wan(rp.needRevenueFen));
        }
        return String(T.bePathText || '')
          .replace('{a}', wan(rp.needRevenueFen))
          .replace('{b}', String(rp.targetVarRatePct));
      })(),
      // 🔴 R312：金额改"万"—— ¥108,491.00 老板记不住；区间用**中文"到"**，
      //   不用 `~`（李老师反馈：容易被看成减号，以为两个数相减）。
      rangeText: String(T.beRangeText || '').replace('{a}', wan(bk.lowFen)).replace('{b}', wan(bk.highFen)),
      // 🔴 R482（李老师 2026-10-25 追问：「录完确定的数，为什么出来两个模糊的数？」）：
      //   **确定的盈亏平衡点是存在的** —— bk.breakevenFen = 固定成本 ÷ 边际贡献率，只用老板填的数。
      //   之前页面上只有 ±10% 敏感性**区间**（low~high），那个区间是我方自己加的容错带，
      //   不是老板填出来的 ⇒ 结论层应给**确定的点**，区间降级并标明"±10% 估算"。
      pointText: bk.breakevenFen > 0 ? wan(bk.breakevenFen) : '',
      pointNoteText: bk.breakevenFen > 0
        ? String(T.bePointNote || '').replace('{a}', wan(bk.lowFen)).replace('{b}', wan(bk.highFen))
        : '',
      marginNeg: bk.safeMarginPct != null && bk.safeMarginPct < 0,
      healthyText: healthyFen > 0 ? String(T.beHealthyText || '').replace('{a}', wan(healthyFen)) : '',
      // R480：把"这个达标线是按哪个业态 × 城市算的"**写在旁边** —— 老板不用猜它跟下面
      //   指标卡是不是一回事；且它现在**真的会跟着业态变**（口径已同源），说了才不作假。
      healthyScopeText: (() => {
        if (!(healthyFen > 0)) return '';
        const sv = this.scopeView(d && d.indicator_scope);
        return String(T.beHealthyScope || '').replace('{b}', sv.bizText).replace('{c}', sv.cityText);
      })(),
      diag: industryAvailable ? BE.diagnose(healthyFen, bk.breakevenFen) : '',
      unknownText: (sp.unknown && sp.unknown.length) ? T.beUnknown : '',
    };
  },

  // 🔴 R314：展开/收起体检卡的「依据」三行（保本区间 / 达标营业额 / 房租归因）。
  //   为什么默认收起：这 6 行里只有 3 行是「结论/动作」，其余是「依据」；
  //   老板第一眼要的是"我在亏吗、能撑多少、哪里漏钱"，依据想追再看。
  onToggleBeMore() {
    this.setData({ beMore: !this.data.beMore });
  },

  // 🔴 R515（李老师 2026-10-26）：利润卡内「这笔钱怎么算出来的」展开/收起。
  //   原来这块水面线是独立第 7 张卡，老板看到利润想知道"凭什么"要往下滚 6 张卡 ⇒ 收进利润卡。
  onToggleProfitCalc() {
    this.setData({ profitCalcOpen: !this.data.profitCalcOpen });
  },

  // 🔴 R935：诊断包说明（默认收起；点开列出 免费版/会员版 包里差异 —— 店主 2026-12-19 问）
  onTogglePackHelp() {
    this.setData({ packHelpOpen: !this.data.packHelpOpen });
  },

  // 🔴 R579 / #108：说明卡开合（与 profitCalcOpen 同款：默认收起，点开原地展开）
  onToggleCashExplain() {
    this.setData({ cashExplainOpen: !this.data.cashExplainOpen });
  },

  _sumByName(rows, kw) {
    let n = 0;
    for (const r of (rows || [])) if (r && String(r.name || '').indexOf(kw) >= 0) n += Number(r.amountFen) || 0;
    return n;
  },

  // ===== R302：外卖到手账（M1 已录数反算 · 零新增输入 · 零云函数改动）=====

  /**
   * 由 M1 **已录入**的明细反算「外卖到手账」。
   *
   * 🔴 为什么做它（R300 决策 §2「D 主」）：京东/美团的《商品销量》表拿不到、且**平台 App 上老板每天
   *   看的就是汇总级**（营业额 / 回款）。⇒ 把 M1 已录的外卖整体口径用起来，给他看得懂的粒度。
   *   **不新增输入、不新建页面**（否则与 M1 重复 ⇒ 第二套口径，本仓最贵的病）。
   *
   * 🔴 R896nzz 净额口径（推翻本函数初版的「到手 = 收入 − 佣金 − 配送费 + 补贴」算法）：
   *   M1 现在只让老板填**每平台「本月到手」一个数**（平台扣完佣金/配送费/活动补贴之后的净额）。
   *   ⇒ 到手 = 收入本身，**这里不再做任何二次扣减**，也不再去术语表里认佣金/配送费/补贴。
   *   若还照初版算：老板填的已是净额，页面再扣一遍佣金 ⇒ **同一笔费用扣两次**，到手额虚低。
   *   ⇒ 因此本函数**不再调用 `utils/takeaway.js::settleSummary`**（那个函数连同 reconcileRoles
   *     认名逻辑已随 R896nzz 一并退出对外暴露），金额口径就是「收入求和」这一句。
   *
   * 收入侧判据：**机器值** `category === 'takeaway'`（与 `subpkg/biz/month/input.js` 同一判据，
   *   页面零中文字面量，守 check_page_terms 判据③）。
   *
   * @param {Array} incItems getLedger 出参 `income_items`（含 sub_items）
   * @param {Array} expItems getLedger 出参 `expense_items`（净额口径下不参与，仅留签名兼容）
   * @returns {object} 给 wxml 的展示对象（`has:false` ⇒ 不渲染）
   */
  buildSettle(incItems, expItems) {
    const twRows = (incItems || []).filter((x) => x && x.category === 'takeaway');
    const incomeFen = twRows.reduce((s, x) => s + (Number(x.amount_fen) || 0), 0);
    // 🔴 R896nzz（三家实证收敛，非「三家定稿」：豆包/功夫上一轮在分开说 vs 统一说上对立）
    //   外卖收入 = 本月卖出订单、平台扣完费用后商家应得的净收入，不按银行到账。
    //   ⇒ 到手 = 收入本身，**不再二次扣减**。费用侧那 4 项已删，再算就是让老板自己扣两次。
    const st = {
      incomeFen,
      platformFeeFen: 0,
      subsidyFen: 0,
      netFen: incomeFen,
      // 净额口径下到手率恒为 100%，只留给诊断包消费，不再上屏（result.wxml 已撤该行）。
      netRatePct: incomeFen > 0 ? 100 : null,
      perOrderText: '',
      hasIncome: incomeFen > 0,
      hasOrderCount: false,
      platformFeeKnown: true,   // 净额口径 ⇒ 不存在「佣金未填」问题，不再提示补录
    };
    this._settleRaw = st;
    if (!st.hasIncome) return { has: false };
    const rate = st.netRatePct;
    return {
      has: true,
      income: api.fenToYuan(st.incomeFen, 2),
      // 佣金/配送费一项都没录 ⇒ **显示「未填」而不是 0.00**（0 会被读成"平台不扣费"，到手额因此偏高）
      // R896nzz：净额口径下不显示「平台扣费」（拿不到明细，显示 0 会误导）
      showPlatformFee: false,
      platformFeeText: '',
      showSplit: false,
      net: api.fenToYuan(st.netFen, 2),
      netRate: rate === null ? null : (rate < 0 ? '−' + Math.abs(rate) : String(rate)),
      perOrder: st.perOrderText,
      showPerOrder: !!st.perOrderText,
      showMissingFee: !st.platformFeeKnown,
    };
  },

  // ===== 🔴 R399（队列 #16）：异常核对清单（接线层 · 零阈值 · 零金额）=====

  /**
   * 编排取数并生成清单（由 load() 在主数据渲染完后调用，**不 await**）。
   *
   * 为什么取 N 个月：规则层要「本店自己的历史中位数」，少于 2 个有效历史月不出项。
   * 为什么逐月取、不新造批量接口：`getMonthList`（只回 month/is_archive）+ `getLedger`（逐月账本）
   *   都是既有能力；6 次调用是低频动作（每月看一次），先看真实耗时再决定要不要批量（R396 已登记）。
   * 为什么目标月直接喂 `curLedger`：它就是 load() 刚拿到的 getLedger 出参 —— 再取一次＝同一口径算两遍
   *   （本仓最贵的病：第二套口径）。
   * 为什么单月失败只跳过：历史少一个月 ⇒ 规则层按「有效历史月」自动重算；一个月份取失败不该把整卡弄没。
   */
  // 🔴 R661（M3 Phase 2b）：月底「算过的/卖出的 N 道菜里 M 道在亏」。
  //   数据源用 getDishReview（结果页本就在用同一函数取"这个月卖了什么"）⇒ **零新增云函数、零新增口径**。
  //   三项口径钉死（都有理由，不是随手取的）：
  //   ① 亏 = `isLossMaking`（负毛利）—— 与菜品卡列表页同一个单源；0% 保本、未定价都**不算亏**；
  //   ② 只数堂食（`dine_in`）—— 外卖菜品按平台口径对不上成本卡，混进来会让 N 变成"平台 SKU 数"；
  //   ③ N<3 不出句 —— 两道菜里一道亏就下结论，老板会反问"就两道也算？"，反而不可信。
  //   ⚠️ 截断（truncated）时也不出：宁可不说，也不能用半份数据给结论。
  async loadLossSummary() {
    try {
      const rng = ui.monthRange(this.data.month);
      const d = await api.call('getDishReview', { biz_date_from: rng.from, biz_date_to: rng.to });
      // 口径/边界（负毛利才算出、N<3 不出、截断不出）全在纯函数 `lossSummary.buildLossSummary` 里 ——
      // 页面只管取数与落 setData，**不在这里再写一次判断**（否则两处口径迟早分叉）。
      const truncated = dh.isTruncated(d);
      const r = lossSum.buildLossSummary(d.dine_in || [], truncated);
      this.setData({
        lossSummaryText: r.text, lossSummaryHasLoss: r.hasLoss,
        truncated: this.data.truncated || truncated,
      });
    } catch (e) {
      this.setData({ lossSummaryText: '', lossSummaryHasLoss: false });
    }
  },

  async loadChecklist(curLedger) {
    const empty = { has: false };
    if (!curLedger || !curLedger.account_id) { this.setData({ anom: empty }); return; }
    // 🔴 R928c：锁定态（真实利润未下发）⇒ 趋势与异常清单均不可算（它们的历史对比全基于真实利润）
    if (curLedger.feature_unlocked && curLedger.feature_unlocked.real_profit === false) {
      this.setData({ anom: empty, trend: [] });
      return;
    }
    // 换月时先清：否则上一月的清单会挂在新月份下面（张冠李戴比不显示更糟）
    this.setData({ anom: empty });
    try {
      const ml = await api.call('getMonthList', {});
      const target = curLedger.month || this.data.month || '';
      const lookback = Number(anomaly.THRESHOLDS.lookbackMonths) || 6;
      const need = Number(anomaly.THRESHOLDS.minHistoryMonths) || 2;
      // 只取**早于目标月**的已建档月，新在前，最多 lookback 个（餐饮季节性强，半年前不可比）
      const built = ((ml && ml.list) || [])
        .map((x) => (x && x.month) || '')
        .filter((m) => m.length === 7 && m < target)
        .sort((a, b) => (a < b ? 1 : -1))
        .slice(0, lookback);
      // 历史太短 ⇒ 连卡都不出（fail-closed：只有 1 个月不叫「历史」，出空卡会被读成"没问题"）
      if (built.length < need) { this.setData({ anom: empty, trend: [] }); return; }
      const snaps = [curLedger];
      for (const m of built) {
        try {
          const d = await api.call('getLedger', { month: m });
          this.setData({ truncated: this.data.truncated || dh.isTruncated(d) });
          if (d && d.account_id) snaps.push(d);
        } catch (e) { /* 单月失败跳过，不阻断 */ }
      }
      const cl = anomaly.buildChecklist({ month: target, months: snaps });
      this._anomRaw = cl;   // R464：诊断包要的是规则层原始出参（页面拿到的是翻译后的视图对象）
      this.setData({ anom: this.viewChecklist(cl), trend: this.buildTrend(snaps) });
    } catch (e) {
      this.setData({ anom: empty });   // 取数失败 ⇒ 静默不出卡（结果页自身仍完整）
    }
  },

  /**
   * 规则层出参 → 页面展示对象。**只翻译，不判断**：
   *   · 出不出卡、够不够历史、装哪些项、怎么排序 —— 全在 `utils/anomalyRules.js`；
   *   · 本函数只把 rule/direction/ratio_pct 换成术语文案，绝不自己算百分比、绝不加金额差。
   */

  /**
   * 🔴 R443：近 6 个月真钱利润 → 柱状数据（**纯展示换算，不参与任何计算**）。
   *   数据来源 = `loadChecklist` 已经拉回来的那批账本（当前月 + 最多 5 个历史月）⇒ **零额外云调用**。
   *   口径：一律取 `total_factor_real_profit_fen`（与结果页「真钱利润」同一字段，不另算）。
   *   边界：少于 2 个月 ⇒ 返回空（一个月不叫"走势"；出空图会被读成"没数据/坏了"）。
   */
  buildTrend(snaps) {
    // 🔴 R928c：任一月真实利润为 null（未付费白名单置空）⇒ 整张趋势卡不出（fail-closed），
    //   绝不用 0 补齐成「全 0 平线」（那是假数据）。
    const hasMissingProfit = (snaps || []).some((d) => d && d.account_id && d.month
      && ((d.result || {}).total_factor_real_profit_fen === null || (d.result || {}).total_factor_real_profit_fen === undefined));
    if (hasMissingProfit) return [];
    const rows = (snaps || [])
      .filter((d) => d && d.account_id && d.month)
      // 🔴 R510：利润在 `d.result` 里（getLedger 出参是 `{ ..., result:{ total_factor_real_profit_fen } }`，
      //   ok() 不摊平）—— 原实现读顶层 `d.total_factor_real_profit_fen` 恒 undefined ⇒ 每根柱子都算成 0
      //   ⇒ 趋势图恒为「全 0 平线」（且无任何守卫 ⇒ 静默）。同 R298Y「读到了 ≠ 送出去了」一族。
      .map((d) => ({ month: d.month, fen: Number((d.result || {}).total_factor_real_profit_fen) || 0 }))
      .sort((a, b) => (a.month < b.month ? -1 : 1))
      .slice(-6);
    if (rows.length < 2) return [];
    const maxAbs = rows.reduce((m, r) => Math.max(m, Math.abs(r.fen)), 0) || 1;
    const cur = this.data.month;
    return rows.map((r) => ({
      month: r.month,
      label: r.month.slice(5) + '月',
      isCur: r.month === cur,
      /* 🔴 R682：柱下标原用 `api.fenToYuan(r.fen, 0)`，6 位数裸排（`819958`）——
         真机实测 4 根柱的标签挤成一串，老板分不清是 8 万还是 82 万。
         改用 moneyFmt（**既有单源，不新造格式化**）：≥1 万自动转「82.0万」，
         标签从 6 字符压到 5 字符以内 ⇒ 不再挤，且自带量级。
         精度损失可接受：精确值在上方主数字区（¥51900.00）承担，柱状图只承担"量级对比"。
         ⚠️ 不足 1 万时按 moneyFmt 既有口径**不带千分位、不带单位**（与全站一致，不在此处破例）。 */
      text: moneyFmt.formatFen(r.fen, { yuanUnit: '', fallback: '—' }),
      h: Math.max(8, Math.round((Math.abs(r.fen) / maxAbs) * 120)),
      up: r.fen >= 0,
    }));
  },

  goMonthResult(e) {
    const m = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.month) || '';
    if (!m || m === this.data.month) return;   // 点当前月 = 原地，不重复入栈
    wx.navigateTo({ url: '/subpkg/biz/month/result?month=' + m });
  },

  /**
   * 🔴 R489：从「本数按期末库存 ¥X 倒轧」直接去核对那个数。
   * 为什么给这个入口：系统分不出"真盘点"和"随手填"（服务端不返回该事实），
   * 所以不判断、也不弹"可能填错了"，只把**老板自己填的数**摆在利润旁边；
   * 他要改，一步就到库存页 —— 比任何"异常提示"都准，且零误报。
   */
  goInventory() {
    const m = this.data.month;
    if (!m) return;
    wx.navigateTo({ url: '/subpkg/biz/month/inventory?month=' + m });
  },

  viewChecklist(cl) {
    const T = this.data.t;
    if (!cl || !cl.basis || cl.basis.insufficient) return { has: false };
    const items = (cl.items || []).map((it) => this.viewAnomItem(it, T));
    const shown = items.slice(0, ANOM_SHOW_MAX);
    return {
      has: true,
      version: cl.version || '',
      historyMonths: cl.basis.history_months || 0,
      basisText: String(T.anomBasis || '').replace('{n}', String(cl.basis.history_months || 0)),
      items: shown,
      more: items.length > ANOM_SHOW_MAX
        ? String(T.anomMore || '').replace('{n}', String(items.length - ANOM_SHOW_MAX))
        : '',
      // 「跟自己历史差不多」也要说一句：空白卡会被读成"没算完/坏了"，而不是"一切正常"
      emptyText: items.length ? '' : (T.anomEmpty || ''),
    };
  },

  // 单条：rule → 文案。百分比取整（老板不需要 133.3% 这种精度），**不带金额**（口径红线 PLAN_AI §3）。
  viewAnomItem(it, T) {
    const row = it || {};
    const p = String(Math.round(Math.abs(Number(row.ratio_pct) || 0)));
    let text = '';
    if (row.rule === 'r1_up') text = String(T.anomUp || '').replace('{a}', row.name || '').replace('{p}', p);
    else if (row.rule === 'r2_down') text = String(T.anomDown || '').replace('{a}', row.name || '').replace('{p}', p);
    else if (row.rule === 'r3_missing') text = String(T.anomMissing || '').replace('{a}', row.name || '');
    else if (row.rule === 'r4_new') text = String(T.anomNew || '').replace('{a}', row.name || '');
    else if (row.rule === 'r5_margin') {
      // 毛利率的幅度是**百分点**，不是相对百分比 —— 两个量纲绝不混用（规则层已分开，这里只取模板）
      const tpl = row.direction === 'up' ? T.anomMarginUp : T.anomMarginLow;
      text = String(tpl || '').replace('{p}', p);
    }
    return {
      key: row.key || '',
      text,
      // 高优先项只加「优先看」小标 + 警示色（排序已在规则层做过，页面不再排）
      tag: row.attention === 'high' ? (T.anomHighTag || '') : '',
      tone: row.attention === 'high' ? 'warn' : '',
      show: !!text,
    };
  },

  // ===== round115：行业指标对照 =====

  // 后端只回 { key, pct, lo, hi, level, redline, redlineHit }；中文名与评级文案在前端补（术语单源在前端）。
  // 🔴 pct === null 表示「这项没数据」⇒ has=false ⇒ 页面显示「本月没填」，**绝不显示 0%**
  //    （算成 0% 会得出「房租占比 0%，优秀」这种荒谬结论 —— round115 后端真有此 bug，已修并被 selftest 钉住）。
  // 🔴 R612（2026-11-06 李老师拍板）：`onCash` / `recalcRunway` 已**整体移除**。
  //   原因：旧口径 = 现金 ÷ 月固定支出（房租+人工+水电），答的是"假如一分钱不进账"的断粮测试；
  //   而老板要的是"照现在的亏法还能撑几个月"（分母应为月均净亏损）。两个口径能差数倍。
  //   该指标已迁入「深度诊断」，新口径实现在
  //   `cloudfunctions/common/diagnosisEngine.js::METRICS[cash]`（现金 ÷ 月均净亏损）。
  //   现金输入的唯一入口 = 诊断补录页的「账面能动现金」（云端 diag_facts，不再本地另存一份）。

  decorateInds(list) {
    const lvCost = TERMS.m2.indLevels, lvGain = TERMS.m2.indLevelsGain;
    const names = TERMS.m2.indNames, gainKey = TERMS.m2.indGainKey;
    const gmLevel = TERMS.m2.gmLevel || {};
    return (list || []).map((it) => {
      const has = it.pct !== null && it.pct !== undefined;
      // 🔴 R952（R951 终裁）：毛利率退出硬判定 —— 固定中性色 + 展示参考（≥55 优秀 / 50–55 可对照 / <50 偏低），不再出红黄告警
      if (it.key === gainKey) {
        const gv = Number(it.pct);
        const t = has ? (gv >= 55 ? gmLevel.high : (gv >= 50 ? gmLevel.mid : gmLevel.low)) : '';
        return { key: it.key, name: names[it.key] || it.key, pct: it.pct, lo: it.lo, hi: it.hi, level: 'neutral', has, lvText: t || '' };
      }
      return {
        key: it.key,
        name: names[it.key] || it.key,
        pct: it.pct,
        lo: it.lo,
        hi: it.hi,
        level: it.level,
        has,
        lvText: (it.key === gainKey ? lvGain : lvCost)[it.level] || '',
      };
    });
  },

  // 业态/城市 → picker 索引与显示文案；库里没存过则回落「中式正餐 × 二三线」
  //（与后端 bandOf 的兜底一致：`BANDS[bizKey] || BANDS.dining` + CITY_TIERS[1]）
  scopeView(scope) {
    const bs = TERMS.m2.bizTypes, cs = TERMS.m2.cityTiers;
    let bi = bs.findIndex((x) => x.key === (scope && scope.biz_type));
    let ci = cs.findIndex((x) => x.key === (scope && scope.city_tier));
    if (bi < 0) bi = 1;
    if (ci < 0) ci = 1;
    return { bizIdx: bi, cityIdx: ci, bizText: bs[bi].name, cityText: cs[ci].name };
  },

  onBiz(e) { this.saveScope({ biz_type: TERMS.m2.bizTypes[Number(e.detail.value)].key }); },
  onCity(e) { this.saveScope({ city_tier: TERMS.m2.cityTiers[Number(e.detail.value)].key }); },

  // 业态/城市是「你的店是什么」，一次设定长期有效 ⇒ 落库（shop 集合）；改完重拉，参考带跟着变
  async saveScope(patch) {
    try {
      await api.call('saveShopSetting', Object.assign({
        shop_id: (getApp().globalData && getApp().globalData.shop_id) || '',
      }, patch));
      await this.load();
    } catch (e) {
      api.toastError(e);
    }
  },

  // D1：把后端明细（snake_case 大类列表）转为下钻面板数据（大类 → 细项，金额仅格式化展示）
  // R689（M3 优化 B）：「这个月钱去哪了」—— 费用按分类聚合。
  //
  // 数据源 = getLedger 出参 `expense_items`，每项 `{ category, name, amount_fen, sub_items }`
  //   （结构由 `cloudfunctions/saveLedger/validate.js:35` 定，category 只有
  //    operation / labor / marketing / other 四类）。
  // label **复用** `TERMS.ledger.expense[].label` ⇒ 零新增中文（页面零中文字面量守得住）。
  //
  // 🔴 口径三条（都不是我随口定的）：
  //   ① 分母 = **费用合计**，不含食材成本 —— 食材成本根本不在 expense_items 里，
  //      见 `calcMonthlyProfit/service.js:22-27` 与 `utils/breakeven.js:72` 同一条说明。
  //      把它算进分母会让「房租占比」凭空变小。
  //   ② 金额为 0 的科目**不占一行**：否则一个没填的类会以「其他 0%」白占一行，
  //      看起来像"有一类花销为 0"，而实际是"一分钱都没录"。
  //   ③ 分母为 0 时 `pct` 回 **null**（前端显示「—」），**不回 0%** ——
  //      「0%」会被读成"这一类没花钱"，而真相是"整个月一分费用都没录"。
  buildExpStruct(expItems) {
    const groups = TERMS.ledger.expense || [];
    const labelOf = {};
    for (const g of groups) labelOf[g.category] = g.label;

    const map = {};
    let total = 0;
    for (const it of (expItems || [])) {
      const c = it.category || 'other';
      const amt = Number(it.amount_fen) || 0;
      if (!amt) continue;                       // 口径②
      map[c] = (map[c] || 0) + amt;
      total += amt;
    }

    const rows = Object.keys(map).map((c) => {
      const fen = map[c];
      const pct = total > 0 ? Math.round((fen / total) * 1000) / 10 : null;   // 一位小数
      return {
        category: c,
        label: labelOf[c] || c,
        amount: api.fenToYuan(fen, 2),
        pct: pct,                               // null ⇒ 前端「—」
        // 百分比在 js 里拼好：wxml 里不出现字符串拼接（守 check_page_terms 的页面字面量判据）
        pctText: pct == null ? '' : pct + '%',
        bar: pct == null ? 0 : Math.min(100, pct),
      };
    });
    // 金额降序 ⇒ 老板第一眼看到的就是花得最多的那一类
    return rows.sort((a, b) => (b.pct || 0) - (a.pct || 0));
  },

  buildDetail(items) {
    return (items || []).map((it) => {
      const subs = (it.sub_items || []).map((si) => ({
        name: si.sub_item || '',
        amount: si.amount_fen ? api.fenToYuan(si.amount_fen, 2) : '0.00',
      }));
      return {
        name: it.name || '',
        amount: it.amount_fen ? api.fenToYuan(it.amount_fen, 2) : '0.00',
        sub_items: subs,
      };
    });
  },

  // D1：切换下钻面板（income / expense）
  toggleDrill(e) {
    const kind = e.currentTarget.dataset.kind;   // 'income' | 'expense'
    const key = kind === 'income' ? 'showIncDrill' : 'showExpDrill';
    this.setData({ [key]: !this.data[key] });
  },

  // 订阅消息授权（双渠道①）；拒绝不影响常驻提示条（兜底），提示一次即可
  onAskSubscribe() {
    if (this.data.subscribeAsked) return;
    this.setData({ subscribeAsked: true });
    wx.requestSubscribeMessage({
      tmplIds: [], // 模板 ID 由后端配置下发；当前阶段未配置 → 直接回落兜底
      success: () => {
        // 授权成功：后续到期前 7 天由 payExpireNotify 定时推送
      },
      fail: () => {
        api.say(TERMS.pay.subscribeDenied);
      },
    });
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },
  goOrders() { wx.navigateTo({ url: '/subpkg/tools/pay/orders' }); },
  // 🔴 R443：去「单品毛利复盘」——把「毛利低」变成「是哪道菜」
  //   ⚠️ 目标页在 pages/ 下（非分包），路径与 app.json 一致；没建卡时那边有自己的空态。
  goDishReview() { wx.navigateTo({ url: '/pages/m3/dishreview/index' }); },
  // A20：诊断补录页（9 项客观值；店级时点属性，补一次长期有效）
  // 🔴 R612：深度诊断结论页（引擎唯一出口 getDiagnosis 的前端入口）
  goDiagnosis() { wx.navigateTo({ url: '/subpkg/biz/diag/result' }); },
  goInput() { wx.navigateTo({ url: '/subpkg/biz/month/input?month=' + this.data.month }); },

  // M1 报表导出：权限只读 expire_at（前端先查，后端 exportData 再兜底校验）；免费用户触发付费墙
  // 🔴 R464（PLAN_AI P0-①）：复制「AI 诊断包」。
  //   为什么不吃付费墙：它不给任何结论，只是把本月**已算好的数字 + 已判好的结论**整理成文本，
  //   让老板带去问外部 AI（零资质、零成本）；真报表走 onExport 的付费墙，两者不是一件事。
  //   为什么用剪贴板：不新增文件权限、不依赖 openDocument 的格式支持，粘到哪里都由老板决定。
  async onCopyPack() {
    try {
      if (!this.data.hasLedger) {
        wx.showModal({ title: this.data.t.aiPackBtn, content: this.data.t.aiPackEmpty, showCancel: false });
        return;
      }
      // 菜品事实**按需取**：失败 / 未开权限都不能挡住整包（包的主体是本月数字与判断）。
      //   拿不到就如实写进 unavailable，绝不用 0 或空排行冒充「本月没卖菜」。
      let dishes = this._dishes;
      let dishesReason = this._dishesReason || 'not_loaded_on_this_page';
      if (dishes === undefined) {
        wx.showLoading({ title: this.data.t.aiPackLoading, mask: true });
        try {
          const rng = ui.monthRange(this.data.month);
          const d = await api.call('getDishReview', { biz_date_from: rng.from, biz_date_to: rng.to });
          this.setData({ truncated: this.data.truncated || dh.isTruncated(d) });
          dishes = {
            range: d.range, dineIn: d.dine_in || [], totals: d.totals || null,
            coverageA: d.coverageA, coverageC: d.coverageC,
            unmatched: (d.unmatched || []).length, truncated: dh.isTruncated(d),
          };
        } catch (e) {
          dishes = null;
          dishesReason = 'fetch_failed_or_locked';   // 未开权限 / 取数失败：如实说，不编
        }
        this._dishes = dishes;
        this._dishesReason = dishes ? '' : dishesReason;
        wx.hideLoading();
      }
      const p = pack.buildDiagnosisPack({
        month: this.data.month,
        hasLedger: true,
        shop: { bizText: this.data.bizText, cityText: this.data.cityText },
        ledger: this._res || {},
        breakeven: this._beRaw || {},
        anomalies: this._anomRaw || {},
        dishes: dishes,
        dishesReason: dishes ? '' : dishesReason,
        // 外卖：就是本页那张「外卖到手账」的原始出参（同一函数），不另算一遍。
        // 团购**不传**：按红线不进 M1，传了也会被装配层忽略（见 utils/grouponDerive.js 红线②）。
        channels: { takeaway: this._settleRaw || null },
      });
      // 🔴 R646（会审 R638）：复制成功后带上**包号**，并埋点。
      //   包号的价值：老板回头能指认"我发给 AI 的是哪一份"；我们也能据此对账。
      const packText = pack.packToText(p);
      wx.setClipboardData({
        data: packText,
        success: () => {
          require('../../../utils/track.js').track('ai_pack_copy', { pack_id: p.pack_id || '' });
          wx.showModal({
            title: this.data.t.aiPackBtn,
            content: this.data.t.aiPackCopied.replace('{id}', p.pack_id || '—'),
            showCancel: false,
          });
        },
        fail: () => wx.showModal({ title: this.data.t.aiPackBtn, content: this.data.t.aiPackFail, showCancel: false }),
      });
    } catch (e) {
      wx.hideLoading();
      api.toastError(e);
    }
  },

  async onExport() {
    // 2026-09-20 加固：此前整段无 try/catch —— 一旦取权益/弹窗任一步抛异常，点击就是「毫无反应」，
    // 用户无从判断是没权限还是坏了。现统一兜底：任何异常都 toast 出来（可证伪，不静默）。
    try {
      const ent = await require('../../../utils/entitlement.js').fetchEntitlement().catch(() => null);
      if (!ent || !ent.is_active) {
        require('../../../utils/paywall.js').openPaywall('export', {
          shopId: (getApp().globalData && getApp().globalData.shop_id) || '',
        });
        return;
      }
      await this.doExport();
    } catch (e) {
      require('../../../utils/api.js').toastError(e);
    }
  },

  async doExport() {
    wx.showLoading({ title: this.data.t.exportIng, mask: true });   // 进度提示：生成中不阻塞
    try {
      const d = await require('../../../utils/api.js').call('exportData', {
        scope: 'm1_report',
        // R265：'excel'(=CSV) 在微信里打不开（openDocument 不认 csv）⇒ 改要真 xlsx
        format: 'xlsx',
        month: this.data.month,
        client_request_id: 'ex_' + Date.now(),
      });
      wx.hideLoading();
      exportFile.deliver(d);   // 落盘 + 打开；打不开时给「转发到微信」兜底（提示/成功态由单源负责）
    } catch (e) {
      wx.hideLoading();
      require('../../../utils/api.js').toastError(e);
    }
  },

  /**
   * 🔴 R395（队列 #11）：分享卡片 —— 标题带**本店已算出的结论**，不是只有小程序名。
   *
   * 为什么必须自定义：不写 `onShareAppMessage` 时微信一律用小程序名当标题
   *   ⇒ 对方收到的卡片只说「店算」，看不出这工具能替老板算清什么（PLAN_AI §2 的落点）。
   * 为什么只读 `shareFacts`：见 load() 里的取数注释 —— 展示串带格式，反解必然引入误差。
   * 为什么把这个能力放在这里：本页是 M1 的唯一结论页，也是老板最可能「截个图发出去」的地方。
   */
  onShareAppMessage() {
    const f = this.data.shareFacts || {};
    // `hasLedger` 不复制进 shareFacts —— 直接读本页 `data.hasLedger`（R298 单源判据，全页只此一处表达式）
    return shareCard.m1Share({
      hasLedger: this.data.hasLedger === true,
      month: f.month,
      breakEvenFen: f.breakEvenFen,
      profitFen: f.profitFen,
    });
  },
  // 🔴 R932：内联锁定卡「解锁这 3 项」→ 唯一「会员权益」页（权益清单 + 套餐 + 在线收银台）
  goPricing() { wx.navigateTo({ url: '/pages/plans/index' }); },
});
