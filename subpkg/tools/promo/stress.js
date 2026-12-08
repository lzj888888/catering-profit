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
const { promoCalc, targetRevenueForProfit, round2 } = require('../../../utils/promoCalc.js');

const t = TERMS.card;

// 固定档位：开业常见 7/6/5/4 折 + 不打折基准（李老师举例），用折扣系数表示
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
      stressColOrders: t.stressColOrders,
      stressColTarget: t.stressColTarget,
      stressColVerdict: t.stressColVerdict,
      stressBaseTag: t.stressBaseTag,
      stressKeepTag: t.stressKeepTag,
      stressSafe: t.stressSafe,
      stressWarn: t.stressWarn,
      stressDanger: t.stressDanger,
      stressImpossible: t.stressImpossible,
      stressNoTarget: t.stressNoTarget,
      stressCriticalPrefix: t.stressCriticalPrefix,
      stressEmpty: t.stressEmpty,
      stressBad: t.stressBad,
      stressFoot: t.stressFoot,
      stressGoConvert: t.stressGoConvert,
      stressYuan: t.promoYuanUnit,
      stressOrdersUnit: t.promoOrdersUnit,
    },
    // 输入（全部老板自填，零预填目标）
    revenueYuan: '',
    stressMarginPct: '',
    avgPriceYuan: '',
    targetProfitYuan: '',
    // 结果
    rows: [],
    criticalText: '',
    ready: false,
    bad: false,
  },

  onInput(e) {
    const f = (e.currentTarget.dataset.f || '');
    if (!f) return;
    const patch = {}; patch[f] = e.detail.value;
    this.setData(patch, () => this.recalc());
  },

  goConvert() {
    wx.navigateTo({ url: '/subpkg/tools/promo/index' });
  },

  /** 折扣系数 → 「7折」/「不打折」 */
  asZhe(d) {
    if (d === 1) return '';
    return String(Number((d * 10).toFixed(2))) + t.promoZheUnit;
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
      this.setData({ rows: [], criticalText: '', ready: false, bad: false });
      return;
    }
    // 目标毛利额非法（填了但不是正数）⇒ 明说填错，不静默当 0
    if (targetRaw !== '' && !(target > 0)) {
      this.setData({ rows: [], criticalText: '', ready: false, bad: true });
      return;
    }

    const originalGross = round2(rev * g0 / 100); // 现在一天毛利额
    const rows = [];
    for (const tier of TIERS) {
      const r = promoCalc({ marginPct: g0, discount: tier.d,
        revenueYuan: rev, avgPriceYuan: price });
      const row = {
        key: tier.key,
        tier: this.asZhe(tier.d) || t.stressBaseTag,
        isBase: tier.d === 1,
      };
      if (!r.ok) {
        // 负毛利档：无保本解，明确拦截（4折常见）
        row.impossible = true;
        row.verdict = t.stressImpossible;
        row.newMargin = (r.newMarginPct != null ? r.newMarginPct + '%' : '—');
      } else {
        row.newMargin = r.newMarginPct + '%';
        row.beRev = r.revenueNeededYuan;
        row.orders = r.ordersNeeded;
        row.uplift = r.trafficUpliftPct;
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
    this.setData({
      rows: rows,
      criticalText: t.stressCriticalPrefix + String(Number(critical.toFixed(2))) + t.promoZheUnit,
      ready: true, bad: false,
    });
  },
});
