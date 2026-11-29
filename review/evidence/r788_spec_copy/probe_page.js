// R788 行为级探针：真跑 edit.js 的 copyToSpecCard（桩 Page/getApp/wx），不猜。
// 判读：
//   ① 有 card_code ⇒ getApp().globalData.cardCopyFrom === 该 code，且 wx.navigateBack 被调用
//   ② 无 card_code（新建未保存）⇒ 只 toast「先保存」，**不许** navigateBack（否则老板被莫名踢走）
//   ③ 交接失败（getApp 抛错）⇒ 不崩
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

const calls = { toast: [], back: 0 };
const app = { globalData: {} };
global.getApp = () => app;
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => calls.toast.push(o && o.title),
  showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  navigateTo: () => {}, navigateBack: () => { calls.back++; }, redirectTo: () => {}, switchTab: () => {},
  vibrateShort: () => {}, getSystemInfoSync: () => ({ windowWidth: 375 }),
  setNavigationBarTitle: () => {}, pageScrollTo: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: { list: [] } } }) },
};
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/card/edit.js'));

const pageWith = (code) => {
  const self = Object.assign({}, cfg, { data: Object.assign({}, cfg.data, { card_code: code }) });
  self.setData = (p) => Object.assign(self.data, p);
  return self;
};

console.log('\n=== ① 有 card_code ⇒ 交接 + 返回 ===');
{
  calls.back = 0;
  const p = pageWith('cc_test_1');
  p.copyToSpecCard();
  ok('①-a globalData.cardCopyFrom 被写入', app.globalData.cardCopyFrom === 'cc_test_1', String(app.globalData.cardCopyFrom));
  ok('①-b 调用了 navigateBack（回列表页执行复制）', calls.back === 1, 'back=' + calls.back);
}

console.log('\n=== ② 无 card_code ⇒ 只提示、不返回 ===');
{
  calls.back = 0; calls.toast = [];
  app.globalData.cardCopyFrom = null;   // 清掉上一条的残留，否则 ②-c 会被旧值蒙混过关
  const p = pageWith('');
  p.copyToSpecCard();
  ok('②-a 弹「先保存」提示', calls.toast.length === 1, JSON.stringify(calls.toast));
  ok('②-b 不调用 navigateBack（不能把没保存的老板踢走）', calls.back === 0, 'back=' + calls.back);
  ok('②-c 不写交接（避免空 code 触发列表页复制）', app.globalData.cardCopyFrom === null, String(app.globalData.cardCopyFrom));
}

console.log('\n=== ③ getApp 抛错 ⇒ 不崩，仍返回 ===');
{
  calls.back = 0;
  const old = global.getApp;
  global.getApp = () => { throw new Error('boom'); };
  let threw = false;
  const p = pageWith('cc_test_2');
  try { p.copyToSpecCard(); } catch (e) { threw = true; }
  global.getApp = old;
  ok('③ 交接失败不抛异常，且照样 navigateBack', !threw && calls.back === 1, 'threw=' + threw + ' back=' + calls.back);
}

console.log('\n===== R788 copyToSpecCard 行为探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
