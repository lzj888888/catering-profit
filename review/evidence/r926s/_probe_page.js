// R926s 页面真跑：stub Page/wx 原样 require 页面源码，验 R926m 行为 + R926r 删假出口
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const PAGE = path.join(ROOT, 'subpkg/biz/takeaway/index.js');

let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 's', shopLoaded: true } });
global.wx = {
  pageScrollTo: () => {}, showToast: () => {}, showModal: () => {}, showLoading: () => {},
  hideLoading: () => {}, showActionSheet: () => {}, setStorageSync: () => {},
  getStorageSync: () => null, getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
  navigateTo: () => {}, setNavigationBarTitle: () => {},
};
global.Component = () => {};
const scrolls = [];
global.wx.pageScrollTo = (o) => scrolls.push(o);
require(PAGE);
if (!cfg) { console.log('!! Page 未捕获'); process.exit(2); }

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
console.log('===== R926s 页面真跑 =====');

const p = Object.assign({}, cfg, {
  data: Object.assign({}, cfg.data, {
    params: Object.assign({}, cfg.data.params, { actual_receipt_yuan: '', listed_price_yuan: '' }),
  }),
  // 支持点路径（真实 setData 会解析 'params.xxx'），stub 不解析会导致探针假红
  setData(o, cb) {
    const set = (obj, k, v) => { const ps = k.split('.'); let t = obj;
      for (let i = 0; i < ps.length - 1; i++) { t[ps[i]] = t[ps[i]] || {}; t = t[ps[i]]; } t[ps[ps.length - 1]] = v; };
    Object.keys(o || {}).forEach((k) => set(this.data, k, o[k]));
    if (cb) cb();
  },
});

// ① 费用明细默认收起 + 展开
ok('① 费用明细默认收起（paramsOpen=false）', p.data.paramsOpen === false);
p.onToggleParamsFold();
ok('①b 点展开', p.data.paramsOpen === true);
p.onToggleParamsFold();
ok('①c 再点收起', p.data.paramsOpen === false);

// ② 实收优先：buildOrder 未填实收传售价、填了就清空售价
{
  p.setData({ 'params.actual_receipt_yuan': '', 'params.listed_price_yuan': '25' });
  const o1 = p.buildOrder();
  ok('② 未填实收 ⇒ 售价传入', o1.params.listed_price_yuan === '25');
  p.setData({ 'params.actual_receipt_yuan': '30' });
  const o2 = p.buildOrder();
  ok('②b 填实收 ⇒ 售价清空（两基数不并存）', o2.params.listed_price_yuan === '', 'listed=' + JSON.stringify(o2.params.listed_price_yuan));
  ok('②c 实收进 params', o2.params.actual_receipt_fen === 3000);
}

// ③ 售价覆盖 lookup
{
  p.setData({ 'params.actual_receipt_yuan': '', 'params.listed_price_yuan': '25' });
  p.data.dishes = [{ card_id: 'C1', unit_cost_fen: 800, price_fen: 2000, name: '菜' }];
  const lk = p.lookup('C1');
  ok('③ 售价覆盖成本卡堂食价', lk.price_fen === 2500, 'price_fen=' + lk.price_fen);
  p.setData({ 'params.actual_receipt_yuan': '30' });
  ok('③b 填实收后 lookup 回堂食价（不再被售价覆盖）', p.lookup('C1').price_fen === 2000);
}

// ④ 实收校验收据（只提示不硬拦，基数不含配送费）
{
  p.setData({ 'params.actual_receipt_yuan': '99', 'params.pack_fee_yuan': '2', 'params.delivery_customer_yuan': '50' });
  p.checkActualTooHigh();
  ok('④ 实收高于(菜品+打包)⇒提示（不含顾客配送费）', p.data.actualTooHigh === true, 'tooHigh=' + p.data.actualTooHigh);
  // ④b 必须把 ④ 造的高基数场景全清掉（否则状态污染导致假红）
  p.setData({ 'params.actual_receipt_yuan': '30', 'params.pack_fee_yuan': '', 'params.delivery_customer_yuan': '' });
  p.checkActualTooHigh();
  ok('④b 正常实收不提示', p.data.actualTooHigh === false);
}

// ⑤ R926r：假出口方法仍在（315 清除按钮用），但结果条 UI 已删（wxml 层验证在守卫）
ok('⑤ goDishReview 方法仍在（供315清除按钮用）', typeof p.goDishReview === 'function');

const wxml = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.wxml'), 'utf8');
const iDone = wxml.indexOf('wx:if="{{importDone}}"');
const iDismiss = wxml.indexOf('bindtap="dismissDone"', iDone);
const seg = wxml.slice(iDone, iDismiss + 120);
ok('⑤b 结果条内无「查看单品毛利」假出口', iDone >= 0 && seg.indexOf('goDishReview') < 0);

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
