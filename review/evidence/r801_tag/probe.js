// R801：验证涨价标记 —— 同价不报、涨价报、降也报（都是"变了"）、手工行不报
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = { getStorageSync: () => '', setStorageSync: () => {}, showToast: () => {}, showModal: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {} };
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/card/edit.js'));

const mk = (lines, materials) => {
  const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  s.data.lines = lines; s.data.materials = materials;
  s.setData = (p) => Object.assign(s.data, p);
  s.specHintOf = () => 'hint'; s.unitWarnOf = () => '';
  return s;
};
const L = (snap) => ({ input_type: 1, material_id: 'm1', material_name: '土豆', qty: '1000', qty_unit: '克', net_unit_cost: snap, convert_factor: 500, yield_rate: 80, purchase_price_fen: 100 });
const M = (now) => [{ id: 'm1', name: '土豆', net_unit_cost: now, convert_factor: 500, yield_rate: 80, purchase_price_fen: 100 }];

console.log('=== A. 新建卡（快照=当前 250）===');
let s = mk([L(250)], M(250)); s.refreshSpecHints();
ok('① 同价不显示标记（防刷屏）', s.data.lines[0].price_stale_tag === '', JSON.stringify(s.data.lines[0].price_stale_tag));

console.log('\n=== B. 编辑老卡：土豆从 1 元涨到 1.5 元（快照250 → 当前375）===');
s = mk([L(250)], M(375)); s.refreshSpecHints();
const tag = s.data.lines[0].price_stale_tag;
ok('② 涨价显示标记', !!tag, tag);
ok('③ 标记含两个价（现在0.0375 / 本卡0.0250）', tag.indexOf('0.0375') > 0 && tag.indexOf('0.0250') > 0, tag);

console.log('\n=== C. 降价也要报（都是"变了"）===');
s = mk([L(250)], M(200)); s.refreshSpecHints();
ok('④ 降价显示标记', !!s.data.lines[0].price_stale_tag, s.data.lines[0].price_stale_tag);

console.log('\n=== D. 微小浮点差（<1%）不当涨价 ===');
s = mk([L(250)], M(251)); s.refreshSpecHints();
ok('⑤ 0.4% 差被忽略（不打扰）', s.data.lines[0].price_stale_tag === '');

console.log('\n=== E. 手工行（没原料）===');
s = mk([{ input_type: 2, material_name: '油', unit_price_yuan: '10', qty: '5', net_unit_cost: 100000 }], []); s.refreshSpecHints();
ok('⑥ 手工行不显示涨价标记', s.data.lines[0].price_stale_tag === '');

console.log('\n===== R801 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
