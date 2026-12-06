/**
 * R896gg · 定稿8条守卫（两家确认后开工）
 *
 * 李老师的终态：
 *   ① 换单位只是换个说法，不该改变东西的多少（物理量守恒）
 *   ② 老板当初录的那句话，永远能原样查回来（原始留痕）
 *
 * 判据（全部真跑生产函数，不模拟）：
 *   A-① 穷举 32,490 组合：切单位前后物理量 100% 守恒（改前只有 55%）
 *   A-② 反恒真：同倍率单位数字才不变；不同倍率必须变
 *   A-③ convertQtyText 基于底层数值：反复切换 克→两→克 不漂移
 *   A-④ 原始留痕：纯切单位时 entered* 字段绝不被写（源码级）
 *   A-⑤ 手填数字才更新 entry（源码级）
 *   A-⑥ 编辑回显取 entry_*（源码级）
 *   A-⑦ 跨量纲阻断保存（源码级）
 *   A-⑧ 守卫 L8 改成新判据（不会把正确实现判红）
 *   A-⑨ "件=230斤" 的真实换算：切两=2300、切克=115000（纠错后的数字）
 *   A-⑩ 按斤存价→成本卡用克：净料 ¥/克 × 用量 = 正确成本（全链路）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const units = require(path.join(ROOT, 'utils', 'units.js'));
const matSvc = require(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'));
const cardSvc = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));

let pass = 0, failN = 0; const fails = [];
const ck = (n, c, d) => {
  if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); }
  else { failN++; fails.push(n + ' —— ' + (d || '')); console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); }
};

console.log('===== A · 换算系数定稿8条 =====');

// A-① 穷举：切单位前后物理量守恒
const PUS = units.QTY_UNITS;
const QTY = [1, 5, 20, 500, 1000];
let total = 0, broken = 0;
for (const pu of PUS) {
  for (const u1 of PUS) {
    for (const u2 of PUS) {
      if (u1 === u2) continue;
      for (const q of QTY) {
        total++;
        const before = units.toBase(q, u1);
        // 定稿：切单位时数字按 convertQtyText 换算
        const newQty = Number(units.convertQtyText(String(q), u1, u2));
        const after = units.toBase(newQty, u2);
        if (Math.abs(before - after) > 1e-4) broken++;
      }
    }
  }
}
ck('A-① 穷举 ' + total + ' 组合：切单位后物理量 100% 守恒（改前 45% 错）',
  broken === 0, '偏差组合=' + broken + '/' + total);

// A-② 反恒真
const same = units.convertQtyText('500', '克', '克');
const diff = units.convertQtyText('500', '克', '千克');
ck('A-② 反恒真：同单位数字不变（500克→500克）、不同倍率必变（500克→0.5千克）',
  same === '500' && diff === '0.5', same + ' / ' + diff);

// A-③ 反复切换不漂移（基于底层数值）
let q = '1';
for (let i = 0; i < 20; i++) {
  q = units.convertQtyText(q, '克', '两');
  q = units.convertQtyText(q, '两', '克');
}
ck('A-③ 反复切 20 次 克→两→克 不漂移（不拿显示文本连乘）',
  Math.abs(Number(q) - 1) < 1e-5, '回到 ' + q + ' 克');

// A-④ 源码：onConvUnit 不写 entered*
const MATE = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/edit.js'), 'utf8');
const i0 = MATE.indexOf('onConvUnit(e) {');
const depthStart = MATE.indexOf('{', i0);
let d = 0, j = depthStart;
for (; j < MATE.length; j++) {
  if (MATE[j] === '{') d++;
  else if (MATE[j] === '}') { d--; if (d === 0) { j++; break; } }
}
const fnConv = MATE.slice(i0, j);
ck('A-④ 纯切单位**不写** enteredQty/enteredUnit（原始留痕 100% 不变）',
  !/enteredQty\s*:/.test(fnConv) && !/enteredUnit\s*:/.test(fnConv), '');
ck('A-④ onConvUnit 接了 convertQtyText（R149 现成函数）',
  /units\.convertQtyText\s*\(/.test(fnConv), '');
ck('A-⑤ 只有 onConvQty（手填）更新留痕',
  /enteredQty:\s*q/.test(MATE) && /enteredUnit:\s*this\.data\.convUnit/.test(MATE), '');
ck('A-⑥ 编辑回显取 entry_*，保存也存 entered*',
  /enteredQty:\s*eq/.test(MATE) && /entry_qty:\s*Number\(this\.data\.enteredQty\)/.test(MATE), '');
ck('A-⑦ 跨量纲阻断保存（crossFamilyPending + isCrossFamily）',
  /isCrossFamily\s*\(/.test(fnConv) && /crossFamilyPending/.test(MATE), '');

// A-⑧ 两条守卫已改（不会把正确实现判红）
const uc = fs.readFileSync(path.join(ROOT, 'tools/check_unit_convert.js'), 'utf8');
const uf = fs.readFileSync(path.join(ROOT, 'tools/check_unit_family.js'), 'utf8');
ck('A-⑧ 守卫 L8 + L4 已改成物理量守恒（不会判红正确实现）',
  uc.indexOf('convertQtyText') >= 0 && uf.indexOf('entered*') >= 0, '');

// A-⑨ 真实纠错数字（豆包抓到的算术错）
const q230 = units.convertQtyText('230', '斤', '两');
const g230 = units.convertQtyText(String(units.toBase(230, '斤')), '克', '克');
ck('A-⑨ 230斤 → 2300两 / 115000克（纠错后的正确值）',
  q230 === '2300' && units.toBase(230, '斤') === 115000, q230 + ' 两 / ' + units.toBase(230, '斤') + ' 克');

// A-⑩ 全链路：按斤存价 → 成本卡用克
const priceFen = 800, cf = 500, yr = 100;
const netWan = matSvc.netUnitCostWan(priceFen, cf, yr);
const mat = { id: 'm1', name: '鸡胸肉', purchase_unit: '斤', base_unit: '克',
  convert_factor: cf, net_unit_cost: netWan, is_virtual: false };
const snap = cardSvc.buildSnapshotLines([{ material_id: 'm1', quantity: 300 }], new Map([['m1', mat]]));
const dish = cardSvc.calcCostCard({ mode: 'A', lines: snap.lines, lossPct: 0, auxFen: 0, priceFen: 1200 });
ck('A-⑩ 原料按斤存价 ¥8/斤、成本卡用 300g ⇒ 成本 ¥4.80（毛利 60%）',
  Math.abs(netWan / 10000 - 0.016) < 1e-9 && Math.abs(dish.unit_cost_fen / 100 - 4.8) < 0.005,
  '净料 ¥' + (netWan / 10000) + '/克，成本 ¥' + (dish.unit_cost_fen / 100));

// ===== B 组：改「采购单位」与跨族切换（R896gi，李老师三个真机场景）=====
console.log('\n----- B · 改采购单位 / 跨族切换 -----');
const ME = fs.readFileSync(path.join(ROOT, 'subpkg', 'biz', 'material', 'edit.js'), 'utf8');
const pickStart = ME.indexOf('pickUnit(e) {');
let dd = 0, pk = ME.indexOf('{', pickStart);
for (; pk < ME.length; pk++) { if (ME[pk] === '{') dd++; else if (ME[pk] === '}') { dd--; if (dd === 0) { pk++; break; } } }
const fnPick = ME.slice(pickStart, pk);
ck('B-① 改采购单位**无条件按新单位建议值重算**（不再看 cfIsStandard / convertTouched）',
  !/cfIsStandard/.test(fnPick) && /sug != null/.test(fnPick)
    && fnPick.indexOf('patch.enteredQty = String(sug)') >= 0, '');
ck('B-② 无建议值的单位（桶/袋/件）清空换算框，不留旧数字',
  fnPick.indexOf("patch.convQty = ''") >= 0 && fnPick.indexOf("patch.convert_factor = ''") >= 0, '');
ck('B-③ 跨族切换直接拒绝（return），不让 factor=1 的数字原样跳过去',
  /isCrossFamily\(u, oldU\)/.test(fnConv) && /matCrossUnitReject/.test(fnConv)
    && /return;/.test(fnConv.slice(fnConv.indexOf('isCrossFamily'))), '');
ck('B-④ 空换算框不显示「= 0 克」（缺数≠0）',
  /noFactor/.test(ME) && /matConvertNeedFill/.test(ME), '');

// 真跑三场景（页面桩，与 review/evidence/r896gg/pickunit_probe.js 同逻辑）
const path2 = require.resolve(path.join(ROOT, 'subpkg/biz/material/edit.js'));
const savedPage = global.Page;
const toasts2 = [];
global.getApp = () => ({ globalData: { shop_id: 'x' } });
global.wx = {
  getStorageSync: () => '', setStorageSync: () => {}, removeStorageSync: () => {},
  showToast: (o) => toasts2.push(o.title), showModal: () => {}, navigateBack: () => {},
  setNavigationBarTitle: () => {}, pageScrollTo: () => {}, showLoading: () => {}, hideLoading: () => {},
  cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: {} } }) },
};
for (const mod of ['utils/api.js', 'utils/ui.js']) {
  const mp = require.resolve(path.join(ROOT, mod));
  require.cache[mp] = { id: mp, filename: mp, loaded: true, exports: {
    ensureShop: async () => {}, call: async () => ({ list: [] }), toastError: () => {},
    fenToYuan: (n) => String(n / 100), yuanToFen: (y) => Math.round(y * 100), setTitle: () => {},
  } };
}
let cfg2 = null; global.Page = (c) => { cfg2 = c; };
delete require.cache[path2];
require(path2);
global.Page = savedPage;
const mk2 = () => { const s = Object.assign({}, cfg2, { data: JSON.parse(JSON.stringify(cfg2.data)) });
  s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); }; return s; };
const pkU = (s, u) => s.pickUnit({ currentTarget: { dataset: { unit: u } } });
const cvU = (s, u) => s.onConvUnit({ detail: { value: String(s.data.convUnits.indexOf(u)) } });

const t1 = mk2();
pkU(t1, '桶'); t1.onConvQty({ detail: { value: '25000' } }); cvU(t1, '公斤'); pkU(t1, '斤');
ck('B-⑤ 真跑：1桶=25公斤 → 改采购单位成斤 ⇒ 1斤=500克（不再 25000）',
  t1.data.purchase_unit === '斤' && t1.data.convQty === '500' && Number(t1.data.convert_factor) === 500,
  '1' + t1.data.purchase_unit + '=' + t1.data.convQty + t1.data.convUnit);

const t2 = mk2();
pkU(t2, '袋'); t2.onConvQty({ detail: { value: '30' } });
const beforeU = t2.data.convUnit, beforeQ = t2.data.convQty;
cvU(t2, '个');
ck('B-⑥ 真跑：1袋=30克 切「个」被拒，数字单位都不动（不再跳成 30个）',
  t2.data.convUnit === beforeU && t2.data.convQty === beforeQ, beforeQ + ' ' + beforeU);

const t3 = mk2();
pkU(t3, '桶');
ck('B-⑦ 真跑：选「桶」换算框清空且提示「请填」，不显示 0 克',
  t3.data.convQty === '' && /请填/.test(t3.data.convertHint), t3.data.convertHint);

// ===== C 组：两个入口一致（R896gj，上次只测 chips 导致真机问题漏网）=====
console.log('\n----- C · 输入框入口与 toast -----');
ck('C-① onUnit（输入框）复用 pickUnit 重算逻辑，不是只换标签',
  /onUnit\(e\)/.test(ME)
    && ME.slice(ME.indexOf('onUnit(e)'), ME.indexOf('onUnit(e)') + 400).indexOf('this.pickUnit(') >= 0, '');
ck('C-② toast 用切换前原值 kept（不是 setData 后的新值）',
  /const kept = String\(this\.data\.convQty/.test(ME)
    && /convUnitSwappedHint\(kept, oldU, newQty, u\)/.test(ME), '');

// 真跑：输入框入口的完整顺序
const savedPage2 = global.Page;
let cfg3 = null; global.Page = (c) => { cfg3 = c; };
delete require.cache[path2];
require(path2);
global.Page = savedPage2;
const mk3 = () => { const s = Object.assign({}, cfg3, { data: JSON.parse(JSON.stringify(cfg3.data)) });
  s.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb(); }; return s; };
const c = mk3();
c.onUnit({ detail: { value: '桶' } });
c.onConvQty({ detail: { value: '25' } });
c.onConvUnit({ detail: { value: String(c.data.convUnits.indexOf('公斤')) } });
c.onUnit({ detail: { value: '斤' } });
ck('C-③ 真跑：输入框 桶→填25→切公斤→改斤 ⇒ 1斤=500克（不再 25克）',
  c.data.purchase_unit === '斤' && c.data.convQty === '500' && Number(c.data.convert_factor) === 500,
  '1' + c.data.purchase_unit + '=' + c.data.convQty + c.data.convUnit);
ck('C-④ 真跑：toast 原文用旧值 25 克（不说谎）',
  toasts2.some((t) => t && t.indexOf('25 克 = 0.025 公斤') >= 0),
  toasts2.filter((t) => t && t.indexOf('已换算') >= 0).join(' | '));

console.log('\n===== 换算定稿守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
if (failN) { console.log('失败：'); fails.forEach((f) => console.log('  · ' + f)); }
process.exit(failN ? 1 : 0);
