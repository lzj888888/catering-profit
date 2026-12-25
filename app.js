// 批次 0 §2.11：wx.cloud.init 只允许从 config/env.js 取值（core/06 §1.3.1 铁律）。
// ❌ 禁止在此硬编码 'catering-dev' / 'catering-prod' 等环境 ID 字面量。
// 批次 7 §2.10（隐私合规硬门槛）：首次启动隐私协议弹窗 + onNeedPrivacyAuthorization 回调。
//   · 同会话最多弹 2 次，拒绝后不反复骚扰；
//   · 未同意前不调用隐私相关接口（本工具仅 wx.cloud，无手机号/位置等敏感接口）；
//   · 文案取自 miniprogram/i18n/terms.js（不硬编码）。
// 上线前适配（2026-09-18）：G4 热更新 / G7 场景值留痕 / G8 断网提示。
const env = require('./miniprogram/config/env.js');

App({
  globalData: {
    user_id: '',          // 用户 ID（云端 u_ 串；仅用于显示与售后核对，不含 openid）
    shop_id: '',          // 店铺 ID（页面首次 getShopContext 后写入；所有请求自动携带 commit）
    shop_name: '',
    switches: { inventorySwitchOn: false, amortizeSwitchOn: false },
    // 🔴 R215：店铺上下文是否**已加载过**（含「已加载但无店铺」）—— 见 utils/api.js::ensureShop。
    //   旧判据只看 shop_id 非空 ⇒ 无店铺态（no_shop）每进一页就重拉一次，且调用方无从判断
    //   「已加载但无店铺」与「还没拉过」的区别。
    shopLoaded: false,
    // 🔴 R215：无店铺态（服务端 getShopContext 出参 no_shop）—— 用户把店铺**主动删空**时的状态。
    no_shop: false,
    // R215：本次会话是否已弹过「还没有店铺」引导（避免在三个 tab 间来回切时重复打扰）
    noShopPrompted: false,
    privacyAsked: 0,      // 本会话已弹隐私协议次数（≤2，§2.10）
    launchScene: '',      // G7：启动场景值（扫码/分享/搜索进），留痕供来源归因
    updatePromptedVersion: '', // G4：本会话已提示更新的版本号（同一版本只提示一次）
  },

  onLaunch(options) {
    if (wx.cloud) {
      wx.cloud.init({ env: env.getEnv(), traceUser: true });
    } else {
      console.error('[cloud] wx.cloud 未就绪');
    }
    this.setupPrivacy();
    this.setupUpdate();     // G4
    this.setupNetwork();    // G8
    this.recordScene(options); // G7
  },
  onShow(options) {
    this.recordScene(options); // G7：每次回前台也记录（扫一扫进小程序走 onShow）
  },

  // ===== G7 · 场景值留痕（扫码/分享/搜索进，支撑来源归因）=====
  recordScene(options) {
    const scene = options && options.scene != null ? String(options.scene) : '';
    if (scene) this.globalData.launchScene = scene;
  },

  // ===== G4 · 热更新（getUpdateManager）=====
  // 有更新 → showModal 提示 → 用户确认后 applyUpdate()；
  // 不得静默强更、不得每次启动都弹（同一版本只提示一次：以 onCheckForUpdate 回调里的版本号为准）。
  setupUpdate() {
    const app = this;
    if (!wx.getUpdateManager) return; // 低版本无此 API
    const um = wx.getUpdateManager();
    um.onUpdateReady(() => {
      // 更新已下载：提示用户重启应用
      const TERMS = require('./miniprogram/i18n/terms.js').TERMS;
      const ver = (app.globalData && app.globalData.newVersion) || '';
      if (ver && ver === app.globalData.updatePromptedVersion) return; // 同版本只提示一次
      app.globalData.updatePromptedVersion = ver || 'ready';
      wx.showModal({
        title: TERMS.exp.updateTitle,
        content: TERMS.exp.updateBody,
        confirmText: TERMS.exp.updateConfirm,
        cancelText: TERMS.exp.updateCancel,
        confirmColor: '#1e3a5f',
        success: (r) => { if (r.confirm) um.applyUpdate(); },
      });
    });
    um.onCheckForUpdate((res) => {
      if (res && res.hasUpdate && res.version) {
        app.globalData.newVersion = res.version; // 供 onUpdateReady 去重
      }
    });
  },

  // ===== G8 · 断网提示（全局监听）=====
  // onNetworkStatusChange：断网时给全局提示（toast）；恢复时不打扰。
  setupNetwork() {
    if (!wx.onNetworkStatusChange) return;
    wx.onNetworkStatusChange((res) => {
      if (res && res.isConnected === false) {
        const TERMS = require('./miniprogram/i18n/terms.js').TERMS;
        wx.showToast({ title: TERMS.exp.offlineBody, icon: 'none', duration: 2000 });
      }
    });
  },

  // 隐私合规（批次 7 §2.10）：
  //   1) getPrivacySetting 判断是否需授权；
  //   2) onNeedPrivacyAuthorization 注册回调，在系统触发时弹出我们的引导弹窗；
  //   3) requirePrivacyAuthorize 主动拉起授权（首启需授权时）；
  //   4) 同会话最多 2 次；未同意不阻塞（本工具可跳过，功能按免费档展示）。
  setupPrivacy() {
    const app = this;
    // 注册系统隐私回调（组件/接口被调用时系统触发）
    if (wx.onNeedPrivacyAuthorization) {
      wx.onNeedPrivacyAuthorization((resolve) => {
        app.askPrivacy(resolve);
      });
    }
    // 首启：查询是否需要授权（有隐私接口调用史时系统返回 need）
    if (wx.getPrivacySetting) {
      wx.getPrivacySetting({
        success: (res) => {
          if (res && res.needAuthorization) app.askPrivacy(null);
        },
        fail: () => { /* 低版本/无权限时静默跳过，不阻塞启动 */ },
      });
    }
  },

  // 弹出隐私协议引导（同会话 ≤2 次；不绑定其他业务，可跳过）
  askPrivacy(resolve) {
    const app = this;
    if (app.globalData.privacyAsked >= 2) {
      // 🔴 R838：到上限也不能再谎报 agree（原实现回 disagree 是对的，这里保留并补 buttonId，
      //   让系统侧拿到一个明确值，而不是空字符串）。
      if (typeof resolve === 'function') resolve({ event: 'disagree', buttonId: 'disagree' });
      return;
    }
    app.globalData.privacyAsked += 1;
    const TERMS = require('./miniprogram/i18n/terms.js').TERMS;
    wx.showModal({
      title: TERMS.exp.privacyTitle,
      content: TERMS.exp.privacyDesc,
      confirmText: TERMS.exp.privacyAgree,
      cancelText: TERMS.exp.privacyDisagree,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (r.confirm) {
          // 🔴 R838：这里原来「先 resolve({agree}) 再顺手 requirePrivacyAuthorize({fail:()=>{}})」——
          //   等于**先向系统谎报"用户同意了"，再去真问系统**，而且真问的结果被空吞。
          //   后果（审计 §三-6 / L7-02 那条）：老板在自绘弹窗点了「同意」，接口却仍报未授权，
          //   而且他不知道为什么 —— 变成一个"我明明点了同意还是用不了"的死结。
          //   ⇒ 现在把 resolve 挂在**系统的真实结果**上：只有 requirePrivacyAuthorize 成功才回 agree。
          if (wx.requirePrivacyAuthorize) {
            wx.requirePrivacyAuthorize({
              success: () => { if (typeof resolve === 'function') resolve({ event: 'agree', buttonId: 'agree' }); },
              fail: () => { if (typeof resolve === 'function') resolve({ event: 'disagree', buttonId: 'disagree' }); },
            });
            return;
          }
          // 低版本没有该 API：只能按用户意图回，且**不谎称已授权**（无法验证就不冒充）
          if (typeof resolve === 'function') resolve({ event: 'agree', buttonId: 'agree' });
        } else if (typeof resolve === 'function') {
          resolve({ event: 'disagree', buttonId: 'disagree' });
        }
      },
      fail: () => {
        if (typeof resolve === 'function') resolve({ event: 'disagree', buttonId: 'disagree' });
      },
    });
  },

  // 供 pages 设置/读取当前店铺上下文
  setShopContext(ctx) {
    // 🔴 R858：用户 ID 也一并存 —— 「我的」页要显示它（售后凭据）。
    //   ⚠️ 只存 user_id（我们自己生成的 u_ 串），**绝不存 openid**（微信身份标识，不外显）。
    this.globalData.user_id = ctx.user_id || this.globalData.user_id || '';
    this.globalData.shop_id = ctx.shop_id || '';
    this.globalData.shop_name = ctx.shop_name || '';
    this.globalData.switches = ctx.switches || { inventorySwitchOn: false, amortizeSwitchOn: false };
    // R215：无店铺态与「已加载」标志 —— 单源写入点就在这里（页面不得各自判断）
    this.globalData.no_shop = !!ctx.no_shop;
    // R912：角色由 getShopContext 权威下发（owner | cost_clerk）；前端只做展示与首页分流，
    //       真正的安全边界在云函数 assertShopAccess（默认 owner-only）。
    this.globalData.role = ctx.role || 'owner';
    this.globalData.is_member = !!ctx.is_member;
    this.globalData.shopLoaded = true;
  },
});