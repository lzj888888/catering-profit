// pages/m3/materialusage/index.js —— R1017 三司终裁 · 阶段标准理论食材消耗独立报表页
// 口径：标准理论消耗 ≠ 实际出库；虚拟半成品按锁定快照计账；全桶守恒标差不强平。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const dh = require('../../../utils/dataHealth.js');

Page({
  data: {
    t: {
      title: TERMS.card.muPageTitle,
      lead: TERMS.card.muPageLead,
      theoryTotal: TERMS.card.muTheoryTotal,
      actualTotal: TERMS.card.muActualTotal,
      variance: TERMS.card.muVariance,
      needInventory: TERMS.card.muNeedInventory,
      colName: TERMS.card.muColName,
      colQty: TERMS.card.muColQty,
      colCost: TERMS.card.muColCost,
      colPct: TERMS.card.muColPct,
      colFrom: TERMS.card.muColFrom,
      virtualTitle: TERMS.card.muVirtualTitle,
      virtualNote: TERMS.card.muVirtualNote,
      channelNote: TERMS.card.muChannelNote,
      simTitle: TERMS.card.muSimTitle,
      simNote: TERMS.card.muSimNote,
      simOpen: TERMS.card.muSimOpen,
      simClose: TERMS.card.muSimClose,
      simEmpty: TERMS.card.muSimEmpty,
      mappingHint: TERMS.card.muMappingHint,
      bucketTitle: TERMS.card.muBucketTitle,
      bucketManual: TERMS.card.muBucketManual,
      bucketAux: TERMS.card.muBucketAux,
      bucketLoss: TERMS.card.muBucketLoss,
      bucketUnresolved: TERMS.card.muBucketUnresolved,
      aligned: TERMS.card.muAligned,
      diff: TERMS.card.muDiff,
      empty: TERMS.card.muEmpty,
      back: TERMS.card.muBack,
      truncated: TERMS.card.muTruncatedHint,
    },
    loading: true,
    errText: '',
    truncatedText: '',
    rangeText: '',
    theoryYuan: '0.00',
    actualYuan: '',
    varianceText: '',
    statusText: '',
    rows: [],
    virtualRows: [],
    simRows: [],
    simExpanded: false,
    buckets: null,
    hasVariance: false,
    variance: null,
  },

  onLoad(options) {
    this._month = (options && options.month) || '';
    wx.setNavigationBarTitle({ title: this.data.t.title });
    this.load();
  },

  async load() {
    this.setData({ loading: true, errText: '' });
    try {
      const m = this._month;
      const d = m
        ? await api.call('getDishReview', { biz_date_from: ui.monthRange(m).from, biz_date_to: ui.monthRange(m).to })
        : await api.call('getDishReview', {});
      if (d && d.code === 'FEATURE_LOCKED') {
        this.setData({ loading: false, errText: '' });
        return;
      }
      const mu = (d && d.material_usage) || null;
      const rg = (d && d.range) || {};
      const totalFen = (d && d.totals && d.totals.costFen) || 0;
      const rows = (mu && mu.rows || []).map((r) => Object.assign({}, r, {
        qtyText: String(r.qtyBase),
        costYuan: (r.costFen / 100).toFixed(2),
        pctText: totalFen > 0 ? (Math.round(r.costFen / totalFen * 10000) / 100).toFixed(2) + '%' : '—',
      }));
      const virtualRows = (mu && mu.virtualRows || []).map((r) => Object.assign({}, r, {
        qtyText: String(r.qtyBase),
        costYuan: (r.costFen / 100).toFixed(2),
      }));
      // R1020 穿透模拟视图：后端已算 simulation，只做展示；不进守恒桶、不改账
      const simRows = (mu && mu.simulation || []).map((s) => Object.assign({}, s, {
        recipeText: ((s && s.current_recipe) || [])
          .map((x) => (x.material_name || x.material_id) + ' × ' + x.quantity).join('、'),
      }));
      const v = mu && mu.variance;
      this.setData({
        loading: false,
        truncatedText: dh.isTruncated(d) ? this.data.t.truncated : '',
        rangeText: rg.from && rg.to ? (rg.from + ' 至 ' + rg.to) : '全部期间',
        theoryYuan: (totalFen / 100).toFixed(2),
        actualYuan: v ? (v.actualFen / 100).toFixed(2) : '',
        varianceText: v ? ((v.diffFen >= 0 ? '+' : '') + (v.diffFen / 100).toFixed(2)
          + ' 元' + (v.periodMatch === false ? '（期间不同，仅供参考）'
            : (v.diffPct == null ? '' : '（' + Number(v.diffPct).toFixed(2) + '%）'))) : '',
        statusText: mu ? (mu.aligned ? this.data.t.aligned
          : String(this.data.t.diff).replace('{x}', (Math.abs(mu.diffFen || 0) / 100).toFixed(2))) : '',
        rows,
        virtualRows,
        simRows,
        buckets: mu && mu.buckets ? {
          manualYuan: (mu.buckets.manualFen / 100).toFixed(2),
          auxYuan: (mu.buckets.auxFen / 100).toFixed(2),
          unresolvedYuan: (mu.buckets.unresolvedComboFen / 100).toFixed(2),
          lossYuan: (mu.buckets.lossFen / 100).toFixed(2),
        } : null,
        hasVariance: !!v,
        variance: v,
      });
    } catch (e) {
      this.setData({ loading: false, errText: '' });
    }
  },

  toggleSim() { this.setData({ simExpanded: !this.data.simExpanded }); },

  goMapping() { wx.redirectTo({ url: '/pages/m3/dishreview/index' }); },

  goBack() { wx.navigateBack({ delta: 1 }); },
});
