// pages/showcase/index.js —— R805：产品亮点四屏（首页入口「这能帮你做什么」）
//
// ⚠️ 本页零写库、零云函数、零计算：只从 terms.js 读文案，做分屏展示 + 跳到对应模块。
//   为什么独立成页而不是塞首页：首页首屏已经很紧（hero + 三张模块卡 ≈ 608rpx），
//   亮点是"想看才看"的内容，放独立页不挤主流程。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

Page({
  data: {
    t: {
      title: TERMS.card.showcaseTitle,
      prev: TERMS.card.showcasePrev,
      next: TERMS.card.showcaseNext,
      start: TERMS.card.showcaseStart,
    },
    slides: TERMS.card.showcaseSlides,
    cur: 0,
    safeBottom: false,
  },

  onLoad() {
    // 末屏按钮高度由各机型安全区决定，统一交给 wxss 的 env(safe-area-inset-bottom)
    this.setData({ safeBottom: true });
  },

  onNext() {
    const next = Math.min(this.data.cur + 1, this.data.slides.length - 1);
    if (next !== this.data.cur) this.setData({ cur: next });
  },

  onPrev() {
    const prev = Math.max(this.data.cur - 1, 0);
    if (prev !== this.data.cur) this.setData({ cur: prev });
  },

  // 末屏给「开始使用」：回首页，让老板从三张模块卡里挑一个真正下手
  onStart() {
    wx.switchTab({ url: '/pages/index/index' });
  },
});
