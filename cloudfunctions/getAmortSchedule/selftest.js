// cloudfunctions/getAmortSchedule/selftest.js —— 批次 4 · 摊销引擎自测（S3 末月尾差倒挤）
// 运行： node cloudfunctions/getAmortSchedule/selftest.js
const { amortizeForMonth, amountForMonth, disposalLossForMonth } = require('./service');
const { validateInput } = require('./validate');
const fs = require('fs');
const path = require('path');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}
const YUAN = 100;
const decor = { asset_id: 'decor', name: '装修', total_value: 120000 * YUAN, start_month: '2026-01', total_months: 36, terminate_month: '' };
const freezer = { asset_id: 'fr', name: '冰柜', total_value: 6000 * YUAN, start_month: '2026-06', total_months: 60, terminate_month: '' };

check('装修 2026-01 当月即摊 3,333.33', amountForMonth(decor, '2026-01') === 333333);
check('装修 2028-12 末月尾差倒挤 = 3,333.45', amountForMonth(decor, '2028-12') === 333345, `=${amountForMonth(decor, '2028-12')}`);
check('装修 2029-01 区间外 = 0', amountForMonth(decor, '2029-01') === 0);
const sched = amortizeForMonth([decor, freezer], '2026-08');
check('2026-08 合计 = 装修3333.33 + 冰柜100 = 3,433.33', sched.total_amount_fen === 343333, `=${sched.total_amount_fen}`);
check('details 含 2 资产', sched.details.length === 2, `=${sched.details.length}`);
check('validateInput 合法月放行', validateInput({ shop_id: 's1', month: '2026-08' }).error === null);
check('validateInput 坏月拒', validateInput({ shop_id: 's1', month: '2026-13' }).error === 'INVALID_PARAM');

// ===== 审计#1/#6/#9：提前报废展示口径 + 处置损失防呆 + 脏行过滤 =====
console.log('\n===== 审计修复：报废展示 / 处置损失防呆 / 脏行过滤 =====');
// 用 Module._load 桩让 index.js 可在无 wx-server-sdk 环境下被 require（只为取 progressOf 纯函数）。
const Module = require('module');
const origLoad = Module._load;
Module._load = function (q) {
  if (q === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'stub', init() {}, database() { return {}; }, getWXContext() { return { OPENID: 'u' }; } };
  return origLoad.apply(this, arguments);
};
const { progressOf } = require('./index');
Module._load = origLoad;
const air = { asset_id: 'air', name: '旧空调', total_value: 1200000, start_month: '2026-01', total_months: 36, terminate_month: '2026-08', mode: 'amort' };
const pAfter = progressOf(air, '2026-09');
const pAt = progressOf(air, '2026-08');
const pBefore = progressOf(air, '2026-07');
check('审计#1 报废后查询月 remaining_fen=0（处置损失已计完，不再显示剩余未摊）', pAfter.remaining_fen === 0, `=${pAfter.remaining_fen}`);
check('审计#1 报废后 terminated 可展示标记=true', pAfter.terminated === true, `=${pAfter.terminated}`);
check('审计#1 报废当月 remaining_fen=0 且 terminated=true', pAt.remaining_fen === 0 && pAt.terminated === true);
check('审计#1 报废前 remaining_fen>0 且 terminated=false（不误伤未报废）', pBefore.remaining_fen > 0 && pBefore.terminated === false, `=${pBefore.remaining_fen}/${pBefore.terminated}`);
check('审计#1 已摊+处置损失=原值口径不被破坏（paid_fen 仍为引擎逐月和）', pAfter.paid_fen === 8 * 33333 && (pAfter.paid_fen + disposalLossForMonth([air], '2026-08')) === 1200000, `paid=${pAfter.paid_fen} loss=${disposalLossForMonth([air], '2026-08')}`);
// 自然到期（无 terminate_month）：本月=自然到期月不算 terminated，之后算
const nat = { asset_id: 'nat', total_value: 600000, start_month: '2026-01', total_months: 12, terminate_month: '', mode: 'amort' };
check('审计#1 自然到期月 terminated=false（尾差已倒挤，remaining 本就 0）', progressOf(nat, '2026-12').terminated === false && progressOf(nat, '2026-12').remaining_fen === 0);
// 审计#6：terminate_month < start_month 的脏行不得产生处置损失
const dirty = { asset_id: 'dirty', mode: 'amort', total_value: 1200000, start_month: '2026-08', total_months: 36, terminate_month: '2026-01' };
check('审计#6 terminate<start 脏行处置损失=0（不产生 >原值的损失）', disposalLossForMonth([dirty], '2026-01') === 0, `=${disposalLossForMonth([dirty], '2026-01')}`);
// 审计#4/#5：源码形状（listAll + start_month 过滤 + truncated 出口）
const idxSrc = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
check('审计#4 getAmortSchedule 台账取数走 listAll（非 1000 上限的 list）', /da\.listAll\('shop_amortize'/.test(idxSrc));
check('审计#4 台账取全触护栏时透传 truncated', /truncated:\s*ledgerTruncated/.test(idxSrc));
check('审计#5 摊销行过滤 start_month（脏行不参与每月摊销）', /a\.mode !== 'lump' && a\.start_month/.test(idxSrc));
const svcSrc = fs.readFileSync(path.join(__dirname, 'service.js'), 'utf8');
check('审计#6 disposalLossForMonth 含 terminate<start 防呆', /if \(term < start\) continue;/.test(svcSrc));

console.log(`\n==== getAmortSchedule 批次 4 自测结果：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);