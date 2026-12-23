// miniprogram/config/env.js
// 复审节点①·点4：wx.cloud.init 只允许从本文件取值（core/06 §1.3.1 铁律）。
// ❌ 禁止在业务代码硬编码环境 ID 字面量（如 'catering-dev' / 'catering-prod'）。
//
// 真实环境 ID 在「建 dev / prod 双环境」后，由云开发控制台获取并替换下方占位符：
//   dev  → 形如 catering-dev-xxxxxx（控制台给出的真实环境 ID，非短名）
//   prod → 形如 catering-prod-xxxxxx
// 注：dev 也可以是微信侧默认免费环境（ID 形如 cloud1-xxxxxx，名字不含 "dev" 字样）。
//     这种环境下云函数 initDb 走「DEV_ENV_ID 精确白名单」放行（见 initDb/collections.js 的 gate）。
// ❌ 严禁照抄规范示例里的短名 'catering-dev' / 'catering-prod'：
//    wx.cloud.init 传别名可能解析不到真实环境，导致所有云调用失败。
// 占位符 'catering-dev-xxxxxxxx' / 'catering-prod-xxxxxxxx' 仅为结构占位，上线前必须替换。
//
// 2026-09-19 加固（占位符静默回落缺口）：
//   此前 getEnv() 对「ACTIVE_ENV 指向的环境 ID 仍是占位符」没有任何防护 —— 一旦有人把
//   ACTIVE_ENV 切成 'prod' 而真实 prod 环境尚未建/ID 未填，getEnv() 会把
//   'catering-prod-xxxxxxxx' 这个不存在的环境 ID 交给 wx.cloud.init ⇒ 全站云调用失败且无告警。
//   现改为：识别占位符 ⇒ 回落 dev + console.error 醒目告警（不静默、不白屏），并提供
//   envStatus() 供启动自检与守卫读取。守卫：tools/check_env_ready.js（第 66 套件）。
//
// 🔴 R928f（R928e 三司终裁 · B 号环境策略）：
//   B 号体验版与正式版默认共用 prod ⇒ 改为「AppID + envVersion 运行时自动路由」：
//     · A 号（wx33c110dc57a9c8dc）任意版本 → dev
//     · B 号（wxe6e6e769ce2b8b57）develop / trial → btest（B 号测试环境）
//     · B 号 release → prod
//   同一份代码包：体验版自动连 test、正式版自动连 prod，**不靠上传前手改 ACTIVE_ENV**。
//   · btest 环境 ID 未填（占位符）前：B 号 develop/trial 临时回落 prod（窗口 1 用），并 console.warn；
//     李老师在 B 号控制台建好 test 环境、把 ENV_MAP.btest 换成真实 ID 后自动切到 btest。
//   · 取不到 wx.getAccountInfoSync（本地 node 守卫/单测）⇒ 回落 ACTIVE_ENV（仅本地/兼容用）。
//   · 守卫：tools/check_env_routing.js（路由表 / 防串库 / 占位符回落自证）。

module.exports = {
  ENV_MAP: {
    dev: 'cloud1-d4gphpoxy337f2a25', // 真实 dev 环境 ID（A 号「餐饮店算」；微信侧免费环境，2026-09-14 定）
    prod: 'cater-prod-d8ghfpb540d516bed', // 真实 prod 环境 ID（B 号「餐饮智算」，2026-12-03 建）
    btest: 'btest-d8g0bppi973b7d85b', // B 号测试环境（个人版 ¥19.9/月，2026-12-23 建，到期 2027-01-23）；原占位 cater-test-xxxxxxxx 系 2026-12-19 腾讯云个人版 env-d5g... 不可用回退（R942）；R966 填实
  },

  // 本地/无 wx 环境（node 守卫、单测）的兜底激活环境；小程序端运行时以 ROUTE_BY_VERSION 为准。
  ACTIVE_ENV: 'dev',

  // 🔴 R928f：AppID + envVersion 路由表（三司终裁：不手工改 ACTIVE_ENV 上传）。
  //   A 号三个版本都走 dev；B 号 develop/trial 走 btest（未建前自动回落 prod），release 走 prod。
  ROUTE_BY_VERSION: {
    wx33c110dc57a9c8dc: { develop: 'dev', trial: 'dev', release: 'dev' },
    wxe6e6e769ce2b8b57: { develop: 'btest', trial: 'btest', release: 'prod' },
  },

  // 占位符特征：环境 ID 未替换时的形态（含 xxxxxxxx，或为空/非字符串）。
  PLACEHOLDER_RE: /xxxxxxxx|^\s*$/,

  /**
   * 判断一个环境 ID 是否仍是「未配置」占位符。
   * fail-closed：无法判定（非字符串/空）一律视为占位符。
   */
  isPlaceholder(id) {
    return typeof id !== 'string' || this.PLACEHOLDER_RE.test(id);
  },

  /**
   * 解析本次应连的环境 key（'dev' | 'prod' | 'btest'）。
   * @param {{appId?:string, envVersion?:string}} [info] 可注入（守卫自证用）；缺省读 wx.getAccountInfoSync()
   *   - 能取到 AppID + envVersion 且在路由表内 ⇒ 按路由表；
   *   - 取不到（本地 node / 老基础库 / 路由表未登记）⇒ 回落 ACTIVE_ENV（fail-safe，不抛异常）。
   */
  resolveTarget(info) {
    try {
      let x = info;
      if (!x && typeof wx !== 'undefined' && wx && typeof wx.getAccountInfoSync === 'function') {
        const mp = (wx.getAccountInfoSync() || {}).miniProgram || {};
        x = { appId: mp.appId || '', envVersion: mp.envVersion || '' };
      }
      if (x && x.appId && x.envVersion) {
        const row = this.ROUTE_BY_VERSION[x.appId];
        if (row && row[x.envVersion]) return row[x.envVersion];
      }
    } catch (e) { /* 取不到版本信息 ⇒ 回落 ACTIVE_ENV */ }
    return this.ACTIVE_ENV;
  },

  /**
   * 取当前环境 ID。
   * - 目标环境已配置 ⇒ 原样返回；
   * - btest 未配置（占位符）且 B 号 develop/trial 路由到它 ⇒ 临时回落 prod + console.warn（窗口 1 用）；
   * - 其余目标环境仍是占位符 ⇒ **回落 dev 并 console.error 告警**（绝不静默把占位符交给 wx.cloud.init）。
   * 云函数内一律用 cloud.DYNAMIC_CURRENT_ENV，不引用任何环境 ID 常量（core/06 §1.3.1）。
   */
  getEnv() {
    const active = this.resolveTarget();
    const id = this.ENV_MAP[active];
    if (!this.isPlaceholder(id)) return id;
    if (active === 'btest' && !this.isPlaceholder(this.ENV_MAP.prod)) {
      console.warn('[ENV_FALLBACK] ENV_MAP.btest 尚未配置（占位符），B 号体验版/开发版临时回落 prod；建好 test 环境后请填入真实 ID');
      return this.ENV_MAP.prod;
    }
    console.error(
      '[ENV_FALLBACK] 目标环境 ' + active + ' 的环境 ID 尚未配置（占位符/缺失），已回落 dev。' +
      '上线前必须在控制台建 prod 环境并把 ENV_MAP.prod 换成真实环境 ID，否则生产数据会写入开发库。'
    );
    return this.ENV_MAP.dev;
  },

  /**
   * 环境就绪状态（供启动自检 / 守卫 / 排查使用，不影响运行时行为）。
   * @returns {{active:string, envId:string, isPlaceholder:boolean, fellBack:boolean, devReady:boolean, source:string}}
   */
  envStatus() {
    const active = this.resolveTarget();
    const raw = this.ENV_MAP[active];
    const ph = this.isPlaceholder(raw);
    const btestFallback = ph && active === 'btest' && !this.isPlaceholder(this.ENV_MAP.prod);
    return {
      active,
      envId: btestFallback ? this.ENV_MAP.prod : (ph ? this.ENV_MAP.dev : raw),
      isPlaceholder: ph,
      fellBack: ph,
      btestFallback,
      devReady: !this.isPlaceholder(this.ENV_MAP.dev),
    };
  },
};
