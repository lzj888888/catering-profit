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
// 🔴 R921（三司会诊两家要求「共用同一个判定函数」）：低毛利/样本不足/待确认/动作标签
//   **单源** —— 导出两列与筛选都调它，不许在本页另写一套（否则两处口径迟早不一致）。
const Rules = require('../../../utils/dishReviewRules.js');
const { openPaywall } = require('../../../utils/paywall.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// R260：菜名映射「建议卡」纯函数（**只预选、不落库**，规范 v1.9 §0 D32）
const { suggestCardIndex, BATCH_CHUNK } = require('../../../utils/dishMapSuggest.js');
// R980（P0-1）：导入预览摘要单源（兼容 A/B 与 C/G 两种云端预览出参）
const { summarizePreview } = require('../../../utils/dishReviewPreview.js');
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
// 🔴 R916：单菜样本门槛提到模块级（原为 buildQuadrant 内部局部量）。
//   为什么提出来：导出「本月结论」要报「其中 N 道卖出不到 10 份」——**数必须与分档用同一个门槛**，
//   留在函数里就得在导出处再写一个 10（两处门槛会各自漂移，这是本仓反复踩的坑）。
const LOW_SAMPLE_QTY = 10;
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
      // 🔴 R1017 三司终裁：标准理论消耗摘要
      muSummaryTitle: TERMS.card.muSummaryTitle,
      muSummaryNote: TERMS.card.muSummaryNote,
      muOpenBtn: TERMS.card.muOpenBtn,
      muAligned: TERMS.card.muAligned,
      muDiff: TERMS.card.muDiff,
      muUnavailable: TERMS.card.muUnavailable,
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
      // 🔴 R916：改完阈值必须给回执（「共 N 道低于 T%」）+ 说清它不是筛选器
      reviewThresholdCount: TERMS.card.reviewThresholdCount,
      // 🔴 R921：速查表筛选文案（本页 t 是手工白名单，漏登记 = 屏幕少字且不报错）
      qtFilterLow: TERMS.card.qtFilterLow,
      // 🔴 R921：筛选按钮要用象限名 —— 本页 t 是手工白名单，四个角色名**原先都没登记**
      //   ⇒ 按钮渲染成空白圈（真机截图当场抓到）。与 R920「条账单」是同一个坑。
      quadStar: TERMS.card.quadStar,
      quadTraffic: TERMS.card.quadTraffic,
      quadPotential: TERMS.card.quadPotential,
      quadCut: TERMS.card.quadCut,
      qtFilterClear: TERMS.card.qtFilterClear,
      qtFilterEmpty: TERMS.card.qtFilterEmpty,
      // R922：导出前阈值校验文案（本页 t 是手工白名单）
      exportThresholdBad: TERMS.card.exportThresholdBad,
      exportThresholdRange: TERMS.card.exportThresholdRange,
      // R926d：结果区入口按钮文案
      reviewShowResults: TERMS.card.reviewShowResults,
      // R926f：首屏二选一大卡
      reviewImportNew: TERMS.card.reviewImportNew,
      reviewImportNewSub: TERMS.card.reviewImportNewSub,
      reviewShowResultSub: TERMS.card.reviewShowResultSub,
      // R977：首屏示意图（输入表样式 / 四象限 / WorkBuddy 提示词 / 填入示例）
      drColDate: TERMS.card.drColDate,
      drColName: TERMS.card.drColName,
      drColQty: TERMS.card.drColQty,
      drColAmount: TERMS.card.drColAmount,
      drInTitle: TERMS.card.drInTitle,
      drInNote: TERMS.card.drInNote,
      drPeriodNote: TERMS.card.drPeriodNote,
      drOutTitle: TERMS.card.drOutTitle,
      drQuadAxisY: TERMS.card.drQuadAxisY,
      drQuadAxisX: TERMS.card.drQuadAxisX,
      drQuadStarSub: TERMS.card.drQuadStarSub,
      drQuadTrafficSub: TERMS.card.drQuadTrafficSub,
      drQuadPotentialSub: TERMS.card.drQuadPotentialSub,
      drQuadCutSub: TERMS.card.drQuadCutSub,
      drOutNote: TERMS.card.drOutNote,
      // R979：首屏图例与 WorkBuddy 说明折进一条「先看图例和整理方法」，默认收起
      drGuideOpen: TERMS.card.drGuideOpen,
      drGuideClose: TERMS.card.drGuideClose,
      drWbTitle: TERMS.card.drWbTitle,
      drWbCopy: TERMS.card.drWbCopy,
      drWbCopied: TERMS.card.drWbCopied,
      drWbPrompt: TERMS.card.drWbPrompt,
      drWbNote: TERMS.card.drWbNote,
      reviewSwitchData: TERMS.card.reviewSwitchData,
      qtActionWhere: TERMS.card.qtActionWhere,
      // R922：选卡落映射的文案
      menuPvPickHint: TERMS.card.menuPvPickHint,
      menuPvComboTag: TERMS.card.menuPvComboTag,
      menuPvPickOk: TERMS.card.menuPvPickOk,
      menuPvPickFail: TERMS.card.menuPvPickFail,
      reviewThresholdScope: TERMS.card.reviewThresholdScope,
      // 🔴 R916 三司会诊：判断不了的类别 + 强动作依据不足（两家一致要求必须写在页面上）
      quadCantKnow: TERMS.card.quadCantKnow,
      quadBasisWeak: TERMS.card.quadBasisWeak,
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
      menuPvNeedPeriod: TERMS.card.menuPvNeedPeriod,
      menuPvPickDate: TERMS.card.menuPvPickDate,
      menuPickFail: TERMS.card.menuPickFail,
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
      reviewBillsToggle: TERMS.card.reviewBillsToggle,
      reviewBillsHide: TERMS.card.reviewBillsHide,
      reviewBillsClearOne: TERMS.card.reviewBillsClearOne,
      // 🔴 R707：销量导入入口从 M3 挪到本页（本页是本仓唯一吃「菜品级销量」的分析页）
      reviewNoBillTitle: TERMS.card.reviewNoBillTitle,
      reviewNoBillDesc: TERMS.card.reviewNoBillDesc,
      reviewNoBillBtn: TERMS.card.reviewNoBillBtn,
      reviewImportBtn: TERMS.card.reviewImportBtn,
      // 🔴 R920：常驻导入入口那一行用（`22 条账单 · 再导一份（覆盖同期）`）。
      //   ⚠️ 本页 `t` 是**手工白名单**（不是整个 TERMS 摊平）⇒ 新增文案键必须在这里登记，
      //   否则 wxml 拿到 undefined、屏幕上直接少几个字且**不报错**（本轮首版即此病：
      //   截图显示「22 · 再导一份」，"条账单"三个字凭空消失）。
      reviewBillsCountUnit: TERMS.card.reviewBillsCountUnit,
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
    // R977：首屏「要导的表长这样」示意表格的两行样例（纯展示，不参与计算）
    drSample: [
      { date: '12-01', name: '宫保鸡丁', qty: '26', amount: '338' },
      { date: '12-01', name: '鱼香肉丝', qty: '18', amount: '252' },
    ],
    // 🔴 R926d：结果区默认不展示（进入先停在导入页）；刚导完/点「查看分析结果」才置 true
    showResults: false,
    locked: false,
    // 🔴 R301：本榜的**统计月份**（YYYY-MM）。为什么必须有：契约要求 `getDishReview` 按
    //   `biz_date_from/to` 取数，而在此之前实现从不过滤 ⇒ 榜是**跨月累计**却按"当前月"呈现。
    //   注意它与 `curMonth` 是**两件事**：`curMonth` 只是「进入页面那天是几月」（一次性，此后不更新），
    //   而快照提示的比对基准**必须是下面这个 `month`**（R547/M7：改前误用 curMonth ⇒ 看历史月时全表误标）。
    //   `month` 才是**数据统计期间**。二者在页面上必须分开讲清（R299 §`snapshot_month` 同一条纪律）。
    month: '',
    // 期间标注文案（由云端回的 `range` 如实生成；**不许前端猜**）
    rangeText: '',
    // R980（P1-3）：导出抬头/统计列用的真实首末日（默认口径 = 全部已导入，不该写成当前自然月）
    rangeFrom: '',
    rangeTo: '',
    // 🔴 R981：导入只留「从微信选表格文件」一条通道（粘贴文字表对老板门槛太高，已下线）。
    importFileID: '',
    importBusy: false,
    importErrText: '',
    importDoneText: '',
    // R980（P1-6）：落库回执里的清理失败/四舍五入/0 元份数，必须显出来
    importReceiptText: '',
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
    // R979：首屏三张示意图 + WorkBuddy 电脑端说明默认折叠（导入操作第一屏可见）
    guideOpen: false,
    // R299：本页是否有**已被服务端标记为「已达读取上限」**的读取（复盘榜 / 成本卡 / 账单任一）。
    //   为 true ⇒ 页面顶部显示可见降级提示 —— 见 utils/dataHealth.js 头注（为什么不能静默）。
    truncated: false,
    // 🔴 R281 O2：两个折叠区默认**收起** —— 首屏只留「未匹配待办条 + 堂食榜 + 外卖榜」。
    //   覆盖率 / 自助餐 / 阈值 / 已关联 / 账单 只是**折层级，不删**（守 R264/R272/R255/R252）。
    moreOpen: false,
    dataOpen: false,
    // 🔴 R926i（李老师真机图：22 条账单每条一个"清除"、全部清除压在最底 ⇒ 要滚到底）：
    //   明细默认收起，顶部只留 条数 + 两个动作；点"展开明细"才逐条列。
    billsOpen: false,
    // 🔴 R887c：纯口径说明默认收起（折层级不删；错账/合规/操作提示不进这里）
    noteOpen: false,
    // 🔴 R874/R877：全量速查表默认收起、外卖榜默认收起（保留数据与导入通道，只折层级）
    quadTableOpen: false,
    // 🔴 R921（三司会诊两家一致）：速查表两个筛选 —— 按象限 / 只看低于阈值。
    //   两家都明确反对"毛利率区间筛选"（偏财务化、需求已被标红覆盖），故不提供。
    qtFilterQuad: '',       // '' | 'star' | 'traffic' | 'potential' | 'cut'
    qtFilterLow: false,     // true = 只看低于阈值的菜
    qtRows: [],             // 筛选后的行（含 catFirst 重算）
    qtTotal: 0,             // 未筛选总数（用于「共 N 道 / 筛后 M 道」）
    qtFilterText: '',       // 当前筛选条件的人话描述（空 = 未筛选）
    qtFiltered: false,      // 是否处于筛选态（决定是否显示「清除筛选」）
    // R913o：速查表排序维度（gross=总贡献毛利额 / cm=每份毛利 / margin=毛利率）
    rankSort: 'gross',
    rankDir: 'desc',
    // 🔴 R919：`takeawayFoldOpen` 已删（外卖榜移除后无人读写，是死字段）。
    exporting: false,
    threshold: 30,           // 用户自定义阈值（默认占位值，非警戒线）
    thresholdInput: '30',
    curMonth: '',
    dineIn: [],              // 堂食排行（已预处理展示字段）
    // R689（M3 优化 A）：四象限（销量 × 毛利）。null = 还没算/不该算（免费档或菜太少）
    quadrant: null,
    takeaway: null,          // 🔴 R919：恒为 null —— 本页只做堂食，外卖榜已移除（保留键是为了不破坏其它读 data.takeaway 的兼容路径）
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
    reviewUndoLine: '',    // R986：把 {n} 替换成真实行数后的撤销条文案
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
    // 🔴 R781：单菜样本门槛 —— 卖不到 10 份的菜波动极大，贴"鸡肋菜"标签会让老板直接砍掉试销款。
    //   仍参与分档（否则小样本会消失），但标 `lowSample` 由页面提示"样本不足，先观察"。
    //   🔴 R916：门槛值已提到模块级 `LOW_SAMPLE_QTY`（导出口径与分档必须同源）⇒ 此处不再重复定义。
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
    // 🔴🔴 R916（李老师：「这个『留』字改一下，这几个象限人没理解」）：
    //   标题改成两层 —— `title` 角色名（好记、能口头说）+ `sub` 纯描述（一眼看懂是哪格）。
    //   两家会诊一致：两层必须同屏。单独角色名老板看不懂，单独描述记不住。
    //   第 4 格「占位菜」→「鸡肋菜」：两家同时否掉「占位菜」——我方自造词，且暗示必砍，
    //   而这一格里常有凉菜/主食/配菜这类带动点单的菜。
    const defs = [
      { key: 'star', title: TERMS.card.quadStar, sub: TERMS.card.quadStarSub, hint: TERMS.card.quadStarHint, badge: TERMS.card.quadBadgeStar },
      { key: 'traffic', title: TERMS.card.quadTraffic, sub: TERMS.card.quadTrafficSub, hint: TERMS.card.quadTrafficHint, badge: TERMS.card.quadBadgeTraffic },
      { key: 'potential', title: TERMS.card.quadPotential, sub: TERMS.card.quadPotentialSub, hint: TERMS.card.quadPotentialHint, badge: TERMS.card.quadBadgePotential },
      { key: 'cut', title: TERMS.card.quadCut, sub: TERMS.card.quadCutSub, hint: TERMS.card.quadCutHint, badge: TERMS.card.quadBadgeCut },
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
        sub: d.sub,          // R916：副标题（纯描述，与角色名同屏）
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
        // 🔴 R921（三司会诊两家一致：删掉）：原 `allItems` 在这里算了「格内全部菜」，
        //   注释写着"供展开本格"，但 **wxml 从未引用过它**（`grep -c allItems index.wxml` = 0）
        //   ⇒ 死数据，每次 load 白算一遍 200 道菜的 map。
        //   两家都反对把它接成"就地展开"：一格 50 道会把其余三格推到很远的下面，
        //   手机竖屏放不下。要看本格全部菜 ⇒ 走「还有 N 道」带象限预设跳速查表（R921 已做）。
        //   ⚠️ 不要加回来 —— 真要就地展开，先回答"50 道展开后页面多高"。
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
      // 🔴 R916：该组的分界值 —— 供导出逐菜诊断用。
      //   算法与上面分档**完全同一个口径**（销量中位数 / 每份毛利额加权平均），
      //   只是把它带出来给下游，绝不另算一套（两套分母必然打架，这是本仓反复踩过的坑）。
      const _gQty = medianOf(grp.map((r) => Number(r.qty) || 0));
      const _gQtySum = grp.reduce((s2, r) => s2 + Number(r.qty), 0);
      const _gCmSum = grp.reduce((s2, r) => s2 + Number(r.grossFen), 0);
      const _gCmMid = _gQtySum > 0 ? _gCmSum / _gQtySum : 0;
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
            // 🔴 R921：带出销售额（分）—— 「售价异常」判定要用。
            //   为什么必须带：云端 `marginPct = amountFen > 0 ? grossFen/amountFen*100 : 0`
            //   ⇒ 售价为 0 时 marginPct 也是 0，与"毛利真的是 0"分不开。
            //   本轮实测踩到：不带这个字段时，13 行全部被误判成「售价异常」（因为规则里
            //   `amountFen > 0` 拿不到值）。带出来才能区分。
            amountFen: Number(r.amountFen) || 0,
            action: qAction[d.key],
            // 🔴🔴 R916（三司会诊：导出表要**逐菜诊断**，不能整格一句话）：
            //   要给「这道菜卖得比同类多还是少、每份赚得比同类多还是少」，就必须带上
            //   它所在组的分界值（销量中位数 / 每份毛利额加权平均）。
            //   这两个值 buildQuadrant 本来就算过（gQty / gCmMid），只是没往下传 ⇒ 顺手带出来，
            //   零新增计算。**不许**在导出时另算一套分界（两套分母必然打架）。
            qtyMid: Number(_gQty) || 0,
            cmMid: Math.round(Number(_gCmMid) || 0),
            lowSample: Number(r.qty) < LOW_SAMPLE_QTY,
          });
          lastCat.v = cat;
        });
      });
    });

    // 🔴 R913aa（三司会诊定稿·豆包方案）：全局砍菜候选池。
    //   为什么必须单独有这一块：老板的真实决策是「全店哪 3 道该撤」，而四象限是按品类比的
    //   （实测他 27 张卡只有 3 张填了品类 ⇒ 分品类基本不生效）。用象限解决排序必然要改轴；
    //   用一块排序清单解决排序，象限一根手指都不用动。
    //   · 只收「占位菜」（低销 + 低单位毛利额）—— 高毛利小众品在潜力菜格，天然不进池，不被误杀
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
    // 🔴 R981b：只有首屏第一次加载才盖整页 loading。从微信选完文件返回时 onShow 会重跑 load()，
    //   若每次都 loading:true ⇒ `<view wx:if="{{!loading}}">` 整棵树被卸载重挂、滚动位置清零，
    //   刚生成的预览/报错掉到折叠线以下（且 `#menuFeedbackAnchor` 暂时不在树里，滚动选择器扑空）
    //   ⇒ 真机体感仍是「选完文件没反应」。
    if (!this._loadedOnce) this.setData({ loading: true });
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
    // 🔴 R980（P1-4）：免费档云端只回 free_top（**剥掉成本/毛利字段**）⇒ buildQuadrant 的
    //   「有成本卡的菜满 6 道」提示会把「权益不含毛利」误导成「菜太少/还得建卡」。
    //   放在 no_dinein 之前：免费档优先说明原因不是菜少（合规：不出现开通/升级/解锁）。
    if (isFree && !quadrant.ok && !quadrant.reason) {
      quadrant = { ok: false, reason: 'free_no_margin', needText: TERMS.card.quadFreeNoMargin, cells: [] };
    }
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
    // 🔴🔴 R919（李老师 2026-12-14 决策）：**外卖未匹配不再进本页清单**。
    //   原实现把 `d.takeaway.by_platform[p].unmatched` 一并 push 进来（带平台标签）。
    //   为什么撤：本页定位是「堂食量利四象限」，外卖平台自己就显示哪个菜卖了几百份，
    //     再抄一份没有增量；而要把外卖做到「能算利润」必须挂成本卡 —— 外卖店普遍不做成本卡。
    //     ⇒ 这块整体放弃（李老师原话：「除非你说是算利润…外卖店一般不会那么给你做成本卡，所以不行这块就放弃吧」）。
    //   ⚠️ 只摘「未匹配清单」这一处显示，**不动** `d.takeaway` 数据本身与外卖页的导入通道
    //     （外卖页仍是独立功能：单均测算 + 商品销量导入）。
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
    // 🔴 R919：本页不再消费 `d.totals`。
    //   为什么：`d.totals` 是云端 `mergeTotals(dineTotals, takeawayResult.totals)` 的**全渠道合计**
    //   （堂食 + 各外卖平台）。本页只做堂食，若保留这个值，将来有人拿它做"合计"展示
    //   就会把外卖也算进堂食页 —— 正是 R299-Q 当年担心的"读错一次就误判堂食盈利"。
    //   ⚠️ 保留 `totals: null` 这个 data 键（不删），因为导出/其它路径可能仍按存在性判断。
    const totals = null;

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

    // 🔴🔴 R919（李老师 2026-12-14 决策）：**本页不再装配外卖榜**。
    //   为什么撤（李老师原话的完整推理）：
    //     ① 「外卖卖的多和少那个外卖平台上自动都显示」⇒ 抄一份销量排行没有增量；
    //     ② 要做成「算利润」必须挂成本卡，「外卖店一般不会那么给你做成本卡」⇒ 做不成；
    //     ③ M1 已能算外卖月度利润（收入 − 费用），M3 外卖页已有「这一单挣多少」的单均测算
    //        ⇒ 本页再算一遍是第三份口径。
    //   ⇒ 本页定位回到「**堂食**量利四象限」，外卖数据不再进本页（不装配、不参与覆盖率、不参与空态）。
    //   ⚠️ 云端 `getDishReview` 仍返回 `takeaway` 字段（**不动**）：外卖页的导入通道与历史数据都在，
    //     只是本页不消费。真要恢复，把下面这段装配还原即可（数据没删过）。
    const takeaway = null;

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
    // 🔴 R919：覆盖率分母只算堂食（本页定位）。原实现把外卖 ranked 也加进来，
    //   导致「堂食 10 道 + 外卖 50 道」时分母被外卖稀释 —— 而本页已经不显示外卖榜了，
    //   再把它算进分母会让覆盖率既看不懂也对不上页面。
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

    // 🔴 R1017：阶段标准理论食材消耗摘要（免费档只给总额标量，会员档给原料明细与差异入口）
    const mu = (d && d.material_usage) || null;
    const totalFen = (d && (d.tier === 'free' ? d.theoretical_total_fen : (d.totals && d.totals.costFen))) || 0;
    const materialUsageSummary = {
      totalYuan: (totalFen / 100).toFixed(2),
      hasDetail: !!(mu && mu.rows && mu.rows.length),
      status: (d && d.material_usage_status) || '',
      statusText: mu ? (mu.aligned ? TERMS.card.muAligned
        : String(TERMS.card.muDiff).replace('{x}', ((Math.abs(mu.diffFen || 0)) / 100).toFixed(2))) : TERMS.card.muUnavailable,
      varianceText: (mu && mu.variance)
        ? ('实际 ' + (mu.variance.actualFen / 100).toFixed(2) + ' 元 · 差异 '
          + ((mu.variance.diffFen >= 0 ? '+' : '') + (mu.variance.diffFen / 100).toFixed(2)) + ' 元'
          + (mu.variance.periodMatch === false ? '（期间不同，仅供参考）' : ''))
        : '',
    };

    this.setData({
      materialUsageSummary,
      // 🔴 R926e（李老师第三次报同一症状，根因在此）：**这一行原在这里**。
      //   实测抓到中间帧：t=8544ms 时 `loading=false` 但 `bills=[]` —— 
      //   ⇒ wxml 的 `wx:if="{{!bills.length || menuImportOpen}}"` 先按"没账单"渲染**整块导入区**
      //     （第一页：「本榜统计…共22天有数据」+「导入并看结果」按钮）；
      //     `await this.loadBills()` 回来后 bills=22 ⇒ wx:if 翻 false ⇒ 导入区整块消失、
      //     屏幕上移，露出「查看分析结果」大字（第二页）—— 他看到的"闪一下跳到第二页"。
      //   ⇒ loading:false **必须挪到账单读完之后**（见本函数末尾），让首屏一次成型。
      //   ⚠️ 这也是 R916/R920 两次没修到的地方：它们只改"导完"的收起，没改"进入时"的首帧。
      locked: false,
      // A8：'free' = 只给销量榜 + 覆盖率 + 未匹配；'full' = 完整毛利排行
      tier: isFree ? 'free' : 'full',
      freeRankedTotal: (d && d.free_ranked_total) || 0,
      freeMoreText,
      rangeText,
      rangeFrom: rg.from || '',
      rangeTo: rg.to || '',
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
      // 🔴 R919：空态只看堂食 —— 外卖数据不再影响本页"有没有数据"的判断。
      //   原式含 `!takeaway` ⇒ 纯外卖店（堂食 0 行）会被判"有数据"而不显示空态提示，
      //   但页面上又没有任何东西可看（外卖榜已删）⇒ 空白页。现在如实说"还没导入堂食销量表"。
      empty: dineIn.length === 0 && unmatched.length === 0,
      // R260：批量模式开着时，刷新后重新算建议（已挂上的菜会消失，剩下的重算）
      batchCount: this.data.batchMode ? this.countBatchSel(unmatched) : 0,
    });
    this.markRows();
    // R252：账单列表**单独一次调用**（读侧独立函数；失败不影响复盘主区渲染）
    await this.loadBills();
    // 🔴 R921：四象限算完 → 立刻算一遍筛选结果（否则首次进页面速查表是空的）
    this.applyQtFilter();
    // 🔴 R926e：**最后**才放行首屏渲染 —— 此时 bills / quadrant / qtRows 全部就位，
    //   不会再出现"先展开导入区→账单到了突然收起"的布局骤变（= 用户说的自动跳页）。
    //   ⚠️ loadBills 内部已有 try/catch（失败也 bills=[]），不会把 loading 永久卡在 true。
    this._loadedOnce = true;
    this.setData({ loading: false });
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
  //   实测销量走微信选文件导入（R981 单通道），空态只保留「导入销量表」引导。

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

  // 🔴 R707：就地导入销量表。
  //
  // 为什么把入口放在本页而不是 M3 的一张卡上：
  //   本页是本仓**唯一**吃「菜品级销量」的分析页（`getDishReview` 的输入就是
  //   `external_sales_daily`，与 `getSalesBills` 同源集合）。老板点进排行榜的
  //   唯一目的就是看排行 —— 而排行没数据时，他需要的是「现在就能导」，
  //   不是「退出、回 M3、找到导入卡、导完、再退出来、再点回来」。
  //
  // ⚠️ 复用外卖页那个 import tab（不复制一套导入 UI）：
  //   导入逻辑含形态判定 / 平台选择 / 重复检测 / 结果条，抽一套等于两份真相源；
  //   而 `importSalesBill` 云函数本就是同一个。此处只负责**把人送到那里**。
  // ⚠️ 返回后本页 `onShow` 会重跑 `loadBills`，导完直接能看到新数据，不用刷新。
  // 🔴 R913i（李老师 2026-12-12）：导入**就在这页做**，不再跳外卖页。
  //   旧做法 `goImport()` 跳外卖页的导入 tab —— 那页顶上还挂着
  //   「外卖每单赚多少」tab + 一堆平台说明，老板只想导一张堂食销量表却掉进外卖配置页。
  //   R981：粘贴文字表通道已下线（对老板门槛太高），只留「从微信选表格文件」一条；
  //   WorkBuddy 电脑端话术仍保留在折叠区（帮拿文件、整理成 4 列 CSV）。
  // R977 / R979：一键复制电脑端 WorkBuddy 三步话术
  //   R979 改口径：表在电脑 → 先下载（不知怎么下载可问 WorkBuddy）→ 整理导出 CSV
  //   → 让 WorkBuddy 直接发到微信「文件传输助手」→ 回手机选文件导入；不用 WorkBuddy 也可自己整理。
  onCopyWbPrompt() {
    wx.setClipboardData({
      data: TERMS.card.drWbPrompt,
      success: () => { wx.showToast({ title: TERMS.card.drWbCopied, icon: 'none' }); },
    });
  },
  // 🔴 R981（李老师真机：「在菜单分析导进一个文件，没有反应」）：
  //   R979 把「从微信选表格文件」主按钮挪到导入卡片顶部后，预览卡 / 报错 / 回执仍长在
  //   文字表格与粘贴按钮**下面**（首屏折叠线以外）⇒ 选完文件，上传、识别、setData 都成功了，
  //   但老板眼前什么也没变 = 体感「没反应」；且返回页面时 onShow→load() 会重挂 loading、滚回顶部。
  //   ⇒ 任何导入反馈一出就主动滚到反馈锚点；锚点若因 loading 重挂暂时不在树里会有重试。
  _scrollToFeedback() {
    if (this._alive === false) return;
    let left = 20;   // R981b：20 × 400ms ≈ 8s，覆盖慢网下 onShow 重载/整页渲染的窗口
    const go = () => {
      if (this._alive === false) return;
      wx.pageScrollTo({
        selector: '#menuFeedbackAnchor',
        duration: 250,
        fail: () => { if (--left > 0) setTimeout(go, 400); },
      });
    };
    go();
  },
  // 🔴 R915：第一段 —— 只预览，不落库（`confirm:false`）。
  //   云端 R883 起就支持 confirm=false 返预览（existing / cardCheck / preview），前端此前没接。
  //   为什么要两段：老板"以为自己补一道菜、实际把整天替换了"这类事故，只要落库前把
  //   「几行 / 几天 / 几行没卡 / 会覆盖多少」摆出来就能挡住，代价只是多看一眼。
  async _runPreview(callData, localChecked, opts) {
    // R984：预览请求序列号 —— 连续选两张表/改日期重预览时，**只认最后一次**的返回，
    //   避免慢响应（旧表）后到把新表的预览/覆盖信息盖掉（数据串表的源头之一）。
    const seq = (this._pvSeq = (this._pvSeq || 0) + 1);
    const hasManual = !!(callData && callData.manualFrom && callData.manualTo);
    // R922：记住本次预览的入参 —— 老板选完「用哪张卡」后要**原样重跑**，
    //   否则重跑会拿到别的数据（等于给他看了一张不相干的预览）。
    this._lastPvCall = callData;
    this._lastPvChecked = localChecked;
    const keepPv = !!(opts && opts.keepPv);
    this.setData(keepPv
      ? { pvBusy: true, pvErrText: '', importErrText: '' }
      : { pvBusy: true, pvErrText: '', pv: null, importErrText: '' });
    try {
      const res = await api.call('importSalesBill', Object.assign({ confirm: false }, callData));
      if (seq !== this._pvSeq) return;              // 已被更新的预览/返回作废
      if (this._alive === false) return;
      // R984：表里没有任何日期/时段 ⇒ 云端回 periodMissing；页面先按「本月 1 号~今天」带上
      //   manualFrom/manualTo 立刻重预览一次 —— 这样覆盖信息（有没有旧数据）是按真实时段查的，不是空。
      if (res && res.periodMissing && !hasManual) {
        const def = this._defaultPvPeriod();
        const call2 = Object.assign({}, callData, { manualFrom: def.from, manualTo: def.to });
        return this._runPreview(call2, localChecked, Object.assign({}, opts || {}, { retried: true, keepPv: keepPv }));
      }
      const p = (res && res.preview) || null;
      // 表认不出（diagnosis）/ 没有 preview ⇒ 退回原报错语义，别假装预览成功
      if (!res || res.diagnosis || !p) {
        // R982：把云端诊断出的「表里实际有哪些列」如实说出来（别再只有一句笼统的"没认出这张表"）
        const dg = (res && res.diagnosis) || {};
        const dcols = Array.isArray(dg.foundCols) ? dg.foundCols : [];
        const diagLine = dcols.length
          ? String(TERMS.card.menuDiagCols || '').replace('{cols}', dcols.slice(0, 8).join('、')) + ' ' + TERMS.card.menuImportFail
          : TERMS.card.menuImportFail;
        this.setData({ pvBusy: false, pv: null, pvErrText: TERMS.card.menuPvFailed,
          importErrText: diagLine }, () => { this._scrollToFeedback(); });
        return;
      }
      // 🔴 R980（P0-1 审计修复）：C/G 形态预览只有 groups/totals{qty,amountFen}，
      //   走单源 summarizePreview 兼容两种返回（守卫用生产解析器实跑对拍）。
      // R984：云端在 data 顶层回 days（区间/手选时段按闭区间天数）；合并进去让单源摘要优先用它
      const { rowsN, from, to, days } = summarizePreview(Object.assign({ days: (res && res.days) }, p), localChecked);
      // R980（P1-5）：把预览算出的覆盖信息留给确认按钮 —— 文件通道据此补同款覆盖二次确认
      this._lastPvCover = (res.existing && Number(res.existing.rows) > 0) ? res.existing : null;
      this._lastPvRowsN = rowsN;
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
      // R977（追加）：只导了几天（不足 7 天）⇒ 黄字提醒「这是几天的表，不是整段」；不拦导入
      const fewDaysText = (days >= 1 && days < 7)
        ? fill(TERMS.card.menuPvFewDays, { d: days }) : '';
      const matchText = fill(TERMS.card.menuPvMatched, { ok: matched })
        + (missingN > 0 ? fill(TERMS.card.menuPvMissing, { bad: missingN }) : '');
      const namesText = missing.length
        ? fill(TERMS.card.menuPvMissingList, { names: missing.slice(0, 5).join('、') })
          + (missing.length > 5 ? fill(TERMS.card.menuPvMissingMore, { n: missing.length - 5 }) : '')
        : '';
      // R984：覆盖语义拆清 —— 同类型旧数据会替换（或整段替换、可能丢范围外天数）；另一类表会并存计入。
      const coverText = (ex && Number(ex.rows) > 0)
        ? fill(TERMS.card.menuPvCover, { n: Number(ex.rows) })
        : TERMS.card.menuPvCoverNone;
      const coverLongerText = (ex && ex.partial && Number(ex.rows) > 0)
        ? fill(TERMS.card.menuPvCoverLonger, { a: ex.from || '', b: ex.to || '' })
        : '';
      const otherKindText = (ex && Number(ex.otherRows) > 0)
        ? fill(TERMS.card.menuPvOtherKind, { n: Number(ex.otherRows), a: ex.otherFrom || '', b: ex.otherTo || '' })
        : '';
      const needPeriod = !!(res && res.periodMissing);
      const pvFrom = needPeriod ? String((callData && callData.manualFrom) || from || '') : from;
      const pvTo = needPeriod ? String((callData && callData.manualTo) || to || '') : to;
      const pvPeriodBad = needPeriod && (!pvFrom || !pvTo || pvFrom > pvTo);
      const canGo = rowsN > 0 && !pvPeriodBad;
      const goText = fill(TERMS.card.menuPvGo, { n: rowsN });

      // 🔴 R917：别名与重名提示。为什么必须显出来：
      //   ① 别名对上的那部分，老板会疑惑「我销量表里没这个名字，怎么算出来的」——不解释就成了黑箱；
      //   ② 重名意味着**有一部分销量算到了别的菜上**（不报错、数还像对的），
      //      这是本页最需要老板当场知道的一件事。原先云端算了 dupNames 但无人显示。
      const aliasN = Number(cc.aliasCount) || 0;
      const aliasText = aliasN > 0 ? fill(TERMS.card.menuPvAlias, { n: aliasN }) : '';
      const dupList = Array.isArray(cc.dupNames) ? cc.dupNames : [];
      const dupText = dupList.length
        ? fill(TERMS.card.menuPvDupNames, { n: dupList.length, s: String((dupList[0] && dupList[0].name) || '') })
        : '';

      // 🔴 R921（三司会诊两家共同要求「点名确认」）：一个菜名能匹配到**多张卡**时，
      //   系统会先到先得选一张，但老板不知道选的是哪张、也不知道还有别的候选。
      //   套餐卡尤其危险：套餐成本是**整套成本**，与单品同名时毛利会被静默算低。
      //   ⇒ 预览卡必须点名：哪道菜、能匹配到哪几张卡、其中有几张是套餐。
      const ambList = Array.isArray(cc.ambiguous) ? cc.ambiguous : [];
      const ambCount = Number(cc.ambiguousCount) || ambList.length;
      let ambText = '';
      if (ambCount > 0) {
        const first = ambList[0] || {};
        const candNames = (first.candidates || []).map((c) => c.name + (c.card_type === 3 ? '（套餐）' : '')).join(' / ');
        ambText = fill(TERMS.card.menuPvAmbiguous, {
          n: ambCount, name: String(first.name || ''), cards: candNames,
        });
      }
      const ambComboText = ambList.some((a) => a.hasCombo) ? TERMS.card.menuPvAmbiguousCombo : '';
      // 🔴 R922（豆包要求）：把点名做成**可点的选项**，选中就落映射（`saveDishMapping`），
      //   下个月同一菜名默认用这张卡，不再重复问。
      //   ⚠️ 不预选任何一项（功夫要求「同名确认不预选默认项」）—— 预选等于替他做了决定。
      const ambPick = ambList.map((a) => ({
        name: a.name,
        candidates: (a.candidates || []).map((c) => ({
          card_code: c.card_code,
          name: c.name,
          card_type: c.card_type,
          // R922：本页选过的回显"已选"（跨重跑保留，让老板看得见自己刚定的那张）
          picked: !!((this._ambPicked || {})[a.name] === c.card_code),
        })),
      }));

      this.setData({
        pvBusy: false,
        pv: {
          rows: rowsN,
          days: days,
          from: needPeriod ? pvFrom : from,
          to: needPeriod ? pvTo : to,
          needPeriod: needPeriod,
          periodFrom: pvFrom,
          periodTo: pvTo,
          periodErr: pvPeriodBad ? TERMS.card.menuPvPeriodInvalid : '',
          canGo: canGo,
          coverLongerText: coverLongerText,
          otherKindText: otherKindText,
          matched: matched,
          total: total,
          missingN: missingN,
          missing: missing.slice(0, 5),
          scaleText: scaleText,
          fewDaysText: fewDaysText,
          matchText: matchText,
          namesText: namesText,
          coverText: coverText,
          goText: goText,
          isCover: !!(ex && Number(ex.rows) > 0),
          missingWarn: missingN > 0 ? TERMS.card.menuPvMissingWarn : '',
          aliasText: aliasText,
          dupText: dupText,
          ambText: ambText,
          ambComboText: ambComboText,
          ambList: ambPick,
        },
      }, () => { this._scrollToFeedback(); });
    } catch (err) {
      if (seq !== this._pvSeq) return;
      if (this._alive === false) return;
      // 预览失败不该把老板卡死：允许他直接导（老路还在），只是少了这一眼
      this.setData({ pvBusy: false, pv: null,
        pvErrText: (err && err.msg) || TERMS.card.menuPvFailed }, () => { this._scrollToFeedback(); });
    }
  },

  // 放弃预览（「再看看 / 改一改」）
  onMenuPvBack() {
    // R981：放弃预览时把已上传的 fileID 暂存清掉（防下次选文件顶着上一张表的 fileID）
    this._pvSeq = (this._pvSeq || 0) + 1;   // R984：作废在途预览响应
    this._pendingFileID = null;
    this._pendingFileB64 = null;
    this._lastPvCover = null;
    this.setData({ pv: null, pvErrText: '', pvBusy: false });
  },
  // 🔴 R984：无日期表 —— 默认时段（本月 1 号 ~ 今天）；起止从 picker 改
  _defaultPvPeriod() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const cur = (ui.nowMonth && ui.nowMonth()) || (now.getFullYear() + '-' + pad(now.getMonth() + 1));
    const from = cur + '-01';
    let to = cur + '-' + pad(now.getDate());
    if (to < from) to = from;
    return { from: from, to: to };
  },
  onPvPeriodFrom(e) {
    const v = (e && e.detail && e.detail.value) || '';
    return this._repreviewForPeriod('from', v);
  },
  onPvPeriodTo(e) {
    const v = (e && e.detail && e.detail.value) || '';
    return this._repreviewForPeriod('to', v);
  },
  async _repreviewForPeriod(which, val) {
    const pv = this.data.pv || {};
    const from = which === 'from' ? val : (pv.periodFrom || '');
    const to = which === 'to' ? val : (pv.periodTo || '');
    const bad = !from || !to || from > to;
    this.setData({
      'pv.periodFrom': from, 'pv.periodTo': to,
      'pv.periodErr': bad ? TERMS.card.menuPvPeriodInvalid : '',
      'pv.canGo': !bad,
    });
    if (bad) return;
    const base = Object.assign({}, this._lastPvCall || {});
    delete base.manualFrom; delete base.manualTo;
    // 带新起止重跑预览：覆盖信息（existing）按真实时段算，不拿空时段糊弄
    await this._runPreview(Object.assign(base, { manualFrom: from, manualTo: to }),
      this._lastPvChecked, { keepPv: true, retried: true });
  },

  // 🔴 R915 第二段 —— 老板看过预览、点「确认导入」才真正落库（`confirm:true`）。
  //   ⚠️ 覆盖二次确认（R913r 的弹窗）**保留不动**：预览卡是"先看",弹窗是"最后一道闸"。
  //     两道都留不是重复 —— 预览卡说的是"你想导的这张表长什么样"，
  //     弹窗说的是"点下去的那一刻，库里这些行会消失"。后者不可逆，必须单独点头。
  //   🔴 R981：粘贴文字通道已下线 ⇒ 本方法只做单通道分发（选文件确认 = onMenuConfirmFile）。
  async onMenuConfirm() {
    if (this.data.importBusy || this.data.pvBusy || this._confirming) return;
    if (!this.data.pv) return;
    if (this._pendingFileID || this._pendingFileB64) return this.onMenuConfirmFile();
    this.setData({ importErrText: TERMS.card.menuImportFail });
  },
  // 🔴 R980（P1-5）/ R981：导入前最后一道闸（区间重叠判据来自云端 `existing`，
  //   见 importSalesBill::fetchExistingRange；跨月区间部分重叠也能拦住）。
  async _confirmCoverIfNeeded(rowsN) {
    const ex = this._lastPvCover;
    if (!ex || Number(ex.rows) <= 0) return true;
    const period = ex.from && ex.to
      ? (ex.from === ex.to ? ex.from : ex.from + ' 至 ' + ex.to) : '这段时间';
    return new Promise((res2) => wx.showModal({
      title: TERMS.card.menuCoverTitle,
      content: (TERMS.card.menuCoverBody
        .replace('{d}', period)
        .replace('{n}', String(ex.rows))
        .replace('{m}', String(rowsN || '')))
        + (ex.partial && ex.from && ex.to
          ? ('\n' + String(TERMS.card.menuCoverLonger || '').replace('{a}', ex.from).replace('{b}', ex.to))
          : ''),
      confirmText: TERMS.card.menuCoverOk,
      cancelText: TERMS.card.menuCoverCancel,
      success: (r2) => res2(!!r2.confirm), fail: () => res2(false),
    }));
  },
  // 🔴 R980（P1-6）：落库回执的可见降级 —— pruneFailed>0 可能残留旧行致销量翻倍，
  //   nonInt / zeroAmountQty 会让老板看不懂「为什么份数/毛利对不上」，必须如实说出。
  _importReceiptText(res) {
    const parts = [];
    if (res && Number(res.pruneFailed) > 0) {
      parts.push(String(TERMS.card.menuReceiptPruneFailed).replace('{n}', String(res.pruneFailed)));
    }
    if (res && Number(res.nonInt) > 0) {
      parts.push(String(TERMS.card.menuReceiptNonInt).replace('{n}', String(res.nonInt)));
    }
    if (res && Number(res.zeroAmountQty) > 0) {
      parts.push(String(TERMS.card.menuReceiptZeroAmt).replace('{n}', String(res.zeroAmountQty)));
    }
    return parts.join(' ');
  },
  // 兜底：从微信聊天/文件传输助手里选一张表（文件通道同外卖页，上传后直接 confirm 落库）
  async onMenuChooseFile() {
    if (this.data.importBusy || this.data.pvBusy || this._picking) return;
    this._picking = true;   // R984：选文件单飞 —— 没解析完又点/连点都进不来
    let file;
    try {
      // 🔴 R981：改回调式（不再直接 await wx.chooseMessageFile）——若某基础库不返回 Promise，
      //   await 得到 undefined ⇒ 读 tempFiles 抛 TypeError ⇒ 被下面 catch 当成「用户取消」
      //   静默吞掉 = 真机「点了没反应」。
      const res = await new Promise((resolve, reject) => {
        wx.chooseMessageFile({
          count: 1, type: 'file', extension: ['xlsx', 'csv', 'xls'],
          success: (r) => resolve(r),
          fail: (e) => reject(e || {}),
        });
      });
      file = res && res.tempFiles && res.tempFiles[0];
    } catch (e) {
      this._picking = false;
      // 用户取消 ≠ 业务失败（R712 同宗：不弹"系统异常"）；其它失败要说话，不许静默
      if (!/cancel/i.test(String((e && e.errMsg) || ''))) {
        this.setData({ importErrText: TERMS.card.menuPickFail }, () => { this._scrollToFeedback(); });
      }
      return;
    }
    this._picking = false;
    if (!file) return;
    // 🔴 R913x：大文件预检 —— 上传卡死是本次真机报障的主因之一，超限直接提示另存 csv / 用折叠区整理方法
    const sizeMb = (Number(file.size) || 0) / 1024 / 1024;
    if (sizeMb > 10) {
      wx.showModal({ title: TERMS.card.menuFileTooBigTitle, content: TERMS.card.menuFileTooBigBody,
        showCancel: false, confirmText: TERMS.buttons.gotIt });
      return;
    }
    // R984：选定新表就作废旧表的暂存/预览 —— 防止在新表读取期间点到旧表的「确认导入」
    this._pendingFileID = null;
    this._pendingFileB64 = null;
    this._lastPvCover = null;
    this.setData({ importBusy: true, importErrText: '', importReceiptText: '' });
    wx.showLoading({ title: TERMS.ui.loading, mask: true });
    try {
      // 🔴 R983：优先 base64 直传（不依赖云存储桶 —— 预览/体验版连的 btest 环境没有存储桶，
      //   uploadFile 必报 STORAGE_BUCKET_NOT_FOUND，导致所有文件都「导入失败」）。
      //   文件 ≤ 800KB 时直接读成 base64 随 importSalesBill 传；超过才回落到云存储上传。
      const B64_MAX = 800 * 1024;
      if ((Number(file.size) || 0) <= B64_MAX && wx.getFileSystemManager) {
        let b64 = '';
        try {
          b64 = await new Promise((resolve, reject) => {
            wx.getFileSystemManager().readFile({
              filePath: file.path, encoding: 'base64',
              success: (r2) => resolve((r2 && r2.data) || ''),
              fail: (e2) => reject(e2 || {}),
            });
          });
        } catch (e2) { b64 = ''; }
        if (b64) {
          if (this._alive === false) { wx.hideLoading(); return; }
          this._pendingFileB64 = b64;
          this._pendingFileID = null;
          this.setData({ importBusy: false });
          await this._runPreview({ fileBase64: b64, platform: 'pos' }, null);
          wx.hideLoading();
          if (this.data.pv && !this.data.pvErrText) {
            wx.showToast({ title: TERMS.card.menuPvReady, icon: 'none', duration: 1600 });
          }
          return;
        }
      }
      const sid = String((getApp().globalData && getApp().globalData.shop_id) || 'NOSHOP');
      // 🔴 R913x：文件名清洗 —— 聊天里发来的文件名常含空格/括号/逗号，直接拼进 cloudPath 会让上传失败或卡住
      // 🔴 R982：干脆**不再把原文件名拼进 cloudPath**（聊天转发来的名字常带长中文 + 时间戳 + 随机串，
      //   是上传失败 / 排障误导的隐患）。云端只看文件内容、不看名字，所以用纯 ASCII 短名即可。
      const extM = String(file.name || '').match(/\.([A-Za-z0-9]+)$/);
      const ext = (extM && /^(xlsx|xls|csv)$/i.test(extM[1])) ? extM[1].toLowerCase() : 'xlsx';
      const cloudPath = 'sales_bills/' + sid + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext;
      // 🔴 R913x：上传加 30s 超时 —— 原来无超时，网络不好时永久转圈（用户只能退出，退出就撞上面的系统异常）
      const up = await Promise.race([
        wx.cloud.uploadFile({ cloudPath, filePath: file.path }),
        new Promise((_, rej) => setTimeout(() => rej({ msg: TERMS.card.menuUploadTimeout }), 30000)),
      ]);
      if (this._alive === false) { wx.hideLoading(); return; }   // 页面已卸载 ⇒ 不许再 setData
      // 🔴 R915：选文件通道也走预览 —— 上传后先 `confirm=false` 拿预览，不直接落库。
      //   两条通道口径必须一致（用户不该因为"选了文件"就少看一眼）。
      //   文件已上传（有 fileID），确认时直接复用它，**不重复上传**。
      this._pendingFileID = up.fileID;
      this._pendingFileB64 = null;
      // 🔴 R981：loading 一直盖到预览回来 —— 识别那几秒老板眼前有「加载中」，
      //   不再像原来 hideLoading 后干等（按钮又被禁用）= 体感没反应。
      this.setData({ importBusy: false });
      await this._runPreview({ fileID: up.fileID, platform: 'pos' }, null);
      wx.hideLoading();
      // R981b：预览成功补一声轻提示 —— 即使极端情况下滚动没落到位，也能感知「表读出来了」
      if (this.data.pv && !this.data.pvErrText) {
        wx.showToast({ title: TERMS.card.menuPvReady, icon: 'none', duration: 1600 });
      }
      return;
    } catch (err) {
      wx.hideLoading();
      // R982：上传/预览异常不许再冒充「没认出这张表」（老文案把网络失败说成表格式不对，老板会去改表）；
      //   原始 errMsg 在非正式版弹出来，便于真机排查。
      const msg = (err && err.msg) || TERMS.card.menuUploadFail;
      try {
        console.error('[dishreview] onMenuChooseFile fail:', (err && (err.errMsg || err.message)) || err);
        const envVersion = (wx.getAccountInfoSync && wx.getAccountInfoSync().miniProgram.envVersion) || 'release';
        if (envVersion !== 'release' && err && err.errMsg && !err.msg) {
          wx.showModal({ title: '导入失败（调试信息）', content: String(err.errMsg).slice(0, 300), showCancel: false });
        }
      } catch (ignore) { /* 调试弹窗失败不影响主流程 */ }
      this.setData({ importBusy: false, importErrText: msg },
        () => { this._scrollToFeedback(); });
    }
  },
  // 🔴 R915：选文件通道的「确认导入」（复用已上传的 fileID，不重复上传）
  async onMenuConfirmFile() {
    if (this.data.importBusy || this.data.pvBusy || this._confirming) return;
    if (!this.data.pv) return;              // R984：没有预览卡就不许直接落库
    const fileID = this._pendingFileID;
    const fileB64 = this._pendingFileB64;
    if (!fileID && !fileB64) { this.setData({ importErrText: TERMS.card.menuImportFail }); return; }
    // R984：无日期表必须在预览里选好时段（默认本月，可改）；时段非法不允许点确认
    const pvNow = this.data.pv || {};
    let manual = null;
    if (pvNow.needPeriod) {
      const pf = String(pvNow.periodFrom || '');
      const pt = String(pvNow.periodTo || '');
      if (!pf || !pt || pf > pt) {
        this.setData({ 'pv.periodErr': TERMS.card.menuPvPeriodInvalid, 'pv.canGo': false });
        return;
      }
      manual = { manualFrom: pf, manualTo: pt };
    }
    this._confirming = true;                // 同步上锁：连点「确认导入」只会落库一次
    try {
      // 🔴 R980（P1-5）/ R981：覆盖二次确认（云端 existing 区间重叠判据）
      if (!await this._confirmCoverIfNeeded(this._lastPvRowsN)) return;
      this.setData({ importBusy: true, importErrText: '', importReceiptText: '' });
      wx.showLoading({ title: TERMS.ui.loading, mask: true });
      const payload = fileB64
        ? { fileBase64: fileB64, platform: 'pos', confirm: true }
        : { fileID: fileID, platform: 'pos', confirm: true };
      if (manual) { payload.manualFrom = manual.manualFrom; payload.manualTo = manual.manualTo; }
      const res = await api.call('importSalesBill', payload);
      if (this._alive === false) { wx.hideLoading(); return; }
      wx.hideLoading();
      // 🔴 AUDIT-G1：diagnosis / 无 written ⇒ 一行没进，绝不报成功
      if (!res || res.diagnosis || typeof res.written !== 'number') {
        this.setData({ importBusy: false, importErrText: TERMS.card.menuImportFail }, () => { this._scrollToFeedback(); });
        return;
      }
      // 🔴 R916：导完保持导入区展开 + **不清空已选文件提示**，
      //   让屏幕不位移、老板想重导还看得见刚才那张表。
      this.setData({
        importBusy: false, importFileID: '', pv: null, pvErrText: '',
        importDoneText: String(TERMS.card.menuImportDone).replace('{n}', String(res.written)),
        importReceiptText: this._importReceiptText(res),   // R980（P1-6）
        menuImportOpen: true,          // R916：导完保持展开（不收 ⇒ 界面不位移）
        showResults: true,             // R926d：刚导完直接给他看结果（不用再点一次）
      }, () => { this._scrollToFeedback(); });
      this._pendingFileID = null;
      this._pendingFileB64 = null;
      await this.load();
    } catch (err) {
      wx.hideLoading();
      this.setData({ importBusy: false, importErrText: (err && err.msg) || TERMS.card.menuImportFail }, () => { this._scrollToFeedback(); });
    } finally {
      this._confirming = false;
    }
  },
  // 二次导入（已导过时底部那颗「补导销量表」）：就地展开同一块导入区，不跳外卖页。
  // 🔴 R926g（李老师真机截图：底部「已导入账单」区的「导入新销量表」点了没反应）：
  //   这个按钮在**页面底部**，展开的导入区在**页面顶部**（wxml 第 48 行）⇒
  //   setData 确实生效了，但视口没动，老板什么都看不见 = 体感"没反应"。
  //   ⇒ 展开后滚到导入区（给 textarea 一个 id 做锚点），让动作有可见反馈。
  toggleMenuImport() {
    const open = !this.data.menuImportOpen;
    this.setData({ menuImportOpen: open }, () => {
      if (open) {
        wx.pageScrollTo({ selector: '#menuImportAnchor', duration: 250, fail: () => {} });
      }
    });
  },
  // ⚠️ 兼容旧深链/守卫：goImport 不再跳走，改为就地展开（R913i）
  goImport() { this.setData({ menuImportOpen: true }); },

  // 🔴 R926i：账单明细默认收起 —— 22 条（或 200 条）不必逐条刷屏
  toggleBillsList() { this.setData({ billsOpen: !this.data.billsOpen }); },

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
      this.setData({ undoClearRows: 0, reviewUndoLine: '' });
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
      if (clearedN > 0) this.setData({ undoClearRows: clearedN,
        reviewUndoLine: String(TERMS.card.reviewUndoLine).replace('{n}', String(clearedN)) });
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
  toggleGuide() { this.setData({ guideOpen: !this.data.guideOpen }); },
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
    this.setData({ 'quadrant.allRows': out }, () => this.applyQtFilter());
  },

  // 🔴 R921（三司会诊两家一致）：速查表筛选层。
  //   ⚠️ 只影响**显示**（`qtRows`），不动 `quadrant.allRows` —— 导出仍走全量，
  //      否则"筛了一半就导出"会让老板以为菜少了（导出件是付费交付物，必须完整）。
  //   ⚠️ 两个筛选都是**白名单**式：只看低于阈值时，样本不足/缺卡/待确认**一律不进**
  //      （两家都强调：空值或 0 值被当成低毛利是最坏的错法）。
  applyQtFilter() {
    const q = this.data.quadrant || {};
    const all = q.allRows || [];
    const qk = this.data.qtFilterQuad || '';
    const lowOnly = !!this.data.qtFilterLow;
    // R922：筛选层用**已校验**的 threshold（onThreshold 里已算好），不再自行回落 30
    const th = isFinite(Number(this.data.threshold)) ? Number(this.data.threshold) : 30;

    let list = all;
    if (qk) list = list.filter((r) => r.qKey === qk);
    if (lowOnly) list = list.filter((r) => Rules.isLowMarginRow(r, th));

    // 类目分段标记要重算 —— 筛掉某些行后，原 catFirst 可能落在被筛掉的行上
    let lastCat = null;
    const rows = list.map((r, i) => {
      const catFirst = r.cat !== lastCat;
      lastCat = r.cat;
      return Object.assign({}, r, { idx: i, catFirst });
    });

    // 筛选条件的人话描述（两家都要求「筛选区显示当前条件 + 结果数 + 清除」）
    const parts = [];
    if (qk) {
      const label = { star: '台柱子', traffic: '忙活菜', potential: '潜力菜', cut: '鸡肋菜' }[qk] || qk;
      parts.push('只看' + label);
    }
    if (lowOnly) parts.push('只看低于 ' + th + '%');
    this.setData({
      qtRows: rows,
      qtTotal: all.length,
      qtFilterText: parts.join(' · '),
      qtFiltered: rows.length !== all.length,
    });
  },
  // R877：导出四象限 Excel（付费 scope，与 m3_cards 同一付费墙）。
  // 🔴 R883：改成「3 张表」，对应李老师要的「按象限分组、能打印开会」：
  //   表1 四象限分析 —— 抬头 + 四个区块（每区列该象限的菜/份数/每份毛利/动作）+ 本月结论 + 会后行动清单
  //   表2 数据明细 —— 一菜一行平铺（排序检索、财务二次加工用）
  //   表3 未挂成本卡 —— 找不到成本卡的菜单列（不静默消失，告诉他去建卡）
  // 🔴🔴 R916（李老师：「导出表格 包括四个象限 菜品的处理意义和整改方法 这个要重新依托智库做三司会诊。
  //   我觉得现在给的建议不适合」）：
  //   旧表 1 的「建议动作」是**格级一句话**，同格 20 道菜拿到同一句 = 等于没建议。
  //   两家会诊一致要求改成**逐菜**，每道菜给三件：处境（诊断）· 做什么（动作）· 为什么（意义）。
  //
  //   ⚠️ 死规矩：这三句**全部由已有字段算出**，不许 AI 现编、不许查表编造：
  //     只允许用：销量 / 每份毛利额 / 该组销量中位数 qtyMid / 该组每份毛利额均值 cmMid / 是否低样本。
  //   句式模板固定（见下），所以同一批数据跑两次结论必然一样（可复现、可对账）。
  //
  //   🔴🔴 R916c 修量纲 bug（**钱数错 100 倍**，最严重的一类）：
  //     `allRows` 里的 `cmFen` / `cmMid` 单位都是**分**（cmFen = grossFen/qty，grossFen 是分；
  //     cmMid 由 grossFen 汇总除份数得来，同单位），而这里直接把它们当**元**拼进文案
  //     ⇒ 实际 3.00 元会被印成「每份赚 300 元」。展示一律经 fenYuan() 转元，
  //     且**只用于文案、不参与任何判断**（判断继续用分，避免浮点比较）。
  _rowAdvice(r) {
    const qty = Number(r.qty) || 0;
    const cmFen = Number(r.cmFen) || 0;              // 每份毛利额（分，判断用）
    const cmMidFen = Number(r.cmMid) || 0;           // 同类每份毛利额均值（分，判断用）
    const qtyMid = Number(r.qtyMid) || 0;
    const hiQty = qtyMid > 0 ? qty >= qtyMid : false;
    const hiCm = cmFen >= cmMidFen;
    const lowSample = !!r.lowSample;
    // 展示值（元，保留 2 位）—— 只在这里转一次，三句共用
    const cmYuanText = fenYuan(cmFen).toFixed(2);
    const cmMidYuanText = fenYuan(cmMidFen).toFixed(2);

    // —— 第 1 句：处境（客观描述，只有数字判断，不带观点）——
    const qtyTxt = qtyMid > 0
      ? (hiQty ? '卖 ' + qty + ' 份，高于同类的 ' + Math.round(qtyMid) + ' 份'
               : '卖 ' + qty + ' 份，低于同类的 ' + Math.round(qtyMid) + ' 份')
      : '卖 ' + qty + ' 份';
    const cmTxt = '每份赚 ' + cmYuanText + ' 元' + (cmMidFen > 0
      ? (hiCm ? '，高于同类平均 ' + cmMidYuanText + ' 元' : '，低于同类平均 ' + cmMidYuanText + ' 元')
      : '');
    const diag = qtyTxt + '；' + cmTxt + '。';

    // —— 第 2 句：动作（**只用弱动作**，见会诊裁定 B）——
    //   强动作（涨价/缩份/下架）一律不给：我方只有食材成本，没有人工房租，
    //   也没有连带率/套餐结构 ⇒ 依据不成立（功夫：「看起来确定、实际无法验证的判决」）。
    //
    //   🔴 R916c 修自相矛盾：原写法是「（卖不到 10 份）先观察，暂不做调整。」**再拼上**正常动作
    //     ⇒ 同一格里前后两句打架（先说不做、后面又让他换图改价推菜）。
    //     低样本时**只给观察句**，不给动作 —— 卖 6 份的菜，任何动作的收益都测不出来。
    const k = r.qKey;
    // 🔴 R924：动作与原因**按象限唯一**（与 _quadAdvice 同源，绝不在这里另写一份）
    const qa = this._quadAdvice(k);
    // 低样本例外：只在**这一道**的样本不够时覆盖（同象限其他菜样本可能够）
    if (lowSample) {
      return {
        diag: diag,
        act: '（本月卖不到 ' + LOW_SAMPLE_QTY + ' 份，样本太少）先不动，再看一个月。',
        why: '份数太少，卖好卖差都只是偶然；这时候改价格或改菜单，改对了也证明不了，改错了还添乱。',
      };
    }
    return { diag: diag, act: qa.act, why: qa.why };
  },

  // 🔴 R924（李老师：「处理意见有一个地方集中表述就可以」）：**象限级**动作与原因**单源**。
  //   为什么必须抽出来：真机导出实测——鸡肋菜 6 道，动作与原因各重复 5 遍（一模一样）。
  //   同一个字符串印 6 遍，除了把表撑长、把打印挤爆，没有增加任何信息。
  //   ⇒ 表 1 每格只在「处理方案 / 为什么这样做」两行写一次；逐菜行只留逐菜数据。
  // @returns {{act:string, why:string}}
  _quadAdvice(k) {
    if (k === 'star') {
      return {
        act: '放菜单头版或点单页最显眼处，配清晰实拍图；不打折，可做加料升级款多赚一份。',
        why: '这道菜是店里挣钱的支柱，掉了品质等于砍自己主力。',
      };
    }
    if (k === 'traffic') {
      return {
        act: '挪到菜单中后位、停掉推荐位，观察两周；先确认它不是引流菜或套餐里的菜再动。',
        why: '卖得多但每份赚得少，占着菜单位置和备料精力，先减推荐再谈调整。',
      };
    }
    if (k === 'potential') {
      return {
        act: '换实拍图、改菜名卖点、挪到显眼位置，服务员点单时主动推；连推两周看销量是否起来。',
        why: '每份赚得不少只是没人点，改动呈现的成本最低，起来了就是净增利润。',
      };
    }
    return {
      act: '先挪到菜单末尾、停掉所有推荐资源；连续两周销量仍垫底，再进下架评审。',
      why: '卖得少又赚得少，继续留着占版面；但先确认它不是凑单菜或新品，免得砍错。',
    };
  },

  async onExportQuadrant() {
    if (this.data.exporting) return;
    const q = this.data.quadrant || {};
    const rows = q.allRows || [];
    if (!rows.length) { wx.showToast({ title: '还没有可导出的四象限数据', icon: 'none' }); return; }
    // 🔴 R922（功夫）：阈值非法 ⇒ **拒绝导出**，不静默回落 30。
    //   必须放在最前（连 loading 都不该起）—— 导出件要写「阈值X%」，口径错的文件比没文件更坏。
    const thRes = this.resolveThresholdForExport();
    if (!thRes.ok) {
      wx.showModal({
        content: thRes.reason === 'range'
          ? TERMS.card.exportThresholdRange
          : TERMS.card.exportThresholdBad,
        showCancel: false,
        confirmText: TERMS.buttons.gotIt,
      });
      return;
    }
    this.setData({ exporting: true });
    wx.showLoading({ title: TERMS.card.quadExporting, mask: true });
    try {
      const month = this.data.month || ui.nowMonth();
      // 🔴 R980（P1-3）：默认口径是「全部已导入」（真实首末日见 rangeFrom/rangeTo）。
      //   导出抬头与明细统计列必须写实际数据时段，不能写今天所在自然月（跨月表会被误读）。
      const statPeriod = this.data.month || (
        this.data.rangeFrom && this.data.rangeTo
          ? (this.data.rangeFrom === this.data.rangeTo
            ? this.data.rangeFrom : this.data.rangeFrom + ' 至 ' + this.data.rangeTo)
          : month
      );
      const shopName = (getApp().globalData && getApp().globalData.shop_name) || '本店';

      // ===== 表1：四象限分析（**报表版式**，可打印）=====
      //
      // 🔴 R924（李老师 2026-12-14：「关于四象限菜品的处理意见，我感觉你有一个地方集中表述就可以吧」）：
      //   原 8 列里「建议动作」「调整原因」是**象限级文案**（同格每道菜一模一样）——
      //   真机导出实测：鸡肋菜 6 道，动作与原因各**重复 5 遍**；忙活菜 2 道重复 1 遍。
      //   而「现状诊断」是逐菜算出来的（销量/每份毛利 vs 同类中位数），每道都不同、有信息量。
      //   ⇒ **动作与原因每格只写一次**（合并成一行「处理方案 / 为什么」），逐菜行只留逐菜数据。
      //   ⇒ 列数 8 → **6 列**（菜名/角色/食材毛利率/现状诊断/执行人/完成日期）。
      //      顺带解决打印宽度：原 8 列在 A4 横向里挤成一条条折行。
      // R922：导出路径已过 resolveThresholdForExport 校验 ⇒ 这里取同一份值，不再回落
      const th1 = this.resolveThresholdForExport().value;
      // 🔴 R926（李老师 2026-12-15：「表一 执行人 完成日期 这两列可以不要」+「低于30%那列字数长有点遮挡」）：
      //   ① **去掉执行人 / 完成日期两列** —— 6 列 → 4 列。
      //      这两列系统本来就恒留空（开会手写），却各占 10/12 字符宽；
      //      省下的宽度给「现状诊断」（52 → 62），长句少折一行。
      //   ② **阈值移到列名里写一次**：原每格 `18.18% ⚠低于30%` = 15 字符宽塞进 12 宽列 ⇒ 被遮挡。
      //      改成列名「食材毛利率（⚠=低于30%）」+ 格内只留 `18.18% ⚠` ——
      //      阈值在**整表只出现一次**（跟"处理意见集中表述"同一个道理），格子里不再重复。
      const H = ['菜名', '角色', '食材毛利率（⚠=低于' + th1 + '%）', '现状诊断'];
      const COLS = H.length;
      // R926：4 列（菜名 / 角色 / 食材毛利率 / 现状诊断）
      const P4 = (a, b, c, d) => [
        a == null ? '' : a, b == null ? '' : b, c == null ? '' : c, d == null ? '' : d,
      ];
      const body1 = [];
      // 合并行登记：说明/方案这类**非数据行**横跨整表（数据行绝不合并 —— 保排序筛选）
      const merges1 = [];
      // 横跨整行的一句说明（label + 内容）
      const span = (text, kind) => {
        const r = body1.length;
        body1.push(P4(text == null ? '' : text));
        merges1.push([r, 0, r, COLS - 1]);
        return { row: r, kind: kind || '' };
      };
      // 把一行菜的毛利率折成一句话（走单源判定，不在这里另写口径）
      const marginCell = (r) => {
        const j = Rules.judgeLowMargin(r, th1);
        if (j.state === Rules.STATE.NO_COST) return '缺成本卡';
        if (j.state === Rules.STATE.PENDING) return '成本待确认';
        if (j.state === Rules.STATE.PRICE_ABNORMAL) return '售价异常';
        if (j.state === Rules.STATE.SAMPLE_SHORT) return j.marginPct + '%（样本不足）';
        // R926：阈值已在**列名**写一次 ⇒ 格里只留 `18.18% ⚠`（原「⚠低于30%」15 宽塞 12 宽列被遮挡）
        if (j.below === true) return j.marginPct + '% ⚠';
        return j.marginPct + '%';
      };

      // 抬头（三行 + 空行），表头在第 5 行（0 基 4）——打印时作为重复标题行
      span('菜单分析四象限', 'title');
      span(shopName + ' · ' + statPeriod, 'subtitle');
      span('口径：按已导入的菜品销售表计算（堂食/外卖统计表都算）；订单/结算类账单、团购套餐不纳入，不代表门店整体经营状况', 'note');
      body1.push(P4(''));
      const HEADER_ROW = body1.length;
      body1.push(P4(H[0], H[1], H[2], H[3]));

      // 四个区块（按 cells 顺序：台柱子/忙活菜/潜力菜/鸡肋菜）
      const cellsOrder = ['star', 'traffic', 'potential', 'cut'];
      const cellTitle = {};
      const cellSub = {
        star: TERMS.card.quadStarSub, traffic: TERMS.card.quadTrafficSub,
        potential: TERMS.card.quadPotentialSub, cut: TERMS.card.quadCutSub,
      };
      (q.cells || []).forEach((c) => {
        cellTitle[c.key] = c.title + '（' + c.count + ' 道）— ' + (cellSub[c.key] || '');
      });

      // 🔴 R924（李老师：「四象限菜品的处理方案，是不是有优化的空间」）：
      //   ① **每个象限都要有逐菜行** —— 原 focusPool = cut10+potential3+traffic2 **不含 star**，
      //      真机导出实测：台柱子 4 道**一道菜名都没有**（最挣钱的格反而看不到）。
      //   ② 选哪几道、按什么顺序看，改成**每格各自该看的顺序**（原先是按传入顺序取前 N）：
      //      台柱子 → 贡献毛利额降序（最挣钱先保住）
      //      忙活菜 → 销量降序（卖最多又赚最少的，先动它）
      //      潜力菜 → 每份毛利降序（每份最赚却没人点的，先推）
      //      鸡肋菜 → 贡献毛利额升序（最拖后腿的先看）
      //   ③ 上限按格给（total 仍封顶，防 200 道菜打印成书）
      const FOCUS_CAP = { star: 5, traffic: 5, potential: 5, cut: 10 };
      const FOCUS_TOTAL = 25;
      const pickKey = {
        star: (r) => -Number(r.grossFen || 0),
        traffic: (r) => -Number(r.qty || 0),
        potential: (r) => -Number(r.cmFen || 0),
        cut: (r) => Number(r.grossFen || 0),
      };
      const picked = {};
      let budget = FOCUS_TOTAL;
      cellsOrder.forEach((k) => {
        const list = rows.filter((r) => r.qKey === k);
        const want = Math.min(FOCUS_CAP[k] || 0, budget);
        picked[k] = list.slice().sort((a, b) => pickKey[k](a) - pickKey[k](b)).slice(0, want);
        budget -= picked[k].length;
      });

      cellsOrder.forEach((k) => {
        const list = rows.filter((r) => r.qKey === k);
        // 🔴 R883：空象限也要占一块 —— 开会时老板会问「潜力菜呢？」，直接消失会让人以为漏了。
        span('【' + (cellTitle[k] || k) + '】', 'block');
        if (!list.length) {
          span('（本象限暂无菜品）', 'note');
          body1.push(P4(''));
          return;
        }
        // ① 处理方案与原因：**本格只写一次**（同格逐菜相同，重复 N 遍只是噪音）
        const g = this._quadAdvice(k);
        span('处理方案：' + g.act, 'advice');
        span('为什么这样做：' + g.why, 'advice');
        // ② 逐菜行：只放**逐菜不同**的数据（诊断是算出来的，每道都不一样）
        const focus = picked[k] || [];
        focus.forEach((r) => {
          const ad = this._rowAdvice(r);
          body1.push(P4(r.name, r.qLabel, marginCell(r), ad.diag));
        });
        // ③ 其余只给统计 —— 明写"没给逐菜"，不许假装覆盖全部
        const rest = list.length - focus.length;
        if (rest > 0) span('本格另有 ' + rest + ' 道未逐条列出（明细见第 2 张表）', 'note');
        body1.push(P4(''));
      });
      // ===== 表1 尾：盲区与结论（每句都写前提，不下无条件断言）=====
      // 🔴 R913h（三家一致：不交代盲区的结论是有缺陷的结论）
      const unCnt = (this.data.unmatched || []).length;
      const ncCnt = Number((q && q.noCostCount) || 0);
      if (unCnt || ncCnt) {
        span('数据范围说明（哪些菜没算进来）', 'block');
        const parts = [];
        if (unCnt) parts.push(unCnt + ' 道菜名对不上成本卡');
        if (ncCnt) parts.push(ncCnt + ' 道有成本卡但原料未填价');
        span('另有 ' + parts.join('、') + '，均未纳入本次分析 —— 四象限只覆盖已算全成本的菜。', 'note');
        if (unCnt) span('菜名对不上成本卡的那 ' + unCnt + ' 道，明细见第 3 张表。', 'note');
        if (ncCnt) span('原料未填价的那 ' + ncCnt + ' 道，去成本卡把原料单价补齐后重算。', 'note');
        body1.push(P4(''));
      }
      // 🔴 R916（豆包死口径）：开头统计结论必须带前提，**严禁无条件的主动主推或砍菜断言**。
      span('本月结论', 'block');
      const total = q.total || rows.length;
      const cnt = (k) => rows.filter((r) => r.qKey === k).length;
      span('共 ' + total + ' 道菜参与分析；'
        + TERMS.card.quadStar + ' ' + cnt('star') + ' 道、'
        + TERMS.card.quadTraffic + ' ' + cnt('traffic') + ' 道、'
        + TERMS.card.quadPotential + ' ' + cnt('potential') + ' 道、'
        + TERMS.card.quadCut + ' ' + cnt('cut') + ' 道。', 'note');
      const lowRows = rows.filter((r) => r.lowSample);
      if (lowRows.length) {
        span('其中 ' + lowRows.length + ' 道本月卖出不到 ' + LOW_SAMPLE_QTY
          + ' 份，样本太少，分类仅供参考，不要按此做调整。', 'note');
      }
      span(TERMS.card.quadCantKnow, 'note');
      span(TERMS.card.quadBasisWeak, 'note');
      span('数据口径：每份毛利 = 销售额 ÷ 份数 − 成本卡每份成本；食材毛利率 = 每份毛利 ÷ 售价，'
        + '只扣食材、不含人工房租。分界线为该组销量中位数、每份毛利额加权平均。', 'note');

      // 🔴 R924：把**版式信息**一并交给云端 —— 列宽、自动换行、合并行、打印设置
      //   必须在生成 xlsx 时写进文件（SheetJS 社区版写不了样式 ⇒ 已换 exceljs）。
      //   headerRow = 表头所在行（0 基），云端据此冻结窗格 + 设置打印重复标题行。
      const s1 = {
        header: H,
        rows: body1,
        // ⚠️ 表 1 的表头**已经在 body1 里**（前面还有标题/口径行）⇒ 明示云端别再插一次，
        //    否则导出两个表头（真机验收实测过）。
        headerInRows: true,
        merges: merges1,
        headerRow: HEADER_ROW,
        // R926：4 列（去掉执行人/完成日期）⇒ 省下的 22 宽给「现状诊断」(52→62)
        //   与「食材毛利率」(12→22，容得下 `18.18% ⚠` 与 `成本待确认`)。
        widths: [24, 8, 22, 62],           // 合计 116 字符（A4 横向），与改动前同宽
        wrapCols: [3],                      // 只对「现状诊断」自动换行
        titleRows: [0, 1],                  // 抬头两行加粗放大
        blockRows: ['block'],
      };

      // ===== 表2：数据明细（一菜一行，全量平铺）=====
      // 🔴 R921（三司会诊两家共同要求）：
      //   ① 新增两列「食材毛利率(%)」与「低毛利关注(阈值X%)」—— 页面能看到的结论，导出必须能复现。
      //   ② 「建议动作」从**长句**改成**短标签逐行重复**（保持头版/调整位置/放头版/先观察）。
      //      两家都否掉了"同组只第一行写、其余留空"：Excel 排序/筛选后空行会被读成"没有建议"。
      //      短标签逐行重复 ⇒ 每行自包含，排序后任何一行单独拿出来都看得懂。
      //   ③ 判定**全部走 utils/dishReviewRules.js 单源**，不在这里另写一套（否则口径迟早漂移）。
      //   ④ 阈值列名里带实际值（豆包方案）：`低毛利关注(阈值35%)`，一眼能核对按什么标准判的。
      // R922：同上，取已校验值
      const thForExport = this.resolveThresholdForExport().value;
      const thCol = '低毛利关注(阈值' + thForExport + '%)';
      const s2 = {
        header: ['类目', '菜名', '角色', '份数', '每份毛利(元)', '食材毛利率(%)', thCol, '建议动作', '调整优先级', '备注', '统计时段', '说明'],
        rows: rows.map((r) => {
          const j = Rules.judgeLowMargin(r, thForExport);
          return [
            // 🔴 R923（打印验收抓到）：`r.cmText` 是**格式化字符串**「38.31」⇒ 导出后 Excel 里
            //   是文本，排不了序、求不了和。改用 fenYuan(cmFen) 的**真数字**（同一换算单源），
            //   单元格格式由 Excel 自己决定，财务二次加工才真正可用。
            r.cat, r.name, r.qLabel, r.qty, fenYuan(r.cmFen),
            // 毛利率：算不出就留空（不写 0 —— 写 0 会变成"极高毛利"，比空更坏）
            j.marginPct == null ? '' : j.marginPct,
            Rules.belowText(r, thForExport),
            // 短标签逐行重复；样本不足/缺卡/待确认会自动变成对应状态词，不打正常动作
            Rules.actionLabel(r),
            ({ star: '低', traffic: '中', potential: '中', cut: '高' })[r.qKey] || '',
            // 备注列只放**已知的客观限制**，不放主观判断
            (r.lowSample ? '本月卖不到 ' + LOW_SAMPLE_QTY + ' 份，样本不足，仅供参考' : ''),
            statPeriod, '按已导入表；订单/团购不纳入',
          ];
        }),
        // 🔴 R924：数据表**不合并单元格**（合并会破坏排序/筛选/复制）——
        //   靠列宽 + 只对长文本列自动换行来保证「字多也看得全」。
        headerRow: 0,
        // R925：「说明」列 22→24 —— 内容是固定的「仅堂食；外卖/团购不纳入」= 23 字符宽，
        //   22 宽会被折成 2 行，白占打印高度。
        // R925：「低毛利关注(阈值30%)」表头 19 字符宽 ⇒ 列宽给 19，表头才一行
        // R980（P1-3）：统计时段列 10→22（放真实首末日），与备注/说明一起允许折行
        widths: [14, 20, 8, 8, 12, 13, 19, 12, 10, 26, 22, 24],
        wrapCols: [9, 10, 11],       // 备注 / 统计时段 / 说明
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

  // 🔴 R921（三司会诊两家一致）：象限卡片的「还有 N 道」→ **带象限预设**跳到速查表。
  //   为什么不再只是"滚过去"：两家都指出，落到 200 行未筛选的全量表里等于让老板自己找。
  //   豆包原话：「点过去后，速查表应自动只显示该象限，而不是让老板在全量表里自己找。」
  //   ⚠️ 卡片上的 N 与跳转后的条数必须用**同一个**计算（两家都强调），否则对不上。
  gotoQuadTable(e) {
    const qk = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.qk) || '';
    const patch = { quadTableOpen: true };
    if (qk) patch.qtFilterQuad = qk;
    // ⚠️ 必须回调里 applyQtFilter()：只 setData 不重算 ⇒ `qtRows` 还是上一次的结果，
    //   表现为"点了还有 N 道、跳过去还是全部菜"（本轮实测踩到：fq='cut' 但 qtRows=13）。
    this.setData(patch, () => {
      this.applyQtFilter();
      wx.pageScrollTo({ selector: '#quadtable', duration: 200 });
    });
  },

  // 🔴 R922（豆包要求）：老板点了「这道菜用哪张成本卡」⇒ 落映射（`saveDishMapping`）。
  //   为什么走云函数而不是本地记：`shop_dish_mapping` 客户端零直连（仅管理端可读写），
  //   且 `getDishReview` 读侧**先查映射再按菜名匹配** ⇒ 落了映射，下个月自动用这张卡。
  //   ⚠️ platform 传 'pos'：本页只吃堂食行，映射也应按渠道限定，不污染外卖。
  //   ⚠️ 成功后**重跑预览**（不猜结果）—— 让老板当场看到歧义消失、匹配数变化。
  async onPickCard(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const name = String(ds.name || '');
    const code = String(ds.code || '');
    if (!name || !code) return;
    if (this._pickingCard) return;          // 防连点
    this._pickingCard = true;
    wx.showLoading({ title: TERMS.ui.savingNow, mask: true });
    try {
      const r = await api.call('saveDishMapping', {
        dish_key: name, card_code: code, platform: 'pos',
      });
      wx.hideLoading();
      if (!r || (r.code && r.code !== 'SUCCESS')) {
        wx.showToast({ title: TERMS.card.menuPvPickFail, icon: 'none' });
        this._pickingCard = false;
        return;
      }
      // 记住本次选择（供重跑预览时回显"已选"）
      this._ambPicked = this._ambPicked || {};
      this._ambPicked[name] = code;
      wx.showToast({ title: TERMS.card.menuPvPickOk, icon: 'none' });
      // 重跑预览：映射已生效 ⇒ 歧义应消失或减少（不本地伪造结果）
      if (this._lastPvCall) await this._runPreview(this._lastPvCall, this._lastPvChecked);
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: TERMS.card.menuPvPickFail, icon: 'none' });
    }
    this._pickingCard = false;
  },

  // 筛选：按象限（再点一次取消）
  onFilterQuad(e) {
    const qk = (e.currentTarget.dataset.qk) || '';
    this.setData({ qtFilterQuad: this.data.qtFilterQuad === qk ? '' : qk }, () => this.applyQtFilter());
  },

  // 筛选：只看低于阈值（两家都要求：样本不足/缺卡/待确认**不得**被筛进来）
  onFilterLow() {
    this.setData({ qtFilterLow: !this.data.qtFilterLow }, () => this.applyQtFilter());
  },

  // 一键清除筛选
  onClearQtFilter() {
    this.setData({ qtFilterQuad: '', qtFilterLow: false }, () => this.applyQtFilter());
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

  // 🔴 R922（功夫指出）：导出前必须校验阈值，**不许静默回落 30**。
  //   原写法 `Number(this.data.thresholdInput) || 30` 有两个坑：
  //     ① 输入框清空 ⇒ `Number('')` = 0 ⇒ `0 || 30` = 30 ⇒ 老板以为按 30 导，其实他没填；
  //     ② 输入 `abc` ⇒ NaN ⇒ 同样回落 30 ⇒ 文件名写「阈值30%」，而他以为填的是别的。
  //   ⇒ 改成：非法就**明确拒绝**并说清为什么，让他改完再导（导出件是付费交付物，不能带错口径）。
  // @returns {{ok:boolean, value:number, reason:string}}
  resolveThresholdForExport() {
    const raw = String(this.data.thresholdInput == null ? '' : this.data.thresholdInput).trim();
    if (!raw) return { ok: false, value: NaN, reason: 'empty' };
    const n = Number(raw);
    if (!isFinite(n)) return { ok: false, value: NaN, reason: 'nan' };
    if (n < 0 || n > 100) return { ok: false, value: n, reason: 'range' };
    return { ok: true, value: n, reason: '' };
  },

  markRows() {
    const th = this.data.threshold;
    // 🔴🔴 R916（李老师 2026-12-14：「阈值从 30 调到 35，在出来四象限的情况下再改貌似没有反应」）
    //   页面桩实测（`review/evidence/probe_r916_threshold_stub.js`）三个缺陷叠加：
    //   ① **`dineIn` 的 below 是死字段**：R913c 把堂食榜从页面删了，这里还在给人无用的
    //      `dineIn.map(...below)` 打标 —— 而 wxml 里 `dineIn` 零引用。看着像"干了活"，其实屏幕上没人看。
    //   ② **`quadrant.cells[].items` 只含前 3 道**（见 buildQuadrant `list.slice(0, 3)`）
    //      ⇒ 一格 20 道菜时，只有前 3 道能标红，第 4 道起**永远标不出来**。
    //      老板改阈值盯着第 7 道看 ⇒ 没反应 ⇒ 正是他的原话。
    //   ③ **全量速查表（`quadrant.allRows`）根本没有 below 字段** ⇒ 那张表永远不标红。
    //   修法：把 below 打标从「只打 cells.items」扩到**三个出口都打**：
    //      cells.items（格内前 3）+ cells.allItems（格内全部，供展开）
    //      + allRows（速查表全部行）+ dineIn（保留，另页/导出可能用）
    //   另外 ④ 免费档 `marginPct == null` 时 `null < th` 在 JS 里等于 `0 < th` = true
    //      ⇒ 整页假红。老代码 dineIn 那行就是裸比较（`x.marginPct < th`）—— 这里一并堵上。
    const belowOf = (v) => v != null && Number(v) < th;      // null/undefined 一律不标红
    const dineIn = this.data.dineIn.map((x) => Object.assign({}, x, { below: belowOf(x.marginPct) }));
    // 🔴 R919：外卖榜已从本页移除 ⇒ 不再给外卖行打标红（`takeaway` 恒为 null，保留 setData 兼容）。
    // 🔴 R913c（李老师：毛利率标红阈值要留）：堂食榜删了，但标红能力必须留住 ——
    //   落到四象限格内每道菜上：marginPct < 老板设的阈值 ⇒ 菜名标红。
    //   免费档不下发 marginPct（A8 红线）⇒ 该字段为 null，自然不标红（belowOf 已兜）。
    const quad = this.data.quadrant;
    let quadrant = quad;
    if (quad && quad.cells) {
      const marked = quad.cells.map((c) => Object.assign({}, c, {
        items: (c.items || []).map((it) => Object.assign({}, it, { below: belowOf(it.marginPct) })),
        // 🔴 R921：`allItems` 已删（死数据，wxml 零引用）。这里不再给它打标。
      }));
      // R916 ②：速查表逐行标红 —— 这是老板"改完阈值想看哪道变了"最常盯的那张表
      const allRows = (quad.allRows || []).map((r) => Object.assign({}, r, { below: belowOf(r.marginPct) }));
      const redN = allRows.filter((r) => r.below).length;
      // 🔴 R920：格内标红数 vs 全量标红数 —— 四象限每格只列前 3 道，
      //   超出 3 道的标红菜在格内**根本看不见**。实测：改 30→35 时 redCount 3→4，
      //   但格内标红恒为 3 ⇒ 老板只看到数字变、格子颜色没变 ⇒ 以为功能坏了。
      //   ⇒ 两者不等时补一句"其余在速查表里"。
      const cellRedN = marked.reduce((s, c) => s + (c.items || []).filter((i) => i.below).length, 0);
      const thMoreHint = redN > cellRedN ? TERMS.card.reviewThresholdMore : '';
      quadrant = Object.assign({}, quad, {
        cells: marked,
        allRows,
        // R916 ⑤：改完阈值必须**看得见变了几个**——否则"改完数不知道哪里有变化"（他的原话）
        thresholdText: String(TERMS.card.reviewThresholdCount)
          .replace('{n}', String(redN)).replace('{t}', String(th)),
        thresholdMore: thMoreHint,
        redCount: redN,
      });
    }
    // 🔴 R919：只回写堂食与四象限（外卖榜已移除，不再 setData takeaway）
    this.setData({ dineIn, quadrant });
  },

  // 🔴 R926d/R926f：首屏二选一 —— 看结果 / 回二选一。
  onShowResults() { this.setData({ showResults: true }); },
  // R926f：老板看完结果想换一批数据 ⇒ 回到二选一（不直接展开导入区，让他自己选）
  onBackToChoice() { this.setData({ showResults: false }); },

  // 「去映射」= 去建缺失的成本卡（未匹配菜品没有对应卡 ⇒ 建了卡即自动匹配）
  goMap() { wx.navigateTo({ url: '/subpkg/biz/card/index' }); },
  // 🔴 R1017：进入独立「原料消耗明细」报表页（沿用本页当前期间口径）
  goMaterialUsage() {
    const m = this.data.month || '';
    wx.navigateTo({ url: '/pages/m3/materialusage/index' + (m ? ('?month=' + encodeURIComponent(m)) : '') });
  },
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
    // 🔴 R980（P0-2 审计修复）：cardOptions 是**菜名字符串数组**（loadCards 里 codes.map(cc => name)），
    //   原写法再取 `.name` ⇒ itemList 全是 undefined，这是本页唯一的「去关联」入口，等于完全不可用。
    const cards = (this.data.cardOptions || []).slice(0, MAX);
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
