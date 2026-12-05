// R895 桩：新建套餐选不上子菜（李老师真机反馈）
// 原样 require 生产 subpkg/biz/card/edit.js，真跑：onLoad(新建) → onCardType('3') → picker 是否有候选
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '../../..');
const PAGE = path.join(ROOT, 'subpkg', 'biz', 'card', 'edit.js');

let pass = 0, failN = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); } else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); } };

// 成本卡列表桩：套餐候选（非 card_type=3）
const CARD_LIST = {
  list: [
    { card_code: 'D1', name: '宫保鸡丁', card_type: 1, total_cost_fen: 980, price_fen: 2800, version: 1 },
    { card_code: 'D2', name: '米饭', card_type: 1, total_cost_fen: 120, price_fen: 300, version: 1 },
    { card_code: 'P1', name: '旧套餐', card_type: 3, total_cost_fen: 1600, price_fen: 6500, version: 1 },
  ],
};

function makeWx(opts) {
  const calls = [];
  const w = {
    _calls: calls,
    cloud: {
      callFunction: async ({ name }) => {
        calls.push(name);
        if (name === 'getCostCard') return { result: { code: 'SUCCESS', data: opts.cardList } };
        if (name === 'getMaterial') return { result: { code: 'SUCCESS', data: { list: [{ id: 'm1', name: '鸡肉', net_unit_cost: 10, base_unit: '克' }] } } };
        if (name === 'calcBom') return { result: { code: 'SUCCESS', data: { unit_cost_fen: 1000 } } };
        return { result: { code: 'SUCCESS', data: {} } };
      },
    },
    setNavigationBarTitle() {},
    showToast(o) { this._toasts = (this._toasts || []).concat(o && o.title); },
    showModal(o) { if (o && o.success) o.success({ confirm: true }); },
    getStorageSync() { return null; },
    setStorageSync() {},
    navigateTo() {},
    redirectTo() {},
    navigateBack() {},
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
  };
  return w;
}

function loadPage(cardList) {
  let cfg = null;
  const w = makeWx({ cardList });
  global.wx = w;
  global.getApp = () => ({ globalData: { shopLoaded: true, shop_id: 'shop_r895' } });
  global.Page = (c) => { cfg = c; };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', fs.readFileSync(PAGE, 'utf8'))(
    mod, mod.exports, (p) => require(/^[./]/.test(p) ? path.resolve(path.dirname(PAGE), p) : p),
    path.dirname(PAGE), PAGE);
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  return { p, w };
}

(async () => {
  console.log('\n===== A 新建进页面（默认单品态）=====');
  const { p, w } = loadPage(CARD_LIST);
  await p.onLoad({});            // 无 card_code ⇒ 新建
  await new Promise((r) => setTimeout(r, 50));
  console.log('  进入后 cardType=' + p.data.cardType + ' | 调用云函数: ' + w._calls.join(','));
  check('A1 默认单品态', p.data.cardType === '1', p.data.cardType);
  check('A2 新建单品未拉 getCostCard（R678 优化）', w._calls.indexOf('getCostCard') < 0, w._calls.join(','));
  check('A3 subCardOptions 初始为空', Array.isArray(p.data.subCardOptions) && p.data.subCardOptions.length === 0,
    'len=' + (p.data.subCardOptions || []).length);

  console.log('\n===== B 切到套餐（问题现场）=====');
  p.onCardType({ detail: { value: '3' } });
  await new Promise((r) => setTimeout(r, 120));   // R895：补拉是异步的，留时间
  console.log('  切换后 cardType=' + p.data.cardType + ' | subCardOptions=' + (p.data.subCardOptions || []).length);
  check('B1 已切到套餐', p.data.cardType === '3', p.data.cardType);
  check('B2 切套餐后补拉了 getCostCard', w._calls.filter((c) => c === 'getCostCard').length >= 1, w._calls.join(','));
  check('B3 🔴 子菜候选非空（能选上）', (p.data.subCardOptions || []).length >= 2,
    'subCardOptions=' + JSON.stringify((p.data.subCardOptions || []).map((o) => o.label)));

  console.log('\n===== C 选中子菜（picker change）=====');
  if ((p.data.subCardOptions || []).length) {
    p.onComboSubCard({ detail: { value: 0 }, currentTarget: { dataset: { idx: 0 } } });
    const line = p.data.comboLines[0];
    check('C1 子菜已写进明细行', !!line && !!line.sub_card_ref, JSON.stringify(line));
    check('C2 子菜名显示正确', !!line && !!line.sub_card_name, line && line.sub_card_name);
  } else {
    check('C1 子菜已写进明细行', false, '候选为空，无法选（缺陷重现）');
    check('C2 子菜名显示正确', false, '候选为空');
  }

  console.log('\n===== D 套餐卡不应出现在自己的候选里 =====');
  const labels = (p.data.subCardOptions || []).map((o) => o.label);
  check('D1 旧套餐(P1)不在候选', labels.indexOf('旧套餐') < 0, labels.join('、'));

  console.log('\n===== E 编辑已有套餐：不重复拉、不覆盖已填明细 =====');
  const { p: pe, w: we } = loadPage(CARD_LIST);
  await pe.onLoad({ card_code: 'P1' });
  await new Promise((r) => setTimeout(r, 120));
  const callsAfterLoad = we._calls.filter((c) => c === 'getCostCard').length;
  console.log('  编辑态进入：getCostCard 调用 ' + callsAfterLoad + ' 次 | 候选 ' + (pe.data.subCardOptions || []).length + ' 个');
  check('E1 编辑态进入就拉了一次 getCostCard', callsAfterLoad === 1, '次数=' + callsAfterLoad);
  check('E2 编辑态候选已就绪', (pe.data.subCardOptions || []).length >= 2, 'len=' + (pe.data.subCardOptions || []).length);
  const beforeSwitch = p.data.comboLines && p.data.comboLines.length;
  p.onCardType({ detail: { value: '1' } });
  p.onCardType({ detail: { value: '3' } });
  await new Promise((r) => setTimeout(r, 120));
  const callsAfterSwitchBack = w._calls.filter((c) => c === 'getCostCard').length;
  console.log('  先切单品再切回套餐：getCostCard 累计 ' + callsAfterSwitchBack + ' 次 | 明细行 ' + (p.data.comboLines || []).length);
  check('E3 🔴 已装载过就不重复拉（仅首次补拉 1 次）', callsAfterSwitchBack === 1, '次数=' + callsAfterSwitchBack);
  check('E4 🔴 切回套餐不清掉已填的子菜行', (p.data.comboLines || []).length >= beforeSwitch, '行数=' + (p.data.comboLines || []).length);

  console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
  process.exit(failN === 0 ? 0 : 1);
})().catch((e) => { console.error('桩异常:', e); process.exit(1); });
