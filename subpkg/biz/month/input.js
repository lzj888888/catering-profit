// subpkg/biz/month/input.js —— 批次 4/8 · M1 收入/费用/食材消耗录入页
//
// ⚠️ 计算下沉：金额一律「元」界面输入 → 适配层 Math.round(元×100) 转「分」number 传后端；
//   大类金额由云函数按细项汇总（saveLedger/validate cleanItems），前端不汇总、不重算。
// ⚠️ A1/A2（批次 8）：收入/费用为「大类 → 二级细项」两级结构；
//   每大类默认单行（细项名可空 = 整类总额），可展开添加多行细项（新增/删除）。
// ⚠️ 归档守卫：is_archive=true → 全字段只读；归档后 7 天内补录需二次确认 + archive_override=true。
// ⚠️ AD-10/AD-23：onHide 自动存草稿（wx.setStorageSync），返回自动回填，不静默丢数据。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
// R419：金额输入可读性判定（详见 review/NOTE_2026-10-21_R419_M1金额体检.md）
const ss = require('../../../utils/shopSwitcher.js');   // R443：草稿必须按店隔离
const AmountInput = require('../../../utils/amountInput.js');
const { normalizeDineRows, markFixedRows } = require('../../../utils/dineChannels.js');
const { completionOf } = require('../../../utils/entryCompletion.js');   // R578 / #101 完成度（零采集）
// 🔴 R896nzz：外卖分项/粘贴/配平已删，这里只剩「已填 N / M 个平台」这句文案模板。
const { filledLabel } = require('../../../utils/takeaway.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// 🔴 R299：出参 `truncated` 的可见降级（单源）
const dh = require('../../../utils/dataHealth.js');

const DRAFT_KEY = 'draft_month_input_';
// 堂食录入模式（快速 / 分项）**仅存本地**，不动后端契约；换设备或清缓存回默认，默认值由数据推断
const DINE_MODE_KEY = 'dine_mode_';

// 🔴 R606：行级稳定键（wx:key 必须稳定唯一，禁用 index）。
//   多行录入时 `wx:key="index"` 会让原生 <input> 在每次 setData 重渲染后身份错位 ⇒
//   表现为「第一行能填、下面的框填不进 / 输入即丢」（见 miniprogram-page-review 模式2）。
//   此处装配时一次性写入 `rid`；updateRow 走 Object.assign 会保留它，故跨次键入稳定。
//   用「会话前缀 + 自增序号」保证：会话内唯一、跨会话（含已落库行回填）不重号。
const _ridPrefix = 'k' + Date.now().toString(36) + '_';
let _ridSeq = 0;
function ensureRid(r) {
  if (r && r.rid === undefined) {
    const o = Object.assign({}, r);
    o.rid = _ridPrefix + (++_ridSeq);
    return o;
  }
  return r;
}
// R85：外卖录入模式（快速 / 分项），同堂食约定（仅存本地；默认按数据推断）
const TAKEOUT_MODE_KEY = 'takeout_mode_';
// round109：外卖分组的**展开状态**记忆键（仅存本地）。
//   李老师真机：「外卖那个一直是全部显示全部的状态，可以把外卖也做成折叠吗？」
//   ⇒ 默认**折叠**（外卖满屏 2~3 个平台 × 三框，占地方）；展开过一次就记住，下次进来保持。
//   ⚠️ 与 TAKEOUT_MODE_KEY 分开存：一个是「怎么填」（快速/分项），一个是「看不看」（展开/折叠），
//      两件事。合在一个键里会让「切模式」误改「展开状态」（口径串味）。
const TAKEOUT_FOLD_KEY = 'takeout_fold_';
// round217：保存前「缺项软提示」的"该月已提示过"记忆键（仅存本地）。
//   ⚠️ 与草稿/模式键一样只存本地：换设备会再提示一次 —— 可接受（提示是软的，不阻断保存）。
const MISS_WARN_KEY = 'miss_warn_';
// 🔴 R903：`INPUT_MODE_KEY` 已删 —— 新手/老手模式移除（李老师 2026-12-10 第三问），
//   连带 input_mode_* 的本地记忆读写一起去掉。老用户本地残留的这个键不再被读，无副作用。

Page({
  data: {
    // R419：读不成数字的金额行数（>0 时页面顶部提示；只提示不改数）
    badAmountCount: 0,
    // 🔴 R899d：读不成金额的**具体格子**与原因（key = `${组}-${行}`），用于就地描红 + 框下小字。
    //   原来只有汇总数字，老板得在 12 个框里自己找 —— 那正是「怕填错、所以慢」的根源。
    incBad: {},
    expBad: {},
    directBad: '',
    t: {
      title: TERMS.inputPage.title,
      // R419：金额栏读不成数字的提示（与 M2 测算页共用 TERMS.ui 里的同一句）
      amountBadTip: TERMS.ui.amountBadTip,
      incomeTitle: TERMS.ledger.incomeTitle,
      expenseTitle: TERMS.ledger.expenseTitle,
      // R494b/c：费用区「- 删除细项」开关（与「+ 添加细项」并排，删完自动收起）
      expenseDelItem: TERMS.ledger.expenseDelItem,
      // R496（2026-10-25）：收入侧套用同一套 —— 其他收入组叫「细项」、堂食组叫「渠道」（两者不是一回事）
      incomeDelItem: TERMS.ledger.incomeDelItem,
      delModeExit: TERMS.ledger.delModeExit,   // R902：删除态时按钮改显示「退出删除」
      incomeDelChannel: TERMS.ledger.incomeDelChannel,
      carryBtn: TERMS.ledger.carryBtn,
      carryOverwrite: TERMS.ledger.carryOverwrite,
      carryEmpty: TERMS.ledger.carryEmpty,
      carryDone: TERMS.ledger.carryDone,
      income: TERMS.ledger.income,          // [{category,label,items:[...]}]
      expense: TERMS.ledger.expense,        // [{category,label,items:[...]}]
      subItem: TERMS.ledger.subItem,
      subItemPh: TERMS.ledger.subItemPh,
      addSubItem: TERMS.ledger.addSubItem,
      // round189：常规科目预置 + 上月复制（⚠️ wxml 用到的每个 t.<键> 都必须在此映射，
      //   否则取到空串 ⇒ 静默空白 —— guard `check_page_terms` P2-1 就是守这条）
      copyPrevBtn: TERMS.ledger.copyPrevBtn,
      copyPrevNone: TERMS.ledger.copyPrevNone,
      recurringHint: TERMS.ledger.recurringHint,
      needCheck: TERMS.ledger.needCheck,
      fixedTag: TERMS.ledger.fixedTag,
      // T4b（round97）：预设项选择面板文案（页面零硬编码 ⇒ 必须在此映射，否则 wxml 取到空串）
      presetPickTitle: TERMS.ledger.presetPickTitle,
      presetPickCustom: TERMS.ledger.presetPickCustom,
      presetPickEmpty: TERMS.ledger.presetPickEmpty,
      delSubItem: TERMS.ledger.delSubItem,
      amount: TERMS.ledger.amount,
      incomeHint: TERMS.ledger.incomeHint,   // E1
      expenseHint: TERMS.ledger.expenseHint, // E1
      // E2（批次 8c）：每类「包括 / 不包括」+ 顶部填写口径折叠块
      fillGuideTitle: TERMS.ledger.fillGuideTitle,
      fillGuide: TERMS.ledger.fillGuide,
      // round108 修复（同族病：**wxml 用了、t 里没映射 ⇒ 渲染成空串**）：
      //   下面 4 个键 input.wxml 一直在用，却从来没映射进来 —— 术语本体一直在 TERMS.ledger 里。
      //   症状：「怎么填？点开看口径」/「收起口径」的引导文字变空白、小计后缀（「食材合计」的「合计」）
      //   与预设项提示前缀（「还没加的有：」）消失。守卫 check_page_terms 已补上防复发。
      // R234/J1：通用「行内提示折叠」引导语（R906 起不再有独立的「口径」入口）
      // R907：M1 不再用通用的「怎么填？点开看说明」——四处折叠入口已各自命名（段级/从哪抄/推广费/一次性投入）。
      //   该键仍被菜品卡片页使用，故 terms 里保留。
      hintFoldSection: TERMS.ledger.hintFoldSection,     // R906：段级口径标签（原与组内同名）
      hintFoldCopyFrom: TERMS.ledger.hintFoldCopyFrom,   // R906：从收银系统哪儿抄
      hintFoldPromoFrom: TERMS.ledger.hintFoldPromoFrom, // R907：推广费从哪儿扣
      hintFoldAsset: TERMS.ledger.hintFoldAsset,         // R907：一次性投入怎么算
      hintFoldHide: TERMS.ledger.hintFoldHide,
      classTotalSuffix: TERMS.ledger.classTotalSuffix,
      // R900：组头「怎么填」入口文案（注释从逐行占位改为组级展开）
      itemNoteShow: TERMS.ledger.itemNoteShow,
      itemNoteHide: TERMS.ledger.itemNoteHide,
      amountPh: TERMS.ledger.amountPh,   // R900：单行行的金额框 placeholder
      presetHintPrefix: TERMS.ledger.presetHintPrefix,
      // 核算方式（2026-09-20：库存 / 摊销开关从店铺设置页迁入本页，就地二选一）
      cmSecTitle: TERMS.calcMethod.secTitle,
      cmSecHint: TERMS.calcMethod.secHint,
      cmConsumeTitle: TERMS.calcMethod.consumeTitle,
      cmConsumeDirect: TERMS.calcMethod.consumeDirect,
      cmConsumeDirectDesc: TERMS.calcMethod.consumeDirectDesc,
      cmConsumeInv: TERMS.calcMethod.consumeInv,
      cmConsumeInvDesc: TERMS.calcMethod.consumeInvDesc,
      cmConsumeDirectField: TERMS.calcMethod.consumeDirectField,
      cmConsumeDirectHint: TERMS.calcMethod.consumeDirectHint,
      cmConsumeInvGo: TERMS.calcMethod.consumeInvGo,
      cmConsumeInvEmpty: TERMS.calcMethod.consumeInvEmpty,
      cmConsumeInvHint: TERMS.calcMethod.consumeInvHint,
      // round107：「一次性投入」段 —— 二选一卡片整块删除（那对选项写的是 shop 级 amortize_switch，
      //   结构上排除了「本月既有一笔摊销、又有几笔小额一次算清」）。现在只留：口径说明 + 两行摘要 + 一个入口。
      cmAssetTitle: TERMS.calcMethod.assetTitle,
      cmAssetHint: TERMS.calcMethod.assetHint,
      cmAssetGo: TERMS.calcMethod.assetGo,
      cmAssetSumEmpty: TERMS.calcMethod.assetSumEmpty,
      // A13/A19：经营客流三字段（全部选填）
      trTitle: TERMS.traffic.title,
      trHint: TERMS.traffic.hint,
      trThisMonth: TERMS.traffic.thisMonth,
      trThisMonthPh: TERMS.traffic.thisMonthPh,
      trOld: TERMS.traffic.oldCustomer,
      trOldPh: TERMS.traffic.oldCustomerPh,
      trMember: TERMS.traffic.memberSales,
      trMemberPh: TERMS.traffic.memberSalesPh,
      // R977：本月在岗人数（只算人效；面积在店铺设置）
      staffTitle: TERMS.inputPage.staffTitle,
      staffLabel: TERMS.inputPage.staffLabel,
      staffPh: TERMS.inputPage.staffPh,
      staffHint: TERMS.inputPage.staffHint,
      save: TERMS.buttons.save,
      archiveReadonly: TERMS.inputPage.archiveReadonly,
      graceNote: TERMS.inputPage.graceNote,
      saveArchiveOverride: TERMS.inputPage.saveArchiveOverride,
      confirmGraceSave: TERMS.inputPage.confirmGraceSave,
      confirmLocked: TERMS.inputPage.confirmLocked,
      // 堂食录入模式（2026-09-21 李老师拍板 · 方案 A 严格互斥）
      dmSecTitle: TERMS.ledger.dineMode.secTitle,
      dmFast: TERMS.ledger.dineMode.fast,
      dmFastDesc: TERMS.ledger.dineMode.fastDesc,
      dmDetail: TERMS.ledger.dineMode.detail,
      dmDetailDesc: TERMS.ledger.dineMode.detailDesc,
      dmFastField: TERMS.ledger.dineMode.fastField,
      dmFastHint: TERMS.ledger.dineMode.fastHint,
      dmDetailHint: TERMS.ledger.dineMode.detailHint,
      dmSumLabel: TERMS.ledger.dineMode.sumLabel,
      dmSumAutoHint: TERMS.ledger.dineMode.sumAutoHint,
      dmAddChannel: TERMS.ledger.dineMode.addChannel,
      dmChannelPh: TERMS.ledger.dineMode.channelPh,
      // round108 修复：渠道金额输入框的 placeholder（「填金额（元）」）此前取到 undefined ⇒ 空白
      dmAmtPh: TERMS.ledger.dineMode.amtPh,
      // ===== 外卖段（R897 收敛：只留真正渲染的 6 个键）=====
      // 🔴 R897：原先这里映射了 40 个外卖键，其中 34 个对应的 UI（快速/分项切换、商品总价/打包费/补贴
      //   三框、有效订单数、单均、账单配平、自动带出、gross 轨道）在 R896nzz 已整体删除，
      //   wxml 里一个都没渲染 —— 属于「界面上看不见、但读代码以为功能还在」的假象来源。
      //   ⚠️ 只删**映射**，terms.js 里的历史键保留（有守卫按键名读它们，且删了也不减包体）。
      //   现在真正渲染的只有：口径句 / 金额占位 / 合计标签 / 折叠空态 / 推广费取数路径（费用侧用）。
      twNetHint: TERMS.ledger.takeawayMode.netHint,
      twNetPh: TERMS.ledger.takeawayMode.netPh,
      twTotalLabel: TERMS.ledger.takeawayMode.totalLabel,
      twFoldEmpty: TERMS.ledger.takeawayMode.foldEmpty,
      cancel: TERMS.ledger.cancel,
      twPromoPathLabel: TERMS.ledger.takeawayMode.promoPathLabel,
      twPromoPathHint: TERMS.ledger.takeawayMode.promoPathHint,
      twExpandFill: TERMS.ledger.takeawayMode.expandFill,   // R906：折叠态「展开填写」按钮
      expenseItemNotes: TERMS.ledger.expenseItemNotes || {},
      cur: '¥',
      loading: TERMS.ui.loading,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
    },
    // 🔴 R903：新手/老手模式已移除（李老师 2026-12-10 第三问）——
    //   现在 7 组全部渲染，非核心组默认折叠由 initGroups 的 expanded:false 表达，
    //   不再需要 inputMode / showMore 两个状态位。
    // R494b（2026-10-25）：本组删除态 = 组下标；-1 = 全关（默认）。
    //   为什么用下标而不是布尔：删除键与「+ 添加细项」并排（李老师要求），若用全局布尔，
    //   点任一组就会让**四组同时**冒出一片 ×，反而更乱 ⇒ 只让当前这一组进入删除态。
    //   默认态仍不渲染任何 × ⇒ 上滑/敲空白/滚屏都碰不到删除键；点 × 还有 wx.showModal 二次确认。
    expenseEditGi: -1,
    // R496（2026-10-25）：收入侧同一套（组下标，-1 = 全关）。与费用侧**各用各的下标** ⇒
    //   在某组开删除态不会牵连另一侧；删掉一行后按 kind 只收起对应那一侧。
    incomeEditGi: -1,
    month: '',
    isArchive: false,
    archivedAtMs: 0,
    inGrace: false,            // 归档后 7 天内
    readOnly: false,           // 归档且超宽限 → 硬锁
    staffCount: '',            // R977：本月在岗人数（选填，算人效）
    // A2：每大类一组细项行 rows: [{ subItem, amountYuan }]；expanded 控制该大类展开
    // R578 / #101：核心 4 组（堂食/外卖/运营/人工）的完成度 —— 本地算，零采集
    entryCompletion: null,
    incomeGroups: [],          // [{ category, label, items(模板), expanded, rows }]
    expenseGroups: [],
    fillGuideOpen: false,      // E2：顶部「填写口径」折叠块（默认收起）
    // R234/J1：行内提示折叠状态（key = wxml 里写死的字面量；缺键 = 收起）。
    //   🔴 默认空对象 ⇒ **一切默认收起**，与 scope 的「默认收起」保持一致观感。
    //   ⚠️ 只放**展示态**，不参与任何计算、不入库、不进快照（切月不串状态）。
    hintFold: {},
    // round189：上月一键复制（prevHasData = 上月有没有账；没账 ⇒ 走首月常规科目预置）
    prevMonth: '',
    prevHasData: false,
    copyBannerOn: false,
    copyBannerText: '',
    recurringOn: false,        // 首月已铺常规科目 ⇒ 顶部给一句说明
    dineMode: 'fast',          // 堂食录入模式：'fast' | 'detail'（严格互斥；方案 A）
    dineDetailRows: [],        // 分项行**快照**：切到快速前保留，切回分项时原样恢复（防 round-trip 丢值）
    dineSumYuan: '0.00',       // 分项模式：各渠道相加**自动算出**（预计算，WXML 不支持方法调用）
    takeoutSumYuan: '0.00',    // 外卖收入合计（预计算；按模式取数：快速=Σ平台单值 / 分项=Σ小计）
    takeoutFilledText: '',     // 「已填 N / M 个平台」预计算串（WXML 不支持方法调用）
    //   ⚠️ 为什么不用 wxml 直接渲染 g.rows：两种模式的金额**不在同一处**
    //      （快速 = groups.rows[].amountYuan；分项 = takeoutDetailRows[].subtotal），
    //      分项模式下 g.rows 是切模式时的旧值 ⇒ 折叠起来会显示过期数字（口径串味）。
    //      所以由 js 按**当前模式**取数、预计算好再交给 wxml（WXML 不支持方法调用）。
    takeoutFoldRows: [],       // [{name, amt}] —— 仅含有金额的平台，按平台顺序
    takeoutAnyFilled: false,   // 一行都没填 ⇒ 折叠态显示 twFoldEmpty 占位
    // T4b（round97）：费用段「+ 添加细项」的预设项选择面板（清单每次打开现算 = 该类预设 ∖ 已有行名）
    presetPick: { open: false, kind: '', gi: 0, list: [] },
    directConsumeYuan: '',
    // A13/A19（2026-11-05）：经营客流三字段（**全部选填**）。'' = 没填 ⇒ 提交 null（不是 0）：
    //   「这个月一个客人都没有」和「这个月没填」是两句完全不同的话，用 0 兜底会把后者说成前者。
    // 核算方式（就地二选一）：真值以服务端 switches 为准；改动即时写库，失败回滚
    inventoryOn: false,
    invSummary: '',
    // round107：「一次性投入」两行摘要 —— ① 本月一次算清（lumps）② 本月分月摊（assets）。
    //   两行都由 getAmortSchedule 出参拼文案，空串 = 该行不显示。
    assetSummaryLump: '',
    assetSummaryAmort: '',
    // 切换口径时必须把店铺名/备注原样回传：saveShopSetting 对未传字段归一 '' 并写库
    shopName: '',
    shopRemark: '',
    shopBaseLoaded: false,
    loading: true,
    // 🔴 R299：取数是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
  },

  // 🔴 R299：任一取数出参 truncated 都置 true（只升不降，避免后台摘要刷新把可见降级擦掉）
  markTruncated(res) {
    const tr = this.data.truncated || dh.isTruncated(res);
    if (tr !== this.data.truncated) this.setData({ truncated: tr });
  },

  onLoad(q) {
    const month = (q && q.month) || ui.nowMonth();
    // R903：不再读 inputMode（模式已移除）
    // 切月/重进一律退出删除态：避免上次留下的「可删」状态跨月串台
    this.setData({ month, expenseEditGi: -1, incomeEditGi: -1 });
    this.initGroups();
    this.load();
  },
  /**
   * 🔴 R443b：草稿回填（**必须可重复调用**）。
   *   为什么抽成方法：冷启动时 `onShow` 早于 `load()` 里的 `await api.ensureShop()`
   *   ⇒ 此刻 `globalData.shop_id` 仍是 '' ⇒ 判据 `draft.shop_id === currentShopId()` 必然不等
   *   ⇒ 真草稿不恢复；更糟的是随后 `onHide` 用 `shop_id:''` 写盘，把真草稿覆盖掉（★数据丢失）。
   *   ⇒ 两个调用点：① onShow（热返回，shop_id 已就绪）② load() 末尾（ensureShop + 装配完成之后）。
   *   幂等：无店铺 / 不匹配 / 已保存 三个判据都在这里，重复调用无副作用。
   */
  applyDraftFromStorage() {
    const sid = ss.currentShopId();
    if (!sid) return;   // 店铺上下文未就绪 ⇒ 什么都不做（等 load 末尾再调，绝不用空店覆盖）
    const draft = wx.getStorageSync(ss.shopKey(DRAFT_KEY + this.data.month));
    // 🔴 草稿必须属于**当前店铺**：切店后老草稿仍躺在本地，若照读 ⇒ 把 A 店填了一半的数
    //   当 B 店的初始值，老板一点保存就把 A 店数据写进 B 店账本（跨店污染，事后难查）。
    if (!draft || this.data.saved || draft.shop_id !== sid) return;
    // 🔴 R897 P0（李老师真机 2026-12-10：「外卖这块体现的还是两个，不是4项」）：
    //   原先这里把 draft.incomeGroups / expenseGroups **整组原样 setData** —— 绕过了
    //   `decorateRows` 这个唯一装配口。后果：本地草稿是**旧版**（外卖只有 2 行）时，
    //   草稿一覆盖，页面就永远是 2 行，`rebuildFromItems` 铺的 4 行当场被冲掉。
    //   比"上次没修好"更隐蔽：桩真跑 initGroups / rebuildFromItems 两条路径都是 4 行、门禁全绿，
    //   只有真机带草稿才复现 —— 因为真机上一定存着上一版留下的旧草稿。
    //   ⇒ 草稿里的每一组都必须**重新过装配口**（见 rehydrateGroups）。
    this.setData({
      incomeGroups: draft.incomeGroups ? this.rehydrateGroups(draft.incomeGroups, TERMS.ledger.income) : this.data.incomeGroups,
      expenseGroups: draft.expenseGroups ? this.rehydrateGroups(draft.expenseGroups, TERMS.ledger.expense) : this.data.expenseGroups,
      directConsumeYuan: draft.directConsumeYuan !== undefined ? draft.directConsumeYuan : this.data.directConsumeYuan,
      staffCount: draft.staffCount !== undefined ? draft.staffCount : this.data.staffCount,
      dineDetailRows: draft.dineDetailRows ? draft.dineDetailRows.map((r) => ({ subItem: r.subItem || '', amountYuan: r.amountYuan || '', fixed: !!r.fixed, note: r.note || '' })) : this.data.dineDetailRows,
    });
    this.syncTakeoutSum();   // R119：两种模式都要重算（快速模式的合计取自 groups）
  },

  onShow() {
    // AD-10/AD-23：回来回填草稿（仅当本页还有未保存内容时）—— 冷启动那次由 load() 末尾兜底
    this.applyDraftFromStorage();
    // round104：从「库存盘点 / 摊销」子页返回时，按钮下面那行摘要必须重读 ——
    //   invSummary / 两行投入摘要（assetSummaryLump / assetSummaryAmort，round107 前身是 assetSummary）
    //   原来只在 load()（= onLoad）里算 ⇒ 返回后恒显旧数字
    //   （李老师实机反馈 2026-09-23：「去填库存盘点」下面那行不变）。
    //   ⚠️ 首次 onShow 紧跟 onLoad，load() 已经拉过 ⇒ 用 _shown 跳过，省一次云调用。
    // 🔴 R594：完成度是**纯本地计算**（不碰云），所以无条件算 —— 首次 onShow 也要，
    //   否则冷启动第一屏永远没有引导卡。`_shown` 那道跳过只为省**云调用**，不该连累它。
    this.refreshCompletion();
    if (this._shown) this.refreshCalcSummaries();
    this._shown = true;
  },
  onHide() {
    // AD-10：自动存草稿（含已录入值）
    // 🔴 R443b：**拿不到店铺就不写盘**。冷启动未选店时 shop_id 为 ''，
    //   照写会用"空店草稿"覆盖真草稿（老板退出那一刻 ensureShop 可能还没完成 ⇒ 数据白丢）。
    const sid = ss.currentShopId();
    if (!sid) return;
    wx.setStorageSync(ss.shopKey(DRAFT_KEY + this.data.month), {
      shop_id: sid,   // R443：切店后不得回填到别的店
      incomeGroups: this.data.incomeGroups,
      expenseGroups: this.data.expenseGroups,
      directConsumeYuan: this.data.directConsumeYuan,
      staffCount: this.data.staffCount,
      dineDetailRows: this.data.dineDetailRows,
    });
  },

  // A2：按模板初始化大类组（每类默认单行：细项名空 = 整类总额）
  // 🔴 R304：原 `showRows` 槽已**整体删除**（13 处赋值、**零消费者**）。它是未装饰的 raw，丢 fixed/tag ——
  //   R297 的 M1-B1 修法**曾因改读它引入静默语义回归**而门禁全绿（同族病）。渲染直接用 `rows`（已装饰、折叠与否在 wxml 侧用 expanded 判断）。
  // E2：每类带一句 scope（包括 / 不包括），来源 i18n（incomeScope / expenseScope），页面不写死文案
  initGroups() {
    // ⚠️ round102：先建出**页面对象**再装配 rows —— decorateRows 会往 g 上挂只读派生字段
    //   （unused / mkPlatAfterRi），若把 terms 单源元素直接传进去会污染单源。
    // round217：第三个参数标记「这一组的细项要不要挂行内说明」——费用侧传 `TERMS.ledger.expenseItemNotes`
    //   （只取真假，不把整张表塞进 data），收入侧不传。⚠️ 之所以挂到 g 上而不是在各条 setData 路径各补一次：
    //   `decorateRows` 是行的**唯一装配口**，初始化 / 读回 / 复制上月 / 加行 / 删行 / 铺常规科目六条路径都过它。
    const mk = (defs, scopeMap, notesMap) => defs.map((d) => {
      // 🔴 R896nzz：外卖组铺全平台（原来只给一行空，老板看不到京东/其他外卖在哪）
      const raw = d.category === 'takeaway'
        ? (d.items || []).map((n) => ({ subItem: n, amountYuan: '' }))
        : [{ subItem: '', amountYuan: '' }];
      const g = {
        category: d.category, label: d.label, items: d.items || [],
        core: !!d.core,     // P0#3：核心组标记（来自 terms 单源），新手模式折叠非核心组
        scope: (scopeMap || {})[d.category] || '',
        // R906：`scopeOpen` 已删 —— 口径不再是独立折叠块，跟组头「怎么填」的 notesOpen 走。
        expanded: false,
        notesOn: !!notesMap,   // round217：该组细项挂不挂行内说明（收入组 false ⇒ decorateRows 里天然 no-op）
        notesOpen: false,      // R900：组头「怎么填」默认收起（口径说明不占行）
        rows: [],
      };
      g.rows = this.decorateRows(g, raw);
      return g;
    });
    this.setData({
      incomeGroups: mk(TERMS.ledger.income, TERMS.ledger.incomeScope),
      expenseGroups: mk(TERMS.ledger.expense, TERMS.ledger.expenseScope, TERMS.ledger.expenseItemNotes),
    });
  },

  // E2：顶部「填写口径」折叠块开关
  onToggleFillGuide() {
    this.setData({ fillGuideOpen: !this.data.fillGuideOpen });
  },

  // R234/J1：**通用「行内提示折叠」开关**（一个 handler 服务全部 16 处，不逐处写方法）。
  //   为什么这么做：逐处写 16 个方法 ⇒ 16 个可被改坏的点、没有判据守得住；
  //   单一 handler + `data-key` ⇒ 折叠状态集中在 `hintFold` 一个 map 里，
  //   新增位置只是往 map 里加一个键，**不新增代码路径**（本仓「减数量非增代码」的一贯做法）。
  //   ⚠️ key 由 wxml 侧写死字面量（如 `data-key="incomeHint"`），js 侧不推导 —— 避免第二套命名真相源。
  //   ⚠️ 与 `onToggleFillGuide` 并存不冲突：两者管两块不同的折叠，语义不重叠。
  onToggleHintFold(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    if (!key) return;                       // 无 key ⇒ 静默返回（不误翻别人的状态）
    const cur = this.data.hintFold || {};
    const next = Object.assign({}, cur);
    next[key] = !cur[key];
    this.setData({ hintFold: next });
  },

  // ===== round189 · 常规科目预置 + 上月一键复制 =====
  // 设计要点（为什么这样最省）：`getLedger` 本来就支持**任意 month**（云端按 month 查账单），
  //   ⇒ 「复制上月」**不用改云端一行**：再调一次 getLedger、传上月月份即可。
  //   （这条正是「先穷举入参变换，再考虑改引擎」：引擎零改动 ⇒ 无副本同步、无契约变更、锚点零漂风险。）
  // 🔴 三条边界：
  //   ① 只复制 income / expense 细项 —— **库存期初 / 摊销 / 一次性投入一律不碰**
  //      （期初已有 round103 自动结转，重复带入会打架；资产跨月复制 = 重复算钱）；
  //   ② 只预置「行」，**金额一律留空** —— 与 M2「参考金额只作 placeholder」同一条纪律：**系统绝不替老板编数**；
  //   ③ fixed（房租一类月月不变）沿用不标待核对，variable（水/电/燃气会变）带值但标待核对 —— 防「复制完忘了改」。
  prevMonthOf(m) {
    const mt = /^(\d{4})-(\d{2})$/.exec(String(m || ''));
    if (!mt) return '';
    let y = Number(mt[1]);
    let mo = Number(mt[2]) - 1;
    if (mo === 0) { mo = 12; y -= 1; }
    return y + '-' + String(mo).padStart(2, '0');
  },

  // 探测上月有没有账（没有 ⇒ 不显示「复制上月」，改为首月铺常规科目）
  async probePrevMonth() {
    const pm = this.prevMonthOf(this.data.month);
    if (!pm) return;
    try {
      const pd = await api.call('getLedger', { month: pm });
      this.markTruncated(pd);
      const has = (arr) => (arr || []).some((it) => ((it.sub_items || []).length > 0) || !!it.amount_fen);
      this.setData({ prevMonth: pm, prevHasData: has(pd.income_items) || has(pd.expense_items) });
    } catch (e) {
      // 上月不存在 / 读失败 ⇒ 按「没有上月」处理（不打扰用户，走首月预置路径）
      this.setData({ prevMonth: pm, prevHasData: false });
    }
  },

  // 本月是否已经填过（用于「复制上月会不会覆盖」的二次确认）
  hasAnyFilled() {
    const scan = (groups) => (groups || []).some((g) => (g.rows || []).some((r) => String(r.amountYuan || '').trim() !== ''));
    return scan(this.data.incomeGroups) || scan(this.data.expenseGroups);
  },

  // 给复制出来的行打「沿用 / 要核对」标记（只读派生，不入库）
  markRecurringTags(groups) {
    const fixed = TERMS.ledger.recurringFixed || [];
    const variable = TERMS.ledger.recurringVariable || [];
    return (groups || []).map((g) => {
      const rows = (g.rows || []).map((r) => {
        const n = (r.subItem || '').trim();
        if (!n) return r;
        if (fixed.indexOf(n) >= 0) return Object.assign({}, r, { tag: 'fixed' });
        if (variable.indexOf(n) >= 0) return Object.assign({}, r, { tag: 'check', needCheck: true });
        return r;
      });
      return Object.assign({}, g, { rows });
    });
  },

  async copyPrev() {
    const pm = this.data.prevMonth;
    if (!pm || this.data.readOnly) return;
    if (this.hasAnyFilled()) {
      const go = await new Promise((res) => {
        wx.showModal({
          title: TERMS.ledger.copyPrevConfirmTitle,
          content: TERMS.ledger.copyPrevConfirmBody,
          confirmText: TERMS.ledger.copyPrevOkBtn,
          cancelText: TERMS.ledger.copyPrevCancelBtn,
          success: (r) => res(!!r.confirm),
          fail: () => res(false),
        });
      });
      if (!go) return;
    }
    wx.showLoading({ title: TERMS.ui.loading, mask: true });
    try {
      const pd = await api.call('getLedger', { month: pm });
      this.markTruncated(pd);
      let incomeGroups = this.rebuildFromItems(TERMS.ledger.income, pd.income_items, TERMS.ledger.incomeScope);
      let expenseGroups = this.rebuildFromItems(TERMS.ledger.expense, pd.expense_items, TERMS.ledger.expenseScope, TERMS.ledger.expenseItemNotes);
      incomeGroups = this.markRecurringTags(incomeGroups);
      expenseGroups = this.markRecurringTags(expenseGroups);
      let total = 0;
      let needCheck = 0;
      incomeGroups.concat(expenseGroups).forEach((g) => {
        (g.rows || []).forEach((r) => {
          if (!(r.subItem || '').trim()) return;
          total += 1;
          if (r.needCheck) needCheck += 1;
        });
      });
      this.setData({
        incomeGroups,
        expenseGroups,
        // ⚠️ wxml 不做法调用 ⇒ 横幅文案在这里预计算成字符串
        copyBannerText: TERMS.ledger.copyPrevBanner(pm, total, needCheck),
        copyBannerOn: true,
      });
      this.syncDineSum();
      this.syncTakeoutSum();
      wx.showToast({ title: TERMS.ledger.copyPrevOk });
    } catch (e) {
      api.toastError(e);
    }
    wx.hideLoading();
  },

  // 首月（上月也没账、本月还没填）⇒ 把「每月都有、占比大」的常规科目**直接铺成行**，金额留空。
  //   🔴 只铺行不填值：老板仍然要自己敲数，但不用再去 36 个预设项里「找」该加哪几项。
  ensureRecurring() {
    if (this.data.prevHasData || this.hasAnyFilled()) return;
    const want = (TERMS.ledger.recurringFixed || []).concat(TERMS.ledger.recurringVariable || []);
    const expenseGroups = (this.data.expenseGroups || []).map((g) => {
      const pick = (g.items || []).filter((n) => want.indexOf(n) >= 0);
      if (!pick.length) return g;
      const ng = Object.assign({}, g, { expanded: true });
      ng.rows = this.decorateRows(ng, pick.map((n) => ({ subItem: n, amountYuan: '', recurring: true })));
      return ng;
    });
    this.setData({ expenseGroups, recurringOn: true });
  },

  // 🔴 R906：`onToggleScope` 已删 —— 口径并入组头「怎么填」面板，不再有独立开关。
  //   删除理由：那个入口的标签是「怎么填？点开看口径」，与组头「怎么填」几乎同义，
  //   两处内容还交叉重复（李老师 2026-12-11 真机截图）。

  // 从后端明细（snake_case income_items/expense_items）重建组：每大类 → rows = sub_items（无细项则单行整类）
  // round217：第四个参数同 initGroups 的 mk —— 费用侧传 `TERMS.ledger.expenseItemNotes` 以挂行内说明。
  rebuildFromItems(defs, items, scopeMap, notesMap) {
    return defs.map((d) => {
      const found = (items || []).find((it) => (it.category || '') === d.category);
      let rows = [{ subItem: '', amountYuan: '' }];
      if (found) {
        const subs = found.sub_items || [];
        if (subs.length > 0) {
          // R162：有效订单数（qty）随细项一起回读；没有该字段的老数据 ⇒ ''（不填，不臆造）
          rows = subs.map((si) => ({
            subItem: si.sub_item || '',
            amountYuan: si.amount_fen ? api.fenToYuan(si.amount_fen) : '',
            qty: (si.qty === undefined || si.qty === null) ? '' : String(si.qty),
          }));
        } else if (found.amount_fen) {
          rows = [{ subItem: '', amountYuan: api.fenToYuan(found.amount_fen) }];
        }
      }
      const expanded = rows.length > 1;
      // ⚠️ round102：同 initGroups —— 先建页面对象再装配（decorateRows 会往 g 挂只读派生字段）
      const g = {
        category: d.category, label: d.label, items: d.items || [],
        core: !!d.core,     // P0#3：核心组标记（来自 terms 单源），新手模式折叠非核心组
        scope: (scopeMap || {})[d.category] || '',
        // R906：`scopeOpen` 已随独立口径折叠块一起删除
        expanded,
        notesOn: !!notesMap,   // round217：见 initGroups —— 费用组挂行内说明，收入组不挂
        notesOpen: false,      // R900：同 initGroups —— 默认收起，点组头才展开
        rows: [],
      };
      g.rows = this.decorateRows(g, rows);
      return g;
    });
  },

  async load() {
    this.setData({ loading: true, truncated: false });
    try {
      await api.ensureShop();
      ui.setTitle(TERMS.inputPage.title);
      const d = await api.call('getLedger', { month: this.data.month });
      this.markTruncated(d);
      const sw = d.switches || {};
      const isArchive = !!d.is_archive;
      const archivedAtMs = d.archived_at || 0;
      const inGrace = ui.withinGrace(archivedAtMs, Date.now());
      const readOnly = isArchive && !inGrace;   // 归档且超 7 天 → 硬锁
      const incomeGroups = this.rebuildFromItems(TERMS.ledger.income, d.income_items, TERMS.ledger.incomeScope);
      const expenseGroups = this.rebuildFromItems(TERMS.ledger.expense, d.expense_items, TERMS.ledger.expenseScope, TERMS.ledger.expenseItemNotes);
      const directConsumeYuan = d.direct_consume_fen ? api.fenToYuan(d.direct_consume_fen) : '';
      // 堂食分项快照：若后端已存分项（>1 行），原样带入 dineDetailRows，切回分项可恢复（防 round-trip 丢值）
      const dG = incomeGroups.find((x) => x.category === 'dine_in');
      const dineDetailRows = (dG && dG.rows && dG.rows.length > 1)
        ? dG.rows.map((r) => ({ subItem: r.subItem || '', amountYuan: r.amountYuan || '', fixed: !!r.fixed, note: r.note || '' }))
        : [];
      // 核算方式读回（服务端权威；口径锁：经营参考利润用直接填值，真实利润才倒轧）
      const inventoryOn = !!sw.inventorySwitchOn;
      const inv = d.inventory || {};
      // round103：getLedger 出参 inventory 已按契约转 snake_case。此前后端透传 DB 的 camelCase，
      //   本页读 camelCase「碰巧能跑」—— 一旦后端按契约修好，这里会静默变空（同族隐患，一并统一）。
      // round104：摘要算法抽到 invSummaryOf()，与「子页返回刷新」共用同一份（防两处漂移）
      const invSummary = this.invSummaryOf(d);
      // round109：外卖分组的展开状态 = 记忆优先，**默认折叠**。
      //   rebuildFromItems 会把 expanded 推断成「细项行 >1 ⇒ 展开」—— 那条推断是给
      //   「其他业务收入 / 费用类」的大类细项用的；外卖平台全集本来就有 2~3 行，
      //   沿用同一条推断 ⇒ 每次进来都全摊开（正是李老师反馈的现象）。这里就地覆盖。
      this.applyTakeoutFold(incomeGroups);
      // 若草稿存在且已保存过 → 用后端值（服务端为准）；否则后端值直接回填
      this.setData({
        isArchive, archivedAtMs, inGrace, readOnly,
        // round103：**不再回带库存**。契约里 saveLedger 的 `inventory?` 是可选的，缺省即「不动库存」；
        //   原先把 getLedger 的 camelCase 原样回带，而 saveLedger 只认 snake_case
        //   ⇒ 保存一次就把盘点**静默清零**（实跑复现：真实消耗 23,000 → 0，零报错）。
        incomeGroups,
        expenseGroups,
        dineMode: this.pickDineMode(incomeGroups),
        dineDetailRows,
        inventoryOn, invSummary,
        directConsumeYuan: directConsumeYuan || this.data.directConsumeYuan,
        staffCount: (d.staff_count != null ? String(d.staff_count) : ''),
        loading: false,
      });
      // R85/R119：模式确定后算合计与带出。**两种模式都要算合计** —— 快速模式的合计取自各平台单值
      //   （原先只在分项模式算 ⇒ 快速模式合计恒显 0.00）。配平仍只在分项：快速模式拆不出「活动补贴」。
      this.syncTakeoutSum();
      this.loadAssetCount();   // round107：两行摘要与「按月分摊」开关无关（一次性投入也走这里）⇒ 无条件拉
      this.loadShopBase();                     // 切换口径时要原样回传店铺名 / 备注
      // round189：装配完成后再判「上月有没有账」+「首月要不要铺常规科目」
      //   ⚠️ 顺序不能反：ensureRecurring 依赖 prevHasData（有上月 ⇒ 走复制，不重复铺行）
      await this.probePrevMonth();
      this.ensureRecurring();
      // 🔴 R443b：冷启动时 onShow 早于 ensureShop（shop_id 还是 ''）⇒ 这里必须兜一次，
      //   且位置要在**云端装配完成之后**，否则会被随后 setData 的云端数据覆盖。
      this.applyDraftFromStorage();
      // 🔴 R594（真机暴露）：完成度**首次进入时从没算过** —— onShow 首次为省云调用被 `_shown` 跳过，
      //   而 load() 里又没调 ⇒ entryCompletion 恒为 null ⇒ 引导卡永远不显示。
      //   为什么能漏：check_entry_completion 只测「纯函数算什么」和「wxml 有没有渲染位」，
      //   **没测"谁在什么时候调用它"** —— 又是"只测函数不测接线"。
      //   位置必须在 applyDraftFromStorage 之后：草稿回填会改 groups，早算会算成旧值。
      this.refreshCompletion();
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  // 堂食模式初始判定：本地缓存优先；无缓存则按数据推断（细项行 > 1 ⇒ 分项）
  pickDineMode(incomeGroups) {
    const cached = this.loadDineMode();
    if (cached) return cached;
    const g = (incomeGroups || []).find((x) => x.category === 'dine_in');
    return (g && g.rows && g.rows.length > 1) ? 'detail' : 'fast';
  },

  // round109：把「外卖分组的展开状态」落到 incomeGroups 上（就地替换该组对象，其余不动）。
  //   ⚠️ 只碰 category==='takeaway' 那一组 —— 别的组的展开语义是「手风琴看细项」，与它无关。
  applyTakeoutFold(groups) {
    const gi = (groups || []).findIndex((x) => x.category === 'takeaway');
    if (gi < 0) return groups;
    const expanded = this.loadTakeoutFold();
    const g = Object.assign({}, groups[gi], { expanded });
    groups[gi] = g;
    return groups;
  },

  // ===== 大类展开/收起 =====
  // ⚠️ 堂食走「快速 / 分项」模式开关（dineMode），不再用这里的手风琴展开
  onToggleGroup(e) {
    const kind = e.currentTarget.dataset.kind;   // 'income' | 'expense'
    const idx = Number(e.currentTarget.dataset.idx);
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[idx]);
    g.expanded = !g.expanded;
    groups[idx] = g;
    this.setData({ [key]: groups });
    // round109：外卖分组的展开/折叠要记住（下次进来保持），其余组不记（手风琴状态本就不跨次保留）
    if (key === 'income' && g.category === 'takeaway') this.saveTakeoutFold(g.expanded);
  },

  // ===== 细项行：细项名 / 金额 / 新增 / 删除 =====
  onSubItem(e) {
    const { kind, gidx, ridx } = e.currentTarget.dataset;
    this.updateRow(kind, Number(gidx), Number(ridx), { subItem: e.detail.value });
  },
  onSubAmount(e) {
    const { kind, gidx, ridx } = e.currentTarget.dataset;
    this.updateRow(kind, Number(gidx), Number(ridx), { amountYuan: e.detail.value });
  },
  // 「这一格算不算填了」的统一判据（R162 引入，供 buildItems 两个分支共用）。
  //   ⚠️ 只看"有没有输入"，不看数值大小 ⇒ 填 0 也算填过（与 mkByPlatFilled 同语义，防"填了 0 被当空丢掉"）。
  _hasVal(v) {
    return String(v === undefined || v === null ? '' : v).trim() !== '';
  },
  updateRow(kind, gidx, ridx, patch) {
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[gidx]);
    const rows = g.rows.slice();
    rows[ridx] = Object.assign({}, rows[ridx], patch);
    // round217：费用行**改了细项名** ⇒ 行内说明必须跟着换（否则「房租」的注会留在老板新起的名字底下）
    if (kind === 'expense' && patch.subItem !== undefined) {
      rows[ridx] = this.attachRowNote(rows[ridx]);
    }
    g.rows = rows;
    groups[gidx] = g;
    this.setData({ [key]: groups });
    this.syncDineSum();
    // R119：外卖收入（收入侧 takeaway 组）在快速模式下就在这里改 → 合计必须跟着重算
    if (kind === 'income' && g.category === 'takeaway') this.syncTakeoutSum();
    // T3′：费用侧营销行被改 → 轻量自查提示要跟着消/显（幂等，无变化不 setData）
    // R419：金额栏体检（只在改了金额时跑；几十行纯字符串判断，无云端调用）
    if (patch.amountYuan !== undefined) this.checkAmounts();
  },

  /**
   * R419：M1 金额栏体检（读不成数字的行数 → data，wxml 提示）。只暴露，不改数。
   * 来由与实测见 review/NOTE_2026-10-21_R419_M1金额体检.md（这几行注释不写进包体，省体积）。
   */
  checkAmounts() {
    let n = 0;
    // 🔴 R899d：不只数「有几处」，还要**记住是哪一格、为什么读不成**。
    //   原先只汇总成 badAmountCount 一个数字 ⇒ 老板看到「有 3 处金额栏读不成数字」，
    //   得在 12 个框里自己找 ⇒ 这正是他说「怕填错了会慢下来」的那部分。
    //   key = `${组下标}-${行下标}`，与 wxml 的 `expBad[gi + '-' + ri]` 对齐。
    const KINDS = TERMS.ledger.amountBadKind || {};
    const tipOf = (v) => {
      const r = AmountInput.classifyAmount(v);
      if (r.readable) return '';                                  // 空值也算 readable（没填不算错）
      return KINDS[r.state] || KINDS.other || '这个数读不出来';
    };
    const incBad = {}, expBad = {};
    const scan = (groups, bag) => {
      (groups || []).forEach((g, gi) => {
        (g.rows || []).forEach((r, ri) => {
          const ta = tipOf(r.amountYuan);
          if (ta) { n++; bag[gi + '-' + ri] = ta; }
          // R426（队列 #42）：快速模式的「平台补贴」写在 subsidy（不是 amountYuan）
          //   ⇒ onFastSubsidy 虽然走了 updateRow，但 updateRow 的触发条件只认 patch.amountYuan
          //   ⇒ 这一格永远是"体检静默跳过"。判据要盯"这格是不是钱"，不是盯字段名。
          const ts = tipOf(r.subsidy);
          if (ts) { n++; if (!ta) bag[gi + '-' + ri] = ts; }        // 同一行两处都错时只显示第一条
        });
      });
    };
    scan(this.data.incomeGroups, incBad);
    scan(this.data.expenseGroups, expBad);
    // 🔴 R897：原先这里还体检「分平台佣金小计」(twMkByPlat) —— 该块随净额口径删除，
    //   `this.data.twMkByPlat` 永远是 undefined ⇒ 这段循环恒不执行，是纯粹的假象代码。已删。
    // 🔴 R426（队列 #42）：直接消费不走 amountYuan 通道，这里单独体检。
    //   ⑥ 直接消费 directConsumeYuan（onDirectConsume 直接 setData）
    const directBad = tipOf(this.data.directConsumeYuan);
    if (directBad) n++;
    // 只在**内容真的变了**时 setData（避免每次按键都触发一次渲染）。
    //   ⚠️ 比原先的「数量变化才刷」更严：数量不变但"错的是哪一格"变了（比如修好 A 又弄错 B）
    //      也必须刷新，否则描红会停在旧位置 —— 那是比不描红更坏的误导。
    const sig = JSON.stringify([incBad, expBad, directBad, n]);
    if (sig !== this._badSig) {
      this._badSig = sig;
      this.setData({ incBad, expBad, directBad, badAmountCount: n });
    }
    // 🔴 R600：**必须把计数返回出去**。原先只写 data、无返回值 ⇒ 保存前拿不到数字，
    //   只能靠页顶横幅提示；而保存按钮在页底、横幅在页顶 ⇒ 老板看不见 ⇒ 等于静默按 0 存。
    return n;
  },
  // T4b（round97）：费用段「+ 添加细项」→ 先弹该类**尚未添加**的预设项清单。
  //   ⚠️ 本轮只作用于费用侧（data-kind="expense"）；收入侧仍走 addRow（空白行）—— 范围刻意限定。
  //   ⚠️ 清单**每次打开现算**（= g.items 去掉已有行名），不预存 data ⇒ 不会与 rows 状态不一致。
  // 已扎账只读态的硬拦：wxml 已隐藏加行入口，这里再守一层（防直接触发/残留面板）。
  guardReadOnly() {
    if (!this.data.readOnly) return false;
    wx.showModal({
      title: TERMS.inputPage.archiveReadonly,
      content: TERMS.inputPage.confirmLocked,
      showCancel: false,
    });
    return true;
  },
  onOpenPresetPick(e) {
    if (this.guardReadOnly()) return;
    const kind = e.currentTarget.dataset.kind;
    const gi = Number(e.currentTarget.dataset.gidx);
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const g = (this.data[key] || [])[gi];
    if (!g) return;
    const used = (g.rows || []).map((r) => (r.subItem || '').trim()).filter(Boolean);
    const list = (g.items || []).filter((n) => used.indexOf(n) < 0);
    this.setData({ presetPick: { open: true, kind, gi, list } });
  },
  closePresetPick() {
    this.setData({ 'presetPick.open': false });
  },
  // 选中预设项（name 非空）或末位「自定义」（name 空 ⇒ 空白行，行为与旧 addRow 一致）
  onPickPreset(e) {
    if (this.guardReadOnly()) return;
    const pp = this.data.presetPick || {};
    const name = e.currentTarget.dataset.name || '';
    this.setData({ 'presetPick.open': false });
    this.addSubRow(pp.kind, pp.gi, name);
  },
  // 加一行细项（name 空 = 自定义空白行）；其余与 addRow 完全同构，避免两条装配路径分叉
  addSubRow(kind, gidx, name) {
    if (this.guardReadOnly()) return;
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[Number(gidx)]);
    // custom:true = 「刚点添加、还没填」的空行，装配时要放行（否则点了没反应）
    g.rows = g.rows.concat([{ subItem: name || '', amountYuan: '', custom: !name }]);
    g.rows = this.decorateRows(g, g.rows);
    groups[Number(gidx)] = g;
    this.setData({ [key]: groups });
    this.syncDineSum();
    if (kind === 'income' && g.category === 'takeaway') this.syncTakeoutSum();
  },
  addRow(e) {
    if (this.guardReadOnly()) return;
    const { kind, gidx } = e.currentTarget.dataset;
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[Number(gidx)]);
    // custom:true = 「刚点添加、还没填」的空行，装配时要放行（否则点了没反应）
    g.rows = g.rows.concat([{ subItem: '', amountYuan: '', custom: true }]);
    g.rows = this.decorateRows(g, g.rows);
    groups[Number(gidx)] = g;
    this.setData({ [key]: groups });
    this.syncDineSum();
  },
  // R494b/c（2026-10-25）：本组「- 删除细项」开关（与「+ 添加细项」并排）。
  //   只对**当前这一组**生效（expenseEditGi = 组下标，-1 = 全关）——
  //   四组同时冒 × 更乱，所以点哪组只有哪组进删除态。
  //   🔴 R494c（李老师）：**不再有「完成删除」** —— 点 × 走完二次确认那一刻删除已经完成，
  //      再让用户点一次「完成」是多出来的一步、且无感 ⇒ 状态只由按钮颜色表达（见 wxml 的 is-del-on），
  //      删完任意一行由 doDeleteRow 自动把 expenseEditGi 置回 -1（× 自动收起）。
  //      副作用是有利的：每次删除都要重新点一次按钮才出 × ⇒ 防误删又加一层。
  toggleExpenseEdit(e) {
    const gi = Number((e.currentTarget.dataset || {}).gidx);
    this.setData({ expenseEditGi: this.data.expenseEditGi === gi ? -1 : gi });
  },
  // R496（2026-10-25 李老师：收入侧也套用同一套）—— 与费用侧**同口径不同键**：
  //   默认态不渲染 ×；点本组「- 删除细项 / - 删除渠道」才出 ×；删完自动收起（见 doDeleteRow）。
  //   ⚠️ 堂食渠道行额外保留 `!r.fixed`：那里的预设渠道装配时会补回，给了 × 只会让人以为删不掉（G10j/G11d 守）。
  toggleIncomeEdit(e) {
    const gi = Number((e.currentTarget.dataset || {}).gidx);
    this.setData({ incomeEditGi: this.data.incomeEditGi === gi ? -1 : gi });
  },
  // 删除前二次确认：正文如实说「会回到下方待选项 / 可重新添加」—— 🔴 不写「不可恢复」，
  //   因为预设项删掉后会出现在下方「还没加的有：…」，点一下就能加回来（李老师 2026-10-25 指出）。
  delRow(e) {
    const { kind, gidx, ridx } = e.currentTarget.dataset;
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key] || [];
    const g = groups[Number(gidx)] || {};
    const row = (g.rows && g.rows[Number(ridx)]) || {};
    const name = row.subItem || '';
    wx.showModal({
      title: TERMS.ledger.delConfirmTitle,
      content: TERMS.ledger.delConfirmBody(name, row.fixed === true),
      confirmText: TERMS.ledger.delConfirmOk,
      cancelText: TERMS.ledger.delConfirmCancel,
      confirmColor: '#c0392b',
      success: (res) => { if (res.confirm) this.doDeleteRow(kind, gidx, ridx); },
    });
  },
  // 真正落数据的删除（确认后才走这里；保留原「至少留一行」护栏）
  doDeleteRow(kind, gidx, ridx) {
    if (this.guardReadOnly()) return;
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[Number(gidx)]);
    let rows = g.rows.slice();
    rows.splice(Number(ridx), 1);
    if (rows.length === 0) rows = [{ subItem: '', amountYuan: '' }]; // 至少保留一行（老板只填一行也能走）
    g.rows = this.decorateRows(g, rows);
    groups[Number(gidx)] = g;
    // R494c / R496：删完即收 —— × 自动收起，不再要求用户点「完成删除」（那一步多余且无感）。
    //   想再删一行，重新点一次「- 删除细项」即可（每次都显式进入 = 多一层防误删）。
    //   按 kind 只收起**本次删的那一侧**：收入与费用各用一个下标，别一刀切全清（避免误伤另一侧已开的状态）。
    this.setData({ [key]: groups, [kind === 'income' ? 'incomeEditGi' : 'expenseEditGi']: -1 });
    this.syncDineSum();
  },

  // ===== 堂食录入模式（严格互斥二选一 · 方案 A）=====
  // ⚠️ 方案 A 语义：选「分项」时总额由各渠道相加**自动得出、不可手填** ⇒ 单一数据源，
  //    天然一致，压根不需要「分项之和==总额」的校验（互斥单选下两模式不并存，本就无两值可比）。
  // ⚠️ 防 round-trip 丢值（李老师 2026-09-21 反馈）：分项→快速→分项 来回切，原填的各渠道数值必须原样恢复，
  //    不能重铺成「总额塞第一行让你手填」。做法：切到快速前把分项行快照进 dineDetailRows，
  //    切回分项时若快照非空则整体恢复，只有【从未填过分项】才走「总额铺首行、交人分配」旧逻辑。
  // ⚠️ 模式只存本地（wx.setStorageSync），不动后端；换设备/清缓存回默认，默认值由数据推断。

  // 堂食渠道行装配（🔒 唯一入口）：预设渠道全集常在 + 别名归并 + 自定义行留末尾 + 金额按名回填。
  // ⚠️ 所有产出堂食行的路径都必须调这里（读后端/加行/删行/切模式/初始化），
  //    不许任何地方自己 map 拼装 —— 否则「改一处漏三处」（渠道凭空消失）会复发（G10g 守）。
  // ⚠️ 渠道清单只来自 terms.js，本页不写死渠道名（G10h 守）。
  decorateDineRows(rows) {
    const def = TERMS.ledger.income.find((g) => g.category === 'dine_in');
    // 🔴 R606：行级稳定键（预设渠道用「p:<渠道名>」天然稳定唯一；自定义行用会话序号，更新时由 Object.assign 保留）
    const out = normalizeDineRows(rows, (def && def.items) || [], TERMS.ledger.channelNotes || {},
      TERMS.ledger.channelAliases || {});
    return out.map((r) => {
      if (r && r.rid === undefined) {
        const o = Object.assign({}, r);
        o.rid = r.fixed ? ('p:' + r.subItem) : (_ridPrefix + (++_ridSeq));
        return o;
      }
      return r;
    });
  },

  // 外卖平台行装配（🔒 唯一入口）：与堂食渠道**同一套语义** —— 预设平台全集常在、自定义平台留末尾、金额按名回填。
  //
  // 🔴 R897（李老师 2026-12-10 真机）：「原来定的是四个（三加一个其他），我打开之后只有美团和京东」
  //   根因：rebuildFromItems 只按后端返回的 sub_items 铺行 ⇒ 老板上月只在美团/淘宝卖过，
  //   这月页面就只剩两行，京东/其他外卖**整行消失**；而外卖段又没有「+ 添加平台」
  //   ⇒ 想恢复都恢复不了（只能改预设清单），等于这个平台这辈子用不了。
  //   与堂食对比：堂食渠道走 normalizeDineRows「预设全集常驻」，从来没这个病 —— 缺的是同一套装配。
  // ⚠️ 平台清单只来自 terms.js，本页不写死平台名（N1b 守）。
  // ⚠️ 外卖没有「渠道别名/行内说明」的需求 ⇒ 第 3/4 个参数传空对象，语义与堂食一致但不多挂东西。
  decorateTakeoutRows(rows) {
    const def = TERMS.ledger.income.find((g) => g.category === 'takeaway');
    const presets = (def && def.items) || [];
    // 🔴 R897：老账兼容 —— R896nzz 之前的账是「整类一个总额、没有平台细项」（sub_items 为空、amount_fen 有值），
    //   rebuildFromItems 会给出一行「无名 + 金额」。铺全平台后它会变成 4 个空行 + 1 个没名字的数
    //   ⇒ 老板看到一行没有平台名的 8888，会以为数据坏了。
    //   归到**兜底平台**（清单最后一项「其他外卖」）：语义上也对（不知道哪个平台 = 其他），
    //   钱一分不丢，老板可以再自己改到具体平台。与堂食同口径：金额永远不因为装配而消失。
    const fallback = presets.length ? presets[presets.length - 1] : '';
    const src = (Array.isArray(rows) ? rows : []).map((r) => {
      if (!r) return r;
      const n = (r.subItem || '').trim();
      const a = String(r.amountYuan === undefined || r.amountYuan === null ? '' : r.amountYuan).trim();
      if (!n && a && fallback) return Object.assign({}, r, { subItem: fallback });
      return r;
    });
    const out = normalizeDineRows(src, presets, {}, {});
    // 🔴 R897：**必须把 qty 捡回来**。normalizeDineRows 只搬 subItem / amountYuan / fixed / custom / note
    //   —— 它本来是给堂食写的，堂食没有订单数，所以从没暴露。
    //   但外卖的历史账里 sub_items[].qty 是「有效订单数」（R162 引入，界面已删输入框但库里仍有值）。
    //   若不管：读回 → 装配丢 qty → 保存时 buildItems 看不到 qty → **旧账订单数被静默清零**。
    //   这与 round103 的「库存被保存一次清零」是同族事故（本仓头号危害：静默丢数据）。
    //   ⇒ 按平台名把原行的 qty 贴回去；原行没有就不加（不臆造 0，G1 守）。
    const qtyOf = {};
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      const n = r && (r.subItem || '').trim();
      if (n && r.qty !== undefined && r.qty !== null && String(r.qty).trim() !== '') qtyOf[n] = r.qty;
    });
    return out.map((r) => {
      const o = qtyOf[r.subItem] !== undefined ? Object.assign({}, r, { qty: qtyOf[r.subItem] }) : r;
      if (o && o.rid === undefined) {
        const p2 = Object.assign({}, o);
        // 预设平台用「t:<平台名>」天然稳定唯一；自定义平台用会话序号（更新时由 Object.assign 保留）
        p2.rid = o.fixed ? ('t:' + o.subItem) : (_ridPrefix + (++_ridSeq));
        return p2;
      }
      return o;
    });
  },

  /**
   * 🔴 R897：把**已存在的组**（本地草稿 / 任何外部来源）重新过一遍装配口。
   *
   * 为什么必须存在（真机 P0 第二例）：`applyDraftFromStorage` 原先直接 setData 草稿里的 groups，
   *   等于绕过 `decorateRows`。旧草稿里外卖只有 2 行 ⇒ 覆盖后页面永远是 2 行（李老师截图现象）。
   *   这与「initGroups / rebuildFromItems 都走装配口」是同一纪律的另一半：**入口有多少个，
   *   装配口就得覆盖多少个**。本仓的装配路径现有 7 条：initGroups / rebuildFromItems /
   *   复制上月 / 加行 / 删行 / 铺常规科目 / **草稿回填**。
   *
   * @param {Array} groups 已存的组数组（可能来自旧版本，字段不全）
   * @param {Array} defs 对应侧（income / expense）的 terms 定义，用来补 items 与 notesOn
   * @returns {Array} 装配后的组数组（rows 已铺全集、带 rid / fixed / note）
   */
  rehydrateGroups(groups, defs) {
    return (Array.isArray(groups) ? groups : []).map((g) => {
      if (!g) return g;
      const def = (defs || []).find((d) => d.category === g.category);
      // 🔴 items 必须**优先取 terms 单源**，不能反过来让草稿里的旧 items 赢：
      //   旧草稿可能是在平台清单还没扩到 4 项时写的（items 只有 2 项），
      //   若拿它当准，`g.unused`（还没用上的平台提示）会少算两个平台。
      //   items 是「预设全集」的唯一真相源，属于 terms，不属于草稿。
      const items = (def && def.items) || g.items || [];
      const o = Object.assign({}, g, { items, rows: [] });
      // notesOn 语义由构造处置位：费用组挂行内说明、收入组不挂（见 initGroups）
      if (o.notesOn === undefined) o.notesOn = defs === TERMS.ledger.expense;
      o.rows = this.decorateRows(o, Array.isArray(g.rows) ? g.rows : []);
      return o;
    });
  },

  // 任意大类行装配（🔒 唯一入口）：堂食走渠道装配；外卖走平台装配；其余大类只标「预设行不可删」（fixed）。
  // ⚠️ 别在这里另写分支逻辑，堂食的渠道全集/别名规则只在 dineChannels.js 里（G11 守）。
  decorateRows(g, rows) {
    let out;
    if (g.category === 'dine_in') out = this.decorateDineRows(rows);
    else if (g.category === 'takeaway') out = this.decorateTakeoutRows(rows);
    else out = markFixedRows(rows, g.items).map(ensureRid);
    // 🔴 R896nzz：删掉每行「去哪儿抄」的平台导航 —— 未经真机核验，且「结算金额」会引老板抄到账期账单。
    //   口径改由段顶一句统一说明（terms.takeawayMode.netHint / totalAutoHint）承载。
    // round217：费用组行内说明（`g.notesOn` 由构造处置位；收入组为 false ⇒ 这里天然 no-op）。
    //   ⚠️ 同样放在这个**唯一装配口**里 —— 初始化 / 读回 / 复制上月 / 加行 / 删行 / 铺常规科目 全过它，
    //      若在各自的 setData 点各补一遍，必然漏一处（round102 已踩过同款）。
    if (g.notesOn) out = out.map((r) => this.attachRowNote(r));
    // round102（2026-09-22）：算一个**只读派生字段**（挂到 g 上；不入库、不影响 fixed）：
    //   · g.unused / g.unusedText —— 该类「还没用上的预设项」（供 WXML 底部提示行）
    // 🔴 R897：原第二个派生字段 `g.mkPlatAfterRi`（分平台佣金小计的渲染锚点）已删 ——
    //   净额口径下营销段不再有「外卖平台佣金」这一项，那个块和它的锚点一起失去意义
    //   （wxml 里从来没有消费它，只是每次装配都白算一遍）。
    // ⚠️ 放在这里是因为它正是所有 rows 变更路径的**唯一装配口**；散到各 setData 点必漏一处。
    //   ⚠️ 因此调用方传进来的 g **必须是可写的页面对象**，不能是 terms 单源数组的元素（会污染单源）。
    const used = out.map((r) => (r.subItem || '').trim()).filter(Boolean);
    const items = g.items || [];
    const unused = (g.category === 'dine_in' || !items.length)
      ? [] : items.filter((n) => used.indexOf(n) < 0);
    g.unused = unused;
    g.unusedText = unused.join(TERMS.ledger.presetHintSep || '');
    // 🔴 R900（李老师 2026-12-10）：「好多注释，把行跟行都给间隔开了，整篇感觉不停往下走、松松垮垮」。
    //   ⇒ 行内说明（`exp-note`）**不再逐行渲染**，改为在组头挂一个「怎么填」入口，
    //     点开一次性列全本组各科目的说明。默认态零占位 ⇒ 一行就是一个科目 + 一个金额框。
    //   为什么是"组级"而不是"行级小图标"：老板抱怨的正是误点（当年行尾 × 就是这么被点掉的），
    //     再往每行塞可点小图标等于重开同一个坑。组头一个入口，离金额框最远。
    //   ⚠️ 仍在**唯一装配口**里算：初始化 / 读回 / 复制上月 / 加行 / 删行 / 铺常规科目 全过这里。
    // 🔴 R900：**不按 g.notesOn 判**，按「这一行实际有没有 r.note」判。
    //   原逻辑只服务费用组（notesOn 由构造处置位），但堂食渠道的说明是 normalizeDineRows
    //   直接挂到 row.note 的（走 channelNotes），与 notesOn 无关 ⇒ 按 notesOn 判会漏掉堂食那 4 条。
    //   ⇒ 统一改成「有 note 就收集」，收入/费用同一套；无 note 的组自然得到空数组。
    const noteList = [];
    const seenName = {};
    out.forEach((r) => {
      const n = (r.subItem || '').trim();
      if (!n || !r.note || seenName[n]) return;
      seenName[n] = 1;
      noteList.push({ name: n, note: r.note, promo: !!r.promo });
    });
    g.noteList = noteList;
    g.hasNotes = noteList.length > 0;
    // `twPromoPathHint` 的折叠入口原来嵌在行内注释里，注释搬到组级后要跟着搬，
    //   否则该提示就"消失"了（check_hint_fold 的 A6/S2 会当场报红 —— 它就是这么发现的）。
    g.hasPromo = noteList.some((x) => x.promo);
    return out;
  },

  // R900：组头「怎么填」开合（只影响展示，不动任何金额/口径）
  onToggleItemNotes(e) {
    const kind = e.currentTarget.dataset.kind;
    const idx = Number(e.currentTarget.dataset.idx);
    const key = kind === 'income' ? 'incomeGroups' : 'expenseGroups';
    const groups = this.data[key].slice();
    const g = Object.assign({}, groups[idx]);
    g.notesOpen = !g.notesOpen;
    groups[idx] = g;
    this.setData({ [key]: groups });
  },

  // round217：给单行挂 / 换「行内说明」（纯只读派生字段，不入库）。
  //   · 原文案单源 = `TERMS.ledger.expenseItemNotes`，本页不写死任何项名 / 句子。
  //   · 🔴 命中不了就**摘掉旧注** —— 老板把细项名改掉后若不摘，上一项的解释会留在新名字底下（比"没注"更误导）。
  //   · 前身是 R85 的 `decorateExpenseNotes()`（只对 marketing 组生效）；round217 起由 decorateRows 统一调用 ⇒ 已删除。
  attachRowNote(r) {
    if (!r) return r;
    const notes = TERMS.ledger.expenseItemNotes || {};
    const name = (r.subItem || '').trim();
    const note = name ? (notes[name] || '') : '';
    // 推广费单独高亮取数路径（项名走 terms 单源 promoItem；不用文案内容判断，避免改文案即失效）
    const promo = !!note && name === ((TERMS.ledger.takeawayMode || {}).promoItem);
    if (!note) {
      if (r.note === undefined && r.promo === undefined) return r;
      const c = Object.assign({}, r);
      delete c.note;
      delete c.promo;
      return c;
    }
    if (r.note === note && r.promo === promo) return r;
    return Object.assign({}, r, { note, promo });
  },

  // 分项模式合计（预计算，WXML 不支持方法调用）
  syncDineSum() {
    const g = this.data.incomeGroups.find((x) => x.category === 'dine_in');
    if (!g) return;
    const sum = (g.rows || []).reduce((s, r) => s + (Number(r.amountYuan) || 0), 0);
    this.setData({ dineSumYuan: sum ? sum.toFixed(2) : '0.00' });
  },

  dineModeKey() {
    const app = getApp();
    const shopId = (app && app.globalData && app.globalData.shop_id) || '';
    return DINE_MODE_KEY + shopId + '_' + this.data.month;
  },
  saveDineMode(m) { try { wx.setStorageSync(this.dineModeKey(), m); } catch (e) { /* 存不了不影响填表 */ } },
  loadDineMode() {
    try {
      const v = wx.getStorageSync(this.dineModeKey());
      if (v === 'fast' || v === 'detail') return v;
    } catch (e) { /* 读不到 → 由数据推断 */ }
    return null;
  },

  onPickDineMode(e) {
    if (this.data.readOnly) {
      wx.showModal({
        title: TERMS.inputPage.archiveReadonly,
        content: TERMS.inputPage.confirmLocked,
        showCancel: false,
      });
      return;
    }
    const val = e.currentTarget.dataset.val === 'detail' ? 'detail' : 'fast';
    if (this.data.dineMode === val) return;
    const gi = this.data.incomeGroups.findIndex((g) => g.category === 'dine_in');
    if (gi < 0) return;
    const groups = this.data.incomeGroups.slice();
    const g = Object.assign({}, groups[gi]);

    if (val === 'detail') {
      // 切回分项：优先恢复快照（原样回填各渠道数值，不重铺、不弹提示）
      const snap = this.data.dineDetailRows || [];
      if (snap.length > 0) {
        g.rows = this.decorateDineRows(snap.map((r) => ({ subItem: r.subItem || '', amountYuan: r.amountYuan || '' })));
      } else {
        // 从未填过分项（或已清空）：把快速总额铺到第一行，交人分配（系统不知道拆分比例）
        const total = (g.rows[0] && g.rows[0].amountYuan) || '';
        const def = TERMS.ledger.income.find((x) => x.category === 'dine_in');
        const seed = ((def && def.items) || []).map((name, i) => ({ subItem: name, amountYuan: i === 0 ? total : '' }));
        g.rows = this.decorateDineRows(seed.length ? seed : [{ subItem: '', amountYuan: total }]);
        if (total) api.say(TERMS.ledger.dineMode.splitNotice);
      }
      g.expanded = true;
    } else {
      // 切到快速：先把当前分项行**快照**保住（原样恢复用），再收拢为单行总额
      const cur = (g.rows || []).map((r) => ({ subItem: r.subItem || '', amountYuan: r.amountYuan || '' }));
      const sum = cur.reduce((s2, r) => s2 + (Number(r.amountYuan) || 0), 0);
      g.rows = this.decorateDineRows([{ subItem: '', amountYuan: sum ? sum.toFixed(2) : '' }]);
      g.expanded = false;
      groups[gi] = g;
      this.setData({ incomeGroups: groups, dineMode: val, dineDetailRows: this.decorateDineRows(cur) });
      this.syncDineSum();
      this.saveDineMode(val);
      return;
    }
    groups[gi] = g;
    this.setData({ incomeGroups: groups, dineMode: val, dineDetailRows: g.rows.map((r) => ({ subItem: r.subItem || '', amountYuan: r.amountYuan || '', fixed: !!r.fixed, note: r.note || '' })) });
    this.syncDineSum();
    this.saveDineMode(val);
  },

  // ===================== R85 · 外卖段（规范 §A.11，2026-09-22 锁定）=====================
  // ⚠️ 后端零改动：提交仍走现有契约（category='takeaway' → sub_items[].sub_item/amount_fen），
  //   分项三明细只在本页当场计算小计，不落库（留存走本地草稿，见 §2.6）。
  // ⚠️ 平台名与顺序严格取自 TERMS.ledger.income[takeaway].items（页面不写死平台名）。
  takeoutPlatforms() {
    const def = TERMS.ledger.income.find((g) => g.category === 'takeaway');
    return (def && def.items) || [];
  },

  // round109：外卖折叠态（默认折叠；展开过就记住）。与模式记忆同款约定：仅本地、换设备回默认。
  takeoutFoldKey() {
    const app = getApp();
    const shopId = (app && app.globalData && app.globalData.shop_id) || '';
    return TAKEOUT_FOLD_KEY + shopId + '_' + this.data.month;
  },
  saveTakeoutFold(expanded) { try { wx.setStorageSync(this.takeoutFoldKey(), !!expanded); } catch (e) { /* 存不了不影响填表 */ } },
  // ⚠️ 默认值必须是 **false（折叠）**：李老师的诉求是「别老是全部摊开」，
  //   读不到记忆（首次进入 / 清缓存 / 换设备）时回到折叠，而不是回到展开。
  loadTakeoutFold() {
    try {
      const v = wx.getStorageSync(this.takeoutFoldKey());
      if (v === true || v === false) return v;
    } catch (e) { /* 读不到 → 默认折叠 */ }
    return false;
  },

  syncTakeoutSum() {
    const g = this.data.incomeGroups.find((x) => x.category === 'takeaway');
    const platforms = (g && g.rows) || [];
    const sum = platforms.reduce((s, r) => s + (Number(r.amountYuan) || 0), 0);
    const filled = platforms.filter((r) => Number(r.amountYuan) > 0).length;
    const t = TERMS.ledger.takeawayMode || {};
    this.setData({
      takeoutSumYuan: sum ? sum.toFixed(2) : '0.00',
      takeoutFilledText: filledLabel(t.filledTpl || '已填 {n} / {m} 个平台', filled, platforms.length),
    });
    this.syncTakeoutFold();
  },

  // round109：外卖折叠态摘要 —— 各平台已填金额（0/空不渲染，免得折叠态一排 ¥0.00）。
  syncTakeoutFold() {
    const g = this.data.incomeGroups.find((x) => x.category === 'takeaway');
    const rows = ((g && g.rows) || [])
      .map((r) => ({ name: r.subItem || '', amt: Number(r.amountYuan) || 0 }))
      .filter((r) => r.amt > 0)
      .map((r) => ({ name: r.name, amt: r.amt.toFixed(2) }));
    this.setData({ takeoutFoldRows: rows, takeoutAnyFilled: rows.length > 0 });
  },

  onDirectConsume(e) { this.setData({ directConsumeYuan: e.detail.value }); this.checkAmounts(); },
  // R977：本月在岗人数（只算人效；边打边不报错，save 前统一校验）
  onStaffInput(e) { this.setData({ staffCount: e.detail.value }); },
  // A13/A19：客流三字段（纯文本暂存，校验在 save 前一次做完 —— 边打边报错会让人没法输入中间态）
  // 🔴 R614（2026-11-06）：`buildTrafficPayload` **已整体删除**。
  //   它负责把「本月客流人次 / 其中老客 / 会员销售额」转成 saveLedger 入参，
  //   但那一组数老板统计不出来（详见 input.wxml 同位置的说明）。
  //   ⇒ 现在保存时**完全不传这三个键**，saveLedger 的 `intOpt` 把 undefined 判为 `keep`
  //     （不动库内现值），所以历史账里的客流数据不会被抹掉，只是不再有新输入。

  // ===== 核算方式（就地二选一 · 2026-09-20 从店铺设置页迁入）=====
  // ⚠️ 服务端唯一权威：这里只做「乐观更新 → 写库 → 失败回滚」，不自行推导计算口径。
  // ⚠️ name / remark 必须一并回传：saveShopSetting 对未传字段归一为 '' 并写库 → 会把店铺名清空。
  async onPickMethod(e) {
    if (this.data.readOnly) {
      wx.showModal({
        title: TERMS.inputPage.archiveReadonly,
        content: TERMS.inputPage.confirmLocked,
        showCancel: false,
      });
      return;
    }
    // round107：本卡片只剩「食材消耗」一项（库存口径）。「一次性投入」的处置方式**不在店铺级开关里**，
    //   而是逐笔登记在台账行上（见「一次性投入」页）⇒ 此处不再有 amortize 分支。
    const val = String(e.currentTarget.dataset.val) === '1';   // dataset 一律字符串
    const key = 'inventoryOn';
    if (this.data[key] === val) return;                        // 已选中，不重复写库

    if (!this.data.shopBaseLoaded) await this.loadShopBase();
    const prev = this.data[key];
    this.setData({ [key]: val });                              // 乐观更新
    try {
      await api.call('saveShopSetting', {
        name: this.data.shopName,
        remark: this.data.shopRemark,
        switches: { inventory: val },
        client_request_id: 'cm_' + Date.now(),
      });
      wx.showToast({ title: TERMS.calcMethod.switchSaved, icon: 'success' });
      this.refreshCalcSummaries();   // 口径变了 ⇒ 摘要跟着变
    } catch (err) {
      this.setData({ [key]: prev });                           // 服务端才是权威 → 回滚
      api.toastError(err);
    }
  },

  // 店铺名 / 备注（仅用于切换口径时原样回传，避免被写空）
  async loadShopBase() {
    try {
      const ctx = await api.call('getShopContext', {});
      this.setData({ shopName: ctx.shop_name || '', shopRemark: ctx.shop_remark || '', shopBaseLoaded: true });
    } catch (e) {
      this.setData({ shopBaseLoaded: true });   // 取不到就不回传（后端 undefined = 不动库）
    }
  },

  // round107：「一次性投入」两行摘要（纯提示位，失败不打断填表）
  //   ① 本月一次算清：笔数 + 金额（台账里 mode='lump' 且 start_month = 本月）
  //   ② 本月分月摊：项数 + 本月合计（摊销引擎对 mode='amort' 行的当月计提）
  //   ⚠️ 数据全来自 getAmortSchedule，前端只拼文案 —— 不在前端算钱（口径单源在服务端）。
  async loadAssetCount() {
    try {
      const d = await api.call('getAmortSchedule', { month: this.data.month });
      this.markTruncated(d);
      const lumps = d.lumps || [];
      const assets = d.assets || [];
      const lumpSum = lumps.reduce((s, x) => s + (x.amount_fen || 0), 0);
      // 🔴 R732：摘要必须跟随摊销开关。getAmortSchedule 一直返回 amortize_switch_on（服务端权威），
      //   本页原来没消费它 ⇒ 开关关着仍报「分月摊 ¥4,333」，老板拿去和月报（0）对不上。
      //   fail-closed：字段缺失（老云函数版本）按「未启用」显示，宁可多说一句也不谎报已计入。
      // 🔴 R736：开关已从 UI 删除，但**字段仍在**（历史月份靠它）。v2 生效月起该字段恒 true
      //   ⇒ 正常月份走 `assetAmortSum`；只有翻 2026-11 之前的老月份才会出现「未启用」措辞。
      //   这条分支不是废码 —— 它是老月份唯一还能说清"那个月没扣"的地方。
      const amortOn = d.amortize_switch_on === true;
      const amortSumFn = amortOn ? TERMS.calcMethod.assetAmortSum : TERMS.calcMethod.assetAmortSumOff;
      this.setData({
        assetSummaryLump: lumps.length > 0
          ? TERMS.calcMethod.assetLumpSum(lumps.length, api.fenToYuan(lumpSum, 2)) : '',
        assetSummaryAmort: assets.length > 0
          ? amortSumFn(assets.length, api.fenToYuan(d.total_amount_fen || 0, 2)) : '',
      });
    } catch (e) {
      this.setData({ assetSummaryLump: '', assetSummaryAmort: '' });
    }
  },

  // round104：库存摘要的唯一算法 —— load() 与 refreshCalcSummaries() 共用，避免两处各写一份
  invSummaryOf(d) {
    const inv = (d && d.inventory) || {};
    return (inv.opening_fen || inv.purchase_fen || inv.closing_fen)
      ? TERMS.calcMethod.consumeInvSummary(
          api.fenToYuan(inv.opening_fen || 0, 2),
          api.fenToYuan(inv.purchase_fen || 0, 2),
          api.fenToYuan(inv.closing_fen || 0, 2))
      : '';
  },

  // round104：只刷新「库存摘要 / 摊销笔数」—— 这两项在子页（inventory / amortize）里改。
  //   **不重建 groups**：重建会用后端值覆盖本页还没保存的草稿（与 onShow 的草稿回填打架）。
  async refreshCalcSummaries() {
    try {
      const d = await api.call('getLedger', { month: this.data.month });
      this.markTruncated(d);
      const sw = d.switches || {};
      this.setData({
        inventoryOn: !!sw.inventorySwitchOn,
        invSummary: this.invSummaryOf(d),
      });
      this.loadAssetCount();   // round107：两行摘要无条件拉（内部已静默兜底）
    } catch (e) { /* 摘要刷新失败不打扰：本页主流程不受影响 */ }
    // 🔴 R578 / #101：完成度在**独立方法**里算（放在 try 之外 ⇒ 云失败时这条提示仍要显示）。
    //   为什么拆出去：本函数被 A8-⑤ 约束「不得出现 groups 字面」（防后端值覆盖未保存草稿），
    //   而完成度必须读 groups ⇒ 只能单独一个方法，读与写分开守。
    this.refreshCompletion();
  },

  /**
   * 🔴 R578 / #101：核心 4 组完成度（本地算、零采集、不上报、不参与计算）。
   * 只读 groups，**绝不 setData groups**；四组全填完 ⇒ note 为空 ⇒ 界面整条不渲染。
   */
  refreshCompletion() {
    // 🔴 R591：第 5 项原料消耗必须一起算 —— 漏了它，老板填满 4 组就看到"齐了"，
    //   而利润里根本没扣食材（虚高 30%+），且不报错。库存开着时由系统倒轧，不催。
    const comp = completionOf(this.data.incomeGroups, this.data.expenseGroups, null, {
      consumeMode: this.data.inventoryOn ? 'inventory' : 'direct',
      directConsumeYuan: this.data.directConsumeYuan,
      consumeLabel: TERMS.ledger.entryConsumeLabel,
    });
    // 🔴 R592：拆成「标题 + 名单」两行 —— 标题说清这是怎么算的，名单说清还差谁。
    //   R595：一项没填时标题换成**利润公式**（不再是「就能看到赚不赚钱」那种断言式承诺）；
    //   填了一半就只说还差几项（已经填过的人不需要再被数一遍总数）。
    comp.note = comp.done ? '' : comp.missingText;
    comp.noteTitle = comp.done ? '' : (comp.filled === 0
      ? TERMS.ledger.entryStartFormula
      : TERMS.ledger.entryLeftTitle(comp.total - comp.filled));
    this.setData({ entryCompletion: comp });
  },

  goInventory() { wx.navigateTo({ url: '/subpkg/biz/month/inventory?month=' + this.data.month }); },
  goAmortize() { wx.navigateTo({ url: '/subpkg/biz/month/amortize?month=' + this.data.month }); },

  // ===== round217 · 保存前缺项软提示（接 v1.1 §六 的二期「不硬拦」）=====
  //   🔴 为什么做：M1 的输出是利润，「房租忘填」是**方向性错误**（利润虚高、看着赚钱其实亏），
  //      远比「多填一项」严重；而费用侧已经铺了行，判「铺的行里有没有空值」成本极低。
  //   🔴 为什么软：免租期 / 自有物业 / 租金已含水费都是真实情形 ⇒ 只问一句，**绝不阻断保存、不参与计算**。
  //   🔴 项名单源 = `TERMS.ledger.missingWarnItems`（本页不写死任何项名）；命中不了种子项即失守，由 E7 守卫。
  missingWarnKey() {
    const app = getApp();
    const shopId = (app && app.globalData && app.globalData.shop_id) || '';
    return MISS_WARN_KEY + shopId + '_' + this.data.month;
  },
  missingWarned() { try { return !!wx.getStorageSync(this.missingWarnKey()); } catch (e) { return false; } },
  markMissingWarned() { try { wx.setStorageSync(this.missingWarnKey(), 1); } catch (e) { /* 存不了不影响保存 */ } },

  // 返回「单源点名要填、但这一行还是空的」项名清单（行被删掉也算 —— 那正是要让人确认的情形）
  missingRecurringNames() {
    const want = TERMS.ledger.missingWarnItems || [];
    if (!want.length) return [];
    const g = (this.data.expenseGroups || []).find((x) => x.category === 'operation');
    if (!g) return [];
    const filled = {};
    (g.rows || []).forEach((r) => {
      const n = (r.subItem || '').trim();
      if (n && this._hasVal(r.amountYuan)) filled[n] = true;
    });
    return want.filter((n) => !filled[n]);
  },
  // 「去填」⇒ 把运营费用那一组展开（不保存、不跳页），让老板就地补数
  revealMissingExpense() {
    const gi = (this.data.expenseGroups || []).findIndex((g) => g.category === 'operation');
    if (gi < 0) return;
    const groups = this.data.expenseGroups.slice();
    const g = Object.assign({}, groups[gi], { expanded: true });
    groups[gi] = g;
    this.setData({ expenseGroups: groups });
  },

  // ===== R899d · 「整类合计」与「细项明细」并存 ⇒ 保存前必须问 =====
  //   病灶（页面桩真跑复现，非推断）：
  //     折叠态填「运营费用合计」= 5000 → 展开，那 5000 仍在 rows[0]（subItem 为空）
  //     → 点「+ 添加细项」加「水费」= 2000 → buildItems 按「有金额就提交」过滤
  //     ⇒ 提交 [{'',5000}, {'水费',2000}] = ¥7000（老板以为填的是 5000）
  //   根因：`buildItems` 不区分「整类合计行」与「细项行」，两者语义互斥却都能落库。
  //   🔴 为什么现在才暴露：首月 ensureRecurring 把核心组默认展开，老板直接填细项，走不到这条路。
  //      一旦「首月默认折叠」（方案 C）上线，这条就成了主路径 ⇒ 必须先修。
  //   为什么问而不是自动选：两种意图都可能为真，静默选任一边都会丢掉老板要的数。
  detectTotalDetailConflict(groups) {
    const out = [];
    (groups || []).forEach((g, gi) => {
      const rows = g.rows || [];
      // 「整类合计行」= 没名字、有金额。同一组正常只有一行，取第一行即可。
      const totalRow = rows.find((r) => !String(r.subItem || '').trim() && this._hasVal(r.amountYuan));
      if (!totalRow) return;
      // 「细项行」= 有名字、有金额（或数量）。没名字没金额的空行不算。
      const detailRows = rows.filter((r) => {
        const n = String(r.subItem || '').trim();
        return !!n && (this._hasVal(r.amountYuan) || this._hasVal(r.qty));
      });
      if (!detailRows.length) return;
      let detailFen = 0;
      detailRows.forEach((r) => { detailFen += api.yuanToFen(r.amountYuan); });
      out.push({
        gi,
        label: g.label,
        totalFen: api.yuanToFen(totalRow.amountYuan),
        detailFen,
        names: detailRows.map((r) => String(r.subItem).trim()),
      });
    });
    return out;
  },

  // 按老板的选择清掉另一半：byDetail=true ⇒ 清「整类合计行」；否则清「细项行」。
  //   ⚠️ 只清金额、不删行 —— 删行是破坏性的且会被「至少留一行」护栏拦住；
  //      清金额后那些行变成空行，`buildItems` 自然跳过（它按「有金额」过滤）。
  resolveTotalDetailConflict(key, gi, byDetail) {
    const groups = (this.data[key] || []).slice();
    const g = Object.assign({}, groups[gi]);
    const rows = (g.rows || []).map((r) => Object.assign({}, r));
    if (byDetail) {
      // 清整类合计行：名字为空且原来有金额的那一行
      rows.forEach((r) => { if (!String(r.subItem || '').trim() && this._hasVal(r.amountYuan)) r.amountYuan = ''; });
    } else {
      // 清细项行：把有名字的行的金额/数量清空（名字保留，老板还能看见自己填过哪几项）
      rows.forEach((r) => {
        if (String(r.subItem || '').trim()) { r.amountYuan = ''; if (this._hasVal(r.qty)) r.qty = ''; }
      });
    }
    g.rows = this.decorateRows(g, rows);
    groups[gi] = g;
    this.setData({ [key]: groups });
  },

  // 归档守卫 + 保存（保存时带已有库存数据，避免丢失）
  onSave() {
    if (this.data.readOnly) {
      wx.showModal({ title: TERMS.inputPage.archiveReadonly, content: TERMS.inputPage.confirmLocked, showCancel: false });
      return;
    }
    const doSave = () => this.save(!!this.data.isArchive); // 归档补录 → archive_override
    // 归档宽限期的二次确认（原逻辑，原样保留）
    const proceed = () => {
      if (this.data.isArchive && this.data.inGrace) {
        wx.showModal({
          title: TERMS.inputPage.saveArchiveOverride,
          content: TERMS.inputPage.confirmGraceSave,
          confirmColor: '#1e3a5f',
          success: (r) => { if (r.confirm) doSave(); },
        });
      } else {
        doSave();
      }
    };
    // 🔴 R600（技术债清偿）：保存前**必须让读不成的金额出声**。
    //   原先只有页顶横幅（R426/R419 设计），而保存按钮在页底 ⇒ 老板滑到按钮时横幅早出视野，
    //   读不成的金额被按 0 存进去、零报错 = 本仓头号危害。
    //   为什么这里**用确认弹窗而不是硬拦**：M1 的费用行允许负数（冲红/退款），`classifyAmount` 判 NEGATIVE 为不可读，
    //   硬拦会把合法录入堵死 ⇒ 给「去修改 / 仍保存」两条路，默认动作是去核对，但不夺走他的保存权。
    const badN = this.checkAmounts();
    if (badN > 0) {
      wx.showModal({
        title: TERMS.ui.amountBadTitle,
        content: TERMS.ui.amountBadBodyCount(badN),
        confirmText: TERMS.ui.amountBadGoFix,
        cancelText: TERMS.ui.amountBadSaveAnyway,
        success: (r) => { if (r.cancel) proceed(); },   // 「仍保存」⇒ 照常走后续（缺项提示 / 归档确认）
        fail: () => proceed(),                          // 弹窗失败绝不阻断保存（与缺项提示同一条纪律）
      });
      return;
    }
    // 🔴 R899d：**「整类合计」与「细项明细」并存**时必须问口径。
    //   详见 detectTotalDetailConflict 的注释（折叠态填合计 → 展开加细项 ⇒ 两者都提交、金额翻倍）。
    //   为什么放在 badN 之后：读不成的金额先修（那是"这格根本不是数"），冲突是"两个都对但重复了"。
    const conflicts = this.detectTotalDetailConflict(this.data.incomeGroups)
      .map((c) => Object.assign({ key: 'incomeGroups' }, c))
      .concat(this.detectTotalDetailConflict(this.data.expenseGroups)
        .map((c) => Object.assign({ key: 'expenseGroups' }, c)));
    if (conflicts.length) {
      // 防极端：若同一批冲突在清过一次后仍然存在（resolve 失效），停手并交回老板，不递归到死
      const sig = conflicts.map((c) => c.key + ':' + c.gi).join(',');
      if (this._conflictSig === sig) {
        this._conflictSig = '';
        wx.showToast({ title: TERMS.ledger.totalDetailLoopStop, icon: 'none' });
        return;
      }
      this._conflictSig = sig;
      const one = conflicts.length === 1;
      const first = conflicts[0];
      wx.showModal({
        title: TERMS.ledger.totalDetailTitle,
        content: one
          ? TERMS.ledger.totalDetailBody(first.label, '¥' + api.fenToYuan(first.totalFen, 2),
            '¥' + api.fenToYuan(first.detailFen, 2), first.names.join(TERMS.ledger.presetHintSep || '、'))
          : TERMS.ledger.totalDetailBodyMulti(conflicts.map((c) => c.label).join(TERMS.ledger.presetHintSep || '、')),
        confirmText: TERMS.ledger.totalDetailByDetail,   // 「按明细」⇒ 清掉合计行
        cancelText: TERMS.ledger.totalDetailByTotal,     // 「按合计」⇒ 清掉明细行的金额
        success: (r) => {
          const byDetail = !!r.confirm;
          conflicts.forEach((c) => this.resolveTotalDetailConflict(c.key, c.gi, byDetail));
          this._conflictSig = '';
          this.onSave();   // 处理完重走一遍（此时应已无冲突；_conflictSig 兜底防死循环）
        },
        // 弹窗失败 ⇒ **不保存**（fail-closed）：宁可让老板再点一次，也不能按没确认的口径落库
        fail: () => { this._conflictSig = ''; wx.showToast({ title: TERMS.ledger.totalDetailLoopStop, icon: 'none' }); },
      });
      return;
    }
    // round217：先过一次「缺项软提示」（每个账套每月只问一次；问过就不再打扰）
    const miss = this.missingRecurringNames();
    if (miss.length && !this.missingWarned()) {
      wx.showModal({
        title: TERMS.ledger.missingWarnTitle,
        content: TERMS.ledger.missingWarnBody(miss.join(TERMS.ledger.presetHintSep || '、')),
        confirmText: TERMS.ledger.missingWarnGo,
        cancelText: TERMS.ledger.missingWarnSave,
        success: (r) => {
          this.markMissingWarned();   // 两个分支都记：本月不再重复打扰
          if (r.confirm) { this.revealMissingExpense(); return; }   // 「去填」⇒ 不保存
          proceed();                                                // 「仍保存」⇒ 照常走归档确认
        },
        fail: () => { this.markMissingWarned(); proceed(); },       // 弹窗失败也绝不阻断保存
      });
      return;
    }
    proceed();
  },

  // ===== R308：沿用上月（**只带费用侧**）=====
  // 🔴 为什么只带费用：餐饮的**费用结构月度稳定**（房租/人工/水电/固定支出），而**收入月月变**。
  //   预填收入 = 诱导老板"忘了改" ⇒ 静默错账（本仓头号危害）⇒ 收入侧**一律留空**，让他照实填。
  // 🔴 不能静默覆盖：本月费用侧只要已有任何非空金额，必须先弹确认（不许悄悄抹掉已填的数）。
  async onCarryExpense() {
    if (this.data.readOnly) {
      wx.showModal({ title: TERMS.inputPage.archiveReadonly, content: TERMS.inputPage.confirmLocked, showCancel: false });
      return;
    }
    if (this._carryBusy) return;
    const prev = this.prevMonthOf(this.data.month);
    if (!prev) return;
    const hasAmount = (r) => String((r && r.amountYuan) || '').trim() !== '';
    const dirty = (this.data.expenseGroups || []).some((g) => (g.rows || []).some(hasAmount));
    const run = async () => {
      this._carryBusy = true;
      try {
        const d = await api.call('getLedger', { month: prev });
        this.markTruncated(d);
        // 只带**有金额**的项：上月全空的细项不铺出来（否则本月凭空多出一堆空行）
        const items = (d.expense_items || []).filter((it) => (Number(it && it.amount_fen) || 0) !== 0
          || (it.sub_items || []).some((si) => (Number(si && si.amount_fen) || 0) !== 0));
        if (!items.length) { wx.showToast({ title: TERMS.ledger.carryEmpty, icon: 'none' }); return; }
        // 复用既有装配口（与「读回本月账」同一函数）⇒ 行模型/decorate/notes 全部一致，不另造一套
        const expenseGroups = this.rebuildFromItems(TERMS.ledger.expense, items, TERMS.ledger.expenseScope, TERMS.ledger.expenseItemNotes);
        this.setData({ expenseGroups });
        wx.showToast({ title: TERMS.ledger.carryDone, icon: 'none' });
      } catch (e) {
        api.toastError(e);
      } finally {
        this._carryBusy = false;
      }
    };
    if (dirty) {
      wx.showModal({
        title: TERMS.ledger.carryBtn,
        content: TERMS.ledger.carryOverwrite,
        success: (r) => { if (r.confirm) run(); },
      });
      return;
    }
    await run();
  },

  // 组装提交：每大类 → sub_items（云函数汇总大类金额，前端不汇总）；旧调用兼容（无细项时也走 sub_items 单行）
  buildItems(groups) {
    return groups.map((g) => {
      return {
        category: g.category,
        name: g.label,
        // ⚠️ 堂食预设渠道是「全集常驻」，多数行是空的 ⇒ 只提交**填了金额**的行，
        //    否则每保存一次就往后端塞一堆空 sub_item（G10i 守）。
        //    注意：快速模式单行（无名、有金额）必须保留 ⇒ 判据看金额，不看名字。
        // 🔴 R162：外卖快速模式的行**可能只有订单数、还没填金额** ⇒ 判据同样放宽为「金额 或 订单数」。
        //   堂食/费用类行没有 qty ⇒ `_hasVal(r.qty)` 恒 false，行为与改动前**逐行等价**（无回归）。
        sub_items: g.rows
          .filter((r) => this._hasVal(r.amountYuan) || this._hasVal(r.qty))
          .map((r) => {
            const it = { sub_item: (r.subItem || '').trim(), amount_fen: api.yuanToFen(r.amountYuan) };
            // 🔴 R896nzz 旧账兼容：rebuildFromItems 给「没有 qty 的老行」填 ''，
            //   而 Number('') === 0 ⇒ 旧账只是打开再保存就会凭空写入 qty=0
            //   （订单数输入框已随 gross 分项模式一并删除，老板看不见也改不了）。
            //   只在 qty 真有值时才转换，落实 rebuildFromItems「不填、不臆造」的契约。
            const qRaw = r.qty;
            const qHas = qRaw !== undefined && qRaw !== null && String(qRaw).trim() !== '';
            const q = qHas ? Number(qRaw) : NaN;
            if (Number.isInteger(q) && q >= 0) it.qty = q;
            return it;
          }),
      };
    });
  },

  async save(archiveOverride) {
    try {
      // 🔴 R470：**无店铺态不要发写请求**。服务端只会回 INVALID_PARAM，
      //   而前端把参数错误映射成「填写有误」⇒ 老板以为是自己填错了，其实是一家店都没有。
      const _app = getApp && getApp();
      if (!(_app && _app.globalData && _app.globalData.shop_id)) {
        wx.showModal({ title: TERMS.exp.noShop, content: TERMS.exp.noShopHint, showCancel: false });
        return;
      }
      ui.setTitle(TERMS.buttons.save);
      await api.call('saveLedger', {
        month: this.data.month,
        income_items: this.buildItems(this.data.incomeGroups),
        expense_items: this.buildItems(this.data.expenseGroups),
        direct_consume_fen: api.yuanToFen(this.data.directConsumeYuan),
        // round107：`lump_sum_fen` **入参已退休** —— 一次性投入改为服务端从台账（shop_amortize 里
        //   mode='lump' 的行）求和，前端不再传标量。少一个可变真相源 ⇒ 也就少一处静默清零的机会。
        // round103：库存不在这里提交（见上）；saveLedger 缺省即可保留库内现值。
        // R977：本月在岗人数（三态：留空传 null = 清空；填了传整数）
        staff_count: (() => {
          const raw = String(this.data.staffCount == null ? '' : this.data.staffCount).trim();
          if (raw === '') return null;
          const n = Number(raw);
          return (Number.isFinite(n) && n > 0) ? Math.round(n) : null;
        })(),
        archive_override: archiveOverride || undefined,
        client_request_id: 'li_' + Date.now(),
      });
      this.setData({ saved: true });
      wx.removeStorageSync(ss.shopKey(DRAFT_KEY + this.data.month)); // 已保存 → 清草稿
      wx.showToast({ title: TERMS.ui.savedDone, icon: 'success' });
      setTimeout(() => wx.navigateBack(), 500);
    } catch (e) { api.toastError(e); }
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },
});