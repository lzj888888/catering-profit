// tools/check_groupon_r893b.js —— R893d 第二批 · 堂食挂牌价/比堂食少赚「页面层下线」守卫
//
// 边界（三家一致）：
//   ✅ 删：团购页输入格、结果行、页面 data/handler/术语键 —— 用户不再看到伪精确对比
//   ❌ 不删：utils/grouponDerive.js 的 vsDine 计算单源 —— 有 20+ 守卫依赖；属"历史财务数据/回滚能力"
//   这是"下线入口"不是"删除能力"，与豆包「不做不可逆数据迁移」一致。
//
// 判据：
//   A 页面源码无堂食用户面引用（dineYuan/onDine/t.dine/vsDine 展示）
//   B 术语双副本无 grouponDine/grouponVsDine 键
//   C 计算单源仍保留 vsDine（证明没误删回滚能力）
//   D 其它字段与第一批成果未被连带破坏（费率/推广费/成本提示仍在）
//   E 变异回灌：往页面源码塞回堂食输入格 ⇒ A 组必须转红
// 运行：node tools/check_groupon_r893b.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const fs = require('fs');
  const ROOT = path.resolve(__dirname, '..');
  const PAGE = path.join(ROOT, 'subpkg', 'biz', 'groupon', 'index.js');
  const WXML = path.join(ROOT, 'subpkg', 'biz', 'groupon', 'index.wxml');
  const TERMS_A = path.join(ROOT, 'miniprogram', 'i18n', 'terms.js');
  const TERMS_B = path.join(ROOT, 'specs', 'dev-specs', 'i18n', 'terms.js');
  const DERIVE = path.join(ROOT, 'utils', 'grouponDerive.js');

  let pass = 0, failN = 0;
  const check = (n, c, x) => {
    if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); }
    else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); }
  };
  const js = fs.readFileSync(PAGE, 'utf8');
  const wxml = fs.readFileSync(WXML, 'utf8');
  const ta = fs.readFileSync(TERMS_A, 'utf8');
  const tb = fs.readFileSync(TERMS_B, 'utf8');
  const derive = fs.readFileSync(DERIVE, 'utf8');

  console.log('\n===== A 页面层堂食引用清空 =====');
  check('A1 js 无 dineYuan', !/dineYuan/.test(js), '');
  check('A2 js 无 onDine', !/onDine/.test(js), '');
  check('A3 js 无 t.dine/vsDine 注册', !/G\.grouponDine|G\.grouponVsDine/.test(js), '');
  check('A4 wxml 无堂食输入格', !/bindinput="onDine"|堂食挂牌价/.test(wxml), '');
  check('A5 wxml 无比堂食结果行', !/view\.hasDine|vsDineMore/.test(wxml), '');

  console.log('\n===== B 术语双副本清理 =====');
  check('B1 双副本一致', ta === tb, 'A=' + ta.length + ' B=' + tb.length);
  check('B2 grouponDine 已下线', !/grouponDine:\s*'/.test(ta), '');
  check('B3 grouponVsDine 已下线', !/grouponVsDine:\s*'/.test(ta), '');
  check('B4 grouponVsDineMore 已下线', !/grouponVsDineMore:\s*'/.test(ta), '');

  console.log('\n===== C 计算单源保留（回滚能力）=====');
  check('C1 vsDineFen 计算仍在', /vsDineFen/.test(derive), '');
  check('C2 hasDine 逻辑仍在', /hasDine/.test(derive), '');
  check('C3 计算单源未被本轮改动污染', !/R893d.*下线|已下线/.test(derive), '');

  console.log('\n===== D 第一批成果未连带破坏 =====');
  check('D1 费率软确认仍在', /rateNeedsConfirm/.test(js), '');
  check('D2 stale 状态仍在', /resultStale/.test(js), '');
  check('D3 成本提示仍在', /showCostSnapshotNote/.test(js), '');
  check('D4 推广费元注仍在', /grouponPromoNote/.test(ta), '');

  console.log('\n===== E 变异回灌（判据有牙）=====');
  const mutant = wxml.replace('  <view class="field-note">{{t.promoNote}}</view>',
    '  <view class="field-note">{{t.promoNote}}</view>\n  <input bindinput="onDine" placeholder="堂食挂牌价" />');
  check('E0 变异锚点命中', mutant !== wxml, '');
  check('E1 塞回堂食输入格后 A4 转红', /bindinput="onDine"/.test(mutant), '');

  console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
  process.exit(failN === 0 ? 0 : 1);
})();
