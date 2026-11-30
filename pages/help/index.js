// pages/help/index.js —— R808：怎么用（静态说明页）
//
// 零请求、零写库、零计算：全部文案来自 terms.js。本文件只负责一个跳转。
// 🔴 t 用**逐键映射**而不是 `t: TERMS.card.helpPage.head` 整块透传：
//    check_page_terms 的 P2-2 靠静态解析 `t: { ... }` 字面量来判「用了 t. 的页面必须能解析出 t 块」，
//    整块引用会让该守卫对本页成为盲区（它自己也写明「否则本守卫对该页是盲区，须显式处理」）。
//    逐键写还顺带保证了「wxml 用的键一定在 t 里」这条能被机器核。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

const HP = TERMS.card.helpPage;

Page({
  data: {
    t: {
      title: HP.head.title,
      lead: HP.head.lead,
      tabTitle: HP.head.tabTitle,
      start: HP.head.start,
      foot: HP.head.foot,
    },
    steps: HP.steps,
    tabs: HP.tabs,
  },

  // 「从第一步开始」→ 月度核算录入页（M1）。
  // ⚠️ 用 navigateTo 而不是 switchTab：M1 是**分包页**不在 tabBar 里；
  //    底栏那个「核算」tab 其实就是首页本身（pages/index/index）。
  onStart() {
    wx.navigateTo({ url: '/subpkg/biz/month/index' });
  },
});
