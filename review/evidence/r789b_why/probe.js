// R789b 行为级探针：真跑 result.js::buildView，验「为什么这么判」到底有没有内容。
// 背景：真机点开看不到文字 —— 不许靠猜，必须拿到"展开后到底几行、第一行是什么"。
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = { getStorageSync: () => '', setStorageSync: () => {}, getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }) };
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'subpkg/biz/diag/result.js'));

const fakeD = {
  diagnosis: {
    level: 'good', score: 79.5, coverage: 100,
    metrics: [
      { key: 'rent', label: '房租负担', weight: 10, kind: 'auto', score: 16, hasData: true,
        note: '房租占比 22.1%（警戒）', basis: '本业态优秀线 15.0%（含城市系数 1）、健康线 12%、警戒线 15%' },
      { key: 'debt', label: '资金链独立性', weight: 5, kind: 'manual', score: 10, hasData: true,
        note: '资金链：大额、持续借贷', basis: '无/少量/大量持续' },
      { key: 'labor', label: '人工成本率', weight: 7, kind: 'auto', score: 90, hasData: true,
        note: '人工成本率 20.0%', basis: '本业态警戒 25.0%' },
    ],
    redlineHit: [], redlineUnjudged: [], anchors: [], missing: [],
  },
  derived: { monthsUsed: 3, month: '2026-11' },
  plan: {
    tier: 'steady', tierText: '现在能撑住',
    actions: [
      { key: 'rent', ruleId: 'V钱-3', label: '房租负担', text: '房租占营业额 22.1%…', boundary: '若租约还剩很久且是自建房产，谈降租不适用。', level: 'now' },
      { key: 'debt', ruleId: 'V客²-3 / R5', label: '资金链独立性', text: '为这家店借的钱偏多…', boundary: '只做负债与现金的测算提示。', level: 'try' },
    ],
    precheck: null,
  },
  basis: {},
};

const self = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
self.setData = (p) => Object.assign(self.data, p);
self.buildView(fakeD);
const d = self.data;

console.log('\n=== 「为什么这么判」内容检查 ===');
ok('① 开关可见（planWhyHas=true）', d.planWhyHas === true, String(d.planWhyHas));
ok('② 每条处方都有 whyLines 且不为空',
  d.planActions.length === 2 && d.planActions.every((a) => Array.isArray(a.whyLines) && a.whyLines.length > 0),
  JSON.stringify((d.planActions[0] || {}).whyLines || []));
ok('③ 第一行是判定口径（拿对应指标的 basis，不是业态边界）',
  String((d.planActions[0] || {}).whyLines[0] || '').indexOf('判定口径') === 0,
  (d.planActions[0] || {}).whyLines[0]);
ok('④ 判定口径里带真实阈值（23%…等数字来自云端 basis，不重算）',
  String((d.planActions[0] || {}).whyLines[0] || '').indexOf('警戒线 15%') > 0,
  (d.planActions[0] || {}).whyLines[0]);
ok('⑤ 业态边界与出处也都在（三段齐全）',
  (d.planActions[0] || {}).whyLines.length === 3,
  (d.planActions[0] || {}).whyLines.join(' | '));

console.log('\n=== 空态保护 ===');
const fake2 = JSON.parse(JSON.stringify(fakeD));
fake2.plan.actions = [{ key: 'zzz', ruleId: '', label: '未知项', text: 'x', boundary: '', level: 'now' }];
const s2 = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
s2.setData = (p) => Object.assign(s2.data, p);
s2.buildView(fake2);
ok('⑥ 没有任何可展开内容时，开关必须隐藏（planWhyHas=false）—— 点开是空的最伤人',
  s2.data.planWhyHas === false, String(s2.data.planWhyHas));

console.log('\n===== R789b 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
