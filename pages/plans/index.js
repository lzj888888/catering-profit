// pages/plans/index.js —— R927g：套餐页（按店开通）
//
// 数据：payQueryEntitlement 出参 plans（唯一价格源 subscription_plan）+ 本店权益（is_active / expire_at / days_left）。
// 下单：点「选这个」→ payCreateOrder；未开支付闸门时只提示「暂未开放」，不报价、不引导站外。
// ⚠️ 本页不下单成功后直接跳转支付 SDK —— 真签名参数（pay_params）由 payCreateOrder 返回后才接（待真支付批次）。
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const api = require('../../utils/api.js');
const { PAYWALL_ENABLED } = require('../../utils/featureFlags.js');

const P = TERMS.card.plansPage;
const fmtYuan = (fen) => {
  const n = Number(fen) || 0;
  return (n % 100 === 0) ? String(n / 100) : (n / 100).toFixed(1);
};
const fmtDate = (ms) => {
  const d = new Date(Number(ms) || 0);
  if (!(d.getTime() > 0)) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

Page({
  data: {
    loading: true,
    errText: '',
    curText: '',
    plans: [],
    t: {
      title: P.title,
      lead: P.lead,
      buy: P.buy,
      noAutoRenew: P.noAutoRenew,
      refundShort: P.refundShort,
      loading: P.loading,
      loadFail: P.loadFail,
    },
  },

  onShow() { this.load(); },
  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },

  async load() {
    this.setData({ loading: true, errText: '' });
    try {
      const d = await api.call('payQueryEntitlement', {});
      const raw = (d && d.plans) || [];
      const plans = raw.map((p) => {
        const price = fmtYuan(p.price_fen);
        const days = Number(p.days) || 0;
        let tag = '';
        if (p.is_single) tag = P.tagSingle;
        else if (p.plan_id === 'plan_basic_month') tag = P.tagRecommend;
        else if (p.plan_id === 'plan_basic_year') tag = P.tagBest;
        const perMonth = (!p.is_single && days >= 90) ? P.perMonth.replace('{price}', (Number(p.price_fen) / days * 30 / 100).toFixed(1)) : '';
        return {
          plan_id: p.plan_id, name: p.name || '', tag,
          priceText: price + ' 元', perMonth,
          note: p.is_single ? '永久可看' : ('有效期 ' + days + ' 天'),
        };
      });
      const active = !!(d && d.is_active);
      const curText = active
        ? P.curActive.replace('{date}', fmtDate(d.expire_at)).replace('{days}', String(Number(d.days_left) || 0))
        : P.curFree;
      this.setData({ plans, curText, loading: false });
    } catch (e) {
      this.setData({ loading: false, errText: (e && e.msg) || P.loadFail });
    }
  },

  async onBuy(e) {
    const planId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.plan;
    if (!planId) return;
    if (!PAYWALL_ENABLED) {
      // 免费期/未开闸门：只告知暂未开放（不报价、不引导客服/站外）
      wx.showModal({
        title: TERMS.pay.notOpenTitle, content: TERMS.pay.notOpenBody, showCancel: false,
        confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f',
      });
      return;
    }
    try {
      const r = await api.call('payCreateOrder', { plan_id: planId });
      // 真签名参数（pay_params）由 payCreateOrder 返回；本批次尚未接 wx.requestVirtualPayment（真支付批次）
      if (!r || !r.pay_params) {
        wx.showModal({
          title: TERMS.pay.notOpenTitle, content: TERMS.pay.notOpenBody, showCancel: false,
          confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f',
        });
        return;
      }
      wx.showToast({ title: TERMS.pay.notOpenTitle, icon: 'none' });
    } catch (err) {
      api.toastError(err);
    }
  },

  goPricing() { wx.navigateTo({ url: '/pages/pricing/index' }); },
});
