// pages/plans/index.js —— R932：唯一「会员权益」页（权益清单 + 套餐 + 在线收银台，按店开通）
//   🔴 三司终裁（2026-12-18/19）：全站锁卡/导出/我的 → 都导向本页；私域客服死路已删。
//
// 数据：payQueryEntitlement 出参 plans（唯一价格源 subscription_plan）+ 本店权益（is_active / expire_at / days_left）。
// 下单：点「选这个」→ payCreateOrder；未开支付闸门时只提示「暂未开放」，不报价、不引导站外。
// ⚠️ 本页下单成功后不直接跳转支付 SDK —— 真签名参数（pay_params）由 payCreateOrder 返回后才接（待真支付批次）。
// 🔴 2026-12-24 李老师定：19.9 = 14 天完整体验卡（走订阅 expire 发放）；年卡主推、月卡降权、支付成功给「去记账」直达。
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const api = require('../../utils/api.js');
const { PAYWALL_ENABLED } = require('../../utils/featureFlags.js');
const track = require('../../utils/track.js').track;
const { openService } = require('../../utils/paywall.js');
const ENT_CACHE = 'plans_entitlement_cache';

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
const unitOf = (days) => (days >= 300 ? '年' : (days >= 80 ? '季' : (days >= 28 ? '月' : (days + ' 天'))));

Page({
  data: {
    loading: true,
    errText: '',
    // 🔴 R1018：首屏同步给「当前：免费版 + 开通引导」，不再等 payQueryEntitlement 回来才弹出
    //   （此前 curText 初始为空 ⇒ 进页与后退都能看到状态条迟到/闪烁）
    curText: P.curFree,
    plans: [],
    freeOpen: false, // R1018：免费版清单默认折叠，主视觉留给会员权益与开通按钮
    // 权益清单单源 = pricingPage（免费/会员边界全站一处写，不在本页另抄一份）
    freeItems: TERMS.card.pricingPage.freeItems,
    paidItems: TERMS.card.pricingPage.paidItems,
    t: {
      title: P.title,
      lead: P.lead,
      buy: P.buy,
      buySingle: P.buySingle,
      buyTrial: P.buyTrial,
      buyMain: P.buyMain,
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
      tagRecommendBest: P.tagRecommendBest,
      tagTrial: P.tagTrial,
      tagSingle: P.tagSingle,
      validNote: P.validNote,
      trialNote: P.trialNote,
      demoLink: P.demoLink,
    },
  },

  onShow() { this.load(); },
  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },

  // 权益状态文案（缓存与真云共用一处，避免两处口径漂移）
  curTextOf(d) {
    const active = !!(d && d.is_active);
    return active
      ? P.curActive.replace('{date}', fmtDate(d.expire_at)).replace('{days}', String(Number(d.days_left) || 0))
      : P.curFree;
  },

  async load() {
    // 🔴 R1018：先用本地缓存同步渲染权益状态，再拉真云刷新 —— 进页/后退零迟到、零空白
    try {
      const cached = wx.getStorageSync(ENT_CACHE);
      if (cached && typeof cached === 'object' && cached.curText) {
        this.setData({ curText: cached.curText });
      }
    } catch (e) { /* 缓存不可用不影响主流程 */ }
    this.setData({ loading: true, errText: '' });
    try {
      const d = await api.call('payQueryEntitlement', {});
      const raw = (d && d.plans) || [];
      const singleMap = {};
      const plans = raw.map((p) => {
        singleMap[p.plan_id] = !!p.is_single;
        const price = fmtYuan(p.price_fen);
        const days = Number(p.days) || 0;
        const isYear = p.plan_id === 'plan_basic_year';
        const isTrial = p.plan_id === 'plan_diag_single';
        let tag = '';
        // 🔴 年卡 = 推荐 · 最划算（主推锁客）；月卡不挂推荐（降权）；19.9 = 14 天完整体验（尝鲜入口）
        if (p.is_single) tag = P.tagSingle;
        else if (isYear) tag = P.tagRecommendBest;
        else if (isTrial) tag = P.tagTrial;
        const perMonth = (!p.is_single && days >= 90) ? P.perMonth.replace('{price}', (Number(p.price_fen) / days * 30 / 100).toFixed(1)) : '';
        const note = p.is_single
          ? '永久可看'
          : (isTrial ? String(P.trialNote).replace('{days}', String(days)) : String(P.validNote).replace('{days}', String(days)));
        const ctaText = p.is_single ? P.buySingle : (isYear ? P.buyMain : (isTrial ? P.buyTrial : P.buy));
        return {
          plan_id: p.plan_id, name: p.name || '', tag, is_single: !!p.is_single,
          priceText: price + ' 元', priceNum: price, unitText: p.is_single ? '' : ('/' + unitOf(days)),
          perMonth, note, featured: isYear, trial: isTrial, ctaText,
        };
      });
      this._singleMap = singleMap;
      const curText = this.curTextOf(d);
      try { wx.setStorageSync(ENT_CACHE, { curText, at: Date.now() }); } catch (e) { /* 静默 */ }
      this.setData({ plans, curText, loading: false });
    } catch (e) {
      this.setData({ loading: false, errText: (e && e.msg) || P.loadFail });
    }
  },

  async onBuy(e) {
    const planId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.plan;
    if (!planId) return;
    // R966/R115：已开通官方「小程序虚拟支付」全终端能力（mp 后台苹果 IAP 已开通、小程序简称已配），
    //   iOS 与安卓统一走 wx.requestVirtualPayment（现网 env=0），不再一律拦截 iOS。
    /* ios-pay-ok: 已开通官方虚拟支付 iOS Apple IAP，全终端统一收银台 */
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
        // 🔴 R1018：虚拟支付已开通， pay_params 为空是「支付通道未就绪」的真实故障，
        //   绝不再弹提审期「功能完善中」—— 后者让老板以为功能没做完（实测 btest 缺 WX_XPAY_* 即此形态）。
        //   pay_diag 是脱敏诊断码（NO_CFG / NO_LOGIN_CODE / JSC2S_FAIL:40001 …），只进埋点枚举与日志。
        const diag = String((r && r.pay_diag) || 'PAY_PARAM_NULL').split(':')[0].slice(0, 20);
        track('pay_param_fail', { diag });
        console.warn('[plans][payCreateOrder] pay_params missing, pay_diag=', diag, 'order_no=', r && r.order_no);
        wx.showModal({
          title: P.payUnavailableTitle,
          content: P.payUnavailableBody,
          cancelText: P.payUnavailableCancel,
          confirmText: TERMS.buttons.gotIt,
          confirmColor: '#1e3a5f',
          success: (mr) => {
            if (mr && !mr.confirm) openService();
          },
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
      if (!payOk) {
        // R1018：此前静默 return —— 用户点了没反应，以为按钮坏了
        track('pay_sdk_fail', { plan: planId.slice(0, 20) });
        wx.showModal({
          title: P.payFailTitle, content: P.payFailBody, showCancel: false,
          confirmText: TERMS.buttons.gotIt,
          confirmColor: '#1e3a5f',
        });
        return;
      }
      // 兼容历史单次额度档（若线上仍有 is_single 档）：不走 is_active 轮询，额度由回调发放
      if (this._singleMap && this._singleMap[planId]) {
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
            // 🔴 R966：付完款给明确结果 + 直达「去记账」——19.9 体验卡/会员都要知道下一步去哪用
            const isTrial = planId === 'plan_diag_single';
            const tpl = isTrial ? (P.payTrialBody || P.payDoneBody) : P.payDoneBody;
            wx.showModal({
              title: P.payDoneTitle,
              content: String(tpl || '').replace('{date}', fmtDate(d.expire_at)),
              showCancel: true,
              confirmText: TERMS.card.plansPage.payDoneGo,
              cancelText: TERMS.card.plansPage.payDoneLater,
              confirmColor: '#1e3a5f',
              success: (mr) => {
                if (mr && mr.confirm) wx.navigateTo({ url: '/subpkg/biz/month/index', fail: () => {} });
              },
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

  // R1018：免费版清单默认折叠，主视觉留给「开通会员」
  onFreeToggle() { this.setData({ freeOpen: !this.data.freeOpen }); },

  goPricing() { wx.navigateTo({ url: '/pages/pricing/index' }); },
  // R971：未付款老板先逛示范店，再决定开不开
  goDemo() { wx.navigateTo({ url: '/pages/demo/index' }); },
});
