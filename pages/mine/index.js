// pages/mine/index.js —— 批次 7 · 「我的」页（隐私协议 + 撤回授权 + 账号注销）
//
// ⚠️ 隐私合规（§2.10）：隐私协议查看 + 撤回授权入口；
// ⚠️ 账号注销（§2.11）：二次确认 → 调 deleteAccount（软删 user + 匿名化 PII）→ 清本地缓存退出。
const api = require('../../utils/api.js');
const ui = require('../../utils/ui.js');
const loading = require('../../utils/loading.js');
const { TERMS } = require('../../miniprogram/i18n/terms.js');
const shopGuard = require('../../utils/shopGuard.js');
const exportFile = require('../../utils/exportFile.js');   // R723：注销前清理导出件
const { PAYWALL_ENABLED } = require('../../utils/featureFlags.js');

Page({
  data: {
    t: {
      title: TERMS.exp.mineTitle,
      account: TERMS.exp.account,
      logoutTitle: TERMS.exp.logoutTitle,
      logoutConfirm: TERMS.exp.logoutConfirm,
      logoutDone: TERMS.exp.logoutDone,
      cancelLogout: TERMS.exp.cancelLogout,
      privacyOpen: TERMS.exp.privacyOpen,
      privacyRevoke: TERMS.exp.privacyRevoke,
      privacyRevoked: TERMS.exp.privacyRevoked,
      privacyDesc: TERMS.exp.privacyDesc,
      privacyTitle: TERMS.exp.privacyTitle,
      dataCleanNote: TERMS.exp.dataCleanNote,
      cancel: TERMS.buttons.cancel,
      shopName: TERMS.ui.shopName,
      myIdLabel: TERMS.exp.myIdLabel,
      myIdHint: TERMS.exp.myIdHint,
      goSetting: TERMS.exp.goSetting,
      // C1：关于 / 版本 / 意见反馈 / 免责声明
      about: TERMS.exp.about,
      versionLabel: TERMS.exp.versionLabel,
      appVersion: TERMS.exp.appVersion,
      feedback: TERMS.exp.feedback,
      feedbackHint: TERMS.exp.feedbackHint,
      // R193：站级兜底入口（订单 / 客服 / 使用指引）
      ordersEntry: TERMS.exp.ordersEntry,
      goPricingEntry: TERMS.exp.goPricingEntry,
      serviceEntry: TERMS.exp.serviceEntry,
      memberFree: TERMS.exp.memberFree,
      memberMore: TERMS.exp.memberMore,
      memberValue: TERMS.exp.memberValueLine,
      guideEntry: TERMS.exp.guideEntry,
      guideBody: TERMS.exp.guideBody,
      guideOk: TERMS.exp.guideOk,
      disclaimerLabel: TERMS.exp.disclaimerLabel,
      disclaimer: TERMS.auditSafe.disclaimer,
      // G5：头像昵称（AD-15 新能力，本地保存展示）
      avatarLabel: TERMS.exp.avatarLabel,
      nicknameLabel: TERMS.exp.nicknameLabel,
      nicknamePh: TERMS.exp.nicknamePh,
      avatarSaved: TERMS.exp.avatarSaved,
      // R912：成本录入员 / 成员管理
      memberRole: TERMS.memberRole,
    },
    shopName: '',
    userId: '',
    // 🔴 R932/R939/R1018：会员状态条同步初值 —— 首屏立即可见，
    //   不再等 fetchEntitlement 回来才弹出来（进页/后退零迟到）。
    memberActive: false,
    memberText: TERMS.exp.memberFree,
    memberSub: PAYWALL_ENABLED ? TERMS.exp.memberOpen : TERMS.exp.memberMore,
    avatarUrl: '',
    nickname: '',
    loadingLogout: false,
    isOwner: true,
    isClerk: false,
    members: [],
    pendingInvites: 0,
    inviteCode: '',
    // R988：员工录入三步说明默认折叠（首屏只留「生成邀请码」主按钮）
    memberGuideOpen: false,
    // R988：成员权限切换点击即反馈（防「按钮反应迟钝」）
    memberBusyUid: '',
  },

  // 🔴 R215：本页是 tabBar 页 ⇒ 冷启动直达时补拉店铺上下文（无店铺态会弹引导并返回 null）。
  //   取 shop_name 前必须先 await，否则读到的是空 globalData（表现为「店铺名空白」）。
  async onShow() {
    ui.setTitle(TERMS.exp.mineTitle);
    try { await shopGuard.ensureShop(); } catch (e) { /* 静默：本页其余入口不依赖上下文 */ }
    const app = getApp();
    this.setData({
      shopName: (app.globalData && app.globalData.shop_name) || '',
      // 🔴 R858：显示 user_id（云端 u_ 串）。售后靠它定位到人 —— 老板报这个 ID，
      //   我能直接查到他的账，不用靠昵称猜、不用来回问。
      //   ⚠️ 只显示 user_id，**绝不显示 openid**（微信身份标识，外显有被关联风险）。
      userId: (app.globalData && app.globalData.user_id) || '',
      avatarUrl: wx.getStorageSync('user_avatar') || '',
      nickname: wx.getStorageSync('user_nickname') || '',
      isOwner: (app.globalData && app.globalData.role) !== 'cost_clerk',
      isClerk: !!(app.globalData && app.globalData.role === 'cost_clerk'),
    });
    this.loadMember();
    if (this.data.isOwner) this.loadMembers();
  },

  // R912：老板端成员列表（仅 owner 可调；成员端不调，避免 owner-only 拒绝弹错）
  async loadMembers() {
    try {
      const d = await api.call('memberManage', { action: 'list' });
      this.setData({ members: (d && d.members) || [], pendingInvites: Number(d && d.pending_invites) || 0 });
    } catch (e) { /* 静默：老版本云函数未部署时不影响「我的」页其它入口 */ }
  },

  // R912：生成 6 位一次性邀请码（24 小时有效，一键复制发微信给员工）
  onInvite() {
    api.call('memberInvite', {}).then((d) => {
      const code = String((d && d.invite_code) || '');
      this.setData({ inviteCode: code });
      wx.showModal({
        title: TERMS.memberRole.title,
        content: String(TERMS.memberRole.inviteCode || '').replace('{code}', code),
        confirmText: TERMS.memberRole.copyBtn,
        cancelText: TERMS.buttons.cancel,
        confirmColor: '#1e3a5f',
        success: (r) => {
          if (!r.confirm || !code) return;
          // 只复制 6 位数字，老板直接粘到微信发给员工
          wx.setClipboardData({
            data: code,
            success: () => wx.showToast({ title: TERMS.memberRole.copied, icon: 'none' }),
          });
        },
      });
      this.loadMembers();
    }).catch((err) => api.toastError(err));
  },

  // R912：员工用邀请码加入店铺（身份只来自云端 OPENID）
  onAccept() {
    wx.showModal({
      title: TERMS.memberRole.acceptTitle,
      editable: true,
      placeholderText: TERMS.memberRole.acceptPh,
      confirmText: TERMS.memberRole.acceptOk,
      cancelText: TERMS.buttons.cancel,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (!r.confirm) return;
        const code = String(r.content || '').trim();
        const app = getApp();
        api.call('memberAccept', { invite_code: code }).then(async () => {
          // 🔴 R912 真机修正：加入成功后必须清掉本地旧 shop_id（员工自己默认店）再取上下文，
          //   否则 api.call 自动注入旧店 ⇒ 成员店匹配 miss ⇒ 回落 owner 分支 ⇒ 后续录入静默写进自己空店。
          if (app && app.globalData) app.globalData.shop_id = '';
          const ctx = await api.call('getShopContext', {});
          app.setShopContext(ctx);
          wx.showToast({ title: TERMS.memberRole.acceptDone, icon: 'none' });
          this.setData({ isOwner: false, isClerk: true });
          // switchTab 到首页（微信规定 tabBar 页只能用 switchTab；它同时关闭所有非 tabBar 页，
          // 清掉加入前自己店留下的成本卡页栈），再由首页按 cost_clerk 分流到 M3 菜品账
          wx.switchTab({ url: '/pages/index/index', fail: () => {} });
        }).catch((err) => api.toastError(err));
      },
    });
  },

  // R912：员工端直达 M3「菜品账」总入口（成本卡 + 原料库 + 全部 M3 子模块）
  onMemberGoCard() { wx.switchTab({ url: '/pages/m3/hub', fail: () => {} }); },

  // R988：员工授权三步说明折叠开关（老板首屏只看到「生成邀请码」）
  onMemberGuideToggle() {
    this.setData({ memberGuideOpen: !this.data.memberGuideOpen });
  },

  // R912/R988/R1018：暂停 / 恢复 / 收回 / 删除成员（即时生效，每次请求实时查库）
  //   R988 手感修复：点确认后立刻把该行置「处理中…」并禁重复点，不再等云函数回来才动。
  //   R1018：员工离职可彻底删除（物理移出 shop.members），不再只能长期挂在列表上。
  onMemberAction(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const act = ds.act;
    const uid = ds.uid;
    if (!act || !uid || this.data.memberBusyUid) return;
    const isDelete = act === 'delete';
    wx.showModal({
      title: TERMS.memberRole.title,
      content: isDelete ? TERMS.memberRole.deleteConfirm : TERMS.memberRole.actionConfirm,
      confirmText: isDelete ? TERMS.memberRole.deleteBtn : TERMS.buttons.submit,
      cancelText: TERMS.buttons.cancel,
      confirmColor: isDelete ? '#e74c3c' : '#1e3a5f',
      success: async (r) => {
        if (!r.confirm) return;
        this.setData({ memberBusyUid: uid });
        try {
          await api.call('memberManage', { action: act, member_user_id: uid });
          await this.loadMembers();
        } catch (err) {
          api.toastError(err);
        } finally {
          this.setData({ memberBusyUid: '' });
        }
      },
    });
  },

  // 🔴 R932/R1018：会员状态条（免费版突出「开通会员能拿到什么」；会员版有效期/续费）
  //   先用缓存同步渲染（后退即时），再拉真云刷新；失败静默，不打扰其它入口。
  async loadMember() {
    try {
      const cached = wx.getStorageSync('mine_entitlement_cache');
      if (cached && typeof cached === 'object' && cached.memberText) {
        this.setData({
          memberActive: !!cached.memberActive,
          memberText: cached.memberText,
          memberSub: cached.memberSub || (PAYWALL_ENABLED ? TERMS.exp.memberOpen : TERMS.exp.memberMore),
        });
      }
    } catch (e) { /* 缓存不可用不影响主流程 */ }
    try {
      const ent = await require('../../utils/entitlement.js').fetchEntitlement();
      const active = !!(ent && ent.is_active);
      let memberText = TERMS.exp.memberFree;
      // 🔴 R935（店主 2026-12-19）：副文案要露出「怎么开通 / 怎么续费」——
      //   · 开墙时：免费 ⇒「去开通会员 ›」；会员 ⇒「续费 / 会员权益 ›」
      //   · 免费期（提审/关售卖）：不提开通，免费 ⇒「会员多拿 3 类分析 ›」；会员 ⇒「到期不扣费，数据不清空 ›」
      let memberSub = PAYWALL_ENABLED ? TERMS.exp.memberOpen : TERMS.exp.memberMore;
      if (active) {
        const d = new Date(Number(ent.expire_at) || 0);
        const ds = (d.getTime() > 0)
          ? (d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))
          : '';
        memberText = String(TERMS.exp.memberVip || '').replace('{date}', ds);
        memberSub = PAYWALL_ENABLED ? TERMS.exp.memberRenew : TERMS.exp.memberVipSub;
        // 🔴 R938：临期（≤7 天）提醒 —— 我的页状态条副文案直接说「X 天后到期」
        const dl = Number(ent.days_left);
        if (dl >= 0 && dl <= 7) {
          const tpl = PAYWALL_ENABLED ? TERMS.exp.memberExpiring : TERMS.exp.memberExpiringFree;
          memberSub = String(tpl || '').replace('{days}', String(dl));
        }
      }
      this.setData({ memberActive: active, memberText, memberSub });
      try { wx.setStorageSync('mine_entitlement_cache', { memberActive: active, memberText, memberSub, at: Date.now() }); } catch (e) { /* 静默 */ }
    } catch (e) { /* 静默：状态条保留同步初值/缓存，不空白 */ }
  },

  // G5：头像选择（新能力 chooseAvatar，不用 getUserProfile）
  onChooseAvatar(e) {
    const url = e.detail && e.detail.avatarUrl;
    if (!url) return;
    this.setData({ avatarUrl: url });
    wx.setStorageSync('user_avatar', url);
  },
  // G5：昵称输入（新能力 input type=nickname）
  onNickname(e) {
    const v = e.detail && e.detail.value;
    if (v === undefined || v === null) return;
    this.setData({ nickname: v });
    wx.setStorageSync('user_nickname', v);
  },

  // 🔴 R933：联系客服 —— 优先弹「客服微信号 + 一键复制」（不依赖 mp 后台客服人员绑定）；
  //   terms.exp.serviceWechatId 为空时回退微信原生客服会话（fail-closed toast，绝不静默）。
  onService() {
    const id = String(TERMS.exp.serviceWechatId || '').trim();
    if (id) {
      wx.showModal({
        title: TERMS.exp.serviceWechatTitle,
        content: TERMS.exp.serviceWechatBody(id),
        confirmText: TERMS.exp.serviceWechatCopy,
        cancelText: TERMS.exp.serviceWechatClose,
        confirmColor: '#1e3a5f',
        success: (r) => {
          if (r.confirm) {
            wx.setClipboardData({
              data: id,
              success: () => wx.showToast({ title: TERMS.exp.serviceWechatCopied, icon: 'none' }),
            });
          }
        },
      });
      return;
    }
    if (wx.openCustomerServiceConversation) {
      wx.openCustomerServiceConversation({
        sessionFrom: 'mine',
        fail: () => wx.showToast({ title: TERMS.exp.serviceNotOpen, icon: 'none' }),
      });
    } else {
      wx.showToast({ title: TERMS.exp.serviceNotOpen, icon: 'none' });
    }
  },

  // 🔴 R938：意见反馈落库（弹窗输入 → submitFeedback → 回执；不再只弹一句提示）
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
        api.call('submitFeedback', { content, page: 'mine', at: Date.now() }).then(() => {
          wx.showToast({ title: TERMS.exp.feedbackDone, icon: 'none' });
        }).catch((err) => api.toastError(err));
      },
    });
  },

  // R193：我的订阅 / 订单 —— 此前 pay/orders 只能从「到期提醒条 / 月列表 / 成本卡列表」进，
  //   已付费用户在「我的」里根本找不到自己的有效期与续费入口（提醒条只在快到期才出现）。
  goOrders() { wx.navigateTo({ url: '/subpkg/tools/pay/orders' }); },

  // 🔴 R932：统一「会员权益」页入口（权益清单 + 套餐 + 在线收银台；不再走私域客服开通）
  goPricing() { wx.navigateTo({ url: '/pages/plans/index' }); },

  // R193：使用指引 —— 新用户打开就是四张卡，M1 要填 40+ 字段，没有"第一次怎么用"。
  // 🔴 showModal confirmText ≤4 字符（文案已按此约束给「知道了」）。
  onGuide() {
    wx.showModal({
      title: TERMS.exp.guideEntry,
      content: TERMS.exp.guideBody,
      showCancel: false,
      confirmText: TERMS.exp.guideOk,
      confirmColor: '#1e3a5f',
    });
  },

  // C1：免责声明弹窗
  onDisclaimer() {
    wx.showModal({
      title: TERMS.exp.disclaimerLabel,
      content: TERMS.auditSafe.disclaimer,
      showCancel: false,
      confirmText: TERMS.buttons.thinkAgain || '知道了',
      confirmColor: '#1e3a5f',
    });
  },

  // 查看隐私协议
  //
  // 🔴 R688：原先是一个 `wx.showModal` **自写一段话冒充隐私协议**，且那段话有两处与实现不符：
  //   ① 写「收集昵称头像…用于账号识别与数据同步」—— 昵称头像只 `wx.setStorageSync` 存本地，
  //      全仓没有任何云函数读它们，谈不上"同步"；
  //   ② 写「不含手机号、支付信息等敏感数据」—— 我们**有**支付流水（`shop_payment_flow` /
  //      `order_refund`），这句话在发生付费后就是假的。而最该写的经营财务数据一个字没提。
  //
  //   合规路径只有一条：打开微信官方的《用户隐私保护指引》（在 mp 后台填报、微信审核）。
  //   自写文本只能作**兜底说明**，不能替代官方那份。
  onOpenPrivacy() {
    if (wx.openPrivacyContract) {
      wx.openPrivacyContract({
        fail: () => {
          // 后台尚未填报指引 / 基础库过低时会走这里 —— 不能静默失败，
          // 否则用户点「隐私协议」什么都不发生，比显示一段不完整的话更糟
          this.showPrivacyFallback();
        },
      });
      return;
    }
    this.showPrivacyFallback();
  },

  // 兜底：官方指引打不开时的说明（内容必须与实现一致，见 terms.privacyDesc）
  showPrivacyFallback() {
    wx.showModal({
      title: TERMS.exp.privacyTitle,
      content: TERMS.exp.privacyDesc,
      showCancel: false,
      confirmText: TERMS.buttons.thinkAgain || '知道了',
      confirmColor: '#1e3a5f',
    });
  },

  // 撤回授权：调 wx.requirePrivacyAuthorize? 实际「撤回」用 wx.openPrivacyContract + 引导去设置；
  // 小程序侧撤回=引导到「设置」取消隐私授权（wx.openSetting）。展示入口即可。
  onRevokePrivacy() {
    wx.showModal({
      title: TERMS.exp.privacyRevoke,
      content: TERMS.exp.privacyRevoked,
      confirmText: TERMS.exp.goSetting,
      cancelText: TERMS.buttons.cancel,
      confirmColor: '#1e3a5f',
      success(res) {
        if (res.confirm) wx.openSetting({});
      },
    });
  },

  // 注销账号（二次确认 + loading + 防重复提交 + 幂等）
  onLogout() {
    wx.showModal({
      title: TERMS.exp.logoutTitle,
      content: TERMS.exp.logoutConfirm,
      confirmText: TERMS.exp.logoutTitle,
      cancelText: TERMS.exp.cancelLogout,
      confirmColor: '#e74c3c',
      success: (r) => {
        if (r.confirm) this.doLogout();
      },
    });
  },

  async doLogout() {
    await loading.withLock(this, 'logout', async () => {
      try {
        // G6：注销为不可逆操作 → 触觉反馈
        if (wx.vibrateShort) { try { wx.vibrateShort({ type: 'medium' }); } catch (err) { /* 部分机型不支持，忽略 */ } }
        await api.call('deleteAccount', { client_request_id: 'acc_' + Date.now() });
        // 🔴 R723：导出件是**文件**、不是 storage，clearStorageSync() 清不掉。
        //   必须**先**按清单删（清完 storage 就读不到清单了），再清缓存。
        //   clearExportedFiles 内部全 try/catch，任何失败都不阻断登出。
        exportFile.clearExportedFiles();
        // 清本地缓存 + 退出
        wx.clearStorageSync();
        const app = getApp();
        if (app && app.globalData) {
          // R215：登出后会话标志必须一起清 —— 否则下次进入时 ensureShop 命中「已加载」
          //   而返回上一账号的上下文（跨账号串档）。
          app.globalData.shop_id = '';
          app.globalData.shop_name = '';
          app.globalData.shopLoaded = false;
          app.globalData.no_shop = false;
          app.globalData.noShopPrompted = false;
          // 🔴 R723（R721 台账 R3-5）：内存残留一并清，别把上一账号的口径开关/原料名带过去
          app.globalData.switches = { inventorySwitchOn: false, amortizeSwitchOn: false };
          app.globalData.pickMaterial = null;
        }
        api.say(TERMS.exp.logoutDone);
        // 🔴 R199：`pages/index/index` 已改为**底部 tabBar 页** ⇒ `wx.reLaunch` 到 tabBar 页会失败
        //   （微信限制：tabBar 页只能 `switchTab`）。登出后回首页同样用 `wx.switchTab`。
        setTimeout(() => wx.switchTab({ url: '/pages/index/index' }), 1200);
      } catch (e) {
        api.toastError(e);
      }
    });
  },

  // 🔴 R858：复制我的 ID —— 老板找客服时把它粘过去，就能定位到他。
  //   没有 ID 时只提示、不复制空串（避免他粘了个空的东西还以为发了）。
  onCopyId() {
    const id = this.data.userId || '';
    if (!id) {
      api.say(TERMS.exp.myIdUnavailable);
      return;
    }
    wx.setClipboardData({
      data: id,
      success: () => api.say(TERMS.exp.copyIdDone),
    });
  },

  onPullDownRefresh() { this.onShow().then(() => wx.stopPullDownRefresh()); },
});