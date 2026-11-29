const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const u = require(path.join(ROOT, 'utils/units.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };
function unitWarn(m, l) {
  const base = m.base_unit || u.baseWordOf(m.purchase_unit || '斤');
  const qu = l.qty_unit || u.BASE_UNIT;
  return u.isCrossFamily(base, qu) ? ('该原料按「' + base + '」采购，这里按「' + qu + '」用') : '';
}
const tofu = { purchase_unit: '件', base_unit: '克', convert_factor: 10000 };
console.log('=== 场景：1件=20斤=10000克，原料带 base_unit=克 ===');
ok('配「斤」用量：不报警', unitWarn(tofu, { qty_unit: '斤' }) === '', unitWarn(tofu, { qty_unit: '斤' }) || '无警告');
ok('配「克」用量：不报警', unitWarn(tofu, { qty_unit: '克' }) === '');
ok('配「个」用量：报警（计数↔计量，真该报）', unitWarn(tofu, { qty_unit: '个' }).indexOf('按「个」用') > 0, unitWarn(tofu, { qty_unit: '个' }));
console.log('\n=== 反证：投影漏了 base_unit（改前）===');
const tofuOld = { purchase_unit: '件', convert_factor: 10000 };
const wrong = unitWarn(tofuOld, { qty_unit: '斤' });
ok('漏字段时误报「按个采购、按斤用」—— 正是用户看到的', wrong.indexOf('按「个」采购') > 0 && wrong.indexOf('按「斤」用') > 0, wrong);
console.log('\n===== R798 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
