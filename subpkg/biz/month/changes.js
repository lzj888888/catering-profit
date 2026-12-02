// subpkg/biz/month/changes.js —— 本月变更记录（R845）
//
// 为什么有这个页面：老板/会计事后要问「这月结账后改过没有、改了什么、为什么改」。
//   数据在 audit_log（saveLedger 已带 before_data、archiveMonth 记结账基准），
//   但没有展示入口，等于没留痕 —— 留痕的价值一半在「能查」。
//
// ⚠️ 只读页：不提供任何编辑、不提供删除记录。变更记录一旦能被改，就不再是留痕。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');

const T = TERMS.ui;
// 技术动作名 → 老板看得懂的话。映射放这里而不是散在 wxml，避免同一套词两处维护。
const ACTION_TEXT = {
  SAVE_LEDGER: T.chgSaveLedger,
  SAVE_ASSET: T.chgSaveAsset,
  ASSET_CHANGED: T.chgSaveAsset,
  ARCHIVE_MONTH: T.chgArchive,
  UNARCHIVE_MONTH: T.chgUnarchive,
};

function timeText(ms) {
  const n = Number(ms) || 0;
  if (!n) return '';
  const d = new Date(n);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 只比「真实利润」这一个数：它是老板真正看的结论，
// 其它字段（摊销/一次性投入/消耗）的变化必然体现在它身上，逐项列反而让人抓不到重点。
function diffLines(before, after) {
  const b = Number(before && before.profit_true);
  const a = Number(after && after.profit_true);
  if (!isFinite(b) || !isFinite(a)) return [];
  if (b === a) return [];
  return [T.chgProfitLine.replace('{from}', api.fenToYuan(b, 2)).replace('{to}', api.fenToYuan(a, 2))];
}

Page({
  data: {
    month: '',
    list: [],
    loading: true,
    loadError: false,
    t: {
      title: T.changesTitle,
      hint: T.changesHint,
      empty: T.changesEmpty,
      loading: T.loading,
      loadError: T.changesLoadError,
    },
  },

  onLoad(q) {
    const month = (q && q.month) || ui.nowMonth();
    this.setData({ month });
    this.load(month);
  },

  async load(month) {
    this.setData({ loading: true, loadError: false });
    try {
      const d = await api.call('getLedger', { month, with_changes: true });
      const rows = (d && d.changes) || [];
      const list = rows.map((r) => ({
        at: r.at,
        actionText: ACTION_TEXT[r.action] || r.action,
        timeText: timeText(r.at),
        remark: String(r.remark || '').trim(),
        diffs: diffLines(r.before, r.after),
      }));
      this.setData({ list, loading: false });
    } catch (e) {
      // 🔴 与「没有改动」区分开：失败时说「没取到」，不能说「这个月没有改动记录」
      this.setData({ loading: false, loadError: true, list: [] });
    }
  },

  onPullDownRefresh() {
    this.load(this.data.month).then(() => wx.stopPullDownRefresh());
  },
});
