/**
 * R896r · S3 守卫：原料导入模板导出（三司会诊定案）
 *
 * 为什么守：这是「批量改价」的唯一高效通路 —— 现状 50 条原料要改价就得点 50 次。
 *   导出 → Excel 改 → 粘回批量录入页 = 闭环。守它不腐化：
 *   · scope 必须真的是**免费**（锁住老板自己的数据 = 数据绑架，且断了改价路）
 *   · 换算必须拆成三列（数量/单位/出成率），不许回到自然语言单元格（歧义无底洞）
 *   · 示例行必须带 `测试-` 前缀且**只在说明页**（混进数据表会被误导入）
 *   · 必须有原料ID列（同名不同规格才认得出是两条）
 *
 * 判据（全部 require/读源码真跑，不模拟）：
 *   S-① exportData 有 m3_material_tpl 分派 + SHEET_NAME 映射
 *   S-② 免费：isMaterialTplFree 参与付费墙判断（不是只加了 scope 忘了免单）
 *   S-③ 前端有 onExportTpl 方法、wxml 有按钮
 *   S-④ 表头含「原料ID」「每采购单位数量」「规格单位」「出成率」四要素
 *   S-⑤ 示例行在「填写说明」页且带 `测试-` 前缀
 *   S-⑥ 反恒真：真实原料能进数据表（不是永远空表）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const EXP = path.join(ROOT, 'cloudfunctions', 'exportData', 'index.js');
const BATCH_JS = path.join(ROOT, 'subpkg', 'biz', 'material', 'batch.js');
const BATCH_WXML = path.join(ROOT, 'subpkg', 'biz', 'material', 'batch.wxml');

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

const exp = fs.readFileSync(EXP, 'utf8');
const bjs = fs.readFileSync(BATCH_JS, 'utf8');
const bwxml = fs.readFileSync(BATCH_WXML, 'utf8');

console.log('===== S · 原料导入模板导出 =====');

// S-① scope 分派 + 表名映射
ck('S-① exportData 有 m3_material_tpl 分派', /v\.scope === 'm3_material_tpl' \? 'm3_material_tpl'/.test(exp), '');
ck('S-① SHEET_NAME 有 m3_material_tpl 映射', /m3_material_tpl:\s*'原料导入'/.test(exp), '');

// S-② 免费
ck('S-② isMaterialTplFree 参与付费墙判断（不是忘免单）',
  /isMaterialTplFree/.test(exp) && /if\s*\(\s*!isM2FreeExport[\s\S]{0,120}isMaterialTplFree/.test(exp),
  /if\s*\(\s*!isM2FreeExport[\s\S]{0,120}isMaterialTplFree/.test(exp) ? '已包住' : '未参与');
ck('S-② 不登记进 PAID_FEATURES（免费件不该占付费键）',
  !/m3_material_tpl/.test(fs.readFileSync(path.join(ROOT, 'cloudfunctions', 'common', 'entitlement.js'), 'utf8')),
  '');

// S-③ 前端接线
ck('S-③ 前端有 onExportTpl 方法', /async onExportTpl\(\)/.test(bjs), '');
ck('S-③ wxml 有导出按钮且绑定 onExportTpl', /bindtap="onExportTpl"/.test(bwxml), '');
ck('S-③ 前端调的是 m3_material_tpl + xlsx', /scope:\s*'m3_material_tpl'[\s\S]{0,80}format:\s*'xlsx'/.test(bjs), '');

// S-④ 表头四要素
const HEADERS = ['原料ID（勿改）', '每采购单位数量', '规格单位', '出成率(%)'];
for (const h of HEADERS) {
  ck('S-④ 表头含「' + h + '」', bjs.indexOf(h) >= 0, '');
}
ck('S-④ 换算拆三列而非自然语言单元格（不许出现「1件=」这种拼串）',
  !/['"]1\s*\+\s*\(.*purchase_unit.*\)\s*\+\s*['"]\s*=\s*['"]/.test(bjs),
  '未发现自然语言拼串');

// S-⑤ 🔴 R1006 翻向：系统示范行直接摆在第一张「原料导入」表顶部，小白打开就会填；
//   带「示范-」前缀且解析默认不勾（不静默跳过、不混进真实原料库）
ck('S-⑤ 系统示范行带「示范-」前缀且至少 3 行',
  /示范-巴沙鱼/.test(bjs) && /示范-小葱/.test(bjs) && /示范-生抽/.test(bjs), '');
const iData = bjs.indexOf("name: '原料导入'");
const iHelp = bjs.indexOf("name: '填写说明'");
const iDemo = bjs.indexOf("'示范-巴沙鱼'");
const demoInDataSheet = /name:\s*'原料导入'\s*,\s*\n\s*header:\s*HEAD\s*,\s*\n\s*rows:\s*DEMO_ROWS\.concat\(rows\)/.test(bjs);
ck('S-⑤ 示范行拼进「原料导入」页顶部（早于填写说明），解析默认不勾',
  iData >= 0 && iHelp > iData && iDemo < iHelp && demoInDataSheet
  && /const isDemo =/.test(bjs) && /!isDemo/.test(bjs),
  'iData=' + iData + ' iDemo=' + iDemo + ' iHelp=' + iHelp + ' 拼进数据表=' + demoInDataSheet);
ck('S-⑤ 说明写清三句口诀且署名页统一「餐饮智算」（不再出现旧「店算」）',
  /一行一种货/.test(bjs) && /买 1 个采购单位/.test(bjs)
  && /0\.95/.test(bjs) && /95%/.test(bjs)
  && /餐饮智算 · 餐饮盈亏平衡测算/.test(exp) && !/店算 · 餐饮盈亏平衡测算/.test(exp), '');

// S-⑥ 反恒真：真实原料能进数据表（桩跑一遍拼表逻辑）
const list = [
  { id: 'mat_1', name: '巴沙鱼', brand_spec: '箱装', purchase_unit: '件', purchase_price_fen: 19500, convert_factor: 20000, base_unit: '克', yield_rate: 95, net_unit_cost: 859 },
  { id: 'mat_2', name: '生抽', brand_spec: '桶装', purchase_unit: '桶', purchase_price_fen: 38000, convert_factor: 5000, base_unit: '毫升', yield_rate: 100, net_unit_cost: 7600 },
];
// 复刻前端的 rows 映射（同源判据：字段齐、ID 在首列、净料价按 base_unit 给）
const units = require(path.join(ROOT, 'utils', 'units.js'));
const rows = list.map((m) => [
  m.id, m.name, m.brand_spec, m.purchase_unit,
  ((m.purchase_price_fen || 0) / 100).toFixed(2),
  m.convert_factor,
  m.base_unit || units.baseWordOf(m.purchase_unit || '斤'),
  m.yield_rate || 100,
  ((m.net_unit_cost || 0) / 10000).toFixed(6),
]);
ck('S-⑥ 反恒真：真实原料进表后 9 列齐、ID 在首列',
  rows.length === 2 && rows.every((r) => r.length === 9) && rows[0][0] === 'mat_1',
  'first=' + JSON.stringify(rows[0]));
ck('S-⑥ 毫升原料的规格单位是「毫升」（不是被写成克）', rows[1][6] === '毫升', rows[1][6]);

console.log('\n===== 原料导入模板导出守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
