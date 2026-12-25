// pages/demo/index.js —— 示范店（A 方案 · 静态只读样例）
// 目的：老板在填自己店之前，先看一遍「怎么填 → 出什么报表」，消除空态无感。
// 🔴 零云函数、零请求、零写库、零计算：全部文案与数字来自 TERMS.card.demoPage，
//    数字锚定验收单一真相源 specs/dev-specs/prototype/seed_data.js（S1/S3/S4），
//    与真实引擎同一口径，不是随手编的假数；页首与页尾均显式标注「示例数据」。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

Page({
  data: {
    t: {
      badge: TERMS.card.demoPage.badge,
      headTitle: TERMS.card.demoPage.headTitle,
      headLead: TERMS.card.demoPage.headLead,
      reportsTitle: TERMS.card.demoPage.reportsTitle,
      foot: TERMS.card.demoPage.foot,
      cta: TERMS.card.demoPage.cta,
    },
    sections: TERMS.card.demoPage.sections,
    reports: TERMS.card.demoPage.reports,
  },

  // 底部主按钮：回首页开始填自己的店（首页是 tabBar 页，必须 switchTab）
  onStart() {
    wx.switchTab({ url: '/pages/index/index', fail: () => {} });
  },
});
