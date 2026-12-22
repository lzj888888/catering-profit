// tools/check_changes_page_stub.js —— 第 323 套件（R845）
//
// 守：**「本月变更记录」页的三态不许互相冒充。**
//
//   为什么单立这一套：这是本项目第四次遇到同一族病 ——
//     · R820 首页：取数失败 ⇒ 渲染成「还没有本月数据」；
//     · R835 月度页/成本卡：catch 只 toast ⇒ 渲染成「没有账本 / 没有菜品」；
//     · R845 本页：如果失败态不退化成空态，老板看到「这个月还没有改动记录」，
//       会以为账没被改过 —— 而留痕的价值恰恰是「改过就能看见」，这句话直接否定它。
//   留痕页的错误态比别处更危险：它把「查不到」说成「没发生」。
//
// 用页面桩（node 内桩 Page/wx/getApp 后**原样 require 页面源码**）真跑，不 grep：
//   A 有记录：条数 / 动作名映射 / 备注 / 利润 diff / 时间格式 / 成功态
//   B 确实没有：空列表 且 loadError=false（空 ≠ 失败）
//   C 取数失败：loadError=true 且列表清空（失败 ≠ 空）
//   D 云函数没返回 changes（老版本未部署）：不崩、空列表
//   E onLoad 取 URL 上的 month
//
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 'shop_test' } });
const wxCalls = [];
global.wx = {
  showToast: (o) => wxCalls.push(['toast', o && o.title]),
  navigateTo: (o) => wxCalls.push(['nav', o && o.url]),
  stopPullDownRefresh: () => wxCalls.push(['stopPull']),
};

const api = require(path.join(ROOT, 'utils/api.js'));
require(path.join(ROOT, 'subpkg/biz/month/changes.js'));

let pass = 0, fail = 0;
const ck = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? '  « ' + detail + ' »' : '')); }
  else { fail++; console.log('  ❌ ' + name + '  « ' + detail + ' »'); }
};
const mkPage = () => {
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  return p;
};

(async () => {
  // ---------- 场景 1：有记录 ----------
  api.call = async () => ({
    changes: [
      { action: 'SAVE_LEDGER', at: 1764600000000, remark: '扎账后补录',
        before: { profit_true: 1260000 }, after: { month: '2026-11', profit_true: 1218000 } },
      { action: 'ARCHIVE_MONTH', at: 1764550000000, remark: '',
        before: { is_archive: false }, after: { month: '2026-11', is_archive: true, profit_true: 1260000 } },
      { action: 'SOME_UNKNOWN_ACTION', at: 1764500000000, remark: '', before: null, after: { month: '2026-11' } },
    ],
  });
  let p = mkPage();
  await p.load('2026-11');
  const L = p.data.list;
  console.log('场景1 列表条数 =', L.length);
  ck('1-① 三条记录都进列表', L.length === 3, '实得 ' + L.length);
  ck('1-② 动作名映射成人话（SAVE_LEDGER → 保存了本月账）', L[0].actionText === '保存了本月账', L[0].actionText);
  // R857：「结账」已按李老师定改为「扎账」；断言跟着改，否则改词就假红
  ck('1-③ 扎账动作名正确', L[1].actionText === '扎账', L[1].actionText);
  ck('1-④ 未知动作不丢（原样显示，不隐瞒）', L[2].actionText === 'SOME_UNKNOWN_ACTION', L[2].actionText);
  ck('1-⑤ 备注透传', L[0].remark === '扎账后补录', JSON.stringify(L[0].remark));
  ck('1-⑥ 利润变化生成了人话行', L[0].diffs.length === 1 && /真实利润/.test(L[0].diffs[0]), L[0].diffs[0] || '(空)');
  ck('1-⑦ 利润没变的记录不产生 diff 行', L[1].diffs.length === 0, JSON.stringify(L[1].diffs));
  ck('1-⑧ 时间格式化非空（含 时:分）', /^\d{4}-\d{1,2}-\d{2} \d{2}:\d{2}$/.test(L[0].timeText), L[0].timeText);
  ck('1-⑨ 成功态 loadError=false', p.data.loadError === false && p.data.loading === false,
    'loadError=' + p.data.loadError + ' loading=' + p.data.loading);

  // ---------- 场景 2：确实没有记录 ----------
  api.call = async () => ({ changes: [] });
  p = mkPage();
  await p.load('2026-10');
  ck('2-① 空列表', p.data.list.length === 0);
  ck('2-② 空态不算失败（loadError 必须 false，否则会显示"没取到"）', p.data.loadError === false);
  ck('2-③ 空态 loading 已收', p.data.loading === false);

  // ---------- 场景 3：取数失败 ----------
  api.call = async () => { const e = { code: 'SYSTEM_ERROR', msg: 'x' }; throw e; };
  p = mkPage();
  await p.load('2026-09');
  ck('3-① 失败置 loadError=true（与"没有记录"区分开）', p.data.loadError === true);
  ck('3-② 失败时列表清空但状态是错误态', p.data.list.length === 0);
  ck('3-③ 失败 loading 已收', p.data.loading === false);

  // ---------- 场景 4：缺 changes 字段（老云函数未部署 / 未带开关）----------
  api.call = async () => ({});
  p = mkPage();
  await p.load('2026-11');
  ck('4-① 云函数没返回 changes 时不崩、空列表', p.data.list.length === 0 && p.data.loadError === false);

  // ---------- 场景 5：onLoad 带 month 参数 ----------
  const p2 = mkPage();
  p2.onLoad({ month: '2026-08' });
  ck('5-① onLoad 正确取 URL 上的 month', p2.data.month === '2026-08', p2.data.month);

  console.log(`\n===== 页面桩结果：${pass} 通过 / ${fail} 失败 =====`);
  process.exit(fail === 0 ? 0 : 1);
})();
