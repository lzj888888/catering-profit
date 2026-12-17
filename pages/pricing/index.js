// pages/pricing/index.js —— R927g：收费说明（静态页，零请求零写库）
//
// 为什么要有这一页：李老师 2026-12-17「收费一定要提前明示，不能让人填完了才知道收费」。
//   内容全部来自 terms.js（pricingPage），本文件只做逐键映射（check_page_terms 的 P2-2 要求 t 为字面量）。
//   ⚠️ 价格以购买页为准（不在此页下单）；本页不出现「开通/购买」按钮，避免与虚拟支付审核打架。
const { TERMS } = require('../../miniprogram/i18n/terms.js');

const PP = TERMS.card.pricingPage;

Page({
  data: {
    t: {
      title: PP.head.title,
      lead: PP.head.lead,
      freeTitle: PP.freeTitle,
      paidTitle: PP.paidTitle,
      planTitle: PP.planTitle,
      planNote: PP.planNote,
      refundTitle: PP.refundTitle,
      footTitle: PP.footTitle,
      cta: PP.cta,
    },
    freeItems: PP.freeItems,
    paidItems: PP.paidItems,
    plans: PP.plans,
    refundItems: PP.refundItems,
    footItems: PP.footItems,
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages && pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/index/index' });
  },
});
