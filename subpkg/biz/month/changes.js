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
// 🔴 R299：出参 `truncated` 的可见降级（单源）
const dh = require('../../../utils/dataHealth.js');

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
  // 补年份：跨年翻变更记录时只写 M-D 会把「去年 12 月」和「今年 12 月」混成一条
  return `${d.getFullYear()}-${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const A = TERMS.amortizePage;
// 资产留痕摘要字段名 → 老板看得懂的标签（文案一律走 terms，页面零硬编码）
const ASSET_FIELDS = [
  { key: 'name', label: A.name, fmt: (v) => String(v || '') },
  { key: 'value_fen', label: A.value, fmt: (v) => api.fenToYuan(Number(v) || 0, 2) },
  { key: 'total_months', label: A.totalMonths, fmt: (v) => String(v || '') },
  { key: 'start_month', label: A.startMonth, fmt: (v) => String(v || '') },
  { key: 'terminate_month', label: A.terminateMonth, fmt: (v) => String(v || '') },
  { key: 'mode', label: A.fKind, fmt: (v) => (v === 'lump' ? A.lumpSectionTitle : v === 'amort' ? A.amortSectionTitle : String(v || '')) },
];

function line(label, from, to) {
  return label + '：' + from + ' → ' + to;
}
// 资产改动（ASSET_CHANGED / SAVE_ASSET）的 before/after 是 saveAsset 写的留痕摘要，
// 不含 profit_true ⇒ 原 diffLines 对它恒返回空 ⇒ 老板只看到「改了资产台账」却不知道改了什么。
function assetDiffLines(before, after) {
  const b = before || {};
  const a = after || {};
  const out = [];
  for (const f of ASSET_FIELDS) {
    if (b[f.key] === undefined && a[f.key] === undefined) continue;
    const from = b[f.key] === undefined ? '—' : f.fmt(b[f.key]);
    const to = a[f.key] === undefined ? '—' : f.fmt(a[f.key]);
    if (from !== to) out.push(line(f.label, from, to));
  }
  if (a.deleted === true) out.push(line(A.name, String(b.name || ''), T.deletedDone));
  return out;
}

// 「真实利润」是老板真正看的结论；资产改动则逐项列出改前/改后（摘要里没有利润可比）。
function diffLines(before, after) {
  const out = [];
  const b = Number(before && before.profit_true);
  const a = Number(after && after.profit_true);
  if (isFinite(b) && isFinite(a) && b !== a) {
    out.push(T.chgProfitLine.replace('{from}', api.fenToYuan(b, 2)).replace('{to}', api.fenToYuan(a, 2)));
  }
  return out.concat(assetDiffLines(before, after));
}

Page({
  data: {
    month: '',
    list: [],
    loading: true,
    loadError: false,
    // 🔴 R299：取数是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
    t: {
      title: T.changesTitle,
      hint: T.changesHint,
      empty: T.changesEmpty,
      loading: T.loading,
      loadError: T.changesLoadError,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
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
      // 🔴 R299：可见降级 —— 台账取全触护栏时变更记录可能不全
      this.setData({ list, loading: false, truncated: dh.isTruncated(d) });
    } catch (e) {
      // 🔴 与「没有改动」区分开：失败时说「没取到」，不能说「这个月没有改动记录」
      this.setData({ loading: false, loadError: true, list: [] });
    }
  },

  onPullDownRefresh() {
    this.load(this.data.month).then(() => wx.stopPullDownRefresh());
  },
});
