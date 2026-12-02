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
const { isIOS } = require('../../../utils/platform.js');
const { PAYWALL_ENABLED } = require('../../../utils/featureFlags.js');
const { showNotOpen } = require('../../../utils/paywall.js');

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
      const orders = (d.list || []).map((o) => ({
        order_no: o.order_no,
        plan_name: o.plan_name || '',
        amount: api.fenToYuan(o.amount_fen, 2),
        channel: o.channel || '',
        status_text: this.statusText(o.status),
        status: o.status,
        paid_at: o.paid_at ? this.fmtTime(o.paid_at) : '—',
      }));
      this.setData({
        orders,
        expireText,
        // 续费入口：到期前 30 天内（days_left<=30）或已到期均可见；长期有效不显示
        // ⚠️ R45：iOS 端不展示续费入口（虚拟商品不得在 iOS 小程序内购买）
        // 🔴 提审期（PAYWALL_ENABLED=false）同样不展示：入口一旦可见就是"售卖虚拟商品"的表态
        showRenew: PAYWALL_ENABLED && !isIOS() && (ent.expire_at === 0 || ent.days_left <= 30),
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
    return t.statusManual;
  },

  fmtTime(ms) {
    const d = new Date(Number(ms));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  // 续费：下单（复用 payCreateOrder 逻辑的 payRenew）；私域阶段提示联系客服
  async onRenew() {
    // 🔴 纵深：入口已隐藏，此处再拦一道（防 wxml 改版 / deep link 直达漏网）；
    //    提审期（PAYWALL_ENABLED=false）连建单都不允许 ⇒ 直接回「暂未开放」，不调 payRenew。
    if (!PAYWALL_ENABLED) return showNotOpen();
    // ⚠️ R45 纵深：入口已隐藏，此处再拦一道（防 wxml 改版或 deep link 直达时漏网）
    if (isIOS()) {
      wx.showModal({
        title: TERMS.pay.iosBlockedTitle,
        content: TERMS.pay.iosBlockedBody,
        showCancel: false,
        confirmText: TERMS.buttons.gotIt,
        confirmColor: '#1e3a5f',
      });
      return;
    }
    try {
      await api.ensureShop();
      const order = await api.call('payRenew', {
        plan_id: 'plan_basic_month',
        channel: 'wechat',
        client_request_id: 'rn_' + Date.now(),
      });
      if (order && order.enable_real_payment === false) {
        wx.showModal({
          title: TERMS.pay.contactService,
          content: TERMS.pay.contactServiceHint,
          showCancel: false,
          confirmText: TERMS.buttons.thinkAgain,
          confirmColor: '#1e3a5f',
        });
      }
    } catch (e) { api.toastError(e); }
  },

  // 售后兜底：客服会话拉不起（后台未绑定/基础库过低）时走官方意见反馈
  onFeedback() {
    if (wx.openFeedback) {
      wx.openFeedback({});
    } else {
      wx.showToast({ title: TERMS.exp.feedbackHint, icon: 'none' });
    }
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },
});