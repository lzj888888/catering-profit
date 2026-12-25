// utils/api.js —— 批次 4 · 前端统一请求适配层
//
// 职责（强制执行批次 4 §强制遵守）：
//   1) 所有云函数请求自动注入 shop_id（来自 app.globalData，读 getShopContext 后设置）。
//   2) 错误统一映射后端标准错误码（经 i18n/terms.js 的 msgOf），禁止页面自造错误文案。
//   3) 金额「元→分」转换：界面单位是「元」，适配层 Math.round(元×100) 转成整数「分」number 再传，
//      ❌ 禁止把 input 字符串直接透传（云函数对非 number 一律 INVALID_PARAM）。
module.exports = {
  /**
   * 调云函数（自动注入 shop_id + 统一错误映射）。
   * @returns {Promise<object>} 解析出的 data（后端 { code:'SUCCESS', data } 已解包）
   * @throws {{code,msg}} 非 SUCCESS 时抛 { code, msg }（msg 已 i18n 映射）
   */
  async call(name, payload) {
    const app = getApp && getApp();
    // 🔴 R972 示范店 1:1：demo 模式只走本地样例后端，**绝不发云调用**（必须在 wx.cloud.callFunction 之前 return）。
    //   非 demo 模式行为逐字不变。真店数据零触碰（假 shop_id='demo_shop'，云端归属校验也兜底）。
    if (app && app.globalData && app.globalData.demoMode) {
      return require('./demo/api.js').call(name, payload);
    }
    const shopId = (app && app.globalData && app.globalData.shop_id) || (payload && payload.shop_id) || '';
    const body = Object.assign({ shop_id: shopId }, payload || {});
    let res;
    try {
      res = await wx.cloud.callFunction({ name, data: body });
    } catch (e) {
      // G8：网络不可用（云调用底层失败，如断网/超时/环境不可达）→ 区分「网络不可用」与「服务端错误」
      const terms8 = require('../miniprogram/i18n/terms.js');
      const t8 = (terms8 && terms8.TERMS && terms8.TERMS.exp) || {};
      const networkMsg = t8.networkErr || 'NETWORK_ERROR';
      const serviceMsg = t8.serviceUnavailable || 'SERVICE_UNAVAILABLE';
      const msg = (e && e.errMsg && /cloud\.callFunction:fail|ERR_NETWORK|timeout|offline/i.test(e.errMsg))
        ? networkMsg
        : ((e && e.errMsg) || serviceMsg);
      // 2026-09-20 诊断加固：「网络不可用」这个提示把真实原因吞掉了 —— 上一次真机事故里，
      // 真实原因是云函数部署漏带依赖导致容器起不来（callFunction fail），却只显示"请检查网络连接"。
      // 现在把原始 errMsg 打到 console，真机可在「开发调试/日志」里看到，不再靠猜。
      console.error('[api.call] 云调用失败:', name, '| errMsg =', (e && e.errMsg) || e);
      // 🔴 R469：**预览模式看不到 console**（只有「真机调试」能看）⇒ dev 下把原始 errMsg 直接弹出来。
      //   为什么只对 NETWORK_ERROR 弹：这正是被「网络不可用」盖住的那一类，其它错误码本就有人话文案。
      //   为什么加 envVersion 判断：release 版绝不把技术错误暴露给老板。
      try {
        const envVersion = (wx.getAccountInfoSync && wx.getAccountInfoSync().miniProgram.envVersion) || 'release';
        if (envVersion !== 'release') {
          wx.showModal({
            title: '云调用失败 · ' + name,
            content: String((e && e.errMsg) || e).slice(0, 300),
            showCancel: false,
          });
        }
      } catch (ignore) { /* 诊断弹窗失败不影响主流程 */ }
      throw { code: 'NETWORK_ERROR', msg };
    }
    const r = res && res.result;
    if (!r) {
      const terms = require('../miniprogram/i18n/terms.js');
      const msg = (terms && terms.msgOf) ? terms.msgOf('SYSTEM_ERROR') : '服务无响应';
      throw { code: 'SYSTEM_ERROR', msg };
    }
    if (r.code !== 'SUCCESS') {
      const terms = require('../miniprogram/i18n/terms.js');
      // 云函数内部抛异常时 result 形如 { error: '...' } 而非 { code, data }；
      // 此时 msgOf(undefined) 会统统显示「系统异常」，掩盖真实原因 → 打印原文供定位。
      if (r.error) console.error('[api.call] 云函数执行异常:', name, '| error =', r.error);
      const msg = (terms && terms.msgOf) ? terms.msgOf(r.code) : (r.msg || '操作失败');
      // 2026-09-25 加固：后端 `fail(code, msg)` 携带的具体 msg 此前被「code → i18n 文案」映射**整条覆盖**。
      //   实例：checkQuota 返回 {code:'SYSTEM_ERROR', msg:'配额配置缺失（plan_id=plan_free）'}
      //   ⇒ 前端只显示「系统异常，请稍后重试」，且 r.error 为空 ⇒ 连上一条 console.error 都不触发
      //   ⇒ 真机事故时排障信息归零（本次「点新增菜品报系统异常」即被此掩盖）。
      //   此处**不改 UI 文案口径**（仍统一走 msgOf/i18n），只把后端原始 msg 落日志供真机调试查看。
      if (r.msg && r.msg !== msg) {
        console.warn('[api.call] 后端原始 msg:', name, '| code =', r.code, '| msg =', r.msg);
      }
      throw { code: r.code || 'SYSTEM_ERROR', msg };
    }
    return r.data || {};
  },

  /** 元（字符串/数字）→ 分（number）整数。input 值是字符串、界面单位是元。 */
  // 🔴 R298（B2）：十进制安全 —— 原式 `Math.round(n * 100)` 对 x.xx5 会**少进 1 分**
  //   （1.005→100 真值 101），而输入框 `type="digit"` 不拦三位小数、handler 又原样存字符串
  //   ⇒ **可达**。两位小数穷举 100 万点零漂移，故本修法不改日常行为。
  //   ⚠️ 与云端单源 `cloudfunctions/common/money.js::yuanToFen` **必须同款**
  //   （差异：本端非数/负数 ⇒ 0（fail-soft）；云端非数 ⇒ 抛 INVALID_PARAM（fail-closed）。
  //   该差异**仅在非法输入域**，合法输入域两份必须逐点等价 —— 守卫 B 组专钉这条）。
  yuanToFen(yuanInput) {
    const n = Number(yuanInput);
    if (!isFinite(n) || n < 0) return 0;
    return Math.round(Number((n * 100).toFixed(10)));
  },

  /** 分 → 展示字符串（如 2200000 → "22000.00"）。仅展示，不参与任何计算。 */
  fenToYuan(fen, digits) {
    const v = (Number(fen) || 0) / 100;
    const d = digits === undefined ? 2 : digits;
    return v.toFixed(d);
  },

  /** 方案内：分 → 展示元（月核算大额用整数展示，如 916000 → "9160"）。 */
  fenToYuanInt(fen) {
    return String(Math.round((Number(fen) || 0) / 100));
  },

  /**
   * 确保店铺上下文已加载（首次进入拉 getShopContext 写入 globalData）。
   * 页面 onShow 调用；返回 ctx（含 shop_id / shop_name / switches）。
   */
  async ensureShop() {
    const app = getApp && getApp();
    const g = (app && app.globalData) || {};
    // 🔴 R215：判据由「shop_id 非空」改为「本次会话是否已加载过」——
    //   无店铺态（no_shop，用户把店删空）的 shop_id **恒为空**，旧判据把它当成「还没拉过」，
    //   于是每进一页就重发一次 getShopContext，且调用方拿不到「已加载但无店铺」这个事实。
    //   标志由单源 app.setShopContext 写入。
    if (g.shopLoaded) return app.globalData;
    const ctx = await this.call('getShopContext', {});
    if (app && app.setShopContext) app.setShopContext(ctx);
    return ctx;
  },

  /** 展示后端标准错误（已 i18n 映射）；供 catch 统一调用 */
  // 🔴 R384/R392：**所有"要给人看的一句话"都从这里出去**。
  //   showToast 只显示约两行（≈14 字），长文案会被截断——而提示的价值全在"后面那半句"
  //   （「已提交注销申请，我们将于 15 个工作日内…」被切成「已提交注销申请，我们将于…」= 关键信息没了）。
  //   ⇒ 超过 14 字走 showModal（单按钮，读完就关）。
  //   ⚠️ 页面里**直接调 wx.showToast** 会绕过这条规则：R392 已把 4 处长文案改走本函数。
  say(msg, opt) {
    const text = String(msg == null ? '' : msg);
    const long = text.length > 14;
    const modalTitle = (opt && opt.title) || '提示';
    if (long) {
      wx.showModal({ title: modalTitle, content: text, showCancel: false, confirmText: '知道了' });
      return;
    }
    wx.showToast({ title: text, icon: 'none' });
  },

  toastError(e) {
    // 🔴🔴 R914（真机血案复盘）：**前端 JS 抛错**（TypeError 之类）也会流到这里，
    //   而这类错误**没有 code** ⇒ `(e && e.msg)` 为空 ⇒ 一律显示「系统异常，请稍后重试」。
    //   本次「打开菜单分析就报系统异常」的真因是 `TT.decRestText is not a function`，
    //   一句「系统异常」把它盖了整整几轮排查（连云端日志都显示 SUCCESS，看前端像见鬼）。
    //   ⇒ 两条处置，都不改老板看到的文案：
    //     ① 开发期（非 release）把**原始 message/stack** 弹出来 —— 预览模式看不到 console，
    //        不弹就等于没有（R469 同源教训：真实原因被"网络不可用"吞掉那次）。
    //     ② 任何环境都往 console.error 打一条带栈的日志（真机调试/日志可查）。
    const raw = String((e && (e.stack || e.message)) || (e && e.msg) || e || '');
    if (!(e && e.code)) {
      try { console.error('[api.toastError] 收到无 code 的异常（多为前端 JS 抛错）:', raw.slice(0, 2000)); } catch (i) { /* ignore */ }
      try {
        const envVersion = (wx.getAccountInfoSync && wx.getAccountInfoSync().miniProgram.envVersion) || 'release';
        if (envVersion !== 'release' && raw) {
          wx.showModal({
            title: '页面出错（开发期可见）',
            content: raw.slice(0, 300),
            showCancel: false,
            confirmText: '知道了',
          });
          return;
        }
      } catch (i2) { /* 诊断弹窗失败不影响主流程 */ }
    }
    const terms = require('../miniprogram/i18n/terms.js');
    const fallback = (terms && terms.msgOf) ? terms.msgOf('SYSTEM_ERROR') : '操作失败';
    this.say((e && e.msg) || fallback, { title: '操作没成功' });
  },
};