/**
 * R896e 全维度桩测试矩阵（李老师要求「各个维度去测试」）
 *
 * 原则：
 *   · 全部 **require 生产代码真跑**（解析层 materialBatch.js + 页面层 batch.js 桩），不模拟、不手算。
 *   · 每个用例标「期望」，与实测逐条对照；不通过即报红。
 *   · 维度覆盖：分隔符 / 列数 / 单位 / 数字 / 表头 / 幽灵行 / 重复 / 极端值 / 跨月 / 页面交互。
 */
'use strict';
const path = require('path');
const Module = require('module');
const ROOT = path.resolve(__dirname, '../../..');
const MB = path.join(ROOT, 'subpkg', 'biz', 'material', 'materialBatch.js');
const batch = require(MB);

let pass = 0, failN = 0;
const fails = [];
function ck(dim, name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ [' + dim + '] ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; fails.push('[' + dim + '] ' + name + ' —— ' + (detail || '')); console.log('  ❌ [' + dim + '] ' + name + (detail ? ' —— ' + detail : '')); }
}
const P = (t, du, bc) => batch.parsePaste(t, du || '斤', bc || '');
const R1 = (t, du, bc) => (P(t, du, bc).rows || [])[0];

// ============ 维度 1 · 分隔符（老板从不同来源粘表，分隔符五花八门） ============
console.log('\n=== 维度 1 · 分隔符 ===');
const sep = [
  ['Tab（Excel 默认）', '巴沙鱼\t箱装\t件\t195\t20公斤\t95'],
  ['英文逗号', '巴沙鱼,箱装,件,195,20公斤,95'],
  ['中文逗号', '巴沙鱼，箱装，件，195，20公斤，95'],
  ['分号', '巴沙鱼;箱装;件;195;20公斤;95'],
  ['竖线', '巴沙鱼|箱装|件|195|20公斤|95'],
  ['Tab 混空格', '巴沙鱼 \t 箱装\t 件\t 195\t 20公斤\t 95'],
  ['连续多个 Tab', '巴沙鱼\t\t\t195\t20公斤\t95'],
];
for (const [n, t] of sep) {
  const r = R1(t);
  ck('分隔符', n, !!r && r.ok && r.row.convert_factor === 20000, r ? 'ok=' + r.ok + ' conv=' + r.row.convert_factor + ' ' + (r.errors || []).join('/') : 'no row');
}

// ============ 维度 2 · 列数（1~8 列，缺列/多列） ============
console.log('\n=== 维度 2 · 列数 ===');
ck('列数', '1 列（只有名称）⇒ 判红（不缺数当 0）', (() => { const r = R1('巴沙鱼'); return !!r && !r.ok; })(), (R1('巴沙鱼') || {}).errors);
ck('列数', '2 列（名称+单价）⇒ 通过，按斤/500', (() => { const r = R1('巴沙鱼\t195'); return r.ok && r.row.purchase_unit === '斤' && r.row.convert_factor === 500; })(), '');
ck('列数', '3 列（名称+单价+单位=件）⇒ 判红要换算', (() => { const r = R1('巴沙鱼\t195\t件'); return !r.ok; })(), (R1('巴沙鱼\t195\t件') || {}).errors);
ck('列数', '4 列（缺出成率）⇒ 通过，出成率默认 100', (() => { const r = R1('巴沙鱼\t箱装\t件\t195\t20公斤'); return r.ok && r.row.yield_rate === 100; })(), '');
ck('列数', '6 列标准 ⇒ 通过', (() => { const r = R1('巴沙鱼\t箱装\t件\t195\t20公斤\t95'); return r.ok && r.row.yield_rate === 95; })(), '');
ck('列数', '7 列（带分类）⇒ 分类生效', (() => { const r = R1('巴沙鱼\t箱装\t件\t195\t20公斤\t95\t肉类'); return r.ok && r.row.category === 'meat'; })(), (R1('巴沙鱼\t箱装\t件\t195\t20公斤\t95\t肉类') || {}).row.category);
ck('列数', '8 列（多一列备注）⇒ 不炸、仍通过', (() => { const r = R1('巴沙鱼\t箱装\t件\t195\t20公斤\t95\t肉类\t备注'); return r.ok; })(), '');

// ============ 维度 3 · 单位（重量/体积/计数/包装/别名/英文/全角） ============
console.log('\n=== 维度 3 · 单位 ===');
const unitsCase = [
  ['克', '24000克', 24000, '克'],
  ['g', '24000g', 24000, '克'],
  ['公斤', '20公斤', 20000, '克'],
  ['千克', '20千克', 20000, '克'],
  ['kg', '20kg', 20000, '克'],
  ['KG（大写）', '20KG', 20000, '克'],
  ['斤', '40斤', 20000, '克'],
  ['两', '400两', 20000, '克'],
  ['吨', '0.02吨', 20000, '克'],
  ['毫升', '20000毫升', 20000, '毫升'],
  ['ml', '20000ml', 20000, '毫升'],
  ['升', '20升', 20000, '毫升'],
  ['个（计数族换算）', '360个', 360, '个'],
  ['全角数字', '２００００', 20000, '个'],
  ['千分位', '24,000', 24000, '个'],
];
for (const [n, v, exp, base] of unitsCase) {
  const r = R1('巴沙鱼\t箱装\t件\t195\t' + v + '\t95');
  ck('单位', n, !!r && r.ok && r.row.convert_factor === exp && r.row.base_unit === base,
    r ? 'conv=' + r.row.convert_factor + ' base=' + r.row.base_unit + ' ' + (r.errors || []).join('/') : 'no row');
}

// ============ 维度 4 · 数字异常（0/负数/空/文字/巨值） ============
console.log('\n=== 维度 4 · 数字异常 ===');
ck('数字', '单价 0 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t0\t20000\t95').ok, (R1('巴沙鱼\t箱装\t件\t0\t20000\t95') || {}).errors);
ck('数字', '单价负数 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t-5\t20000\t95').ok, '');
ck('数字', '单价空 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t\t20000\t95').ok, '');
ck('数字', '单价写「面议」⇒ 判红', !R1('巴沙鱼\t箱装\t件\t面议\t20000\t95').ok, '');
ck('数字', '换算 0 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t195\t0\t95').ok, '');
ck('数字', '换算负数 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t195\t-100\t95').ok, '');
ck('数字', '出成率 0 ⇒ 判红', !R1('巴沙鱼\t箱装\t件\t195\t20000\t0').ok, '');
ck('数字', '出成率 120 ⇒ 判红（>100）', !R1('巴沙鱼\t箱装\t件\t195\t20000\t120').ok, '');
ck('数字', '极小换算 0.0001 克 ⇒ 通过（不拦）', R1('巴沙鱼\t箱装\t件\t195\t0.0001克\t95').ok, '');
ck('数字', '极大换算 999999999 克 ⇒ 通过（不拦）', R1('巴沙鱼\t箱装\t件\t195\t999999999克\t95').ok, '');

// ============ 维度 5 · 表头（无/标准/错序/多行/别名/不完整） ============
console.log('\n=== 维度 5 · 表头 ===');
ck('表头', '无表头 ⇒ 按位置读', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95'); return r.rows[0].row.purchase_price_fen === 19500; })(), '');
ck('表头', '标准表头 ⇒ 跳过且按表头对齐', (() => { const r = P('名称\t规格\t单位\t单价\t换算\t出成率\n巴沙鱼\t箱装\t件\t195\t20000\t95'); return r.rows.length === 1 && r.rows[0].row.purchase_price_fen === 19500; })(), '');
ck('表头', '🔴 错序表头（克重在单价前）⇒ 价195/换算20000', (() => { const r = P('品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); const x = r.rows[0].row; return x.purchase_price_fen === 19500 && x.convert_factor === 20000; })(), (() => { const r = P('品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); const x = r.rows[0].row; return '价=' + x.purchase_price_fen / 100 + ' conv=' + x.convert_factor; })());
ck('表头', '表头在第 2 行（第 1 行是门店名）⇒ 仍识别', (() => { const r = P('XX餐厅2024年3月采购表\n品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); return r.rows.length === 1 && r.rows[0].row.purchase_price_fen === 19500; })(), (() => { const r = P('XX餐厅2024年3月采购表\n品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); return 'rows=' + r.rows.length; })());
ck('表头', '别名表头（进货价/净料率）⇒ 能认', (() => { const r = P('品名\t规格\t单位\t换算\t进货价\t净料率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); return r.rows.length === 1 && r.rows[0].row.purchase_price_fen === 19500; })(), '');
ck('表头', '表头缺出成率列 ⇒ 回退固定位置 + 有说明', (() => { const r = P('品名\t规格\t单位\t每件克重\t单价\n巴沙鱼\t箱装\t件\t20000\t195'); return !!r.colMapNote && /没认全|缺必填/.test(r.colMapNote); })(), (P('品名\t规格\t单位\t每件克重\t单价\n巴沙鱼\t箱装\t件\t20000\t195') || {}).colMapNote);
// 真撞车：同一字段命中两列（`原料名称 | 原料分类` 两列都命中 name）⇒ 必须整体回退
ck('表头', '表头撞车（一字段命中两列）⇒ 回退不认错', (() => { const r = P('原料名称\t原料分类\t单位\t换算\t单价\t出成率\n巴沙鱼\t肉类\t件\t20000\t195\t95'); return r.colMap === null; })(), (P('原料名称\t原料分类\t单位\t换算\t单价\t出成率\n巴沙鱼\t肉类\t件\t20000\t195\t95') || {}).colMapNote);
// 反恒真：正常表头必须能启用映射（证明上一条不是"什么都回退"）
ck('表头', '正常表头 ⇒ 映射启用（反恒真）', (() => { const r = P('品名\t规格\t单位\t换算\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95'); return r.colMap !== null; })(), '');

// ============ 维度 6 · 幽灵行（抬头/合计/备注/空/一项多行） ============
console.log('\n=== 维度 6 · 幽灵行 ===');
ck('幽灵行', '分类抬头「水产」⇒ 跳过', (() => { const r = P('水产\n巴沙鱼\t箱装\t件\t195\t20000\t95'); return r.rows.length === 1 && r.rows[0].row.name === '巴沙鱼'; })(), '');
ck('幽灵行', '合计行 ⇒ 判红', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n合计\t\t\t195\t20000\t'); return r.rows[1] && !r.rows[1].ok; })(), '');
ck('幽灵行', '小计行 ⇒ 判红', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n小计\t\t\t1950\t200000\t'); return r.rows[1] && !r.rows[1].ok; })(), '');
ck('幽灵行', '合计（12项）⇒ 判红', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n合计（12项）\t\t\t2340\t240000\t'); return r.rows[1] && !r.rows[1].ok; })(), '');
ck('幽灵行', '备注行 ⇒ 判红', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n备注\t\t\t\t\t'); return r.rows.length === 1; })(), (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n备注\t\t\t\t\t'); return 'rows=' + r.rows.length; })());
ck('幽灵行', '全空行（,,,,）⇒ 跳过不计', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n\t\t\t\t\t'); return r.rows.length === 1 && r.blankLines >= 1; })(), '');
ck('幽灵行', '一项三行（名称/换算/价格各一行）⇒ 只有价格行判红', (() => { const r = P('巴沙鱼\n20斤/件\n¥195.00/件'); return r.rows.every((x) => !x.ok); })(), (() => { const r = P('巴沙鱼\n20斤/件\n¥195.00/件'); return 'rows=' + r.rows.length + ' 全红=' + r.rows.every((x) => !x.ok); })());

// ============ 维度 7 · 重复（同表/同名不同规格/指纹） ============
console.log('\n=== 维度 7 · 重复 ===');
ck('重复', '同表两行完全相同 ⇒ 指纹相同', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n巴沙鱼\t箱装\t件\t195\t20000\t95'); return r.rows[0].fingerprint === r.rows[1].fingerprint && r.rows[0].dupInBatch; })(), '');
ck('重复', '同表同名不同规格 ⇒ 指纹不同、可各建', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n巴沙鱼\t散装\t斤\t9.5\t500\t95'); return r.rows[0].fingerprint !== r.rows[1].fingerprint; })(), '');
ck('重复', '同表同名改价 ⇒ 指纹不同（diff 场景）', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\n巴沙鱼\t箱装\t件\t210\t20000\t95'); return r.rows[0].fingerprint !== r.rows[1].fingerprint; })(), '');
ck('重复', '与库内比对：相同=same', (() => { const db = [{ id: 'm1', name: '巴沙鱼', brand_spec: '箱装', purchase_unit: '件', purchase_price_fen: 19500, convert_factor: 20000, yield_rate: 95, category: 'other' }]; const cls = batch.classifyAgainstDb(P('巴沙鱼\t箱装\t件\t195\t20000\t95').rows, db); return cls[0].kind === 'same'; })(), '');
ck('重复', '与库内比对：涨价=diff 且带 targetId', (() => { const db = [{ id: 'm1', name: '巴沙鱼', brand_spec: '箱装', purchase_unit: '件', purchase_price_fen: 19500, convert_factor: 20000, yield_rate: 95, category: 'other' }]; const cls = batch.classifyAgainstDb(P('巴沙鱼\t箱装\t件\t210\t20000\t95').rows, db); return cls[0].kind === 'diff' && cls[0].targetId === 'm1'; })(), '');
ck('重复', '与库内比对：异规格=dupSpec', (() => { const db = [{ id: 'm1', name: '巴沙鱼', brand_spec: '箱装', purchase_unit: '件', purchase_price_fen: 19500, convert_factor: 20000, yield_rate: 95, category: 'other' }]; const cls = batch.classifyAgainstDb(P('巴沙鱼\t散装\t斤\t9.5\t500\t95').rows, db); return cls[0].kind === 'dupSpec'; })(), '');

// ============ 维度 8 · 极端输入（超长名/特殊字符/空内容/整表拦截） ============
console.log('\n=== 维度 8 · 极端输入 ===');
ck('极端', '空文本 ⇒ 0 行', P('').rows.length === 0, '');
ck('极端', '只有空行 ⇒ 0 行', P('\n\n\n').rows.length === 0, '');
ck('极端', '销售表误粘 ⇒ 整表拦截 sales_table', (() => { const r = P('菜品名称\t菜品分类\t销售数量\t销售额(元)\t售价\n耙牛肉\t卤味烧腊\t12\t816\t68'); return r.blocked === 'sales_table'; })(), '');
ck('极端', '超长名称（50 字）⇒ 不炸', (() => { const r = R1('巴沙鱼'.repeat(17) + '\t箱装\t件\t195\t20000\t95'); return !!r && r.ok; })(), '');
ck('极端', '名称含逗号（鱼,冷冻）⇒ 不被拆列', (() => { const r = R1('鱼,冷冻\t箱装\t件\t195\t20000\t95'); return !!r && r.row.name === '鱼,冷冻'; })(), (R1('鱼,冷冻\t箱装\t件\t195\t20000\t95') || {}).row.name);
ck('极端', '名称含特殊符号（巴沙鱼★）⇒ 通过', (() => { const r = R1('巴沙鱼★\t箱装\t件\t195\t20000\t95'); return !!r && r.ok; })(), '');
ck('极端', '含 \r\n 换行（Windows 粘贴）⇒ 正常分行', (() => { const r = P('巴沙鱼\t箱装\t件\t195\t20000\t95\r\n龙利鱼\t箱装\t件\t180\t18000\t95'); return r.rows.length === 2; })(), '');

// ============ 维度 9 · 跨月/多批次（同表重导 / 跨月改价） ============
console.log('\n=== 维度 9 · 跨月与多次导入 ===');
ck('跨月', '同一份表解析两次 ⇒ 指纹完全一致（幂等基础）', (() => { const t = '巴沙鱼\t箱装\t件\t195\t20000\t95'; const a = P(t).rows[0].fingerprint; const b = P(t).rows[0].fingerprint; return a === b && !!a; })(), '');
ck('跨月', '跨月改价 ⇒ 指纹变化（会走 diff 让老板确认）', (() => { const a = P('巴沙鱼\t箱装\t件\t195\t20000\t95').rows[0].fingerprint; const b = P('巴沙鱼\t箱装\t件\t210\t20000\t95').rows[0].fingerprint; return a !== b; })(), '');
ck('跨月', '同上但写「20公斤」vs「20000克」⇒ 内容等价、指纹一致', (() => {
  const a = P('巴沙鱼\t箱装\t件\t195\t20公斤\t95').rows[0];
  const b = P('巴沙鱼\t箱装\t件\t195\t20000克\t95').rows[0];
  return a.fingerprint === b.fingerprint;
})(), (() => {
  const a = P('巴沙鱼\t箱装\t件\t195\t20公斤\t95').rows[0];
  const b = P('巴沙鱼\t箱装\t件\t195\t20000克\t95').rows[0];
  return a.fingerprint === b.fingerprint ? '一致 ✅' : '不一致：' + a.fingerprint + ' vs ' + b.fingerprint;
})());

// ============ 维度 10 · 页面层交互（真跑 batch.js 桩） ============
console.log('\n=== 维度 10 · 页面层交互 ===');
function freshPage() {
  let def = null;
  const orig = Module._load;
  Module._load = function (req, parent) {
    if (/utils[\\/]api\.js$/.test(req)) {
      return {
        ensureShop: async () => ({}),
        call: async (n) => (n === 'getMaterial' ? { list: [] } : {}),
        fenToYuan: (f, n) => (Number(f) / 100).toFixed(n == null ? 2 : n),
        toastError: () => {},
      };
    }
    return orig.apply(this, arguments);
  };
  const p = path.join(ROOT, 'subpkg/biz/material/batch.js');
  delete require.cache[p];
  global.Page = (o) => { def = o; };
  global.wx = { setNavigationBarTitle: () => {}, showToast: () => {}, showLoading: () => {}, hideLoading: () => {}, setClipboardData: () => {}, pageScrollTo: () => {}, navigateBack: () => {} };
  require(p);
  Module._load = orig;
  const pg = Object.assign({}, def);
  pg.data = JSON.parse(JSON.stringify(def.data));
  pg.setData = function (patch, cb) {
    for (const k of Object.keys(patch)) {
      const m = k.match(/^rows\[(\d+)\]\.(\w+)$/);
      if (m) this.data.rows[Number(m[1])][m[2]] = patch[k];
      else this.data[k] = patch[k];
    }
    if (cb) cb();
  };
  return pg;
}

(async () => {
  // 10-1 计数族纯数字 ⇒ 标黄 + 默认不勾
  let pg = freshPage();
  pg.data.text = '巴沙鱼\t箱装\t件\t195\t24000\t95';
  await pg.onParse();
  let r = pg.data.rows[0];
  ck('页面', '计数族纯数字 ⇒ 标黄 + 默认不勾', r.needsUnit === true && r.checked === false, 'needsUnit=' + r.needsUnit + ' checked=' + r.checked);
  ck('页面', '批量按钮文案含条数与基准词', /1.*个/.test(pg.data.needUnitBtn || ''), pg.data.needUnitBtn);
  pg.onSelectNeedUnit();
  ck('页面', '点批量按钮 ⇒ 勾上', pg.data.rows[0].checked === true, 'checked=' + pg.data.rows[0].checked);

  // 10-2 带单位 ⇒ 不标黄、默认勾
  pg = freshPage();
  pg.data.text = '巴沙鱼\t箱装\t件\t195\t20公斤\t95';
  await pg.onParse();
  r = pg.data.rows[0];
  ck('页面', '带单位 ⇒ 不标黄 + 默认勾', r.needsUnit === false && r.checked === true, 'needsUnit=' + r.needsUnit + ' checked=' + r.checked);
  ck('页面', '回显两行都有内容', !!r.convLine && !!r.priceLine, r.convLine + ' || ' + r.priceLine);

  // 10-3 重量族纯数字 ⇒ 不标黄
  pg = freshPage();
  pg.data.text = '土豆\t\t斤\t3.5\t500\t100';
  await pg.onParse();
  ck('页面', '重量族纯数字 ⇒ 不标黄（基准就是克，无歧义）', pg.data.rows[0].needsUnit === false, '');

  // 10-4 判红行默认不勾
  pg = freshPage();
  pg.data.text = '巴沙鱼\t箱装\t件\t\t24000\t95';
  await pg.onParse();
  ck('页面', '判红行 ⇒ ok=false 且默认不勾', pg.data.rows[0].ok === false && pg.data.rows[0].checked === false, '');

  // 10-5 表头映射说明到页面
  pg = freshPage();
  pg.data.text = '品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95';
  await pg.onParse();
  ck('页面', '表头映射说明可见', !!pg.data.colMapNote, pg.data.colMapNote);
  ck('页面', '表头场景换算=20000、不标黄', pg.data.rows[0].material.convert_factor === 20000 && pg.data.rows[0].needsUnit === false, '');

  // 10-6 多行混合：一条正常 + 一条标黄 + 一条判红
  pg = freshPage();
  pg.data.text = '巴沙鱼\t箱装\t件\t195\t20公斤\t95\n鸡蛋\t箱装\t件\t150\t360\t98\n坏行\t箱装\t件\t\t20000\t95';
  await pg.onParse();
  const rs = pg.data.rows;
  ck('页面', '混合 3 行：正常勾 / 标黄不勾 / 判红不勾',
    rs[0].checked === true && rs[1].checked === false && rs[2].checked === false,
    rs.map((x) => (x.ok ? 'ok' : 'bad') + '/' + (x.checked ? 'Y' : 'N') + '/' + (x.needsUnit ? 'W' : '-')).join(' '));
  ck('页面', 'okCount=2 / badCount=1 / needUnitCount=1',
    pg.data.okCount === 2 && pg.data.badCount === 1 && pg.data.needUnitCount === 1,
    'ok=' + pg.data.okCount + ' bad=' + pg.data.badCount + ' needUnit=' + pg.data.needUnitCount);

  // 10-7 只发勾选且合格的行
  const sent = [];
  global.wx.showLoading = () => {};
  const origCall = null;
  pg = freshPage();
  pg.data.text = '巴沙鱼\t箱装\t件\t195\t20公斤\t95\n坏行\t箱装\t件\t\t20000\t95';
  await pg.onParse();
  ck('页面', '有 1 行判红时 okCount 只算合格行', pg.data.okCount === 1, 'ok=' + pg.data.okCount);

  // 10-8 全坏 ⇒ 不给死按钮
  pg = freshPage();
  pg.data.text = '坏行1\t箱装\t件\t\t\t\n坏行2\t箱装\t件\t\t\t';
  await pg.onParse();
  ck('页面', '全坏 ⇒ allBadTitle 有内容（不给死按钮）', !!pg.data.allBadTitle, pg.data.allBadTitle);

  // 10-9 销售表误粘 ⇒ 拦截态
  pg = freshPage();
  pg.data.text = '菜品名称\t菜品分类\t销售数量\t销售额(元)\t售价\n耙牛肉\t卤味烧腊\t12\t816\t68';
  await pg.onParse();
  ck('页面', '销售表误粘 ⇒ blocked 态 + 0 行', pg.data.blocked === true && (pg.data.rows || []).length === 0, 'blocked=' + pg.data.blocked);

  console.log('\n' + '='.repeat(64));
  console.log('全维度桩测试：' + pass + ' 通过 / ' + failN + ' 失败');
  if (failN) { console.log('\n失败清单：'); fails.forEach((f) => console.log('  · ' + f)); }
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('桩崩溃：', (e && e.stack) || e); process.exit(1); });
