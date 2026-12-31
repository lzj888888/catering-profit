// pages/help/index.js —— R1002：怎么用（按「有没有账」分叉的引导页）
//
// 零请求、零写库、零计算：全部文案来自 terms.js；是否已有账由首页 goHelp 带
// `?hasData=1|0` 过来，避免为一句引导多打一次 getLedger。
// 🔴 t 用**逐键映射**而不是整块透传：check_page_terms 的 P2 靠静态解析 `t: { ... }`
//   字面量判「wxml 用的键必须在同页 t 里」，整块引用会让它成为盲区。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

const HP = TERMS.card.helpPage;

Page({
  data: {
    t: {
      title: HP.head.title,
      lead: HP.head.lead,
      tabTitle: HP.head.tabTitle,
      stepTitle: HP.head.stepTitle,
      start: HP.head.start,
      startEmpty: HP.head.startEmpty,
      startHasData: HP.head.startHasData,
      foot: HP.head.foot,
      demoTitle: HP.demoTitle,
      demoDesc: HP.demoDesc,
      demoBtn: HP.demoBtn,
      hasDataTitle: HP.hasDataTitle,
      hasDataDesc: HP.hasDataDesc,
      faqTitle: HP.faqTitle,
      // 🔴 R1022：卤菜案例块（独立、可整块摘除，不写库、不改引擎）
      lucaiTitle: HP.lucaiTitle,
      lucaiBadge: HP.lucaiBadge,
      lucaiCore: HP.lucaiCore,
      lucaiFixTitle: HP.lucaiFixTitle,
      lucaiFix: HP.lucaiFix,
      lucaiEstTitle: HP.lucaiEstTitle,
      lucaiEst: HP.lucaiEst,
      lucaiLedgerTitle: HP.lucaiLedgerTitle,
      lucaiRule: HP.lucaiRule,
      lucaiTip: HP.lucaiTip,
      lucaiSpiceTitle: HP.lucaiSpiceTitle,
      lucaiSpice: HP.lucaiSpice,
      lucaiGo: HP.lucaiGo,
      lucaiClose: HP.lucaiClose,
    },
    steps: HP.steps,
    tabs: HP.tabs,
    faqItems: HP.faqItems,
    faqGroups: HP.faqGroups,
    lucaiSteps: HP.lucaiSteps,
    lucaiLedger: HP.lucaiLedger,
    faqOpen: false,
    faqGroupIdx: -1,
    caseOpen: false,
    hasData: false,
  },

  onLoad(options) {
    this.setData({ hasData: !!(options && options.hasData === '1') });
    // 成本卡 / FAQ 点「看完整例子」过来：直接定位到卤菜案例块
    if (options && options.case === 'lucai') {
      this.setData({ faqOpen: true, faqGroupIdx: 1, caseOpen: true });
      setTimeout(() => {
        wx.createSelectorQuery().select('#hp-lucai').boundingClientRect((r) => {
          if (r && r.top) wx.pageScrollTo({ scrollTop: Math.max(0, r.top - 20), duration: 0 });
        }).exec();
      }, 150);
    }
  },

  onToggleFaq() { this.setData({ faqOpen: !this.data.faqOpen }); },
  onToggleGroup(e) {
    const idx = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.idx));
    this.setData({ faqGroupIdx: this.data.faqGroupIdx === idx ? -1 : idx });
  },
  onToggleCase() { this.setData({ caseOpen: !this.data.caseOpen }); },

  // 四步与常见卡壳里的跳转按钮：目标均为非 tabBar 页，统一 navigateTo
  onGoUrl(e) {
    const url = e.currentTarget.dataset.url;
    if (url) wx.navigateTo({ url });
  },

  onDemo() { wx.navigateTo({ url: '/pages/demo/index' }); },

  // 底部主按钮按状态分叉：没账先看示范店，有账直接录本月（原来是写死进 M1）
  onStart() {
    wx.navigateTo({ url: this.data.hasData ? '/subpkg/biz/month/index' : '/pages/demo/index' });
  },
});
