// subpkg/biz/diag/result.js —— R612（2026-11-06）· 深度诊断 · **结论页**
//
// 角色：`cloudfunctions/getDiagnosis` 的唯一前端出口。
//   引擎（11 项加权 + 红线一票否决）此前全仓零调用；本页把结论真正摆到老板面前。
//
// ============ 三条对外口径（豆包会诊结论，改代码时勿破） ============
// 🔴 1. **不叫「红线」**。对外一律「风险信号」，且**一次只显示最严重的一条**。
//      理由：直接抛「命中 5 条红线」会让个体老板觉得被咒店倒，直接弃用。
// 🔴 2. **用事实句，不用判决句**。引擎给的是「现金枯竭」，页面必须译成
//      「账上的钱撑不到下个月的开支」。翻译表在 TERMS.diagResult.sigR1~R7，页面不写中文。
// 🔴 3. **先给结论，再引导补录**。一进页面就有结论（有多少数据算多少），
//      缺项只作为「补这一两项会更准」的单点提示，绝不做成"填完 9 项才出结果"的问卷。
//
// ============ 数据来源 ============
// 全部来自 getDiagnosis 的返回：diagnosis（等级/分数/覆盖/信号/11 项/缺项）
//   + derived（连亏月数、月均净亏损、用了几月账）+ basis（近三月利润明细）。
//   ⚠️ 云函数**不回传 input**（里面含账面现金等敏感数）⇒ 本页不自己算钱，
//       "还能撑几个月"直接用引擎 metrics[cash].note（那边是唯一口径）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');

const T = TERMS.diagResult;

// 等级 / 结论 / 风险信号 的**对外译法**（页面零中文，全部来自 terms 单源）
const LV = {
  good: T.lvGood, watch: T.lvWatch, warn: T.lvWarn,
  critical: T.lvCritical, insufficient: T.lvInsufficient,
};
const CONCL = {
  good: T.conclGood, watch: T.conclWatch, warn: T.conclWarn,
  critical: T.conclCritical, insufficient: T.conclInsufficient,
};
// 红线信号的**事实化**表述。键与引擎 REDLINES 的 code 一一对应（R1~R7；R7 储值为 R774 新增）。
const SIG = {
  R1: T.sigR1, R2: T.sigR2, R3: T.sigR3,
  R4: T.sigR4, R5: T.sigR5, R6: T.sigR6, R7: T.sigR7,
};
// 缺项一次只指 1~2 项（豆包：一次抛一堆 = 问卷，老板直接放弃）
const MISS_SHOW_MAX = 2;

// 分 → 元展示（≥1 元取整；<1 元保留两位，避免"月均净亏 0 元"这种假精度）
function yuanText(fen) {
  const n = Number(fen);
  if (!Number.isFinite(n)) return '';
  const y = n / 100;
  return Math.abs(y) >= 1 ? String(Math.round(y)) : y.toFixed(2);
}

Page({
  data: {
    loading: true,
    errText: '',
    locked: false,   // 🔴 R927g：完整报告需开通（FEATURE_LOCKED）时为 true，展示收费说明入口
    // 🔴 R928a：两层报告 —— brief=true 只渲染免费简诊（等级/分数/覆盖/1 条信号 + 锁定卡），
    //   完整报告（11 项拆解/全部信号/短板/行动/依据）只在 tier==='full' 时渲染。
    brief: false,
    creditsLeft: 0,
    creditHint: '',
    archived: false,   // 🔴 R928g：存档回看的完整报告（永久可看，非本次新生成）

    t: {
      title: T.title,
      loading: T.loading,
      errLoad: T.errLoad,
      errLockedCta: T.errLockedCta,
      retry: T.retry,
      briefTag: T.briefTag,
      archivedHint: T.archivedHint,
      lockTitle: T.lockTitle,
      lockBody: T.lockBody,
      lockPrice: T.lockPrice,
      lockCta: T.lockCta,
      lockPricing: T.lockPricing,
      signalTitle: T.signalTitle,
      signalNone: T.signalNone,
      focusTitle: T.focusTitle,
      indTitle: T.indTitle,
      // R789：前 3 件 + 折叠开关（wxml 三角色要用到这几个键）
      topTitle: T.topTitle,
      expand: T.expand,
      collapse: T.collapse,
      planWhy: T.planWhy,
      planWhyBasisPre: T.planWhyBasisPre,
      basisToggle: T.basisToggle,
      indHint: T.indHint,
      missTitle: T.missTitle,
      missHint: T.missHint,
      missGo: T.missGo,
      basisTitle: T.basisTitle,
      asOfPre: T.asOfPre,
      basisMonthsTitle: T.basisMonthsTitle,
      memberRatioNa: T.memberRatioNa,
      moreMonthsHint: T.moreMonthsHint,
      moreMonthsGo: T.moreMonthsGo,
      elapsedPre: T.elapsedPre,
      elapsedSuf: T.elapsedSuf,
      // R615 处方层：固定文案（动作句本身由云端规则表下发，页面不拼中文）
      actTitle: T.actTitle,
      actHint: T.actHint,
      actInsufficient: T.actInsufficient,
      actEmpty: T.actEmpty,
      actBoundaryPre: T.actBoundaryPre,
      actSourcePre: T.actSourcePre,
      actSourceSuf: T.actSourceSuf,
      actLevelNow: T.actLevelNow,
      actLevelTry: T.actLevelTry,
      actLevelLater: T.actLevelLater,
      disclaimer: T.disclaimer,
      // 售后直达：诊断结果若与老板实际观感不符，可当场联系客服/反馈（值取自 exp 单源，页面零中文字面量）
      // 键名统一 serviceEntry（与订单页/「我的」页一致，便于守卫按同一把尺校验）
      serviceEntry: TERMS.exp.serviceEntry,
      feedback: TERMS.exp.feedback,
    },
    levelClass: 'na',
    levelLabel: '',
    scoreText: '',
    covText: '',
    concl: '',
    signal: null,
    focusIsSignal: true,
    signalMore: 0,
    signalMoreText: '',
    inds: [],
    // 🔴 R789：前 3 件常显 + 其余折叠（解释不删，只改"什么时候显示"）
    topInds: [],
    topTitleText: '',
    restInds: [],
    restText: '',
    restOpen: false,
    planWhyOpen: false,
    planWhyHas: false,
    basisOpen: false,
    miss: [],
    missMoreText: '',
    missAutoHint: '',
    basisLines: [],
    asOfText: '',
    basisMonths: [],
    memberLine: '',
    moreMonthsText: '',
    devNote: '',
    // R615 处方层（data 顶层键必须声明，否则 wxml 顶层绑定静默空白 —— 第 238 套件守的就是这个）
    planTierText: '',
    planActions: [],
    planInsufficient: '',
    planRedlineNote: '',
    watchFocus: '',
    planPrecheck: '',
    planEmpty: '',
  },

  // 🔴 R614 补丁（2026-11-06 真机反馈）：原先只有 onLoad 拉数 ⇒ 从补录页 `navigateBack` 回来时，
  //   诊断页还是**同一个页面实例**，onLoad 不再触发、onShow 又没人接 ⇒ 结论永远停在进去之前那份，
  //   老板看到的就是「补录完保存了，数字一点没变」（其实是没重新读）。
  //   改为 onShow 拉数：首次进入 onLoad→onShow 只 load 一次（不会重复请求），
  //   从补录页回来 onShow 再触发一次 ⇒ 自动重算。
  onLoad() {
    ui.setTitle(T.title);
  },

  onShow() { this.load(); },

  onRetry() { this.load(); },

  // 下拉也能重算 —— 双保险，不让老板以为必须退出去重进
  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },

  // 🔴 R927g：锁定态 → 收费说明页（先看明白规则再决定）
  goPricing() { wx.navigateTo({ url: '/pages/plans/index' }); },

  // 🔴 R928a：锁定卡主按钮 ——
  //   · 有单次额度（creditsLeft>0）：点这里才真正「生成完整报告」并消费 1 次额度（服务端 wantFull 才扣）；
  //   · 没额度：进套餐页（19.9 单次 / 25.9 月卡，唯一价格源在服务端 subscription_plan）。
  onGenerateFull() {
    if (this.data.brief && this.data.creditsLeft > 0) { this.load({ full: true }); return; }
    this.goPlans();
  },

  goPlans() { wx.navigateTo({ url: '/pages/plans/index' }); },

  goInput() {
    wx.navigateTo({ url: '/subpkg/biz/diag/input' });
  },

  // 账本不足时跳去补历史账。月度核算页**不是** tabBar 页（tabBar = pages/index/index），
  // 所以用 navigateTo；哪天把它挪进 tabBar，check_tabbar 守卫会要求改成 wx.switchTab。
  goMonthList() {
    wx.navigateTo({ url: '/subpkg/biz/month/index' });
  },

  async load(opts) {
    const wantFull = !!(opts && opts.full);
    this.setData({ loading: true, errText: '', locked: false });
    try {
      const shopId = (getApp().globalData && getApp().globalData.shop_id) || '';
      if (!shopId) await api.ensureShop();
      // 🔴 R928a：full:true 只在用户点「生成完整报告」时传（服务端才允许消费单次额度）
      const d = await api.call('getDiagnosis', wantFull ? { full: true } : {});
      this.buildView(d || {});
      // 仅开发/预览版显示服务端耗时 —— 用来判断 3 秒超时够不够（正式版对老板无意义）
      let devNote = '';
      try {
        const ev = (wx.getAccountInfoSync && wx.getAccountInfoSync().miniProgram.envVersion) || 'release';
        if (ev !== 'release' && d && d.elapsedMs) {
          devNote = T.elapsedPre + d.elapsedMs + T.elapsedSuf;
        }
      } catch (ignore) { /* 取不到环境版本就不显示，不影响主流程 */ }
      this.setData({ loading: false, devNote });
    } catch (e) {
      // 失败必须说出来，不许停在转圈（老板会以为卡死）
      // 🔴 R927g：完整诊断需开通（未付费/额度用完）⇒ locked=true，给「看收费说明」入口（不弹付费墙、不下单）
      const isLocked = !!(e && e.code === 'FEATURE_LOCKED');
      this.setData({ loading: false, locked: isLocked, errText: (e && e.msg) || T.errLoad });
    }
  },

  // 纯函数式装配：入参 = 云函数返回，出参 = 纯展示态。
  //   单独成方法是为了能被页面桩直接调，不必走 onLoad 的云调用。
  buildView(d) {
    const dg = (d && d.diagnosis) || {};
    const dv = (d && d.derived) || {};
    // 🔴 R928a：tier==='brief' ⇒ 服务端只下发了简诊白名单字段（无 anchors/plan/basis/display，
    //   metrics 只有标题与 hasData）。缺失即缺省为空，不猜、不补算。
    const brief = !!(d && d.tier === 'brief');
    const creditsLeft = brief ? Math.max(0, Number(d && d.creditsLeft) || 0) : 0;
    const level = dg.level || 'insufficient';
    const rawMetrics = dg.metrics || [];

    // ---- 11 项拆解：有数据的排前面（按"丢分×权重"降序 = 最该动的在最上）----
    //   简诊层不给分数/结论/判定依据 ⇒ 不装配拆解列表（完整报告才有）。
    const inds = brief ? [] : rawMetrics.map((m) => {
      const has = !!m.hasData;
      const lost = has ? Math.round((100 - m.score) * m.weight / 100 * 10) / 10 : 0;
      const sc = has ? m.score : 0;
      return {
        key: m.key,
        label: m.label,
        weight: m.weight,
        kind: m.kind || 'manual',
        hasData: has,
        _lost: lost,
        scoreText: has ? String(Math.round(sc)) : T.indNoData,
        barW: has ? Math.max(0, Math.min(100, Math.round(sc))) : 0,
        lostText: has ? (T.indLostPre + lost + T.indLostSuf) : '',
        note: m.note || '',
        // 🔴 R789b：「为什么这么判」要回答的是**判定口径**（参考线/阈值），不是业态适用边界。
        //   云端 metrics 早就带 basis（如「本业态警戒 25.0%（含城市系数 1）」），前端此前一直没用。
        basis: m.basis || '',
        cls: !has ? 'na' : (sc >= 80 ? 'good' : (sc >= 60 ? 'watch' : 'warn')),
      };
    });
    inds.sort((a, b) => {
      if (a.hasData !== b.hasData) return a.hasData ? -1 : 1;
      return b._lost - a._lost;
    });

    // ---- R789：只把「最该动的 3 件」摆在明面上，其余折进一行 ----
    //   为什么是 3：老板一屏能同时比较的上限就 3 条；11 条平铺时他只会滑过去、一条都不动。
    //   ⚠️ 不删任何一项：其余项仍在 restInds 里，展开就能看，判据与文字一字未改。
    const withData = inds.filter((x) => x.hasData);
    const topInds = withData.slice(0, 3).map((x) => Object.assign({}, x, {
      stateText: x.cls === 'good' ? T.stGood : (x.cls === 'watch' ? T.stWatch : T.stWarn),
    }));
    const restInds = inds.slice(withData.slice(0, 3).length);
    const restBad = restInds.filter((x) => x.hasData && x.cls !== 'good').length;
    // R790c：标题件数按实际显示（写死「3 件」而只有 1 项 = 自相矛盾）
    const topTitleText = T.topTitle.replace('{n}', String(topInds.length));
    const restText = restInds.length === 0 ? '' : (restBad > 0
      ? T.restSome.replace('{n}', String(restInds.length)).replace('{m}', String(restBad))
      : T.restAllGood.replace('{n}', String(restInds.length)));

    // ---- 最该看的一条：先看有没有命中，再看短板 ----
    //   为什么无命中时要拿短板充位：否则会出现「预警 77 分」+「没有触发风险信号」
    //   这种自相矛盾的组合，老板只会觉得这工具在敷衍。
    const hits = dg.redlineHit || [];
    const anchors = dg.anchors || [];
    let signal = null;
    let focusIsSignal = true;
    if (hits.length) {
      // REDLINES 定义顺序 R1→R6，R1（现金）最急，天然排最前 ⇒ 取第一条即可
      signal = {
        code: hits[0].code,
        text: SIG[hits[0].code] || hits[0].label || '',
        evidence: hits[0].evidence || '',
      };
    } else if (anchors.length) {
      // 短板充位时把 note 拼进正文：只说「盈利能力」太空，带上「净利率 -6.7%」才有信息量。
      signal = {
        code: anchors[0].key,
        text: (anchors[0].label || '') + (anchors[0].note ? (T.focusJoin + anchors[0].note) : ''),
        evidence: '',
      };
      focusIsSignal = false;
    }
    const signalMore = Math.max(0, hits.length - 1);

    // ---- 缺项：**只列手填项**（补录页真能补的），自动算的另说 ----
    //   🔴 这是本次最容易做错的一处：引擎的 missing 把「盈利/连亏/毛利/人工/房租」也算缺，
    //      但那几项补录页里根本没有输入框 —— 列出来再给一个"去补录"按钮，
    //      等于把老板骗到一个填不了的空页面。所以按 kind 分流。
    const missSrc = rawMetrics
      .filter((m) => !m.hasData && (m.kind || 'manual') === 'manual')
      .sort((a, b) => (b.weight || 0) - (a.weight || 0));
    const missAutoCount = rawMetrics.filter((m) => !m.hasData && m.kind === 'auto').length;
    const miss = missSrc.slice(0, MISS_SHOW_MAX).map((x) => ({
      key: x.key,
      label: x.label,
      weightText: T.missWeightPre + (x.weight || 0),
    }));
    const missMoreText = missSrc.length > MISS_SHOW_MAX
      ? (T.missMorePre + (missSrc.length - MISS_SHOW_MAX) + T.missMoreSuf)
      : '';

    // ---- 依据：这个结论是按什么算的 ----
    //   🔴 R928a：连亏月数/月均净亏/近三月利润明细属「趋势证据」⇒ 只在完整报告下发与渲染。
    let basisLines = [];
    let basisMonths = [];
    if (!brief) {
      if (dv.monthsUsed) basisLines.push(T.basisMonthsPre + dv.monthsUsed + T.basisMonthsSuf);
      if (dv.lossMonths >= 1) basisLines.push(T.basisLossPre + dv.lossMonths + T.basisLossSuf);
      if (dv.avgMonthlyNetLossFen > 0) {
        basisLines.push(T.basisBurnPre + yuanText(dv.avgMonthlyNetLossFen) + T.basisBurnSuf);
      }
      // 近三月利润明细：结论要能被自己核对（老板看到"连续亏损 3 个月"最想知道的
      // 就是"哪三个月、各亏多少"）。数据来自 getDiagnosis 的 basis.months，页面不重算。
      const bm = (d && d.basis && d.basis.months) || [];
      basisMonths = bm.map((x) => {
        const p = Number(x.profitFen);
        const neg = Number.isFinite(p) && p < 0;
        return {
          month: x.month || '',
          // 符号放在货币符之后（¥-20000），与全站 `{{t.cur}}{{金额}}` 的写法一致
          profitText: Number.isFinite(p) ? (T.cur + (neg ? '-' : '') + yuanText(Math.abs(p))) : T.indNoData,
          neg,
        };
      });
      const cashM = rawMetrics.find((m) => m.key === 'cash');
      basisLines.push((cashM && cashM.hasData && cashM.note) ? cashM.note : T.basisNoCash);
      if (dv.lossTruncated) basisLines.push(T.basisTrunc);
    }

    // 🔴 R614 补丁：账本不足（少于 3 个月）时，给「能补、去哪补」的明确出路。
    //   李老师原问：「只经营一个月没有 4 个月账怎么办？以前有账没录进系统怎么填？这个一定需要吗？」
    //   核实结论：月度核算页月份选择器 = recentMonths(24) ∪ 已有账月 ⇒ **最近 24 个月都能补**；
    //   不是必须，但不补趋势与连亏就只能判「数据不足」。以前页面只写「数据不足」不说怎么补，老板就卡死。
    //   只在「有账但不够」时提示；一本账都没有（monthsUsed = 0）交给 missAutoHint，避免两句重复。
    const usedN = Number(dv.monthsUsed) || 0;
    const moreMonthsText = (usedN > 0 && usedN < 3) ? (T.moreMonthsPre + usedN + T.moreMonthsSuf) : '';

    // ---- 会员销售占比（R614：展示用，不进评分）----
    //   老板在补录页填了这个数，就必须在这里看到 —— 填了看不见 = 白填。
    //   判级由云函数给（阈值单源 indicatorRef.memberRatioOf：<20 偏低 / <40 一般 / ≥40 不错）。
    const disp = (d && d.display) || {};
    let memberLine = brief ? '' : T.memberRatioNa;
    if (disp.memberRatioPct !== null && disp.memberRatioPct !== undefined) {
      const lv = disp.memberRatioLevel;
      const lvText = lv === 'warn' ? T.memberRatioLvWarn
        : (lv === 'good' ? T.memberRatioLvGood : T.memberRatioLvOk);
      memberLine = T.memberRatioPre + disp.memberRatioPct + '%（' + lvText + '）';
    }

    // ---- R615 处方层：下一步怎么做 ----
    //   动作句由云端预设规则表下发（带老板自己的数），本页**只做展示**：
    //   不拼中文、不算数、不生成新判断。数据不足/无短板时给明确出路，不给空卡片。
    const planRaw = (d && d.plan) || {};
    const LV_AC = { now: T.actLevelNow, try: T.actLevelTry, later: T.actLevelLater };
    // 🔴 R789b：真机反馈「点开『为什么这么判』看不到文字」——
    //   根因是这里只带了 boundary（业态不适用说明）与 ruleId，而**老板问的"为什么"是判定口径**。
    //   现在把对应指标的 note+basis 也带进来（云端早已返回，前端一直没接），并算出"到底有没有东西可展开"，
    //   没东西就不显示这个开关（点开是空的最伤人）。
    const metricByKey = new Map(inds.map((x) => [x.key, x]));
    const planActions = (planRaw.actions || []).map((a) => {
      const mb = metricByKey.get(a.key) || null;
      const whyLines = [];
      if (mb && mb.basis) whyLines.push(T.planWhyBasisPre + mb.basis);
      if (a.boundary) whyLines.push(T.actBoundaryPre + a.boundary);
      if (a.ruleId) whyLines.push(T.actSourcePre + a.ruleId + T.actSourceSuf);
      return {
        key: a.key || '',
        label: a.label || '',
        text: a.text || '',
        whyText: whyLines.join('\n'),
        whyLines,
        boundary: a.boundary ? (T.actBoundaryPre + a.boundary) : '',
        source: a.ruleId ? (T.actSourcePre + a.ruleId + T.actSourceSuf) : '',
        levelText: LV_AC[a.level] || '',
        levelClass: a.level || 'try',
      };
    });
    const planWhyHas = planActions.some((a) => a.whyLines && a.whyLines.length > 0);
    // 🔴 R772：数据不足分两种说法 —— 缺「记账自动项」和缺「要去找的项」，
    //   老板该做的事完全不同（一个要等一两个月，一个今天就能补）。
    //   判据用引擎已分类好的 kind：auto = 记账自动，manual = 手填/去查。
    const planInsufficient = (brief || level !== 'insufficient')
      ? ''
      : ((missAutoCount > 0 && !(dv.monthsUsed > 0))
        ? T.actInsufficientAuto
        : (miss.length > 0 ? T.actInsufficientManual : T.actInsufficient));

    // 🔴 R778：数据不足时把「红线判过没有」说清楚 —— 引擎注释早承诺"前端按 redlineUnjudged 分两种说法"，
    //   但一直没实现：老板只看到「账还不够」，白来一趟。这里补上，且**未判定绝不说成没问题**。
    //   两种说法是并列信息（缺什么数据 + 硬指标状态），不是互斥分支。
    const unjudgedN = (dg.redlineUnjudged || []).length;
    const planRedlineNote = (brief || level !== 'insufficient')
      ? ''
      : (unjudgedN === 0
        ? T.redlineAllClear
        : T.redlineSomeUnknown.replace('{n}', String(unjudgedN)));

    // 🔴 R772：需关注档要指出「当前最该盯哪一项」——按"最容易改"挑，**不按"丢分最多"挑**。
    //   为什么：丢分多 ≠ 能改（净利率丢 15 分，但它是综合结果，老板不知道从哪下手）；
    //   老板能自己动手、30–60 天见得到变化的，才值得先指出来。
    //   district（商圈）老板改不了 ⇒ 永久排除。难度值为会诊交叉后的经验值，非精确量化。
    const FIX_DIFF = {
      grossMargin: 2, labor: 3, rent: 4, lease: 4,
      rating: 5, cash: 5, debt: 5, traffic: 6, loss: 6, profit: 7, district: 99,
    };
    let watchFocus = '';
    if (level === 'watch' && anchors.length) {
      const cand = anchors
        .filter((a) => FIX_DIFF[a.key] !== 99)
        .sort((x, y) => (FIX_DIFF[x.key] || 9) - (FIX_DIFF[y.key] || 9));
      if (cand.length) {
        const hit = cand[0];
        const idx = planActions.findIndex((p) => p.key === hit.key);
        watchFocus = (idx >= 0)
          ? (T.watchFocusPre + hit.label + T.watchFocusMid + (idx + 1) + T.watchFocusSuf)
          : (T.watchFocusPre + hit.label + T.watchFocusEnd);
      }
    }
    const planEmpty = (!brief && !planInsufficient && planActions.length === 0) ? T.actEmpty : '';
    // 🔴 R766：数据不足时，**已经算出来**的危险信号要说出来（只报数、不给处方）。
    //   云函数已在 plan.precheck 里给了 { key:'cash', months }（<3 个月才给）；
    //   本页只做字符串拼装，不判断危险、不算数。
    const pc = planRaw.precheck;
    const planPrecheck = (!brief && pc && pc.key === 'cash' && pc.months !== null && pc.months !== undefined)
      ? (T.planPrecheckCashPre + pc.months + T.planPrecheckCashSuf)
      : '';

    // ---- 分数：数据不足时**不给分** ----
    //   覆盖率不到 70% 的"100 分"是归一化出来的幻觉（只剩口碑/租约在算），
    //   摆在"数据不足"旁边就是自相矛盾，直接不说分。
    const hasScore = (level !== 'insufficient') && dg.score !== null && dg.score !== undefined;

    this.setData({
      brief,
      archived: !!(d && d.archived === true),
      creditsLeft,
      creditHint: (brief && creditsLeft > 0) ? T.lockCreditHint.replace('{n}', String(creditsLeft)) : '',
      levelClass: level,
      levelLabel: LV[level] || LV.insufficient,
      scoreText: hasScore ? (T.scorePre + dg.score + T.scoreSuf) : T.scoreNa,
      covText: dg.coverage === null || dg.coverage === undefined
        ? ''
        : (T.covPre + dg.coverage + T.covSuf),
      concl: CONCL[level] || CONCL.insufficient,
      signal,
      focusIsSignal,
      signalMore,
      signalMoreText: signalMore > 0 ? (T.signalMorePre + signalMore + T.signalMoreSuf) : '',
      inds,
      topInds,
      topTitleText,
      restInds,
      restText,
      restOpen: false,   // 每次重算都收回折叠态（避免上次的展开状态让首屏又变长）
      planWhyOpen: false,
      basisOpen: false,
      miss,
      missMoreText,
      // 🔴 只在**一本账都没有**时提示"先记一个月账"。
      //   有账本但某一自动项缺（如某月没填库存导致毛利率算不出）不是"没记账"，
      //   拿这句话去说会冤枉老板（他明明记了），所以按 monthsUsed 判，不按 missAutoCount。
      missAutoHint: (missAutoCount > 0 && !(dv.monthsUsed > 0)) ? T.missAutoHint : '',
      basisLines,
      asOfText: dv.month ? (T.asOfPre + dv.month) : '',
      basisMonths,
      memberLine,
      moreMonthsText,
      planTierText: planRaw.tierText || '',
      planActions,
      planWhyHas,
      planInsufficient,
      planRedlineNote,
      watchFocus,
      planPrecheck,
      planEmpty,
    });
  },

  // R789：三个折叠开关（其余项 / 处方依据 / 判定依据）。
  //   刻意用 setData 布尔而非 view 的 wx:if 内联表达式 —— 状态要能被"重新算一次"复位（见 setData 处）。
  toggleRest() { this.setData({ restOpen: !this.data.restOpen }); },
  togglePlanWhy() { this.setData({ planWhyOpen: !this.data.planWhyOpen }); },
  toggleBasis() { this.setData({ basisOpen: !this.data.basisOpen }); },

  // 售后兜底：结果与老板观感不符时当场反馈；客服入口见 wxml（open-type=contact）
  // R977：接上真实反馈 —— 原实现调 `wx.openFeedback`（微信小程序**没有**这个 API）⇒ 永远走兜底
  //   toast，按钮等于点不动。改为与「我的」页同一落库通道：弹窗输入 → submitFeedback（page='diag' 留痕）。
  onFeedback() {
    const E = TERMS.exp;
    wx.showModal({
      title: E.feedbackTitle,
      editable: true,
      placeholderText: E.feedbackPlaceholder,
      cancelText: TERMS.buttons.cancel,
      confirmText: TERMS.buttons.submit,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (!r.confirm) return;
        const content = String(r.content || '').trim();
        if (content.length < 2) { wx.showToast({ title: E.feedbackPlaceholder, icon: 'none' }); return; }
        api.call('submitFeedback', { content, page: 'diag', at: Date.now() }).then(() => {
          wx.showToast({ title: E.feedbackDone, icon: 'none' });
        }).catch((err) => api.toastError(err));
      },
    });
  },
});
