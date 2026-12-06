/**
 * R896q · S2 守卫：缺换算的原料不许进成本卡（三司会诊定案的精确分支）
 *
 * 为什么必须守（实测后果）：
 *   convert_factor<=0 时净料成本按 1 算 ⇒ 原料档案 net=0 时，菜品该项成本 **0 分**
 *   ⇒ 不是虚高，是**虚低** ⇒ 毛利虚高，且零报错。财务系统不能有这种静默错。
 *
 * 判据（两家审过的精确分支，不用 `!== 2` 那种会放过未来新类型的写法）：
 *   ① 原料行(input_type=1) cf<=0/null/NaN ⇒ 拒收（MATERIAL_CONVERT_MISSING）
 *   ② 原料行 cf>0 ⇒ 放行
 *   ③ 手工行(input_type=2) ⇒ 放行（无档案；正常路径已被 index.js 过滤）
 *   ④ 虚拟原料(is_virtual) ⇒ 放行（成本来自子卡汇总，不是采购原料）
 *   ⑤ **原子性**：混合行里只要一行非法 ⇒ 整卡拒收，不产生半成品
 *   ⑥ 反恒真：正常原料必须**能存进去**（防"什么都拒"也算通过）
 *   ⑦ 错误码/文案：必须可判且说人话（老板要知道去补什么）
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { buildSnapshotLines } = require(path.join(ROOT, 'cloudfunctions', 'saveCostCard', 'service.js'));

let pass = 0, failN = 0;
const fails = [];
function ck(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push(name + ' —— ' + (detail || '')); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
/** 捕获调用，返回 {ok, lines} 或 {errCode, errMsg} */
function run(lines, mats) {
  const M = new Map(mats.map((m) => [m.id, m]));
  try { return { ok: true, res: buildSnapshotLines(lines, M) }; }
  catch (e) { return { ok: false, errCode: e.code, errMsg: e.message || String(e) }; }
}

const GOOD = { id: 'g', name: '巴沙鱼', convert_factor: 20000, yield_rate: 95, purchase_price_fen: 19500, net_unit_cost: 859, is_virtual: false };
const ZERO = { id: 'z', name: '缺换算原料', convert_factor: 0, yield_rate: 95, purchase_price_fen: 19500, net_unit_cost: 0, is_virtual: false };
const NUL = { id: 'n', name: 'null换算', convert_factor: null, yield_rate: 100, purchase_price_fen: 1000, net_unit_cost: 1000, is_virtual: false };
const NEG = { id: 'm', name: '负换算', convert_factor: -5, yield_rate: 100, purchase_price_fen: 1000, net_unit_cost: 1000, is_virtual: false };
const VIRT = { id: 'v', name: '套餐子卡', convert_factor: 0, yield_rate: 100, purchase_price_fen: 0, net_unit_cost: 5000, is_virtual: true };
const ALL = [GOOD, ZERO, NUL, NEG, VIRT];

console.log('===== Q · 缺换算原料不许进成本卡 =====');

// Q-①/② 原料行：cf<=0 拒 / cf>0 放
const r1 = run([{ material_id: 'g', quantity: 300 }], ALL);
ck('Q-① 正常原料（cf=20000）放行且快照正确', r1.ok && r1.res.lines.length === 1 && r1.res.lines[0].net_unit_cost === 859, r1.ok ? 'net=' + r1.res.lines[0].net_unit_cost : r1.errCode);
const r2 = run([{ material_id: 'z', quantity: 300 }], ALL);
ck('Q-② cf=0 ⇒ 拒收 MATERIAL_CONVERT_MISSING', !r2.ok && r2.errCode === 'MATERIAL_CONVERT_MISSING', r2.errCode || '未拒');
const r3 = run([{ material_id: 'n', quantity: 1 }], ALL);
ck('Q-③ cf=null ⇒ 拒收', !r3.ok && r3.errCode === 'MATERIAL_CONVERT_MISSING', r3.errCode || '未拒');
const r4 = run([{ material_id: 'm', quantity: 1 }], ALL);
ck('Q-④ cf=-5 ⇒ 拒收', !r4.ok && r4.errCode === 'MATERIAL_CONVERT_MISSING', r4.errCode || '未拒');

// Q-⑤ 虚拟原料放行（不查 cf）
const r5 = run([{ material_id: 'v', quantity: 1 }], ALL);
ck('Q-⑤ 虚拟原料（is_virtual，cf=0）⇒ 放行且计入 childVirtualIds', r5.ok && r5.res.childVirtualIds.includes('v'), r5.ok ? 'child=' + r5.res.childVirtualIds.join(',') : r5.errCode);

// Q-⑥ 手工行放行（防御：即便被直接传进来）
const r6 = run([{ input_type: 2, quantity: 1 }], ALL);
ck('Q-⑥ 手工行（input_type=2）⇒ 放行不拒', r6.ok, r6.ok ? 'lines=' + r6.res.lines.length : r6.errCode);

// Q-⑦ 原子性：混合行一行坏 ⇒ 整卡拒收
const r7 = run([{ material_id: 'g', quantity: 300 }, { material_id: 'z', quantity: 1 }], ALL);
ck('Q-⑦ 混合行（1 好 + 1 缺换算）⇒ 整卡拒收（原子性）', !r7.ok && r7.errCode === 'MATERIAL_CONVERT_MISSING', r7.errCode || '未拒');

// Q-⑧ 反恒真：全好行必须能过（防"什么都拒"也判绿）
const r8 = run([{ material_id: 'g', quantity: 100 }, { material_id: 'v', quantity: 2 }], ALL);
ck('Q-⑧ 反恒真：全合法行必须放行（防"一律拒收"也判绿）', r8.ok && r8.res.lines.length === 2, r8.ok ? 'lines=' + r8.res.lines.length : r8.errCode);

// Q-⑨ 文案说人话：要告诉老板去补什么
ck('Q-⑨ 错误文案含「换算」且指出要补原料档案', !r2.ok && /换算/.test(r2.errMsg) && /原料档案/.test(r2.errMsg), (r2.errMsg || '').slice(0, 80));

// Q-⑩ 不能用 `!== 2` 的宽松写法（防未来新类型被静默放过）—— 源码级判据
const fs = require('fs');
const src = fs.readFileSync(path.join(ROOT, 'cloudfunctions', 'saveCostCard', 'service.js'), 'utf8');
ck('Q-⑩ 源码用显式 `=== 2` 分支（不是 `!== 2`）', /Number\(ln\.input_type \|\| 1\) === 2/.test(src), 'found=' + /Number\(ln\.input_type \|\| 1\) === 2/.test(src));

console.log('\n===== 缺换算拦截守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
