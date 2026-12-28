// pages/index/index.js —— 批次 4 · 模块入口首页
// 首次进入拉 getShopContext（店铺 + 服务端权威开关），写入 app.globalData 后供全站请求携带 shop_id。
const api = require('../../utils/api.js');
const ui = require('../../utils/ui.js');
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const app = getApp();
const shopGuard = require('../../utils/shopGuard.js');
// R493：免费档锁在付费墙后 ⇒ 首页也要读权益，免费显示参考口径、付费才显示会计利润
const entitle = require('../../utils/entitlement.js');
// R488：利润标签单一来源（名随数走）—— 首页/月首页/结果页三处共用，禁止各自再写一份判断
const profitLabel = require('../../utils/profitLabel.js');
// 🔴 R299：出参 `truncated` 的可见降级（单源）—— 摊销台账取全触护栏时利润数可能不全
const dh = require('../../utils/dataHealth.js');

Page({
  data: {
    t: {
      // R808：首页只留三个圆（能做什么 / 怎么用 / 设置）
      quickShow: TERMS.card.quickShow,
      quickHelp: TERMS.card.quickHelp,
      quickSet: TERMS.card.quickSet,
      m1: TERMS.modules.m1.display,
      m1Sub: TERMS.modules.m1.subtitle,
      m2: TERMS.modules.m2.display,
      m2Sub: TERMS.modules.m2.subtitle,
      m3: TERMS.modules.m3.display,
      m3Sub: TERMS.modules.m3.subtitle,
      addShop: TERMS.buttons.addShop,
      shopName: TERMS.ui.shopName,
      defaultShopName: TERMS.ui.defaultShopName,
      loading: TERMS.ui.loading,
      switchShop: TERMS.exp.switchTitle,
      mine: TERMS.exp.mineTitle,
      // ── R207 头卡文案（新可见文案一律过 terms 单源，页面零硬编码）──
      heroSwitch: TERMS.ui.heroSwitch,
      heroRefLabel: TERMS.ui.heroRefLabel,
      heroNoData: TERMS.ui.heroNoData,
      heroNoDataHint: TERMS.ui.heroNoDataHint,
      heroDemo: TERMS.ui.heroDemo,
      // R820：取数失败第四态（逐键登记，否则 page-terms 判 WXML 取到空串）
      heroLoadError: TERMS.ui.heroLoadError,
      heroLoadErrorHint: TERMS.ui.heroLoadErrorHint,
      retry: TERMS.pay.retry,
      heroCtaEnter: TERMS.ui.heroCtaEnter,
      heroCtaDetail: TERMS.ui.heroCtaDetail,
      // R679：hero 三列 + 模块卡状态
      heroIncomeLab: TERMS.ui.heroIncomeLab,
      heroCostLab: TERMS.ui.heroCostLab,
      heroGmLab: TERMS.ui.heroGmLab,
      modHasData: TERMS.ui.modHasData,
      modGoEnter: TERMS.ui.modGoEnter,
      cur: TERMS.ui.currencySymbol,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
      demoBar: TERMS.card.demoEntry.bar,
      demoExit: TERMS.card.demoEntry.exitShort,
      // ── R978 首次进入欢迎卡（立场层；文案单源 TERMS.welcome，页面零硬编码）──
      wbrand: TERMS.welcome.brand,
      wslogan: TERMS.welcome.slogan,
      wlead: TERMS.welcome.lead,
      wp1t: TERMS.welcome.pain1T,
      wp1d: TERMS.welcome.pain1D,
      wp2t: TERMS.welcome.pain2T,
      wp2d: TERMS.welcome.pain2D,
      wp3t: TERMS.welcome.pain3T,
      wp3d: TERMS.welcome.pain3D,
      wdemot: TERMS.welcome.demoTitle,
      wdemob: TERMS.welcome.demoBody,
      wbtndemo: TERMS.welcome.btnDemo,
      wbtnstart: TERMS.welcome.btnStart,
      wservice: TERMS.welcome.serviceTip,
      wprivacy: TERMS.welcome.privacyLink,
      wnoshow: TERMS.welcome.noShow,
    },
    shopName: '',
    isClerk: false,
    demoMode: false,
    showWelcome: false,   // R978：每次冷启动弹产品欢迎卡，仅勾选「不再显示」后才永久关闭
    welcomeNoShow: false, // 本次弹窗是否勾选了「不再显示」
    loading: true,
    // ── R207 头卡数据区 ──
    curMonth: ui.nowMonth(),
    refProfit: '0.00',
    // 🔴 R679：hero 三列 + 模块卡状态。**必须在 data 里声明**（
    //   page-top-bindings 守卫会查「wxml 顶层绑定但 data 未定义」——
    //   未声明时首次渲染是 undefined，微信会当"空值"处理，但守卫按红线判红，且
    //   真机上可能出现"[渲染层网络层错误]"，所以一律先给空串。
    heroIncome: '',
    heroCost: '',
    heroGm: '',
    hasProfit: false,
    // 🔴 R820 第四态：取数**失败** ≠ 「没有本月数据」。网络抖动时进入这一态，
    //   只说「暂时没取到」，绝不下「没录账」的结论（那是老板最恐慌的一句话）。
    loadError: false,
    // 🔴 R299：取数是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
    // 🔴 三态标志：**未确定 ≠ 无数据**。为 false 时既不显示数字、也不显示「还没有本月数据」，
    //    否则老用户每次进首页都会先闪一帧空态文案再跳成数字（观感像抖屏）。
    profitKnown: false,
    // 🔴 R488：这个数（total_factor_real_profit_fen）叫什么，由 utils/profitLabel.js 决定：
    //   盘点过 ⇒「本月利润」/ 没盘点 ⇒「估算利润」。取数回来前先用占位（= 常见情形），
    //   避免先闪一帧「本月利润」再跳成「估算利润」——两帧都带"利润"，不会读成别的意思。
    profitTitle: TERMS.ui.heroRefLabel,
  },

  onShow() {
    this.setData({ curMonth: ui.nowMonth() });
    // R978：仅在 bootstrap 之后由 maybeShowWelcome() 决定（成员/示范店分流）
    // 🔴 R835：这里必须**串行**。api.call 从 app.globalData.shop_id 注入 shop_id，
    //   冷启动时该值还是空的 ⇒ getLedger 被 validate 判 INVALID_PARAM ⇒ 每次冷启动
    //   首页都会先闪一帧「暂时没取到本月数据」，下拉刷新才正常（R820 加的第四态兜住了文案，
    //   但兜的是症状：账本明明在，只是店还没取回来）。
    //   bootstrap 内部已 catch，不会 reject ⇒ then 一定执行，不会把账本请求饿死。
    // 🔴 R912：成本录入员不进 M1 首页（第一屏就是营收/利润）⇒ 直接进 M3「菜品账」总入口
    //   （成本卡 + 原料进价 + 全部 M3 子模块），且跳过 loadRefProfit（getLedger 对成员是 owner-only）。
    this.bootstrap().then(() => {
      this.maybeShowWelcome();
      if (app.globalData && app.globalData.role === 'cost_clerk') {
        wx.switchTab({ url: '/pages/m3/hub', fail: () => {} });
        return;
      }
      this.loadRefProfit();
    });
  },

  // ===== R978 · 每次冷启动欢迎卡（仅勾选「不再显示」才永久关闭；不索权）=====
  // 为什么放这里而不是 app.onLaunch：欢迎卡要看 role/demoMode 分流，
  //   且必须在 bootstrap 取回店铺上下文之后，避免成员一闪而过。
  maybeShowWelcome() {
    const g = (app && app.globalData) || {};
    if (g.demoMode || g.role === 'cost_clerk') return;
    if (this._welcomeShown || g.welcomeShownThisSession) return;
    let seen = '';
    try { seen = wx.getStorageSync('welcome_shown_r978') || ''; } catch (e) { /* 存储不可用时宁可不打扰 */ }
    if (seen === '1') return;
    this.setData({ showWelcome: true, welcomeNoShow: false });
  },

  // 只关本次；只有主动勾了「不再显示」才写永久标记，避免没看完就被一次点掉
  dismissWelcome() {
    try {
      if (this.data.welcomeNoShow) wx.setStorageSync('welcome_shown_r978', '1');
    } catch (e) { /* 不影响跳转 */ }
    this._welcomeShown = true;
    if (app && app.globalData) app.globalData.welcomeShownThisSession = true;
    this.setData({ showWelcome: false, welcomeNoShow: false });
  },

  onWelcomeNoShowTap() {
    this.setData({ welcomeNoShow: !this.data.welcomeNoShow });
  },

  onWelcomeMaskTap() { this.dismissWelcome(); },
  onWelcomeCardTap() {}, // catchtap：点卡内不穿透到遮罩

  // 进示范店 = 开 demo 模式并立刻重拉首页（真页面 + 本地样例后端；顶部自带「退出示范店」）
  // 🔴 R978e：欢迎卡就在首页上，`switchTab` 回当前 tab 不会触发 onShow ⇒ 首页仍显示用户自己
  //   的店铺，直到切页才变。必须 enterDemo() 后主动 bootstrap + loadRefProfit 换成样本店数据。
  onWelcomeDemo() {
    this.dismissWelcome();
    require('../../utils/demo/enter.js').enterDemo();
    this.setData({ demoMode: true });
    return this.bootstrap().then(() => this.loadRefProfit());
  },

  // 直接录自己的账 = 关欢迎卡进月度核算页
  onWelcomeStart() {
    this.dismissWelcome();
    this.goMonth();
  },

  // 隐私说明只打开官方《用户隐私保护指引》，不索权、不默认勾选、不混入欢迎按钮
  onWelcomePrivacy() {
    if (wx.openPrivacyContract) {
      wx.openPrivacyContract({ fail: () => this.welcomePrivacyFallback() });
      return;
    }
    this.welcomePrivacyFallback();
  },
  welcomePrivacyFallback() {
    wx.showModal({
      title: TERMS.exp.privacyTitle,
      content: TERMS.exp.privacyDesc,
      showCancel: false,
      confirmText: TERMS.buttons.gotIt,
      confirmColor: '#1e3a5f',
    });
  },

  async bootstrap() {
    ui.setTitle(TERMS.app.title);
    this.setData({ loading: true });
    try {
      const ctx = await api.call('getShopContext', {});
      app.setShopContext(ctx);
      // R215：无店铺态（用户把店删空）⇒ 弹一次引导送往店铺页。
      //   ⚠️ 本页**保持「每次 onShow 都直拉」的语义**（不切到带缓存的 ensureShop），
      //   否则在设置页改完店铺名回首页会看到旧名 —— 那是「页面读缓存」的回退。
      if (ctx.no_shop) shopGuard.promptNoShop();
      this.setData({ shopName: ctx.shop_name || '', loading: false });
      this.setData({ isClerk: !!(app && app.globalData && app.globalData.role === 'cost_clerk') });
      this.setData({ demoMode: !!(app && app.globalData && app.globalData.demoMode) });
    } catch (e) {
      // 店铺上下文取数失败同样进错误态（不再只弹一闪而过的 toast），由 wxml 的「重试」出口重拉
      this.setData({ loading: false, hasProfit: false, profitKnown: false, loadError: true });
      wx.showToast({ title: (e && e.msg) || TERMS.ui.loadFailed, icon: 'none' });
    }
  },

  // R972：退出示范店 —— 还原真实店铺并重拉首页（示范数据不进真店）
  onExitDemo() {
    const a2 = getApp();
    if (a2 && a2.globalData && a2.globalData.demoMode) {
      require('../../utils/demo/enter.js').exitDemo();
      this.setData({ demoMode: false });
      this.bootstrap().then(() => this.loadRefProfit());
    }
  },

  onRetryLoad() {
    // 🔴 R912：成本录入员不进 M1 首页（第一屏就是营收/利润）⇒ 直接进 M3「菜品账」总入口
    //   （成本卡 + 原料进价 + 全部 M3 子模块），且跳过 loadRefProfit（getLedger 对成员是 owner-only）。
    this.bootstrap().then(() => {
      if (app.globalData && app.globalData.role === 'cost_clerk') {
        wx.switchTab({ url: '/pages/m3/hub', fail: () => {} });
        return;
      }
      this.loadRefProfit();
    });
  },

  /**
   * R207：头卡的「本月利润」。
   * 🔴 R484：口径改为取 result.total_factor_real_profit_fen（**会计利润**，权责发生制）。
   *   原因：R484 定案"一个月只出一个数"，结果页已取消并排的双利润，首页必须跟到**同一个字段**，
   *   否则会出现「首页一个数、结果页另一个数」（两者差当月摊销），那正是本次要消灭的困惑。
   *   —— 与月度结果页**同一字段**，不在这里另算一遍（另算必漂）。
   * 🔴 静默降级：本请求只服务于一块**装饰性总结**，失败/未建档一律转空态，
   *    **不弹 toast、不阻塞主流程** —— 首页已经有一个 getShopContext 的失败提示，再加一个就是噪音。
   */
  // R679：三列宽度只有 1/3 屏，86000 这种五位数会挤爆 ⇒ 上万走「X.X万」。
  //   不用 fenToYuan 的原因：它给两位小数，三列并排会更长。
  wanText(fen) {
    const yuan = Math.round((Number(fen) || 0) / 100);
    if (yuan >= 10000) return (Math.round(yuan / 1000) / 10) + '万';
    return String(yuan);
  },

  async loadRefProfit() {
    try {
      const d = await api.call('getLedger', { month: ui.nowMonth() });
      // 🔴 R299：可见降级 —— 摊销台账取全触护栏时 hero 利润数可能不全，先把事实透传到页面
      this.setData({ truncated: dh.isTruncated(d) });
      // 重试成功即清错误态（包括「确实没账本」的分支）——否则错误态会盖住空态
      if (this.data.loadError) this.setData({ loadError: false });
      // 🔴 R298 判据：有账本记录（account_id 非空）才算"有数据"，否则走空态（绝不显示 ¥0）。
      if (!d || !d.account_id) {
        this.setData({ hasProfit: false, profitKnown: true });
        return;
      }
      // R493：免费档（未开通）锁在付费墙后 ⇒ 只显示**参考口径**（operation_ref_profit_fen / 经营参考利润）；
      //   付费档才显示**会计利润**（total_factor_real_profit_fen / 本月利润）。两口径取数来源不同，
      //   必须按权益分流，否则免费档在首页看到的数会跟月首页（已按权益分流）对不上。
      const ent = await entitle.fetchEntitlement();
      const isPaid = entitle.isPaid(ent);
      const res = d.result || {};
      // 🔴 R298 判据：hasProfit 为真必须以「有账本记录（account_id）+ 有限数」为前置（无记录情形上面已 early-return）。
      //   R493：两档口径取数不同（付费=会计利润 / 免费=经营参考利润），按 isPaid 选字段，仍是同一个 if 守"有记录+有限数"。
      const fen = isPaid ? res.total_factor_real_profit_fen : res.operation_ref_profit_fen;
      if (d.account_id && typeof fen === 'number' && Number.isFinite(fen)) {
        // 🔴 R488：标签由单一来源生成（名随数走）—— 同一个数在这里、月首页、结果页必然同名。
        const lab = profitLabel.pickProfitLabel(d, isPaid ? 'real' : 'ref');
        // 🔴 R679：hero 三列。**全部来自同一次 getLedger**（零新增接口）——
        //   首页刚修完"缓几秒"，这里绝不能再加一次调用。
        //   成本 = 期间费用（expenseTotalFen）+ 直接材料（materialCostFen），与月度结果页同口径。
        //   🔴 任一项为 0 就整行不显示（wxml 用 `hasProfit && heroIncome` 守）——
        //      绝不渲染 "¥0"，老板会读成"这店没花钱/没赚钱"。
        const incomeFen = Number(res.incomeTotalFen) || 0;
        const costFen = (Number(res.expenseTotalFen) || 0) + (Number(res.materialCostFen) || 0);
        const gm = Number(res.grossMarginRatePct);
        this.setData({
          hasProfit: true, refProfit: api.fenToYuan(fen, 2), profitKnown: true, profitTitle: lab.title,
          heroIncome: incomeFen > 0 ? this.wanText(incomeFen) : '',
          heroCost: costFen > 0 ? this.wanText(costFen) : '',
          heroGm: Number.isFinite(gm) && res.incomeTotalFen > 0 ? Math.round(gm) + '%' : '',
          // R820：重试成功后必须清掉错误态，否则数字和「暂时没取到」会同时挂着
          loadError: false,
        });
      } else {
        this.setData({ hasProfit: false, profitKnown: true });
      }
    } catch (e) {
      // 🔴 R820：取数失败时**不能**说「还没有本月数据」—— 有账的老板遇一次网络抖动，
      //   首页就明确告诉他数据没了，这是最容易触发恐慌性联系客服的一句话。
      //   profitKnown 保持 false（不判定有无），改走第四态 loadError，文案只说「暂时没取到」。
      this.setData({ hasProfit: false, profitKnown: false, loadError: true });
    }
  },

  goMonth() { wx.navigateTo({ url: '/subpkg/biz/month/index' }); },
  goSandbox() { wx.navigateTo({ url: '/subpkg/tools/sandbox/index' }); },
  // R191：M3 入口改指向**枢纽页**（pages/m3/hub），不再直接落进成本卡列表页。
  //   原因：原料库 / 外卖 / 对账 此前只能寄生在列表页顶部当按钮 ⇒ 分类说不明白。
  //   枢纽页只做「去哪」，列表页只做「找东西 + 新增」。
  // 🔴 R199：`pages/m3/hub` 已改为**底部 tabBar 页** ⇒ `wx.navigateTo` 到 tabBar 页会**失败**
  //   （微信限制：tabBar 页只能 `switchTab`，且不能带参数）。故改用 `wx.switchTab`。
  //   同理 `goMine()`（`pages/mine/index` 也在 tabBar 里）。
  goCard() { wx.switchTab({ url: '/pages/m3/hub' }); },
  goSettings() { wx.navigateTo({ url: '/subpkg/tools/shop/setting' }); },
  goSwitch() { wx.navigateTo({ url: '/subpkg/tools/shop/switch' }); },

  // R808：三个圆入口 → 各自独立页（左上角自带返回）。
  //   「第一次用」从首页折叠条改成**独立页**：折叠条 = 首页又多一块字，
  //   弹窗 = 关掉就找不回、也不能返回（李老师：「点进去分别是各是各，然后能带返回」）。
  goShowcase() { wx.navigateTo({ url: '/pages/showcase/index' }); },
  // 🔴 R1002：把「有没有账」带进怎么用页做状态分叉（零新增云调用）
  goHelp() { wx.navigateTo({ url: '/pages/help/index?hasData=' + (this.data.hasProfit ? '1' : '0') }); },
  // A 方案：空态「先看示范店怎么填」→ 静态只读样例页（零云函数）
  goDemo() { wx.navigateTo({ url: '/pages/demo/index' }); },


  // R193：全局开了 enablePullDownRefresh，但本页**没实现** ⇒ 下拉转圈、松手没反应（假刷新）。
  // 🔴 R835：与 onShow 同理必须串行（下拉刷新时 shop_id 可能刚被清空/换店）⇒ 先取店再取账。
  onPullDownRefresh() {
    // R912：成员下拉刷新只刷上下文并留在 M3 菜品账，绝不调 owner-only 的 getLedger
    if (app.globalData && app.globalData.role === 'cost_clerk') {
      this.bootstrap().then(() => wx.switchTab({ url: '/pages/m3/hub', fail: () => {} }))
        .then(() => wx.stopPullDownRefresh());
      return;
    }
    this.bootstrap().then(() => this.loadRefProfit()).then(() => wx.stopPullDownRefresh());
  },
});
