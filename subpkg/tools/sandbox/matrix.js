// subpkg/tools/sandbox/matrix.js —— M2 G1 场景矩阵生成器（2026-10-11 改造）
//
// ⚠️ 计算下沉（铁律不变）：每一行的测算全部由云函数 calcSandbox 算（经新增 matrix action 批量调），
//   本页只做「维度组合 → assembleItems 装配 clean 参数 → 整批送云 → 展示分整数」。
//   前端不编任何保本/摊销/占比公式：占比等展示量要么取自引擎出参，要么是两个已返回数值的简单比值（展示用）。
//
// ⚠️ 免费引流：本页矩阵与导出均免费（G4 李老师拍板），不触发付费墙、不要求先开店铺。
const api = require('../../../utils/api.js');
// R411：金额展示单源（万/元口径与小数位只在这里定，页面不许再各写一份）
const MoneyFmt = require('../../../utils/moneyFmt.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// 🔴 R550：种子契约单源（首页写、本页读）；字段映射不在此另写一份。
const matrixSeed = require('../../../utils/matrixSeed.js');
const {
  BIZ_PRESETS, CITY_COEF, assembleItems, resolveBuild, findPreset, bizKeyOfPreset,
  // R297：全局开店投入的年限兜底（与云端 indicatorRef 同口径，不再硬写 1）
  BUILD_DEFAULT_YEARS, buildYearsOf, cashBreakeven,
  // 🔴 R558：水电费率推导（反算 + 夹带 [2,15]）唯一入口；🔴 R953/R993：半变动固定段与变动段单源
  energyFeeRate, energyFixedBaseYuan, ENERGY_VC_PCT } = require('../../../utils/bizPreset.js');
const { deliver } = require('../../../utils/exportFile.js');
// 🔴 R299：出参 `truncated` 的可见降级（单源）
const dh = require('../../../utils/dataHealth.js');
// 🔴 R325：开店现金需求（装修/押金/预付/设备/货款）+ 周转金能撑几个月
const OpenCash = require('../../../utils/openCash.js');
// 🔴 R595：金额可读性判定（只判定、不改数）—— 与 M1/M3/库存/资产同一套口径
const AmountInput = require('../../../utils/amountInput.js');

const M = TERMS.matrix;

// 🔴 round279 · 模板替换（术语单源：文案在 terms.js，数字在此填，避免 wxml 里拼字符串）
function round1Of(n) {
  const v = Number(n);
  return isFinite(v) ? Math.round(v * 10 + 1e-9) / 10 : null;
}

function fmt(tpl, map) {
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (map[k] != null ? map[k] : ''));
}
// 🔴 R989：进店人数一格一个数 —— 保本行（targetYuan=0）出保本人数，目标行出目标人数。
//   不再每行同时塞「保本 / 目标」两行，也不把人数放到营收之前（层层递进：先营业额、后进店人数）。
function guestsCellOf(x, T, avg) {
  if (!(Number(avg) > 0)) return T.guestsEmptyCell || '';
  const isTarget = Number(x.targetYuan) > 0;
  const txt = isTarget ? x.guestsTargetText : x.guestsText;
  if (!txt) return T.guestsEmptyCell || '';
  return (isTarget ? (T.guestsTargetLbl || '') : (T.guestsBeLbl || '')) + ' ' + txt;
}
// R953：能耗预填文案里的金额带千分位（3,900 而不是 3900）—— 走金额格式化单源 MoneyFmt.groupDigits（R411）
function commaOf(n) {
  return MoneyFmt.groupDigits(n);
}

// 默认扫维度档位（照搬小面表 + 毛利率 4 档，即「升级」核心）
// 🔴 R1000：每维默认只留 3 档（老板知道「+ 添加一档」怎么用就行，不必一上来铺 8 行）。
// 🔴 R335：每个业态的合理人数档位 —— 快餐 2/3/4 人，火锅与正餐 5/6/7 人（2 人的火锅店不现实）。
//   这张表替代原来的「全业态都用 2/3 人」。
const LABOR_DIMS = {
  fastfood: [2, 3, 4],
  hotpot: [5, 6, 7],
  dining: [5, 6, 7],
  cafe: [2, 3, 4],
  other: [3, 4, 5],
};

// 🔴 R346：面积按业态给建议值 —— 原来固定 60㎡，而 60㎡ 开火锅和开面馆都不对。
//   面积直接影响：装修估算、水电参考值（房租×占比不涉及面积）、坪效分母。
//   这是**建议值**，老板可以改；手改过就再也不覆盖（fieldTouched.area）。
const AREA_DEFAULT = {
  fastfood: 40,     // 面馆/快餐
  hotpot: 120,      // 火锅/烤肉（含厨房与走道）
  dining: 150,      // 中式正餐（含包间）
  cafe: 30,         // 茶饮咖啡（档口/小店为主）
  other: 60,
};

// 🔴 R345 + R1000：租金档位按城市给三套 —— 原来县城和一线用同一套 3000~10000，
//   县城老板扫到的全是"不可能租得起"的档，一线老板扫到的全是"根本租不到"的档，两端都失真。
//   R1000：每套只留低/中/高 3 档（够看出趋势，要更多点「+ 添加一档」），三套等长、严格递增、首档不同。
const RENT_DIMS = {
  tier1: [6000, 12000, 20000],
  tier23: [3000, 6000, 10000],
  county: [1000, 2500, 5000],
};

const DEFAULT_DIMS = {
  rent: RENT_DIMS.tier23.slice(),
  labor: LABOR_DIMS.fastfood.slice(),
  margin: [45, 55, 65],
  target: [0, 10000, 15000], // 0=保本
  // 🔴 R926an：删除「其他杂费档位」维度（R926ak 已撤 UI）——杂支% 只保留沙盘页单输入框口径，
  //   矩阵读同一份 otherPct（seed/其它入口带入），不再在矩阵里隐藏地多扫一档。
};

Page({
  data: {
    t: {
      title: M.title,
      subtitle: M.subtitle,
      presetLabel: M.presetLabel,
      cityLabel: TERMS.m2.cityLabel,
      amountBadTip: TERMS.ui.amountBadTip,
      cityTiers: TERMS.m2.cityTiers,
      bizLabel: TERMS.m2.bizLabel,
      bizTypes: TERMS.m2.bizTypes,
      dimRent: M.dimRent,
      // 🔴 R548：折叠撤掉 ⇒ advDimsShow/Hide 不再映射。名字不用"高级维度"。
      dimsTitle: M.dimsTitle,
      realMonthLabel: M.realMonthLabel,
      realMonthLabelRev: M.realMonthLabelRev,
      insightMaxRentEst: M.insightMaxRentEst,
      insightNoRent: M.insightNoRent,
      insightNeedEst: M.insightNeedEst,
      insightSafeRent: M.insightSafeRent,
      insightOnlyMax: M.insightOnlyMax,
      realMonthPh: M.realMonthPh,
      realMonthNote: M.realMonthNote,
      readMyData: M.readMyData,
      readMyDataNote: M.readMyDataNote,
      resetDims: M.resetDims,
      resetConfirmTitle: M.resetConfirmTitle,
      resetConfirmBody: M.resetConfirmBody,
      resetConfirmOk: M.resetConfirmOk,
      resetConfirmCancel: M.resetConfirmCancel,
      resetDone: M.resetDone,
      resetDimsNote: M.resetDimsNote,
      dimLabor: M.dimLabor,
      dimMargin: M.dimMargin,
      dimMarginHint: M.dimMarginHint,
      dimTarget: M.dimTarget,
      // 🔴 round276：屏幕表头短名（见 terms.js 同名注释块）—— 只改显示用列，导出 Excel 仍用长名
      colRent: M.colRent,
      matrixSwipeHint: M.matrixSwipeHint,
      matrixEmptyTip: M.matrixEmptyTip,
      matrixReadGrid: M.matrixReadGrid,
      colLabor: M.colLabor,
      colMargin: M.colMargin,
      colEnergy: M.colEnergy,
      energyRateHint: M.energyRateHint,
      energySrcBill: M.energySrcBill,
      energySrcBand: M.energySrcBand,
      energySrcFallback: M.energySrcFallback,
      energyClampedHint: M.energyClampedHint,
      dimOther: M.dimOther,
      otherDimHint: M.otherDimHint,
      colTarget: M.colTarget,
      addDim: M.addDim,
      delDim: M.delDim,
      buildLabel: M.buildLabel,
      yuanUnit: TERMS.m2.yuanUnit,
      // 🔴 R529：原 `buildTotalLabel` / `buildYearsLabel` 两行已删 —— terms 全仓**没有这两个键**
      //   （`M.` 取出来恒 undefined），且 wxml/js 也从未引用 ⇒ 纯死映射，留着只会误导后来人
      //   以为"这个键是有的"。全仓 grep 只有这两行本身。
      areaLabel: M.areaLabel,
      generate: M.generate,
      generating: M.generating,
      detail: M.detail,
      pivot: M.pivot,
      pivotFixMargin: M.pivotFixMargin,
      pivotFixLabor: M.pivotFixLabor,
      exportXlsx: M.exportXlsx,
      exporting: M.exporting,
      empty: M.empty,
      count: M.count,
      rentPct: M.rentPct,
      rentPctNote: M.rentPctNote,
      paybackNoteTpl: M.paybackNoteTpl,
      paybackNoteItem: M.paybackNoteItem,
      paybackNoteNone: M.paybackNoteNone,
      unfeasible: M.unfeasible,
      colBreakMonthly: M.colBreakMonthly,
      colBreakDaily: M.colBreakDaily,
      colTargetMonthly: M.colTargetMonthly,
      colTargetDaily: M.colTargetDaily,
      redAlertHint: M.redAlertHint,
      // 🔴 round273：透视表首列表头 + A 场景的"固定月租金"输入标签（初值按默认场景 reverse 给，
      //   进入时 onLoad 会按 `?mode=` 覆盖成对应场景的那一份）
      pivotRowLabel: M.pivotRowLabelRev,
      pivotFixRent: M.pivotFixRent,
      pivotCellBreak: M.pivotCellBreak,
      pivotCellTarget: M.pivotCellTarget,
      backToSandbox: M.backToSandbox,
      toCompare: M.toCompare,
      // 🔴 R1000：矩阵结果也能存成方案，进「我的方案对比」横向比（复用已有铺面的文案）
      savePlanBtn: TERMS.m2.savePlanBtn,
      savePlanValueNote: TERMS.m2.savePlanValueNote,
      yuan: M.yuan,
      pct: M.pct,
      person: M.person,
      // 🔴 round279 · #9 矩阵杠杆术语（纯展示增强，引擎零改）
      insightTitle: M.insightTitle,
      insightNone: M.insightNone,
      leverRule: M.leverRule,
      colLever: M.colLever,
      colCushion: M.colCushion,
      colLeverExport: M.colLeverExport,
      colCushionExport: M.colCushionExport,
      cushionBreakEven: M.cushionBreakEven,
      cashTitle: M.cashTitle,
      cashLead: M.cashLead,
      // 🔴 R944：找铺面 · 能耗单格 / 看铺清单 / 客单价 / 资金卡（押金·预付·备用金可选）
      energyBillLabel: M.energyBillLabel,
      energyBillPh: M.energyBillPh,
      energyRefTableHint: M.energyRefTableHint,
      checklistTitle: M.checklistTitle,
      checklistNote: M.checklistNote,
      avgPriceLabelRev: M.avgPriceLabelRev,
      avgPriceHintRev: M.avgPriceHintRev,
      guestsCardTitle: M.guestsCardTitle,
      guestsCardNote: M.guestsCardNote,
      colGuests: M.colGuests,
      guestsEmptyCell: M.guestsEmptyCell,
      matrixColsHint: M.matrixColsHint,
      matrixRerunHint: M.matrixRerunHint,
      howtoShow: M.howtoShow,
      howtoHide: M.howtoHide,
      howtoItems: M.howtoItems,
      targetAlwaysHint: M.targetAlwaysHint,
      guestsBeLbl: M.guestsBeLbl,
      guestsTargetLbl: M.guestsTargetLbl,
      cashDepositMonths: M.cashDepositMonths,
      cashPrepayMonths: M.cashPrepayMonths,
      cashReserveMonths: M.cashReserveMonths,
      cashMonthUnit: M.cashMonthUnit,
      cashOpeningLabel: M.cashOpeningLabel,
      cashReserveNote: M.cashReserveNote,
      rowGuestsTpl: M.rowGuestsTpl,
      checkSmoke: M.checkSmoke,
      checkGas: M.checkGas,
      checkWater: M.checkWater,
      checkPower: M.checkPower,
      checkLicense: M.checkLicense,
      checkLease: M.checkLease,
      checkTransfer: M.checkTransfer,
      checkRestore: M.checkRestore,
      cashRentLabel: M.cashRentLabel,
      cashBudgetLabel: M.cashBudgetLabel,
      cashEquipLabel: M.cashEquipLabel,
      cashStockLabel: M.cashStockLabel,
      cashDepositNote: M.cashDepositNote,
      colLaborFee: M.colLaborFee,
      buildDecorLabel: M.buildDecorLabel,
      buildEquipLabel: M.buildEquipLabel,
      buildFranchiseLabel: M.buildFranchiseLabel,
      buildTransferLabel: M.buildTransferLabel,
      buildTransferAmort: M.buildTransferAmort,
      buildTransferNote: M.buildTransferNote,
      buildYearPh: M.buildYearPh,
      colBreakCash: M.colBreakCash,
      buildYearsUnit: M.buildYearsUnit,
      buildSumNote: M.buildSumNote,
      // 🔴 R529（2026-10-27 审计）：`buildSumOf()`（:748）读 `T.buildSumText`，但这里**一直没映射**
      //   ⇒ 恒走兜底串 `'{total} · {amort}'` ⇒ 那行显示成「15万 · 4167」两个裸数字，
      //   "合计 / 每月摊"四个字凭空消失、零报错（文案在 terms.js 的 matrix 区块里躺着）。
      buildSumText: M.buildSumText,
      beCashNote: M.beCashNote,
      laborTotalHint: M.laborTotalHint,
      laborStepHint: M.laborStepHint,
      // 🔴 R529（2026-10-27 审计）：这两个键**只在 terms.m2 区块**（全仓仅一处），
      //   而本页 `M = TERMS.matrix`（:20）⇒ 原写法 `M.laborUnitLabel` 恒 undefined
      //   ⇒ 「员工月均工资」输入框**没有标签**、下面的说明也空白。改取 m2 区块（不复制键，保持单源）。
      laborUnitLabel: TERMS.m2.laborUnitLabel,
      laborUnitNote: TERMS.m2.laborUnitNote,
      laborUnitAutoHint: M.laborUnitAutoHint,
      laborTotalLabel2: M.laborTotalLabel2,
      laborTotalNote2: M.laborTotalNote2,
      // 🔴 D4（2026-10-27 拍板）：矩阵补「管理费」输入，与单页（forward）同形状；
      //   留空=不评（默认 0，不自动派生），解决同店两页管理费口径相反（单页 0 / 矩阵原派生 房租×80%）的问题。
      //   文案取自 m2 区块（单源，不复制键）。
      manageOptLabel: TERMS.m2.manageOptLabel,
      manageOptNote: TERMS.m2.manageOptNote,
      promoFeeLabel: TERMS.m2.promoFeeLabel,
      promoFeeNote: TERMS.m2.promoFeeNote,
      fixedBreakTitle: M.fixedBreakTitle,
      fixedBreakNote: M.fixedBreakNote,
      fixedBreakRent: M.fixedBreakRent,
      fixedBreakLabor: M.fixedBreakLabor,
      fixedBreakUtility: M.fixedBreakUtility,
      fixedBreakOther: M.fixedBreakOther,
      cashYuanPh: M.cashYuanPh,
      // 🔴 下面这些是 buildCash() 里直接读 T.xxx 的键 —— 少一个就是 undefined（文案变成空/报错，且不报任何错）
      cashNeedText: M.cashNeedText,
      cashPartsText: M.cashPartsText,
      cashEquipMissing: M.cashEquipMissing,
      cashStockMissing: M.cashStockMissing,
      cashRemainText: M.cashRemainText,
      cashLevelSafe: M.cashLevelSafe,
      cashLevelTight: M.cashLevelTight,
      cashLevelDanger: M.cashLevelDanger,
      cashLevelShort: M.cashLevelShort,
      cashNeedBudget: M.cashNeedBudget,
      cashIncompleteNote: M.cashIncompleteNote,
      cashWan: M.cashWan,
      // 🔴 R528：明细表「更多列」开关的文案（默认只显示 6 列，其余 8 列点开才显示）
      moreCols: M.moreCols,
      lessCols: M.lessCols,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
    },
    // 🔴 R332 修 bug：原先名字只拼「大类·预设」⇒ 同大类的两个细分（半自助 / 烤肉）**显示成一模一样**，
    //   老板选哪个都看不出区别。现改为「大类 · 细分」；通用兜底不加大类前缀（否则重复成一串）。
    // 🔴 R524：与 `sandbox/index.js` 的 DISPLAY_KEYS **同一套 5 项、同一套名字**
    //   （4 大类 + 通用兜底，通用放最后）。此前这里是全量 14 个预设 ⇒ 同一家店在
    //   「已有铺面」页和「场景矩阵（寻找铺面）」页看到的经营类型不一样，且名字拼成
    //   「中式正餐 · 中式正餐（川湘粤家常菜）」这种重复串。
    //   ⚠️ 两个页面必须同步改（本数组改动后，下面的 presetIdx 语义仍指向本数组）。
    //   ⚠️ 顺序也与 index 页一致：**通用在最前**（默认不预设业态，避免"默认按面馆算"的误导）。
    presets: ['other', 'fastfood_noodle', 'dining_sichuan', 'hotpot_half_self', 'cafe_tea']
      .map((k) => {
        const hit = BIZ_PRESETS.find((x) => x.presetKey === k);
        if (!hit) return null;
        const label = k === 'other'
          ? TERMS.m2.presetNone
          : (TERMS.m2.presetDisplay[k] || TERMS.m2.bizPresets[k] || k);
        return { key: k, name: label };
      })
      .filter(Boolean),
    presetIdx: 0,
    cityIdx: 1, // tier23
    dims: {
      rent: DEFAULT_DIMS.rent.slice(),
      // 🔴 R335：人数档位回来了（按业态给默认，见 LABOR_DIMS）——
      //   矩阵的核心价值是"多请一个人会怎样"，去掉这一维就只剩单价推演了。
      labor: DEFAULT_DIMS.labor.slice(),
      margin: DEFAULT_DIMS.margin.slice(),
      target: DEFAULT_DIMS.target.slice(),
    },
    // 🔴 R336：开店投入拆 4 项、各自年限（原来「一个总额 + 一个年限」把 5 年摊的设备压成 3 年
    //   ⇒ 月摊销虚高 11~20% ⇒ 保本线连锁虚高）。转让费默认**不摊**（买位置，不是可摊资产）。
    global: {
      area: 60,
      buildDecorYuan: '', buildDecorYears: 3,
      buildEquipYuan: '', buildEquipYears: 5,
      buildFranchiseYuan: '', buildFranchiseYears: 3,
      buildTransferYuan: '', buildTransferYears: 3, buildTransferAmort: false,
      laborTotalYuan: '', laborUnitYuan: '', manageYuan: '',
    },
    // 合计 / 每月摊销 一行话（纯展示派生，改任一项就跟着变）
    buildSumText: '',
    // 🔴 R998：投入卡里的静态回本参考（随建店投入与目标利润实时联动，不进逐行矩阵）
    paybackNote: '',
    // 🔴 R331：老板手改过毛利率档位 ⇒ 切业态时不再覆盖（与 index 页 fieldTouched 同一判据）
    fieldTouched: { margin: false, labor: false, unit: false },
    // 🔴 round273：多一个 `rent` —— A 场景透视主轴是毛利率 ⇒ 被固定住的是月租金（反之亦然）
    pivotFix: { margin: 55, labor: 2, rent: 5000 },
    // 🔴 round273 · 场景：'forward' 已有铺面（店已开，扫毛利率）/ 'reverse' 寻找铺面（扫租金档位）。
    //   ⚠️ 默认 reverse：本页最初就是按「扫租金档位」造的（G1），**保持原行为不回退**；
    //      只有从沙盘页带 `?mode=forward` 进来才切成 A 场景口径。
    // 🔴 R548：**折叠已取消**，四维全部平铺。原 advOpen 不只是 UI 开关：
    //   它还让 onGenerate 只取第 1 档 = 悄悄关掉两个维度（李老师："折叠着看莫名其妙"）。
    // 🔴 R528：明细表默认只显示 6 列。14 列 × 200rpx ≈ 1400px，手机上只能看到 2 列半
    //   ⇒ 老板在表里根本比较不了。R548 重排为：
    //     已有店铺 = 毛利率 / 人工人数 / 月人工费 / 保本月营收 / 目标月营收 / 淡季安全垫
    //     寻找铺面 = 月租金 / 毛利率 / 人工人数 / 月人工费 / 保本月营收 / 目标月营收
    //   ⚠️ 只影响屏幕显示，**导出 Excel 仍是全 14 列**（R349 对齐判据不受影响）。
    colsOpen: false,
    // 🔴 R991：指标说明折叠（默认收起，不占首屏）
    howtoOpen: false,
    // 🔴 R1000：看铺必查 8 项不参与计算，默认收起成按钮，点开才勾选
    checklistOpen: false,
    // 🔴 R1000：把当前基准档存成一个方案，供「我的方案对比」读取
    savePlanSaving: false,
    // 🔴 R553：老板的**真实月营收**（种子带过来，也可在本页直接改）。
    //   为什么必须有：矩阵只回答「要卖多少」时还不构成决策 —— 他要的是「我差多少」。
    realMonthYuan: '',
    realGap: null,
    // 🔴 R558：水电燃气按**费率**算（进分母）。费率由 energyFeeRate 推：
    //   有账单+有营收 ⇒ 反算（夹到业态带）；只有业态 ⇒ 带中值；都没有 ⇒ 4%。
    //   energySrc 必须显示给老板（bill/band/fallback）—— 绝不静默用参考值。
    energyRate: 4,
    energySrc: 'fallback',
    energyClamped: false,
    energyRaw: null,
    energyHint: '',
    energyClampedText: '',
    // 🔴 R944：找铺面能耗 —— 一个格「水电燃气每月合计」；预填按 业态×面积档 行业参考（可改）
    promoYuan: '',           // 🔴 R944-2b：推广/广告费（每月，元）—— 固定项 key=promo
    energyBillYuan: '',
    energyManual: false,
    energySrc: 'ref',        // 'ref' 行业参考 / 'manual' 我填的 / 'seed' 账单带入
    energyNoteText: '',
    // 🔴 R944：客单价（选填）→ 每天约 N 位；看铺必查清单（勾选，不参与计算）
    avgPriceYuan: '',
    checklist: [],
    // 🔴 R944：资金卡（原「开店要投多少」搬家）—— 押金/预付/备用金月数可选
    depositMonthIdx: 0,
    prepayMonthIdx: 1,
    reserveMonthIdx: 1,
    depositMonthOptions: [1, 2, 3],
    prepayMonthOptions: [1, 3, 6],
    reserveMonthOptions: [0, 3, 6],
    openingYuan: '',
    narrow: false,   // R378：窄屏才显示横滑提示（width < 400）
    // 🔴 R325：现金卡输入。租金默认跟透视表的固定租金走（老板已在页面上填过），只需再给一个「手上现金」
    cash: { rentYuan: 5000, budgetYuan: '', equipYuan: '', stockYuan: '' },
    cashRes: null,
    // 🔴 R331：固定费用构成（对不上账就是 null，不显示）
    fixedBreak: null,
    // 🔴 R333：人数档位的有效性提示（空=不提示）
    laborHint: '',
    mode: 'reverse',
    pivotRowDim: 'rent',   // 透视表**行**维度：forward ⇒ margin，reverse ⇒ rent
    loading: false,
    // 🔴 R525：「其他杂支占营业额 %」由单测页经 URL 带进来（`?other=`）。
    //   null = 没带（按业态预设 2% 算）；0 = 老板明确不要这项（从入参里剔除）。
    //   为什么必须带：否则单页改成 0 后，矩阵仍按 2% 算 ⇒ 同一家店两个页面给出不同保本额，
    //   而且**零报错**（R292 同族：数字不一致比算错更难发现）。
    otherPct: null,
    // 🔴 R595：读不成金额的框数（>0 时页面横幅提示；onGenerate 前硬拦）
    badAmountCount: 0,
    exporting: false,
    // 🔴 R570：**视图选择提到页面级**。改前 view 存在 result 里，而每次算完 result 被整块回写
    //   且 view 被硬编码成 'detail' ⇒ 老板切到「透视表」后，只要改一个数（触发重算）
    //   视图就被打回明细表 ⇒ 真机观感「切不动 / 点了没反应」。
    view: 'detail', // 'detail' 明细表 | 'pivot' 透视表
    result: null, // { rows:[], count, pivot }
    // 🔴 R615 审计 P11：`terms.count` 是模板「共 {n} 组组合」，
    //   wxml 直渲会显示花括号占位符。这里存替换后的成品串。
    countText: '',
    // 🔴 R299：导出出参是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
  },

  onLoad(options) {
    // 🔴 R378：矩阵 14 列 ≈ 1400px，手机屏只能看到 2 列半 ⇒ 窄屏给一句横滑提示。
    try { const wi = wx.getSystemInfoSync(); this.setData({ narrow: (wi.windowWidth || 375) < 400 }); } catch (e) {}
    const opt = options || {};
    // 🔴 R548：把进页参数存成"种子" ⇒ 「清除重填」时能按同一套口径重算基准档位（不写两遍）。
    this._seed = opt;
    const mode = (opt.mode === 'forward') ? 'forward' : 'reverse';
    // 🔴 round273：按进来的场景切「透视行维度」与标题/引导语（维度**全保留**，只是透视主轴不同 ——
    //   A 也可以扫租金做敏感性分析，故不删维度，只换默认主轴）。
    const pivotRowDim = mode === 'forward' ? 'margin' : 'rent';
    const patch = {
      mode,
      pivotRowDim,
      // 🔴 R525：接住单测页带过来的「其他杂支 %」（没带 ⇒ null ⇒ 仍按业态预设）
      otherPct: (opt.other === undefined || opt.other === '' || !isFinite(Number(opt.other)))
        ? null : Number(opt.other),
      't.title': mode === 'forward' ? M.titleFwd : M.titleRev,
      't.subtitle': mode === 'forward' ? M.subtitleFwd : M.subtitleRev,
      't.pivotRowLabel': mode === 'forward' ? M.pivotRowLabelFwd : M.pivotRowLabelRev,
    };
    // 🔴🔴 R366（李老师 2026-10-19）：「已有店铺的矩阵」和「寻找铺面的矩阵」原来**是同一张表**——
    //   （R548 前：默认"高级维度收起" ⇒ 两种模式都只扫租金档 —— 那正是本条要修的错。）
    //   而房租对已有店铺是**既定前提**（房东报价，签了就是签了），扫它等于给老板看一堆与他无关的假设。
    //   他真正能动的只有：请几个人、毛利率定多少、目标利润要多少。
    //   ⇒ 已有铺面（forward）：房租**固定成他填的那一档**（不再作为扫描维），改扫
    //      「人工（当前人数 / +1 人）× 毛利率（±5%）× 目标利润」；
    //      reverse（寻找铺面）保持原样：扫 8 个租金档 —— 那才是"还没签、可以选"的人该看的。
    if (mode === 'forward') {
      // 🔴 R548：基准值由 buildSeedDims() 统一产出（进页与「清除重填」同一套口径）。
      const seed = this.buildSeedDims();
      //   （R548 前：默认"高级维度收起" ⇒ 两种模式都只扫租金档 —— 那正是本条要修的错。）
      patch['dims.rent'] = seed.rent;
      patch['dims.labor'] = seed.labor;
      patch['dims.margin'] = seed.margin;
      patch['dims.target'] = seed.target;
      // 副标题里把"房租已固定"讲明白 —— 否则老板会以为页面还是让他扫租金
      patch['t.subtitle'] = String(M.subtitleFwdLocked || '').replace('{rent}', String(seed.rent[0]));
      // 🔴 R550：全局投入 / 经营类型 / 城市不再走 URL —— 统一由 `applySeed()` 从 storage 种子读
      //   （首页 `writeSeed()` 写、本页读，字段映射在 utils/matrixSeed.js 单源）。
    }
    this.setData(patch);
    this.syncBuildDefault();
    // 🔴 R550：进页自动读种子（李老师要的"读取我填的数据"默认就生效；按钮只是可以**再读一次**）
    const seed = this.readSeed();
    if (seed && seed.mode === mode) this.applySeed(seed, true);
    // 🔴 R944：看铺必查清单 + 能耗参考底子预填（种子有账单时 applySeed 会覆盖为「账单带入」）
    this.setData({ checklist: this.checklistFromTerms() });
    if (!(seed && seed.mode === mode)) this.refreshEnergyRef();
    this.refreshPaybackNote();
  },

  // R977：看铺必查清单（8 项 = 7 项 + 退租复原，纯提示、不参与计算）
  checklistFromTerms() {
    const T = this.data.t;
    return [T.checkSmoke, T.checkGas, T.checkWater, T.checkPower, T.checkLicense, T.checkLease, T.checkTransfer, T.checkRestore]
      .map((label, i) => ({ key: 'c' + i, label: label, on: false }));
  },
  onChecklistToggle() { this.setData({ checklistOpen: !this.data.checklistOpen }); },
  onChecklistTap(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const list = (this.data.checklist || []).map((x, i) => (i === idx ? Object.assign({}, x, { on: !x.on }) : x));
    this.setData({ checklist: list });
  },

  // 🔴 R990：业态参考人均工资（含城市系数）—— 必须显性带进输入框，不能再"框里空着、后台按 5000 算"
  laborUnitRefYuan(preset, cityIdxIn) {
    const p = preset || findPreset(this.data.presets[this.data.presetIdx].key);
    const raw = p && p.params && p.params.laborUnitYuan ? Number(p.params.laborUnitYuan.v) : 0;
    if (!(raw > 0)) return 0;
    const tiers = ['tier1', 'tier23', 'county'];
    const ci = (cityIdxIn === undefined || cityIdxIn === null) ? this.data.cityIdx : cityIdxIn;
    const coef = CITY_COEF[tiers[ci] || 'tier23'] || CITY_COEF.tier23;
    return Math.round(raw * ((coef && coef.labor) || 1));
  },

  // 切换业态预设时，把「开店一次性投入」默认值带出来（有 buildRef 才带，否则留空让用户填）
  syncBuildDefault() {
    const p = findPreset(this.data.presets[this.data.presetIdx].key);
    const ref = (p && p.buildRef) || [];
    const by = {};
    for (let i = 0; i < ref.length; i++) by[ref[i].key] = ref[i];
    // 🔴 R336 修 bug：原来这里 setData 整个 `global` **替换**成只有 area/buildTotal/buildYears 的对象
    //   ⇒ 切业态会把老板填的「人工总额 / 人均工资」**清空**（R335 引入后实测存在，静默丢输入）。
    //   改为在原对象上合并：只覆盖 4 项投入。
    const g = Object.assign({}, this.data.global);
    const fill = (key, yuanKey, yearsKey, defYears) => {
      const b = by[key];
      if (b) {
        g[yuanKey] = String(Math.round(Number(b.fen) / 100));
        g[yearsKey] = buildYearsOf(key, b.years);
      } else {
        g[yuanKey] = '';
        g[yearsKey] = BUILD_DEFAULT_YEARS[key] || defYears;
      }
    };
    fill('decor', 'buildDecorYuan', 'buildDecorYears', 3);
    fill('equip', 'buildEquipYuan', 'buildEquipYears', 5);
    fill('franchise', 'buildFranchiseYuan', 'buildFranchiseYears', 3);
    fill('transfer', 'buildTransferYuan', 'buildTransferYears', 3);
    // 🔴 R346：面积跟着业态走，但**手改过就不动**（老板量过自己的铺子，比预设可信）
    if (!this.data.fieldTouched.area) {
      const bk = (p && p.bizKey) || 'other';
      g.area = AREA_DEFAULT[bk] || AREA_DEFAULT.other;
    }
    // 🔴 R990：未手改过人均工资 ⇒ 把业态参考（含城市系数）显性填进框里，
    //   老板看见的数就是算式里用的数；不再出现"框空白、后台静默按 5000 估"。
    if (!this.data.fieldTouched.unit && !(Number(g.laborUnitYuan) > 0)) {
      const u = this.laborUnitRefYuan(p);
      if (u > 0) g.laborUnitYuan = String(u);
    }
    this.setData({ global: g }, () => {
      this.setData({ buildSumText: this.buildSumOf(), laborHint: this.laborHintOf() });
      this.refreshPaybackNote();
    });
  },

  onPresetChange(e) {
    const idx = Number(e.detail.value);
    const p = this.data.presets[idx] ? findPreset(this.data.presets[idx].key) : null;
    const patch = { presetIdx: idx };
    // 🔴 R331：矩阵页原先毛利率档位**硬编码 45% 起步、切业态不变**，而 index 页用的是业态预设值
    //   （面馆 63% / 火锅 53% / 咖啡 67%）⇒ 同店两页保本点最多差 49%。
    //   这里只改「第一档」（高级维度收起时就是它），且老板手改过就不动。
    const g = p && p.params && p.params.grossMarginPct ? Number(p.params.grossMarginPct.v) : 0;
    if (g > 0 && !this.data.fieldTouched.margin) {
      const dims = this.data.dims;
      dims.margin[0] = g;
      patch.dims = dims;
    }
    // 🔴 R335：换了业态 ⇒ 人数档位与人均都跟着换（快餐 2/3 人、火锅正餐 5/6 人）。
    //   老板手改过人数档位就不动。
    const bk = p ? p.bizKey : '';
    const ld = LABOR_DIMS[bk];
    if (ld && !this.data.fieldTouched.labor) {
      const dims2 = patch.dims || this.data.dims;
      dims2.labor = ld.slice();
      patch.dims = dims2;
    }
    // 🔴 R990：切业态按「业态参考 × 城市系数」更新人均工资（未手改过时），带出来的就是算的
    const u = this.laborUnitRefYuan(p, this.data.cityIdx);
    if (u > 0 && !this.data.fieldTouched.unit) patch.global = Object.assign({}, this.data.global, { laborUnitYuan: String(u) });
    this.setData(patch, () => { this.syncBuildDefault(); this.setData({ laborHint: this.laborHintOf() }); this.refreshEnergyRef(); });
  },
  onCityChange(e) {
    const idx = Number(e.detail.value);
    const patch = { cityIdx: idx };
    // 🔴 R345：切城市必须换租金档位（手改过就不动 —— 老板自己敲的档位比预设更可信）
    if (!this.data.fieldTouched.rent) {
      const tier = (this.data.t.cityTiers || [])[idx] || {};
      const dims = this.data.dims;
      dims.rent = (RENT_DIMS[tier.key] || RENT_DIMS.tier23).slice();
      patch.dims = dims;
    }
    // 🔴 R990：城市换了 ⇒ 参考人均随城市系数变（未手改过才更新，框里所见即算式所用）
    if (!this.data.fieldTouched.unit) {
      const u = this.laborUnitRefYuan(null, idx);
      if (u > 0) patch['global.laborUnitYuan'] = String(u);
    }
    this.setData(patch, () => this.setData({ laborHint: this.laborHintOf() }));
  },

  // ===== 维度档位编辑 =====

  // 🔴 R550（李老师 2026-10-28）：**「读取我填的数据」** —— 首页 `goMatrix()` 写的种子在这里落地。
  //   带过来的：经营类型 / 城市 / 房租 / 人数 / 毛利率 / 目标利润 / 其他杂支 / 装修·设备·加盟·转让
  //   （含 4 个年限）/ 面积 / 人均工资 / 人工总额 / 管理费 / 毛利率口径。
  //   ⚠️ R548 只带了 8 项投入、**没带经营类型与城市** ⇒ 这就是"看不到读取入口"的真因。
  readSeed() {
    let s = null;
    // 🔴 R725：必须读**本店**那一格。原来读全局 SB_MATRIX_SEED_V1 ⇒ 切店后会把上一家店
    //   的房租/装修/加盟/面积/工资当成自己的，进页 applySeed(seed,true) 静默算出一张错矩阵。
    try { s = wx.getStorageSync(matrixSeed.seedKey()); } catch (e) { s = null; }
    return (s && s.v === 1) ? s : null;
  },

  // 把种子写进页面状态。silent=true 用于进页自动读（不弹 toast），false 用于按钮（要反馈）。
  applySeed(seed, silent) {
    if (!seed) {
      if (!silent) wx.showToast({ title: M.seedNone, icon: 'none' });
      return false;
    }
    const patch = {};
    // 经营类型 / 城市要**先**落到 data，因为 buildSeedDims() 依赖 presetIdx / cityIdx 取默认档位
    if (seed.presetKey) {
      const i = (this.data.presets || []).findIndex((x) => x.key === seed.presetKey);
      if (i >= 0) patch.presetIdx = i;
    }
    if (Number.isInteger(seed.cityIdx) && seed.cityIdx >= 0) patch.cityIdx = seed.cityIdx;
    this._seed = seed;
    this.setData(patch, () => {
      // 🔴🔴 R551 修 bug（"点按钮没反应、装修设备没带过来"的真因）：
      //   `syncBuildDefault()` 里的 `fill()` 会**无条件**把装修/设备/加盟/转让四项重写成
      //   业态预设值（没有预设就写空串），面积也会被改 ⇒ 它必须在**写种子之前**跑。
      //   原来我放在写完之后 ⇒ 老板填的 12 万装修被冲成空，界面上看着就是"点了没反应"。
      this.syncBuildDefault();
      const d = this.buildSeedDims();
      const set = {
        'dims.rent': d.rent, 'dims.labor': d.labor,
        'dims.margin': d.margin, 'dims.target': d.target,
      };
      // 全局投入：只覆盖种子里**有**的项（未填 ≠ 0，别把本页默认值冲成 0）
      Object.keys(matrixSeed.GK).forEach((k) => {
        const v = seed[k];
        if (v === undefined || v === null || v === '') return;
        const n = Number(v);
        if (isFinite(n) && n >= 0) set['global.' + matrixSeed.GK[k]] = String(Math.round(n));
      });
      if (this.data.mode === 'forward') {
        set['t.subtitle'] = String(M.subtitleFwdLocked || '').replace('{rent}', String(d.rent[0]));
      }
      if (seed.expect !== undefined) set.realMonthYuan = String(Math.round(Number(seed.expect)));
      // R947b（M2 全链路审计发现）：种子带账单+预计营收 ⇒ 与单页同口径走 energyFeeRate 反算费率（var energy），
      //   不能按固定金额带入（单页按费率、矩阵按固定额 ⇒ 同店两页保本额不一致）。
      //   无预计营收时反算不出 ⇒ 才回落「每月合计」固定额（与单页无营收时的行为一致）。
      const eSeed = Number(seed.energy) || 0;
      set.energyHint = '';
      set.energyClampedText = '';
      set.energyNoteText = '';
      // R992：读种子先回到「没账单=参考公式」状态，避免上一次手填残留
      set.energyBillYuan = '';
      set.energyManual = false;
      set.energySrc = 'ref';
      if (eSeed > 0) {
        const bkSeed = this.data.presets[this.data.presetIdx]
          ? bizKeyOfPreset(this.data.presets[this.data.presetIdx].key) : 'other';
        const erSeed = energyFeeRate(eSeed, seed.expect, bkSeed || 'other');
        if (erSeed.src === 'bill') {
          set.energyBillYuan = String(Math.round(eSeed));
          set.energyRate = erSeed.rate;
          set.energyRaw = erSeed.raw;
          set.energySrc = 'bill';
          set.energyManual = false;
          set.energyClamped = !!erSeed.clamped;
          set.energyClampedText = erSeed.clamped ? fmt(M.energyClampedHint, { raw: erSeed.raw, rate: erSeed.rate }) : '';
          set.energyHint = fmt(M.energyRateHint, { rate: erSeed.rate, src: M.energySrcBill });
        } else {
          set.energyBillYuan = String(Math.round(eSeed));
          set.energyManual = true;
          set.energySrc = 'seed';
          set.energyNoteText = M.energySeedNote;
        }
      }
      // R947b：种子带推广/广告费 ⇒ 矩阵 forward 同步（否则少算 promo）
      if (seed.promo !== undefined && seed.promo !== null && isFinite(Number(seed.promo)) && Number(seed.promo) >= 0) {
        set.promoYuan = String(Math.round(Number(seed.promo)));
      }
      // R947b：沙盘页的转让费是按年限摊的（无勾选开关）；种子带入时矩阵也按摊算（否则账面保本两页不一致）
      if (Number(seed.tfY) > 0 && Number(seed.tfN) >= 1) set['global.buildTransferAmort'] = true;
      // 🔴 R557：首页填的「其他杂费」要成为**默认档位的初值**，否则老板填 3%、矩阵还是按 2% 算（双口径）。
      // R926an：「其他杂支%」不再做矩阵档位；单页带来的值只作为全局费率进入每一行（同源）
      if (seed.other !== undefined && seed.other !== null && isFinite(Number(seed.other)) && Number(seed.other) >= 0) {
        set.otherPct = Number(seed.other);
      }
      set['fieldTouched.margin'] = false;
      set['fieldTouched.labor'] = false;
      set['fieldTouched.rent'] = false;
      // 🔴 R990：种子里带了真实人均工资（短键 lu）⇒ 视为老板已作答（之后切业态/城市不再覆盖）；没带就保留参考带出值
      set['fieldTouched.unit'] = Number(seed.lu) > 0;
      // 面积也标成"已作答" ⇒ 之后再切业态，不会被 AREA_DEFAULT 冲掉老板刚读进来的面积
      if (seed.area !== undefined) set['fieldTouched.area'] = true;
      this.setData(set, () => {
        // 汇总行依赖 global 的最终值 ⇒ 必须**写完种子之后**再算一次（syncBuildDefault 里那次算早了）
      this.setData({ buildSumText: this.buildSumOf(), laborHint: this.laborHintOf() });
      this.refreshPaybackNote();
      this.refreshEnergyRef();   // 🔴 R944：种子无账单 ⇒ 预填行业参考底子
        if (!silent) wx.showToast({ title: M.seedRead, icon: 'none' });
      });
    });
    return true;
  },

  // 按钮入口：再读一次（老板手改乱了、或从首页回来想重新同步）
  onReadSeed() { this.applySeed(this.readSeed(), false); },

  // 🔴 R548：档位「基准值」唯一产出点（进页 + 清除重填共用，防两份真相源）。
  //   forward：按上一页真实值生成（房租 1 档 / 人数 ±1 / 毛利率 ±5 / 目标 0 与他填的）；
  //   reverse：用业态默认档位（那时房租才是变量）。
  buildSeedDims() {
    const opt = this._seed || {};
    if (this.data.mode !== 'forward') {
      return {
        rent: DEFAULT_DIMS.rent.slice(),
        labor: DEFAULT_DIMS.labor.slice(),
        margin: DEFAULT_DIMS.margin.slice(),
        target: DEFAULT_DIMS.target.slice(),
      };
    }
    const tiers = ['tier1', 'tier23', 'county'];
    const cityTier = tiers[this.data.cityIdx] || 'tier23';
    const rentPool = RENT_DIMS[cityTier] || RENT_DIMS.tier23;
    const presetNow = findPreset(this.data.presets[this.data.presetIdx].key);
    const bk = presetNow ? presetNow.bizKey : '';
    const laborDef = LABOR_DIMS[bk] || [2, 3, 4];
    const num = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; };
    const rentIn = num(opt.rent);
    const rentAnchor = rentIn > 0 ? rentIn : rentPool[Math.floor(rentPool.length / 2)];
    const laborBase = num(opt.labor) || laborDef[0];
    const mIn = Number(opt.margin);
    const margin = isFinite(mIn) && mIn > 0
      ? [mIn - 5, mIn, mIn + 5].map((x) => Math.round(x)).filter((x) => x > 0 && x < 100)
        .filter((x, i, a) => a.indexOf(x) === i)
      : [55, 60, 65];
    const tIn = num(opt.target);
    return {
      rent: [rentAnchor],
      labor: [laborBase, laborBase + 1],
      margin,
      target: tIn > 0 ? [0, tIn] : [0, 10000],
    };
  },

  // 🔴 R548：「清除重填」只重置档位，**不动**全局投入那 8 项（否则清一次要重填 8 个框）。
  // 🔴 R556（李老师："清除不了"）：原来这里只把档位重置成"按他的店算出来的基准值"，
  //   而进页时档位本来就等于基准 ⇒ **视觉上什么都没变**，看起来就是按钮没反应。
  //   现在改成**真清空**：档位回系统默认、投入全清、结果清掉；再配合「读取我填的数据」读回来。
  //   两个按钮因此成为一对：清空 ⇄ 读回，语义闭环。
  onResetDims() {
    wx.showModal({
      title: M.resetConfirmTitle,
      content: M.resetConfirmBody,
      confirmText: M.resetConfirmOk,
      cancelText: M.resetConfirmCancel,
      success: (r) => {
        if (!r.confirm) return;
        this.setData({
          'dims.rent': DEFAULT_DIMS.rent.slice(),
          'dims.labor': DEFAULT_DIMS.labor.slice(),
          'dims.margin': DEFAULT_DIMS.margin.slice(),
          'dims.target': DEFAULT_DIMS.target.slice(),
          'global.buildDecorYuan': '', 'global.buildEquipYuan': '',
          'global.buildFranchiseYuan': '', 'global.buildTransferYuan': '',
          'global.laborTotalYuan': '', 'global.laborUnitYuan': '', 'global.manageYuan': '',
          'global.area': '',
          'fieldTouched.margin': false, 'fieldTouched.labor': false,
          'fieldTouched.rent': false, 'fieldTouched.area': false, 'fieldTouched.unit': false,
          // 清空后旧结果必须撤掉，否则屏上留着上一套参数的保本额
          result: null, fixedBreak: null, realGap: null, buildSumText: '', paybackNote: '', countText: '',
        }, () => {
          // R990：重置后按当前业态/城市把参考人均重新显性带出
          const ru = this.laborUnitRefYuan();
          this.setData(ru > 0 ? { 'global.laborUnitYuan': String(ru), laborHint: this.laborHintOf() } : { laborHint: this.laborHintOf() });
          wx.showToast({ title: M.resetDone, icon: 'none' });
        });
      },
    });
  },

  // 🔴 R595：手填「金额/数值」字段统一收集（只判定、不改数）。
  //   覆盖：开店投入 4 项、人工单价/总额、管理费、真实月营收、租金/目标利润/毛利率/杂费/人数档位、
  //         现金需求 4 项、透视表固定租金。
  //   ⚠️ 维度档位是自由文本数组，onGenerate 原本只用 isFinite **静默跳过** ——
  //      读不成的档位会「悄悄少算一档」，老板不知道。这里把同一批框纳入同一个可读性判据。
  amountFields() {
    const g = this.data.global || {};
    const c = this.data.cash || {};
    const d = this.data.dims || {};
    const pf = this.data.pivotFix || {};
    const f = {
      buildDecorYuan: g.buildDecorYuan,
      buildEquipYuan: g.buildEquipYuan,
      buildFranchiseYuan: g.buildFranchiseYuan,
      buildTransferYuan: g.buildTransferYuan,
      laborUnitYuan: g.laborUnitYuan,
      laborTotalYuan: g.laborTotalYuan,
      manageYuan: g.manageYuan,
      promoYuan: this.data.promoYuan,
      realMonthYuan: this.data.realMonthYuan,
      cashRentYuan: c.rentYuan,
      cashBudgetYuan: c.budgetYuan,
      cashStockYuan: c.stockYuan,
      openingYuan: this.data.openingYuan,
      pivotFixRent: pf.rent,
    };
    // 维度档位是数组：rent/target 是「元」，margin/other 是「%」，labor 是人数 ——
    //   一律按「能否读成数字」判（千分位/全角对哪个都对不了，正常值都是纯数字，不会误伤）。
    const dims = ['rent', 'target', 'margin', 'labor'];
    for (let i = 0; i < dims.length; i++) {
      const arr = d[dims[i]] || [];
      for (let j = 0; j < arr.length; j++) {
        f[dims[i] + j] = arr[j];
      }
    }
    return f;
  },

  checkAmounts() {
    const bad = AmountInput.findUnreadable(this.amountFields());
    // 只在数量变化时 setData（与 M1 同法，避免每次按键都触发渲染）
    if (bad.length !== this.data.badAmountCount) this.setData({ badAmountCount: bad.length });
  },

  // 🔴 R595：把 amountFields 的 key 译成人话 —— 硬拦时指名哪一栏，别让老板满页找。
  amountLabelOf(key) {
    const t = this.data.t;
    const map = {
      buildDecorYuan: t.buildDecorLabel,
      buildEquipYuan: t.buildEquipLabel,
      buildFranchiseYuan: t.buildFranchiseLabel,
      buildTransferYuan: t.buildTransferLabel,
      laborUnitYuan: t.laborUnitLabel,
      laborTotalYuan: t.laborTotalLabel2,
      manageYuan: t.manageOptLabel,
      promoYuan: t.promoFeeLabel,
      realMonthYuan: t.realMonthLabel,
      cashRentYuan: t.cashRentLabel,
      cashBudgetYuan: t.cashBudgetLabel,
      cashStockYuan: t.cashStockLabel,
      openingYuan: t.cashOpeningLabel,
      pivotFixRent: t.pivotFixRent,
    };
    const m = /^(rent|target|margin|labor)(\d+)$/.exec(String(key));
    if (m) {
      const dimMap = { rent: t.dimRent, target: t.dimTarget, margin: t.dimMargin, labor: t.dimLabor };
      return fmt(M.amountDimAt, { name: dimMap[m[1]] || m[1], n: Number(m[2]) + 1 });
    }
    return map[key] || key;
  },

  onDimInput(e) {
    const { dim, idx } = e.currentTarget.dataset;
    const val = e.detail.value;
    const dims = this.data.dims;
    dims[dim][idx] = val;
    // 🔴 R331：改了毛利率档位就标记为"手改过" ⇒ 之后切业态不再用预设值覆盖它
    if (dim === 'margin') this.setData({ dims, 'fieldTouched.margin': true });
    else if (dim === 'labor') this.setData({ dims, 'fieldTouched.labor': true });
    // 🔴 R345：改过租金档位就是"手改过" —— 没有这一行，onCityChange 的保护就是空修复
    else if (dim === 'rent') this.setData({ dims, 'fieldTouched.rent': true });
    else this.setData({ dims });
    // 🔴 R998：目标利润档改了 ⇒ 投入卡静态回本参考实时重算
    if (dim === 'target') this.refreshPaybackNote();
    this.checkAmounts(); // 🔴 R595：改档位即体检
  },
  addDim(e) {
    const dim = e.currentTarget.dataset.dim;
    const dims = this.data.dims;
    dims[dim] = dims[dim].concat(['']);
    this.setData({ dims }, () => { if (dim === 'target') this.refreshPaybackNote(); });
  },
  delDim(e) {
    const { dim, idx } = e.currentTarget.dataset;
    const dims = this.data.dims;
    if (dims[dim].length <= 1) return; // 至少保留一档
    dims[dim].splice(idx, 1);
    this.setData({ dims }, () => { if (dim === 'target') this.refreshPaybackNote(); });
  },

  onGlobalInput(e) {
    const key = e.currentTarget.dataset.key;
    const val = e.detail.value;
    const global = this.data.global;
    global[key] = val;
    const patch = { global };
    // 🔴 R346：老板手改面积 ⇒ 之后切业态不再用建议值覆盖
    if (key === 'area') patch['fieldTouched.area'] = true;
    // 🔴 R351：人均工资同病 —— `onPresetChange` 里读了 `fieldTouched.unit`，
    //   但**全文件从来没有把它置 true** ⇒ 保护条件恒为真 ⇒ 老板手填 7000，
    //   一切业态就被预设值（5000/5500）**静默换掉**，页面上不会提示任何变化。
    //   ⇒ 读标记的地方，必须同时有写标记的地方（这条已入判据）。
    if (key === 'laborUnitYuan') patch['fieldTouched.unit'] = true;
    // 🔴 R333：填了人工总额之后，"人数是否影响人工"的结论会变，提示要跟着变
    if (key === 'laborTotalYuan') patch.laborHint = this.laborHintOf();
    this.setData(patch, () => {
      // 🔴 R336：投入 4 项任一项或年限变了 ⇒ 合计/月摊销必须跟着变（否则显示旧数）
      if (String(key).indexOf('build') === 0) {
        this.setData({ buildSumText: this.buildSumOf() });
        this.refreshPaybackNote();
      }
      // 🔴 R944：面积变了 ⇒ 能耗参考底子跟着换档（老板手改过能耗就不动）
      if (key === 'area') this.refreshEnergyRef();
      this.checkAmounts(); // 🔴 R595：改金额即体检
    });
  },

  // 🔴 R333：人数档位到底有没有用 —— 有些业态人工是固定额（火锅半自助 = 25000 写死），
  //   改人数完全不影响结果。界面上必须说清，否则老板调了半天以为系统坏了。
  //   三种情形：填了总额 ⇒ 人数只影响人效；labor_total/headcount_linear ⇒ 人数有效；fixed ⇒ 明说固定额。
  // 🔴 R347 清理死逻辑：R333 曾为「人工 = 固定额」的业态写过一条提示
  //   （"本业态人工按固定 X 元/月"），但 R335 把火锅的 `fixed 25000` 改成了 `labor_total`
  //   ⇒ 实测 **13 个业态已全部是 labor_total** ⇒ 那段分支永远走不到，是死代码。
  //   现在只剩一种有效提示：老板直接填了人工总额时，告诉他"人数只影响人效"。
  // 🔴 R552（豆包方案 C）：填了「人工每月总额」时，**人数档位不能变成假维度**。
  //   实测过：总额 18000 时，3人/4人/6人算出的人工都是 18000、保本线一模一样
  //   ⇒ 矩阵的核心问句「多请一个人会怎样」变成假的，而且当时连提示都没渲染。
  //   做法：基准档（= 进页时的当前人数，即档位第 1 档）用实填总额；
  //        每 +1 人按**当前人均**（总额 ÷ 当前人数）递增。
  //   为什么不改成「人数 × 人均」：老板手上只有工资表合计，逼他拆人均是本末倒置（R296 拍1 的设计）。
  // 🔴 R553：老板的真实月营收（来自首页「预计月营业额」，也可在本页直接改）
  onRealInput(e) {
    this.setData({ realMonthYuan: e.detail.value }, () => {
      this.computeRealGap();
      // 🔴 R554：找铺面模式下这个数决定「可承受最高月租」⇒ 必须重算结论（不只是重算差额）
      if (this.data.mode !== 'forward' && this.data.result) {
        this.setData({ 'result.insight': this.buildInsight(this.data.result.rows) });
      }
      this.checkAmounts(); // 🔴 R595：改真实月营收即体检
      // 🔴 R992：参考模式没有预填数要改 ⇒ 只更新面积/营收估算说明，不弹窗问改数
      this.refreshEnergyRef();
    });
  },

  // 🔴 R553：让矩阵回答「我差多少」而不只是「要卖多少」。
  //   取「现状行」= 人数/毛利率都取档位第 1 档（进页时就是他的真实值）+ 目标利润那行；
  //   再拿他的真实月营收到这两条线上比，给一句话结论（日亏 / 日差 / 日超）。
  //   为什么不给每行都标：差额依赖"现状"这一行，标满整表只是噪声（豆包同判）。
  computeRealGap() {
    const r = this.data.result;
    const real = Number(this.data.realMonthYuan);
    if (!r || !r.rows || !r.rows.length || !(real > 0)) {
      if (this.data.realGap) this.setData({ realGap: null });
      return;
    }
    // ⚠️ "现状"取他**填的那个数**（种子里的），不是档位第一档 ——
    //   毛利率档位是 [m−5, m, m+5]，第一档是 m−5，拿它当现状会匹配到错误的行。
    const seed = this._seed || {};
    const baseLabor = Number(seed.labor) || Number((this.data.dims.labor || [])[0]);
    const baseMargin = Number(seed.margin) || Number((this.data.dims.margin || [])[0]);
    let row = null;
    for (let i = 0; i < r.rows.length; i++) {
      const x = r.rows[i];
      if (x.invalid) continue;
      if (Number(x.labor) !== baseLabor || Number(x.marginPct) !== baseMargin) continue;
      // 目标利润取最大的那档（= 他填的目标；保本行是 0）
      if (!row || Number(x.targetYuan) > Number(row.targetYuan)) row = x;
    }
    if (!row || row.breakMonthly == null) { this.setData({ realGap: null }); return; }
    const beM = Number(row.breakMonthly);
    const tgM = row.targetMonthly == null ? beM : Number(row.targetMonthly);
    const dBe = Math.round(real - beM);            // 月差额 vs 保本
    const dTg = Math.round(real - tgM);            // 月差额 vs 目标
    const daily = Math.round(dBe / 30);
    let text;
    if (dBe < 0) text = fmt(M.realGapLoss, { a: Math.abs(dBe), b: Math.abs(daily) });
    else if (dTg < 0) text = fmt(M.realGapShort, { a: Math.abs(dTg), b: Math.abs(Math.round(dTg / 30)) });
    else text = fmt(M.realGapOver, { a: dTg, b: Math.round(dTg / 30) });
    this.setData({ realGap: { text, cls: dBe < 0 ? 'bad' : (dTg < 0 ? 'warn' : 'ok') } });
  },

  // 🔴 R990（李老师 22:4x 拍板）：填了「人工每月总额」就按总额固定走 —— 不再拿总额 ÷ 首档人数
  //   去平均再乘 3 人（旧 R552 会把 20000 变 30000，老板看不懂也不认可）。
  //   要看"多请一个人"，用「人均工资」模式（总额留空）。
  laborTotalFor(laborN) {
    const lt = Number(this.data.global.laborTotalYuan);
    if (!(lt > 0)) return undefined;
    if (!(Number(laborN) > 0)) return lt;
    return lt;
  },

  laborHintOf() {
    const T = this.data.t;
    const lt = Number(this.data.global.laborTotalYuan);
    if (!(lt > 0)) return '';
    return fmt(T.laborTotalHint, { a: MoneyFmt.formatYuan(lt) });
  },

  // 🔴 R944-2b：推广/广告费（每月，元）—— 进固定项 key=promo（与单页同一口径）
  onPromoInput(e) {
    this.setData({ promoYuan: e.detail.value }, () => { this.checkAmounts(); this.buildCash(); });
  },

  // ===== 🔴 R953：找铺面能耗「水电气」（物业费另有输入项）—— 半变动模型（R950 一致结论 §二）=====
  //   有预估营业额：月额 = max(面积×25, 1,200) + 3.5%×预估营业额；
  //   没填营业额：退回面积曲线（线性插值、去跳档）作可改的固定预填额；
  //   预填展示成区间（估算值 ±10%）+ 「先按 X 填上」；有上月账单直接改账单数。
  // 🔴 R993：参考模式下的水电气与明细表同一口径 —— 取最接近租金档的保本行水电气，
  //   不再用退役的「面积曲线估月额」（那个数既不进表、又和表里数打架）。
  energyRefRowYuan() {
    const area = Number(this.data.global && this.data.global.area) || 0;
    const rentYuan = Number(this.data.cash && this.data.cash.rentYuan) || 0;
    const rows = (this.data.result && this.data.result.rows) || [];
    let best = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.invalid || r.breakMonthly == null || r.targetYuan !== 0) continue;
      if (!best || Math.abs(r.rent - rentYuan) < Math.abs(best.rent - rentYuan)) best = r;
    }
    if (best && best.energyYuan != null) return Number(best.energyYuan) || 0;
    return energyFixedBaseYuan(area);
  },
  refreshEnergyRef() {
    // 账单反算（bill）/老板手填（manual）来源不被面积/业态/营业额变化覆盖
    if (this.data.energyManual || this.data.energySrc === 'bill') return;
    // 🔴 R996：常显区只留一句白话，固定底子（1,200 / 25 元/㎡）与 3.5% 全部收进「指标怎么算」折叠说明
    this.setData({ energySrc: 'ref', energyManual: false, energyNoteText: '' }, () => this.buildCash());
  },
  onEnergyBill(e) {
    const val = e.detail.value;
    if (String(val == null ? '' : val).trim() === '') {
      // 清空账单 ⇒ 回到行业参考公式（不是当 0 水电）
      this.setData({ energyBillYuan: '', energyManual: false, energySrc: 'ref' }, () => this.refreshEnergyRef());
      return;
    }
    // 老板填了真实月账单 ⇒ 按这个固定月额算（之后改面积不再覆盖）
    this.setData({
      energyBillYuan: val,
      energyManual: true,
      energySrc: 'manual',
      energyNoteText: M.energyManualNote,
    }, () => { this.checkAmounts(); this.buildCash(); });
  },
  onAvgPrice(e) {
    this.setData({ avgPriceYuan: e.detail.value }, () => this.refreshGuests());
  },
  // 客单价变了：按已有结果的每行保本月营收，重算「每天约 N 位」
  refreshGuests() {
    const r = this.data.result;
    if (!r || !r.rows) return;
    const avg = Number(this.data.avgPriceYuan);
    const T = this.data.t;
    const rows = r.rows.map((x) => {
      const merged = Object.assign({}, x, {
        guestsText: (avg > 0 && x.breakMonthly != null && x.breakMonthly > 0)
          ? fmt(T.rowGuestsTpl, { n: Math.round(x.breakMonthly / avg / 30) }) : '',
        guestsTargetText: (avg > 0 && x.targetMonthly != null && x.targetMonthly > 0)
          ? fmt(T.rowGuestsTpl, { n: Math.round(x.targetMonthly / avg / 30) }) : '',
      });
      merged.guestsCell = guestsCellOf(merged, T, avg);
      return merged;
    });
    this.setData({ 'result.rows': rows });
  },
  onOpeningInput(e) {
    this.setData({ openingYuan: e.detail.value }, () => {
      this.checkAmounts(); this.buildCash(); this.refreshPaybackNote();
    });
  },
  onDepositMonth(e) { this.setData({ depositMonthIdx: Number(e.detail.value) || 0 }, () => this.buildCash()); },
  onPrepayMonth(e) { this.setData({ prepayMonthIdx: Number(e.detail.value) || 0 }, () => this.buildCash()); },
  onReserveMonth(e) { this.setData({ reserveMonthIdx: Number(e.detail.value) || 0 }, () => this.buildCash()); },

  // ===== 🔴 R325：钱够不够开 · 能撑几个月（R944 升级为「开店要投多少」）=====
  //   定位：矩阵答「稳态能不能赚钱」（要卖多少才保本），这块答「有没有命等到稳态」。
  //   老板自己会算够不够，但他系统性漏算四笔：押金 / 预付租金 / 首批货款 / 开业前爬坡期。
  onCashInput(e) {
    const key = e.currentTarget.dataset.key;
    const cash = this.data.cash;
    cash[key] = e.detail.value;
    this.setData({ cash });
    this.checkAmounts(); // 🔴 R595：改现金需求即体检
    this.buildCash();
  },

  // 从矩阵结果反推「每月固定支出」。
  //   🔴 引擎口径（cloudfunctions/calcSandbox/service.js:100）：保本营收 = 固定费用 ÷ 综合毛利率
  //      ⇒ 固定费用 = 保本营收 × 毛利率。
  //      这里用页面展示的毛利率（grossMarginPct）反推；若存在平台佣金，算出来的固定费用**略偏高**
  //      ⇒ 能撑月数偏少 ⇒ 结论偏保守（安全方向，宁可说紧不说松）。
  //   取「目标利润 = 0（保本行）」且租金最接近老板填的那一档。
  fixedMonthlyYuan(rentYuan) {
    const rows = (this.data.result && this.data.result.rows) || [];
    let best = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.invalid || r.breakMonthly == null || r.targetYuan !== 0) continue;
      if (!best || Math.abs(r.rent - rentYuan) < Math.abs(best.rent - rentYuan)) best = r;
    }
    if (!best) return null;
    // 🔴 R336 修双计：必须用**不含摊销**的固定费用。
    //   原因：「签约到开业要拿」里已经把装修/设备一次性扣掉了；若每月净流出再用**含摊销**的固定费用，
    //   同一笔装修钱被扣两次 ⇒ 剩余现金被高估消耗 ⇒ 能撑月数被**低估**（方向保守，但账是错的）。
    //   摊销不是现金流出 —— 它只是把已经花掉的钱摊到账上。
    if (best.fixedExAmort != null && best.fixedExAmort > 0) {
      // 行里的固定费用是按「该行档位租金」算的；老板填的租金可能不在档位上（如填 5500、最近档 5000）
      // ⇒ 用房租金替换档位租金，避免房租部分跟着档位走。
      const rentDelta = rentYuan - (Number(best.rent) || 0);
      // 🔴 R530（2026-10-27 审计 P2）：**必须 Number()** —— `fixedExAmort` 来自
      //   `api.fenToYuan()`（utils/api.js:88-92 `v.toFixed(d)`），返回的是**字符串**。
      //   不转数字时 `"14250" + 0` = `"142500"`（放大 10 倍）、`"14250" + 3000` = `"142503000"`（放大 1 万倍）
      //   ⇒ 「每月净流出」暴涨 ⇒ 「能撑几个月」恒判「危险」，真值 6.5 个月/safe 的店会被自己的工具吓退。
      return Math.round(Number(best.fixedExAmort) + rentDelta);
    }
    // 兜底（旧结果没有该字段）：仍按「保本营收 × 毛利率」反推，宁可保守
    return Math.round(best.breakMonthly * best.marginPct / 100);
  },

  buildCash() {
    const T = this.data.t;
    const c = this.data.cash;
    const g = this.data.global || {};
    const area = Number(this.data.global.area) || 0;
    const rentYuan = Number(c.rentYuan) || 0;
    const budgetYuan = Number(c.budgetYuan) || 0;
    // 金额换算一律走统一入口（check_money_precision：页面内不得手写 * 100）
    const y2f = (v) => api.yuanToFen(v);

    // 金额显示：≥1 万用「万」，否则用「元」（单位都取自 terms，不硬写中文）
    // R411：走单源（分→元→万 的阈值换算收进 utils/moneyFmt.js）
    const money = (fen) => MoneyFmt.formatFen(fen, { wanUnit: T.cashWan, yuanUnit: T.yuan });
    const fill = (tpl, map) => fmt(tpl, map);

    const fixedMonthly = this.fixedMonthlyYuan(rentYuan);
    // 🔴 R944：押金/预付月数可选（原「押1付3」写死）；备用金 = 每月固定开销（含房租）× 月数（可选 0/3/6，默认 3）
    //   口径：押金可退、不算花掉；预付租金不与月度房租重复计；备用金是留着补亏损的活钱。
    const dm = Number((this.data.depositMonthOptions || [1])[this.data.depositMonthIdx]) || 1;
    const pm = Number((this.data.prepayMonthOptions || [3])[this.data.prepayMonthIdx]) || 3;
    const rmRaw = Number((this.data.reserveMonthOptions || [0, 3, 6])[this.data.reserveMonthIdx]);
    const rm = isFinite(rmRaw) && rmRaw >= 0 ? rmRaw : 3;
    const openingFen = Math.round(y2f(this.data.openingYuan));
    const presetNow = (this.data.presets && this.data.presets[this.data.presetIdx])
      ? findPreset(this.data.presets[this.data.presetIdx].key) : null;
    const laborYuan = Number(this.laborEffYuan(presetNow)) || 0;
    // 🔴 R993：参考模式下备用金的水电气与表格同口径（取保本行水电气，不再用面积曲线估月额）
    const energyYuan = (this.data.energySrc === 'ref')
      ? this.energyRefRowYuan()
      : (Number(this.data.energyBillYuan) || 0);
    const manageYuan = Number(g.manageYuan) || 0;
    const reserveBaseYuan = rentYuan + laborYuan + energyYuan + manageYuan;
    const reserveFen = rm > 0 ? Math.round(y2f(Math.round(reserveBaseYuan * rm))) : 0;
    // 🔴 R946：建店成本（装修/设备/加盟/转让）统一从上方「建店成本」卡取，现金卡不再重复问设备；
    //   加盟费、转让费虽然不进月度摊销（转让默认不摊），但签约时要真金白银付 ⇒ 必须算进「要准备多少钱」。
    const franchiseFen = Math.round(y2f(g.buildFranchiseYuan));
    const transferFen = Math.round(y2f(g.buildTransferYuan));
    const r = OpenCash.estimateOpenCash({
      areaM2: area,
      // 🔴 R615 审计 P9：老板在「建店成本」里填过装修 ⇒ 现金卡必须用这笔钱，
      //   不能再按 面积×900 元/㎡ 另估一个（同屏同一笔钱两个数）。留空才回落估算。
      decorFen: y2f(g.buildDecorYuan),
      rentFen: y2f(rentYuan),
      depositMonths: dm,
      prepayMonths: pm,
      budgetFen: y2f(budgetYuan),
      equipFen: y2f(g.buildEquipYuan),
      stockFen: y2f(c.stockYuan),
      fixedMonthlyFen: y2f(fixedMonthly),
    });

    if (!r.ok) { this.setData({ cashRes: null }); return; }

    // 🔴 R946：总额 = 建店成本（装修+设备+加盟+转让）+ 押金+预付+首批 + 开办/其他 + 备用金；对照「手上现金」
    const totalFen = r.cashNeedFen + franchiseFen + transferFen + openingFen + reserveFen;
    const remainFen = r.budgetFen > 0 ? r.budgetFen - totalFen : null;
    const burnFen = y2f(Math.round(reserveBaseYuan));
    const runwayMonths = (remainFen != null && remainFen >= 0 && burnFen > 0)
      ? Math.round((remainFen / burnFen) * 10) / 10 : null;

    const partsText = fill(T.cashPartsText, {
      decor: money(r.decorFen),
      equip: r.equipMissing ? T.cashEquipMissing : money(r.equipFen),
      franchise: money(franchiseFen),
      transfer: money(transferFen),
      deposit: money(r.depositFen),
      prepay: money(r.prepayFen),
      stock: r.stockMissing ? T.cashStockMissing : money(r.stockFen),
      open: money(openingFen),
      reserve: money(reserveFen),
    });

    // 🔴 缺设备/货款 ⇒ 上面的现金需求只是**下限**，此时不给「够/能撑几个月」的结论。
    //   反例：60㎡/租5000 只算装修+押金+预付是 7.4 万，看起来能撑 11 个月；
    //   但补上 8 万设备后只剩 4.6 万、只撑 4 个月 —— 先报「够」就是把人往坑里带。
    //   例外：连**下限**都不够（short）是确定性结论，照报。
    const incomplete = r.equipMissing || r.stockMissing;
    let verdictText = '';
    let levelCls = '';
    if (!r.budgetFen) {
      verdictText = T.cashNeedBudget;
    } else if (remainFen < 0) {
      verdictText = fill(T.cashLevelShort, { gap: money(-remainFen) });
      levelCls = 'warn';
    } else if (incomplete) {
      verdictText = T.cashIncompleteNote;
    } else if (runwayMonths == null) {
      verdictText = fill(T.cashRemainText, { remain: money(remainFen) });
    } else if (runwayMonths >= 3) {
      verdictText = fill(T.cashLevelSafe, { m: String(runwayMonths) });
      levelCls = 'ok';
    } else if (runwayMonths >= 1) {
      verdictText = fill(T.cashLevelTight, { m: String(runwayMonths) });
      levelCls = 'warn';
    } else {
      verdictText = fill(T.cashLevelDanger, { remain: money(remainFen) });
      levelCls = 'warn';
    }

    this.setData({
      cashRes: {
        needText: fill(T.cashNeedText, { need: money(totalFen) }),
        partsText,
        // 🔴 未填设备/货款 ⇒ 明确说「实际更多」，绝不让下限当成完整数（R324 的 equipMissing/stockMissing）
        noteText: '',
        verdictText,
        levelCls,
      },
    });
  },

  // 🔴 R334：本业态的「人工参考值」—— 老板没填时用它兜底，并**明说是参考值**。
  //   来源：costMeta 里的 defaultYuan（如火锅 25000）；没有则按「人均 × 2 人」折一个（面馆 9000）。
  //   🔴 不给 0：labor_total 分支乘 0 会让保本虚低，是最危险的方向。
  laborRefYuan(preset) {
    if (!preset) return 0;
    const m = (preset.costMeta || []).filter((x) => x.itemKey === 'labor')[0];
    if (m && Number(m.defaultYuan) > 0) return Number(m.defaultYuan);
    const u = preset.params && preset.params.laborUnitYuan ? Number(preset.params.laborUnitYuan.v) : 0;
    if (u > 0) return Math.round(u * 2);
    return 0;
  },

  // 🔴 R334：实际采用的人工总额 = 老板填的；没填则用参考值。
  laborEffYuan(preset) {
    const v = Number(this.data.global.laborTotalYuan);
    if (v > 0) return v;
    const ref = this.laborRefYuan(preset);
    return ref > 0 ? ref : undefined;
  },

  // 🔴 R332：某一行的人工成本（元/月）—— 给明细表加「人工/月」列。
  //   🔴 必须走 assembleItems，不能自己按「人数 × 工资」算：
  //     · 面馆是 labor_total（人数 × 预设工资 × 城市系数）
  //     · **火锅半自助是 fixed 25000（跟人数完全无关）** ⇒ 自己乘就会算错。
  laborOf(rentYuan, laborN) {
    const preset = findPreset(this.data.presets[this.data.presetIdx].key);
    if (!preset) return null;
    const tiers = ['tier1', 'tier23', 'county'];
    const coef = CITY_COEF[tiers[this.data.cityIdx] || 'tier23'] || CITY_COEF.tier23;
    // 🔴 R335：与 buildClean 同口径 —— 总额优先，否则 人数 × 人均
    const lt = Number(this.data.global.laborTotalYuan);
    const un = Number(this.data.global.laborUnitYuan);
    const { fixedItems } = assembleItems(preset, {
      area: Number(this.data.global.area) || 0,
      headcount: laborN,
      rentYuan,
      // 🔴 R552：走 laborTotalFor（有总额时按当前人均递增），否则人数档位是假的
      laborTotalYuan: this.laborTotalFor(laborN),
      laborUnitYuan: (lt > 0 || !(un > 0)) ? undefined : un,
      fixedYuan: { rent: rentYuan, manage: this.data.global.manageYuan },
      buildItems: this.buildItems(),
    }, coef);
    let fen = 0;
    for (let i = 0; i < fixedItems.length; i++) {
      if (fixedItems[i].key === 'labor') fen += Number(fixedItems[i].fen) || 0;
    }
    return fen > 0 ? Math.round(fen / 100) : null;
  },

  // 🔴 R331：固定费用构成 —— 让老板能核对「这个保本点是怎么来的」。
  //   做法：用**同一个** assembleItems（前端同源）把固定项重算一遍；
  //   🔴 与引擎返回的 fixed_ex_amort 对账，差 >1 元就整个不显示 —— 宁可不说，也不给一个对不上的拆项。
  fixedBreakOf() {
    const r = this.data.result;
    if (!r || !r.rows || !r.rows.length) return null;
    const row = r.rows[0];
    if (!row || row.invalid || row.fixedExAmort == null) return null;

    const preset = findPreset(this.data.presets[this.data.presetIdx].key);
    if (!preset) return null;
    const tiers = ['tier1', 'tier23', 'county'];
    const coef = CITY_COEF[tiers[this.data.cityIdx] || 'tier23'] || CITY_COEF.tier23;
    const ltYuan = Number(this.data.global.laborTotalYuan);

    // 🔴 R944-2a：固定费用构成必须按同一套能耗入参装配（否则与引擎 fixed_ex_amort 对不上 ⇒ 整块被隐掉）
    const _eForBreak = { noEnergyRentFallback: true };
    const _eBillForBreak = Number(this.data.energyBillYuan) || 0;
    // 🔴 R996：唯一算法 = 半变动（固定段 + 3.5%×营业额），固定段与引擎同源
    if (this.data.energySrc === 'ref') {
      const _fb = energyFixedBaseYuan(Number(this.data.global.area) || 0);
      if (_fb > 0) { _eForBreak.energyBaseYuan = _fb; _eForBreak.energyFeePct = ENERGY_VC_PCT; }
    } else if (_eBillForBreak > 0) {
      if (this.data.energySrc === 'bill' && Number(this.data.energyRate) > 0) {
        _eForBreak.energyFeePct = Number(this.data.energyRate);
      } else {
        _eForBreak.energyYuan = _eBillForBreak;
      }
    }
    const { fixedItems } = assembleItems(preset, Object.assign({
      area: Number(this.data.global.area) || 0,
      headcount: row.labor,
      rentYuan: row.rent,
      laborTotalYuan: this.laborTotalFor(row.labor),   // 🔴 R552：同 buildClean，按当前人均递增
      fixedYuan: { rent: row.rent, manage: this.data.global.manageYuan },
      buildItems: this.buildItems(),
    }, _eForBreak), coef);
    const _pFen = api.yuanToFen(this.data.promoYuan);
    if (_pFen > 0) fixedItems.push({ key: 'promo', fen: _pFen });

    let sumFen = 0;
    const byKey = {};
    for (let i = 0; i < fixedItems.length; i++) {
      const f = Number(fixedItems[i].fen) || 0;
      sumFen += f;
      const k = fixedItems[i].key;
      byKey[k] = (byKey[k] || 0) + f;
    }

    const engineYuan = Number(row.fixedExAmort);
    // 对账：同源函数 + 同参数 ⇒ 必须相等；不等说明两侧参数包/入参已分叉 ⇒ fail-closed
    if (!(engineYuan > 0) || Math.abs(sumFen / 100 - engineYuan) > 1) return null;

    const T = this.data.t;
    // R411：走单源（两处同形，一并收口）
    const money = (fen) => MoneyFmt.formatFen(fen, { wanUnit: T.cashWan, yuanUnit: T.yuan });

    const rows = [
      { key: 'rent', name: T.fixedBreakRent, text: money(byKey.rent || 0) },
      { key: 'labor', name: T.fixedBreakLabor, text: money(byKey.labor || 0) },
      { key: 'utility', name: T.fixedBreakUtility, text: money(byKey.utility || 0) },
    ];
    const other = sumFen - (byKey.rent || 0) - (byKey.labor || 0) - (byKey.utility || 0);
    if (other > 0) rows.push({ key: 'other', name: T.fixedBreakOther, text: money(other) });
    return rows;
  },

  // ===== 装配单行的 clean 参数（与单测口径一致，走 assembleItems 唯一入口）=====
  buildClean(preset, coef, rentYuan, laborN, marginPct, targetYuan, cityTier, otherPctArg) {
    const buildItems = this.buildItems();
    // 🔴 R335（B 方案）：两条路都留，优先级从高到低
    //   ① 老板直接填了「人工总额」⇒ 用它（覆盖人数×人均）
    //   ② 否则用「人数 × 人均」（人均老板可改，默认取业态值）
    const ltYuan = Number(this.data.global.laborTotalYuan);
    const unitYuan = Number(this.data.global.laborUnitYuan);
    const input = {
      area: Number(this.data.global.area) || 0,
      headcount: laborN,
      rentYuan,
      // 🔴 R552：同 laborOf —— 有总额时按当前人均递增，否则"多请一个人"算不出来
      laborTotalYuan: this.laborTotalFor(laborN),
      laborUnitYuan: (ltYuan > 0 || !(unitYuan > 0)) ? undefined : unitYuan,
      fixedYuan: { rent: rentYuan, manage: this.data.global.manageYuan },
      buildItems,
    };
    // 🔴 R944：水电燃气按「每月合计」金额进固定成本（基数），并禁止回落「房租×比例」派生（R557 审计高估 28%~113%）。
    //   随营业额的费率联动在第二批（终裁 A 案）—— 本批先止损：错误数据下线 + 行业参考预填可改。
    input.noEnergyRentFallback = true;
    const eBill = Number(this.data.energyBillYuan) || 0;
    // 🔴 R996：唯一算法 = 半变动（固定段 + 3.5%×营业额），常显区不摊开底子；
    //   填了真实账单按固定月额，种子账单按反算费率。
    if (this.data.energySrc === 'ref') {
      const fb = energyFixedBaseYuan(Number(this.data.global.area) || 0);
      if (fb > 0) { input.energyBaseYuan = fb; input.energyFeePct = ENERGY_VC_PCT; }
      else if (eBill > 0) input.energyYuan = eBill;
    } else if (eBill > 0) {
      if (this.data.energySrc === 'bill' && Number(this.data.energyRate) > 0) {
        input.energyFeePct = Number(this.data.energyRate);
      } else {
        input.energyYuan = eBill;
      }
    }
    const { fixedItems, varItems } = assembleItems(preset, input, coef);
    // 🔴 R944-2b：推广/广告费（每月金额）→ 固定项 key=promo
    const promoFen = api.yuanToFen(this.data.promoYuan);
    if (promoFen > 0) fixedItems.push({ key: 'promo', fen: promoFen });
    // 🔴 R525：其他杂支 % 覆盖（与 index 的 `buildPresetParam` 同一规则，逐字对齐）：
    //   0 ⇒ **剔除**该项（老板认为没这笔）；>0 ⇒ 用老板的值；非数字/负数 ⇒ 原样按预设走。
    //   不做这层，单页改成 0 后矩阵仍扣 2% ⇒ 两页保本额不一致且零报错。
    // 🔴 R557：`otherPct` 现在由**每一行**传入（它成了可扫维度）；不传才回落全局值。
    const otherRaw = (otherPctArg === undefined) ? this.data.otherPct : otherPctArg;
    const varFinal = (otherRaw === null || otherRaw === undefined || otherRaw === '')
      ? varItems
      : varItems.map((v) => {
          if (v.key !== 'other') return v;
          const n = Number(otherRaw);
          if (!isFinite(n) || n < 0) return v;
          return n > 0 ? { key: 'other', pct: n } : null;
        }).filter(Boolean);
    return {
      cityTier,
      bizType: bizKeyOfPreset(preset.presetKey),
      fixedItems,
      varItems: varFinal,
      buildItems,
      grossMarginPct: marginPct,
      targetProfitFen: api.yuanToFen(targetYuan),
      expectedRevenueFen: 0,
    };
  },
  // 全局开店投入 → buildItems（与 bizPreset.resolveBuild 同形：[{key,fen,years}]）
  // 🔴 R336：4 项各自年限。老板只要知道「每样花了多少、几年摊回去」，不需要懂会计。
  buildItems() {
    const g = this.data.global || {};
    const it = [];
    const add = (key, yuanRaw, yearsRaw, forceYears) => {
      const fen = api.yuanToFen(yuanRaw);
      if (!(fen > 0)) return;
      // forceYears 用 0 表示「不摊」——引擎是 `if (years > 0) amort += ...`，
      // 所以 years:0 **不参与摊销但仍计入 build_total**（回本月数要用总额），正是转让费要的。
      const years = (forceYears === 0) ? 0 : buildYearsOf(key, yearsRaw);
      // 🔴 R556：`years: 0` 必须带 `no_amort: true` 才能过云端校验 ——
      //   否则会和"老板清空了年限输入框"混成同一种输入（那种必须拒，防静默出数）。
      const item = { key: key, fen: fen, years: years };
      if (years === 0) item.no_amort = true;
      it.push(item);
    };
    add('decor', g.buildDecorYuan, g.buildDecorYears);
    add('equip', g.buildEquipYuan, g.buildEquipYears);
    add('franchise', g.buildFranchiseYuan, g.buildFranchiseYears);
    add('transfer', g.buildTransferYuan, g.buildTransferYears,
      g.buildTransferAmort ? undefined : 0);
    // 一项都没填 ⇒ 退回业态参考值（同 resolveBuild「两条路二选一」，**不叠加**；
    //   也不做「填了一项就替你补其他项」——那会让老板以为填的是全量）
    const pst = findPreset(this.data.presets[this.data.presetIdx].key);
    const ref = (pst && pst.buildRef) || [];
    const base = it.length ? it : ref.map((b) => ({ key: b.key, fen: Number(b.fen), years: Number(b.years) }));
    // 🔴 R944-2a：资金卡的「开办/不可预见」也进建店一次性（引擎 BUILD_KEYS 已有 other）——
    //   它原来只进现金总额，不进回本/摊销；接进来后回本线与「建店合计」才把这份钱算上。
    const opFen = api.yuanToFen(this.data.openingYuan);
    if (opFen > 0) base.push({ key: 'other', fen: opFen, years: BUILD_DEFAULT_YEARS.other || 3 });
    return base;
  },

  // 合计 + 每月摊销 的展示文本（纯派生，直接读 buildItems 同一份结果，不另算一套）
  buildSumOf() {
    const T = this.data.t || {};
    const items = this.buildItems();
    let totalFen = 0;
    let amortFen = 0;
    for (let i = 0; i < items.length; i++) {
      const fen = Number(items[i].fen) || 0;
      const years = Number(items[i].years) || 0;
      totalFen += fen;
      if (years > 0) amortFen += fen / (years * 12);
    }
    if (!(totalFen > 0)) return '';
    // R411：走单源（两处同形，一并收口）
    const money = (fen) => MoneyFmt.formatFen(fen, { wanUnit: T.cashWan, yuanUnit: T.yuan });
    return String(T.buildSumText || '{total} · {amort}')
      .replace('{total}', money(totalFen))
      .replace('{amort}', money(amortFen));
  },

  // 🔴 R998：按「建店投入 ÷ 目标月利润」给一句静态回本参考，只取 dims.target 这个输入数组；
  //   与租金/人数/毛利率无关，故不进逐行矩阵；改投入或目标档即实时重算。
  paybackNoteOf() {
    const T = this.data.t || {};
    let fen = 0;
    const items = this.buildItems();
    for (let i = 0; i < items.length; i++) fen += Number(items[i].fen) || 0;
    const totalYuan = fen / 100;
    const tg = (this.data.dims && this.data.dims.target) || [];
    const nums = [];
    for (let i = 0; i < tg.length; i++) {
      const v = Number(tg[i]);
      if (isFinite(v) && v > 0 && nums.indexOf(v) < 0) nums.push(v);
    }
    if (!(totalYuan > 0) || !nums.length) return T.paybackNoteNone || '';
    nums.sort((a, b) => a - b);
    // 档位多时只给最小/最大两档，避免一句话拉太长
    const picks = nums.length > 2 ? [nums[0], nums[nums.length - 1]] : nums;
    const parts = picks.map((v) => fmt(T.paybackNoteItem, {
      target: commaOf(v), m: Math.round((totalYuan / v) * 10) / 10,
    }));
    return fmt(T.paybackNoteTpl, { total: commaOf(Math.round(totalYuan)), list: parts.join('、') });
  },
  refreshPaybackNote() {
    this.setData({ paybackNote: this.paybackNoteOf() });
  },

  // 转让费「计入摊销」勾选（默认不勾 = 买位置的钱不摊）
  onTransferAmortTap() {
    const global = this.data.global;
    global.buildTransferAmort = !global.buildTransferAmort;
    this.setData({ global }, () => {
      this.setData({ buildSumText: this.buildSumOf() });
      this.refreshPaybackNote();
    });
  },

  // ===== R297 第二轮：四档维度体检（越界即人话，绝不静默送云）=====
  //   dims 是自由文本数组；空档由 onGenerate 自己跳过（不在这里判），只管**填了却越界**。
  badDimOf() {
    const d = this.data.dims || {};
    const chk = (arr, name, min, max) => {
      const list = arr || [];
      for (let i = 0; i < list.length; i++) {
        const raw = String(list[i] === undefined || list[i] === null ? '' : list[i]).trim();
        if (raw === '') continue;                 // 空档 = 没填，不算越界
        const v = Number(raw);
        if (!isFinite(v)) continue;               // 非数字由 onGenerate 跳过
        if (v < min || v > max) return `第 ${i + 1} 档${name}要在 ${min}~${max}（现在填了 ${raw}）`;
      }
      return '';
    };
    return chk(d.margin, '毛利率', 0, 100)
      || chk(d.rent, '房租', 0, 100000000)
      || chk(d.labor, '人数', 0, 999)
      || chk(d.target, '目标利润', 0, 100000000);
  },

  // ===== 生成矩阵（批量送云）=====
  // 🔴 R548：「高级维度」折叠整块撤掉 —— 四维全部平铺。原 onToggleAdv/buildAdvNote/advOpen
  //   一并删除（连带"只取第 1 档"门控）：每档都有默认值、展开也不拦他填，折叠只剩藏变量。

  // 🔴 R528：明细表「更多列 / 收起」—— 纯显示开关，不重算、不改数据
  //   （rows 里 14 个字段一直都在，只是屏幕上不渲染那一列）
  onToggleCols() {
    this.setData({ colsOpen: !this.data.colsOpen });
  },
  // 🔴 R991：指标说明折叠开关（默认收起，点开看每条怎么算）
  onHowtoToggle() {
    this.setData({ howtoOpen: !this.data.howtoOpen });
  },

  async onGenerate() {
    if (this.data.loading) return;
    const presetKey = this.data.presets[this.data.presetIdx].key;
    const preset = findPreset(presetKey);
    if (!preset) { api.toastError({ msg: '请选择经营类型' }); return; }
    const tiers = ['tier1', 'tier23', 'county'];
    const cityTier = tiers[this.data.cityIdx] || 'tier23';
    const coef = CITY_COEF[cityTier] || CITY_COEF.tier23;
    // 🔴 R297 第二轮：四档维度是**自由文本**（onDimInput 只管存、onGenerate 只判 isFinite）
    //   ⇒ 老板把「毛利率」填 150 / 房租填 -8000 时，旧码照发不误；云端矩阵分支当年又**零校验**
    //   ⇒ 保本 46111→18444 元、房租负数→19444 元，**零提示**（静默错账，方向还是"更好看"）。
    //   这里先挡一道：省一次云调用，且当场说清"第几档、哪一项、超了什么范围"。
    const badDim = this.badDimOf();
    if (badDim) { api.toastError({ msg: badDim }); return; }
    // 🔴 R595：金额/数值读不成 ⇒ 生成前硬拦。
    //   为什么必须拦：① 开店投入/真实月营收走 yuanToFen，对「12,000」fail-soft 返回 0（0 是合法值）
    //   ② 维度档位走 isFinite，读不成会被**静默跳过**（悄悄少算一档）。
    //   两种都零报错，老板会拿一张算错的矩阵去做决策。⇒ 只判定、不改数、不替老板去逗号。
    const badAmounts = AmountInput.findUnreadable(this.amountFields());
    if (badAmounts.length) {
      const names = badAmounts.map((b) => this.amountLabelOf(b.key)).join('、');
      wx.showModal({
        title: TERMS.ui.amountBadTitle,
        content: fmt(TERMS.ui.amountBadBodyGen, { list: names }),
        showCancel: false,
      });
      return;
    }
    const { rent, labor, margin, target } = this.data.dims;
    // 🔴 R548：四维一律全量参与（原收起态只取第 1 档）。行数由上限 1000 守，不用靠折叠压。
    // 🔴 R926an：杂支%不再作为矩阵档位（只按单页传入的全局 otherPct 算，不静默多扫一档）。
    // 🔴 R990：填了人工总额 ⇒ 工资按总额固定、与人数无关 ⇒ 人数多档只会生成一堆完全相同的行，
    //   收敛为 1 档（取第一个有效人数），页面 laborHint 明说原因。
    const ltFixed = Number(this.data.global.laborTotalYuan) > 0;
    const firstLabor = (labor || []).filter((x) => x !== '' && x !== null && x !== undefined)[0];
    const laborUse = ltFixed ? (firstLabor !== undefined ? [firstLabor] : []) : (labor || []);
    const marginUse = margin || [];
    // 🔴 R991：目标利润档位没填 0 时也自动补一行「目标利润=0（保本）」，保证任何情况下都能看到
    //   现金保本 / 含摊销保本 / 保本日均 / 保本进店人数这些盈亏平衡指标（老板不知道要手填 0 行）。
    const targetValid = (target || []).filter((x) => x !== '' && x !== null && x !== undefined && isFinite(Number(x)));
    const targetHasZero = targetValid.some((x) => Number(x) === 0);
    const targetUse = (targetValid.length && !targetHasZero) ? ['0'].concat(target || []) : (target || []);
    const otherGlobal = (this.data.otherPct === null || this.data.otherPct === undefined || this.data.otherPct === '')
      ? null : Number(this.data.otherPct);
    const cleanArr = [];
    const meta = []; // 与 cleanArr 对齐的维度标注
    for (const r of rent) for (const l of laborUse) for (const m of marginUse) for (const tg of targetUse) {
      // 🔴 R615 审计 P5：空档 = 「没填」，必须与 badDimOf 同语义直接跳过。
      //   旧码 Number('') === 0 ⇒ 生成 rent=0 / labor=0 的假行（人工归零使保本腰斩），
      //   零报错且方向乐观。实测空 1 档 ⇒ 8 行里 6 行含 0。
      //   注意：数字 0 是合法档位（目标利润 0 = 保本行），不在跳过之列。
      if ([r, l, m, tg].some((x) => x === '' || x === null || x === undefined)) continue;
      const rv = Number(r), lv = Number(l), mv = Number(m), tgv = Number(tg);
      if (![rv, lv, mv, tgv].every((x) => isFinite(x))) continue;
      const oraw = (otherGlobal !== null && isFinite(otherGlobal) && otherGlobal >= 0) ? otherGlobal : null;
      cleanArr.push(this.buildClean(preset, coef, rv, lv, mv, tgv, cityTier, oraw === null ? undefined : oraw));
      meta.push({ rent: rv, labor: lv, marginPct: mv, targetYuan: tgv, otherPct: oraw });
    }
    if (!cleanArr.length) { api.toastError({ msg: '维度档位不能为空' }); return; }
    // 🔴 R356：云端矩阵分支的 clean_array 上限是 1000（超过直接 fail）。
    //   前端先挡一道并说清「多少行 / 上限多少」，而不是让云端回一句通用错误。
    const MAX_ROWS = 1000;
    if (cleanArr.length > MAX_ROWS) {
      api.toastError({ msg: fmt(M.matrixRowsTooMany, { n: cleanArr.length, max: MAX_ROWS }) });
      return;
    }
    this.setData({ loading: true });
    let shown = false;   // R358：本次是否已把新结果送上屏（决定 catch 里要不要清旧表）
    try {
      // 🔴🔴 R356：**必须分批**。云端 matrix 分支一次返回每行的完整引擎结果（约 1.1KB/行），
      //   960 行时响应 ≈ 1.05MB ⇒ 云开发直接报
      //     `errCode: -501000 response size exceeded 1048576 bytes`
      //   而 api.js 会把它归入 NETWORK_ERROR ⇒ 页面显示「网络不可用，请检查网络连接」
      //   ⇒ 老板以为手机网络坏了，反复重试（实测：960 行 3.6 秒失败、0 行结果、无有效提示）。
      //   每批 150 行 ≈ 165KB，安全；批次顺序拼接，行序与 meta 一一对应。
      const CHUNK = 150;
      const allRows = [];
      const rejected = [];
      // 🔴 R357：分批中途失败**不能把已算好的也丢掉**（原来外层 catch ⇒ 整张表空白 + 一句笼统错误，
      //   老板分不清"全错"还是"错了一部分"）。改为逐批 try，失败即停，但保留已算出的行，
      //   并在页面上明说「第 a-b 档没算出来」。
      let failedAt = -1;
      let failedMsg = '';
      for (let off = 0; off < cleanArr.length; off += CHUNK) {
        const part = cleanArr.slice(off, off + CHUNK);
        try {
          const d = await api.call('calcSandbox', { action: 'matrix', clean_array: part });
          const got = d.rows || [];
          for (let k = 0; k < got.length; k++) allRows.push(got[k]);
          (d.rejected || []).forEach((x) => {
            rejected.push({ index: (Number(x.index) || 0) + off, code: x.code, msg: x.msg });
          });
        } catch (e) {
          failedAt = off;
          failedMsg = (e && e.msg) || '';
          break;
        }
      }
      // 第一批就失败 ⇒ 没有可展示的结果，保持原语义：报错退出
      if (failedAt === 0 || (!allRows.length && failedAt > 0)) {
        // 🔴 R358：**必须清掉上一次的结果**。原来只 setData({loading:false}) ⇒ 屏幕上留着旧表，
        //   而老板刚改过租金/目标档位、又只看到一句「网络不可用」⇒ 极易把旧数字当成新结果
        //   （静默错账，方向还是"看着挺好"）。toast 已说明这次没算出来，清空不会让人误以为成功。
        this.setData({ loading: false, result: null });
        api.toastError({ msg: failedMsg });
        return;
      }
      const partialText = failedAt >= 0
        ? fmt(M.matrixPartial, {
          a: failedAt + 1,
          b: Math.min(failedAt + CHUNK, cleanArr.length),
          n: cleanArr.length,
          m: allRows.length,
        })
        : '';
      let rows = allRows.map((res, i) => this.toRow(meta[i], res));
      // 🔴 R615 审计 P4：杠杆必须在 rows 齐了之后用**引擎相邻档差分**回填，不能逐行编公式。
      rows = this.applyLeverByDiff(rows);
      const pivot = this.buildPivot(rows);
      const insight = this.buildInsight(rows);
      // 🔴 R297：云端拒掉的档位（rejected）**必须让人看见** —— 静默丢档 = 老板以为算过了。
      this.setData({
        loading: false,
        countText: fmt(this.data.t.count, { n: rows.length }),
        // 🔴 R570：这里**故意不再带 view** —— 视图是用户的选择，不属于「一次计算的结果」。
        result: { rows, count: rows.length, pivot, insight, rejected, partialText },
      });
      shown = true;
      // 🔴 R325：结果变了 ⇒ 反推的「每月固定支出」也变了，现金卡必须跟着重算（否则显示上一次的数）
      this.buildCash();
      this.refreshPaybackNote();
      // 🔴 R331：固定费用构成（前端同源装配 + 与引擎对账）
      this.setData({ fixedBreak: this.fixedBreakOf() });
      // 🔴 R553：结果就绪后立刻算「你差多少」（否则要等老板改一次输入才出现）
      this.computeRealGap();
      if (rejected.length) {
        wx.showToast({
          title: `有 ${rejected.length} 档算不出来：${rejected[0].msg}`,
          icon: 'none', duration: 3000,
        });
      }
    } catch (e) {
      // 🔴 R358：本次**还没**把新结果送上屏 ⇒ 清掉旧表（同上的静默错账）；
      //   若已经上屏（如此后 buildCash/fixedBreakOf 才抛错），保留这一份有效结果，只报错。
      this.setData({ loading: false, result: shown ? this.data.result : null });
      api.toastError(e);
    }
  },

  toRow(meta, res) {
    // 🔴 R297：云端把「算不出的那一档」返回 **null**（不是编一个数顶上）⇒ 这里给占位行。
    //   旧码直接解引用 res ⇒ TypeError ⇒ 整张矩阵崩成一句「出错」，老板连哪一档都不知道。
    if (!res) {
      return {
        rent: meta.rent, labor: meta.labor, marginPct: meta.marginPct, targetYuan: meta.targetYuan,
        breakMonthly: null, breakDaily: null, targetMonthly: null, targetDaily: null,
        rentPct: null, leverYuan: null, cushionPct: null, rentCls: '',
        platformPct: null, rentPerM2: null, otherPct: meta.otherPct, energyYuan: null,
        red: false, invalid: true, fixedExAmort: null, laborYuan: null, beCashMonthly: null,
      };
    }
    const rentFen = Math.round(Number((meta.rent * 100).toFixed(10)));   // R298-B2：原式**连取整都没有** ⇒ 分不是整数，违约铁律
    // R926an：目标营收主口径切现金（不扣摊销）；旧快照无 cash_* 回落旧字段
    const targetMonthlyFen = res.cash_target_monthly_fen != null ? res.cash_target_monthly_fen : res.target_monthly_fen;
    // 房租占比：两个引擎返回数值的简单比值（展示用，非测算公式）
    // 🔴 R554 收尾（口径一致性）：行业参考带（BANDS.rent 5~10%）的分母是**实际营业额**。
    //   原来两种情况都用「目标营收」当分母 —— 已有店铺明明有真实营收（R553 已接 realMonthYuan）却不用，
    //   算出来的占比会偏高（目标利润填得越低越夸张），让老板误以为铺子贵。
    //   ⇒ forward 且填了真实营收 ⇒ 用它；否则（找铺面/没填）回落目标营收，并在列头上标明口径。
    const realM = Number(this.data.realMonthYuan);
    // ⚠️ 走 api.yuanToFen（全仓元→分单源），不要自己 `* 100` —— 那会被 check_money_precision 判红，
    //   而且元→分的四舍五入规则只应有一份。
    const rentDenomFen = (this.data.mode === 'forward' && realM > 0)
      ? api.yuanToFen(this.data.realMonthYuan)
      : targetMonthlyFen;
    const rentPct = (rentDenomFen && rentDenomFen > 0)
      ? Math.round((rentFen / rentDenomFen) * 1000) / 10
      : null;
    const breakMonthly = res.break_even_monthly_fen != null ? res.break_even_monthly_fen / 100 : null;
    // 🔴 R336/R343：账面临界值（含摊销）；cashBreakeven 为旧快照（无 cash_*）兜底，两页同源
    const beCashOld = cashBreakeven(breakMonthly, res.fixed_ex_amort_fen, res.fixed_total_fen);
    // 🔴 R926an：主口径 = 现金保本（不扣摊销，引擎 cash_break_even_monthly_fen 优先）；账面降为副列
    const breakMonthlyMain = res.cash_break_even_monthly_fen != null
      ? res.cash_break_even_monthly_fen / 100
      : (beCashOld != null ? beCashOld : breakMonthly);
    const beCashMonthly = res.cash_break_even_monthly_fen != null ? breakMonthly : null;
    const _bdRaw = res.cash_break_even_daily_fen != null ? res.cash_break_even_daily_fen : res.break_even_daily_fen;
    const breakDaily = _bdRaw != null ? _bdRaw / 100 : null;
    const targetMonthly = targetMonthlyFen != null ? targetMonthlyFen / 100 : null;
    const _tdRaw = res.cash_target_daily_fen != null ? res.cash_target_daily_fen : res.target_daily_fen;
    const targetDaily = _tdRaw != null ? _tdRaw / 100 : null;
    // 🔴 R331：引擎的「不含摊销固定费用」——用于和前端同源装配对账（对不上就不显示构成）
    const fixedExAmort = res.fixed_ex_amort_fen != null ? api.fenToYuan(res.fixed_ex_amort_fen, 0) : null;
    // 🔴 R615 审计 P4：房租杠杆**不在这里算**。
    //   旧式「1000 ÷ 毛利率」漏了随房租派生的水电/管理费与杂支费率，
    //   实测低估 1.30×（页面 1587 vs 引擎差分 2065.57 元/千元），方向乐观。
    //   真值由 applyLeverByDiff(rows) 在整批结果上用相邻档差分回填；
    //   这里先占位 null ⇒ 单档 / 算不出来的行 fail-closed 不给数。
    const leverYuan = null;
    // 🔴 R953：能耗/月按来源——ref = 固定段 max(面积×25,1,200) + 3.5%×保本营收（与 buildClean 送引擎的入参逐项同源，
    //   ⚠️ 不能拿预填框里的「参考月额合计」再叠 3.5%，那会把变动段算两遍）；bill = 费率×保本营收；manual/seed = 填的固定额。
    const eBillForRow = Number(this.data.energyBillYuan) || 0;
    const _eSrcRow = this.data.energySrc;
    const _areaRow = Number(this.data.global && this.data.global.area) || 0;
    const eBaseForRow = _eSrcRow === 'ref' ? energyFixedBaseYuan(_areaRow) : 0;
    const eRateForRow = _eSrcRow === 'ref' ? (eBaseForRow > 0 ? ENERGY_VC_PCT : 0)
      : (_eSrcRow === 'bill' ? (Number(this.data.energyRate) || 0) : 0);
    const avgForRow = Number(this.data.avgPriceYuan) || 0;
    //   ② 淡季安全垫：目标营收相对保本线的缓冲百分比（营收可跌这么多才到保本；
    //      目标利润=0 即保本线本身 ⇒ 缓冲为 0，前端标「保本线」而非 0%）
    let cushionPct = null;
    if (meta.targetYuan > 0 && targetMonthly != null && breakMonthlyMain != null && targetMonthly > 0) {
      cushionPct = Math.round((targetMonthly - breakMonthlyMain) / targetMonthly * 100);
    }
    const row = {
      rent: meta.rent,
      labor: meta.labor,
      marginPct: meta.marginPct,
      otherPct: (meta.otherPct == null ? null : meta.otherPct),
      // 🔴 R997：到手毛利率列已下线（矩阵填不进平台抽成、默认偏乐观）；保本仍按引擎综合变动率算，不受影响
      platformPct: round1Of(Number(res.platform_pct) || 0),
      // 🔴 R555：**元/㎡/月** —— 找铺面时唯一可横向比的口径。
      //   中介报「8000/月 60㎡」和「8000/月 45㎡」完全是两回事，只给总租金没法比。
      //   面积是已有输入 ⇒ 一个除法，零新增填写负担。
      // 🔴 R996：行「水电气/月」按来源：ref = 固定底子 + 3.5%×保本营收；bill = 费率×保本营收；manual/seed = 固定合计
      energyYuan: _eSrcRow === 'ref'
        ? Math.round(eBaseForRow + (breakMonthlyMain != null ? breakMonthlyMain * ENERGY_VC_PCT / 100 : 0))
        : (eBillForRow > 0
          ? (_eSrcRow === 'bill'
            ? Math.round((breakMonthlyMain != null ? breakMonthlyMain * eRateForRow / 100 : 0))
            : Math.round(eBillForRow))
          : null),
      rentPerM2: (Number(this.data.global.area) > 0)
        ? Math.round(meta.rent / Number(this.data.global.area) * 10) / 10 : null,
      // 房租占目标营收的三色档（≤10 健康 / 10~15 预警 / ≥15 高压 —— 房租越高越差）
      rentCls: (rentPct == null ? '' : (rentPct <= 10 ? 'ok' : (rentPct < 15 ? 'warn' : 'bad'))),
      targetYuan: meta.targetYuan,
      breakMonthly: breakMonthlyMain,
      beCashMonthly,
      breakDaily,
      targetMonthly,
      targetDaily,
      rentPct,
      leverYuan,
      cushionPct,
      red: !!res.red_alert,
      fixedExAmort,
      // 🔴 R332：人工/月（走 assembleItems 同源，与业态的人工形态一致）
      laborYuan: this.laborOf(meta.rent, meta.labor),
    };
    // R977/R989：保本与目标每天人数仍各算一份（供导出/派生核对），屏幕每格只出对应那一个
    row.guestsText = (avgForRow > 0 && breakMonthlyMain != null && breakMonthlyMain > 0)
      ? fmt(this.data.t.rowGuestsTpl, { n: Math.round(breakMonthlyMain / avgForRow / 30) }) : '';
    row.guestsTargetText = (avgForRow > 0 && targetMonthly != null && targetMonthly > 0)
      ? fmt(this.data.t.rowGuestsTpl, { n: Math.round(targetMonthly / avgForRow / 30) }) : '';
    row.guestsCell = guestsCellOf(row, this.data.t, avgForRow);
    return row;
  },

  // ===== #9 结论高亮：在「当前透视固定维度」下从已算 rows 抽可行子集，给出扛租/杠杆/淡季安全垫 =====
  // 🔴 round279 · 纯前端派生，引擎零改。结论跟着透视固定维度走：
  //   reverse（寻找铺面，扫租金档位）→ 固定毛利率/人工 ⇒ 结论「可承受最高月租」
  //   forward（已有铺面，扫毛利率）  → 固定月租金/人工 ⇒ 结论「最低可行毛利率」
  // 🔴 R615 审计 P4：房租每涨 ¥1000 需多做到手营收 = 引擎相邻档保本的实测差分。
  //   不编公式、不猜派生系数 —— 相邻两档的 fixed_items / var_items 已经被 assembleItems
  //   按真实口径装配过，差分天然包含「房租上涨带动的派生固定费用」和边际贡献率。
  //   分组键 = 除房租外的全部维度（人工/毛利率/目标利润/杂费），组内按租金升序；
  //   线性关系下各段斜率相同，取第一段即可。组内不足两档 ⇒ leverYuan = null（不编）。
  applyLeverByDiff(rows) {
    const groups = {};
    for (const r of rows) {
      if (r.invalid || r.red || r.breakMonthly == null || r.rent == null) { r.leverYuan = null; continue; }
      const k = [r.labor, r.marginPct, r.targetYuan, r.otherPct].join('|');
      (groups[k] || (groups[k] = [])).push(r);
    }
    for (const k in groups) {
      const g = groups[k].slice().sort((a, b) => Number(a.rent) - Number(b.rent));
      let lever = null;
      for (let i = 1; i < g.length; i++) {
        const dRent = Number(g[i].rent) - Number(g[i - 1].rent);
        if (!(dRent > 0)) continue;
        lever = Math.round((g[i].breakMonthly - g[i - 1].breakMonthly) / dRent * 1000);
        break;
      }
      const v = (lever != null && isFinite(lever) && lever > 0) ? lever : null;
      for (const r of g) r.leverYuan = v;
    }
    return rows;
  },

  buildInsight(rows) {
    if (!rows || !rows.length) return { has: false };
    const dim = this.data.pivotRowDim;                 // 'rent' | 'margin'
    const fixKey = dim === 'margin' ? 'rent' : 'margin'; // 被固定的另一个维度
    // 🔴 R332 修必现 bug：`pivotFix` 是**写死的**（margin 55 / labor 2），而实际生成的行用的是 `dims` 档位
    //   ——高级维度收起时只取第一档（茶饮 67%、火锅 53%…）⇒ 拿 55 去筛**永远筛不到**
    //   ⇒ 不管有没有可行组合，结论一律显示"当前筛选无可行组合"。
    //   修法：优先用 pivotFix；若该值在结果里不存在，退到结果中**实际出现的第一档**。
    const uniqOf = (fn) => {
      const out = [];
      rows.forEach((r) => { const v = Number(fn(r)); if (isFinite(v) && out.indexOf(v) < 0) out.push(v); });
      return out;
    };
    const pool = uniqOf((r) => r[fixKey === 'rent' ? 'rent' : 'marginPct']);
    let fixVal = Number(this.data.pivotFix[fixKey]);
    if (pool.indexOf(fixVal) < 0) fixVal = pool[0];
    if (!isFinite(fixVal)) return { has: false };
    // 🔴 D6：与 buildPivot 同口径 —— 结论框也必须按人工过滤，
    //   否则结论可能取到被透视表隐藏的另一档人工的行，表里表外对不上。
    const laborPool = uniqOf((r) => r.labor);
    let fixLaborVal = Number(this.data.pivotFix.labor);
    if (laborPool.indexOf(fixLaborVal) < 0) fixLaborVal = laborPool[0];
    if (!isFinite(fixLaborVal)) return { has: false };
    // 目标利润锚点：取维度里最大的目标利润档（最紧张、最有参考意义）
    const targetDims = this.data.dims.target.map(Number).filter(isFinite);
    const targetAnchor = targetDims.length ? Math.max(...targetDims) : 0;
    let filtered = rows.filter((r) => !r.red
      && Number(r[fixKey === 'rent' ? 'rent' : 'marginPct']) === fixVal
      && Number(r.labor) === fixLaborVal
      && (targetAnchor === 0 || r.targetYuan === targetAnchor));
    if (!filtered.length) {
      // 退一步：放宽目标利润约束，只看固定维度 + 人工
      filtered = rows.filter((r) => !r.red
        && Number(r[fixKey === 'rent' ? 'rent' : 'marginPct']) === fixVal
        && Number(r.labor) === fixLaborVal
);
    }
    if (!filtered.length) return { has: false };

    let bestLabel, bestVal, bestText;
    if (dim === 'rent') {
      // 🔴 R554：原实现 bestVal = max(rent of filtered)，而 filtered 只要求 !red
      //   （即毛利率 > 渠道费率）—— 8 个租金档全部满足 ⇒ 结论**恒等于档位上限**，
      //   等于说「你能扛最高那档」，方向乐观且没有约束力。
      //   现在必须用「预估月营收」当锚：保本营收 ≤ 预估营收 的最高租金档，才是真答案。
      const estM = Number(this.data.realMonthYuan);
      if (!(estM > 0)) {
        bestVal = null;
        bestText = M.insightNeedEst;          // 没填就不给结论（宁可不说，不编）
      } else {
        // 🔴 R555：给「最稳租金」和「上限租金」两个数，而不是一个。
        //   找铺面时毛利率是**猜的**（只能按业态参考带），而不同毛利率能扛的租金差 1~2 档；
        //   只给单值会让老板把"最乐观情况"当成"我的情况"。
        const base = rows.filter((r) => !r.red && Number(r.labor) === fixLaborVal
          && (targetAnchor === 0 || r.targetYuan === targetAnchor) && r.breakMonthly != null);
        const byMargin = {};
        base.forEach((r) => {
          const mg = Number(r.marginPct);
          if (!isFinite(mg)) return;
          if (!byMargin[mg]) byMargin[mg] = { maxRent: null, minBe: null };
          const g = byMargin[mg];
          if (r.breakMonthly <= estM) {
            g.maxRent = (g.maxRent == null) ? Number(r.rent) : Math.max(g.maxRent, Number(r.rent));
          }
          g.minBe = (g.minBe == null) ? r.breakMonthly : Math.min(g.minBe, r.breakMonthly);
        });
        const mgs = Object.keys(byMargin).map(Number).sort((a, b) => a - b);
        const okMgs = mgs.filter((k) => byMargin[k].maxRent != null);
        if (!okMgs.length) {
          bestVal = null;
          let minBe = null;
          mgs.forEach((k) => { const v = byMargin[k].minBe; if (v != null && (minBe == null || v < minBe)) minBe = v; });
          bestText = fmt(M.insightNoRent, { est: estM, need: minBe != null ? Math.round(minBe) : '—' });
        } else {
          const safe = Math.min.apply(null, okMgs.map((k) => byMargin[k].maxRent));
          const max = Math.max.apply(null, okMgs.map((k) => byMargin[k].maxRent));
          const mlo = okMgs[0];
          const mhigh = mgs[mgs.length - 1];
          bestVal = max;
          if (safe === max) {
            bestText = fmt(M.insightMaxRentEst, { est: estM, rent: safe });
          } else if (okMgs.length === mgs.length) {
            bestText = fmt(M.insightSafeRent, { est: estM, safe: safe, max: max, mlo: mlo, mhigh: mhigh });
          } else {
            bestText = fmt(M.insightOnlyMax, { est: estM, max: max, mhigh: mhigh, mlow: mgs[0] });
          }
        }
      }
    } else {
      bestVal = Math.min(...filtered.map((r) => r.marginPct));
      bestText = fmt(M.insightMinMargin, { margin: bestVal, rent: fixVal, target: targetAnchor });
    }
    // 🔴 R615 审计 P4：结论卡与明细表**共用同一个真值**，不再自己按毛利率另算一遍。
    //   单档（无法差分）⇒ 行 leverYuan 为 null ⇒ 这句不显示，不编一个数糊弄。
    const leverRow = filtered.find((r) => r.leverYuan != null);
    const leverText = leverRow ? fmt(M.insightLever, { lever: leverRow.leverYuan }) : '';
    // 淡季安全垫：取最优档那一行
    const bestRow = filtered.find((r) => (dim === 'rent' ? r.rent === bestVal : r.marginPct === bestVal));
    let cushionText = null;
    if (bestRow && bestRow.targetMonthly != null && bestRow.breakMonthly != null && bestRow.targetMonthly > 0) {
      const cushion = Math.round((bestRow.targetMonthly - bestRow.breakMonthly) / bestRow.targetMonthly * 100);
      cushionText = fmt(M.insightCushion, { cushion });
    }
    return { has: true, bestLabel: dim === 'rent' ? 'maxRent' : 'minMargin', bestText, leverText, cushionText };
  },

  // ===== 透视表：行=月租金档，列=目标利润档，单元格=目标日均(元) =====
  // 顶部固定 毛利率 / 人工，从已算结果里筛出对应子集（无需重新调云）
  buildPivot(rows) {
    // 🔴 round273：透视**主轴**按场景走 —— A（forward）扫毛利率、B（reverse）扫租金档位。
    //   被"固定住"的则是另一个成本维度（A 固定月租金 / B 固定毛利率），人工两边都固定。
    //   维度**一个都没删**（rent/labor/margin/target 全在），只是换默认主轴 ⇒ 旧行为零回退。
    const dim = this.data.pivotRowDim;                    // 'rent' | 'margin'
    const FIELD = { rent: 'rent', margin: 'marginPct' };  // 维度 → toRow 里的字段名
    const fixKey = dim === 'margin' ? 'rent' : 'margin';  // 固定住的**另一个**维度
    // 🔴 R332 修必现 bug：`pivotFix` 是**写死的**（margin 55 / labor 2），而实际生成的行用的是 `dims` 档位
    //   ——高级维度收起时只取第一档（茶饮 67%、火锅 53%…）⇒ 拿 55 去筛**永远筛不到**
    //   ⇒ 不管有没有可行组合，结论一律显示"当前筛选无可行组合"。
    //   修法：优先用 pivotFix；若该值在结果里不存在，退到结果中**实际出现的第一档**。
    const uniqOf = (fn) => {
      const out = [];
      rows.forEach((r) => { const v = Number(fn(r)); if (isFinite(v) && out.indexOf(v) < 0) out.push(v); });
      return out;
    };
    const pool = uniqOf((r) => r[fixKey === 'rent' ? 'rent' : 'marginPct']);
    let fixVal = Number(this.data.pivotFix[fixKey]);
    if (pool.indexOf(fixVal) < 0) fixVal = pool[0];
    if (!isFinite(fixVal)) return { has: false };
    // 🔴 D6（2026-10-27 拍板）：人工本就是矩阵维度（dims.labor 可改，默认 [2,3]），
    //   透视表必须按人工过滤，否则 2 人/3 人的数字叠在同一格被后者覆盖，人工维度在透视视图里完全失效。
    //   套用 R332 同款"优先 pivotFix、取不到退实际第一档"。
    const laborPool = uniqOf((r) => r.labor);
    let fixLaborVal = Number(this.data.pivotFix.labor);
    if (laborPool.indexOf(fixLaborVal) < 0) fixLaborVal = laborPool[0];
    if (!isFinite(fixLaborVal)) return { has: false };
    const filtered = rows.filter((r) => !r.red
      && Number(r[FIELD[fixKey]]) === fixVal
      && Number(r.labor) === fixLaborVal);
    const cells = {};
    for (const r of filtered) cells[r[FIELD[dim]] + '|' + r.targetYuan] = r.targetDaily;
    return {
      fixMargin: Number(this.data.pivotFix.margin),
      fixLabor: fixLaborVal,
      fixRent: Number(this.data.pivotFix.rent),
      rows: this.data.dims[dim].slice(),
      cols: this.data.dims.target.slice(),
      cells,
    };
  },
  // 🔴 R297 第四轮（审计 B6）：原 `onPivotFixChange` 与下面的 `onPivotFixInput` **函数体完全等价**，
  //   且 wxml 只绑了 `onPivotFixInput`（matrix.wxml 三处）⇒ 前者不可达（死代码），已删。
  onPivotFixInput(e) {
    const key = e.currentTarget.dataset.key;
    const val = Number(e.detail.value);
    const pivotFix = this.data.pivotFix;
    pivotFix[key] = val;
    this.setData({ pivotFix }, () => {
      if (this.data.result) {
        this.setData({
          'result.pivot': this.buildPivot(this.data.result.rows),
          'result.insight': this.buildInsight(this.data.result.rows),
        });
      }
      this.checkAmounts(); // 🔴 R595：改透视表固定租金即体检
    });
  },

  onViewChange(e) {
    const view = e.currentTarget.dataset.view;
    // 🔴 R570：不再依赖 result 存在、也不再写进 result（写进去就会被下一次回写冲掉）。
    if (view !== 'detail' && view !== 'pivot') return;
    this.setData({ view: view });
  },

  // ===== 导出 Excel（免费引流，G4）=====
  async onExport() {
    const rows = this.data.result && this.data.result.rows;
    if (!rows || !rows.length || this.data.exporting) return;
    const t = this.data.t;
    // 🔴 R349 修漏洞：页面 14 列、导出只有 12 列 —— 少了「人工/月」(R332) 和「现金保本/月」(R336)。
    //   老板在页面看到两列，导出 Excel 却没有 ⇒ 导出件比他看到的少信息，且**不报错**。
    //   顺序与 matrix.wxml 表头逐列一致，改一处必须改另一处（列数由守卫钉住）。
    // 🔴 R989/R990：导出列顺序与屏幕明细表表头**逐列一致**（因果顺序：成本前提 → 保本 → 目标利润 → 目标月营收 → 进店人数），
    //   一格一个数（guestsCell）。
    const header = [
      t.dimRent, t.dimMargin, t.dimLabor, t.colLaborFee, t.colEnergy, t.colBreakMonthly,
      t.dimTarget, t.colTargetMonthly, t.colGuests, t.colCushionExport,
      t.colBreakCash, t.colBreakDaily, t.colTargetDaily,
      t.rentPct, t.colLeverExport,
    ];
    // 🔴 R352：页面对算不出来的档位会在租金后标 `⚠`（见 matrix.wxml 的 item.invalid），
    //   导出**必须同样标** —— 否则 Excel 里那行是"5000 | — | — | …"，
    //   老板会读成"这一档不划算"，实际是"这一档没算出来"。同一份数据，两个含义。
    const markInvalid = (r) => (r.invalid ? String(r.rent) + ' ⚠' : r.rent);
    const body = rows.map((r) => [
      markInvalid(r), r.marginPct, r.labor,
      r.laborYuan != null ? r.laborYuan : '—',
      r.energyYuan,
      r.breakMonthly != null ? r.breakMonthly : '—',
      r.targetYuan,
      r.targetMonthly != null ? r.targetMonthly : '—',
      r.guestsCell || t.guestsEmptyCell,
      r.cushionPct != null ? r.cushionPct : '—',
      r.beCashMonthly != null ? r.beCashMonthly : '—',
      r.breakDaily != null ? r.breakDaily : '—',
      r.targetDaily != null ? r.targetDaily : '—',
      r.rentPct != null ? r.rentPct : '—',
      r.leverYuan != null ? r.leverYuan : '—',
    ]);
    this.setData({ exporting: true });
    try {
      const d = await api.call('exportData', {
        export_type: 'm2_matrix',
        shop_name: '',
        table: { header, rows: body },
      });
      // 🔴 R299：导出取数触护栏时不能当"全量"投递，先把事实透传到页面
      this.setData({ truncated: this.data.truncated || dh.isTruncated(d) });
      deliver(d);
    } catch (e) {
      api.toastError(e);
    } finally {
      this.setData({ exporting: false });
    }
  },

  // 🔴 R1000：矩阵页也能「保存这次测算」—— 之前只有「我的方案对比」入口却没生成过方案，
  //   点进去必然空。这里把基准档（租金/人数/毛利率取首档、目标利润取最高档）存成一份
  //   forward 契约的 param_json，与已有铺面保存的方案同库、可比。
  async onSaveMatrixPlan() {
    if (this.data.savePlanSaving) return;
    if (!this.data.result) { api.toastError({ msg: M.matrixEmptyTip }); return; }
    const badDim = this.badDimOf();
    if (badDim) { api.toastError({ msg: badDim }); return; }
    const badAmounts = AmountInput.findUnreadable(this.amountFields());
    if (badAmounts.length) { api.toastError({ msg: TERMS.ui.amountBadTip }); return; }
    const modal = await new Promise((resolve) => wx.showModal({
      editable: true,
      title: TERMS.m2.savePlanModalTitle,
      placeholderText: TERMS.m2.planNamePh,
      success: resolve,
      fail: () => resolve({ confirm: false }),
    }));
    if (!modal || !modal.confirm) return;
    const name = String((modal.content || '').trim());
    if (!name) { api.toastError({ msg: TERMS.m2.planNameRequired }); return; }
    const preset = findPreset(this.data.presets[this.data.presetIdx].key);
    if (!preset) { api.toastError({ msg: '请选择经营类型' }); return; }
    const tiers = ['tier1', 'tier23', 'county'];
    const cityTier = tiers[this.data.cityIdx] || 'tier23';
    const coef = CITY_COEF[cityTier] || CITY_COEF.tier23;
    const d = this.data.dims || {};
    const rent = Number((d.rent || [])[0]);
    const labor = Number((d.labor || [])[0]);
    const margin = Number((d.margin || [])[0]);
    const targets = (d.target || []).map((x) => Number(x)).filter((x) => isFinite(x));
    const target = targets.length ? Math.max.apply(null, targets) : 0;
    const otherRaw = (this.data.otherPct === null || this.data.otherPct === undefined || this.data.otherPct === '')
      ? undefined : Number(this.data.otherPct);
    const oraw = (otherRaw !== undefined && isFinite(otherRaw) && otherRaw >= 0) ? otherRaw : undefined;
    const clean = this.buildClean(preset, coef, rent, labor, margin, target, cityTier, oraw);
    // 存库面一律 snake_case 14 字段（savePlan/paramMap.js 唯一转换处），不得带 camelCase
    const paramJson = {
      mode: 'forward',
      city_tier: cityTier,
      biz_type: clean.bizType,
      build_items: clean.buildItems,
      fixed_items: clean.fixedItems,
      var_items: clean.varItems,
      gross_margin_pct: clean.grossMarginPct,
      target_profit_fen: clean.targetProfitFen,
      expected_revenue_fen: api.yuanToFen(this.data.realMonthYuan),
      rev_price_fen: api.yuanToFen(this.data.avgPriceYuan),
      seats: 0,
      open_days: 30,
      target_rent_rate: 0,
      pixel_eff_fen: 0,
    };
    this.setData({ savePlanSaving: true });
    try {
      await api.call('savePlan', {
        plan: { name, sandbox_type: 'site_select', param_json: paramJson },
        client_request_id: 'm2m_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
      });
      wx.showToast({ title: TERMS.m2.planSavedOk, icon: 'success' });
    } catch (e) {
      api.toastError(e);
    } finally {
      this.setData({ savePlanSaving: false });
    }
  },

  goSandbox() { wx.navigateBack({ delta: 1 }); },
  goCompare() { wx.navigateTo({ url: '/subpkg/tools/sandbox/compare' }); },
});
