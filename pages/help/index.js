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
    },
    steps: HP.steps,
    tabs: HP.tabs,
    faqItems: HP.faqItems,
    faqOpen: false,
    hasData: false,
  },

  onLoad(options) {
    this.setData({ hasData: !!(options && options.hasData === '1') });
  },

  onToggleFaq() { this.setData({ faqOpen: !this.data.faqOpen }); },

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
