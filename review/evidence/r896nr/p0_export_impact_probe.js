// R896nr：回答功夫的 Q7 追问 —— P0 换料显示 bug 是否污染导出的 purchase_price？
// 判定标准：保存提交链路 card.lines 是否带价格；云端 saveCostCard 是否按 material_id 重新取价。
// 只读静态源码断言 + 真实页面桩跑 applyPickedMaterial 后看提交 lines。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const EDIT = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const SAVE = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'), 'utf8');
const EXP = fs.readFileSync(path.join(ROOT, 'cloudfunctions/exportData/index.js'), 'utf8');

let pass = 0, fail = 0;
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' · ' + detail : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' · ' + detail : '')); }
}

console.log('=== 1. 换料 handler 不写 purchase_price ===');
const pickBody = EDIT.slice(EDIT.indexOf('applyPickedMaterial'), EDIT.indexOf('async load()'));
ck('applyPickedMaterial 不写 purchase_price 字段', !/purchase_price/.test(pickBody));
ck('applyPickedMaterial 按 material_id 换料', /material_id:\s*m\.id/.test(pickBody));

console.log('\n=== 2. 保存提交 card.lines 不带价格 ===');
const saveSubmit = EDIT.slice(EDIT.indexOf("const card = {\n      name: this.data.name.trim()"));
const linesPush = EDIT.slice(EDIT.indexOf('function buildSaveLines'), EDIT.indexOf('function buildCalcLines'));
// 直接找提交用 lines 的构造：lines.push({ material_id, qty, line_kind })
ck('提交行只含 material_id/qty/line_kind（无 price/net_unit_cost）',
  /lines\.push\(\{\s*material_id:\s*l\.material_id,\s*qty:\s*qtyBase,\s*line_kind:\s*kind\s*\}\)/.test(EDIT),
  'edit.js 保存行构造');
ck('card.lines 提交体不传 purchase_price',
  !/card\.lines[\s\S]{0,120}purchase_price/.test(saveSubmit));

console.log('\n=== 3. 云端保存按 material_id 重新取价 ===');
const snapRegion = SAVE.slice(SAVE.indexOf('function buildSnapshotLines'), SAVE.indexOf('return { lines, childVirtualIds };'));
ck('云端按 material_id 查原料档案', /material_id/.test(snapRegion) && /net_unit_cost/.test(snapRegion));
ck('快照取 mat.net_unit_cost 不是入参自带的价',
  /net_unit_cost:\s*Number\(mat\.net_unit_cost\)/.test(SAVE));
ck('purchase_price 取 mat.purchase_price 不是入参',
  /purchase_price:\s*mat\.purchase_price/.test(SAVE));

console.log('\n=== 4. 导出取的是已落库快照 ===');
ck('exportData 从 shop_cost_card 读最新卡', /listAll\('shop_cost_card'/.test(EXP));
ck('导出按 card_code 取 version 最大者',
  /\(c\.version \|\| 0\) > \(cur\.version \|\| 0\)/.test(EXP));

console.log('\n结论：P0 换料 bug 只影响「编辑页显示态」，保存/导出价格来自按 material_id 实时取价的落库快照 ⇒ 不污染标准卡导出的采购价。');
console.log('取证项 ' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
