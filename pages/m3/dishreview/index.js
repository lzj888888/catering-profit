// pages/m3/dishreview/index.js —— M3.33 单品毛利复盘（只读排名页）
//
// 数据：getDishReview() 读 external_sales_daily（堂食+外卖）+ shop_cost_card → 服务端排名（§2.4 口径写死）。
// 🔴 只读：本页只调 getDishReview，**绝不**写成本卡 / M1 / 销量。
// 🔴 付费墙：看复盘才拦（m3_dishreview）。getDishReview 返回 FEATURE_LOCKED ⇒ openPaywall('dishreview')；
//    导入可免费保存（见 terms.paywall.dishreview.content）。
// 🔴 两来源分开呈现：堂食榜 + 外卖榜（按平台分块）。红线 18：不默认外卖=0，无数据 ⇒ 空态。
// 🔴 未匹配菜品单列 + 「去映射」入口（红线 17：不静默归零）。
// 🔴 v1.7 C-5：零价高销量行（amount=0 且 qty>0）标「口味询问类 SKU，不计营收」，不剔除。
// 毛利率阈值用户自定义（默认 30 仅占位，不做成警戒线 —— R128 同族）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const exportFile = require('../../../utils/exportFile.js');   // R877：四象限 Excel 导出投递单源
const { openPaywall } = require('../../../utils/paywall.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// R260：菜名映射「建议卡」纯函数（**只预选、不落库**，规范 v1.9 §0 D32）
const { suggestCardIndex, BATCH_CHUNK } = require('../../../utils/dishMapSuggest.js');
// R913i：就地导入堂食销量表 —— 复用与外卖页**同一份**粘贴解析器（单源，不另写一套）
const { parsePastedText, detectColumnsByHeader, validateRows } = require('../../../utils/pasteParser.js');
// R299：云函数出参 `truncated` 的**可见降级**唯一谓词（单源）。
//   为什么：`dataAdapter.js::listAll` 明文要求调用方把「已到读取上限、可能不全」透传到**用户面前**
//   （可见降级），服务端照做了、前端此前零消费 ⇒ 超上限时静默少行。见 `utils/dataHealth.js` 头注。
const dh = require('../../../utils/dataHealth.js');
// 🔴 R914：本页原先 require 了 `utils/m3Decision.js`（R615 决策台）。
//   R913j 删掉决策块后，本页对该模块的**唯一**调用点（load 里的 buildDishDecision）成了死算，
//   R914 已把那段一并删除 ⇒ 这里也不再需要它（该模块仍被外卖页用于 buildTakeawayWaterfall，
//   故只删本页引用，不动模块本身）。
// 🔴 R307：占比拆分参考榜（纯函数）—— 外卖销量拿不到时的**轻量补位**，见模块头注（含三条铁律）

const fenYuan = (fen) => (Number(fen) || 0) / 100;
const fmtYuan = (fen) => fenYuan(fen).toFixed(2);
// R738：录入时间戳 → 「YYYY-MM-DD」/「YYYY-MM」。
//   只用于**展示与跨月判断**，不参与任何金额计算；刻意不用 toISOString（会按 UTC 偏移串日）。
const _pad2 = (n) => (n < 10 ? '0' + n : String(n));
const _ymdOf = (ts) => {
  const d = new Date(Number(ts) || 0);
  return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
};
const _ymOf = (ts) => _ymdOf(ts).slice(0, 7);
const fmtPct = (p) => (Number(p) || 0).toFixed(2) + '%';
// R888c：占比估算下线，原 R606-bis 行级身份键工厂（ensureRid/_ridPrefix/_ridSeq）一并清除。

// R689（M3 优化 A）：中位数 —— 四象限的分界线用它，不用平均数。
// 为什么不用平均数：一家店若有一道爆款卖 300 份、其余 20 份，
// 平均数会被那一道拉高 ⇒ 「高销量」这一半只剩两三道菜，分档就失真了。
function medianOf(arr) {
  const a = (arr || []).slice().sort((x, y) => x - y);
  const n = a.length;
  if (!n) return 0;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

Page({
  data: {
    t: {
      // R804：折叠开关文案走术语单源（改前硬编码 ▾▸，两处漂移）
      expand: TERMS.diagResult.expand,
      collapse: TERMS.diagResult.collapse,
      // R804：常驻免责（与诊断页同款，复盘页原先没有）
      disclaimer: TERMS.diagResult.disclaimer,
      reviewTitle: TERMS.card.reviewTitle,
      // R689（M3 优化 A）：四象限的标题与说明（格子内的标题/提示已在 buildQuadrant 里取好）
      quadTitle: TERMS.card.quadTitle,
      // 🔴 R876/R877：四象限命名/边界/速查表/导出/外卖折叠（wxml 用到即登记，守 check_page_terms）
      quadSectionTitle: TERMS.card.quadSectionTitle,
      quadBoundary: TERMS.card.quadBoundary,
      // R883：四象限前置条件一行提示（点它去建卡/关联页）
      quadPrereqLine: TERMS.card.quadPrereqLine,
      quadTableTitle: TERMS.card.quadTableTitle,
      quadTableOpen: TERMS.card.quadTableOpen,
      quadTableClose: TERMS.card.quadTableClose,
      quadExportBtn: TERMS.card.quadExportBtn,
      quadExporting: TERMS.card.quadExporting,
      reviewTakeawayFoldBar: TERMS.card.reviewTakeawayFoldBar,
      reviewTakeawayFoldHint: TERMS.card.reviewTakeawayFoldHint,
      reviewTakeawayFoldOpen: TERMS.card.reviewTakeawayFoldOpen,
      reviewTakeawayFoldClose: TERMS.card.reviewTakeawayFoldClose,
      quadNote: TERMS.card.quadNote,
      quadCandTitle: TERMS.card.quadCandTitle,
      quadCandHint: TERMS.card.quadCandHint,
      quadCandMore: TERMS.card.quadCandMore,
      quadCandLowSample: TERMS.card.quadCandLowSample,
      quadQtyUnit: TERMS.card.quadQtyUnit,
      menuCostBasisNote: TERMS.card.menuCostBasisNote,
      quadNeed: TERMS.card.quadNeed,
      quadAllLoss: TERMS.card.quadAllLoss,
      // 🔴 R781：换轴后新增的上屏文案（漏登记 = 页面静默空白，守 check_page_terms）
      quadConc: TERMS.card.quadConc,
      quadConcHigh: TERMS.card.quadConcHigh,
      // 🔴 R913：四象限口径说明（毛利额不含人工/房租/出餐时间）
      quadCmScope: TERMS.card.quadCmScope,
      quadConcLow: TERMS.card.quadConcLow,
      // 🔴 R783：类目缺失的直达按钮文案（漏登记 = 按钮空白，守 check_page_terms）
      quadFillCat: TERMS.card.quadFillCat,
      // R887c：口径旁注常驻（订单数输入框下方，不折叠）+ 折叠标题明确化
      noteFoldTitle: TERMS.card.noteFoldTitle,
      reviewAfterFact: TERMS.card.reviewAfterFact,
      // R888c：占比估算 20 键已下线（M3/M1 独立 + 算法基数错），不再注册
      reviewDineIn: TERMS.card.reviewDineIn,
      reviewTakeaway: TERMS.card.reviewTakeaway,
      reviewTakeawayEmpty: TERMS.card.reviewTakeawayEmpty,
      reviewZeroAmount: TERMS.card.reviewZeroAmount,
      reviewRankTitle: TERMS.card.reviewRankTitle,
      reviewDish: TERMS.card.reviewDish,
      reviewQty: TERMS.card.reviewQty,
      reviewRevenue: TERMS.card.reviewRevenue,
      reviewCost: TERMS.card.reviewCost,
      reviewGross: TERMS.card.reviewGross,
      // A8：免费档说明 + 升级入口（wxml 用到就必须在这里登记，否则真机静默空白 —— 守卫 page-terms P2-1）
      reviewFreeTitle: TERMS.card.reviewFreeTitle,
      reviewFreeBody: TERMS.card.reviewFreeBody,
      reviewFreeBtn: TERMS.card.reviewFreeBtn,
      reviewFreeRankTitle: TERMS.card.reviewFreeRankTitle,
      // R259：外卖毛利率的**口径说明** —— 李老师 2026-10-10 裁定指标名保持「毛利率」，
      //   所以防误导不靠改名，靠**同屏把差在哪讲清**（外卖侧金额是平台侧金额、非商家到手）。
      reviewTakeawayMarginNote: TERMS.card.reviewTakeawayMarginNote,
      reviewMargin: TERMS.card.reviewMargin,
      // R615 M3 决策台（wxml 用到就必须登记，漏了静默空白）
      decTitle: TERMS.card.decTitle,
      decSub: TERMS.card.decSub,
      decMedianLine: TERMS.card.decMedianLine,
      decKindCut: TERMS.card.decKindCut,
      decKindRaise: TERMS.card.decKindRaise,
      decKindBundle: TERMS.card.decKindBundle,
      decKindPush: TERMS.card.decKindPush,
      decCutText: TERMS.card.decCutText,
      decRaiseText: TERMS.card.decRaiseText,
      decBundleText: TERMS.card.decBundleText,
      decPushText: TERMS.card.decPushText,
      decInsFew: TERMS.card.decInsFew,
      decInsCoverage: TERMS.card.decInsCoverage,
      decInsNoDishes: TERMS.card.decInsNoDishes,
      decInsNoMargin: TERMS.card.decInsNoMargin,
      decFreeNote: TERMS.card.decFreeNote,
      // 🔴🔴 R914（真机报障：「打开菜单分析就弹系统异常」）—— **别再往这里加函数**。
      //   `decRestText` 是函数（{n} → 「还有 N 条」），R804 起就在 load() 里被调用：
      //     `restText: decActions.length > 2 ? TT.decRestText(decActions.length - 2) : ''`
      //   但本白名单**从来没注册它** ⇒ 决策动作 > 2 条（真实数据必达）就抛
      //     `TypeError: TT.decRestText is not a function`
      //   ⚠️ 为什么藏了这么久：抛错被 init/load 的 catch 接住 → `api.toastError(e)` 拿不到 code
      //     → `msgOf(undefined)` 兜底「系统异常，请稍后重试」。而**空数据时 decActions=0，这行根本不执行**
      //     ⇒ 只有"真导了销量、真算出动作"的店才崩 —— 空态自测与门禁都碰不到。
      //   🔴 第一次修法错了（把它注册进 `t:{}`）：`data` 会走 JSON 序列化传给渲染层，
      //     **函数在这一步就被丢掉** ⇒ 注册了照样是 undefined（本仓实测：改完复跑仍报同一句）。
      //   ⇒ 正解：**函数型文案不进 data**，在 load() 里直接从单源 `TERMS` 取。见下方 restText 处。
      //   ⇒ 判据已固化为守卫 `tools/check_dishreview_tmap.js`：data.t 只许放**字符串**。
      reviewThreshold: TERMS.card.reviewThreshold,
      reviewThresholdHint: TERMS.card.reviewThresholdHint,
      reviewUnmatched: TERMS.card.reviewUnmatched,
      // 🔴 R913h：未匹配一行提示（漏映射 ⇒ 渲染成空白且零报错，R124 同族）
      reviewUnmatchedLine: TERMS.card.reviewUnmatchedLine,
      reviewDupNamesLine: TERMS.card.reviewDupNamesLine,
      reviewZeroQtyLine: TERMS.card.reviewZeroQtyLine,
      // 🔴 R913i：就地导入堂食销量表（不再跳外卖页）
      menuIntro: TERMS.card.menuIntro,
      menuColsTip: TERMS.card.menuColsTip,
      menuFallback: TERMS.card.menuFallback,
      menuChooseFile: TERMS.card.menuChooseFile,
      menuOr: TERMS.card.menuOr,
      menuImportBtn: TERMS.card.menuImportBtn,
      menuImportFail: TERMS.card.menuImportFail,
      menuImportDone: TERMS.card.menuImportDone,
      // 🔴 R915：导入前预览文案。全部是**字符串**（本白名单只许字符串，见 tools/check_dishreview_tmap.js）。
      menuPvTitle: TERMS.card.menuPvTitle,
      menuPvRows: TERMS.card.menuPvRows,
      menuPvDays: TERMS.card.menuPvDays,
      menuPvOneDay: TERMS.card.menuPvOneDay,
      menuPvRange: TERMS.card.menuPvRange,
      menuPvMatched: TERMS.card.menuPvMatched,
      menuPvMissing: TERMS.card.menuPvMissing,
      menuPvMissingList: TERMS.card.menuPvMissingList,
      menuPvMissingMore: TERMS.card.menuPvMissingMore,
      menuPvMissingWarn: TERMS.card.menuPvMissingWarn,
      menuPvCover: TERMS.card.menuPvCover,
      menuPvCoverNone: TERMS.card.menuPvCoverNone,
      menuPvGo: TERMS.card.menuPvGo,
      menuPvBack: TERMS.card.menuPvBack,
      menuPvBusy: TERMS.card.menuPvBusy,
      menuPvFailed: TERMS.card.menuPvFailed,
      reviewPastePh: TERMS.card.reviewPastePh,
      reviewUnmatchedHint: TERMS.card.reviewUnmatchedHint,
      reviewGoMap: TERMS.card.reviewGoMap,
      reviewGoCard: TERMS.card.reviewGoCard,
      // R255：菜名映射写侧（关联到成本卡 / 解除）
      reviewMapPick: TERMS.card.reviewMapPick,
      reviewMapTitle: TERMS.card.reviewMapTitle,
      reviewMapHint: TERMS.card.reviewMapHint,
      reviewMapEmpty: TERMS.card.reviewMapEmpty,
      reviewMapLinked: TERMS.card.reviewMapLinked,
      reviewMapUnlink: TERMS.card.reviewMapUnlink,
      reviewMapNoCard: TERMS.card.reviewMapNoCard,
      reviewMapShortCard: TERMS.card.reviewMapShortCard,
      // R264 覆盖率明示 + 行内「去建卡」（第三处登记）
      reviewCoverage: TERMS.card.reviewCoverage,
      reviewCoverageHint: TERMS.card.reviewCoverageHint,
      // R272：C 档覆盖率口径说明（wxml:27 引用，此前漏注册 ⇒ 真机静默空白）
      reviewCoverageCHint: TERMS.card.reviewCoverageCHint,
      reviewNewCard: TERMS.card.reviewNewCard,
      // R272：自助餐（快餐=随便吃）人均食材成本块 —— 下方 wxml 用 t.reviewBuffet*，本页 t:{} 此前漏注册 ⇒ 真机标签空白（静默空白 bug），此处补齐
      reviewBuffetTitle: TERMS.card.reviewBuffetTitle,
      reviewBuffetRevenue: TERMS.card.reviewBuffetRevenue,
      reviewBuffetMeals: TERMS.card.reviewBuffetMeals,
      reviewBuffetPerCapitaPrice: TERMS.card.reviewBuffetPerCapitaPrice,
      reviewBuffetPerCapitaCost: TERMS.card.reviewBuffetPerCapitaCost,
      reviewBuffetNoCost: TERMS.card.reviewBuffetNoCost,
      reviewBuffetGrossMargin: TERMS.card.reviewBuffetGrossMargin,
      reviewBuffetHint: TERMS.card.reviewBuffetHint,
      // R272b：行业基准带（网上平均数据）
      reviewBuffetBenchTitle: TERMS.card.reviewBuffetBenchTitle,
      reviewBuffetBenchLow: TERMS.card.reviewBuffetBenchLow,
      reviewBuffetBenchMid: TERMS.card.reviewBuffetBenchMid,
      reviewBuffetBenchHigh: TERMS.card.reviewBuffetBenchHigh,
      reviewBuffetBenchHint: TERMS.card.reviewBuffetBenchHint,
      reviewBuffetActual: TERMS.card.reviewBuffetActual,
      // R738：自助线食材消耗就地录入（四个键，漏映射 ⇒ 真机静默空白，见 check_page_terms 判据②）
      reviewBuffetCostLabel: TERMS.card.reviewBuffetCostLabel,
      reviewBuffetCostPh: TERMS.card.reviewBuffetCostPh,
      reviewBuffetCostUnit: TERMS.card.reviewBuffetCostUnit,
      reviewBuffetCostSave: TERMS.card.reviewBuffetCostSave,
      reviewBuffetCostStale: TERMS.card.reviewBuffetCostStale,
      // R260 批量关联（第三处登记）
      reviewBatchEnter: TERMS.card.reviewBatchEnter,
      reviewBatchExit: TERMS.card.reviewBatchExit,
      reviewBatchHint: TERMS.card.reviewBatchHint,
      reviewBatchSuggest: TERMS.card.reviewBatchSuggest,
      reviewBatchSave: TERMS.card.reviewBatchSave,
      reviewBatchNone: TERMS.card.reviewBatchNone,
      reviewBatchSaving: TERMS.card.reviewBatchSaving,
      reviewBatchDone: TERMS.card.reviewBatchDone,
      reviewEmpty: TERMS.card.reviewEmpty,
      // R252：已导入账单「查看 + 清除」
      reviewBillsTitle: TERMS.card.reviewBillsTitle,
      reviewUndoLine: TERMS.card.reviewUndoLine,
      reviewUndoAct: TERMS.card.reviewUndoAct,
      reviewBillsHint: TERMS.card.reviewBillsHint,
      reviewBillsEmpty: TERMS.card.reviewBillsEmpty,
      reviewBillsBill: TERMS.card.reviewBillsBill,
      reviewBillsDish: TERMS.card.reviewBillsDish,
      reviewBillsUnit: TERMS.card.reviewBillsUnit,
      reviewBillsRows: TERMS.card.reviewBillsRows,
      reviewBillsQty: TERMS.card.reviewBillsQty,
      reviewBillsCleared: TERMS.card.reviewBillsCleared,
      reviewBillsClear: TERMS.card.reviewBillsClear,
      reviewBillsClearAll: TERMS.card.reviewBillsClearAll,
      // 🔴 R707：销量导入入口从 M3 挪到本页（本页是本仓唯一吃「菜品级销量」的分析页）
      reviewNoBillTitle: TERMS.card.reviewNoBillTitle,
      reviewNoBillDesc: TERMS.card.reviewNoBillDesc,
      reviewNoBillBtn: TERMS.card.reviewNoBillBtn,
      reviewImportBtn: TERMS.card.reviewImportBtn,
      reviewBillsClearedNone: TERMS.card.reviewBillsClearedNone,
      reviewTotals: TERMS.card.reviewTotals,
      reviewTotalQty: TERMS.card.reviewTotalQty,
      reviewTotalRevenue: TERMS.card.reviewTotalRevenue,
      reviewTotalCost: TERMS.card.reviewTotalCost,
      reviewTotalGross: TERMS.card.reviewTotalGross,
      // 🔴 R451：两款毛利率口径并列提示（terms.js 同名键，逐键登记——漏登记 ⇒ 真机静默空白）
      reviewTwoMarginNote: TERMS.card.reviewTwoMarginNote,
      // 🔴 R281 O2：首屏重构新增键（第三处登记 —— 漏登记 ⇒ 真机静默空白）
      reviewTodoPre: TERMS.card.reviewTodoPre,
      reviewTodoSuf: TERMS.card.reviewTodoSuf,
      reviewTodoBtn: TERMS.card.reviewTodoBtn,
      reviewMoreTitle: TERMS.card.reviewMoreTitle,
      reviewMoreOpen: TERMS.card.reviewMoreOpen,
      reviewMoreClose: TERMS.card.reviewMoreClose,
      reviewDataTitle: TERMS.card.reviewDataTitle,
      cur: '¥',
      loading: TERMS.ui.loading,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
      // 🔴 R301：统计月份选择器的标签（期间口径必须让用户看得见）
      reviewMonthPick: TERMS.card.reviewMonthPick,
    },
    loading: true,
    locked: false,
    // 🔴 R301：本榜的**统计月份**（YYYY-MM）。为什么必须有：契约要求 `getDishReview` 按
    //   `biz_date_from/to` 取数，而在此之前实现从不过滤 ⇒ 榜是**跨月累计**却按"当前月"呈现。
    //   注意它与 `curMonth` 是**两件事**：`curMonth` 只是「进入页面那天是几月」（一次性，此后不更新），
    //   而快照提示的比对基准**必须是下面这个 `month`**（R547/M7：改前误用 curMonth ⇒ 看历史月时全表误标）。
    //   `month` 才是**数据统计期间**。二者在页面上必须分开讲清（R299 §`snapshot_month` 同一条纪律）。
    month: '',
    // 期间标注文案（由云端回的 `range` 如实生成；**不许前端猜**）
    rangeText: '',
    // 🔴 R913i：就地导入堂食销量（不再跳外卖页）。粘贴/选文件两条通道都走 importSalesBill 单源。
    importPasteText: '',
    importPasteMatrix: null,
    importFileID: '',
    importRows: 0,
    importBusy: false,
    importErrText: '',
    importDoneText: '',
    // 🔴 R915：导入前预览（李老师 2026-12-13）。
    //   为什么要有：原来「点一下 = 直接落库」，表和成本卡对不上要等导完才在「未匹配」里看到，
    //   老板会以为"系统把数据弄丢了"。现在改成两段式：先拿预览 → 看清楚 → 点「确认导入」才写。
    //   数据来源：云端 `importSalesBill` 在 `confirm=false` 时就返回 existing/cardCheck/preview，
    //   前端此前一直没接（R883 就做好了，废着没用）。这里接上，**不新增云函数**。
    //   pv = null 表示"还没预览"；非 null 表示"已识别，等着确认"。
    pv: null,          // { rows, days, from, to, matched, missing[], missingMore, existing }
    pvBusy: false,
    pvErrText: '',
    // 已导过账单时导入区默认收起，点底部「补导销量表」就地展开（不跳页）
    menuImportOpen: false,
    // R299：本页是否有**已被服务端标记为「已达读取上限」**的读取（复盘榜 / 成本卡 / 账单任一）。
    //   为 true ⇒ 页面顶部显示可见降级提示 —— 见 utils/dataHealth.js 头注（为什么不能静默）。
    truncated: false,
    // 🔴 R281 O2：两个折叠区默认**收起** —— 首屏只留「未匹配待办条 + 堂食榜 + 外卖榜」。
    //   覆盖率 / 自助餐 / 阈值 / 已关联 / 账单 只是**折层级，不删**（守 R264/R272/R255/R252）。
    moreOpen: false,
    dataOpen: false,
    // 🔴 R887c：纯口径说明默认收起（折层级不删；错账/合规/操作提示不进这里）
    noteOpen: false,
    // 🔴 R874/R877：全量速查表默认收起、外卖榜默认收起（保留数据与导入通道，只折层级）
    quadTableOpen: false,
    // R913o：速查表排序维度（gross=总贡献毛利额 / cm=每份毛利 / margin=毛利率）
    rankSort: 'gross',
    rankDir: 'desc',
    takeawayFoldOpen: false,
    exporting: false,
    threshold: 30,           // 用户自定义阈值（默认占位值，非警戒线）
    thresholdInput: '30',
    curMonth: '',
    dineIn: [],              // 堂食排行（已预处理展示字段）
    // R689（M3 优化 A）：四象限（销量 × 毛利）。null = 还没算/不该算（免费档或菜太少）
    quadrant: null,
    takeaway: null,          // 外卖：null=空态；否则 [{ platform, platformName, ranked, totals }]
    unmatched: [],           // 未匹配菜品
    dupNames: [],            // R913q：重名菜品（两卡归一后同名，销量会算到错的那道）
    zeroQty: [],             // R913v：qty<=0 但有销售额（口味询问/赠品），没算进四象限
    totals: null,
    empty: false,
    // R888c：占比估算 data 字段已下线（M3/M1 独立 + 算法基数错）
    // R252：已导入账单列表（getSalesBills 读侧；与复盘榜同源集合，但**独立读取**）
    bills: [],
    billsSummary: null,
    clearing: false,
    undoClearRows: 0,      // R913t：刚清掉的行数（>0 时页面显示「撤销」）
    undoing: false,
    // ===== R255：菜名映射写侧 =====
    cardOptions: [],      // picker 的 range（成本卡名）
    cardCodes: [],        // 与 cardOptions 同序的 card_code（picker 只给索引 ⇒ 必须自己对齐）
    // R262：「卡不够挂」引导（未匹配数 − 卡数；>0 才显示，见 load() 内 shortCardText）
    shortCardGap: 0,
    shortCardText: '',
    // R264：覆盖率明示（共 N 道 / 已算 M 道 / 覆盖 X% 营收；见 load() 内 coverageText）
    coverageCount: 0,
    coverageMatched: 0,
    coveragePct: 0,
    coverageText: '',
    // R272：覆盖率 C 档 + 自助餐人均食材成本（见 load() 内 coverageCText / buffet_*）
    coverageC_pct: 0,
    coverageCText: '',
    buffetMeals: 0,
    buffet_revenueText: '',
    buffet_perCapitaPriceText: '',
    buffet_perCapitaCostText: '',
    buffet_grossMarginText: '',
    buffet_hasCostInput: false,
    // R272b：行业基准带（网上平均数据，对照用）
    buffet_benchLowText: '',
    buffet_benchMidText: '',
    buffet_benchHighText: '',
    buffet_rateLowPct: 0,
    buffet_rateMidPct: 0,
    buffet_rateHighPct: 0,
    buffet_actualRateText: '',
    buffet_flagClass: '',
    // ===== R738：自助线食材消耗总额的**就地录入**（元）=====
    //   · buffetCostYuan：输入框现值（元，字符串；空串 = 未填/待清空）
    //   · buffetCostRecordedText：已录回显「已录 ¥X（YYYY-MM-DD）」
    //   · buffetCostStale：录的月份 ≠ 本页统计月份 ⇒ 提示更新（该键是店铺级单值，不按月存）
    buffetCostYuan: '',
    buffetCostSaving: false,
    buffetCostRecordedText: '',
    buffetCostStale: false,
    mappings: [],         // 已关联菜品（来自 getDishReview 出参 mapping）+ 展示字段
    // ===== R260 批量关联（规范 v1.9）=====
    batchMode: false,     // 批量模式：行的选择只记在本机，点「保存全部关联」才提交
    batchCount: 0,        // 已选行数（按钮上的计数）
    batchSaving: false,   // 提交中（防连点）
    mappingBusy: false,   // 写操作进行中（防连点重复提交）
    // A8：'free' = 只给销量榜 Top10 + 覆盖率 + 未匹配；'full' = 完整毛利排行
    tier: '',
    freeRankedTotal: 0,
  },

  onLoad() { this._shown = false; this.init(); },
  // 🔴 R299（缺陷 D3）：「去建卡 / 去映射」在本页是 `navigateTo` 跳走再回来（R264 专门设计的闭环），
  //   而本页 `enablePullDownRefresh: false`（无下拉刷新）、旧 onShow 又**只在 locked 时**重载
  //   ⇒ 返回后页面全然不刷新：刚建的卡不进关联 picker、刚挂的菜不进榜、unmatched 也不减少
  //   ⇒ 用户会以为「卡没建上 / 关联失败」并重复操作。
  //   本页是**只读页**（零未保存输入）⇒ 返回时重载是安全且期待的。
  //   对照 `subpkg/biz/card/index.js:122` 同类只读页即 `onShow(){this.load()}` —— 说明这是遗漏，不是设计选择。
  //   首次进入不重复拉：onLoad 的 init() 已经在拉，`_shown` 此时仍为 false。
  // 🔴 R913x（真机报障）：页面卸载后，进行中的异步回调（尤其上传）若再 setData，
  //   微信会抛「setData 但页面已卸载」⇒ 用户看到的是**「系统异常」弹窗**。
  //   所以在 onUnload 打标记，异步链路每步回来先查它。
  onUnload() { this._alive = false; },

  onShow() {
    this._alive = true;
    if (this.data.locked) { this.init(); return; }   // 从付费弹窗返回后重试
    // 🔴🔴 R914（第二个真机症状：**点导入数据后页面只剩标题、下方全白**）：
    //   原来这里是裸的 `this.load()` —— 既没 catch 也没 finally。
    //   而 `loading:false` **只在 load() 走到底的 setData 里**设置（见 load 末尾），
    //   容器又是 `<view wx:if="{{!loading}}">` ⇒ load() 一旦抛错，loading 永远停在 true，
    //   **整块内容都不渲染**，老板看到的正是"上面有标题、下面一片白"。
    //   本次真凶（TT.decRestText）恰好就在有数据的路径上，所以「一导入就白屏」完全对得上。
    //   ⇒ 两条一起补：① 这里兜住异常并复位 loading（让错误可见、页面不死锁）
    //              ② 根因在 load() 内修（函数型文案直取 TERMS，见 restText 处）
    //   ⚠️ 别只修根因不修这条：任何**下一次** load() 抛错都会重演同款白屏，
    //     而白屏是所有症状里最难查的（没有任何提示，用户只会说"页面坏了"）。
    if (this._shown) {
      this.load().catch((e) => {
        this.setData({ loading: false });
        api.toastError(e);
      });
    }
    this._shown = true;
  },

  async init() {
    try {
      await api.ensureShop();
      ui.setTitle(TERMS.card.reviewTitle);
      // 🔴 R913w（审计发现）：R913n 改了 load() 的口径 C（month 空 ⇒ 不传区间 ⇒ 统计=数据实际覆盖期），
      //   但**漏改这里** —— init 仍把 month 设成当前月 ⇒ load 走「按月」分支 ⇒ 口径 C 实际没生效，
      //   用户看到的还是被月边界切过的数（跨月导入仍只算本月那几天）。
      //   curMonth 保留（快照提示要用），month 必须留空 = 默认「全部已导入」。
      this.setData({ curMonth: ui.nowMonth(), month: '' });
      await this.load();
    } catch (e) {
      this.setData({ loading: false });
      // 🔴 A8（2026-11-05）：云端**已改为两层出参**，正常不再返回 FEATURE_LOCKED。
      //   此分支保留仅作兜底（旧版云端 / 灰度期），不再是主路径 —— 别据它认为本页仍是整页锁。
      if (e && e.code === 'FEATURE_LOCKED') {
        this.setData({ locked: true });
        openPaywall('dishreview', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
        return;
      }
      api.toastError(e);
    }
  },

  // A8：免费档页面内的升级入口（榜单下方的「看完整毛利排行」按钮）
  goUpgrade() {
    openPaywall('dishreview', { shopId: (getApp().globalData && getApp().globalData.shop_id) || '' });
  },

  // 预处理一行排行为展示字段（堂食/外卖共用；zeroAmount 仅外卖）
  fmtRanked(x) {
    const snapMonth = x.snapshot_month || '';
    // 🔴 R547（M7）：比对基准必须是**本次统计月**（`month`），不是「今天所在的月」。
    //   提示语的含义是「这张卡的成本是 X 月的快照，比你在看的这个月旧」——
    //   改前拿 `curMonth`（进入页面时的真实当月，之后再没更新过）作基准 ⇒ 两个后果：
    //     ① 看任何一个**历史月**的榜，全表每一行都误挂「该卡成本为 X 月快照」
    //        （而 X 恰恰就是这个统计月 ⇒ 成本一点都不过期，纯噪音，老板会开始无视这条提示）；
    //     ② 反过来，切到未来月/月初跨月时基准漂移 ⇒ 真过期的卡（上月建的）反而不提示。
    //   基准跟着「你在看哪个月」走，才与文案语义一致。
    const dataMonth = this.data.month || this.data.curMonth;
    const isOld = !!snapMonth && !!dataMonth && snapMonth !== dataMonth;
    return {
      // 🔴 R299（缺陷 D1）：`dishKey` **必须带出来** —— 覆盖率「共 N 道」必须按**菜品身份**去重，
      //   而本行的 `name` 是**成本卡名**（service.js:95 `card.name || dishKey`），与未匹配行的
      //   `name`（service.js:86 `dishKey`，**菜名**）**不是同一个命名空间**。
      //   此前覆盖率把两者塞进同一个 Set ⇒ 多张卡挂到同一张卡时「共 N 道」少算、卡名与菜名
      //   碰巧同名时两个数一起错（用户可见的错数，见 evidence FINDINGS §2）。
      dishKey: x.dish_key || x.name || '',
      name: x.name || x.dish_key,
      // 🔴 R781：分类目比要 category；换轴（毛利率→毛利额）要 grossFen 数值（grossText 是字符串不能算）
      category: x.category == null ? '' : String(x.category),
      grossFen: x.grossFen == null ? null : x.grossFen,
      qty: x.qty,
      revenueText: fmtYuan(x.amountFen),
      // 🔴 R264：覆盖率要按**金额**算 ⇒ 数值必须带到展示层（`revenueText` 是字符串，不能相减）
      amountFen: x.amountFen || 0,
      // 🔴 A8（2026-11-05）：免费档后端**不下发** totalCostFen / grossFen / marginPct。
      //   这里必须判 `== null` 显示「—」，**绝不能走 fmtYuan(undefined)** ——
      //   那会渲染成「0.00」，让老板以为「成本是 0、毛利等于营收」，比不显示更坏（红线 18 同款）。
      costText: x.totalCostFen == null ? '—' : fmtYuan(x.totalCostFen),
      grossText: x.grossFen == null ? '—' : fmtYuan(x.grossFen),
      marginPct: x.marginPct == null ? null : x.marginPct,
      marginText: x.marginPct == null ? '—' : fmtPct(x.marginPct),
      hasMargin: x.grossFen != null,
      snapshotNote: isOld ? TERMS.card.reviewSnapshotOf(snapMonth) : '',
      zeroAmount: !!x.zeroAmount,   // v1.7 C-5：口味询问类 SKU
      below: false,
    };
  },

  // R689（M3 优化 A）：四象限 —— 销量 × 毛利率
  //
  // 分档用**本店中位数**，不用行业绝对值：
  //   「毛利率 30% 算低」在本项目零本地依据（没做过行业基准测算）；
  //   而「比你自己店里一半的菜卖得少」是可验证、可解释的 ——
  //   老板问「凭什么是低」，我们能指着他自己的数据回答，而不是搬一个不知道哪来的数。
  //
  // 只在 full 档算：免费档后端**不下发** marginPct（A8 那条红线），
  //   给免费用户算四象限 = 把毛利结构白送出去。
  //
  // 少于 MIN_QUAD_N 道菜不算：3 道菜分四象限 ⇒ 每格 0~1 道，是噪音不是洞察。
  //
  // ⚠️ 一条已知边界（不是 bug，写在这里免得下一个人当缺陷修）：
  //   分档用 `qty >= 中位数`。当**多数菜销量相同**时（很常见：一堆菜都是 20 份），
  //   它们全都落在「卖得好」这一侧，四象限就退化成"按毛利率分两档"。
  //   这不是分档写错了 —— 20 份确实不低于中位数；而是这批数据本身没有销量区分度。
  //   真正的失败形态是"被一道爆款拉到只剩一两条算高销量"，中位数恰好防住了这个（见守卫 B-①）。
  buildQuadrant(rows) {
    const MIN_QUAD_N = 6;
    // 🔴 R781：单菜样本门槛 —— 卖不到 10 份的菜波动极大，贴"占位菜"标签会让老板直接砍掉试销款。
    //   仍参与分档（否则小样本会消失），但标 `lowSample` 由页面提示"样本不足，先观察"。
    const LOW_SAMPLE_QTY = 10;
    // 只算「有成本卡、有毛利、销量>0」的菜：无卡（unmatched）与零销量的都分不出高低
    const valid = (rows || []).filter((r) => r && r.hasMargin
      && r.grossFen != null && Number(r.qty) > 0);
    if (valid.length < MIN_QUAD_N) {
      // 说清「差多少」而不是干巴巴一句"数据不足"：老板会知道还得再建几张卡
      return {
        ok: false,
        need: MIN_QUAD_N,
        have: valid.length,
        needText: TERMS.card.quadNeed.replace('{n}', String(MIN_QUAD_N)),
        cells: [],
      };
    }

    const qtyMid = medianOf(valid.map((r) => Number(r.qty) || 0));

    // 🔴 R782：整店全亏的判据从「加权平均 CM < 0」改成「亏损菜占比」。
    //   审计实测（交叉审计 §二 E）：29 道每份赚 5 元 + 1 道每份亏 300 元卖 1000 份
    //   ⇒ 加权 CM = −1.20 元 ⇒ 整页四象限被抹掉，还印出「这些菜的毛利都是负的」——
    //   30 道里 29 道为正，这是**假话**。加权平均会被单道巨亏拉负，不能代表"整店在亏"。
    //   改判「亏损菜道数 ÷ 总道数」：只有绝大多数菜在亏，才说明问题在定价而不是取舍。
    const ALL_LOSS_RATIO = 0.8;
    const cmOf = (r) => (Number(r.qty) > 0 ? Number(r.grossFen) / Number(r.qty) : 0);
    const allQty = valid.reduce((s2, r) => s2 + Number(r.qty), 0);
    const allCm = valid.reduce((s2, r) => s2 + Number(r.grossFen), 0);
    const cmAvgAll = allQty > 0 ? allCm / allQty : 0;

    const lossList = valid.filter((r) => cmOf(r) < 0);
    const lossCnt = lossList.length;
    if (lossCnt / valid.length >= ALL_LOSS_RATIO) {
      return {
        ok: false,
        reason: 'all_loss',
        lossCnt,
        totalCnt: valid.length,
        notText: TERMS.card.quadAllLoss
          .replace('{n}', String(lossCnt)).replace('{m}', String(valid.length)),
        cells: [],
      };
    }
    // 部分亏损：四象限照出（不能因为少数菜把整页删掉），但顶部点名最亏的那道。
    let lossWarnText = '';
    if (lossCnt > 0) {
      const worst = lossList.slice().sort((a, b) => cmOf(a) - cmOf(b))[0];
      lossWarnText = TERMS.card.quadLossWarn
        .replace('{n}', String(lossCnt))
        .replace('{name}', worst.name)
        .replace('{v}', fmtYuan(Math.abs(Math.round(cmOf(worst)))));
    }

    // 🔴 R876：角标方位只**如实反映实际 2×2 渲染位置**（grid 顺序 star/traffic/potential/cut
    //   ⇒ 左上 star、右上 traffic、左下 potential、右下 cut），不照搬教科书方位，避免角标与画面自相矛盾。
    const defs = [
      { key: 'star', title: TERMS.card.quadStar, hint: TERMS.card.quadStarHint, badge: TERMS.card.quadBadgeStar },
      { key: 'traffic', title: TERMS.card.quadTraffic, hint: TERMS.card.quadTrafficHint, badge: TERMS.card.quadBadgeTraffic },
      { key: 'potential', title: TERMS.card.quadPotential, hint: TERMS.card.quadPotentialHint, badge: TERMS.card.quadBadgePotential },
      { key: 'cut', title: TERMS.card.quadCut, hint: TERMS.card.quadCutHint, badge: TERMS.card.quadBadgeCut },
    ];
    const bucket = { star: [], traffic: [], potential: [], cut: [] };
    // 🔴 R781：**分类目比**（主菜跟主菜比，不跨类目）。
    //   为什么必须分：招牌红烧肉每份留 25 元、可乐每份留 3 元，混在一起算加权平均，
    //   可乐必然落到「低毛利」侧被判成占位菜 —— 而它本来是「顺手加」的角色。
    //   这正会误砍高周转小件（资料 §0 点名的最大风险）。
    //   分法：按 category 分组；组内 ≥3 道 → 组内独立算分界线；不足 3 道 → 并入「未分类」兜底组。
    //   兜底组保证「category 大量为空」的存量数据行为与改动前等价。
    const GROUP_MIN = 3;
    const byCat = new Map();
    for (const r of valid) {
      const c = String(r.category || '').trim();
      const k = c === '' ? '__none__' : c;
      if (!byCat.has(k)) byCat.set(k, []);
      byCat.get(k).push(r);
    }
    // 🔴 R782：兜底组不再"合成一组参与四格" —— 审计实测（§二 D）：
    //   2 道饮品 + 4 道无类目 ⇒ 只有 1 组，可乐重新和红烧肉一起比，分类目比**静默失效**；
    //   而 GROUP_MIN=3 什么也没拦住（兜底组自己也成组、自己算分界线）。
    //   改法：类目内不足 3 道 / 无类目的菜 → 进 unclassified，**不参与四格**（见下方返回）。
    //   若一家店完全没有能分类的类目 ⇒ 退化成"全店一组"（与 R781 之前一致，保住可用性），
    //   但页面会明说"现在全店一起比"，不再声称"主菜跟主菜比"。
    const catGroups = [];
    let unclassified = [];
    for (const [k, list] of byCat) {
      if (k === '__none__' || list.length < GROUP_MIN) { unclassified = unclassified.concat(list); continue; }
      catGroups.push(list);
    }

    let groups;
    let scope;
    if (catGroups.length === 0) {
      groups = [valid];
      scope = 'whole_shop';
      unclassified = [];            // 全店比时所有菜都参与，不存在"没归类"
    } else if (unclassified.length > 0) {
      // 🔴 R913ab（李老师问「有的菜单没分凉菜热菜呢」）：不够 3 道的品类 / 没填品类的菜，
      //   原来**不进四格** —— 实测他 27 张卡只有 3 张填了品类（89% 空），
      //   等于大部分菜在图里根本看不见，这是"静默丢数据"。
      //   改成：合成「其他」组，按全店口径（该组自身的中位数）单独算一次分界，仍然进图。
      //   ⚠️ 不并进某个具体品类 —— 那会拿凉菜的尺子量热菜。
      groups = catGroups.concat([unclassified]);
      scope = 'by_category_with_rest';
    } else {
      groups = catGroups;
      scope = 'by_category';
    }

    for (const list of groups) {
      const gQty = medianOf(list.map((r) => Number(r.qty) || 0));
      // 🔴 分界线 = 该组「总毛利额 ÷ 总份数」（加权平均每份留下多少钱），
      //   不是各菜毛利率的简单平均 —— 资料 §2.1 锁定口径。
      const gQtySum = list.reduce((s2, r) => s2 + Number(r.qty), 0);
      const gCmSum = list.reduce((s2, r) => s2 + Number(r.grossFen), 0);
      const gCmMid = gQtySum > 0 ? gCmSum / gQtySum : 0;
      for (const r of list) {
        const highQty = Number(r.qty) >= gQty;
        const highCm = cmOf(r) >= gCmMid;
        const k = highQty ? (highCm ? 'star' : 'traffic') : (highCm ? 'potential' : 'cut');
        bucket[k].push(r);
      }
    }

    // 🔴 R913（三司会诊一致）：格内每道菜要能看出「它到底多重要」。
    //   豆包原建议画圆点（大小=销量占比、深浅=毛利贡献占比）；我方简化为**一个数**：
    //   名字后标「占毛利 X%」——四格空间小，圆点+文字会挤，而数字更准、老板也读得懂。
    //   分母统一按**全店正毛利**（不含亏损菜），与集中度口径同源，避免两个百分比打架。
    const totalCmPos = valid.reduce((s2, r) => s2 + Math.max(Number(r.grossFen), 0), 0);
    // 🔴 R913ae：看板分母 —— 销售额取全店合计（负值不计），毛利取全店正毛利（与格内 % 同源）
    const amountTotal = valid.reduce((s3, r) => s3 + Math.max(Number(r.amountFen) || 0, 0), 0);
    const grossPosTotal = totalCmPos;
    const cells = defs.map((d) => {
      // 🔴 R781：格内按**总毛利额**降序（谁最值得先处理），销量只作次序。
      // 🔴 R782：但 cut 格必须**反过来**（升序）—— 这一格里总毛利额是负数，
      //   降序等于「最不亏的排前面、最亏的折叠进『还有 N 道』」。审计实测（§一 B）：
      //   被藏起来的那道占该格亏损额 71.6%，老板砍完前三道账面几乎不动。
      const isCut = d.key === 'cut';
      const list = bucket[d.key].slice().sort(isCut
        ? ((a, b) => (Number(a.grossFen) - Number(b.grossFen)) || (Number(a.qty) - Number(b.qty)))
        : ((a, b) => (Number(b.grossFen) - Number(a.grossFen)) || (Number(b.qty) - Number(a.qty))));
      // 🔴 R913ae（李老师：看板要显示每象限品项数、合计销售额占比、合计毛利占比）：
      //   占比的分母用**全店正口径**，与格内「占毛利 X%」同源，不另造一个分母（两个百分比打架最坑）。
      //   注意 cut 格里可能是负毛利 ⇒ 毛利占比可以是负数，这是事实，不裁成 0（裁了就是撒谎）。
      const cellAmountFen = list.reduce((s3, r) => s3 + Math.max(Number(r.amountFen) || 0, 0), 0);
      const cellGrossFen = list.reduce((s3, r) => s3 + (Number(r.grossFen) || 0), 0);
      // 低样本：卖不到 10 份的菜，贴强标签会害人；页面据此加"样本不足"提示
      const lowCnt = list.filter((x) => Number(x.qty) < LOW_SAMPLE_QTY).length;
      return {
        key: d.key,
        title: d.title,
        hint: d.hint,
        badge: d.badge,   // R876：方位角标（纯展示，不参与任何分档判据）
        count: list.length,
        // 🔴 R913ae：看板三件（品项数 / 销售额占比 / 毛利占比）
        amountShare: amountTotal > 0
          ? Math.round((cellAmountFen / amountTotal) * 1000) / 10 : null,
        grossShare: grossPosTotal > 0
          ? Math.round((cellGrossFen / grossPosTotal) * 1000) / 10 : null,
        amountText: fmtYuan(cellAmountFen),
        grossText: fmtYuan(cellGrossFen),
        // R913：格内前 3 道带上「占毛利 X%」；names 保留（其余代码与守卫仍按字符串数组用）
        // R913c（李老师：毛利率标红阈值要留）：同时带上 marginPct，供 markRows() 标红 ——
        //   堂食榜删掉后，标红必须落到四象限的菜名上，否则这个能力就静默消失了。
        items: list.slice(0, 3).map((x) => ({
          name: x.name,
          cmShare: totalCmPos > 0
            ? Math.round((Math.max(Number(x.grossFen), 0) / totalCmPos) * 1000) / 10 : null,
          marginPct: x.marginPct == null ? null : x.marginPct,
        })),
        names: list.slice(0, 3).map((x) => x.name),
        moreText: list.length > 3
          ? TERMS.card.quadMore.replace('{n}', String(list.length - 3)) : '',
        lowSampleText: lowCnt > 0
          ? TERMS.card.quadLowSample.replace('{n}', String(lowCnt)) : '',
        empty: list.length === 0,
      };
    });

    // 🔴 R781：集中度 —— 回答"菜单是不是太长"。按总毛利额降序，取前 20%（至少 1 道）。
    // 🔴 R782：分母**只算正毛利** —— 审计实测（§二 I-2）：毛利 [1000,−50,−50,10,10,10] 元时
    //   分子可大于分母 ⇒ 页面印出「贡献了全部毛利的 107.5%」。亏损菜不贡献正毛利，
    //   放进分母只会让百分比失真；只取正毛利后 concPct 恒 ≤100。
    const posFen = (r) => Math.max(Number(r.grossFen), 0);
    const byGross = valid.slice().sort((a, b) => Number(b.grossFen) - Number(a.grossFen));
    const topN = Math.max(1, Math.round(byGross.length * 0.2));
    const grossAll = byGross.reduce((s2, r) => s2 + posFen(r), 0);
    const grossTop = byGross.slice(0, topN).reduce((s2, r) => s2 + posFen(r), 0);
    const concPct = grossAll > 0 ? Math.round((grossTop / grossAll) * 1000) / 10 : null;

    // 🔴 R874/R876：全量「菜名 → 象限 → 销量 → 每份毛利 → 动作」速查表。
    //   复用已算好的 bucket + defs（零重复判据、零新增数据源）；只做展示层扁平化。
    //   按类目分段（与四格同源），段内按格子顺序 star/traffic/potential/cut。
    const qLabel = { star: TERMS.card.quadStar, traffic: TERMS.card.quadTraffic,
      potential: TERMS.card.quadPotential, cut: TERMS.card.quadCut };
    const qAction = { star: TERMS.card.quadStarHint, traffic: TERMS.card.quadTrafficHint,
      potential: TERMS.card.quadPotentialHint, cut: TERMS.card.quadCutHint };
    // catFirst：类目分段标记在 JS 侧算好（WXML 不引用 index-1，真机更稳）
    const lastCat = { v: null };
    const allRows = [];
    (groups || []).forEach((grp) => {
      const cat = String((grp[0] && grp[0].category) || '').trim() || TERMS.card.reviewUnmatched;
      defs.forEach((d) => {
        bucket[d.key].filter((r) => grp.indexOf(r) >= 0).forEach((r) => {
          allRows.push({
            idx: allRows.length,
            cat,
            catFirst: cat !== lastCat.v,
            name: r.name,
            qLabel: qLabel[d.key],
            qKey: d.key,
            qty: Number(r.qty) || 0,
            cmText: fmtYuan(Math.round(cmOf(r))),
            // R913o：三维排名需要数值（cmText 是字符串排不了）
            cmFen: Math.round(cmOf(r)),
            grossFen: Math.round(Number(r.grossFen) || 0),
            grossText: fmtYuan(Math.round(Number(r.grossFen) || 0)),
            marginPct: r.marginPct == null ? null : Number(r.marginPct),
            action: qAction[d.key],
          });
          lastCat.v = cat;
        });
      });
    });

    // 🔴 R913aa（三司会诊定稿·豆包方案）：全局砍菜候选池。
    //   为什么必须单独有这一块：老板的真实决策是「全店哪 3 道该撤」，而四象限是按品类比的
    //   （实测他 27 张卡只有 3 张填了品类 ⇒ 分品类基本不生效）。用象限解决排序必然要改轴；
    //   用一块排序清单解决排序，象限一根手指都不用动。
    //   · 只收「占位菜」（低销 + 低单位毛利额）—— 高毛利小众品在潜力股格，天然不进池，不被误杀
    //   · 按总毛利额升序：负毛利最该先砍，其次是赚得最少的（砍掉损失最小）
    //   · 卖不到 10 份的打「样本不足」标 —— 试销款别急着动
    const CAND_MAX = 5;
    const cutSorted = bucket.cut.slice().sort((a, b) =>
      (Number(a.grossFen) - Number(b.grossFen)) || (Number(a.qty) - Number(b.qty)));
    const candidates = cutSorted.slice(0, CAND_MAX).map((x) => ({
      name: x.name,
      qty: Number(x.qty) || 0,
      grossText: fmtYuan(Number(x.grossFen) || 0),
      marginPct: x.marginPct == null ? null : x.marginPct,
      lowSample: (Number(x.qty) || 0) < LOW_SAMPLE_QTY,
    }));

    return {
      ok: true,
      allRows,
      qtyMid: Math.round(qtyMid * 10) / 10,
      cmAvgText: fmtYuan(Math.round(cmAvgAll)),
      cmAvgFen: Math.round(cmAvgAll),
      total: valid.length,
      // 🔴 R782：四格是"按类目比"还是"全店一起比"—— 页面据此选说明文案，
      //   不再无条件印「主菜跟主菜比」（没填类目时那句话是假的）。
      scope,
      scopeText: scope === 'by_category'
        ? TERMS.card.quadScopeCategory
        : (scope === 'by_category_with_rest'
          ? TERMS.card.quadScopeCatWithRest.replace('{n}', String(unclassified.length))
          : TERMS.card.quadScopeWhole),
      // 🔴 R782：部分亏损的顶部警示（全亏时走上面的 all_loss 分支，不会到这）
      lossWarnText,
      // 🔴 R782：没进四格的菜（无类目 / 类目内不足 3 道）—— 单独列出来，不静默吞掉
      unclassifiedCount: unclassified.length,
      unclassifiedNames: unclassified.slice(0, 3).map((x) => x.name),
      // 🔴 R913ab：这条文案的口径反了 —— 原来叫"没法参与分类比较"，现在它们**是参与了的**
      //   （单独成「其他」组按全店口径比）。必须如实说，否则老板以为那几道还是没算。
      unclassifiedText: unclassified.length === 0 ? ''
        : TERMS.card.quadUnclassified
          .replace('{n}', String(unclassified.length))
          .replace('{names}', unclassified.slice(0, 3).map((x) => x.name).join('、')),
      concTopN: topN,
      concPct: concPct,
      concText: (concPct == null) ? ''
        : TERMS.card.quadConc.replace('{k}', String(topN))
          .replace('{p}', String(byGross.length))
          .replace('{v}', String(concPct)),
      cells,
      // 🔴 R913aa：候选池三件套（池子本体 / 标题 / 折叠提示）
      candidates,
      candidatesText: candidates.length === 0 ? ''
        : TERMS.card.quadCandTitle.replace('{n}', String(bucket.cut.length)),
      candidatesMoreText: bucket.cut.length > CAND_MAX
        ? TERMS.card.quadCandMore.replace('{n}', String(bucket.cut.length - CAND_MAX)) : '',
    };
  },

  fmtTotals(t) {
    return t ? {
      qty: t.qty,
      revenueText: fmtYuan(t.amountFen),
      // A8：免费档的合计只回数量口径（毛利合计 = 加工结论，付费才有）⇒ 缺失一律「—」
      costText: t.costFen == null ? '—' : fmtYuan(t.costFen),
      grossText: t.grossFen == null ? '—' : fmtYuan(t.grossFen),
      hasMargin: t.grossFen != null,
      // 🔴 R251：`unmatchedCount` 必须带出来 —— 它是**判「平台块为什么是空的」的唯一准确依据**
      //   （前端**不许**自己猜：拿 qty>0 当判据会把「全 0 份的菜」误判成账单级）。
      unmatchedCount: t.unmatchedCount || 0,
    } : null;
  },

  async load() {
    this.setData({ loading: true });
    // 🔴 R301：**必须传**契约入参 `biz_date_from` / `biz_date_to`（月 → 区间走 `utils/ui.js::monthRange` 单源）。
    //   不传 ⇒ 云端不过滤 ⇒ 榜**跨月累计**（正是 R301 修的缺陷）⇒ 由守卫钉住"必须传"（见 NOTE 的判据）。
    //   `month` 缺省自愈为当前月：与 `init()` 的默认**同一个口径**（只此一处兜底，不新增语义），
    //   避免"某条路径没先 init 就 load"时静默退回**不过滤**（那会把跨月累计这个缺陷放回来）。
    // 🔴 R913n（口径 C，李老师拍板）：「老板导入的表本身就是**一个时间段**，不需要咱们再设时间区间」。
    //   默认 **month 为空 ⇒ 不传区间** ⇒ 统计 = 数据实际覆盖期（跨月也不切；原来按自然月切，
    //   实测导 11-20~12-05 只算到 12-01~05，11 月那半月在库里但页面看不到）。
    //   想看某个月时，点期间那行选月 ⇒ month 有值 ⇒ 才传该月区间（口径 C 的「可切月」）。
    const month = this.data.month || '';
    const d = month
      ? await api.call('getDishReview', { biz_date_from: ui.monthRange(month).from, biz_date_to: ui.monthRange(month).to })
      : await api.call('getDishReview', {});
    // 🔴 R301 期间标注：云端**如实回** `range{from,to,days}` ⇒ 有区间就报
    //   「本榜统计 YYYY-MM，共 N 天有数据」（N 直接把"这个月只有 7 天数据"暴露出来）；
    //   没有区间（旧客户端 / 只给一端 ⇒ 云端不过滤）就**明说"不是单月"**，**绝不假装是本月**。
    const rg = (d && d.range) || {};
    // 🔴 R574 / #110：云端额外如实回了 `has_interval` / `has_unknown` / `covered_days`
    //   ⇒ 三条文案分支（优先级：含汇总表 > 含旧版导入 > 常规）。
    //   **前端不许自己推粒度** —— 判据全在云端 `coverageStats`，前端只负责把它讲成人话。
    //   典型场景：堂食 7 天汇总表 + 外卖 7 天逐日，两栏都显示"7"，但前者其实是"7 天记在 1 天"。
    // 🔴 R913n：现在云端回的是**数据实际首末日**（可能是跨月两段日期）⇒ 文案按日期区间说，
    //   不再往自然月里套（那正是跨月被切断、页面还说"统计 2026-12"的根源）。
    let rangeText;
    if (rg.from && rg.to) {
      if (!month) {
        // 未选月份 = 全部已导入 ⇒ 说真实首末日
        if (rg.has_interval) rangeText = TERMS.card.reviewRangeBetweenSpan(rg.from, rg.to, rg.covered_days || rg.days || 0);
        else if (rg.has_unknown) rangeText = TERMS.card.reviewRangeBetweenLegacy(rg.from, rg.to, rg.days || 0);
        else rangeText = TERMS.card.reviewRangeBetween(rg.from, rg.to, rg.days || 0);
      } else if (rg.has_interval) rangeText = TERMS.card.reviewRangeSpan(month, rg.covered_days || rg.days || 0);
      else if (rg.has_unknown) rangeText = TERMS.card.reviewRangeLegacy(month, rg.days || 0);
      else rangeText = TERMS.card.reviewRangeOf(month, rg.days || 0);
    } else {
      rangeText = TERMS.card.reviewRangeAll(rg.days || 0);
    }
    // 🔴 R299（缺陷 D2）：消费服务端 `truncated`（可见降级）。见 utils/dataHealth.js 头注。
    this._setTrunc('review', dh.isTruncated(d));
    // 🔴 R255：成本卡列表（「关联」picker 用）。**必须在这里先拉** —— 下面构造
    //   unmatched（显示已关联卡名）与 mappings（显示卡名）都要用它做 code→name。
    const { cardOptions, cardCodes, nameByCode, truncated: cardsTruncated } = await this.loadCards();
    this._setTrunc('cards', cardsTruncated);

    // 🔴 A8（2026-11-05）：免费档云端只回 `free_top`（销量 Top N，**不含成本/毛利字段**），
    //   付费档回完整 `dine_in`。这里只是**换数据源**，下游覆盖率/未匹配/映射逻辑一行不动 ——
    //   免费档拿到的仍是「销量 + 营收」，够算覆盖率，也够让老板看出「我这 20 道菜只算全了 3 道」。
    const isFree = (d && d.tier) === 'free';
    const dineIn = (((isFree ? d.free_top : d.dine_in) || [])).map((x) => this.fmtRanked(x));
    // R689（M3 优化 A）：四象限。免费档的 dineIn 里 hasMargin 全为 false ⇒ buildQuadrant 自带拦截，
    //   这里不用再判 isFree（少一处分支 = 少一处能写错的地方）。
    // 🔴 R783：四象限只吃堂食（buildQuadrant(dineIn)）。纯外卖店 / 没导堂食的店原本会被
    //   `quadNeed`「有成本卡的菜满 6 道才能分四类」误导成"我还得再建几张卡"——实际是堂食一道菜都没有。
    //   判据要**同时**满足：堂食 0 行 + 外卖有已建卡的菜（只满足一个都可能真是菜太少）。
    const tkDishCnt = (d.takeaway && d.takeaway.by_platform)
      ? Object.keys(d.takeaway.by_platform).reduce(
        (n, k) => n + (((d.takeaway.by_platform[k] || {}).ranked) || []).length, 0)
      : 0;
    let quadrant = this.buildQuadrant(dineIn);
    // `!quadrant.reason` ⇒ 走的是"菜太少"那条分支（all_loss 自带 reason，不能覆盖）
    if (!quadrant.ok && !quadrant.reason && dineIn.length === 0 && tkDishCnt > 0) {
      quadrant = { ok: false, reason: 'no_dinein', notText: TERMS.card.quadNoDineIn, cells: [] };
    }
    // 🔴 R786（F2）：成本待补的菜（原料没填价 ⇒ 成本算 0）**不进排行也不进四格**，
    //   后端 getDishReview 已把它们单列在 no_cost 里。这里必须**说出来**：
    //   少了 N 道却一个字不提，老板会以为数据丢了（红线 17 同族）。
    //   ⚠️ 挂在 quadrant 上而不是单独一块：它解释的正是"四格里为什么少了这些菜"。
    const noCostRows = Array.isArray(d.no_cost) ? d.no_cost : [];
    if (noCostRows.length > 0) {
      quadrant = Object.assign({}, quadrant, {
        noCostCount: noCostRows.length,
        noCostText: TERMS.card.quadNoCost.replace('{n}', String(noCostRows.length)),
      });
    }

    // 🔴 R249-B（附带发现，与 is_deleted 同轮修）：外卖的「未匹配菜品」**只**嵌在
    //   `takeaway.by_platform[p].unmatched` 里，而前端**从不读**它（只读顶层 `d.unmatched`，
    //   而顶层那份是 `buildDishInReview` 的产物 = **仅堂食**）⇒ 外卖路径下
    //   「红线 17：不静默归零」**未落地**：外卖商品全部匹配不上成本卡时，
    //   外卖榜区块因 `ranked.length === 0` 连表头都不渲染，只留一个**空标题**，
    //   用户可见 =「导了但什么都没变」（正是 R249 报障现场的第二层）。
    //   修法：按菜名合并（堂食 + 各外卖平台）后并入下方同一张「未匹配菜品」表 ——
    //   复用既有文案 `reviewUnmatched/reviewUnmatchedHint/reviewGoMap` 与既有渲染块
    //   ⇒ **零新增可见文案**（不必动术语三处同步面）。同名单跨平台只出一行、qty/金额相加。
    const unmatchedMap = new Map();
    const pushUnmatched = (x, platName) => {
      const nm = x.name || x.dish_key || '';
      if (!nm) return;
      // 🔴 R255：必须保留**原始 dish_key** —— 写侧映射的键就是它（`platform + '|' + dish_key`）。
      //   unmatched 行里 name 与 dish_key 目前同源（service.js 两字段都写 dishKey），
      //   但显式带 dish_key 才不依赖这个巧合：哪天后端给 name 换成人读名，这里不至于失配。
      const cur = unmatchedMap.get(nm) || { name: nm, dishKey: x.dish_key || nm, qty: 0, amountFen: 0, platforms: new Set() };
      cur.qty += x.qty || 0;
      cur.amountFen += x.amountFen || 0;
      if (platName) cur.platforms.add(platName);
      unmatchedMap.set(nm, cur);
    };
    // 🔴 R251：合并时**必须带上来源平台** —— 否则跨平台合并成一张表后，
    //   用户看不出某道菜来自淘宝还是京东（真机报障：「京东我也导入了，可是没看到 JD 字样」）。
    //   平台名走既有单源 `TERMS.card.reviewPlatformNames`（+ 堂食名 `reviewDineIn`），**零新增文案**。
    const PLAT_NAMES = TERMS.card.reviewPlatformNames;
    (d.unmatched || []).forEach((x) => pushUnmatched(x, TERMS.card.reviewDineIn));
    if (d.takeaway && d.takeaway.by_platform) {
      for (const p of Object.keys(d.takeaway.by_platform)) {
        const pn = PLAT_NAMES[p] || p;
        (((d.takeaway.by_platform[p] || {}).unmatched) || []).forEach((x) => pushUnmatched(x, pn));
      }
    }
    // 🔴 R255：dish_key → card_code（来自 getDishReview 出参 mapping）
    //   用途①：未匹配行显示「已关联：X」（映射写了但读侧没生效 ⇒ 卡被删了或 platform 不匹配，
    //           此时用户看到的仍是未匹配，最容易困惑）；
    const mapByDishKey = new Map();
    for (const m of (d.mapping || [])) {
      if (!m || !m.dish_key || !m.card_code) continue;
      mapByDishKey.set(m.dish_key, m.card_code);
    }
    // 🔴 R261：**按营收降序** —— 真实数据下未匹配清单有 51 行（外卖商品表）/ 270 行（堂食菜品表），
    //   而后端返回的是"首见顺序"。按首见顺序排，用户得逐行读才知道**哪道菜影响最大**；
    //   降序后大头永远在最上面，批量关联（R260）也就能先处理真正值得处理的那批。
    //   ⚠️ 排序必须在 `.map()` **之前**：map 之后的行里只有 `amountText`（字符串），
    //      拿它做减法排序会得到 NaN ⇒ 顺序不动（**静默失效**，页面看着正常）。
    //   ⚠️ 同额时按份数、再按菜名兜底 ⇒ **顺序稳定**（否则两次 load 顺序抖动，用户以为数据变了）。
    const unmatchedSorted = Array.from(unmatchedMap.values()).sort((a, b) =>
      (b.amountFen - a.amountFen) || (b.qty - a.qty) || String(a.name).localeCompare(String(b.name)));
    const unmatched = unmatchedSorted.map((x) => ({
      name: x.name,
      dishKey: x.dishKey,
      mappedCardName: nameByCode[mapByDishKey.get(x.dishKey) || ''] || '',
      qty: x.qty,
      // R692（易填性）：算「去建卡」的预填售价要用**数字**金额 ——
      //   `amountText` 是带千分位的字符串（"1,234.00"），拿它做除法会得 NaN。
      amountFen: x.amountFen,
      amountText: fmtYuan(x.amountFen),
      platformText: Array.from(x.platforms).join(' / '),
      // 🔴 R251：0 元高份数行 = v1.7 C-5 的「口味询问类 SKU」（如「来点辣椒吗」43 份 / 0 元）。
      //   该标记原先**只在 `ranked` 分支里打**（service.js::buildTakeawayReview），
      //   一旦这行没有成本卡、掉进 `unmatched`，标记就丢了 ⇒ 43 份 0 元混在未匹配里，
      //   把读者对「份数」的观感推高。此处按同一口径（amount 0 且 qty>0）在前端补回，复用既有文案。
      zeroAmount: x.amountFen === 0 && x.qty > 0,
    }));
    const totals = this.fmtTotals(d.totals);

    // 🔴🔴 R914：**整段「R615 M3 决策台：该动哪道菜」计算已删除** —— 它是 R913j 的漏改残留。
    //   R913j（李老师：简单）删掉了 wxml 里的决策块，提交说明也写了「清 decision/decRestOpen 死字段」，
    //   但**只清了 data 字段、没清这段计算** ⇒ 每次 load() 仍白算一遍 M3D.buildDishDecision，
    //   算出的 `decision` 对象**从未进 setData、wxml 里零引用**（本行上方 30 行内可自证）。
    //   ⇒ 后果不是"浪费算力"这么轻，而是它成了本次真机 P0 的**唯一现场**：
    //     `restText: decActions > 2 ? TT.decRestText(...)` 抛 TypeError ⇒ 被 catch 兜成「系统异常」，
    //     而这段代码**产出的东西一行都没被用过** —— 白算、白崩、还躲过了删块时的审查。
    //   ⇒ 处置：整段删除（含 M3D 在本页的唯一引用点）。
    //   ⚠️ 别把它"修好"重新接回页面：四象限每格已带 action，两者同一分界口径（本店中位数）
    //      ⇒ 同时给等于让老板看两遍同一句建议（李老师 R913j 的原判定，此处不改判）。
    //   ⚠️ `utils/m3Decision.js` 本身仍在用（外卖页 buildTakeawayWaterfall），别顺手删文件；
    //     守卫 `tools/check_m3_decision.js` 的 A-②/A-③ 已改为「不再渲染」口径，与本删除一致。

    // ===== R255：「已关联菜品」列表（**解除入口**）=====
    //   为什么必须有这一块：**关联成功后该菜会从 unmatched 变 ranked** ⇒ 未匹配清单里没有它了。
    //   若不给独立的解除入口，用户既改不了也删不掉 ⇒ 挂错一次卡就是死结（A1 锚点的反面）。
    //   `platform` 为空 = 跨所有平台生效 ⇒ 不显示平台名（不为此新增文案）。
    const mappings = (d.mapping || []).map((m) => ({
      dishKey: m.dish_key,
      platformText: m.platform ? (PLAT_NAMES[m.platform] || m.platform) : '',
      cardCode: m.card_code,
      cardName: nameByCode[m.card_code] || m.card_code,
    }));

    // 外卖：按平台分块（无数据 ⇒ null 空态，不默认 0）
    // 🔴 R251：每块必须带出「合计 + 未匹配数 + 空榜成因」，否则榜为空时页面上只剩一个**光标题**
    //   （李老师 2026-10-09 真机报障：「又有京东又有淘宝…是不是混乱了」）。
    //   成因判据用后端已算好的 `totals.unmatchedCount`，**不用前端猜**：
    //     unmatchedCount > 0 ⇒ 有菜品行但一张卡都没匹配上；
    //     unmatchedCount = 0 且 ranked 空 ⇒ 该平台只进了「账单级」行（dish_key 为空，被 rankReview 跳过）。
    const names = TERMS.card.reviewPlatformNames;
    let takeaway = null;
    if (d.takeaway && d.takeaway.by_platform) {
      takeaway = Object.keys(d.takeaway.by_platform).map((p) => {
        const b = d.takeaway.by_platform[p];
        const ranked = (b.ranked || []).map((x) => this.fmtRanked(x));
        const totals = this.fmtTotals(b.totals);
        const unmatchedCount = (totals && totals.unmatchedCount) || 0;
        return {
          platform: p,
          platformName: names[p] || p,
          ranked,
          totals,
          unmatchedCount,
          emptyReason: ranked.length ? ''
            : (unmatchedCount > 0 ? TERMS.card.reviewPlatformAllUnmatched : TERMS.card.reviewPlatformBillOnly),
        };
      });
    }

    // ===== R262：「卡不够挂」显式引导 =====
    //   真机实证：3 张卡 vs 51 道外卖菜 ⇒ 每行 picker 只有这 3 张可选；界面既不显示"没卡"
    //   （cardOptions 非空）也不提示"卡不够" ⇒ 用户只能盲目关联，而**挂错卡 = 成本算错**（比不算更坏）。
    //   ⇒ 未匹配数 > 卡数时明说还差几道菜，并给出去建卡的入口。
    const shortCardGap = unmatched.length - (cardOptions || []).length;
    const shortCardText = shortCardGap > 0
      ? String(TERMS.card.reviewMapShortCard).replace('{n}', String(shortCardGap))
      : '';

    // ===== R264：覆盖率明示 =====
    //   为什么必须有：真机 51 道菜 / 3 张卡，界面只说"未匹配 51 道" ⇒ 用户既看不到"已算出几道"，
    //   也无从判断"先建哪道最划算"，面对长清单无从下手 ⇒ 这是李老师当场卡住的**同一个根因**。
    //   🔴 覆盖率按**金额**算，不按行数：真表里有 43 份 0 元的「口味询问类 SKU」，
    //      按行数算会把它们计入分母 ⇒ 覆盖率被稀释，且不能反映"钱有没有算到"。
    //   🔴 道数按**菜名去重**：同一道菜会出现在堂食 + 多个外卖平台，按行加总会把一道菜数成三道。
    // 🔴 R299（缺陷 D1）：道数去重**必须按 `dishKey`（菜品身份）**，两侧同一命名空间。
    //   改动前用的是 `.name`，而 `.name` 在两类行上语义不同：
    //     · 已匹配行 `service.js:95` ⇒ `card.name || dishKey`（**成本卡名**）
    //     · 未匹配行 `service.js:86` ⇒ `dishKey`（**菜名**）
    //   ⇒ 多张菜挂同一张卡时「共 N 道」少算；卡名与某未匹配菜名碰巧同名时两个数一起错。
    //   服务端**本来就返回** `dish_key`，是前端 discard 掉了 ⇒ 零云端改动的纯前端修复。
    const sumFen = (arr) => (arr || []).reduce((s, x) => s + (Number(x.amountFen) || 0), 0);
    let rankedFen = sumFen(dineIn);
    const dishKeys = new Set();
    dineIn.forEach((x) => dishKeys.add(x.dishKey));
    (takeaway || []).forEach((b) => {
      rankedFen += sumFen(b.ranked);
      (b.ranked || []).forEach((x) => dishKeys.add(x.dishKey));
    });
    const unmatchedFen = unmatchedSorted.reduce((s, x) => s + (Number(x.amountFen) || 0), 0);
    unmatched.forEach((x) => dishKeys.add(x.dishKey));
    const coverageCount = dishKeys.size;
    // ⚠️ 保留原公式语义（共 = 两侧并集；已算 = 共 − 未匹配数），**只统一命名空间**。
    //   跨平台「同一道菜在堂食已匹配、在外卖未匹配」会被记为「未算全」—— 改动前即如此，本轮不改（已登记）。
    const unmatchedKeys = new Set(unmatched.map((x) => x.dishKey));
    const coverageMatched = coverageCount - Array.from(unmatchedKeys).filter((k) => dishKeys.has(k)).length;
    const allFen = rankedFen + unmatchedFen;
    const coveragePct = allFen > 0 ? Math.round((rankedFen * 100) / allFen) : 0;
    const coverageText = String(TERMS.card.reviewCoverage)
      .replace('{n}', String(coverageCount))
      .replace('{m}', String(coverageMatched))
      .replace('{p}', String(coveragePct));

    // ===== R272：覆盖率 C 档 + 自助餐人均食材成本（来自 getDishReview 服务端计算）=====
    //   🔴 不动上面 A 档 coverageText（守卫 12-③/12-⑤ 钉死）：A 档分母含零售+自助会稀释，
    //      故另立 C 档（分母剔零售、自助计分子）作主口径；自助餐单列「人均食材成本」块。
    const covC = d.coverageC || {};
    const bf = d.buffet || {};
    const buffetMeals = bf.meals || 0;
    const coverageC_pct = covC.pct || 0;
    const coverageCText = String(TERMS.card.reviewCoverageC)
      .replace('{p}', String(coverageC_pct))
      .replace('{made}', fmtYuan(covC.matchedMadeRevenueFen || 0))
      .replace('{total}', fmtYuan((covC.madeRevenueFen || 0) + (covC.buffetRevenueFen || 0)))
      .replace('{retail}', fmtYuan(covC.retailRevenueFen || 0));
    const buffet_revenueText = fmtYuan(bf.revenueFen || 0);
    const buffet_perCapitaPriceText = fmtYuan(bf.perCapitaPriceFen || 0);
    const buffet_perCapitaCostText = fmtYuan(bf.perCapitaCostFen || 0);
    const buffet_grossMarginText = (bf.grossMarginPct != null) ? (String(bf.grossMarginPct) + '%') : '';
    const buffet_hasCostInput = !!bf.hasCostInput;
    // ===== R738：已录的「自助线食材消耗总额」回显 =====
    //   值来自 getDishReview 出参 `buffet.foodCostTotalFen`（分），录入时间 `foodCostUpdatedAt`（ms）。
    //   ⚠️ 该键是**店铺级单值**、不按月存 ⇒ 若录入月份 ≠ 本页统计月份，必须提醒老板更新，
    //      否则会拿上个月的消耗去除本月的份数（数字看着合理、实际是错的）。
    const buffetCostFen = Number(bf.foodCostTotalFen) > 0 ? Number(bf.foodCostTotalFen) : 0;
    const buffetCostYuan = buffetCostFen > 0 ? fenYuan(buffetCostFen).toFixed(2) : '';
    const _recAt = Number(bf.foodCostUpdatedAt) || 0;
    const buffetCostRecordedText = (buffetCostFen > 0 && _recAt > 0)
      ? TERMS.card.reviewBuffetCostRecorded(fmtYuan(buffetCostFen), _ymdOf(_recAt)) : '';
    const buffetCostStale = !!(buffetCostFen > 0 && _recAt > 0 && _ymOf(_recAt) !== String(this.data.month || ''));
    // R272b：行业基准带（来自 getDishReview 服务端 benchmark）
    const bm = bf.benchmark || {};
    const buffet_benchLowText = fmtYuan(bm.costLowFen || 0);
    const buffet_benchMidText = fmtYuan(bm.costMidFen || 0);
    const buffet_benchHighText = fmtYuan(bm.costHighFen || 0);
    const buffet_rateLowPct = bm.rateLowPct || 0;
    const buffet_rateMidPct = bm.rateMidPct || 0;
    const buffet_rateHighPct = bm.rateHighPct || 0;
    // 🔴 R298：只认云端回的**机器码**（'' | high | low | ok）—— 不再用中文字面量比较。
    //   旧写法 `bm.actualFlag === '偏高'`：云端一改文案，警示色会**静默丢失**（老板看不到告警）。
    //   文案走术语单源 `TERMS.card.buffetFlag`；色号在页面层（同一张码表，两处只共享"码"这个契约）。
    const buffet_flagCode = bm.actualFlagCode || '';
    const buffet_flagText = TERMS.card.buffetFlag[buffet_flagCode] || '';
    const buffet_actualRateText = (bm.actualRatePct != null)
      ? (bm.actualRatePct + '%' + (buffet_flagText ? '（' + buffet_flagText + '）' : '')) : '';
    const BUFFET_FLAG_CLS = { high: 'warn', low: 'note' };
    const buffet_flagClass = BUFFET_FLAG_CLS[buffet_flagCode] || '';

    // A8：免费档「共 N 道已建卡，本榜只显示前 10 道」—— 让老板自己看出还差多少没看到
    //   （N ≤ 10 时不显示：数字一样，说了等于重复，只会显得啰嗦）
    const freeMoreText = (isFree && (d.free_ranked_total || 0) > 10)
      ? String(TERMS.card.reviewFreeMore).replace('{n}', String(d.free_ranked_total))
      : '';

    this.setData({
      loading: false,
      locked: false,
      // A8：'free' = 只给销量榜 + 覆盖率 + 未匹配；'full' = 完整毛利排行
      tier: isFree ? 'free' : 'full',
      freeRankedTotal: (d && d.free_ranked_total) || 0,
      freeMoreText,
      rangeText,
      dineIn,
      quadrant,
      takeaway,
      unmatched,
      // 🔴 R913q：重名菜品（云端 dup_names）—— 页面必须报，否则销量静默算错
      dupNames: (d && d.dup_names) || [],
      zeroQty: (d && d.zero_qty) || [],
      totals,
      shortCardGap,
      shortCardText,
      // R264：覆盖率
      coverageCount,
      coverageMatched,
      coveragePct,
      coverageText,
      // R272：覆盖率 C 档 + 自助餐人均食材成本
      coverageC_pct,
      coverageCText,
      // 🔴 R297-⑥（审计 M3-B3）：本页 wxml 的自助餐一族键名**一律 `buffet_xxx`**，只有这一个原先是驼峰
      //   （`buffetMeals`）⇒ `index.wxml:50` 的 `wx:if="{{buffet_meals > 0}}"` 拿到的是 `undefined`
      //   ⇒ 恒 false ⇒「人均食材成本 + 行业基准带 + 实际成本率」**整块永不渲染**（R272 专门做的能力，静默空转）。
      //   ⚠️ R272 那轮把 `t.reviewBuffet*` 文案补齐了、却没对上**数据键** ⇒ 症状从"文字空白"变成"整块不见"，更难被发现。
      buffet_meals: buffetMeals,
      buffet_revenueText,
      buffet_perCapitaPriceText,
      buffet_perCapitaCostText,
      buffet_grossMarginText,
      buffet_hasCostInput,
      // R272b：行业基准带
      buffet_benchLowText,
      buffet_benchMidText,
      buffet_benchHighText,
      buffet_rateLowPct,
      buffet_rateMidPct,
      buffet_rateHighPct,
      buffet_actualRateText,
      buffet_flagClass,
      // R738：自助线食材消耗就地录入（回显值 + 录入日期 + 跨月提醒）
      buffetCostYuan,
      buffetCostRecordedText,
      buffetCostStale,
      // R255：卡列表 + 已关联列表（picker 与解除入口的数据源）
      cardOptions,
      cardCodes,
      mappings,
      // R804：每次重算都复位折叠态（避免上次展开让首屏又变长）
      empty: dineIn.length === 0 && unmatched.length === 0 && !takeaway,
      // R260：批量模式开着时，刷新后重新算建议（已挂上的菜会消失，剩下的重算）
      batchCount: this.data.batchMode ? this.countBatchSel(unmatched) : 0,
    });
    this.markRows();
    // R252：账单列表**单独一次调用**（读侧独立函数；失败不影响复盘主区渲染）
    await this.loadBills();
  },

  // ===== R299：数据截断（可见降级）==========
  //   为什么单立一个方法：复盘 / 成本卡 / 账单是**三次独立读取**，任一处被服务端标记
  //   `truncated` 都意味着"屏幕上看到的可能不全" ⇒ 只要有一处，就显示提示。
  //   用 `_trunc` 而不是三处各写一次 `setData({truncated})` —— 否则后一次读取会把前一次的
  //   标记**覆盖掉**（三处互相冲掉 = 提示时有时无，比不提示更难查）。
  _setTrunc(source, truncated) {
    this._trunc = this._trunc || {};
    this._trunc[source] = !!truncated;
    const any = Object.keys(this._trunc).some((k) => this._trunc[k]);
    if (any !== this.data.truncated) this.setData({ truncated: any });
  },

  // 🔴 R888c：占比估算参考榜已下线。原因：算法用「M1 外卖订单数 × 占比」当份数，
  //   隐含"一单只点一道菜"，外卖一单多菜 ⇒ 系统性低估；且 M3 与 M1 独立，不该读 M1 账本。
  //   实测销量改走粘贴导入（R885），空态只保留「导入销量表」引导。

  // ===== R255：成本卡列表（供「关联」picker 用）=====
  //   复用既有 `getCostCard({})`（出参 list[] = 该店各卡的最新版本），**不新增读接口**。
  //   🔴 失败不阻断：卡列表拉不到 ⇒ 只影响「关联」入口（数组置空 ⇒ picker 不渲染），
  //      复盘主区照常渲染 —— 附加载荷不该拖垮主功能（与 loadBills 同一条纪律）。
  async loadCards() {
    try {
      const res = await api.call('getCostCard', {});
      const list = (res && res.list) || [];
      const byCode = new Map();
      for (const c of list) {
        const cc = c.card_code;
        if (!cc) continue;
        const cur = byCode.get(cc);
        if (!cur || (Number(c.version) || 0) > (Number(cur.version) || 0)) byCode.set(cc, c);
      }
      const codes = Array.from(byCode.keys());
      const nameByCode = {};
      const cardOptions = codes.map((cc) => {
        const nm = byCode.get(cc).name || cc;
        nameByCode[cc] = nm;
        return nm;
      });
      // 🔴 R299：把 `truncated` **带出去**（由调用方统一汇总显示，见 _setTrunc）。
      //   卡少了 ⇒ picker 选项少 ⇒ 用户明明有卡却挂不上，且零提示（静默少卡）。
      // R888c：占比估算的 splitCards 派生已下线，loadCards 只供「关联」picker 用。
      return { cardCodes: codes, cardOptions, nameByCode, truncated: dh.isTruncated(res) };
    } catch (e) {
      return { cardCodes: [], cardOptions: [], nameByCode: {}, truncated: false };
    }
  },

  // ===== R255：把未匹配菜名**关联**到成本卡 =====
  //   🔴 键口径（与读侧 lookupCardCode 对齐，错位 = 挂了也读不到、静默失效）：
  //     · `dish_key` = **原始菜名**（不归一 —— 读侧按原样查）；
  //     · `platform` **不传**（空 ⇒ 跨所有平台生效，读侧有 mapIndex.get('|' + k) 兜底）。

  // ===================== R260：批量关联（规范 v1.9）=====================
  // 现状痛点（实测）：R255 的入口是「一道菜一次 picker + 选完 `await this.load()` 重算整页」
  //   ⇒ 51 道外卖菜 = 51 次全页往返。批量把往返压成 ⌈N/BATCH_CHUNK⌉ 次。
  // 🔴 三条不可动摇（规范 v1.9 D29/D30/D32）：
  //   ① 行的选择**只记在本机**（选择路径内**不得**调 saveDishMapping）；
  //   ② 建议**只预选**，绝不自动提交（归一化匹配必然会误判，如"来点辣椒?吗"这类口味询问 SKU）；
  //   ③ 提交载荷只来自**用户确认后的选择集**（selCode），不回读建议函数的返回值。

  // 给未匹配行算「建议卡」（只预选；`how` 用于在界面上标「建议」二字）
  applyBatchSuggestions(rows) {
    const names = this.data.cardOptions || [];
    const codes = this.data.cardCodes || [];
    return (rows || []).map((x) => {
      const s = suggestCardIndex(x.name, names);
      const sel = s.index >= 0 && codes[s.index] ? codes[s.index] : '';
      return Object.assign({}, x, {
        pickIdx: s.index >= 0 ? s.index : 0,
        selCode: sel,
        selLabel: sel ? names[s.index] : '',
        suggestHow: sel ? s.how : '',
      });
    });
  },

  countBatchSel(rows) {
    return (rows || []).filter((x) => x.selCode).length;
  },


  // 行内选择：**只改本地**（不调云函数、不重载整页）

  // 行内清掉本地选择（保留本行在未匹配清单里，稍后再选）

  // 一次提交（分块 ≤ BATCH_CHUNK；上限的硬约束在云端 MAX_BATCH，守卫钉住两者关系）

  // ===== R255：**解除**已关联（card_code 传空串即解除）=====
  async onUnlinkMap(e) {
    if (this.data.mappingBusy) return;
    const rowIdx = Number(e.currentTarget.dataset.idx);
    const m = this.data.mappings[rowIdx];
    if (!m) return;
    this.setData({ mappingBusy: true });
    try {
      await api.call('saveDishMapping', { dish_key: m.dishKey, card_code: '' });
      wx.showToast({ title: TERMS.card.reviewMapUnlinkOk, icon: 'none' });
      await this.load();
    } catch (err) {
      api.toastError(err);
    } finally {
      this.setData({ mappingBusy: false });
    }
  },

  // ===== R738：自助线食材消耗总额（就地录入 · 元 → 分）=====
  //   为什么在这页填：老板看到的是「人均食材成本 待填写」，入口就应该在这一行旁边 ——
  //   跳去「设置」页那条路此前是**死指路**（设置页没有这个输入框，全仓零写入入口）。
  //   后端：saveShopSetting 的 `buffet_food_cost_total` 只收**非负整数（分）**，null = 清空（删行）。


  // ===== R252：已导入账单（查看 + 清除）=====
  //   为什么单独一次调用：`getSalesBills` 与 `getDishReview` 是两个读侧函数
  //   （一个列"导过什么"、一个算"毛利多少"）。分开 ⇒ 账单区失败不拖垮复盘主区。
  async loadBills() {
    try {
      const res = await api.call('getSalesBills', {});
      const names = TERMS.card.reviewPlatformNames;
      const bills = (res.list || []).map((x) => ({
        bill_id: x.bill_id,
        kind: x.kind,
        kindText: x.kind === 'bill' ? TERMS.card.reviewBillsBill : TERMS.card.reviewBillsDish,
        platform: x.platform,
        platformText: names[x.platform] || x.platform,
        bizDate: x.biz_date,
        rowCount: x.row_count,
        qtyText: String(x.qty),
        amountText: fmtYuan(x.amount_fen),
        cleared: !!x.cleared,
      }));
      this.setData({ bills, billsSummary: res.summary || null });
      // 🔴 R299（缺陷 D2）：账单列表是所有已导入账单的"账"，少行 = 用户以为没导过 ⇒ 同样必须可见降级。
      //   ⚠️ `getSalesBills` 的 `truncated` 判据与其它函数**不同源**（它用 `>= LIST_LIMIT`，
      //      见 `cloudfunctions/getSalesBills/index.js:41-44` 注释），但出参字段名相同 ⇒ 谓词通用。
      this._setTrunc('bills', dh.isTruncated(res));
    } catch (e) {
      // 账单区是"附加信息"：失败就留空，不 toast（复盘主区已渲染，不该被它打断）
      this.setData({ bills: [], billsSummary: null });
      this._setTrunc('bills', false);
    }
  },

  // 清除单条（二次确认 → clearSalesBills({targets}) → 刷新账单区 + 复盘主区）
  onClearBill(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const b = this.data.bills[idx];
    if (!b) return;
    wx.showModal({
      title: TERMS.card.reviewBillsClear,
      content: TERMS.card.reviewBillsClearConfirm,
      confirmColor: '#e74c3c',
      success: (r) => {
        if (!r.confirm) return;
        this.doClear([{ platform: b.platform, biz_date: b.bizDate, kind: b.kind }], false);
      },
    });
  },

  /**
   * 🔴 R707：就地导入销量表。
   *
   * 为什么把入口放在本页而不是 M3 的一张卡上：
   *   本页是本仓**唯一**吃「菜品级销量」的分析页（`getDishReview` 的输入就是
   *   `external_sales_daily`，与 `getSalesBills` 同源集合）。老板点进排行榜的
   *   唯一目的就是看排行 —— 而排行没数据时，他需要的是「现在就能导」，
   *   不是「退出、回 M3、找到导入卡、导完、再退出来、再点回来」。
   *
   * ⚠️ 复用外卖页那个 import tab（不复制一套导入 UI）：
   *   导入逻辑含形态判定 / 平台选择 / 重复检测 / 结果条，抽一套等于两份真相源；
   *   而 `importSalesBill` 云函数本就是同一个。此处只负责**把人送到那里**。
   * ⚠️ 返回后本页 `onShow` 会重跑 `loadBills`，导完直接能看到新数据，不用刷新。
   */
  // 🔴 R913i（李老师 2026-12-12）：导入**就在这页做**，不再跳外卖页。
  //   旧做法 `goImport()` 跳外卖页的导入 tab —— 那页顶上还挂着
  //   「外卖每单赚多少」tab + 一堆平台说明，老板只想导一张堂食销量表却掉进外卖配置页。
  //   现在两条通道（粘贴 / 选文件）都复用同一份 pasteParser + importSalesBill（与外卖页同源）。
  onPasteInput(e) {
    this.setData({ importPasteText: (e && e.detail && e.detail.value) || '', importErrText: '' });
  },
  async onMenuImport() {
    if (this.data.importBusy || this.data.pvBusy) return;
    const text = (this.data.importPasteText || '').trim();
    if (!text) { this.setData({ importErrText: '请先粘贴表格内容' }); return; }
    const matrix = parsePastedText(text);
    const hdr = matrix.findIndex((r) => detectColumnsByHeader(r).name >= 0 && detectColumnsByHeader(r).qty >= 0);
    const hint = hdr >= 0 ? detectColumnsByHeader(matrix[hdr]) : { date: 0, name: 1, qty: 2, amount: 3 };
    const schema = {
      dateIdx: hint.date >= 0 ? hint.date : 0,
      nameIdx: hint.name >= 0 ? hint.name : 1,
      qtyIdx: hint.qty >= 0 ? hint.qty : 2,
      amountIdx: hint.amount >= 0 ? hint.amount : 3,
    };
    const checked = validateRows(matrix, schema);
    if (!checked.valid.length) {
      this.setData({ importErrText: TERMS.card.menuImportFail, importPasteMatrix: null });
      return;
    }
    // 归一成云端要的 4 列 + 表头（与外卖页 onParsePaste 同口径，platform='pos' 堂食）
    const rows = [['日期', '商品名称', '销量', '销售额']].concat(
      checked.valid.map((r) => [r.date || '', r.name, String(r.qty), String(r.amountFen / 100)]));
    this._pendingRows = rows;                       // 确认落库时复用，不重解析
    this._pendingMatrix = { rows };
    this._pendingFileID = null;                    // 🔴 R915b：粘贴通道开工 ⇒ 清掉文件通道的暂存，防串通道
    await this._runPreview({ action: 'paste_import', matrix: { rows }, platform: 'pos' }, checked);
  },

  // 🔴 R915：第一段 —— 只预览，不落库（`confirm:false`）。
  //   云端 R883 起就支持 confirm=false 返预览（existing / cardCheck / preview），前端此前没接。
  //   为什么要两段：老板"以为自己补一道菜、实际把整天替换了"这类事故，只要落库前把
  //   「几行 / 几天 / 几行没卡 / 会覆盖多少」摆出来就能挡住，代价只是多看一眼。
  async _runPreview(callData, localChecked) {
    this.setData({ pvBusy: true, pvErrText: '', pv: null, importErrText: '' });
    try {
      const res = await api.call('importSalesBill', Object.assign({ confirm: false }, callData));
      if (this._alive === false) return;
      const p = (res && res.preview) || null;
      // 表认不出（diagnosis）/ 没有 preview ⇒ 退回原报错语义，别假装预览成功
      if (!res || res.diagnosis || !p) {
        this.setData({ pvBusy: false, pv: null, pvErrText: TERMS.card.menuPvFailed,
          importErrText: TERMS.card.menuImportFail });
        return;
      }
      const rowsN = Number(p.totals && p.totals.rows) || (p.rows || []).length
        || (localChecked && localChecked.valid.length) || 0;
      const from = p.periodFrom || p.bizDate || '';
      const to = p.periodTo || p.bizDate || '';
      // 天数：优先用云端 granularity 口径；拿不到就按 localChecked.stats.days（粘贴通道本地就有）
      let days = Number(p.granularity && p.granularity.days) || 0;
      if (!days && localChecked && localChecked.stats) days = Number(localChecked.stats.days) || 0;
      if (!days && from && to && from === to) days = 1;
      const cc = res.cardCheck || {};
      const total = Number(cc.total) || 0;
      const matched = Number(cc.matched) || 0;
      const missing = Array.isArray(cc.missing) ? cc.missing : [];
      const ex = res.existing || null;
      const missingN = Math.max(0, total - matched);

      // 🔴 文案在这里拼好再进 data（wxml 不做字符串替换，`{n}` 不会被填）。
      const fill = (tpl, map) => String(tpl || '').replace(/\{(\w+)\}/g,
        (m, k) => (map[k] == null ? '' : String(map[k])));
      const scaleText = fill(TERMS.card.menuPvRows, { n: rowsN })
        + (days > 1 ? fill(TERMS.card.menuPvDays, { d: days })
          : days === 1 ? fill(TERMS.card.menuPvOneDay, { d: days }) : '');
      const matchText = fill(TERMS.card.menuPvMatched, { ok: matched })
        + (missingN > 0 ? fill(TERMS.card.menuPvMissing, { bad: missingN }) : '');
      const namesText = missing.length
        ? fill(TERMS.card.menuPvMissingList, { names: missing.slice(0, 5).join('、') })
          + (missing.length > 5 ? fill(TERMS.card.menuPvMissingMore, { n: missing.length - 5 }) : '')
        : '';
      const coverText = (ex && Number(ex.rows) > 0)
        ? fill(TERMS.card.menuPvCover, { n: Number(ex.rows) })
        : TERMS.card.menuPvCoverNone;
      const goText = fill(TERMS.card.menuPvGo, { n: rowsN });

      this.setData({
        pvBusy: false,
        pv: {
          rows: rowsN,
          days: days,
          from: from,
          to: to,
          matched: matched,
          total: total,
          missingN: missingN,
          missing: missing.slice(0, 5),
          scaleText: scaleText,
          matchText: matchText,
          namesText: namesText,
          coverText: coverText,
          goText: goText,
          isCover: !!(ex && Number(ex.rows) > 0),
          missingWarn: missingN > 0 ? TERMS.card.menuPvMissingWarn : '',
        },
      });
    } catch (err) {
      if (this._alive === false) return;
      // 预览失败不该把老板卡死：允许他直接导（老路还在），只是少了这一眼
      this.setData({ pvBusy: false, pv: null,
        pvErrText: (err && err.msg) || TERMS.card.menuPvFailed });
    }
  },

  // 放弃预览（「再看看 / 改一改」）
  onMenuPvBack() {
    // 🔴 R915b：两条通道的暂存一起清 —— 不清的话，下次"粘贴导入"会顶着上一张表的 fileID 走文件通道
    this._pendingFileID = null;
    this.setData({ pv: null, pvErrText: '' });
  },

  // 🔴 R915 第二段 —— 老板看过预览、点「确认导入」才真正落库（`confirm:true`）。
  //   ⚠️ 覆盖二次确认（R913r 的弹窗）**保留不动**：预览卡是"先看",弹窗是"最后一道闸"。
  //     两道都留不是重复 —— 预览卡说的是"你想导的这张表长什么样"，
  //     弹窗说的是"点下去的那一刻，库里这些行会消失"。后者不可逆，必须单独点头。
  //   🔴 R915b：预览卡只有**一颗**确认按钮（老板眼里不该出现"两条通道两个按钮"），
  //     所以它必须自己按通道分发：有 `_pendingFileID` ⇒ 走选文件通道，否则走粘贴通道。
  //     （漏了分发就会出现：选文件 → 点确认 → 报"导入失败"，因为粘贴通道的 rows 是空的。）
  async onMenuConfirm() {
    if (this.data.importBusy) return;
    if (this._pendingFileID) return this.onMenuConfirmFile();
    const rows = this._pendingRows;
    const matrix = this._pendingMatrix;
    if (!rows) { this.setData({ importErrText: TERMS.card.menuImportFail }); return; }

    // R913r：覆盖前再问一次（口径同旧逻辑，按「导入日期 ∩ 库里已有 pos 账单」）
    const importDates = [];
    rows.slice(1).forEach((r) => { const d = String(r[0] || ''); if (d && importDates.indexOf(d) < 0) importDates.push(d); });
    const clash = (this.data.bills || []).filter((b) => String(b.platform || 'pos') === 'pos'
      && importDates.indexOf(String(b.biz_date || '')) >= 0);
    if (clash.length) {
      const totalRows = clash.reduce((t, b) => t + (Number(b.row_count) || 0), 0);
      const dList = clash.map((b) => String(b.biz_date)).slice(0, 3).join('、');
      const goOn = await new Promise((res2) => wx.showModal({
        title: TERMS.card.menuCoverTitle,
        content: TERMS.card.menuCoverBody
          .replace('{d}', dList + (clash.length > 3 ? ' 等' : ''))
          .replace('{n}', String(totalRows))
          .replace('{m}', String(rows.length - 1)),
        confirmText: TERMS.card.menuCoverOk,
        cancelText: TERMS.card.menuCoverCancel,
        success: (r2) => res2(!!r2.confirm), fail: () => res2(false),
      }));
      if (!goOn) return;
    }

    this.setData({ importBusy: true, importErrText: '' });
    wx.showLoading({ title: TERMS.ui.loading, mask: true });
    try {
      const res = await api.call('importSalesBill', {
        action: 'paste_import', matrix: matrix, platform: 'pos', confirm: true,
      });
      wx.hideLoading();
      // 🔴 AUDIT-G1：云端「表认不出/缺列」走 ok 通道回 {diagnosis}（不抛错！api.js 只 throw code≠SUCCESS）。
      //   不判就当成成功 ⇒ 误报"已导入 N 行"+清空输入，实际一行没进 ⇒ 老板以为系统坏了。
      if (!res || res.diagnosis || typeof res.written !== 'number') {
        this.setData({ importBusy: false, importErrText: TERMS.card.menuImportFail });
        return;   // 保留输入，让老板改表重试
      }
      this.setData({
        importBusy: false, importPasteText: '', importPasteMatrix: null,
        importRows: res.written, pv: null, pvErrText: '',
        importDoneText: String(TERMS.card.menuImportDone).replace('{n}', String(res.written)),
        importFileID: '',
      });
      this._pendingRows = null; this._pendingMatrix = null;
      // 导完就地刷新：load() 会重算四象限 + 账单清单（看清有没有未匹配）
      await this.load();
    } catch (err) {
      wx.hideLoading();
      this.setData({ importBusy: false, importErrText: (err && err.msg) || TERMS.card.menuImportFail });
    }
  },
  // 兜底：从微信聊天/文件传输助手里选一张表（文件通道同外卖页，上传后直接 confirm 落库）
  async onMenuChooseFile() {
    if (this.data.importBusy) return;
    let file;
    try {
      const res = await wx.chooseMessageFile({ count: 1, type: 'file', extension: ['xlsx', 'csv', 'xls'] });
      file = res.tempFiles && res.tempFiles[0];
    } catch (e) {
      return;   // 用户取消 ≠ 业务失败（R712 同宗：不弹"系统异常"）
    }
    if (!file) return;
    // 🔴 R913x：大文件预检 —— 上传卡死是本次真机报障的主因之一，超限直接引导粘贴
    const sizeMb = (Number(file.size) || 0) / 1024 / 1024;
    if (sizeMb > 10) {
      wx.showModal({ title: TERMS.card.menuFileTooBigTitle, content: TERMS.card.menuFileTooBigBody,
        showCancel: false, confirmText: TERMS.buttons.gotIt });
      return;
    }
    this.setData({ importBusy: true, importErrText: '' });
    wx.showLoading({ title: TERMS.ui.loading, mask: true });
    try {
      const sid = String((getApp().globalData && getApp().globalData.shop_id) || 'NOSHOP');
      // 🔴 R913x：文件名清洗 —— 聊天里发来的文件名常含空格/括号/逗号，直接拼进 cloudPath 会让上传失败或卡住
      const safeName = String(file.name || 'bill.xlsx').replace(/[^\w\u4e00-\u9fa5.\-]/g, '_').slice(-80);
      const cloudPath = 'sales_bills/' + sid + '/' + Date.now() + '_' + safeName;
      // 🔴 R913x：上传加 30s 超时 —— 原来无超时，网络不好时永久转圈（用户只能退出，退出就撞上面的系统异常）
      const up = await Promise.race([
        wx.cloud.uploadFile({ cloudPath, filePath: file.path }),
        new Promise((_, rej) => setTimeout(() => rej({ msg: TERMS.card.menuUploadTimeout }), 30000)),
      ]);
      if (this._alive === false) return;                 // 页面已卸载 ⇒ 不许再 setData
      // 🔴 R915：选文件通道也走预览 —— 上传后先 `confirm=false` 拿预览，不直接落库。
      //   两条通道口径必须一致（用户不该因为"选了文件"就少看一眼）。
      //   文件已上传（有 fileID），确认时直接复用它，**不重复上传**。
      this._pendingFileID = up.fileID;
      wx.hideLoading();
      this.setData({ importBusy: false });
      await this._runPreview({ fileID: up.fileID, platform: 'pos' }, null);
      return;
    } catch (err) {
      wx.hideLoading();
      this.setData({ importBusy: false, importErrText: (err && err.msg) || TERMS.card.menuImportFail });
    }
  },
  // 🔴 R915：选文件通道的「确认导入」（复用已上传的 fileID，不重复上传）
  async onMenuConfirmFile() {
    if (this.data.importBusy) return;
    const fileID = this._pendingFileID;
    if (!fileID) { this.setData({ importErrText: TERMS.card.menuImportFail }); return; }
    this.setData({ importBusy: true, importErrText: '' });
    wx.showLoading({ title: TERMS.ui.loading, mask: true });
    try {
      const res = await api.call('importSalesBill', { fileID: fileID, platform: 'pos', confirm: true });
      if (this._alive === false) return;
      wx.hideLoading();
      // 🔴 AUDIT-G1（同粘贴通道）：diagnosis / 无 written ⇒ 一行没进，绝不报成功
      if (!res || res.diagnosis || typeof res.written !== 'number') {
        this.setData({ importBusy: false, importErrText: TERMS.card.menuImportFail });
        return;
      }
      this.setData({
        importBusy: false, importFileID: '', pv: null, pvErrText: '',
        importDoneText: String(TERMS.card.menuImportDone).replace('{n}', String(res.written)),
      });
      this._pendingFileID = null;
      await this.load();
    } catch (err) {
      wx.hideLoading();
      this.setData({ importBusy: false, importErrText: (err && err.msg) || TERMS.card.menuImportFail });
    }
  },
  // 二次导入（已导过时底部那颗「补导销量表」）：就地展开同一块导入区，不跳外卖页。
  toggleMenuImport() { this.setData({ menuImportOpen: !this.data.menuImportOpen }); },
  // ⚠️ 兼容旧深链/守卫：goImport 不再跳走，改为就地展开（R913i）
  goImport() { this.setData({ menuImportOpen: true }); },

  // 全部清除（二次确认 → clearSalesBills({all,confirm_all}) ）
  onClearAllBills() {
    if (!this.data.bills.length) {
      wx.showToast({ title: TERMS.card.reviewBillsClearedNone, icon: 'none' });
      return;
    }
    wx.showModal({
      title: TERMS.card.reviewBillsClearAll,
      content: TERMS.card.reviewBillsClearAllConfirm,
      confirmColor: '#e74c3c',
      success: (r) => {
        if (!r.confirm) return;
        this.doClear([], true);
      },
    });
  },

  // 🔴 R913t：撤销上一次清除（30 分钟窗口）。只翻回软删标记，不碰新导入的数据。
  async onUndoClear() {
    if (this.data.undoing) return;
    this.setData({ undoing: true });
    try {
      const sid = (getApp().globalData && getApp().globalData.shop_id) || '';
      const r = await api.call('clearSalesBills', { shop_id: sid, action: 'undo' });
      const n = (r && r.restored_rows) || 0;
      this.setData({ undoClearRows: 0 });
      wx.showToast({ title: n > 0 ? TERMS.card.reviewUndoOk.replace('{n}', String(n)) : TERMS.card.reviewUndoNone, icon: 'none' });
      await this.loadBills();
      await this.load();
    } catch (e) {
      api.toastError(e);
    } finally {
      this.setData({ undoing: false });
    }
  },

  async doClear(targets, all) {
    if (this.data.clearing) return;         // 防连点（同一动作并发 = 幂等键之外的第二道闸）
    this.setData({ clearing: true });
    try {
      const req = { shop_id: (getApp().globalData && getApp().globalData.shop_id) || '' };
      if (all) { req.all = true; req.confirm_all = true; } else { req.targets = targets; }
      const cr = await api.call('clearSalesBills', req);
      // 🔴 R913t：清除成功后给 30 分钟撤销窗口（方案 A：只做「清错了能恢复」）
      const clearedN = (cr && cr.cleared_rows) || 0;
      if (clearedN > 0) this.setData({ undoClearRows: clearedN });
      wx.showToast({ title: TERMS.card.reviewBillsClearedToast, icon: 'success' });
      // 清除后**两个区都要刷**：账单区（行消失/标已清除）+ 复盘主区（数字自然不含被清的行）
      await this.loadBills();
      await this.load();
    } catch (e) {
      api.toastError(e);
    } finally {
      this.setData({ clearing: false });
    }
  },

  // 阈值变化 → 重标红（仅提示，不影响任何计算口径）
  // ===== R281 O2：首屏重构 —— 折叠区开关 =====
  // R804：该动哪道菜 —— 折叠其余建议
  // R887c：纯口径说明折叠开关（默认收起，只折层级不删文案）
  toggleNote() { this.setData({ noteOpen: !this.data.noteOpen }); },
  toggleData() { this.setData({ dataOpen: !this.data.dataOpen }); },
  // R874：全量速查表 / R877：外卖榜默认收起（只切展示，不切算法、不切数据源）
  toggleQuadTable() { this.setData({ quadTableOpen: !this.data.quadTableOpen }); },
  // 🔴 R913o（李老师：总贡献额 / 每份毛利 / 毛利率 三个排名）：点表头任一列 ⇒ 该类目内按该维度排。
  //   类目分段保留 —— 跨类目比毛利额没意义（一份牛肉和一杯可乐不可比）。
  onSortTable(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    if (!key) return;
    const cur = this.data.rankSort || 'gross';
    const nextDir = (cur === key) ? ((this.data.rankDir || 'desc') === 'desc' ? 'asc' : 'desc') : 'desc';
    this.setData({ rankSort: key, rankDir: nextDir });
    this.applyTableSort();
  },
  applyTableSort() {
    const q = this.data.quadrant;
    if (!q || !q.allRows || !q.allRows.length) return;
    const key = this.data.rankSort || 'gross';
    const dir = (this.data.rankDir || 'desc') === 'asc' ? 1 : -1;
    const val = (r) => {
      if (key === 'margin') return r.marginPct == null ? -1 : Number(r.marginPct);
      if (key === 'cm') return Number(r.cmFen) || 0;
      return Number(r.grossFen) || 0;
    };
    const byCat = {}; const catOrder = [];
    q.allRows.forEach((r) => { const c = r.cat || ''; if (!byCat[c]) { byCat[c] = []; catOrder.push(c); } byCat[c].push(r); });
    const out = []; let lastCat = null;
    catOrder.forEach((c) => {
      byCat[c].slice().sort((a, b) => { const va = val(a); const vb = val(b); return va === vb ? 0 : (va > vb ? dir : -dir); })
        .forEach((r) => { out.push(Object.assign({}, r, { idx: out.length, catFirst: c !== lastCat })); lastCat = c; });
    });
    this.setData({ 'quadrant.allRows': out });
  },
  // R877：导出四象限 Excel（付费 scope，与 m3_cards 同一付费墙）。
  // 🔴 R883：改成「3 张表」，对应李老师要的「按象限分组、能打印开会」：
  //   表1 四象限分析 —— 抬头 + 四个区块（每区列该象限的菜/份数/每份毛利/动作）+ 本月结论 + 会后行动清单
  //   表2 数据明细 —— 一菜一行平铺（排序检索、财务二次加工用）
  //   表3 未挂成本卡 —— 找不到成本卡的菜单列（不静默消失，告诉他去建卡）
  async onExportQuadrant() {
    if (this.data.exporting) return;
    const q = this.data.quadrant || {};
    const rows = q.allRows || [];
    if (!rows.length) { wx.showToast({ title: '还没有可导出的四象限数据', icon: 'none' }); return; }
    this.setData({ exporting: true });
    wx.showLoading({ title: TERMS.card.quadExporting, mask: true });
    try {
      const month = this.data.month || ui.nowMonth();
      const shopName = (getApp().globalData && getApp().globalData.shop_name) || '本店';

      // ===== 表1：四象限分析（分区 + 结论 + 行动清单）=====
      // 用 5 列布局：区域 / 菜名 / 份数 / 每份毛利(元) / 建议动作
      const H = ['区域', '菜名', '份数', '每份毛利(元)', '建议动作'];
      const body1 = [];
      // 抬头三行（非标准表头，靠第一行占位保持列对齐）
      body1.push(['菜单分析四象限', '', '', '', '']);
      body1.push([shopName + ' · ' + month, '', '', '', '']);
      body1.push(['口径：仅堂食单品；外卖/团购不纳入，不代表门店整体经营状况', '', '', '', '']);
      body1.push(['', '', '', '', '']);
      // 四个区块（按 cells 顺序：明星/走量/潜力/占位）
      const cellsOrder = ['star', 'traffic', 'potential', 'cut'];
      const cellTitle = {};
      (q.cells || []).forEach((c) => { cellTitle[c.key] = c.title + '（' + c.count + ' 道）— ' + c.hint; });
      cellsOrder.forEach((k) => {
        const list = rows.filter((r) => r.qKey === k);
        // 🔴 R883：空象限也要占一块 —— 开会时老板会问「潜力菜呢？」，
        //   直接消失会让人以为漏了；写成一行「（本象限暂无）」更清楚。
        body1.push(['【' + (cellTitle[k] || k) + '】', '', '', '', '']);
        if (!list.length) {
          body1.push(['', '（本象限暂无菜品）', '', '', '']);
        } else {
          list.forEach((r) => body1.push(['', r.name, r.qty, r.cmText, r.action]));
        }
        body1.push(['', '', '', '', '']);
      });
      // 🔴 R913h（三家一致：不交代盲区的结论是有缺陷的结论）。核对后修正：
      //   ① 菜名对不上成本卡的，**导出早有第 3 张表 s3**（菜名/份数/销售额/状态）⇒ 表1 只放摘要，不重复列。
      //   ② 真缺口是「有成本卡但原料没填价」的菜（noCost）—— 页面上只印了数量，**导出一个字都没有**。
      const unCnt = (this.data.unmatched || []).length;
      const ncCnt = Number((q && q.noCostCount) || 0);
      if (unCnt || ncCnt) {
        body1.push(['数据范围说明（哪些菜没算进来）', '', '', '', '']);
        const parts = [];
        if (unCnt) parts.push(unCnt + ' 道菜名对不上成本卡');
        if (ncCnt) parts.push(ncCnt + ' 道有成本卡但原料未填价');
        body1.push(['', '另有 ' + parts.join('、') + '，均未纳入本次分析 —— 四象限只覆盖已算全成本的菜。', '', '', '']);
        if (unCnt) body1.push(['', '菜名对不上成本卡的那 ' + unCnt + ' 道，明细见第 3 张表。', '', '', '']);
        if (ncCnt) body1.push(['', '原料未填价的那 ' + ncCnt + ' 道，去成本卡把原料单价补齐后重算。', '', '', '']);
        body1.push(['', '', '', '', '']);
      }
      // 本月结论（自动生成三句）
      body1.push(['本月结论', '', '', '', '']);
      const total = q.total || rows.length;
      const cnt = (k) => rows.filter((r) => r.qKey === k).length;
      body1.push(['', '共 ' + total + ' 道菜参与分析；明星 ' + cnt('star') + ' 道、走量 ' + cnt('traffic')
        + ' 道、潜力 ' + cnt('potential') + ' 道、占位 ' + cnt('cut') + ' 道。', '', '', '']);
      const cutRows = rows.filter((r) => r.qKey === 'cut');
      if (cutRows.length) {
        const worst = cutRows.slice().sort((a, b) => (Number(a.cmText) - Number(b.cmText)))[0];
        body1.push(['', '占位菜 ' + cutRows.length + ' 道长期不赚钱，优先处理「' + (worst ? worst.name : '') + '」。', '', '', '']);
      }
      const potRows = rows.filter((r) => r.qKey === 'potential').slice(0, 3);
      if (potRows.length) {
        body1.push(['', '潜力菜（每份赚得多但卖得少）：' + potRows.map((r) => r.name).join('、') + '，建议本周主推。', '', '', '']);
      }
      body1.push(['', '数据口径：每份毛利 = 销售额 ÷ 份数 − 成本卡每份成本；分界线为该组加权平均。', '', '', '']);
      body1.push(['', '', '', '', '']);
      // 会后行动清单
      body1.push(['会后行动清单', '', '', '', '']);
      body1.push(['□完成', '菜名', '动作', '执行人', '完成日期']);
      rows.filter((r) => r.qKey === 'cut').slice(0, 10).forEach((r) => {
        body1.push(['□', r.name, r.action, '', '']);
      });
      rows.filter((r) => r.qKey === 'potential').slice(0, 5).forEach((r) => {
        body1.push(['□', r.name, r.action, '', '']);
      });
      const s1 = { header: H, rows: body1 };

      // ===== 表2：数据明细（一菜一行，10 列平铺）=====
      const s2 = {
        header: ['类目', '菜名', '象限', '份数', '每份毛利(元)', '一句话动作', '调整优先级', '备注', '统计月份', '说明'],
        rows: rows.map((r) => [
          r.cat, r.name, r.qLabel, r.qty, r.cmText, r.action,
          ({ star: '低', traffic: '中', potential: '中', cut: '高' })[r.qKey] || '',
          '', month, '仅堂食；外卖/团购不纳入',
        ]),
      };

      // ===== 表3：未挂成本卡（不静默消失）=====
      // 数据源：页面 data.unmatched（已按营收降序，见 load 里的 unmatchedSorted）
      const unmatched = (this.data.unmatched || []);
      const s3 = unmatched.length ? {
        header: ['菜名', '份数', '销售额(元)', '状态'],
        // 🔴 R913s（豆包：≤300 行不能静默截断）：改成全量给（200 道菜最多 200 行，原来 300 是够的，
        //   但 500 道菜的季节菜单就会静默丢）；真超 2000 才截，且**明写一行说明**。
        rows: unmatched.slice(0, 2000).map((u) => [u.name, u.qty, u.amountText || '', '未建成本卡，未计入四象限'])
          .concat(unmatched.length > 2000 ? [['（仅列前 2000 道，共 ' + unmatched.length + ' 道）', '', '', '']] : []),
      } : null;

      const payload = { scope: 'm3_dishreview', format: 'xlsx', month, sheets: s3 ? [s1, s2, s3] : [s1, s2],
        client_request_id: 'ex4_' + Date.now() };
      const d = await api.call('exportData', payload);
      wx.hideLoading();
      this.setData({ exporting: false });
      exportFile.deliver(d);
    } catch (e) {
      wx.hideLoading();
      this.setData({ exporting: false });
      api.toastError(e);
    }
  },

  // 🔴 R301：切「统计月份」⇒ 按新区间重新取数。用 `<picker mode="date" fields="month">`
  //   （系统选择器、**零新术语/零新数据源**），值是 `YYYY-MM`。
  //   只读页 ⇒ 直接重载，无未保存输入可丢（与 onShow 返回刷新同一条依据）。
  onMonth(e) {
    const m = (e && e.detail && e.detail.value) || '';
    if (!m || m === this.data.month) return;
    this.setData({ month: m });
    this.load();
  },

  // 顶部红色待办条「去挂」⇒ 直接滚到未匹配区（不新增页面、不跳走，免得打断看榜）
  // 🔴 R913l：格内「还有 N 道 ›」⇒ 展开并滚到全量速查表（200 道菜的店靠它逐道查）
  // 🔴 R913n（口径 C）：点期间那行 ⇒ 选「全部已导入」或某个月。
  //   为什么用 actionSheet 不用 picker：picker(mode=date,fields=month) **选不回「全部」**，
  //   而「全部已导入」才是默认口径（老板导的是什么段就看什么段）。
  onPickMonth() {
    const bills = this.data.bills || [];
    const ms = [];
    bills.forEach((b) => {
      const d = String(b.biz_date || '');
      const ym = d.slice(0, 7);
      if (ym && ms.indexOf(ym) < 0) ms.push(ym);
    });
    ms.sort().reverse();                       // 最近的月份在前
    const items = [TERMS.card.reviewMonthAll].concat(ms.slice(0, 4));
    wx.showActionSheet({
      itemList: items,
      success: (r) => {
        const picked = r.tapIndex === 0 ? '' : items[r.tapIndex];
        if (picked === (this.data.month || '')) return;
        this.setData({ month: picked });
        this.load();
      },
    });
  },

  gotoQuadTable() {
    if (!this.data.quadTableOpen) this.setData({ quadTableOpen: true });
    wx.pageScrollTo({ selector: '#quadtable', duration: 200 });
  },

  gotoUnmatched() {
    wx.pageScrollTo({ selector: '#unmatched', duration: 200 });
  },

  onThreshold(e) {
    const raw = e.detail.value;
    const n = Number(raw);
    this.setData({
      thresholdInput: raw,
      threshold: isFinite(n) && n >= 0 ? n : 0,
    });
    this.markRows();
  },

  markRows() {
    const th = this.data.threshold;
    const dineIn = this.data.dineIn.map((x) => Object.assign({}, x, { below: x.marginPct < th }));
    const takeaway = this.data.takeaway
      ? this.data.takeaway.map((b) => Object.assign({}, b, {
          ranked: b.ranked.map((x) => Object.assign({}, x, { below: x.marginPct < th })),
        }))
      : null;
    // 🔴 R913c（李老师：毛利率标红阈值要留）：堂食榜删了，但标红能力必须留住 ——
    //   落到四象限格内每道菜上：marginPct < 老板设的阈值 ⇒ 菜名标红。
    //   免费档不下发 marginPct（A8 红线）⇒ 该字段为 null，自然不标红。
    const quad = this.data.quadrant;
    const quadrant = quad && quad.cells
      ? Object.assign({}, quad, {
          cells: quad.cells.map((c) => Object.assign({}, c, {
            items: (c.items || []).map((it) => Object.assign({}, it, {
              below: it.marginPct != null && Number(it.marginPct) < th,
            })),
          })),
        })
      : quad;
    this.setData({ dineIn, takeaway, quadrant });
  },

  // 「去映射」= 去建缺失的成本卡（未匹配菜品没有对应卡 ⇒ 建了卡即自动匹配）
  goMap() { wx.navigateTo({ url: '/subpkg/biz/card/index' }); },
  // 🔴 R913h（修 R913e 的副作用）：未匹配菜品原本有 51 行清单 + 逐行 picker，极简化时整块删了，
  //   但 js 仍在算 unmatched（39 处）⇒ 页面一个字都不显示 = **静默少算**（红线 17 同族）。
  //   现在改成：主页一行提示 + 两次 showActionSheet 逐道关联，不新建页面、不占首屏。
  // 🔴 R913q：点重名提示 ⇒ 逐条说明「哪两道菜重名了」，让老板去改名。
  //   不做「自动帮我改」——改名要老板自己决定，系统猜错更麻烦。
  onShowDupNames() {
    const rows = this.data.dupNames || [];
    if (!rows.length) return;
    const first = rows.slice(0, 3).map((r) => String(r.name)).join("、");
    wx.showModal({
      title: "有 " + rows.length + " 道重名",
      content: first + (rows.length > 3 ? " 等" : "") + "：两张卡名字一样，销量只会算到其中一张上。请去成本卡里把其中一个改名（比如加规格）。",
      showCancel: false,
      confirmText: "去改名",
      success: (r) => { if (r.confirm) wx.navigateTo({ url: "/subpkg/biz/card/index" }); },
    });
  },

  async onMapUnmatched() {
    if (this.data.mappingBusy) return;
    const rows = this.data.unmatched || [];
    if (!rows.length) return;
    const MAX = 6;   // showActionSheet 单项上限
    // R913q：带上云端给的「疑似同一道菜」建议（只作提示，选卡仍由老板决定，不自动匹配）
    const list = rows.slice(0, MAX).map((r) => {
      const base = String(r.name) + (r.qty != null ? '（' + r.qty + ' 份）' : '');
      return r.suggest ? base + ' 疑似「' + r.suggest.name + '」' : base;
    });
    const pickIdx = await new Promise((res) => {
      wx.showActionSheet({ itemList: list, success: (r) => res(r.tapIndex), fail: () => res(-1) });
    });
    if (pickIdx < 0) return;
    const row = rows[pickIdx];
    const cards = (this.data.cardOptions || []).slice(0, MAX).map((c) => c.name);
    if (!cards.length) { wx.showToast({ title: '先去建一张成本卡', icon: 'none' }); return; }
    const cardIdx = await new Promise((res) => {
      wx.showActionSheet({ itemList: cards, success: (r) => res(r.tapIndex), fail: () => res(-1) });
    });
    if (cardIdx < 0) return;
    const cardCode = (this.data.cardCodes || [])[cardIdx];
    if (!cardCode) return;
    this.setData({ mappingBusy: true });
    try {
      await api.call('saveDishMapping', { dish_key: row.dishKey, card_code: cardCode });
      wx.showToast({ title: TERMS.card.reviewMapOk, icon: 'none' });
      await this.load();
    } catch (err) {
      api.toastError(err);
    } finally {
      this.setData({ mappingBusy: false });
    }
  },
  // 🔴 R783：类目缺失时的直达入口。R572 的教训：入口必须回到「看见缺口的那一行」，
  //   只在文字里写"去成本卡"而页面上没有入口 = 死指路（老板点了没反应/无处可点）。
  goFillCategory() { wx.navigateTo({ url: '/subpkg/biz/card/index' }); },

  // ===== R264：带着菜名去建卡（**预填**）=====
  //   原路径：退出复盘 → M3 → 菜品卡 → 新建 → 手打菜名。51 道菜来回切，最容易错的就是菜名
  //   （打错一个字 = 建了另一道菜的卡，回来照样匹配不上 ⇒ 白建一张）。
  //   ⇒ 直接跳建卡页并把菜名带上（`subpkg/biz/card/edit` 的 onLoad 负责回填）。
  //   🔴 菜名必须 `encodeURIComponent`：菜名里有 `&` `#` `?` 空格（如「A&B 双拼」「宫保 鸡丁」），
  //      不编码会让这些字符被当成 URL 分隔符 ⇒ 参数被截断、预填出来是错的名字（静默错）。
  //      ⚠️ R692 订正：原文写「空格/括号/加号」不准确 —— `encodeURIComponent` 按标准**不编码** `()`
  //      与 `+`，而它们在 URL 里合法、不会截断（`+` 在 query 里会被解成空格，所以还是要编码）。
  //      真正的危险字符是 `&` `#` `?` 和空格。原说法已改，判据见 tools/check_card_prefill.js C 组。
  //
  //   R692（易填性）：**售价也一起带**。老板刚在榜上看到这道菜卖了多少钱、多少份，
  //   建卡时还要凭记忆重新填一遍售价 —— 而这个数就在眼前（销售额 ÷ 销量 = 均价）。
  //   ⚠️ 只在能算出**有效正数**时才带：qty=0 或金额缺失 ⇒ 不带（绝不塞一个 0 元售价进去，
  //      那会让老板以为系统知道价格，实际是编的）。
  //   ⚠️ 均价含活动价（团购/满减），可能低于门市价 ⇒ 建卡页给了提示让他核对（见 terms.card.prefillPriceNote）。
});
