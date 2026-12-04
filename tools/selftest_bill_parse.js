// tools/selftest_bill_parse.js —— 批次 F 账单解析自测（零依赖，只用仓库内 fixture）
//
// 锚点（PLAN §四，移植后必须原样复现，否则不算交付）：
//   淘宝闪购 2026-08：156 行 / 到手 3779.65 元
//   美团 2026-08：全 97 行 → 外卖订单筛后 50 行 / 应收 1826.64 元
//
// 运行：node tools/selftest_bill_parse.js

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { fail++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}

const { detectPlatform, guessHeader, parseBillMatrix, detectPlatformInMatrix, detectPlatformInRows,
        PLATFORM_PROFILE } = require('../utils/billParse.js');
const ROOT = path.join(__dirname, '..', 'review', 'evidence', 'r181l_stage1_import_feed', 'fixtures');
const tb = JSON.parse(fs.readFileSync(path.join(ROOT, 'taobao_2026-08.matrix.json'), 'utf8'));
const mt = JSON.parse(fs.readFileSync(path.join(ROOT, 'meituan_2026-08.matrix.json'), 'utf8'));

console.log('===== detectPlatform（按列名，不看文件名）=====');
const tbHeader = tb.sheets['外卖账单明细'].rows[0].map((s) => String(s).trim());
const mtHeader = mt.sheets['订单明细'].rows[0].map((s) => String(s).trim());
check('detectPlatform 淘宝表头 → taobao', detectPlatform(tbHeader) === 'taobao', detectPlatform(tbHeader));
check('detectPlatform 美团表头 → meituan', detectPlatform(mtHeader) === 'meituan', detectPlatform(mtHeader));
// 反例：美团文件名叫 09bbd0104….xlsx、淘宝叫「淘宝闪购.xlsx」—— 只看列名不看文件名
check('detectPlatform 空表头 → null', detectPlatform([]) === null, '');
check('detectPlatform 未知表头 → null', detectPlatform(['foo', 'bar']) === null, '');

// 🔴 P1（R245）：判据从「单列特征」改为「签名列全中 + 排除列全不中」
//    京东 SKU 表第 11 列也叫「结算金额」⇒ 旧判据把它误判成 taobao（能算出错数的静默错账）。
console.log('===== P1 平台判据加严（京东串味回归）=====');
const JDR = path.join(__dirname, '..', 'review', 'evidence', 'r245_jd_profile');
const jdSkuH = JSON.parse(fs.readFileSync(path.join(JDR, 'jd_sku_header.json'), 'utf8')).header;
const jdOrdH = JSON.parse(fs.readFileSync(path.join(JDR, 'jd_order_header.json'), 'utf8')).header;
check('京东 SKU 表头 ≠ taobao（deny 排除生效）', detectPlatform(jdSkuH) !== 'taobao', String(detectPlatform(jdSkuH)));
check('京东订单级表头 ≠ taobao', detectPlatform(jdOrdH) !== 'taobao', String(detectPlatform(jdOrdH)));
check('淘宝表头混入「应结金额」⇒ 判 null（deny 硬判据）', detectPlatform(tbHeader.concat(['应结金额'])) === null, String(detectPlatform(tbHeader.concat(['应结金额']))));
check('缺签名列（只有账单日期）⇒ null', detectPlatform(['账单日期']) === null, String(detectPlatform(['账单日期'])));
check('签名列单中一个（只有结算金额）⇒ 不判 taobao', detectPlatform(['结算金额']) !== 'taobao', String(detectPlatform(['结算金额'])));

console.log('===== 淘宝锚点 =====');
const tbR = parseBillMatrix(tb, { platform: 'taobao' });
check('淘宝 行数 156（totals.rowCount）', tbR.totals.rowCount === 156, `got ${tbR.totals.rowCount}`);
check('淘宝 到手 3779.65 元 = 377965 分', tbR.totals.amountFen === 377965, `got ${tbR.totals.amountFen}`);
check('淘宝 有效订单数 150（不含退单 6）', tbR.totals.qty === 150, `got ${tbR.totals.qty}`);
check('淘宝 归月 months 含 2026-08', tbR.months.indexOf('2026-08') >= 0, JSON.stringify(tbR.months));

console.log('===== 美团锚点 =====');
const mtR = parseBillMatrix(mt, { platform: 'meituan' });
check('美团 筛后 50 行（totals.rowCount）', mtR.totals.rowCount === 50, `got ${mtR.totals.rowCount}`);
check('美团 应收 1826.64 元 = 182664 分', mtR.totals.amountFen === 182664, `got ${mtR.totals.amountFen}`);
check('美团 有效订单数 50', mtR.totals.qty === 50, `got ${mtR.totals.qty}`);
check('美团 排除 47 行（全 97 − 筛后 50）', mtR.excluded.rows === 47, `got ${mtR.excluded.rows}`);
check('美团 不筛直接 Σ 会得 1747.95（≠ 收入，已通过筛选避开）', mtR.totals.amountFen !== 174795, `应收=${mtR.totals.amountFen}`);

console.log('===== guessHeader（前 5 行非空文本格最多）=====');
check('guessHeader 淘宝 → 0', guessHeader(tb.sheets['外卖账单明细'].rows) === 0, String(guessHeader(tb.sheets['外卖账单明细'].rows)));
check('guessHeader 美团 → 0', guessHeader(mt.sheets['订单明细'].rows) === 0, String(guessHeader(mt.sheets['订单明细'].rows)));

// 🔴 P2~P6（R245）：京东秒送两形态接入（订单级两级表头 / SKU 级长表）
console.log('===== 京东秒送（P2~P6）=====');
const jdOrderM = JSON.parse(fs.readFileSync(path.join(JDR, 'jd_order_2026-09.matrix.json'), 'utf8'));
const jdSkuM = JSON.parse(fs.readFileSync(path.join(JDR, 'jd_sku_sample.matrix.json'), 'utf8'));
check('detectPlatform 京东订单级表头 → jd_order', detectPlatform(jdOrdH) === 'jd_order', String(detectPlatform(jdOrdH)));
check('detectPlatform 京东 SKU 表头 → jd_sku', detectPlatform(jdSkuH) === 'jd_sku', String(detectPlatform(jdSkuH)));

const jo = parseBillMatrix(jdOrderM, { platform: 'jd_order' });
check('京东订单级 表头行 = 1（两级表头取 R2）', jo.headerRow === 1, `got ${jo.headerRow}`);
check('京东订单级 收入 555.96 元 = 55596 分（仅正向订单）', jo.totals.amountFen === 55596, `got ${jo.totals.amountFen}`);
check('京东订单级 有效订单 23（按主订单号去重）', jo.totals.qty === 23, `got ${jo.totals.qty}`);
check('京东订单级 排除 92 行（115 − 23）', jo.excluded.rows === 92, `got ${jo.excluded.rows}`);
check('京东订单级 不筛会得 482.65（错值，已验证避开）', jo.totals.amountFen !== 48265, `收入=${jo.totals.amountFen}`);
check('京东订单级 bizDate 由「账期」区间归一为 YYYY-MM-DD', jo.rows.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(jo.rows[0].bizDate), JSON.stringify(jo.rows[0]));

const js = parseBillMatrix(jdSkuM, { platform: 'jd_sku' });
check('京东 SKU 表头行 = 0', js.headerRow === 0, `got ${js.headerRow}`);
check('京东 SKU 结算合计 237.00 元 = 23700 分', js.totals.amountFen === 23700, `got ${js.totals.amountFen}`);
check('京东 SKU 订单数 3（13 行按到家业务单号去重）', js.totals.qty === 3, `got ${js.totals.qty}`);
check('京东 SKU 计费行 13（长表一行一费项）', js.totals.rowCount === 13, `got ${js.totals.rowCount}`);
check('京东 SKU bizDate 取「账期时间」', js.rows.length === 1 && js.rows[0].bizDate === '2026-09-01', JSON.stringify(js.rows));

// 🔴 云函数副本同步（防两处漂移）：cloudfunctions/importSalesBill/service.js 内联了同源实现，
//    云函数独立打包不能 require utils/ ⇒ 必须**人工同步**。此处用源码特征做**便宜的防漂移判据**
//    （比 runtime 等价便宜的版本；逐字节等价由 probe_cf_parity.js 单独证）。
console.log('===== 云函数副本同步检查（防两处漂移）=====');
const cfSrc = fs.readFileSync(path.join(__dirname, '..', 'cloudfunctions', 'importSalesBill', 'service.js'), 'utf8');
check('云函数副本含 PLATFORM_PROFILE 档案', cfSrc.indexOf('PLATFORM_PROFILE') >= 0, '');
check('云函数副本含 jd_order / jd_sku 两形态', cfSrc.indexOf("'jd_order'") >= 0 && cfSrc.indexOf("'jd_sku'") >= 0, '');
check('云函数副本含 pickSheet（按签名找 sheet，P4）', cfSrc.indexOf('function pickSheet') >= 0, '');
check('云函数副本 detectPlatform 用 require+deny（P1）', cfSrc.indexOf('prof.deny') >= 0, '');

// 🔴 R245：平台枚举在仓内有**三份**手写副本（云端 SALES_SCHEMA / 前端 utils/gradeGate.js / 入参 validate.js）。
//    P1 给云端加了 jd_order/jd_sku 而另两份漏跟 ⇒ check_grade_gate_dual A-② 当场红（抓到了才补）。
//    ⇒ 此处立「三副本逐值同序」判据，防止下次加平台又只改一处。
console.log('===== 平台枚举三副本同步（R245：京东两形态）=====');
const enumOf = (src) => {
  const m = src.match(/platform: \{[^}]*enum: \[([^\]]*)\]/);
  return m ? m[1].replace(/['"\s]/g, '').split(',').filter(Boolean) : null;
};
const ggSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'gradeGate.js'), 'utf8');
const vaSrc = fs.readFileSync(path.join(__dirname, '..', 'cloudfunctions', 'importSalesBill', 'validate.js'), 'utf8');
const eCloud = enumOf(cfSrc);
const eFront = enumOf(ggSrc);
check('前端 utils/gradeGate.js 与云端 SALES_SCHEMA 的 platform.enum 逐值同序（含 jd_order/jd_sku）',
  !!eCloud && !!eFront && eCloud.join(',') === eFront.join(',') && eCloud.indexOf('jd_order') >= 0
    && eCloud.indexOf('jd_sku') >= 0,
  'cloud=[' + (eCloud || []).join(',') + '] front=[' + (eFront || []).join(',') + ']');
const platValidate = (vaSrc.match(/PLATFORMS = \[([^\]]*)\]/) || [])[1];
const pv = platValidate ? platValidate.replace(/['"\s]/g, '').split(',').filter(Boolean) : [];
// 🔴 R883：判据改向 —— 原要求「不含 pos」，但李老师定调「统一按堂食、让老板确认一句」，
//   4 列简化表必须能以 pos 落库（否则永远进不了堂食四象限）。
//   现在要求：含 jd_order/jd_sku（京东不得被吞成空）**且含 pos**（堂食入口放行）。
check('入参 validate.js 的 PLATFORMS 含 jd_order/jd_sku 且含 pos（R883：堂食放行、京东不吞）',
  pv.indexOf('jd_order') >= 0 && pv.indexOf('jd_sku') >= 0 && pv.indexOf('pos') >= 0,
  'PLATFORMS=[' + pv.join(',') + ']');

// ============================================================================================
// 🔴 R250：平台**自动判定**（前端不传 platform 时走的那条路）必须识破「两级表头」。
//
//   根因：京东《对账单下载》（订单级）R1 是**合并的组表头**（"商家基础信息" × 5 /
//     "订单基础信息" × 77，导出时**逐格写满**），R2 才是真列名；两者的「非空文本格数」都是 82
//     ⇒ guessHeader 的启发式（文本最多 + 严格大于 + 先到先得）取到 **R1**
//     ⇒ 旧写法 `detectPlatform(rows[guessHeader(rows)])` 返 null
//     ⇒ **一张有 117 行数据的表被判「无法识别账单平台」**（真机现象：李老师导京东账单进不去）。
//   ⚠️ 盲区成因：本文件此前只测了 `detectPlatform(正确表头行)`，**从没测过
//     `guessHeader → detectPlatform` 这条生产链**；且原 `guessHeader` 注释已写明"京东订单级 R1 是
//     分组行"，但那要在**传入 platform** 时才生效 —— 自动判定时 platform 还没有，走的正是纯启发式。
//   ✅ 本组判**行为**（真调生产函数），不扫源码字面。
// ============================================================================================
console.log('===== 平台自动判定（R250：两级表头 ⇒ 逐候选行试签名）=====');
const jdOrdRows = ((jdOrderM.sheets || {})[Object.keys(jdOrderM.sheets)[0]] || {}).rows || [];
check('S1 样本确实是"两级表头"：R1（组表头）判不出平台', detectPlatform(jdOrdRows[0]) === null, String(detectPlatform(jdOrdRows[0])));
check('S2 样本确实是"两级表头"：R2 才是真列名（jd_order）', detectPlatform(jdOrdRows[1]) === 'jd_order', String(detectPlatform(jdOrdRows[1])));
check('S3 自失效护栏：扫描面非退化（4 个 fixture 都在场、京东订单级样本 ≥ 10 行）',
  jdOrdRows.length >= 10 && !!tb && !!mt && !!jdSkuM, 'jd_order 行数=' + jdOrdRows.length);

const autoJd = detectPlatformInMatrix(jdOrderM);
check('A1 京东订单级：自动判定 ⇒ jd_order 且表头行 = 1  ← R250 修复点',
  !!autoJd && autoJd.platform === 'jd_order' && autoJd.headerRow === 1, JSON.stringify(autoJd));

// 🔴🔴 R250 关键：**仓内 fixture 复现不出这个坑** —— 它的 R0（组表头）是**稀疏**的
//   （只有 17 个非空格，导出时只写了左上角），而 R1 真列名有 82 格 ⇒ 启发式照样选 R1。
//   但**真文件**的 R1 是**逐格写满**的（实测：82 格全非空，与 R2 打平）⇒ 才触发"先到先得取到组表头"。
//   ⇒ 拿 fixture 当样本时，旧写法（`detectPlatform(rows[guessHeader(rows)])`）**也能过**
//     ⇒ A1 那条**没有分辨力**（实测：把 detectPlatformInRows 退回旧写法，A1 仍绿）。
//   故此处按真文件形态**现造忠实样本**：只需在**判据相关属性**上忠实，
//   即「R0 与 R1 的非空文本格数相等」——这正是让旧写法翻车的那一条。
const jdOrdRealHdr = jdOrdH.slice();
const jdFilled = (() => {
  const w = jdOrdRealHdr.length;
  const group = [];
  for (let i = 0; i < w; i++) group.push(i < 5 ? '商家基础信息' : '订单基础信息');
  return { sheets: { 'com.jd.o2o.settlement.domain.dt': { rows: [group, jdOrdRealHdr] } } };
})();
const nzText = (r) => (r || []).filter((x) => x != null && String(x).trim() !== '').length;
check('S4 忠实样本：R0（组表头逐格写满）与 R1（真列名）非空文本格数**相等** ⇒ 复现出"打平"这一致病条件',
  nzText(jdFilled.sheets['com.jd.o2o.settlement.domain.dt'].rows[0]) === nzText(jdOrdRealHdr)
  && nzText(jdOrdRealHdr) === 82,
  'R0=' + nzText(jdFilled.sheets['com.jd.o2o.settlement.domain.dt'].rows[0]) + ' R1=' + nzText(jdOrdRealHdr));
check('S5 记录盲区成因：仓内 fixture 的 R0 是**稀疏**的（非空格数 < 一半）⇒ 不能拿它当本组样本',
  nzText(jdOrdRows[0]) < nzText(jdOrdRows[1]) / 2,
  'fixture R0=' + nzText(jdOrdRows[0]) + ' vs R1=' + nzText(jdOrdRows[1]));
const autoFilled = detectPlatformInMatrix(jdFilled);
check('A5 忠实样本（两级表头都写满）：自动判定 ⇒ jd_order 且表头行 = 1  ← 真正有分辨力的那条',
  !!autoFilled && autoFilled.platform === 'jd_order' && autoFilled.headerRow === 1, JSON.stringify(autoFilled));
// 只作诊断打印、**不判红**：旧写法在此样本上会翻车 —— 用它自证「样本确有区分力」，
//   但**不**把"旧写法必须失败"写成断言（否则将来有人把 guessHeader 改进成会跳组表头，
//   正确实现反被判红 = 判据反向伤害第二型）。真正的判据只有 A5 这一条行为断言。
console.log('      · 诊断（不判红）：旧写法 detectPlatform(rows[guessHeader(rows)]) 在本样本 ⇒ '
  + JSON.stringify(detectPlatform((jdFilled.sheets['com.jd.o2o.settlement.domain.dt'].rows[guessHeader(jdFilled.sheets['com.jd.o2o.settlement.domain.dt'].rows)] || []).map((x) => String(x).trim()))));

const autoTb = detectPlatformInMatrix(tb);
check('A2 回归：淘宝（单级表头）自动判定 ⇒ taobao 且表头行 = 0（不许被本次改动改坏）',
  !!autoTb && autoTb.platform === 'taobao' && autoTb.headerRow === 0, JSON.stringify(autoTb));
const autoMt = detectPlatformInMatrix(mt);
check('A3 回归：美团多 sheet（只第 2 个 sheet 命中）⇒ meituan 且指到「订单明细」',
  !!autoMt && autoMt.platform === 'meituan' && autoMt.sheet === '订单明细', JSON.stringify(autoMt));
check('A4 反例：无关矩阵 ⇒ null（不许"猜一个"）',
  detectPlatformInMatrix({ sheets: { x: { rows: [['foo', 'bar'], ['1', '2']] } } }) === null, '');

// 云端副本行为等价（R245 起两副本靠人工同步；本函数是 R250 新加的 ⇒ 必须两处都在且行为一致）
let cfSvc = null;
try { cfSvc = require(path.join(__dirname, '..', 'cloudfunctions', 'importSalesBill', 'service.js')); }
catch (e) {
  const Module = require('module');
  const orig = Module._load;
  Module._load = function (req) { if (req === 'xlsx') return {}; return orig.apply(this, arguments); };
  try { cfSvc = require(path.join(__dirname, '..', 'cloudfunctions', 'importSalesBill', 'service.js')); } catch (e2) { cfSvc = null; }
  Module._load = orig;
}
check('B1 云端副本导出 detectPlatformInMatrix（新函数不许只改一处）',
  !!(cfSvc && typeof cfSvc.detectPlatformInMatrix === 'function'), '');
const same = (m) => JSON.stringify(cfSvc && cfSvc.detectPlatformInMatrix(m)) === JSON.stringify(detectPlatformInMatrix(m));
check('B2 云端副本 ≡ 前端副本（4 个 fixture + 忠实两级表头样本，逐条行为等价）',
  !!(cfSvc && same(jdOrderM) && same(tb) && same(mt) && same(jdSkuM) && same(jdFilled)),
  cfSvc ? ('jd=' + JSON.stringify(cfSvc.detectPlatformInMatrix(jdOrderM))
    + ' 忠实=' + JSON.stringify(cfSvc.detectPlatformInMatrix(jdFilled))) : '云端副本不可加载');

// 调用点：云函数 index.js 的平台自动判定必须走这个唯一入口（否则修好了函数、调用点没跟上）
const idxSrcRaw = fs.readFileSync(path.join(__dirname, '..', 'cloudfunctions', 'importSalesBill', 'index.js'), 'utf8');
const idxSrc = idxSrcRaw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
const block = (() => {           // 取 `if (!platform) { … }` 这一段（行号无关）
  const i = idxSrc.indexOf('if (!platform) {');
  if (i < 0) return '';
  let d = 0;
  for (let j = idxSrc.indexOf('{', i); j < idxSrc.length; j++) {
    if (idxSrc[j] === '{') d++;
    else if (idxSrc[j] === '}') { d--; if (d === 0) return idxSrc.slice(i, j + 1); }
  }
  return '';
})();
check('B3 云函数 index.js 的平台自动判定调用 detectPlatformInMatrix(matrix)（剥注释后判）',
  block.indexOf('detectPlatformInMatrix(matrix)') >= 0, 'block 长度=' + block.length);
check('B4 自失效护栏：B3 的扫描面非空（取不到 `if (!platform) {` 段时必须红）',
  block.length > 40, 'block 长度=' + block.length);

// ===== D（R253）：多平台「同时命中」必须拒绝代选，不得闷头挑一个跑 =====
// 缺口成因：各平台档案的 require 是**独立**判据，谁都不排除谁 ⇒ 一张表同时含
//   淘宝 `结算金额` + 美团 `商家应收款` 时两套签名同时成立。旧实现 `for…return p`
//   命中第一个就返回 ⇒ 按淘宝跑完并给出「算完了」的结果 —— **不报错才是最大的错**。
// 🔴 期望值是**手写字面量**（不从被测算的 PLATFORM_AMBIGUOUS 读回），否则变异改常量判据跟着变、永不红。
console.log('\n===== D 多平台同时命中 ⇒ 拒绝代选（R253）=====');
// 表头刻意同时含两平台签名列（无 deny 拦得住，两边都成立）
const BOTH = ['账单日期', '结算金额', '商家应收款', '订单类型'];
// ⚠️ 拆成三条单句、不写「换行 + && 续行」：R68 的顶层块切分把第一行末尾（`)`）当成块尾，
//    而块尾既非 `;` 也非 `}` ⇒ 守卫 fail-closed 判「无法定界」并拒绝给结论（实测转红）。
const taobaoHitBoth = PLATFORM_PROFILE.taobao.require.every((c) => BOTH.indexOf(c) >= 0);
const meituanHitBoth = PLATFORM_PROFILE.meituan.require.every((c) => BOTH.indexOf(c) >= 0);
const hitsBoth = taobaoHitBoth && meituanHitBoth;
check('D0 样本构造有效：同一表头确实同时满足淘宝与美团两套签名（否则判据无靶子）', hitsBoth);
check('D1 多平台同时命中 ⇒ detectPlatform 返 "AMBIGUOUS"（不返 taobao/meituan 任一个）',
  detectPlatform(BOTH) === 'AMBIGUOUS', String(detectPlatform(BOTH)));
check('D2 单平台样本不受影响：淘宝仍 taobao / 美团仍 meituan（兼容性回归）',
  detectPlatform(['账单日期', '结算金额']) === 'taobao'
  && detectPlatform(['账单日期', '商家应收款']) === 'meituan');
check('D3 认不出仍返 null（fail-closed 语义不变，未被哨兵污染）',
  detectPlatform(['foo', 'bar']) === null && detectPlatform([]) === null);

// 逐行/逐 sheet 两级都必须**冒泡**哨兵（truthy 陷阱：`if (p)` 拦不住真值字符串）
const BOTH_ROWS = [['表头组'], BOTH, ['1', '2', '3', '4']];
const rowsHit = detectPlatformInRows(BOTH_ROWS);
check('D4 detectPlatformInRows 冒泡哨兵（truthy 陷阱：`if (p)` 会把它当平台名往下传）',
  rowsHit && rowsHit.platform === 'AMBIGUOUS', JSON.stringify(rowsHit));
const matrixHit = detectPlatformInMatrix({ sheets: { s1: { rows: BOTH_ROWS } } });
check('D5 detectPlatformInMatrix 冒泡哨兵（跨 sheet 也不代选）',
  matrixHit && matrixHit.platform === 'AMBIGUOUS', JSON.stringify(matrixHit));
check('D6 哨兵样本里 R2 才是命中行（证明确实按行试签名后再拦，而非碰巧）',
  rowsHit && rowsHit.headerRow === 1, rowsHit ? String(rowsHit.headerRow) : 'null');

// 🔴 R253-mut：D4/D5 的**行为判据在本样本下无辨识力**（变异回灌实证 A2/A3 漏网）——
//   哨兵本身是字符串 `'AMBIGUOUS'`，`if (p)` 把它透传出去，返回值与显式拦**逐字节相同**
//   （取件 review/evidence/r253_gate/d4d5_probe.out：5 组样本全部无差异）。
//   ⇒ 显式比较的价值在**意图/防回归**，行为判据守不住 ⇒ 必须补**源码级**判据。
//   形态参照 B3/B4：从被证物源码里解析事实，再断言显式比较在位；并配自失效护栏。
const bpSrcRaw = fs.readFileSync(path.join(__dirname, '..', 'utils', 'billParse.js'), 'utf8');
const bpSrc = bpSrcRaw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
// 取某函数体（`function name(…) { … }`），行号无关；取不到返回 ''
const bodyOf = (src, name) => {
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = src.match(re);
  if (!m) return '';
  const i = src.indexOf('{', src.indexOf(m[0]));
  if (i < 0) return '';
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) return src.slice(i, j + 1); }
  }
  return '';
};
const rowsBody = bodyOf(bpSrc, 'detectPlatformInRows');
const matrixBody = bodyOf(bpSrc, 'detectPlatformInMatrix');
check('D4b detectPlatformInRows 源码含**显式** `=== PLATFORM_AMBIGUOUS` 比较（行为判据无辨识力 ⇒ 守意图）',
  /===\s*PLATFORM_AMBIGUOUS/.test(rowsBody), '函数体长度=' + rowsBody.length);
check('D5b detectPlatformInMatrix 源码含**显式** `=== PLATFORM_AMBIGUOUS` 比较（跨 sheet 同理）',
  /===\s*PLATFORM_AMBIGUOUS/.test(matrixBody), '函数体长度=' + matrixBody.length);
check('D4c 自失效护栏：D4b/D5b 的扫描面非退化（两个函数体都取到、且哨兵常量在源码里在场）',
  rowsBody.length > 60 && matrixBody.length > 60 && /const\s+PLATFORM_AMBIGUOUS\s*=\s*'AMBIGUOUS'/.test(bpSrc),
  'rows=' + rowsBody.length + ' matrix=' + matrixBody.length);

// 调用点：index.js 必须**显式**比较哨兵（不能用 if(platform) 判空），且要给可读提示
const idxNoCmtD = idxSrc;   // 上方已剥注释
check('D7 index.js 显式比较 platform === PLATFORM_AMBIGUOUS（判空式 if 拦不住真值字符串）',
  /platform\s*===\s*PLATFORM_AMBIGUOUS/.test(idxNoCmtD));
// ⚠️ R286：锚点从「旧文案字面量」改为**分支本身**（`diagnosis:` 出参）。
//   原判据比对 `indexOf('无法识别账单平台')`，而 R286 把那句 fail 改成了 ok({diagnosis})
//   （人话改走 data 通道）⇒ 字面量消失、判据误红（守卫反向伤害第二型：判据按字面，实现等价改写）。
//   语义不变：**哨兵分支必须排在「认不出表」分支之前**，否则多平台歧义会被错误归因成"表不对"。
check('D8 index.js 哨兵分支在「认不出表」分支之前（否则被错误归因成"表不对"）',
  idxNoCmtD.indexOf('PLATFORM_AMBIGUOUS') >= 0
  && idxNoCmtD.indexOf('diagnosis:') >= 0
  && idxNoCmtD.indexOf('PLATFORM_AMBIGUOUS') < idxNoCmtD.indexOf('diagnosis:'));
check('D9 index.js 哨兵提示含「手动选择平台」指引（用户下一步动作可执行）',
  idxNoCmtD.indexOf('手动选择平台') >= 0);
check('D10 index.js 已从 service 导入 PLATFORM_AMBIGUOUS（缺则运行时 ReferenceError）',
  /PLATFORM_AMBIGUOUS/.test(idxNoCmtD.split("require('./service')")[0] || ''));
check('D11 自失效护栏：D7~D10 的扫描面非空（index.js 源码可读）',
  idxNoCmtD.length > 500, idxNoCmtD.length + ' 字符');
// 云端副本与前端副本必须同步改（两处独立副本，只改一处 = 生产走旧逻辑）
check('D12 云端副本 service.js 也返哨兵（两份副本同步，非只改前端）',
  !!(cfSvc && cfSvc.detectPlatform(BOTH) === 'AMBIGUOUS'),
  cfSvc ? String(cfSvc.detectPlatform(BOTH)) : '云端副本不可加载');
check('D13 两份副本在哨兵样本上行为一致（逐条等价）',
  !!(cfSvc && JSON.stringify(cfSvc.detectPlatformInMatrix({ sheets: { s1: { rows: BOTH_ROWS } } }))
    === JSON.stringify(detectPlatformInMatrix({ sheets: { s1: { rows: BOTH_ROWS } } }))));

console.log('\n' + '='.repeat(60));
console.log(`===== 账单解析自测结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
