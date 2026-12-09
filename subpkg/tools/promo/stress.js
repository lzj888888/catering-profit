// subpkg/tools/promo/stress.js —— 活动压力测试（R896nzf4，李老师 2026-12-08 拍板）
//
// 🔴 定位（李老师的两个工具，本页是第二个）：
//   工具A = 折扣速算窗（旧 promo/index）：选活动 → 嘣出「这一单实际打几折」，零店铺数据。
//   工具B = 本页压力测试：填「现在一天流水 / 现在毛利率 / 每单金额」→ 多档折扣并排，
//          一次看清 7/6/5/4 折每档「活动后毛利率、保本流水、要卖几单、目标毛利要卖多少」。
//
// 🔴 口径（三家一致 + 李老师拍板）：
//   · 目标毛利额 = **活动期总毛利**，老板自填、不预填、不写死 1 万；不扣房租/固定人工（毛利额口径）。
//   · 保住原利润 = 目标毛利额填「现在流水×现在毛利率」，是同一条反推公式的特例。
//   · 每单金额 = 一单平均收多少（不是人均消费），与满减/券门槛同口径。
//   · 负毛利档（折扣 ≤ 成本率）无保本解，明确拦截，不给负流水/负单量。
//
// 🔴 零数据依赖：不 require api.js、不调云函数，没建店也能用（拉新入口）。
// 🔴 输入即重算，不设计算按钮；一次 setData 同帧落全部结果（防 R759 丢数形态回潮）。

const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { promoCalc, targetRevenueForProfit, promoEffect, reverseFromMargin, round2, round4 } = require('../../../utils/promoCalc.js');

const t = TERMS.card;

// 固定档位：开业常见 7/6/5/4 折 + 不打折基准（李老师举例），用折扣系数表示
// 🔴 R896nzj（双裁裁定）：保留老板熟悉的 7/6/5/4，另**动态插入临界保本档**。
//   低毛利店（如 25%）临界 7.5 折，7/6/5/4 全是死档 ⇒ 表格全「—」没信息量。
//   插一档「保本线」后，老板一眼看到「最多打到几折」，再用自定义折扣试 8 折/8.5 折。
const TIERS = [
  { d: 1, key: 'base' },
  { d: 0.7, key: 'q7' },
  { d: 0.6, key: 'q6' },
  { d: 0.5, key: 'q5' },
  { d: 0.4, key: 'q4' },
];

Page({
  data: {
    t: {
      stressIntro: t.stressIntro,
      stressSecInput: t.stressSecInput,
      stressRevenueLabel: t.stressRevenueLabel,
      stressRevenueHint: t.stressRevenueHint,
      stressMarginLabel: t.stressMarginLabel,
      stressMarginHint: t.stressMarginHint,
      stressPriceLabel: t.stressPriceLabel,
      stressPriceHint: t.stressPriceHint,
      stressTargetLabel: t.stressTargetLabel,
      stressTargetHint: t.stressTargetHint,
      stressSecTable: t.stressSecTable,
      stressColTier: t.stressColTier,
      stressColNewMargin: t.stressColNewMargin,
      stressColBeRev: t.stressColBeRev,
      stressBeRevHint: t.stressBeRevHint,
      stressColOrders: t.stressColOrders,
      stressColTarget: t.stressColTarget,
      stressColTargetOrders: t.stressColTargetOrders,
      stressBaseTitle: t.stressBaseTitle,
      stressBasePrefix: t.stressBasePrefix,
      stressBaseMid: t.stressBaseMid,
      stressTableLead: t.stressTableLead,
      stressColPer100: t.stressColPer100,
      stressColRevUp: t.stressColRevUp,
      stressColOrdUp: t.stressColOrdUp,
      stressPeopleLabel: t.stressPeopleLabel,
      stressPeopleUnit: t.stressPeopleUnit,
      stressPeopleTimes: t.stressPeopleTimes,
      stressPeopleHint: t.stressPeopleHint,
      stressTrafficPrefix: t.stressTrafficPrefix,
      stressTrafficMid: t.stressTrafficMid,
      stressTrafficNeed: t.stressTrafficNeed,
      stressTrafficNow: t.stressTrafficNow,
      stressTrafficSuffix: t.stressTrafficSuffix,
      stressTagLoss: t.stressTagLoss,
      stressTagDanger: t.stressTagDanger,
      stressTagWarn: t.stressTagWarn,
      stressTagSafe: t.stressTagSafe,
      stressColVerdict: t.stressColVerdict,
      stressBaseTag: t.stressBaseTag,
      stressKeepTag: t.stressKeepTag,
      stressSafe: t.stressSafe,
      stressWarn: t.stressWarn,
      stressDanger: t.stressDanger,
      stressImpossible: t.stressImpossible,
      stressBreakEven: t.stressBreakEven,
      stressCriticalTag: t.stressCriticalTag,
      stressCustomLabel: t.stressCustomLabel,
      stressCustomHint: t.stressCustomHint,
      stressCustomBad: t.stressCustomBad,
      stressCustomTag: t.stressCustomTag,
      stressNoTarget: t.stressNoTarget,
      // ===== 🔴 R896nzl：赔赚 / 倒推从 A 页合并过来，术语原样复用 =====
      stFoldShow: t.stFoldShow,
      stFoldHide: t.stFoldHide,
      stPickedPrefix: t.stPickedPrefix,
      stPickedSuffix: t.stPickedSuffix,
      stPickFirst: t.stPickFirst,
      stEffectEmpty: t.stEffectEmpty,
      stPickLoss: t.stPickLoss,
      stPickIncomplete: t.stPickIncomplete,
      stLossTierWarn: t.stLossTierWarn,
      stNoBreakEven: t.stNoBreakEven,
      promoSecEffect: t.promoSecEffect,
      promoEffectIntro: t.promoEffectIntro,
      promoEffectExpLabel: t.promoEffectExpLabel,
      promoEffectExpHint: t.promoEffectExpHint,
      promoEffectDaysLabel: t.promoEffectDaysLabel,
      promoEffectDaysUnit: t.promoEffectDaysUnit,
      promoEffectOnceLabel: t.promoEffectOnceLabel,
      promoEffectOnceHint: t.promoEffectOnceHint,
      promoBaselineMissing: t.promoBaselineMissing,
      promoEffectBad: t.promoEffectBad,
      promoEffectProfit: t.promoEffectProfit,
      promoEffectLoss: t.promoEffectLoss,
      promoEffectOriginal: t.promoEffectOriginal,
      promoEffectPromo: t.promoEffectPromo,
      promoEffectGrossDiff: t.promoEffectGrossDiff,
      promoEffectInvest: t.promoEffectInvest,
      promoEffectBreakEven: t.promoEffectBreakEven,
      promoEffectBreakEvenHint: t.promoEffectBreakEvenHint,
      promoSecReverse: t.promoSecReverse,
      promoReverseIntro: t.promoReverseIntro,
      promoTargetMarginLabel: t.promoTargetMarginLabel,
      promoTargetMarginHint: t.promoTargetMarginHint,
      promoReverseEmpty: t.promoReverseEmpty,
      promoReverseBad: t.promoReverseBad,
      promoResReverseDiscount: t.promoResReverseDiscount,
      promoResReverseNeed: t.promoResReverseNeed,
      promoResOrders: t.promoResOrders,
      promoResTraffic: t.promoResTraffic,
      promoYuanUnit: t.promoYuanUnit,
      promoOrdersUnit: t.promoOrdersUnit,
      stressCriticalPrefix: t.stressCriticalPrefix,
      stressEmpty: t.stressEmpty,
      stressBad: t.stressBad,
      stressFoot: t.stressFoot,
      stressGoConvert: t.stressGoConvert,
      stressYuan: t.promoYuanUnit,
      stressOrdersUnit: t.promoOrdersUnit,
      // 🔴 R896nzj：自定义折扣输入的单位「折」（wxml 用 t.promoZheUnit，必须挂进 data.t）
      promoZheUnit: t.promoZheUnit,
    },
    // 输入（全部老板自填，零预填目标）
    revenueYuan: '',
    stressMarginPct: '',
    avgPriceYuan: '',
    targetProfitYuan: '',
    // 🔴 R896nzj：自定义折扣（老板填 8.5 表示 8.5 折），解决固定档位覆盖不到的情况
    customZhe: '',
    // 🔴 R896nzq（李老师提议）：每单平均几个人 —— 把「要卖几单」翻译成「要进店多少人」。
    //   老板对「人次」有体感（座位/翻台），对「单」没有。选填，不填就不显示客流。
    peoplePerOrder: '',
    trafficSummary: null,
    // 结果
    rows: [],
    customRow: null,
    customBad: false,
    criticalText: '',
    // 🔴 R896nzl：填了目标毛利 ⇒ 表格第 3/4 列换成「目标流水/目标单量」，
    //   否则只显示「要卖流水/要卖几单」。5 列在 375pt 屏放不下 27rpx 字号，动态 4 列才够。
    hasTarget: false,
    // ===== 🔴 R896nzl：从 A 页合并过来的「赔赚 / 倒推」（避免老板两页来回跳、同一组数据填两遍）=====
    //   赔赚需要「做哪一档」⇒ 老板点表格行选中；不选中就提示先选。
    selectedKey: '',
    selectedZhe: 0,
    // 🔴 R896nzm：从换算页带过来的折扣（URL ?zhe=），表格算出来后自动选中
    pendingZhe: 0,
    fromConvert: false,
    showEffect: false,
    showReverse: false,
    // 赔赚三填（现在流水/毛利率/每单金额直接复用上面的输入，不再重填）
    expectedRevenueYuan: '',
    days: '',
    oneTimeCostYuan: '',
    effect: null,
    // 倒推一填（现在毛利率复用上面的输入）
    targetMarginPct: '',
    reverse: null,
    ready: false,
    bad: false,
  },

  onInput(e) {
    const f = (e.currentTarget.dataset.f || '');
    if (!f) return;
    const patch = {}; patch[f] = e.detail.value;
    // 🔴 R896nzq：改自定义折扣值时，如果当前选中的正是「自定义」这一档，选中值要跟着走。
    //   否则老板把 8.95 改成 6.5，表格多出 6.5 折那行，但赔赚还在用 8.95 算 —— 数字对不上。
    if (f === 'customZhe' && this.data.selectedKey === 'custom') {
      const z = Number(String(e.detail.value).trim());
      if (z > 0 && z < 10) patch.selectedZhe = Math.round(z * 100) / 1000;
    }
    this.setData(patch, () => this.recalc());
  },

  // 🔴 R896nzj：键盘「完成」= 收键盘 + 滚到结果区。
  //   老板填完最后一项，键盘挡住表格是李老师实测的痛点，这里一次解决。
  onConfirm() {
    if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} });
    if (!this.data.ready) return;
    if (wx.pageScrollTo) {
      wx.pageScrollTo({ selector: '#resultArea', duration: 300, fail() {} });
    }
  },

  goConvert() {
    wx.navigateTo({ url: '/subpkg/tools/promo/index' });
  },

  /** 折扣系数 → 「7折」/「不打折」 */
  asZhe(d) {
    if (d === 1) return '';
    return String(Number((d * 10).toFixed(2))) + t.promoZheUnit;
  },

  // 🔴 R896nzm（双裁一致）：从换算页带过来的折扣 —— 存成 pendingZhe，
  //   等老板把「现在流水/毛利率/每单金额」填齐、表格算出来之后，自动选中对应档。
  //   不能在 onLoad 里直接选中：那时 rows 还是空的，选了个不存在的档会静默失效。
  onLoad(options) {
    const z = Number(options && options.zhe);
    if (!isFinite(z) || z <= 0 || z >= 1) return;
    const zhe = Math.round(z * 1000) / 1000;
    this.setData({
      pendingZhe: zhe,
      fromConvert: true,
      // 同时预填自定义折扣框，老板能看到「带过来的就是这一档」
      customZhe: String(Math.round(zhe * 100) / 10),
    }, () => this.recalc());
  },

  recalc() {
    const d = this.data;
    const rev = Number(d.revenueYuan);
    const g0 = Number(d.stressMarginPct);
    const price = Number(d.avgPriceYuan);
    const targetRaw = String(d.targetProfitYuan == null ? '' : d.targetProfitYuan).trim();
    const target = Number(targetRaw);

    // 基线三件必须有值：缺一不给假表（fail-closed）
    if (!(rev > 0) || !(g0 > 0) || g0 > 100 || !(price > 0)) {
      this.setData({ rows: [], customRow: null, customBad: false,
        criticalText: '', ready: false, bad: false });
      return;
    }
    // 目标毛利额非法（填了但不是正数）⇒ 明说填错，不静默当 0
    if (targetRaw !== '' && !(target > 0)) {
      this.setData({ rows: [], customRow: null, customBad: false,
        criticalText: '', ready: false, bad: true });
      return;
    }

    const originalGross = round2(rev * g0 / 100); // 现在一天毛利额
    // 🔴 R896nzp：现在一天卖几单 —— 后面每档的「单量要涨多少」都拿它当分母
    const baseOrders = rev / price;
    // 🔴 R896nzj：临界折扣 = 1 − 毛利率（卖一单不亏现金的底线）
    const crit = 1 - g0 / 100;
    // 动态档位：固定 7/6/5/4 + 不打折 + 临界保本档（临界不在固定档里才插），按折扣降序
    const tierList = TIERS.map((x) => x.d);
    const critInList = tierList.some((x) => Math.abs(x - crit) < 0.0005);
    if (!critInList && crit > 0 && crit < 1) tierList.push(crit);
    tierList.sort((a, b) => b - a);
    // 给每档配 key（固定档沿用 q7/q6…，临界档用 crit）
    const keyOf = (d) => {
      const hit = TIERS.find((x) => Math.abs(x.d - d) < 0.0005);
      return hit ? hit.key : 'crit';
    };

    const rows = [];
    for (const tierD of tierList) {
      const r = promoCalc({ marginPct: g0, discount: tierD,
        revenueYuan: rev, avgPriceYuan: price });
      const row = {
        key: keyOf(tierD),
        // 🔴 R896nzl：带上折扣系数，供表格行点击选中（赔赚段要用这一档）
        zhe: tierD,
        tier: this.asZhe(tierD) || t.stressBaseTag,
        isBase: Math.abs(tierD - 1) < 0.0005,
        // 临界档：标黄「保本线」，折后毛利应为 0（浮点可能 -0.00）
        isCritical: Math.abs(tierD - crit) < 0.0005,
      };
      if (!r.ok) {
        // 负毛利档 / 临界档：都无保本解（g1 ≤ 0 时保本流水数学上无穷大）
        row.impossible = true;
        row.newMargin = (r.newMarginPct != null ? r.newMarginPct + '%' : '—');
        // 🔴 R896nzj：临界档折后毛利恰为 0（浮点可能 -0.00）⇒ 是「刚好打平」，不是「卖越多亏越多」。
        //   这两句必须分开，否则老板会以为临界点也是亏的。
        if (Math.abs(Number(r.newMarginPct)) < 0.005) {
          row.verdict = t.stressBreakEven;
          row.risk = 'critical';
        } else {
          row.verdict = t.stressImpossible;
        }
      } else {
        row.newMargin = r.newMarginPct + '%';
        // 🔴 R896nzp：显示统一取整（2514.29 → 2514），否则自定义档带小数、固定档是整数，看着不一致
        row.beRev = Math.round(r.revenueNeededYuan);
        row.orders = r.ordersNeeded;
        row.uplift = r.trafficUpliftPct;
        // 🔴 R896nzp（豆包裁定 + 实测）：**营业额涨幅 ≠ 单量涨幅**，必须分开显示。
        //   8 折：营业额只要 +26%，但单量要 +57%（因为每单从 120 降到 96）。
        //   只给 +26% 会让老板以为「多来四分之一客人就够」，实际会差 218 元。
        //   「折后每卖 100 元赚多少」比「毛利率 43.75%」好懂（老板知道卖100赚43.8）。
        row.per100 = Math.round(r.newMarginPct * 10) / 10;
        row.revUp = Math.round((r.revenueNeededYuan - rev) / rev * 100);
        // 单量用未取整的精确值算涨幅，避免 ceil 带来的 ±1 单误差
        const exactOrders = r.revenueNeededYuan / (price * tierD);
        row.ordUp = Math.round((exactOrders - baseOrders) / baseOrders * 100);
        row.baseOrders = Math.round(baseOrders);
        // 三级预警：活动后毛利率越低越危险；留 10% 安全边际
        // 🔴 R896nzg 交叉审计 D（P3）：恰好 10% 属安全底线，应判 danger，<10 会漏到 warn
        if (r.newMarginPct <= 0) row.verdict = t.stressImpossible;
        else if (r.newMarginPct <= 10) row.verdict = t.stressDanger;
        else if (r.newMarginPct < g0 * 0.5) row.verdict = t.stressWarn;
        else row.verdict = t.stressSafe;
        row.risk = (r.newMarginPct <= 0 || r.newMarginPct <= 10) ? 'danger'
          : (r.newMarginPct < g0 * 0.5 ? 'warn' : 'safe');
        // 目标毛利额反推：默认目标 = 保住原毛利额（同函数特例）
        const goal = targetRaw === '' ? originalGross : target;
        // 🔴 R764 精度坑：必须用未取整的 newMarginPctExact，否则 7折目标流水 12321.48
        //   与同档保本流水 12320 差 1.48 元（保原利润=同一目标，两个数字必须相等）。
        // 🔴 R896nzg 交叉审计 C（P2）：「保原利润」= 保住原毛利额，与同档保本流水是同一个数，
        //   直接复用 r.revenueNeededYuan（已用精确 g1 算好），不再走反推函数 round4(g1) 二次取整——
        //   非整除档反推仍会差 0.02–0.09 元。目标单量同样复用保本单量，两列彻底同源。
        if (targetRaw === '') {
          row.targetRev = r.revenueNeededYuan;
          row.targetOrders = r.ordersNeeded;
        } else {
          const tr = targetRevenueForProfit({
            targetProfitYuan: goal,
            newMarginPct: (r.newMarginPctExact != null ? r.newMarginPctExact : r.newMarginPct),
            avgPriceYuan: price });
          row.targetRev = tr.ok ? tr.revenueNeededYuan : null;
          row.targetOrders = tr.ok ? tr.ordersNeeded : null;
        }
        row.targetIsKeep = targetRaw === '';
      }
      rows.push(row);
    }
    // 临界折扣：低于它每卖一单亏一单（内核口径 = 1 − 毛利率%）
    const critical = round2((1 - g0 / 100) * 10);

    // 🔴 R896nzj：自定义折扣档 —— 老板填「8.5」= 8.5 折，解决固定档位覆盖不到（如 8 折、8.8 折）。
    //   填了非法值（≤0 或 >10）不静默当 0，明确标 bad 让老板改。
    let customRow = null;
    let customBad = false;
    const czRaw = String(d.customZhe == null ? '' : d.customZhe).trim();
    if (czRaw !== '') {
      const cz = Number(czRaw);
      if (!(cz > 0) || cz > 10) {
        customBad = true;
      } else {
        const cd = round4(cz / 10);
        const rc = promoCalc({ marginPct: g0, discount: cd,
          revenueYuan: rev, avgPriceYuan: price });
        customRow = {
          key: 'custom',
          zhe: cd,
          // 🔴 R896nzj 审计修：自定义填 10 折时不能回落成「现在」（老板是主动填的），直接显示「10折」
          tier: this.asZhe(cd) || '10' + t.promoZheUnit,
          isCustom: true,
          isCritical: Math.abs(cd - crit) < 0.0005,
        };
        if (!rc.ok) {
          customRow.impossible = true;
          customRow.newMargin = (rc.newMarginPct != null ? rc.newMarginPct + '%' : '—');
          if (Math.abs(Number(rc.newMarginPct)) < 0.005) {
            customRow.verdict = t.stressBreakEven;
            customRow.risk = 'critical';
          } else {
            customRow.verdict = t.stressImpossible;
          }
        } else {
          customRow.newMargin = rc.newMarginPct + '%';
          customRow.beRev = Math.round(rc.revenueNeededYuan);
          customRow.orders = rc.ordersNeeded;
          customRow.uplift = rc.trafficUpliftPct;
          // 🔴 R896nzp：跟普通档同一套双线口径（营业额涨幅 ≠ 单量涨幅）
          customRow.per100 = Math.round(rc.newMarginPct * 10) / 10;
          customRow.revUp = Math.round((rc.revenueNeededYuan - rev) / rev * 100);
          const exactOrdersC = rc.revenueNeededYuan / (price * cd);
          customRow.ordUp = Math.round((exactOrdersC - baseOrders) / baseOrders * 100);
          customRow.baseOrders = Math.round(baseOrders);
          if (rc.newMarginPct <= 10) customRow.verdict = t.stressDanger;
          else if (rc.newMarginPct < g0 * 0.5) customRow.verdict = t.stressWarn;
          else customRow.verdict = t.stressSafe;
          customRow.risk = (rc.newMarginPct <= 10) ? 'danger'
            : (rc.newMarginPct < g0 * 0.5 ? 'warn' : 'safe');
          const goalC = targetRaw === '' ? originalGross : target;
          if (targetRaw === '') {
            customRow.targetRev = rc.revenueNeededYuan;
            customRow.targetOrders = rc.ordersNeeded;
          } else {
            const trc = targetRevenueForProfit({
              targetProfitYuan: goalC,
              newMarginPct: (rc.newMarginPctExact != null ? rc.newMarginPctExact : rc.newMarginPct),
              avgPriceYuan: price });
            customRow.targetRev = trc.ok ? trc.revenueNeededYuan : null;
            customRow.targetOrders = trc.ok ? trc.ordersNeeded : null;
          }
          customRow.targetIsKeep = targetRaw === '';
        }
      }
    }

    // 🔴 R896nzm：带参进入 —— 表格已算出来，把 pendingZhe 解析成选中档（优先固定档，其次自定义档）
    let selKey = d.selectedKey;
    let selZhe = Number(d.selectedZhe);
    let pendingUsed = false;
    // 🔴 R896nzo（李老师真机反馈）：自定义档跟固定档撞了就不显示，
    //   但要**自动选中那一行**——否则老板填了 6 折、自定义行静默消失，他还是以为没生效。
    if (customRow) {
      const dup = rows.find((r) => Math.abs(Number(r.zhe) - Number(customRow.zhe)) < 0.0005);
      if (dup) {
        customRow = null;
        if (!selKey) { selKey = dup.key; selZhe = Number(dup.zhe); }
      }
    }
    if (Number(d.pendingZhe) > 0) {
      const z = Number(d.pendingZhe);
      const hitRow = rows.find((r) => !r.isBase && Math.abs(Number(r.zhe) - z) < 0.0005);
      if (hitRow) { selKey = hitRow.key; selZhe = z; pendingUsed = true; }
      else if (customRow) { selKey = 'custom'; selZhe = z; pendingUsed = true; }
    }

    // ===== 🔴 R896nzl：赔赚（从 A 页合并）=====
    //   用「老板点选的那一档」算活动后毛利率；现在流水/毛利率/每单金额直接复用上面的输入。
    //   🔴 R896nzm 缺陷修复：effect 为空要分三种原因，否则改毛利率后选中档变亏档，
    //   页面还显示「填数」提示，老板会以为自己没填、反复重填。
    //     ''           = 正常/无
    //     'noPick'     = 还没选档
    //     'lossTier'   = 选了，但这一档在现在的毛利率下卖多少都亏（promoCalc 返回 impossible）
    //     'incomplete' = 选了，数没填全
    let effect = null;
    let effectBlocked = '';
    const expRaw = String(d.expectedRevenueYuan == null ? '' : d.expectedRevenueYuan).trim();
    const daysRaw = String(d.days == null ? '' : d.days).trim();
    if (!selKey || !(selZhe > 0)) {
      effectBlocked = 'noPick';
    } else if (expRaw === '' || daysRaw === '' || !(rev > 0)) {
      effectBlocked = 'incomplete';
    } else {
      const rc = promoCalc({ marginPct: g0, discount: selZhe, revenueYuan: rev, avgPriceYuan: price });
      // 🔴 R896nzm（豆包裁定）：亏档时 promoCalc 返回 ok=false / reason=impossible，
      //   但 **newMarginPct 仍然有值（负数）** —— 拿它喂 promoEffect 就能算出「预计亏多少」。
      //   「保本流水无解」不等于「赔赚算不出」，这是两件事。
      const g1 = rc && (rc.newMarginPctExact !== undefined && rc.newMarginPctExact !== null
        ? rc.newMarginPctExact : rc.newMarginPct);
      if (!rc || !isFinite(Number(g1))) {
        effectBlocked = 'lossTier';
      } else {
        const eff = promoEffect({
          marginPct: g0,
          newMarginPct: rc.newMarginPct,
          newMarginPctExact: g1,
          baselineRevenueYuan: rev,
          expectedRevenueYuan: Number(expRaw),
          days: Number(daysRaw),
          oneTimeCostYuan: d.oneTimeCostYuan,
        });
        if (eff && eff.ok) {
          eff.netText = (eff.netDiff > 0 ? '+' : '') + eff.netDiff;
          eff.grossDiffText = (eff.grossDiff > 0 ? '+' : '') + eff.grossDiff;
        }
        effect = eff;
      }
    }

    // ===== 🔴 R896nzl：倒推（从 A 页合并）——只需现在毛利率 + 活动后毛利率，不依赖选中档 =====
    let reverse = null;
    const tm = Number(d.targetMarginPct);
    if (g0 > 0 && tm > 0) {
      const rr = reverseFromMargin({
        marginPct: g0, targetMarginPct: tm,
        revenueYuan: rev || undefined,
        avgPriceYuan: price || undefined,
      });
      if (rr && rr.ok) rr.discountText = this.asZhe(rr.discount);
      reverse = rr;
    }

    // ===== 🔴 R896nzq：客流（人次）—— 老板填「每单平均几个人」，把单量翻译成人次 =====
    //   公式：人次 = 单量 × 每单人数。客流涨幅与单量涨幅完全一致（人数不变时），
    //   所以它不改变结论，只让老板对「要坐多少人 / 翻几次台」有体感。
    let trafficSummary = null;
    const ppo = Number(d.peoplePerOrder);
    if (ppo > 0 && ppo <= 20 && selZhe > 0) {
      const rowHit = (rows || []).find((r) => Math.abs(Number(r.zhe) - selZhe) < 0.0005)
        || (customRow && Math.abs(Number(customRow.zhe) - selZhe) < 0.0005 ? customRow : null);
      if (rowHit && rowHit.orders) {
        trafficSummary = {
          people: ppo,
          nowPeople: Math.round(baseOrders * ppo),
          needPeople: Math.ceil(rowHit.orders * ppo),
          tier: rowHit.tier,
        };
      }
    }

    this.setData({
      rows: rows,
      customRow: customRow,
      customBad: customBad,
      hasTarget: targetRaw !== '',
      trafficSummary: trafficSummary,
      // 🔴 R896nzp：首屏给人话反馈 —— 「你现在一天赚 X 元毛利，卖 Y 单」
      //   让老板先确认「系统懂我了」，再看表格。这是李老师原话「你说清楚现在是什么水平」。
      baseSummary: {
        gp: originalGross,
        orders: Math.round(baseOrders),
        rev: rev,
      },
      effect: effect,
      effectBlocked: effectBlocked,
      selectedKey: selKey,
      selectedZhe: selZhe,
      pendingZhe: pendingUsed ? 0 : d.pendingZhe,
      reverse: reverse,
      criticalText: t.stressCriticalPrefix + String(Number(critical.toFixed(2))) + t.promoZheUnit,
      ready: true, bad: false,
    });
  },

  // 🔴 R896nzq（李老师真机反馈「我没选 8.95 折它自己出来」）：两个根因都修。
  //   ① 「同一个档」不能只看 key —— 自定义档的 key 永远是 'custom'，值从 8.95 改成 6.5 时
  //      key 没变，会被误判成「再点一次取消」，结果什么都没选中。
  //   ② 手动点档要清掉 pendingZhe（从换算页带过来的），否则它会在下一次 recalc 又把选中改回去。
  selectRow(e) {
    const key = e.currentTarget.dataset.key;
    const zhe = Number(e.currentTarget.dataset.zhe);
    if (!(zhe > 0) || zhe >= 1) return;
    const same = this.data.selectedKey === key
      && Math.abs(Number(this.data.selectedZhe) - zhe) < 0.0005;
    this.setData({
      selectedKey: same ? '' : key,
      selectedZhe: same ? 0 : zhe,
      pendingZhe: 0,
    }, () => this.recalc());
  },

  // 🔴 R896nzn：点页面空白处收键盘。
  //   数字键盘（type=digit/number）在微信里**没有「完成」按钮**，confirm-type="done" 不生效，
  //   老板只能手动点右下角箭头 —— 真机实测被挡住内容、必须自己收。
  //   这里让点空白就收；输入框自身用 catchtap 阻止冒泡（否则点输入框也会收，没法连续填）。
  // 输入框自身点按：阻止冒泡，避免点输入框就收键盘（没法连续填）
  noop() {},

  onTapBlank() {
    if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} });
  },

  toggleEffect() { this.setData({ showEffect: !this.data.showEffect }); },
  toggleReverse() { this.setData({ showReverse: !this.data.showReverse }); },
});
