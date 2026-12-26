// 批次 0 §2.11：wx.cloud.init 只允许从 config/env.js 取值（core/06 §1.3.1 铁律）。
// ❌ 禁止在此硬编码 'catering-dev' / 'catering-prod' 等环境 ID 字面量。
// R978（隐私授权按需化）：首启**不弹**隐私窗，不注册 wx.onNeedPrivacyAuthorization，
//   也不在启动时调 getPrivacySetting / requirePrivacyAuthorize。
//   · 合规要求管的是「首次调用隐私接口前让用户同意」，不是「一进首页就弹」；
//   · 本工具启动路径只有 wx.cloud / 店铺账本查询，不碰剪贴板等隐私接口；
//   · 首次真正调用 wx.setClipboardData / wx.getClipboardData 等隐私接口时，微信会
//     主动弹出官方《用户隐私保护指引》一次（基础库 2.32.3+ 默认启用，无需 __usePrivacyCheck__），
//     用户同意后按官方记录放行，拒绝后 10 秒内不重复打扰；
//   · 协议查看入口保留在「我的」，欢迎卡底部亦提供「隐私说明」直开官方协议。
//   · 历史事故：原实现首启 getPrivacySetting 弹一次 → 点同意后调 requirePrivacyAuthorize
//     再触发 onNeedPrivacyAuthorization 弹第二次，且自绘 showModal 的 resolve 假报 agree-btn
//     没有对应的 <button open-type="agreePrivacyAuthorization"> 点击凭据。整体移除即为根治。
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
    launchScene: '',      // G7：启动场景值（扫码/分享/搜索进），留痕供来源归因
    updatePromptedVersion: '', // G4：本会话已提示更新的版本号（同一版本只提示一次）
  },

  onLaunch(options) {
    if (wx.cloud) {
      wx.cloud.init({ env: env.getEnv(), traceUser: true });
    } else {
      console.error('[cloud] wx.cloud 未就绪');
    }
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