// R790 行为探针：真跑 edit.js 的 toggleKind / pickKind（桩 Page/wx），验"展开→选完收起"。
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: () => {}, showModal: () => {}, showLoading: () => {}, hideLoading: () => {},
  navigateTo: () => {}, navigateBack: () => {}, setNavigationBarTitle: () => {},
  getSystemInfoSync: () => ({ windowWidth: 375 }), vibrateShort: () => {}, pageScrollTo: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
};
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/card/edit.js'));

const mk = () => {
  const self = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
  self.data.lines = [{ rid: 'r1', line_kind: 'season', input_type: 1, material_id: '', material_name: '盐', qty: '1' }];
  self.setData = (p) => Object.assign(self.data, p);
  // 真实链路：pickKind → editLineStripPreset → commitLines(lines) 写回 data。
  // 这里只桩 commitLines（不跑成本重算），替身不能把写回也桩掉 —— 否则测的是桩不是代码。
  self.commitLines = (ls) => self.setData({ lines: ls });
  return self;
};
const ev = (idx, kind) => ({ currentTarget: { dataset: { idx, kind } } });

const s = mk();
ok('① 初始全收起（kindOpenIdx = -1）', s.data.kindOpenIdx === -1, String(s.data.kindOpenIdx));
s.toggleKind(ev(0));
ok('② 点当前值 ⇒ 展开该行（0）', s.data.kindOpenIdx === 0, String(s.data.kindOpenIdx));
s.toggleKind(ev(0));
ok('③ 再点一次 ⇒ 收起（-1）', s.data.kindOpenIdx === -1, String(s.data.kindOpenIdx));
s.toggleKind(ev(0));
s.pickKind(ev(0, 'pack'));
ok('④ 选中「耗材」后 kind 落库为 pack', s.data.lines[0].line_kind === 'pack', s.data.lines[0].line_kind);
ok('⑤ 选中后自动收起（不会选完还摊着 5 个）', s.data.kindOpenIdx === -1, String(s.data.kindOpenIdx));

const s2 = mk();
s2.data.lines = s2.data.lines.concat([{ rid: 'r2', line_kind: 'main', input_type: 1, material_id: '', material_name: '豆腐', qty: '100' }]);
s2.toggleKind(ev(0));
s2.toggleKind(ev(1));
ok('⑥ 同一时间只开一行（点第 2 行自动收起第 1 行）', s2.data.kindOpenIdx === 1, String(s2.data.kindOpenIdx));

console.log('\n===== R790 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
