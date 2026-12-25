// pages/demo/index.js —— R972 示范店启动器（进入/退出 demo 模式，跑真实页面）
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const demo = require('../../utils/demo/enter.js');
const E = TERMS.card.demoEntry;

Page({
  data: {
    t: {
      badge: E.badge,
      title: E.title,
      lead: E.lead,
      point1: E.point1,
      point2: E.point2,
      point3: E.point3,
      point4: E.point4,
      enter: E.enter,
      enterHint: E.enterHint,
      inDemo: E.inDemo,
      exit: E.exit,
    },
    inDemo: false,
  },

  onShow() {
    const app = getApp();
    this.setData({ inDemo: !!(app && app.globalData && app.globalData.demoMode) });
  },

  onEnter() {
    demo.enterDemo();
    wx.switchTab({ url: '/pages/index/index', fail: () => {} });
  },
  onExit() {
    demo.exitDemo();
    wx.switchTab({ url: '/pages/index/index', fail: () => {} });
  },
});
