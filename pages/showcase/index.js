// pages/showcase/index.js —— R806：产品详情页（商品详情页式滚动）
//
// 与 R805 的差别（翻页 → 整页滚动）：
//   · 老板是**滑着看**的，不是"上一屏/下一屏"点着看；翻页把 8 屏信息切成 8 次点击，
//     绝大多数人点到第 2 屏就退出了。
//   · 本页仍零写库、零云函数、零计算：全部文案来自 terms.js，本文件只负责跳转。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

Page({
  data: {
    t: {
      title: TERMS.card.showcaseTitle,
    },
    hero: TERMS.card.showcaseHero,
    sections: TERMS.card.showcaseSections,
    cta: TERMS.card.showcaseCta,
  },

  // 末屏三个入口：按"我现在是什么店"分。
  // ⚠️ tabBar 页必须 switchTab（navigateTo 到 tabBar 页会静默失败、点了没反应）。
  onGo(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    if (url === '/pages/m3/hub') {
      wx.switchTab({ url });
      return;
    }
    wx.navigateTo({ url });
  },
});
