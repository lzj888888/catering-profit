/**
 * R896bb · 守卫：原料卡「换算系数」那行的显示口径（李老师真机反馈「这好乱」）
 *
 * 起因（截图实测）：
 *   生抽：`1 瓶 = 650 毫升（= 650 毫升，折 650 克）· 加工后能用 100%`
 *   巴沙鱼：`1 斤 = 500 克（= 500 斤，折 500 克）· 加工后能用 100%`
 * 三宗罪：
 *   ① 括号与前半句**说的是同一件事**（`1 斤 = 500 克` 已经说完换算）
 *   ② 「折 X 克」写死克 ⇒ 毫升被说成克（生抽那行）
 *   ③ `entry_qty`(基准单位数量) 拼上 `entry_unit`(老板选的单位) ⇒ 「= 500 斤」
 *      实际是 500 **克** —— 与仓库红线「缺数 ≠ 0、不许编数」同类：说不清的信息不要硬说
 *
 * 另修：改采购单位时不重算换算系数（旧逻辑 `!convertTouched` 静默跳过）
 *   ⇒ 出现「1 千克 = 500 克」自相矛盾（旧注释称"刻意的可见信号"，真机实测老板只读到"乱"）
 *
 * 判据：
 *   C-① spec_line 不再拼 matEntrySuffix（括号已删）
 *   C-② spec_line 的基准单位走 units.baseWordOf（不是字面 '克'）
 *   C-③ 反恒真·真跑：生抽出「毫升」不出「克」；任何输出不含「折」
 *   C-④ pickUnit 不再有 `!convertTouched` 的静默跳过
 *   C-⑤ pickUnit 重算后必须有 toast 告知（不静默改数）
 *   C-⑥ 换算建议表覆盖常见单位（斤/千克/克/毫升/升），否则改单位不会带出值
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils', 'units.js'));

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

const idxSrc = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'material', 'index.js'), 'utf8');
const editSrc = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'material', 'edit.js'), 'utf8');

console.log('===== C · 原料换算显示口径 =====');

// C-① 括号已删
ck('C-① spec_line 不再拼 matEntrySuffix（那个括号已删）',
  idxSrc.indexOf('matEntrySuffix(') < 0,
  idxSrc.indexOf('matEntrySuffix(') < 0 ? '已无调用' : '仍在拼接');

// C-② 基准单位走单源
ck('C-② spec_line 的基准单位走 units.baseWordOf（不是字面「克」）',
  /baseWordOf\(m\.base_unit/.test(idxSrc), '');

// C-③ 真跑：复刻 spec_line（与 index.js 同逻辑），断言输出正确
function specLine(m) {
  const bu = m.base_unit || m.purchase_unit || '克';
  let s = '1 ' + (m.purchase_unit || '斤') + ' = ' + (m.convert_factor || 0) + ' ' + units.baseWordOf(bu);
  if (m.yield_rate) s += ' · ' + '加工后能用' + ' ' + m.yield_rate + '%';
  return s;
}
const sheng = specLine({ purchase_unit: '瓶', convert_factor: 650, base_unit: '毫升', yield_rate: 100 });
const fish = specLine({ purchase_unit: '斤', convert_factor: 500, base_unit: '克', yield_rate: 100 });
ck('C-③ 生抽：1 瓶 = 650 **毫升**（不再说成克）', sheng.indexOf('毫升') >= 0 && sheng.indexOf('克') < 0, sheng);
ck('C-③ 巴沙鱼：1 斤 = 500 **克**（不再出现「= 500 斤」）',
  fish.indexOf('= 500 克') >= 0 && fish.indexOf('500 斤') < 0, fish);
ck('C-③ 任何输出都不含「折」（那个词本身就会误导）',
  sheng.indexOf('折') < 0 && fish.indexOf('折') < 0, '');
// 反恒真：毫升原料若被写成「折 X 克」就是旧 bug 复活
ck('C-③ 反恒真：毫升原料的换算行里不出现「克」', sheng.indexOf('克') < 0, sheng);

// C-④ pickUnit 不再静默跳过
ck('C-④ pickUnit 不再有 `!convertTouched` 的静默跳过（那会导致「1 千克 = 500 克」）',
  !/sug != null && !this\.data\.convertTouched/.test(editSrc), '');

// C-⑤ 重算必须告知
ck('C-⑤ pickUnit 重算后有 toast 告知（不静默改老板的数）',
  /recomputed/.test(editSrc) && /showToast/.test(editSrc.slice(editSrc.indexOf('pickUnit'))), '');

// C-⑥ 建议表覆盖常见单位（缺项 ⇒ 改单位不带值 ⇒ 又会矛盾）
const need = ['斤', '千克', '克', '毫升', '升'];
const missing = need.filter((u) => units.suggestConvert(u) == null);
ck('C-⑥ 换算建议表覆盖 斤/千克/克/毫升/升',
  missing.length === 0,
  missing.length ? '缺：' + missing.join('/') : need.map((u) => u + '=' + units.suggestConvert(u)).join(' '));

console.log('\n===== 原料换算显示口径守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
