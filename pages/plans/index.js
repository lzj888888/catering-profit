// pages/plans/index.js —— R932：唯一「会员权益」页（权益清单 + 套餐 + 在线收银台，按店开通）
//   🔴 三司终裁（2026-12-18/19）：全站锁卡/导出/我的 → 都导向本页；私域客服死路已删。
//
// 数据：payQueryEntitlement 出参 plans（唯一价格源 subscription_plan）+ 本店权益（is_active / expire_at / days_left）。
// 下单：点「选这个」→ payCreateOrder；未开支付闸门时只提示「暂未开放」，不报价、不引导站外。
// ⚠️ 本页不下单成功后直接跳转支付 SDK —— 真签名参数（pay_params）由 payCreateOrder 返回后才接（待真支付批次）。
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const api = require('../../utils/api.js');
const { PAYWALL_ENABLED } = require('../../utils/featureFlags.js');
const { isIOS } = require('../../utils/platform.js');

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
    // 权益清单单源 = pricingPage（免费/会员边界全站一处写，不在本页另抄一份）
    freeItems: TERMS.card.pricingPage.freeItems,
    paidItems: TERMS.card.pricingPage.paidItems,
    t: {
      title: P.title,
      lead: P.lead,
      buy: P.buy,
      buySingle: P.buySingle,
      freeTitle: P.freeTitle,
      paidTitle: P.paidTitle,
      noAutoRenew: P.noAutoRenew,
      refundShort: P.refundShort,
      loading: P.loading,
      loadFail: P.loadFail,
      payPaying: P.payPaying,
      payDone: P.payDone,
      paySingleDone: P.paySingleDone,
      payWait: P.payWait,
    },
  },

  onShow() { this.load(); },
  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },

  async load() {
    this.setData({ loading: true, errText: '' });
    try {
      const d = await api.call('payQueryEntitlement', {});
      const raw = (d && d.plans) || [];
      const singleMap = {};
      const plans = raw.map((p) => {
        singleMap[p.plan_id] = !!p.is_single;
        const price = fmtYuan(p.price_fen);
        const days = Number(p.days) || 0;
        let tag = '';
        if (p.is_single) tag = P.tagSingle;
        else if (p.plan_id === 'plan_basic_month') tag = P.tagRecommend;
        else if (p.plan_id === 'plan_basic_year') tag = P.tagBest;
        const perMonth = (!p.is_single && days >= 90) ? P.perMonth.replace('{price}', (Number(p.price_fen) / days * 30 / 100).toFixed(1)) : '';
        return {
          plan_id: p.plan_id, name: p.name || '', tag, is_single: !!p.is_single,
          priceText: price + ' 元', perMonth,
          note: p.is_single ? '永久可看' : ('有效期 ' + days + ' 天'),
        };
      });
      this._singleMap = singleMap;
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
    // 🔴 R45/R928b：iOS 端不得出现虚拟商品购买入口（合规红线）——在发起任何下单动作前拦住
    if (isIOS()) {
      wx.showModal({
        title: TERMS.pay.iosBlockedTitle, content: TERMS.pay.iosBlockedBody, showCancel: false,
        confirmColor: '#1e3a5f',
        confirmText: TERMS.buttons.gotIt,
      });
      return;
    }
    if (!PAYWALL_ENABLED) {
      // 免费期/未开闸门：只告知暂未开放（不报价、不引导客服/站外）
      wx.showModal({
        title: TERMS.pay.notOpenTitle, content: TERMS.pay.notOpenBody, showCancel: false,
        confirmColor: '#1e3a5f',
        confirmText: TERMS.buttons.gotIt,
      });
      return;
    }
    try {
      // 🔴 R927i：先 wx.login 取 code（云函数用 code2Session 换 session_key 算 signature）
      const code = await new Promise((resolve) => {
        wx.login({ success: (res) => resolve((res && res.code) || ''), fail: () => resolve('') });
      });
      const r = await api.call('payCreateOrder', { plan_id: planId, login_code: code });
      if (!r || !r.pay_params) {
        wx.showModal({
          title: TERMS.pay.notOpenTitle, content: TERMS.pay.notOpenBody, showCancel: false,
          confirmColor: '#1e3a5f',
          confirmText: TERMS.buttons.gotIt,
        });
        return;
      }
      // 调起虚拟支付（success 只代表前端流程成功，不等于发货；到账以回调/服务端查单为准）
      const pp = r.pay_params;
      const payOk = await new Promise((resolve) => {
        wx.requestVirtualPayment({
          signData: pp.signData, paySig: pp.paySig, signature: pp.signature, mode: pp.mode || 'short_series_goods',
          success: () => resolve(true), fail: () => resolve(false),
        });
      });
      if (!payOk) return;
      // 🔴 R932：单次诊断单（额度类）不走 is_active 轮询 —— 支付成功直接提示，额度由 xpayNotify 回调发放
      if (this._singleMap && this._singleMap[planId]) {
        // 🔴 R937：单次诊断也改为明确弹窗（标题「支付成功」+ 下一步去哪）
        wx.showModal({ title: P.paySingleTitle, content: P.paySingleBody, showCancel: false, confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f' });
        this.load();
        return;
      }
      wx.showToast({ title: P.payPaying, icon: 'none' });
      // 轮询本店权益：每 1.5 秒一次，最多 12 次（约 18 秒）—— 回调可能晚几秒到
      for (let i = 0; i < 12; i++) {
        await new Promise((r2) => setTimeout(r2, 1500));
        try {
          const d = await api.call('payQueryEntitlement', {});
          if (d && d.is_active) {
            // 🔴 R937：付完款返回后给明确结果弹窗（带到期日），替代原来只闪一条 toast
            wx.showModal({
              title: P.payDoneTitle,
              content: String(P.payDoneBody || '').replace('{date}', fmtDate(d.expire_at)),
              showCancel: false, confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f',
            });
            this.load();
            return;
          }
        } catch (e2) { /* 单次轮询失败不打断，继续下一次 */ }
      }
      // 超时：别只说"稍后看"，给明确下一步（等/下拉刷新/订单页）
      wx.showModal({ title: P.payWaitTitle, content: P.payWaitBody, showCancel: false, confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f' });
      this.load();
    } catch (err) {
      api.toastError(err);
    }
  },

  goPricing() { wx.navigateTo({ url: '/pages/pricing/index' }); },
});
