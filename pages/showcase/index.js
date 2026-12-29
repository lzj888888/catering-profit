// pages/showcase/index.js —— R927d：产品详情页（商品详情页式滚动）
//
// 结构（2026-12-17 李老师定稿「懂餐饮 更懂算账」）：
//   · 首屏：品牌 + 广告语大图（slogan）；不要漏斗；
//   · 一封信：写给餐饮老板的信（品牌价值段：数据 → 决策 → 思考）；
//   · 三个模块：月度盈利核算 / 经营盈亏沙盘 / 菜品成本毛利核算，只讲「用了能得到什么」；
//   · 末屏：三个入口，分别对到 M1 / M3 / M2（沙盘两个模式都写出来）。
// 零写库、零云函数、零计算：全部文案来自 terms.js，本文件只负责跳转。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

Page({
  data: {
    hero: TERMS.card.showcaseHero,
    letter: TERMS.card.showcaseLetter,
    fit: TERMS.card.showcaseFit,
    modules: TERMS.card.showcaseModules,
    cta: TERMS.card.showcaseCta,
  },

  // A 方案：示范店（静态只读样例，先看怎么填再动手）
  onDemo() {
    wx.navigateTo({ url: '/pages/demo/index' });
  },

  // 末屏三个入口：按「最想弄清哪件事」分，各对应一个模块。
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
