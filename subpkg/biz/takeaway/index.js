// subpkg/biz/takeaway/index.js —— M3.17 外卖单均 + M3.32 补贴拆行/固定佣金（纯试算页）
//
// ⚠️ 计算下沉：本页**不做任何金额口径计算**，只把用户录入转成分、喂给纯计算单源
//   `utils/takeawayDerive.js`（calcTakeawayOrder / resolveCommission / reverseListedPrice）。
//   试算结果**不落库**；只把「平台参数默认值」经 saveShopSetting 存 shop_switch。
// ⚠️ 付费域：M3 外卖属付费功能（m3_takeaway）。**A9（2026-11-05）后墙的位置变了**：
//   原为「点计算时拦」（fetchEntitlement 假 ⇒ openPaywall 并 return，用户一个字看不到）——
//   违反规范 v1.1 铁律 R1「算免费、拿走收费」。现为：
//     · 「算」→ 免费，汇总恒出；
//     · 「逐行毛利明细」→ 按权益分层（免费档不下发行数据，不是前端隐藏）；
//     · 「挂牌价反算」→ 仍收费（这是"该定多少钱"，本页最值钱的结论）。
//   三处口径统一走 fetchEntitlement，不自造判断分支（与 R159 一致）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { openPaywall } = require('../../../utils/paywall.js');
const { fetchEntitlement } = require('../../../utils/entitlement.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { calcTakeawayOrder, reverseListedPrice } = require('../../../utils/takeawayDerive.js');
// 🔴 R885：粘贴导入纯逻辑（文本→矩阵 + 6类校验），前端单源，不碰云函数解析副本
const { parsePastedText, detectColumnsByHeader, validateRows } = require('../../../utils/pasteParser.js');
// 🔴 R259：产品级开关**单源**（账单导入暂停展示）。⚠️ 只作用"账单"，形态 A/B/C 不受影响 ——
//   它们与账单同出一个 tab 与同一个云函数（云函数按表头自动判形态），藏整个 tab 会连带
//   砍掉外卖单品复盘的输入通道。详见 utils/featureFlags.js 头注 + NOTE_2026-10-10。
const FLAGS = require('../../../utils/featureFlags.js');
// 🔴 R303：形态 C 导入的**一级校验**（纯函数 · 零外部依赖）—— 表内自洽的错，导之前就报出来
const { checkImportShape, coveredDates } = require('../../../utils/importSanity.js');
// 🔴 R596：金额「读不成」判定（与 M1/M2/M3/库存/资产/矩阵/团购同一件，见 utils/amountInput.js 头注）
const AmountInput = require('../../../utils/amountInput.js');

const TK = TERMS.ledger.takeaway;
// R615 M3 决策台：外卖瀑布（纯函数，零云函数改动）
const M3D = require('../../../utils/m3Decision.js');

// 🔴 表形态**机器值**（必须与云函数 cloudfunctions/importSalesBill/service.js::DISH_SHAPES 逐字一致）。
//   契约：云函数返回的 `shape` 是 **机器值**（'dish_sales' / 'combo_detail' / 'waimai_goods'），
//   不是字母序号。曾在此写 `d.shape === 'C'` ⇒ 与 'waimai_goods' 永不相等 ⇒ **恒走账单分支**
//   （真实缺陷：形态 C 表格渲染出「平台/识别到/归月到」全空白、无平台 picker、门禁必挂）。
//   伴侣守卫：tools/check_shape_machine_value.js。
const DISH_SHAPES = {
  A: 'dish_sales',
  B: 'combo_detail',
  C: 'waimai_goods',
  // R432（队列 #43）：京东外卖「订单导出」—— 商品混装在一列，云函数侧新解
  D: 'jd_order_export',
  // 🔴 R913ad：通用菜品表（老板自己做的表：日期/品名/销量/销售额）。
  //   必须与云函数逐字一致 —— 漏了就是  ⇒ 恒假 ⇒ 掉进账单分支。
  //   伴侣守卫：tools/check_shape_machine_value.js（V-2-⑤ 查「页面键集 ⊇ 云函数键集」）。
  G: 'generic_menu',
  // 🔴 R585：DSI-1 标准格式（AI 整理好的表）。**必须与云函数逐字一致** ——
  //   这是本页第二份副本，改云函数时极易漏改 ⇒ 漏了就是 `DISH_SHAPES.S === undefined`
  //   ⇒ `d.shape === undefined` 恒假 ⇒ DSI-1 掉进账单分支 `p.totals.amountFen` 抛 TypeError
  //   ⇒ 被 catch 吞成一句「导入失败」（实测：R585 桩跑抓到，静态守卫当时没覆盖键集）。
  //   伴侣守卫：tools/check_shape_machine_value.js 现查「页面键集 ⊇ 云函数键集」。
  S: 'dsi1_standard',
  // S2 = 月渠道汇总：**云函数认得但不受理**（回的是 fail + 人话理由，不走预览分支）。
  //   页面当前不判它，但键集必须与云函数一致 —— 否则「页面漏改副本」这类错就没有判据能抓
  //   （守卫 V-2-⑤ 正是按键集覆盖来判的）。
  S2: 'dsi1_summary',
};

// 🔴 R590：DSI-1 的列名（给「让 AI 帮我转」那段指令用）。
//   ⚠️ 为什么前端要抄一份：小程序包**不能 require 云函数目录**（云函数不在包内）。
//   所以这里是**第二份副本** —— 与 subpkg 之于 DISH_SHAPES 同款问题。
//   待遇也同款：tools/check_import_ai_fix.js 跨目录对拍两边逐字一致，改了云函数没改这里就判红。
//   意义：这份列名会**写进给 AI 的指令**，一旦和解析器不一致，就是在教 AI 产一个我们不认的表。
const DSI_HEADERS = ['日期', '渠道', '平台', '商品名称', '销量', '销售额', '备注'];

// v1.7 形态 C（外卖商品销量）：外卖平台选择项（label 来自 terms 单源；不含 pos —— 堂食不走这条路）
// 🔴 R246：加京东 —— 但**只列 `jd_sku`**（SKU 级 = 商品销量表，正是形态 C 要的表型）；
//   `jd_order`（订单级）是**账单**、走对账路（M3 外卖账单导入），不是"商品销量表" ⇒ 不进本 picker。
//   ⚠️ 两个 enum 值仍都在 `reviewPlatformNames` 里登记（榜单显示名要用），只是 picker 不列 jd_order。
// 🔴 R303（R300 §5.5 定案）· **picker 只列"有真实准确样本证据"的平台**：
//   · `taobao`（淘宝闪购）—— **唯一**有实测样本的：`importSalesBill/service.js:399` 注释
//     「样例已到货（R258/R259 实测：淘宝闪购「商品下载」355 行 = 7 天 × 51 商品）」⇒ 保留。
//   · `other` —— **必须留**：导入区已明文承诺「不会从后台导也没关系 —— 自己用 Excel 列这 3 列，
//     一样能导入」（terms `importColsBody`）⇒ 删了它等于**打断这条不依赖任何平台的自救路径**。
//   · `meituan` / `jd_sku` —— **移出**：李老师 2026-10-17 口供「**京东、美团提供的表不准确**」，
//     且无任何实测样本。军规「**先补验再窄范围承诺**」：列在 picker 里＝我们承诺他能导
//     ⇒ 对不准的平台做确定性承诺，就是「静默错账」的入口。他手上有准确表时仍可走 `other`。
//   · `eleme` —— 从未验证过 ⇒ 同纪律不列名（需要时归 `other`）。
// ⚠️ `TERMS.card.reviewPlatformNames` 的**历史键必须全留**（meituan / eleme / jd_order / jd_sku / taobao / other）
//   —— 已落库的历史数据显示名靠它，删了会让**历史榜单漏出机器值**（R271 老坑）。已核：6 键齐全。
// 🔴 R883（李老师定调）：**不再防外卖**，改成「统一按堂食、让老板确认一句」。
//   为什么加 `pos` 进 picker：老板手上最常见的表只有 4 列（日期/商品名称/销量/销售额），
//   表头与外卖形态 C 完全同构 ⇒ `detectDishShape` 判成 C ⇒ 此前 picker 只有 taobao/other
//   ⇒ platform 永远 ≠ 'pos' ⇒ **这类表根本进不了堂食四象限**（主路径被阻断）。
//   现在 picker 第一项就是「堂食（本店收银）」，且**默认选它** —— 老板进来不用挑，
//   直接就是他最常导的堂食；真导外卖的再自己改（改完有明显口径提示）。
//   ⚠️ 其余平台选项的取舍（meituan/jd_sku/eleme 不列名）**维持 R303 原判**，不因本轮改动放宽。
const IMPORT_PLATFORM_OPTIONS = ['pos', 'taobao', 'other']
  .map((v) => ({ value: v, label: (v === 'pos' ? '堂食（本店收银）' : (TERMS.card.reviewPlatformNames[v] || v)) }));

// 🔴 R271：平台机器值 → 显示名（**唯一映射处**）。
//   `reviewPlatformNames` 里不含 'pos'（那是堂食，非外卖平台）⇒ 单独兜底，否则界面会漏出机器值。
function platformLabel(v) {
  const p = String(v || '');
  if (!p) return '';
  if (p === 'pos') return '堂食';
  return TERMS.card.reviewPlatformNames[p] || p;
}
// 上次导入平台的本地记忆（按店铺隔离；存本机即可，换机/换人 ⇒ 回到未选，不会选错）。
function lastPlatformKey() {
  const sid = (typeof getApp === 'function' && getApp().globalData && getApp().globalData.shop_id) || '';
  return 'last_import_platform_' + sid;
}

// 🔴 R250：甲级门禁失败**原因**映射（按 `grade.failures[0].code`）。
//   现场：李老师导入京东「sku对账单下载」（**只有表头的空模板**）⇒ 云函数回
//   `CHANNEL_EMPTY 未解析到任何数据行`，而界面只有一句「门禁未通过，已阻断导入」
//   ⇒ 他看不出"是这份文件没数据"，只能反复重试。原因必须透出。
//   口径：**不直接显示云函数原文**（那会让英文 code / 技术措辞漏到界面），一律经本表映射到
//   `TERMS.ledger.takeaway.*`；未登记的 code 走 `importFailRow` 兜底（fail-safe，不静默）。
//   ⚠️ 键必须与云函数 `service.js::checkGradeA` 产出的 code 逐字一致（漏一个 ⇒ 兜底文案，不空白）。
const FAIL_REASON_KEY = {
  CHANNEL_EMPTY: 'importFailEmpty',
  CHANNEL_TOTAL_MISSING: 'importFailTotal',
  SCHEMA_PLATFORM: 'importFailPlatform',
  SCHEMA_BIZDATE: 'importFailRow',
  SCHEMA_AMOUNT: 'importFailRow',
  SCHEMA_QTY: 'importFailRow',
  REQUIRED_SHOP_ID: 'importFailRow',
  REQUIRED_BIZDATE: 'importFailRow',
  REQUIRED_AMOUNT: 'importFailRow',
};

// 门禁失败 ⇒ 一句人话原因（无失败/未登记 code ⇒ 空串，界面不渲染那一行）。
function failReasonText(grade) {
  const f = grade && grade.failures && grade.failures[0];
  if (!f) return '';
  const key = FAIL_REASON_KEY[f.code] || 'importFailRow';
  return TK[key] || '';
}

const _ridPrefix = 'k' + Date.now().toString(36) + '_';
let _ridSeq = 0;
function ensureRid(r) {
  if (!r) r = {};
  if (!r.rid) r.rid = _ridPrefix + (_ridSeq++).toString(36);
  return r;
}
function newItem() { return ensureRid({ card_id: '', card_name: '', qty: '1' }); }
function newPack() { return ensureRid({ material_id: '', qty: '1', unit_price_yuan: '' }); }
function defaultParams() {
  return {
    commission_mode: 'rate',
    commission_rate: '6',
    commission_min_yuan: '',
    commission_fixed_yuan: '',
    delivery_fee_yuan: '',
    delivery_subsidy_yuan: '',
    promo_yuan: '',
    pack_fee_yuan: '',
    delivery_customer_yuan: '',
    // 🔴 R716：本单商家实收（选填）。填了就用它算利润，且**不再逐项扣费**（已扣在里面）。
    //   空串 = 未填 = 退回按上面参数估算 —— 不能把 0 当「这单实收 0 元」。
    actual_receipt_yuan: '',
    // 🔴 R926m M5：外卖实付价（顾客下单页价格），选填。实收优先于它（功夫）——因此只在未填实收时显示。
    listed_price_yuan: '',
    s_user: { amount_yuan: '', payer: '' },
    s_merchant: { amount_yuan: '', payer: 'merchant' },
  };
}

Page({
  data: {
    t: {
      title: TK.title,
      modeCash: TK.modeCash,
      modeAccrual: TK.modeAccrual,
      modeCashDesc: TK.modeCashDesc,
      modeAccrualDesc: TK.modeAccrualDesc,
      // 🔴 R780：折叠入口文案（结果区下方，不是页面顶部）
      moreCaliber: TK.moreCaliber,
      moreCaliberHint: TK.moreCaliberHint,
      commissionBaseNote: TK.commissionBaseNote,
      amountBadTip: TERMS.ui.amountBadTip,
      qtyBadTip: TK.qtyBadTip,
      dishTitle: TK.dishTitle,
      dishPriceNote: TK.dishPriceNote,
      dishPick: TK.dishPick,
      dishPickPh: TK.dishPickPh,
      qty: TK.qty,
      addDish: TK.addDish,
      packTitle: TK.packTitle,
      packNote: TK.packNote,
      packTempPh: TK.packTempPh,
      packQty: TK.packQty,
      addPack: TK.addPack,
      paramsTitle: TK.paramsTitle,
      commissionMode: TK.commissionMode,
      commissionModeRate: TK.commissionModeRate,
      commissionModeFixed: TK.commissionModeFixed,
      commissionRate: TK.commissionRate,
      commissionRatePh: TK.commissionRatePh,
      commissionMin: TK.commissionMin,
      commissionMinPh: TK.commissionMinPh,
      commissionFixed: TK.commissionFixed,
      commissionFixedPh: TK.commissionFixedPh,
      deliveryFee: TK.deliveryFee,
      deliverySubsidy: TK.deliverySubsidy,
      promoFee: TK.promoFee,
      packFee: TK.packFee,
      packFeePh: TK.packFeePh,
      deliveryCustomer: TK.deliveryCustomer,
      deliveryCustomerPh: TK.deliveryCustomerPh,
      // R716：本单实收（可选）—— 填了按它算利润，不填按上面费率估
      actualTitle: TK.actualTitle,
      actualLabel: TK.actualLabel,
      actualPh: TK.actualPh,
      actualNote: TK.actualNote,
      actualModeTip: TK.actualModeTip,
      // R926m 三司一致方案
      actualTooHighTip: TK.actualTooHighTip,
      listedPriceLabel: TK.listedPriceLabel,
      listedPricePh: TK.listedPricePh,
      listedPriceNote: TK.listedPriceNote,
      paramsFoldTitle: TK.paramsFoldTitle,
      marginNote: TK.marginNote,
      marginNoteEstimate: TK.marginNoteEstimate,
      estimateNote: TK.estimateNote,
      accrualUnavailable: TK.accrualUnavailable,
      subsidyTitle: TK.subsidyTitle,
      subsidyUser: TK.subsidyUser,
      subsidyMerchant: TK.subsidyMerchant,
      payer: TK.payer,
      payerUnset: TK.payerUnset,
      payerMerchant: TK.payerMerchant,
      payerPlatform: TK.payerPlatform,
      resultTitle: TK.resultTitle,
      payment: TK.payment,
      // R716：实测模式下同一行改叫「标准单应付」（那个数不再是顾客实付）
      stdPayment: TK.stdPayment,
      receipt: TK.receipt,
      profit: TK.profit,
      receiptRate: TK.receiptRate,
      wfTitle: TK.wfTitle,
      wfReceipt: TK.wfReceipt,
      dishCost: TK.dishCost,
      packCost: TK.packCost,
      revenue: TK.revenue,
      expense: TK.expense,
      reverseTitle: TK.reverseTitle,
      targetProfit: TK.targetProfit,
      reverseBtn: TK.reverseBtn,
      reverseResult: TK.reverseResult,
      rateLowHint: TK.rateLowHint,
      // M3.17 账单导入（批次 F 阶段① 第二 tab）
      importTab: TK.importTab,
      // R889：两个 tab 说明卡 —— calc 平铺提示 + import 折叠卡（漏登记=真机静默空白）
      tabCalcHintLine: TK.tabCalcHintLine,
      tabDiffTitle: TK.tabDiffTitle,
      tabDiffCalc: TK.tabDiffCalc,
      tabDiffImport: TK.tabDiffImport,
      tabDiffTips: TK.tabDiffTips,
      importPick: TK.importPick,
      // 🔴 R712：点按钮会跳到微信聊天列表（平台唯一能读文件的路），必须**先**说。
      importWechatHint: TERMS.ui.importWechatHint,
      importPickHint: TK.importPickHint,
      // R282：导入「去哪下载这张表」引导 —— 🔴 页面 t:{} 是**逐条列举**，
      //   漏登记 = 页面静默空白（本仓已踩过的红线，守 check_page_terms）。
      importWhereTitle: TK.importWhereTitle,
      importWhereBody: TK.importWhereBody,
      importColsTitle: TK.importColsTitle,
      importColsBody: TK.importColsBody,
      importPlatformLabel: TK.importPlatformLabel,
      importRowsLabel: TK.importRowsLabel,
      importMonthsLabel: TK.importMonthsLabel,
      importTotalLabel: TK.importTotalLabel,
      importExcludedLabel: TK.importExcludedLabel,
      // R585：DSI-1 分渠道预览（一份表可含多平台）
      importDsiChannelsLabel: TK.importDsiChannelsLabel,
      importDsiDaysLabel: TK.importDsiDaysLabel,
      importDsiDishesLabel: TK.importDsiDishesLabel,
      importRowUnit: TK.importRowUnit,
      importDaysUnit: TK.importDaysUnit,
      importSuccessPlat: TK.importSuccessPlat,
      importConfirm: TK.importConfirm,
      importSuccess: TK.importSuccess,
      importGoLater: TK.importGoLater,
      // P0#8：导入成功结果条（替代原 showModal —— 两出口放不下）；goRecon/goDishReview 见下方
      goRecon: TK.goRecon,
      goDishReview: TK.goDishReview,
      importFail: TK.importFail,
      // 🔴 R250：门禁失败原因四键（`failReasonText()` 按 failures[0].code 取）
      importFailEmpty: TK.importFailEmpty,
      importFailTotal: TK.importFailTotal,
      importFailPlatform: TK.importFailPlatform,
      importFailRow: TK.importFailRow,
      importNoFile: TK.importNoFile,
      importEmpty: TK.importEmpty,
      // R259：账单暂停态文案（第三处登记 —— 漏映射 ⇒ 页面渲染成**空白**且零报错，R124 同族）
      importBillPaused: TK.importBillPaused,
      importBillPausedHint: TK.importBillPausedHint,
      // R271：跨平台重复导入防护 + 回执/暂停态说人话
      importDupTitle: TK.importDupTitle,
      importDupBody: TK.importDupBody,
      importDupFix: TK.importDupFix,
      importBillRecognized: TK.importBillRecognized,
      // v1.7 形态 C（外卖商品销量）：平台机器判不出 ⇒ 必须选平台
      importShapeCHint: TK.importShapeCHint,
      importPickPlatform: TK.importPickPlatform,
      importPickPlatformHint: TK.importPickPlatformHint,
      // R885：粘贴导入（wxml 用到即须登记，否则渲染空白且零报错）
      importPasteTitle: TK.importPasteTitle,
      importPasteHint: TK.importPasteHint,
      importPastePh: TK.importPastePh,
      importPasteBtn: TK.importPasteBtn,
      importParsing: TK.importParsing,
      importPasteErrTitle: TK.importPasteErrTitle,
      // R886：粘贴路径中性报错 + 老用户过渡句（两家复核：Q3/Q1）
      importPasteEmpty: TK.importPasteEmpty,
      importFileFallbackHint: TK.importFileFallbackHint,
      importPasteStatsText: TK.importPasteStatsText,
      importZeroAmountLabel: TK.importZeroAmountLabel,
      // 🔴 R883：导入前体检（覆盖 + 菜名匹配 + 堂食口径确认）—— wxml 用到即须登记，
      //   否则页面渲染成**空白且零报错**（check_page_terms P2-1 会判红，正是防这个）。
      importDineConfirmTitle: TK.importDineConfirmTitle,
      importDineConfirmBody: TK.importDineConfirmBody,
      importDineConfirmOk: TK.importDineConfirmOk,
      importDineConfirmTakeaway: TK.importDineConfirmTakeaway,
      importExistTitle: TK.importExistTitle,
      importExistBody: TK.importExistBody,
      importExistConfirm: TK.importExistConfirm,
      importCardAllOk: TK.importCardAllOk,
      importCardMissing: TK.importCardMissing,
      importCardNoCard: TK.importCardNoCard,
      importCardGoBuild: TK.importCardGoBuild,
      // R715：导错了的自救路径（清除入口在排行榜页）
      importClearFixTitle: TK.importClearFixTitle,
      importClearFixBody: TK.importClearFixBody,
      goClearBills: TK.goClearBills,
      // R286：导入失败「缺哪几列」回执（第三处登记 —— 漏映射 ⇒ 页面渲染成**空白**且零报错）
      importDiagTitle: TK.importDiagTitle,
      importDiagBody: TK.importDiagBody,
      importDiagFound: TK.importDiagFound,
      // R590：认不出表时的「让 AI 帮你转」逃生口（正文只进剪贴板，界面上只留说明+按钮）
      importAiFixHint: TK.importAiFixHint,
      importAiFixBtn: TK.importAiFixBtn,
      importDiagExcluded: TK.importDiagExcluded,
      importDiagMixed: TK.importDiagMixed,
      importDiagEmpty: TK.importDiagEmpty,
      // 🔴 R303 一级校验（标题 + 四条模板；`{n}` 由 js 替换，wxml 不做字符串处理）
      importSanityTitle: TK.importSanityTitle,
      importSanityNoDays: TK.importSanityNoDays,
      importSanityCrossMonth: TK.importSanityCrossMonth,
      importSanityZeroTotal: TK.importSanityZeroTotal,
      importSanityOddAvgPrice: TK.importSanityOddAvgPrice,
      save: TERMS.buttons.save,
      cancel: TERMS.buttons.cancel,
      cur: '¥',
      loading: TERMS.ui.loading,
      // P1 · 逐行毛利（外卖单订单 套餐毛利）
      itemGrossTitle: TK.itemGrossTitle,
      // R716：实测模式下逐行毛利之和会大于本单利润（行毛利没扣平台抽成），必须先讲清
      itemGrossActualNote: TK.itemGrossActualNote,
      itemGrossProfit: TK.itemGrossProfit,
      itemGrossMargin: TK.itemGrossMargin,
      // A9（2026-11-05）：明细锁定条文案（漏映射 ⇒ 渲染成空白且零报错，R124 同族）
      itemGrossLocked: TK.itemGrossLocked,
      itemGrossUnlockBtn: TK.itemGrossUnlockBtn,
      itemComboTag: TK.itemComboTag,
      // ── R234/J4d 行内长提示折叠（本页 2 处：importPickHint 33 字 / importShapeCHint 20 字）──
      // ⚠️ R238：importPickHint 由 22 字改到 **33 字**（补「堂食《菜品销售统计》也从这里导」）——
      //    改的是**文案、不是节点** ⇒ 仍 ≥18 字、仍在折叠块内，`check_hint_fold` 的分层线
      //    （takeaway.keepPlain=1）不受影响。
      // 🔴 三处登记的第二处：漏映射 ⇒ 页面渲染成**空白**且零报错（R124 同族）
      // ⚠️ 引导语在 `TERMS.ledger` 组（跨页复用的通用模式引导语），**不在** TK(takeaway) 里。
      hintFoldShow: TERMS.ledger.hintFoldShow,
      hintFoldHide: TERMS.ledger.hintFoldHide,
    },
    tab: 'calc',          // 'calc' 单均测算 | 'import' 导入
    // 🔴 R259：账单导入开关（单源 utils/featureFlags.js）。false ⇒ 账单预览不展示数字、
    //   不给「确认导入」按钮；形态 A/B/C（堂食菜品统计 / 套餐明细 / 外卖商品销量）照常可导。
    billImportOn: FLAGS.BILL_IMPORT_ENABLED,
    // 🔴 R780：口径不再做成顶部 tab —— 默认就是到手算法；总额法只在结果区下方折叠里看。
    //   mode 保留恒为 'cash'（下游 view 与守卫仍读它），不要再给用户切。
    mode: 'cash',
    moreOpen: false,       // 「更多：换个算法看」默认收起
    // 🔴 R926m M2：逐项费用（老板填不出的费率/推广/逐券拆分）默认折叠，不挡主流程
    paramsOpen: false,
    actualTooHigh: false,  // M4：实收高于"菜品小计+打包费" ⇒ 只提示不硬拦（豆包）
    // R234/J4d：行内长提示折叠（本页 2 处，默认收起）。与月录入页 / M2 / assetEdit / amortize **同一实现**。
    hintFold: {},
    dishes: [],            // 候选卡/套餐（含 card_type）
    items: [newItem()],
    packs: [newPack()],
    params: defaultParams(),
    // 承担方 picker：值序 = ['', 'merchant', 'platform']（未选/商家/平台）
    payerOptions: ['', 'merchant', 'platform'],
    payerLabels: [TK.payerUnset, TK.payerMerchant, TK.payerPlatform],
    badAmountCount: 0,     // 🔴 R596：读不成金额的框数（>0 时横幅提示；计算/反算前硬拦）
    badQtyCount: 0,        // 🔴 R598：读不成份数的框数（行还在，但该行金额按 0 算）
    result: null,          // calcTakeawayOrder 双口径输出
    reverseResultFen: 0,
    targetProfitYuan: '',
    loading: true,
    saving: false,
    // M3.17 账单导入（批次 F 阶段①）
    importFileID: '',      // 云存储 fileID
    // 🔴 R885：粘贴导入（AI 转标准文本→主动粘贴，绕开"文件必须进微信"的限制）
    importPasteText: '',   // 粘贴框内容
    importPasteErrors: [], // 校验错误行 [{row, reason}]，预览里置灰红标
    importPasteStats: null,// { days, rows, skipped, errors }
    importPasteMode: false,// 当前是不是粘贴模式（决定确认时走 paste_import 还是 fileID）
    importPasteStatsText: '', // 校验统计的展示文案（js 拼好，wxml 不做函数/字符串处理）
    importPlatform: '',    // 检测到的平台
    importGrade: null,     // 甲级门禁结果
    importFailReason: '',  // 🔴 R250：门禁失败原因（failures[0].code → 人话），空串 ⇒ 不渲染该行
    importDiagText: '',    // 🔴 R286：认不出表时的「缺哪几列」人话（空串 ⇒ 不渲染）
    // 🔴 R303：一级校验结论（表内自洽的错）。空串 ⇒ 不渲染（没发现问题，**不假报"一切正常"**）
    importSanityText: '',
    importDiagFoundText: '', // R286：表里实际读到的列名（给老板对照自己导的表对不对）
    importAiFixCopiedText: '', // R590：点完复制后的下一步说明（空串 ⇒ 不渲染；不弹窗，原地变文字）
    importAiFixText: '',        // R590：仅在**复制失败**时摊开正文，让老板长按手动选（空串 ⇒ 不渲染）
    importPreview: null,   // 预览 { rows, totals, months, excluded }
    // R585：DSI-1 三条说明（空串 ⇒ 不渲染；与 importSanityText 同款「不假报没问题」约定）
    importDsiNonIntText: '',
    importDsiRefundsText: '',
    importDsiNoPackText: '',
    importPruneWarnText: '',   // R586：清理失败提示（空串 ⇒ 不渲染）
    importAgeWarnText: '',     // R589：日期太旧提示（空串 ⇒ 不渲染）
    importing: false,      // 防重复提交
    // v1.7 形态 C（外卖商品销量）：platform 机器判不出 ⇒ 必须选平台
    importShape: '',                    // 机器值：'' | 'dish_sales' | 'waimai_goods'（见顶部 DISH_SHAPES）
    shapeC: DISH_SHAPES.C,              // wxml 不读 JS 常量 ⇒ 单源经 data 下发（禁止在 wxml 里写字面量）
    // 🔴 R585：DSI-1 标准格式（AI 整理好的表）—— wxml 靠它切换「分渠道」预览卡
    shapeS: DISH_SHAPES.S,
    importPlatformOptions: IMPORT_PLATFORM_OPTIONS,   // [{ value, label }]（label 来自 terms 单源）
    importPlatformIndex: -1,            // -1 = 未选
    importPlatformChoice: '',           // 提交值（形态 C 落库用）
    importPlatformChoiceLabel: '',      // picker 显示名
    importZeroAmountQty: [],            // 预览：零元行（v1.7 C-5）
    importPlatformMissing: false,       // 预览期平台必空（云函数回该标志）⇒ 不据此禁用「确认导入」
    // ===== R271：跨平台重复导入防护 =====
    importDup: null,                    // 云函数回的 { dup, platform, hit, scanned }
    // 🔴 R883：导入前体检（云函数回） —— 覆盖提示 + 菜名匹配 + 堂食口径确认
    importExist: null,                  // { rows, qty, amountFen, from, to } 或 null
    importExistText: '',                // 覆盖提示正文（js 拼好，wxml 不拼字符串）
    importCardMissingText: '',          // 菜名在成本卡里找不到的提示
    importCardNoCardText: '',           // 还没建成本卡
    importIsTakeawayChoice: false,      // 当前 picker 选的是外卖（用于显示口径提示）
    importDupText: '',                  // 警告正文（js 侧拼好，wxml 不做字符串处理）
    importDupFixText: '',               // 「改选『X』覆盖」引导句
    importDupBlock: false,              // 命中 ⇒ 禁用「确认导入」（防销量翻倍）
    importPlatformLabel: '',            // 账单分支：识别到的平台显示名（暂停态要"说清认成了什么"）
    importBillRecognizedText: '',       // 账单分支：「识别到：X · N 行 · M月」（暂停态露出来，别只说"打磨中"）
    // P0#8：导入成功结果条（常驻，给老板明确下一步）
    importDone: false,
    importDoneText: '',
  },

  // R281 O3：支持从枢纽页引导块直达「销量导入」tab —— /subpkg/biz/takeaway/index?tab=import
  //   （原来 onLoad 不读 options ⇒ 引导第③步跳过来仍停在「单均测算」tab，等于白跳）
  onLoad(options) {
    if (options && options.tab === 'import') this.setData({ tab: 'import' });
    // 🔴 R854：记住本页实例属于哪家店 —— 切店后 shopSwitcher 只改 globalData、
    //   不重建页面 ⇒ 内存里的预览与 fileID 会原样带到新店（真桩已复现）。
    this._importShopId = String((getApp().globalData && getApp().globalData.shop_id) || '');
    this.load();
  },

  // 🔴 R854：切店时清空导入会话（预览/fileID/平台/重复检测全部作废）
  _resetImportIfShopChanged() {
    const cur = String((getApp().globalData && getApp().globalData.shop_id) || '');
    if (this._importShopId && cur === this._importShopId) return;
    this._importShopId = cur;
    this.setData({
      importFileID: '', importPlatform: '', importShape: '', importGrade: null,
      importFailReason: '', importDiagText: '', importSanityText: '', importDiagFoundText: '',
      importPreview: null, importDup: null, importPlatformChoice: '', importDone: false,
    });
  },

  onShow() {
    this._resetImportIfShopChanged();
  },

  // R234/J4d：行内提示折叠开关（仓内统一形态，五页同一实现 —— 不各写一套，否则改判据要改五处）。
  onToggleHintFold(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    if (!key) return;                       // 无 key ⇒ 静默返回（不误翻别人的状态）
    const cur = this.data.hintFold || {};
    const next = Object.assign({}, cur);
    next[key] = !cur[key];
    this.setData({ hintFold: next });
  },

  async load() {
    try {
      await api.ensureShop();
      this.syncTitle(this.data.tab);
      // 候选卡/套餐：非套餐卡（单品）+ 套餐卡都可作为一单的组成项
      const cd = await api.call('getCostCard', {});
      const dishes = (cd.list || []).map((c) => ({
        card_id: c.card_code,
        name: c.name || '',
        card_type: c.card_type,
        unit_cost_fen: c.total_cost_fen || 0,
        price_fen: c.price_fen || 0,
      }));
      // 读回平台参数默认值（shop_switch.m3_takeaway_params）
      let params = defaultParams();
      try {
        const sc = await api.call('getShopContext', {});
        if (sc.takeaway_params) {
          const saved = JSON.parse(sc.takeaway_params);
          params = Object.assign(defaultParams(), saved, {
            s_user: Object.assign(defaultParams().s_user, saved.s_user),
            s_merchant: Object.assign(defaultParams().s_merchant, saved.s_merchant),
          });
        }
      } catch (e) { /* 参数读失败用默认，不阻断 */ }
      this.setData({ dishes, params, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  // ===== 录入事件 =====
  // 🔴 R780：只切折叠显示，绝不改 mode / 不动计算（两套数一次算完）
  // 🔴 R926m M2：逐项费用折叠开关
  onToggleParamsFold() { this.setData({ paramsOpen: !this.data.paramsOpen }); },

  // 🔴 R926m M4：实收校验——只提示、不硬拦（豆包：平台补贴场景实收可高于顾客支付额）。
  //   比较基数 = 菜品小计 + 打包费（功夫：**不含配送费**，避免老板填了不含配送费的实收被误报）。
  checkActualTooHigh() {
    const p = this.data.params || {};
    const fen = (v) => Math.round(Number(((Number(v) || 0) * 100).toFixed(10)));
    const receipts = fen(p.actual_receipt_yuan);
    if (receipts <= 0) { if (this.data.actualTooHigh) this.setData({ actualTooHigh: false }); return; }
    let goods = 0;
    (this.data.items || []).forEach((it) => {
      const d = (this.data.dishes || []).find((x) => x.card_id === it.card_id);
      if (d) goods += (Number(d.price_fen) || 0) * (Number(it.qty) || 0);
    });
    const base = goods + fen(p.pack_fee_yuan);
    const tooHigh = base > 0 && receipts > base;
    if (tooHigh !== this.data.actualTooHigh) this.setData({ actualTooHigh: tooHigh });
  },

  onToggleMore() { this.setData({ moreOpen: !this.data.moreOpen }); },
  onItemPick(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const opt = this.data.dishes[Number(e.detail.value)];
    if (!opt) return;
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { card_id: opt.card_id, card_name: opt.name });
    this.setData({ items });
  },
  onItemQty(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const items = this.data.items.slice();
    items[idx] = Object.assign({}, items[idx], { qty: e.detail.value });
    this.setData({ items });
  },
  addItem() { this.setData({ items: this.data.items.concat([newItem()]) }); },
  delItem(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rest = this.data.items.filter((x, i) => i !== idx);
    this.setData({ items: rest.length ? rest : [newItem()] });
  },
  onPackPrice(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const packs = this.data.packs.slice();
    packs[idx] = Object.assign({}, packs[idx], { unit_price_yuan: e.detail.value });
    this.setData({ packs });
    this.checkAmounts(); // 🔴 R596：改打包单价即体检
  },
  onPackQty(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const packs = this.data.packs.slice();
    packs[idx] = Object.assign({}, packs[idx], { qty: e.detail.value });
    this.setData({ packs });
  },
  addPack() { this.setData({ packs: this.data.packs.concat([newPack()]) }); },
  delPack(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const rest = this.data.packs.filter((x, i) => i !== idx);
    this.setData({ packs: rest.length ? rest : [newPack()] });
  },
  onParam(e) {
    const field = e.currentTarget.dataset.field;   // params 顶层字段名
    const params = this.data.params;
    params[field] = e.detail.value;
    this.setData({ params });
    this.checkAmounts(); // 🔴 R596：改费率/补贴/配送/打包即体检
    this.checkActualTooHigh(); // 🔴 R926m M4：实收高于基数只提示不硬拦
  },
  onCommissionMode(e) {
    this.setData({ 'params.commission_mode': e.detail.value });
  },
  onSubsidyAmount(e) {
    const which = e.currentTarget.dataset.which;   // 's_user' | 's_merchant'
    const params = this.data.params;
    params[which].amount_yuan = e.detail.value;
    this.setData({ params });
    this.checkAmounts(); // 🔴 R596：改补贴金额即体检
  },
  onPayer(e) {
    const which = e.currentTarget.dataset.which;
    const idx = Number(e.detail.value);
    const params = this.data.params;
    params[which].payer = this.data.payerOptions[idx] || '';
    this.setData({ params });
  },
  onTargetProfit(e) { this.setData({ targetProfitYuan: e.detail.value }, () => this.checkAmounts()); },

  // 🔴 R596：金额/百分比可读性体检（只判定、不改数、不静默清洗）。
  //   为什么必须：buildOrder 用 `Number(v) || 0` 转分 —— 「1,200」「１２００」「88元」静默变 0；
  //   佣金率读不成 ⇒ 佣金按 0 ⇒ 到手虚高；补贴/配送/打包读不成 ⇒ 到手同样虚高，全程零报错。
  checkAmounts() {
    const p = this.data.params || {};
    const f = {
      commission_rate: p.commission_rate,
      commission_min_yuan: p.commission_min_yuan,
      commission_fixed_yuan: p.commission_fixed_yuan,
      delivery_fee_yuan: p.delivery_fee_yuan,
      delivery_subsidy_yuan: p.delivery_subsidy_yuan,
      promo_yuan: p.promo_yuan,
      pack_fee_yuan: p.pack_fee_yuan,
      delivery_customer_yuan: p.delivery_customer_yuan,
      // 🔴 R716：实收必须进体检。读不成（「22.5元」「1,200」）时 buildOrder 会静默转 0
      //   ⇒ 老板以为按实收算了，实际退回估算 —— 两个数都不报错，只差一截，最难发现。
      actual_receipt_yuan: p.actual_receipt_yuan,
      subsidy_user_yuan: (p.s_user || {}).amount_yuan,
      subsidy_merchant_yuan: (p.s_merchant || {}).amount_yuan,
      targetProfitYuan: this.data.targetProfitYuan,
    };
    const packs = this.data.packs || [];
    for (let i = 0; i < packs.length; i++) f['pack' + i] = packs[i] && packs[i].unit_price_yuan;
    const bad = AmountInput.findUnreadable(f);
    // 🔴 R598：份数（items[].qty / packs[].qty）读不成 ⇒ `Number(qty)||0` ⇒ 该行金额按 0 算。
    //   行还在（金额变 0），比"整行消失"可见，但仍会少算收入/成本 ⇒ 与金额分开计数、分开讲。
    let q = 0;
    const chkQ = (v) => { if (!AmountInput.classifyAmount(v).readable) q++; };
    const items = this.data.items || [];
    for (let i = 0; i < items.length; i++) chkQ(items[i] && items[i].qty);
    for (let i = 0; i < packs.length; i++) chkQ(packs[i] && packs[i].qty);
    if (bad.length !== this.data.badAmountCount) this.setData({ badAmountCount: bad.length });
    if (q !== this.data.badQtyCount) this.setData({ badQtyCount: q });
    return bad.length + q;
  },

  // 🔴 R599b：读不成时**不能静默 return** —— 横幅在按钮上方，老板滑到按钮就看不见，
  //   点了没反应 = 以为"按钮坏了"。照成本卡页（R547/R597）的做法弹窗，金额/份数分开讲。
  warnBadAmounts() {
    const tips = [];
    if (this.data.badAmountCount > 0) tips.push(this.data.t.amountBadTip);
    if (this.data.badQtyCount > 0) tips.push(this.data.t.qtyBadTip);
    wx.showModal({ content: tips.join('\n'), showCancel: false, confirmText: TERMS.buttons.gotIt });
  },

  // ===== 组装订单（元→分） =====
  buildOrder() {
    const fen = (v) => Math.round(Number(((Number(v) || 0) * 100).toFixed(10)));
    const p = this.data.params;
    const items = this.data.items.filter((it) => it.card_id).map((it) => ({ card_id: it.card_id, qty: Number(it.qty) || 0 }));
    const packs = this.data.packs.filter((pk) => fen(pk.unit_price_yuan) > 0).map((pk) => ({ qty: Number(pk.qty) || 0, unit_price_fen: fen(pk.unit_price_yuan) }));
    const params = {
      commission_mode: p.commission_mode,
      commission_rate: Number(p.commission_rate) || 0,
      commission_min_fen: fen(p.commission_min_yuan),
      commission_fixed_fen: fen(p.commission_fixed_yuan),
      delivery_fee_fen: fen(p.delivery_fee_yuan),
      delivery_subsidy_fen: fen(p.delivery_subsidy_yuan),
      promo_fen: fen(p.promo_yuan),
      pack_fee_fen: fen(p.pack_fee_yuan),
      delivery_customer_fen: fen(p.delivery_customer_yuan),
      // R716：实收（选填）。空串⇒0⇒calcTakeawayOrder 走估算，不把 0 当「实收 0 元」
      actual_receipt_fen: fen(p.actual_receipt_yuan),
      // 🔴 R926m M5：外卖实付价（顾客下单页价格）——只在**未填实收**时注入，避免两个收入基数并存致结果跳变（功夫）。
      //   calcTakeawayOrder 会把 item.price_fen 覆盖到售价基数（见下方 overrideListedPrice），零算法改动。
      listed_price_yuan: p.actual_receipt_yuan ? '' : p.listed_price_yuan,
      s_user: { amount_fen: fen(p.s_user.amount_yuan), payer: p.s_user.payer || null },
      s_merchant: { amount_fen: fen(p.s_merchant.amount_yuan), payer: p.s_merchant.payer || null },
    };
    return { items, packs, params };
  },
  lookup(id) {
    const d = this.data.dishes.find((x) => x.card_id === id);
    if (!d) return {};
    // 🔴 R926m M5：外卖实付价覆盖成本卡堂食价——只改 lookup 出参的 price_fen，
    //   生产引擎 calcTakeawayOrder 一行不动（零算法改动承诺）；两处调用点（onCalc/onReverse 挂牌价反算）同效。
    //   功夫裁决：实收已填时忽略售价框（buildOrder 已把 listed_price_yuan 置空）⇒ 不会两个基数并存。
    // 🔴 R926s（自我审计真缺口）：实收已填时**忽略售价框**——与 buildOrder 同源。
    //   原实现 buildOrder 清空了 order.params.listed，但 lookup 读的是 this.data.params（没清），
    //   ⇒ 老板先填售价再填实收后，顶层利润对（实收-成本），但逐行毛利 lines 仍按旧售价虚高。
    const prm = this.data.params || {};
    const lp = prm.actual_receipt_yuan
      ? 0
      : Math.round(Number(((Number(prm.listed_price_yuan) || 0) * 100).toFixed(10)));
    return {
      unit_cost_fen: d.unit_cost_fen,
      price_fen: lp > 0 ? lp : d.price_fen,
      card_type: d.card_type,
      name: d.name,
    };
  },

  // ===== 计算（A9：算免费，逐行明细按权益分层）=====
  // 🔴 A9（2026-11-05 · 规范 v1.1 §1 铁律 R1「算免费、拿走收费」）：
  //   原实现在这里**直接 openPaywall 并 return** ⇒ 老板一个字都没看到就被弹窗。
  //   拦在「算」上，等于在价值产生那一刻收钱，而用户什么都没拿到 —— 这是 R1 明确禁止的位置。
  //   现改为：**汇总恒出**（付款/实收/毛利/到手率/成本，都是"这一单挣不挣"的直接判断依据），
  //   **逐行毛利明细**按权益分层 —— 那才是加工结论（哪道菜在亏、哪个套餐给平台白干）。
  // 🔴 仍保留 `fetchEntitlement` 调用，但它的角色从「拦截」变成「分层判据」，**不许删**：
  //   守卫 L8-① 要求「调用付费能力纯函数的方法体，必须在同一方法体内过 fetchEntitlement」，
  //   删了会让"同页面有的入口拦、有的不拦"这条不变量失去看护。
  async onCalc() {
    const ent = await fetchEntitlement().catch(() => null);
    const isPaid = !!(ent && ent.is_active);
    // 🔴 R596：金额读不成 ⇒ 不出数（否则 0 会被当真实金额算出一份"假结果"）
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    const result = calcTakeawayOrder(order, (id) => this.lookup(id));
    const fmt = (fen) => (fen / 100).toFixed(2);
    // 🔴 P1 · 逐行毛利明细：本单每道菜/套餐的毛利额与毛利率（套餐行单独特「套餐」标签）。
    //   A9：免费档**不返回**这些行（不是前端隐藏，是压根不下发 —— 前端隐藏能被调试工具看到）。
    const items = !isPaid ? [] : (result.lines || []).map((ln) => ({
      name: ln.name || '',
      is_combo: ln.is_combo,
      qty: ln.qty,
      gross_profit: fmt(ln.gross_profit_fen),
      gross_margin: ln.gross_margin_pct,
    }));
    this.setData({
      result,
      view: {
        payment: fmt(result.cash.payment_fen),
        receipt: fmt(result.cash.receipt_fen),
        profit: fmt(result.cash.profit_fen),
        receipt_rate: result.cash.receipt_rate,
        dish_cost: fmt(result.cash.dish_cost_fen),
        pack_cost: fmt(result.cash.pack_cost_fen),
        // 🔴 R716：实测实收 ⇒ 总额法不可用。**给空串不给 '0.00'** —— 0.00 会被读成
        //   「这单总额法算出来是 0」，而真相是「这套输入下算不了」。缺口要说出来。
        revenue: result.accrual.available ? fmt(result.accrual.revenue_fen) : '',
        expense: result.accrual.available ? fmt(result.accrual.expense_fen) : '',
        profit_accrual: result.accrual.available ? fmt(result.accrual.profit_fen) : '',
        // R716：实收是老板手填 ⇒ 换展示分支；并给出「估算实收」做对照（差多少＝加价与折让总量）
        is_actual: result.cash.is_actual,
        actual_receipt: fmt(result.cash.actual_receipt_fen),
        estimated_receipt: fmt(result.cash.estimated_receipt_fen),
        accrual_available: result.accrual.available,
        // R716：{est} = 按参数估算的实收 —— 一句话同时答「费率有没有重复扣」和「你的参数估得准不准」
        actualModeTip: String(TK.actualModeTip).replace('{est}', fmt(result.cash.estimated_receipt_fen)),
        // 到手率可能是 null（实测模式 / 顾客支付为 0）⇒ 不能 `null < 70` 那样隐式判
        rate_low: result.cash.receipt_rate != null && result.cash.receipt_rate < 70,
        // P1 · 逐行毛利（外卖单订单 套餐毛利）
        items,
        // A9：明细未下发 ⇒ 出「已算出汇总 + 展开入口」，不出空白区（空白区会被当成"坏了"）
        itemsLocked: !isPaid,
        // R615 M3 决策台 Q3：把「到手率」拆成瀑布 —— 佣金/配送/补贴/推广各占几个点，
        //   并给「到手率再低几个点就白干」。占比 + 到手率 ≡ 100%（守卫 B-⑩ 钉住）。
        waterfall: (() => {
          // 🔴 R716：实测实收时不画瀑布。瀑布每段的分母是 `payment`（标准单应付），
          //   而实收里已经混进了加价/满减 —— 各项占比重加起来对不上 100%，
          //   条会显示成「佣金 14% + 实收 76%」这种自相矛盾的图。宁可不画。
          if (result.cash.is_actual) return null;
          const wf = M3D.buildTakeawayWaterfall(result.cash);
          if (!wf.ok) return null;
          const LABEL = {
            commission: TK.wfItemCommission, delivery: TK.wfItemDelivery,
            deliverySubsidy: TK.wfItemDeliverySubsidy,
            subsidyMerchant: TK.wfItemSubsidyMerchant, promo: TK.wfItemPromo,
          };
          return {
            receiptPct: wf.receiptRatePct,
            breakEvenText: wf.breakEvenDropPct == null ? ''
              : String(TK.wfBreakEven).replace('{pct}', String(wf.breakEvenDropPct)),
            items: wf.items.filter((x) => x.pct > 0)
              .map((x) => ({ key: x.key, pct: x.pct, label: LABEL[x.key] || x.key })),
          };
        })(),
      },
    });
  },

  // A9：从「明细锁定条」进升级。**不重算**（汇总已在页面上，重算等于把免费的东西再收费一次）。
  onUnlockItems() {
    openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
  },

  // ===== 挂牌价反算（P* = 商品挂牌总价，不含打包费）=====
  // 🔴 R299（缺陷 T3 · 静默错数且**直接害钱**）：原实现读 `this.data.result`（只有点过「计算」才有值）
  //   ⇒ 两条错路：
  //     ① **没点过「计算」直接点「反算」** ⇒ `dish_cost_fen` / `pack_cost_fen` 都取 0
  //        ⇒ `reverseListedPrice` 的分子 = `0 + 0 + 目标利润 + 补贴 + 配送 + 顾客配送费 − 打包费`
  //        ⇒ **完全没有食材成本与包装成本** ⇒ 反算出的挂牌价**严重偏低**，
  //        而界面照常显示「反算挂牌价：¥X」⇒ **老板照它定价就是亏本卖**（零报错）。
  //     ② 点过「计算」后**改了菜品 / 数量 / 打包**再点反算 ⇒ 用的是**上一次的旧成本**。
  //   修法：**按当前录入自算**（同一份纯单源 `calcTakeawayOrder`，零新增口径），不再读 `this.data.result`。
  // 🔴 R299（缺陷 T4 · 付费墙缺口）：本入口原先**不过付费墙**（同页「计算」过了 `fetchEntitlement`）
  //   ⇒ 未开通用户可直接用反算 —— 而反算属**同一个**付费能力 `m3_takeaway`。
  //   口径与 `onCalc` **逐字对齐**（不自造判断分支，守 R159）。
  async onReverse() {
    const ent = await fetchEntitlement().catch(() => null);
    if (!ent || !ent.is_active) {
      openPaywall('takeaway', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
      return;
    }
    // 🔴 R596：金额读不成 ⇒ 不反算（否则 0 会被当真实金额，反算出的挂牌价直接把人带向亏本定价）
    if (this.checkAmounts() > 0) { this.warnBadAmounts(); return; }
    const order = this.buildOrder();
    // 🔴 未选菜品 ⇒ 与「计算」**同一句提示**且**不产出数**（否则会用零成本算出一个看着合理的挂牌价）
    if (order.items.length === 0) { wx.showToast({ title: TK.dishPick, icon: 'none' }); return; }
    const cur = calcTakeawayOrder(order, (id) => this.lookup(id));
    const subsidyMerchantFen =
      (order.params.s_user.payer === 'merchant' ? order.params.s_user.amount_fen : 0) +
      (order.params.s_merchant.payer === 'merchant' ? order.params.s_merchant.amount_fen : 0);
    const pStar = reverseListedPrice({
      dish_cost_fen: cur.cash.dish_cost_fen,
      pack_cost_fen: cur.cash.pack_cost_fen,
      target_profit_fen: Math.round(Number(((Number(this.data.targetProfitYuan) || 0) * 100).toFixed(10))),
      subsidy_merchant_fen: subsidyMerchantFen,
      delivery_fee_fen: order.params.delivery_fee_fen,
      delivery_customer_fen: order.params.delivery_customer_fen,
      pack_fee_fen: order.params.pack_fee_fen,
      // 🔴 R547（M4）：这三项原实现**一个都没送** —— 而它们都在到手口径里扣钱：
      //   推广费（promo）与配送补贴直接减少实收，固定佣金模式下 `commission_rate` 恒 0
      //   ⇒ 反算出的挂牌价系统性偏低（老板照它定价就少赚），而界面照常显示"反算挂牌价 ¥X"。
      //   取值一律走**同一份** `calcTakeawayOrder` 出参（`cur.cash.*`），不自算第二份真相源。
      delivery_subsidy_fen: cur.cash.delivery_subsidy_fen,
      promo_fen: cur.cash.promo_fen,
      commission_mode: order.params.commission_mode,
      commission_fixed_fen: order.params.commission_fixed_fen,
      commission_rate: order.params.commission_rate,
    });
    this.setData({ reverseResultFen: pStar, reverseResultYuan: pStar > 0 ? (pStar / 100).toFixed(2) : '' });
  },

  // ===== 保存平台参数默认值（shop_switch，试算结果不落库）=====
  async onSaveParams() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    try {
      await api.call('saveShopSetting', { takeaway_params: JSON.stringify(this.data.params) });
      wx.showToast({ title: TERMS.ui.savedDone, icon: 'success' });
    } catch (e) { api.toastError(e); }
    this.setData({ saving: false });
  },

  // ===== M3.17 账单导入（批次 F 阶段① 第二 tab）=====
  // 🔴 R615 M3 P0：页标题跟着 tab 走 —— import tab 承载的是全渠道销量导入，
  //   仍挂「外卖每单赚多少」会让老板以为堂食销量不该在这导（#113 入口错觉）。
  //   只改标题，不动 URL / 不动路由 / 不新建页面 ⇒ 零计算风险、既有守卫全部保留。
  syncTitle(tab) {
    const which = tab || this.data.tab;
    ui.setTitle(which === 'import' ? (TK.importTitle || TK.title) : TK.title);
  },
  onTab(e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    this.setData({ tab });
    this.syncTitle(tab);
  },

  // ===== 🔴 R885：粘贴导入（AI 转标准文本 → 主动粘贴，绕开"文件必须进微信"限制）=====
  // 粘贴**纯前端解析**成矩阵 + 6 类校验；预览走云函数 paste_import（复用现有解析器，零分叉）。
  onPasteInput(e) {
    this.setData({ importPasteText: (e && e.detail && e.detail.value) || '' });
  },
  // 用户主动点「解析粘贴内容」——绝不自动读剪贴板（R885b 合规）
  async onParsePaste() {
    const text = this.data.importPasteText || '';
    if (!text.trim()) { wx.showToast({ title: this.data.t.importPasteEmpty, icon: 'none' }); return; }
    const matrix = parsePastedText(text);
    if (!matrix.length) { wx.showToast({ title: this.data.t.importPasteEmpty, icon: 'none' }); return; }
    // 列语义识别（4列模板销量/销售额调换也能定位）；表头不在首行时也能找
    const hdrIdx = matrix.findIndex((r) => detectColumnsByHeader(r).name >= 0 && detectColumnsByHeader(r).qty >= 0);
    const hint = hdrIdx >= 0 ? detectColumnsByHeader(matrix[hdrIdx]) : { date: 0, name: 1, qty: 2, amount: 3 };
    const schema = {
      dateIdx: hint.date >= 0 ? hint.date : 0,
      nameIdx: hint.name >= 0 ? hint.name : 1,
      qtyIdx: hint.qty >= 0 ? hint.qty : 2,
      amountIdx: hint.amount >= 0 ? hint.amount : 3,
    };
    const checked = validateRows(matrix, schema);
    if (!checked.valid.length) {
      this.setData({ importPasteErrors: checked.errors, importPasteStats: checked.stats, importPreview: null });
      wx.showToast({ title: '没有可导入的数据行，请检查格式', icon: 'none' });
      return;
    }
    // 造云函数要的矩阵：归一后的 4 列（日期/菜名/销量/销售额）+ 表头
    const rows = [['日期', '商品名称', '销量', '销售额']].concat(
      checked.valid.map((r) => [r.date || '', r.name, String(r.qty), String(r.amountFen / 100)])
    );
      this.setData({
        importPasteErrors: checked.errors,
        importPasteStats: checked.stats,
        importPasteStatsText: String(this.data.t.importPasteStatsText)
          .replace('{rows}', String(checked.stats.rows))
          .replace('{days}', String(checked.stats.days))
          .replace('{skipped}', String(checked.stats.skipped))
          + (checked.stats.zeroAmount > 0 ? '；其中 ' + checked.stats.zeroAmount + ' 行销量>0但销售额为0（赠品/赠送类），按0收入计入' : ''),
        importPasteMode: true,
      importPasteMatrix: { rows },
      importing: true,
    });
    wx.showLoading({ title: this.data.t.importParsing, mask: true });
    try {
      const d = await api.call('importSalesBill', {
        action: 'paste_import', matrix: { rows }, platform: 'pos', confirm: false,
      });
      wx.hideLoading();
      this.setData({ importing: false });
      if (d && d.diagnosis) {
        wx.showToast({ title: '这张表认不出，请检查列名', icon: 'none' });
        return;
      }
      // 复用现有预览渲染：粘贴结果的 groups 直接用 valid 行造，不依赖云端 preview 结构
      const preview = {
        groupCount: checked.stats.days,
        dateRangeText: (() => {
          const ds = Array.from(new Set(checked.valid.map((r) => r.date).filter(Boolean))).sort();
          return ds.length ? (ds[0] === ds[ds.length - 1] ? ds[0] : (ds[0] + ' ~ ' + ds[ds.length - 1])) : '';
        })(),
        amountYuan: (checked.valid.reduce((s, r) => s + r.amountFen, 0) / 100).toFixed(2),
      };
      this.setData({
        importPreview: preview,
        importShape: (d && d.shape) || 'waimai_goods',
        importPlatform: 'pos',
        importGrade: (d && d.grade) || { pass: true },
        importPlatformChoice: 'pos',
        importPlatformChoiceLabel: '堂食（本店收银）',
        importFileID: '', // 粘贴模式无文件
      });
      this.applyImportCheck(d || {});
    } catch (e) {
      wx.hideLoading();
      this.setData({ importing: false });
      api.toastError(e);
    }
  },

  // 选文件 → 上传云存储 → importSalesBill(confirm=false) 预览（不落库）
  async onChooseFile() {
    if (this.data.importing) return;
    // 🔴 R712（李老师真机：「它又系统异常就跳到微信那里去了，选择一个聊天」）：
    //   「选文件」和「上传+解析」必须**分两个 try**。
    //   原因：wx.chooseMessageFile 会跳到微信的会话列表让老板挑一个聊天里的文件，
    //   老板在那里点返回/取消时 Promise 会 **reject**。原来两段写在同一个 try 里 ⇒
    //   取消也被当成业务失败 ⇒ catch 走 api.toastError ⇒ 弹「系统异常，请稍后重试」。
    //   老板看到的是「我只是退出来了，它说我系统异常」—— 比真报错更伤信任。
    //   ⚠️ 与 subpkg/biz/revenue/index.js 的 onChoose 同口径（那边从一开始就是两段）。
    let file;
    try {
      // 🔴 R748：可选扩展名必须 ⊇ 云端真正能解析的格式，否则「后端修好了、前端选不到」= 白修。
      //   事故形态（本仓 ROADMAP:1518 早就记录过同族）：云端 enum/能力扩了、picker 漏加 ⇒
      //   老板手里的文件是灰的，页面又零报错，最后归因成「小程序不支持我的表」。
      //   实况：后端 `bufferToMatrix` 早已支持 CSV（R615 专为真实美团 GBK CSV 加的编码嗅探，
      //     样本 review/evidence/r242_mt_goods/mt_goods_20260907_20260913.csv）与 xls（OLE），
      //     而这里此前只放行 `xlsx` ⇒ 美团/京东后台导出的 csv 一律进不来。
      //   守卫：tools/check_import_ext_parity.js（B 段钉「picker ⊇ 后端可解析格式」，D 段自证判据有牙）。
      const res = await wx.chooseMessageFile({ count: 1, type: 'file', extension: ['xlsx', 'csv', 'xls'] });
      file = res.tempFiles && res.tempFiles[0];
    } catch (e) {
      return;   // 用户取消，不当错误：不弹 toast、不改 importing
    }
    if (!file) return;
    try {
      this.setData({ importing: true });
      wx.showLoading({ title: TERMS.ui.loading, mask: true });
      // 🔴 R854：上传路径**必须带 shop_id 段** —— 原来只带时间戳，A 店上传的 fileID
      //   在切店后能被 B 店拿去确认，把 A 店账单写进 B 店库（同用户多店无需猜 fileID）。
      //   云函数下载前会解析这段路径并比对归属（见 importSalesBill/index.js §2b）。
      const sid = String((getApp().globalData && getApp().globalData.shop_id) || 'NOSHOP');
      const cloudPath = 'sales_bills/' + sid + '/' + Date.now() + '_' + (file.name || 'bill.xlsx');
      const up = await wx.cloud.uploadFile({ cloudPath, filePath: file.path });
      const fileID = up.fileID;
      // 调云函数解析 + 甲级门禁，confirm=false 只预览
      const d = await api.call('importSalesBill', { fileID, confirm: false });
      wx.hideLoading();
      // 🔴 R286：云函数认不出这张表 ⇒ 走 **ok 的 data** 回诊断（fail 的 msg 会被 api.js:47 覆盖成通用文案）
      //   ⇒ 只有从这里取才拿得到「缺哪几列」；不进预览态、不给确认按钮（fail-closed 语义不变）。
      if (d && d.diagnosis) {
        const dg = d.diagnosis;
        const miss = (dg.missing && dg.missing[dg.nearest]) || [];
        let body = '';
        if (dg.reason === 'empty_table') {
          body = TK.importDiagEmpty || '';
        } else if (dg.reason === 'cols_ok_but_excluded') {
          body = (TK.importDiagExcluded || '').replace('{col}', dg.excludedBy || '');
        } else if (dg.reason === 'mixed_goods_column') {
          // 🔴 R434（队列 #44）：商品明细挤在一列 ≠ 缺列 —— 必须指名是哪一列。
          //   否则老板看着自己的表有「商品信息」，却被要求"补 商品名称/销量/销售额"，
          //   只会怀疑自己导错了表（而真正该做的是在 Excel 里按逗号分列）。
          body = (TK.importDiagMixed || '').replace('{col}', dg.mixedCol || '');
        } else if (dg.reason === 'dsi1_invalid') {
          // 🔴 R747 / GAP-4：DSI-1 逐列校验的错误是「第 N 行 + 具体问题」的人话，
          //   原走 fail 被 api.js 覆盖成通用「参数有误」，老板没法照着改表。
          //   现在走 ok data 通道，detail 原样显示（后端解析器的文案已在 dsi1.js 单源）。
          body = dg.detail || TK.importDiagBody || '';
        } else {
          body = (TK.importDiagBody || '').replace('{cols}', miss.join('、'));
        }
        this.setData({
          importing: false,
          importDone: false, importDoneText: '',
          importFileID: fileID,
          importShape: '', importPlatform: '', importGrade: null, importPreview: null,
          importFailReason: '', importBillRecognizedText: '', importPlatformLabel: '',
          importSanityText: '',
          importPlatformMissing: false, importZeroAmountQty: [],
        importDup: null, importDupText: '', importDupFixText: '', importDupBlock: false,
        // R883：体检态清空（诊断态没有有效预览）
        importExist: null, importExistText: '', importCardMissingText: '', importCardNoCardText: '',
        importIsTakeawayChoice: false,
        importDiagText: body,
          importDiagFoundText: (dg.foundCols && dg.foundCols.length)
            ? (TK.importDiagFound || '').replace('{cols}', dg.foundCols.slice(0, 8).join('、')) : '',
        });
        return;
      }
      // 识别成功 ⇒ 清掉上一次的诊断回执（避免旧提示一直挂着）
      if (this.data.importDiagText || this.data.importDiagFoundText) {
        this.setData({ importDiagText: '', importDiagFoundText: '' });
      }
      const p = d.preview || null;
      // R432：形态 D（京东外卖订单导出）的输出结构与 C 完全一致（groups/totals）
      //   ⇒ 共用同一段分组预览。变量名沿用 isC（下面 6 处都读它），语义 = 走分组路径。
      const isC = d.shape === DISH_SHAPES.C || d.shape === DISH_SHAPES.D;
      // 🔴 R585：DSI-1 走**独立预览分支**。它的 preview 里**没有 totals**（结构是 rowCount/dayFrom/...
      //   + byChannel），若落进下面的账单 else 分支，`p.totals.amountFen` 会直接抛 TypeError
      //   ⇒ 整块预览空白、且被 catch 吞成一句 toast（老板只看到"导入失败"）。
      const isDsi = d.shape === DISH_SHAPES.S;
      let preview = null;
      let dsiInfo = null;
      // 🔴 R303：一级校验结论（默认空串 ⇒ 不渲染；不假报"一切正常"）
      let sanityText = '';
      if (isDsi) {
        // DSI-1：一份表可同时含堂食 + 多个外卖平台 ⇒ **必须分渠道展示**。
        //   若只显示一个「合计」，老板会把它当某一个平台的钱（同店三平台实测差 5.67 个百分点，
        //   合在一起的数对哪个平台都不成立）。排序：堂食在前，外卖按金额降序。
        const amtFen = (p && typeof p.totalAmountFen === 'number') ? p.totalAmountFen : 0;
        const chMap = (p && p.byChannel) ? p.byChannel : {};
        const chs = Object.keys(chMap).map((k) => chMap[k]).sort((a, b) => {
          const ap = (a && a.platform === 'pos') ? 0 : 1;
          const bp = (b && b.platform === 'pos') ? 0 : 1;
          if (ap !== bp) return ap - bp;
          return (b.amountFen || 0) - (a.amountFen || 0);
        });
        preview = {
          rowCount: (p && p.rowCount) || 0,
          dateRangeText: (p && p.dayFrom && p.dayTo)
            ? (p.dayFrom === p.dayTo ? p.dayFrom : (p.dayFrom + ' ~ ' + p.dayTo)) : '',
          dayCount: (p && p.dayCount) || 0,
          dishCount: (p && p.dishCount) || 0,
          amountYuan: (amtFen / 100).toFixed(2),
          // 平台名走 platformLabel 单源（pos → 堂食、美团/淘宝闪购/京东 → 中文名），不在 wxml 里拼
          channels: chs.map((c) => ({
            name: platformLabel(c.platform) || '其他',
            amountYuan: ((c.amountFen || 0) / 100).toFixed(2),
            qty: c.qty || 0,
          })),
        };
        // 两条「已替你处理」说明 + 一条口径差异说明：都是老板最容易当 bug 报的地方。
        dsiInfo = {
          // R589：日期太旧（>12 个月）要提示 —— 最常见成因是 AI 把缺年份的「9/7」猜错年
          ageWarnText: (p && typeof p.maxMonthsAgo === 'number' && p.maxMonthsAgo > 12)
            ? TK.importAgeWarn(preview.dateRangeText, p.maxMonthsAgo) : '',
          nonIntText: (p && p.nonInt && p.nonInt.length) ? TK.importDsiNonInt(p.nonInt.length) : '',
          refundsText: (p && p.refunds && p.refunds.length) ? TK.importDsiRefunds(p.refunds.length) : '',
          noPackText: (p && p.noteNoPackFee) ? TK.importDsiNoPack : '',
        };
      } else if (isC) {
        // 形态 C：按天分组（groups），无 months/excluded；零元行必须可见（v1.7 C-5）。
        // 🔴 分 → 元 必须**在括号外**除（R232j 修）：原写法 `(x || 0 / 100).toFixed(2)`
        //   把 `/100` 放进了 `||` 右支 ⇒ 只在 x 为假时才除，真值时原样输出分值（182308.00，放大 100 倍）。
        const amtFen = (p && p.totals && typeof p.totals.amountFen === 'number') ? p.totals.amountFen : 0;
        // 日期范围（首日 ~ 末日）：groups 已按 bizDate 升序排（云函数 sort 保证）
        const gs = (p && p.groups) ? p.groups : [];
        const first = gs.length ? String(gs[0].bizDate || '') : '';
        const last = gs.length ? String(gs[gs.length - 1].bizDate || '') : '';
        preview = {
          groupCount: gs.length,
          dateRangeText: (first && last) ? (first === last ? first : (first + ' ~ ' + last)) : '',
          amountYuan: (amtFen / 100).toFixed(2),
        };
        // 🔴 R303 一级校验（零外部依赖）：只用这张表自身能自证的错 ⇒ 导之前就告诉老板。
        //   覆盖：无日期 / 跨月 / 有销量但金额全 0 / **均价异常（疑销量与金额列写反）**。
        //   见 utils/importSanity.js 头注（含"为什么不做'只覆盖 N 天不是整月'"）。
        sanityText = this.buildSanityText(checkImportShape({
          groupDates: coveredDates(gs),
          totalQty: (p && p.totals && p.totals.qty) || 0,
          totalAmountFen: amtFen,
        }));
      } else {
        // 账单（批次 F）：amount 分→元、months join 都在这里做（wxml 不做法调用 / 浮点除法）
        preview = p ? {
          rowCount: p.totals.rowCount,
          amountYuan: (p.totals.amountFen / 100).toFixed(2),
          monthsText: (p.months || []).join('、'),
          excludedRows: (p.excluded && p.excluded.rows) || 0,
        } : null;
      }
      this.setData({
        importing: false,
        importDone: false, importDoneText: '',
        importFileID: fileID,
        importShape: d.shape || '',
        importPlatform: d.platform || '',
        importGrade: d.grade || null,
        // 🔴 形态 C：预览期 platform 必空（用户还没选）⇒ 云函数回 platform_missing，
        //   此时**不能**用 grade.pass 挡住确认按钮（否则 picker 在按钮旁边却永远点不到 = 死锁）。
        //   平台的阻断在 confirm 分支（云函数 `if (!platform) return fail`）+ 前端
        //   `onConfirmImport` 的 picker 兜底，两处都拦得住，不必在预览期拦。
        importPlatformMissing: !!d.platform_missing,
        // 🔴 R250：门禁没过时把**原因**一并落到 data（wxml 在那句笼统提示下面渲染一行人话）
        importFailReason: failReasonText(d.grade),
        // 🔴 R303：一级校验结论（空串 ⇒ 不渲染）
        importSanityText: sanityText,
        importPreview: preview,
        // R585：DSI-1 的三条说明（空串 ⇒ 不渲染，避免"没问题"也占一行）
        importDsiNonIntText: dsiInfo ? dsiInfo.nonIntText : '',
        importDsiRefundsText: dsiInfo ? dsiInfo.refundsText : '',
        importDsiNoPackText: dsiInfo ? dsiInfo.noPackText : '',
        importAgeWarnText: dsiInfo ? dsiInfo.ageWarnText : '',
        // R586：清理失败提示（空串 ⇒ 不渲染）。放在确认后的结果条上，不在预览态。
        importPruneWarnText: '',
        importZeroAmountQty: (isC && p && p.zeroAmountQty) ? p.zeroAmountQty : [],
        // 形态 C 平台选择重置
        importPlatformIndex: -1,
        importPlatformChoice: '',
        importPlatformChoiceLabel: '',
        // 🔴 R271：形态 C 默认带上「上次用的平台」（老板每月导一次，不让他每次都重新想）。
        //   ⚠️ 只是**预选**，picker 里看得见、可改；不是静默替他选。
        // 🔴 R883：**默认选「堂食」**（picker 第 0 项）—— 老板最常导的就是堂食，
        //   不该让他每次都先挑平台。上次记忆过其它平台（如 taobao）则沿用记忆值。
        //   ⚠️ 只是**预选**，picker 里看得见、可改；不是静默替他选（改外卖会有口径提示）。
        importPlatformIndex: isC ? (this.savedPlatformIndex() < 0 ? 0 : this.savedPlatformIndex()) : -1,
        importPlatformChoice: (isC
          ? (IMPORT_PLATFORM_OPTIONS[(this.savedPlatformIndex() < 0 ? 0 : this.savedPlatformIndex())] || {}).value
          : ''),
        importIsTakeawayChoice: false,
        // 账单分支：把"这张表被认成什么了"说清楚（平台 + 行数 + 月份）⇒ 老板知道该换哪种表
        importPlatformLabel: platformLabel(d.platform),
        importBillRecognizedText: (!isC && p && p.totals) ? this.buildRecognizedText(d.platform, p) : '',
      });
      // 🔴 R883：接上导入前体检（覆盖 + 菜名匹配）。放在 setData 之后单独一次，
      //   因为它要读当前 picker 的选中值（默认堂食）来拼口径提示，且可能触发重复检测。
      this.applyImportCheck(d);
      // 预选了平台 ⇒ 立刻查一次重复（不等点「确认导入」才报错）
      if (isC && this.data.importPlatformChoice) this.refreshDup();
    } catch (e) {
      wx.hideLoading();
      this.setData({ importing: false });
      api.toastError(e);
    }
  },

  // 🔴 R303：一级校验结论 → 一句人话（**wxml 不做字符串处理**，与 importDupText / buildRecognizedText 同一约定）
  //   多条问题用「；」连成一行；**没有问题 ⇒ 回空串**（不渲染，也**不假报"一切正常"** ——
  //   假报"正常"会让老板以为我们验过了，而一级校验只看"表内自洽"，看不了"表对不对"）。
  buildSanityText(issues) {
    const list = Array.isArray(issues) ? issues : [];
    if (!list.length) return '';
    const T = this.data.t;
    const parts = [];
    for (const it of list) {
      if (it.code === 'noDays') parts.push(T.importSanityNoDays);
      else if (it.code === 'crossMonth') parts.push(String(T.importSanityCrossMonth).replace('{n}', String(it.value)));
      else if (it.code === 'zeroTotal') parts.push(T.importSanityZeroTotal);
      else if (it.code === 'oddAvgPrice') parts.push(String(T.importSanityOddAvgPrice).replace('{n}', String(it.value)));
    }
    return parts.length ? ((T.importSanityTitle || '') + '：' + parts.join('；')) : '';
  },

  // 🔴 R883：导入前体检 —— 把云函数回的 existing / cardCheck 拼成老板看得懂的两句话。
  //   为什么在 JS 拼：wxml 不做字符串/浮点处理（本页一贯约定，见 buildSanityText）。
  //   ⚠️ 空 ⇒ 回空串（不渲染），**不假报"一切正常"** —— 没提示≠体检通过。
  applyImportCheck(d) {
    const T = this.data.t;
    const exist = d && d.existing;
    const card = d && d.cardCheck;
    let existText = '';
    if (exist && exist.rows > 0) {
      const range = (exist.from && exist.to)
        ? (exist.from === exist.to ? exist.from : (exist.from + ' ~ ' + exist.to)) : '';
      existText = String(T.importExistBody)
        .replace('{range}', range || '（这段时间）')
        .replace('{rows}', String(exist.rows || 0))
        .replace('{qty}', String(exist.qty || 0))
        .replace('{amount}', ((Number(exist.amountFen) || 0) / 100).toFixed(2));
    }
    let cardMissingText = '';
    let cardNoCardText = '';
    if (card) {
      if (card.noCard) {
        cardNoCardText = T.importCardNoCard || '';
      } else if (card.missing && card.missing.length) {
        cardMissingText = String(T.importCardMissing)
          .replace('{n}', String(card.missing.length))
          .replace('{names}', card.missing.slice(0, 5).join('、') + (card.missing.length > 5 ? ' 等' : ''));
      }
    }
    this.setData({
      importExist: exist || null,
      importExistText: existText,
      importCardMissingText: cardMissingText,
      importCardNoCardText: cardNoCardText,
    });
  },

  // 🔴 R883：picker 里改选平台时，同步「选的是不是外卖」——用于显示口径提示（不改任何算法）
  syncTakeawayChoice(platform) {
    this.setData({ importIsTakeawayChoice: !!platform && platform !== 'pos' });
  },

  // 形态 C 平台选择（v1.7 §2.5：platform 机器判不出 ⇒ 必须选平台；未选 ⇒ 提交禁用）
  onImportPlatformPick(e) {
    const i = Number(e.detail.value);
    const opt = this.data.importPlatformOptions[i];
    this.setData({
      importPlatformIndex: i,
      importPlatformChoice: opt ? opt.value : '',
      importPlatformChoiceLabel: opt ? opt.label : '',
      // 换平台 ⇒ 先清掉上一次的重复判定（避免残留旧结论把按钮一直禁用）
      importDup: null, importDupText: '', importDupFixText: '', importDupBlock: false,
    });
    this.syncTakeawayChoice(opt ? opt.value : '');
    if (opt && opt.value) this.refreshDup();
  },

  // ===== R271：跨平台重复导入防护 =====

  // 本机记忆的上次平台（返回 picker 下标；没记过 ⇒ -1）
  savedPlatformIndex() {
    try {
      const v = wx.getStorageSync(lastPlatformKey());
      if (!v) return -1;
      for (let i = 0; i < IMPORT_PLATFORM_OPTIONS.length; i += 1) {
        if (IMPORT_PLATFORM_OPTIONS[i].value === v) return i;
      }
    } catch (e) { /* 读不到 ⇒ 当没记过 */ }
    return -1;
  },

  // 账单暂停态的「识别到：X · N 行 · M月」整句（wxml 不做字符串拼接 ⇒ js 侧拼好）
  buildRecognizedText(platform, p) {
    const plat = platformLabel(platform) || '未知平台';
    const rows = (p && p.totals && p.totals.rowCount != null) ? p.totals.rowCount : 0;
    const months = ((p && p.months) || []).join('、');
    return (TERMS.ledger.takeaway.importBillRecognized || '')
      .replace('{plat}', plat).replace('{rows}', String(rows)).replace('{months}', months || '-');
  },

  // 选完平台后**立即**查一次「这批数据是不是已经用别的平台导过」。
  //   · 为什么不在点「确认导入」时才拦：那时老板已经走完流程才被弹回，体验差；
  //     现在改成选完平台就提示，并**直接禁用按钮**，他只需把平台改回原来的即可。
  //   · 云函数 fail 的 msg 会被 `api.call` 覆盖成 code→i18n 通用文案（见 utils/api.js:47）
  //     ⇒ 人话必须走**预览通道**（ok 的 data）回来，这里拿得到。
  async refreshDup() {
    const fileID = this.data.importFileID;
    const platform = this.data.importPlatformChoice;
    if (!fileID || !platform || this.data.importShape !== DISH_SHAPES.C) return;
    try {
      const d = await api.call('importSalesBill', { fileID, platform, confirm: false });
      const dup = d && d.dup;
      if (dup && dup.dup) {
        const oldLabel = platformLabel(dup.platform) || '另一个平台';
        const curLabel = platformLabel(platform) || '当前平台';
        this.setData({
          importDup: dup,
          importDupText: (TERMS.ledger.takeaway.importDupBody || '')
            .replace('{old}', oldLabel).replace('{n}', String(dup.hit)).replace('{cur}', curLabel),
          importDupFixText: (TERMS.ledger.takeaway.importDupFix || '').replace('{old}', oldLabel),
          importDupBlock: true,
        });
      } else {
        this.setData({ importDup: dup || null, importDupText: '', importDupFixText: '', importDupBlock: false });
      }
    } catch (e) {
      // 查重复失败 ⇒ **不阻断导入**（这只是预防性提示，不能反过来变成新的卡点）
      this.setData({ importDup: null, importDupText: '', importDupFixText: '', importDupBlock: false });
    }
  },

  // 用户确认 → importSalesBill(confirm=true) 落库
  async onConfirmImport() {
    // 🔴 R885：粘贴模式没有 fileID（矩阵在 importPasteMatrix），只在文件模式才拦 fileID
    if (!this.data.importPasteMode && !this.data.importFileID) {
      wx.showToast({ title: TK.importNoFile, icon: 'none' });
      return;
    }
    if (this.data.importing) return;
    // 形态 C：必须先选平台（缺值云函数也会 fail，此处前端兜底拦住，避免白跑一趟）
    const platform = this.data.importShape === DISH_SHAPES.C ? this.data.importPlatformChoice : this.data.importPlatform;
    if (this.data.importShape === DISH_SHAPES.C && !platform) {
      wx.showToast({ title: this.data.t.importPickPlatform, icon: 'none' });
      return;
    }
    // 🔴 R883：先过「堂食口径确认」+「覆盖确认」两道，再落库。
    const okToWrite = await this.askBeforeImport(platform);
    if (!okToWrite) return;
    this.setData({ importing: true });
    try {
      wx.showLoading({ title: TK.importIng, mask: true });
      // 🔴 R885：粘贴模式直接把矩阵交给云函数（复用现有解析器落库），不需要 fileID
      const res = this.data.importPasteMode
        ? await api.call('importSalesBill', {
          action: 'paste_import', matrix: this.data.importPasteMatrix, platform, confirm: true,
        })
        : await api.call('importSalesBill', { fileID: this.data.importFileID, platform, confirm: true });
      // 🔴 R585：DSI-1 的 platform 是空的（一份表可含多平台）⇒ 不能用「已按某平台导入完成」。
      //   改说「导入了多少行、含哪几个渠道」—— 这才是老板真正要核对的信息。
      const dsiNames = (res && res.shape === DISH_SHAPES.S)
        ? Array.from(new Set((res.groups || []).map((g) => platformLabel(g.platform) || '其他')))
        : null;
      wx.hideLoading();
      // 🔴 R271：记住本次平台（下次预选），并在结果条文里**说清是按哪个平台落库的**
      //   —— 此前回执只说"导入完成"，老板回头看到复盘页某个平台下有数据，对不上自己刚才选的啥。
      try { if (platform) wx.setStorageSync(lastPlatformKey(), platform); } catch (e) { /* 存不了不影响主流程 */ }
      const platName = platformLabel(platform) || '';
      // 导入成功后：清预览态 + 展示「成功结果条」（P0#8：给老板明确下一步）。
      // 🔴 不再用 showModal：modal 只能 confirm/cancel，放不下「看单品毛利」「去对账」两个出口；
      //   改用常驻结果条（importDone），老板可慢慢读、两个按钮都能点。
      this.setData({
        importing: false,
        importFileID: '', importShape: '', importPlatform: '', importGrade: null,
        // R885：粘贴态清空（下次导入不残留）
        importPasteText: '', importPasteErrors: [], importPasteStats: null,
        importPasteMode: false, importPasteMatrix: null,
        importFailReason: '', importSanityText: '',
        importPreview: null, importPlatformIndex: -1, importPlatformChoice: '', importPlatformChoiceLabel: '', importZeroAmountQty: [],
        // 🔴 R271：清空重复判定，避免残留旧结论把下次导入的「确认导入」一直禁用
        importDup: null, importDupText: '', importDupFixText: '', importDupBlock: false,
        // P0#8：成功结果条（常驻：标题=importSuccess、正文=importDoneText、两个出口按钮）
        importDone: true,
        // R586：后端报"有组清理失败" ⇒ 必须让老板看到（否则金额偏高且无人知晓）
        importPruneWarnText: (res && res.pruneFailed > 0) ? TK.importPruneWarn : '',
        // R587：`pruned` 现在**三个通道都会回**（形态 A / C·D / DSI-1），所以拼接放在公共位置，
        //   不只在 DSI 分支 —— 否则老通道清了旧行却不告诉老板。
        importDoneText: (dsiNames
          ? TK.importDoneDsi((res && res.written) || 0, dsiNames.join('、'))
          : (platName
            ? (TK.importSuccessPlat || '').replace('{name}', platName)
            : (TK.importDoneBodyPlain || '')))
          + ((res && res.pruned > 0) ? TK.importDonePruned(res.pruned) : ''),
      });
    } catch (e) {
      wx.hideLoading();
      this.setData({ importing: false });
      api.toastError(e);
    }
  },

  // 🔴 R883：落库前的两道确认（**都只在前端做，不新增后端参数**）。
  //   ① 堂食口径确认：老板点「确认导入」时，明确告诉他「这是堂食分析」——李老师原话
  //      「你加一句说这是堂食分析，然后让他自己确认一下导进来是堂食的」。
  //      如果其实是外卖，给一个「这是外卖」出口 → 直接把 picker 改到外卖，不落库。
  //   ② 覆盖确认：库里有区间重叠的数据才弹（9月/10月并存不弹），说清会覆盖多少。
  //   返回 true = 可以落库。
  askBeforeImport(platform) {
    const T = this.data.t;
    return new Promise((resolve) => {
      const doOverwriteCheck = () => {
        if (!this.data.importExistText) { resolve(true); return; }
        wx.showModal({
          title: T.importExistTitle,
          content: this.data.importExistText,
          confirmText: T.importExistConfirm,
          confirmColor: '#e74c3c',
          cancelText: T.cancel || '取消',
          success: (r) => resolve(!!r.confirm),
          fail: () => resolve(false),
        });
      };
      // 只有「选的是堂食」时才需要确认口径；选外卖的老板已经自己声明过了
      if (platform !== 'pos') { doOverwriteCheck(); return; }
      wx.showModal({
        title: T.importDineConfirmTitle,
        content: T.importDineConfirmBody,
        confirmText: T.importDineConfirmOk,
        cancelText: T.importDineConfirmTakeaway,
        success: (r) => {
          if (r.confirm) { doOverwriteCheck(); return; }
          if (r.cancel) {
            // 老板说「这是外卖」：不落库，把 picker 切到「其他」让他重新确认
            const idx = IMPORT_PLATFORM_OPTIONS.findIndex((o) => o.value === 'taobao');
            const i = idx >= 0 ? idx : IMPORT_PLATFORM_OPTIONS.length - 1;
            const opt = IMPORT_PLATFORM_OPTIONS[i] || {};
            this.setData({
              importPlatformIndex: i,
              importPlatformChoice: opt.value || '',
              importPlatformChoiceLabel: opt.label || '',
              importIsTakeawayChoice: true,
              importExist: null, importExistText: '',
            });
            wx.showToast({ title: T.importPickPlatformHint, icon: 'none' });
            this.refreshDup();
          }
          resolve(false);
        },
        fail: () => resolve(false),
      });
    });
  },

  // P0#8：导入成功结果条 —— 两个出口 + 收起
  // 🔴 R912b：goRecon 已删（对账页下线）；原「去对账」入口见 review/DECISION_2026-12-11_不做采购耗用对照.md
  /**
   * 🔴 R590：把「让 AI 帮我转格式」的指令复制进剪贴板。
   *
   * 设计取舍：
   *   · 正文不渲染到页面（448 字会把首屏撑长，老板只划不读）⇒ 只进剪贴板；
   *   · 不弹窗（老板不喜欢多余弹窗）⇒ 复制成功后**原地**把提示换成下一步怎么做；
   *   · 年份取当前年、列名取 DSI_HEADERS —— 都不硬编码，契约改了这里自动跟上。
   *
   * ⚠️ 为什么不校验「粘到哪」：老板可能用豆包、元宝、WorkBuddy 或随便哪个 AI，
   *   我们管不了也不需要管 —— 只要产出的表符合 DSI-1，回来就能导。
   */
  onCopyAiFix() {
    const text = TK.importAiPrompt(DSI_HEADERS.join(','), String(new Date().getFullYear()));
    wx.setClipboardData({
      data: text,
      success: () => {
        // 系统自带的「内容已复制」toast 会被下面这行盖掉：我们给的是**下一步怎么做**，信息量更大
        wx.hideToast();
        this.setData({ importAiFixCopiedText: TK.importAiFixCopied, importAiFixText: '' });
      },
      fail: () => {
        // 🔴 复制失败 = 老板卡死在这一步。只报「失败了」等于把他扔在半路 ——
        //   所以把正文**摊在页面上**（wxml 里 user-select），让他长按手动选。
        this.setData({
          importAiFixCopiedText: TK.importAiFixCopyFail,
          importAiFixText: text,
        });
      },
    });
  },

  goDishReview() { wx.navigateTo({ url: '/pages/m3/dishreview/index' }); },
  // 🔴 R883：菜名在成本卡里找不到时，一键去建卡（建卡页已有，不新造）
  goBuildCard() { wx.navigateTo({ url: '/subpkg/biz/card/index' }); },
  dismissDone() { this.setData({ importDone: false, importDoneText: '' }); },
});
