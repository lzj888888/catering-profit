// cloudfunctions/archiveMonth/selftest.js —— 批次 4 · M1 结账归档入参校验自测
// 运行： node cloudfunctions/archiveMonth/selftest.js
const { validateInput } = require('./validate');
const fs = require('fs');
const path = require('path');
// 审计#10：affectsMonth 纯函数在 index.js，需桩 wx-server-sdk 后 require（只为取纯函数）
const Module = require('module');
const origLoad = Module._load;
Module._load = function (q) {
  if (q === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'stub', init() {}, database() { return {}; }, getWXContext() { return { OPENID: 'u' }; } };
  return origLoad.apply(this, arguments);
};
const { affectsMonth } = require('./index');
Module._load = origLoad;
let pass = 0, failN = 0;
function check(name, cond, detail) { if (cond) { pass++; console.log('✅ ' + name + (detail ? '  (' + detail + ')' : '')); } else { failN++; console.log('❌ ' + name + (detail ? '  (' + detail + ')' : '')); } }

const ok = validateInput({ shop_id: 's1', month: '2026-09' });
check('合法入参放行（archive 缺省 true）', ok.error === null && ok.month === '2026-09' && ok.archive === true);
check('archive=false → 取消归档', validateInput({ shop_id: 's1', month: '2026-09', archive: false }).archive === false);
check('month 坏格式拒', validateInput({ shop_id: 's1', month: '2026-9' }).error === 'INVALID_PARAM');
check('month 越界拒', validateInput({ shop_id: 's1', month: '2026-13' }).error === 'INVALID_PARAM');
check('缺 shop_id 拒', validateInput({ month: '2026-09' }).error === 'INVALID_PARAM');

console.log('\n===== 审计#10/#4：自然到期不误拦 + 取消归档清戳 + listAll =====');
const aStart3 = { start_month: '2026-01', total_months: 3, terminate_month: '', mode: 'amort' }; // 03 到期
check('审计#10 自然到期月 03 < 归档月 05 ⇒ 不影响本月（不误拦 need_resave）', affectsMonth(aStart3, '2026-05') === false);
check('审计#10 自然到期当月 03 ⇒ 影响本月（末月尾差倒挤仍在本月）', affectsMonth(aStart3, '2026-03') === true);
check('审计#10 未起摊（归档月 2025-12）⇒ 不影响', affectsMonth(aStart3, '2025-12') === false);
check('审计#10 跨年自然到期（2026-11 起 3 期 → 2027-01 到期），归档 2027-03 不误拦', affectsMonth({ start_month: '2026-11', total_months: 3, terminate_month: '', mode: 'amort' }, '2027-03') === false);
check('审计#10 提前报废且终止月 < 归档月 ⇒ 不影响', affectsMonth({ start_month: '2026-01', total_months: 36, terminate_month: '2026-08', mode: 'amort' }, '2026-09') === false);
check('审计#10 一次算清只挂起摊月', affectsMonth({ start_month: '2026-05', total_months: 1, terminate_month: '', mode: 'lump' }, '2026-05') === true
  && affectsMonth({ start_month: '2026-05', total_months: 1, terminate_month: '', mode: 'lump' }, '2026-06') === false);
check('审计#10 软删行不影响', affectsMonth({ start_month: '2026-01', total_months: 36, is_deleted: true }, '2026-05') === false);
const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
check('审计#10 取消归档清 archived_at（:0 而非保留旧戳）', /is_archive: v\.archive, archived_at: v\.archive \? now : 0/.test(src));
check('审计#4 archiveMonth 台账取数走 listAll', /da\.listAll\('shop_amortize'/.test(src));

console.log(`\n==== archiveMonth 批次 4 自测结果：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);