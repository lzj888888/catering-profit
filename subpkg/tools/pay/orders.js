// subpkg/tools/pay/orders.js —— 批次 5 · 订单记录页
//
// ⚠️ 数据源 = payOrderList（订单主体=user_id，全店通用）；金额分整数仅格式化展示。
// ⚠️ 展示「当前有效期至」+「续费」入口（到期前 30 天内、到期后均可见——由后端返回的 days_left 判断，
//   前端只读 expire_at 相关值，不读 plan_id）。续费调 payRenew。
// ⚠️ 当前阶段 enable_real_payment=false：续费下单后提示「联系客服开通」，权益由后台发放。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const entitle = require('../../../utils/entitlement.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { PAYWALL_ENABLED } = require('../../../utils/featureFlags.js');
const { showNotOpen, openService } = require('../../../utils/paywall.js');

Page({
  data: {
    t: {
      title: TERMS.pay.orderTitle,
      orderNo: TERMS.pay.orderNo,
      plan: TERMS.pay.plan,
      amount: TERMS.pay.amount,
      channel: TERMS.pay.channel,
      status: TERMS.pay.status,
      statusPaid: TERMS.pay.statusPaid,
      statusPending: TERMS.pay.statusPending,
      statusManual: TERMS.pay.statusManual,
      statusRefunding: TERMS.pay.statusRefunding,
      statusRefunded: TERMS.pay.statusRefunded,
      paidAt: TERMS.pay.paidAt,
      empty: TERMS.pay.empty,
      expireInfo: TERMS.pay.expireInfo,
      renew: TERMS.pay.renew,
      contactService: TERMS.pay.contactService,
      contactServiceHint: TERMS.pay.contactServiceHint,
      // 🔴 售后直达入口用 serviceEntry（"联系客服"），**不能**用 contactService（"联系客服开通"）：
      //    后者含"开通"，提审期（PAYWALL_ENABLED=false）被审核员看到=售卖表态。
      //    contactService 仅留给 onRenew 的 modal（check_pay_orders_stub C-④ 钉死，勿动）。
      serviceEntry: TERMS.exp.serviceEntry,
      feedback: TERMS.exp.feedback,
      refundApply: TERMS.pay.refundApplyBtn,
      refundRules: TERMS.pay.refundRulesLink,
      thinkAgain: TERMS.buttons.thinkAgain,
      cur: '¥',
      loading: TERMS.ui.loading,
      // 🔴 R853：失败态文案（与「还没有订单」空态分开）
      loadError: TERMS.ui.ordersLoadError,
    },
    expireText: '',
    showRenew: false,       // 到期前 30 天内或到期后 → 可见续费
    orders: [],
    loading: true,
    loadError: false,
  },

  onShow() { this.load(); },

  async load() {
    this.setData({ loading: true });
    try {
      await api.ensureShop();
      ui.setTitle(TERMS.pay.orderTitle);
      // 1) 权益（只读 expire_at）
      let ent = { expire_at: 0, is_active: false, days_left: 0 };
      try { ent = await entitle.fetchEntitlement(); } catch (e) { /* 权益查询失败不影响订单列表 */ }
      const expireText = ent.expire_at > 0 ? entitle.beijingDate(ent.expire_at) : '';
      // 2) 订单列表
      const d = await api.call('payOrderList', {});
      const nowMs = Date.now();
      const orders = (d.list || []).map((o) => {
        const st = String(o.status || '').toLowerCase();
        const paidMs = Number(o.paid_at) || 0;
        // 🔴 R938：可申请退款 = 已支付(paid/delivered) + 支付后 7 天内 + 未申请/未退款
        const canRefund = (st === 'paid' || st === 'delivered') && paidMs > 0
          && (nowMs - paidMs) <= 7 * 86400000
          && !(o.refund_apply_status === 'pending');
        return {
          order_no: o.order_no,
          plan_name: o.plan_name || '',
          amount: api.fenToYuan(o.amount_fen, 2),
          channel: o.channel || '',
          status_text: this.statusText(o.status),
          status: o.status,
          paid_at: o.paid_at ? this.fmtTime(o.paid_at) : '—',
          can_refund: canRefund,
        };
      });
      this.setData({
        orders,
        expireText,
        // 续费入口：到期前 30 天内（days_left<=30）或已到期均可见；长期有效不显示
        // ⚠️ R45：iOS 端不展示续费入口（虚拟商品不得在 iOS 小程序内购买）
        // 🔴 提审期（PAYWALL_ENABLED=false）同样不展示：入口一旦可见就是"售卖虚拟商品"的表态
        showRenew: PAYWALL_ENABLED && (ent.expire_at === 0 || ent.days_left <= 30),
        loading: false,
      });
    } catch (e) {
      // 🔴 R853：原来只 toast 后 orders 保持 [] ⇒ wxml 渲染「还没有订单」，
      //   把「查不到」说成「没发生」（R820/R835/R845 三态纪律）。
      this.setData({ loading: false, loadError: true, orders: [] });
      api.toastError(e);
    }
  },

  statusText(s) {
    const t = this.data.t;
    // 🔴 2026-11-24（R1）：`shop_payment_flow.status` 落库是小写；xpayNotify 发货后是 'delivered'。
    //   旧实现只认 paid/pending，'delivered' 会掉进 statusManual（显示「手动开通」）—— 对真付费用户是错的。
    //   delivered = 已支付且权益已发放，对用户而言就是「已支付」。
    const k = String(s == null ? '' : s).toLowerCase();
    if (k === 'paid' || k === 'delivered') return t.statusPaid;
    if (k === 'pending') return t.statusPending;
    // 🔴 R966（2026-12-24）：自动退款 E2E 实证后暴露的显示 bug ——
    //   此前 refunded/refunding 掉进 statusManual（「待客服开通」），把已退款单说成待开通。
    if (k === 'refunding') return t.statusRefunding;
    if (k === 'refunded') return t.statusRefunded;
    return t.statusManual;
  },

  fmtTime(ms) {
    const d = new Date(Number(ms));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  // 🔴 R933：续费 = 去「会员权益」页选套餐在线开通（payRenew 只建 pending 单、不产支付参数 ⇒ 不再走它/不再弹客服死路）
  async onRenew() {
    // 🔴 纵深：入口已隐藏，此处再拦一道（防 wxml 改版 / deep link 直达漏网）；
    //    提审期（PAYWALL_ENABLED=false）连建单都不允许 ⇒ 直接回「暂未开放」，不调 payRenew。
    if (!PAYWALL_ENABLED) return showNotOpen();
    /* ios-pay-ok: 已开通官方虚拟支付 iOS Apple IAP，全终端统一收银台（R966/R115） */
    try {
      await api.ensureShop();
      wx.navigateTo({
        url: '/pages/plans/index',
        fail: () => wx.showToast({ title: TERMS.pay.notOpenBody, icon: 'none' }),
      });
    } catch (e) { api.toastError(e); }
  },

  // 🔴 R938：联系客服 = 客服微信号（openService 统一：有微信号弹复制卡，无则回退原生会话）
  onService() { openService(); },

  // 🔴 R938：申请退款（订单页按钮）→ 弹规则+确认 → applyRefund 落库（管理员后台发起退款→自动回收）
  onRefund(e) {
    const no = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.no;
    if (!no) return;
    wx.showModal({
      title: TERMS.pay.refundApplyTitle,
      content: TERMS.pay.refundNotice + '\n\n' + TERMS.pay.refundApplyBody,
      cancelText: TERMS.buttons.thinkAgain,
      confirmText: TERMS.pay.refundApplyBtn,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (!r.confirm) return;
        api.call('applyRefund', { order_no: no }).then(() => {
          wx.showToast({ title: TERMS.pay.refundApplyDone, icon: 'none', duration: 2500 });
          this.load();
        }).catch((err) => api.toastError(err));
      },
    });
  },

  // 🔴 R938：退款规则入口（订单页常显）
  goRefundRules() {
    wx.showModal({
      title: TERMS.pay.refundTitle, content: TERMS.pay.refundNotice, showCancel: false,
      confirmText: TERMS.buttons.gotIt, confirmColor: '#1e3a5f',
    });
  },

  // 🔴 R938：意见反馈落库（弹窗输入 → submitFeedback → 回执）
  onFeedback() {
    wx.showModal({
      title: TERMS.exp.feedbackTitle,
      editable: true,
      placeholderText: TERMS.exp.feedbackPlaceholder,
      cancelText: TERMS.buttons.cancel,
      confirmText: TERMS.buttons.submit,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (!r.confirm) return;
        const content = String(r.content || '').trim();
        if (content.length < 2) { wx.showToast({ title: TERMS.exp.feedbackPlaceholder, icon: 'none' }); return; }
        api.call('submitFeedback', { content, page: 'orders', at: Date.now() }).then(() => {
          wx.showToast({ title: TERMS.exp.feedbackDone, icon: 'none' });
        }).catch((err) => api.toastError(err));
      },
    });
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },
});