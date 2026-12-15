// R926k 页面逻辑探针：node 内桩 Page/wx/getApp，原样 require 页面源码真跑 handler
// 不重写业务逻辑（技能红线：桩只替外部依赖）。
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');

let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 'shop_test', shopLoaded: true } });
const scrolls = [];
global.wx = {
  pageScrollTo: (o) => { scrolls.push(o); },
  showToast: () => {}, showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  showActionSheet: () => {}, getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
  setStorageSync: () => {}, getStorageSync: () => null,
};
// require 链上可能用到 wx.* 的地方给空实现
global.Component = () => {};
require(PAGE);
if (!cfg) { console.log('!! Page() 未捕获，退出'); process.exit(2); }

let pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } }

console.log('===== R926k 页面分支真跑（stub） =====');

// 造一个最小 page 实例（把 data 与 cfg 方法绑一起）
const p = Object.assign({}, cfg, {
  data: Object.assign({}, cfg.data, { showResults: false, billsOpen: false,
    bills: [{ bill_id: 'b1' }, { bill_id: 'b2' }], quadrant: { ok: true } }),
  setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); },
});

// ① 二选一 → 看结果 → 返回
check('①a 初始不展示结果', p.data.showResults === false);
p.onShowResults();
check('①b 点「查看分析结果」后展示', p.data.showResults === true);
p.onBackToChoice();
check('①c 点「换一批数据重新导」回二选一', p.data.showResults === false);

// ② 账单明细折叠
check('②a 明细默认收起', p.data.billsOpen === false);
p.toggleBillsList();
check('②b 点一次展开', p.data.billsOpen === true);
p.toggleBillsList();
check('②c 再点收起', p.data.billsOpen === false);

// ③ 底部导入按钮：展开 + 滚动锚点
scrolls.length = 0;
p.setData({ menuImportOpen: false });
p.toggleMenuImport();
check('③a 点底部导入按钮展开导入区', p.data.menuImportOpen === true);
check('③b 展开后滚到锚点（页底点页顶展开不再"没反应"）',
  scrolls.length === 1 && scrolls[0].selector === '#menuImportAnchor', JSON.stringify(scrolls));
scrolls.length = 0;
p.toggleMenuImport();
check('③c 收起时不滚动', p.data.menuImportOpen === false && scrolls.length === 0);

// ④ 清除真走确认（不直接清）
let modalCalls = 0;
global.wx.showModal = (o) => { modalCalls++; };
p.data.bills = [{ bill_id: 'b1', platform: 'pos', bizDate: '2026-12-06', kind: 'bill' }];
p.onClearBill({ currentTarget: { dataset: { idx: 0 } } });
check('④ 单条清除先弹二次确认（不直接删）', modalCalls === 1);
modalCalls = 0;
p.onClearAllBills();
check('④b 全部清除先弹二次确认', modalCalls === 1);

console.log('\n===== 页面探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
