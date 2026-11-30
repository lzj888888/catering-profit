// tools/check_verdict_display.js —— 结果页顶部「本月经营结论」判断句守卫（R813 · 队列 #163）
// 运行： node tools/check_verdict_display.js     （EXIT 0 = 全绿）
//
// 为什么要有这个守卫：
//   R813 之前，结果页顶部对亏损店一律说「建议从食材成本或售价上找空间」。而引擎
//   （`utils/interpretation.js` 的 PROFIT_ATTRIBUTION）早就把亏损分成两路：
//     毛利 ≤ 0            ⇒ 定价/配方
//     毛利 > 0 且净利 < 0 ⇒ 房租/人工这类固定开销
//   对后者，原话**指的方向正好相反** —— 老板照做会去砍本来在赚钱的菜，房租纹丝不动。
//   这类错不会报错、不会白屏、点也点不出来：它只是"说错了"，只能靠机器判。
//
// 判据（V 组）：
//   V1 五类店真跑（喂**真出参**：ledger + breakeven → buildInterpretation → pick）
//      V1-1 毛利正·净利负 ⇒ 必须提固定开销，且**不得**出现定价/售价（核心：不许指反方向）
//      V1-2 毛利负        ⇒ 必须提定价配方，且不得出现房租
//      V1-3 没到保本线    ⇒ 必须带出差额金额，且说清缺的是客流
//      V1-4 健康店        ⇒ 必须返回空串（不改写原句，不许抢健康那句的位置）
//      V1-5 亏了但缺毛利  ⇒ 不得给方向（fail-closed，不猜）
//      V1-6 颜色：亏损 red / 边际薄 yellow / 其余不改色
//      V1-7 金额：分→元四舍五入 + 千分位
//   V2 接线单源（静态）
//      V2-1 页面用 `bandVerdict.text || bandText` 覆盖，而不是另起一块
//      V2-2 页面 facts 来自 `pack.buildFacts`（与诊断包同一份字段映射）
//      V2-3 诊断包内部也走同一函数（否则两处分叉）
//      V2-4 判断层异常不得拖垮页面（buildVerdict 有 try/catch 兜底空串）
//   V3 覆盖完整性：interpretation 里每一个 `push('CODE'` 都必须被认领（处理 或 进 SILENT）
//   V4 反恒真（证明断言不是白写的）
//      V4-1 只有薄边际码时不得吐出亏损句
//      V4-2 变异：把「固定开销」分支指向「定价」文案 ⇒ V1-1 必须变红
//      V4-3 变异：把 pick 改成恒返回空串 ⇒ V1-1 必须变红
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const interp = require(path.join(ROOT, 'utils/interpretation.js'));
const view = require(path.join(ROOT, 'utils/verdictView.js'));
const pack = require(path.join(ROOT, 'utils/diagnosisPack.js'));

let pass = 0;
const bad = [];
function ok(k, m) { pass++; console.log('✅ ' + k + ' ' + m); }
function no(k, m) { bad.push(k + ' ' + m); console.log('❌ ' + k + ' ' + m); }

// 真跑：ledger + breakeven → facts → 判断 → 取句
function run(ledger, be) {
  const facts = pack.buildFacts({ hasLedger: true, ledger: ledger, breakeven: be, anomalies: {} });
  return { v: interp.buildInterpretation(facts), d: view.pick(interp.buildInterpretation(facts)) };
}
const has = (s, w) => String(s || '').indexOf(w) >= 0;

console.log('\n===== V1 · 五类店真跑（喂真出参，不构造假判断）=====');

// V1-1 核心：毛利为正、净利为负 —— 老文案在这类店上指反方向
const s1 = run(
  { account_id: 'a', total_factor_real_profit_fen: -800000, income_total_fen: 12000000,
    gross_profit_fen: 3000000, gross_margin_pct: 25 },
  { ok: true, breakevenFen: 14000000, safeMarginPct: -16.7 });
console.log('   [毛利正·净利负] ' + s1.d.text);
ok('V1-1a', '毛利为正却亏钱 ⇒ 说清「毛利是正的」');
if (!has(s1.d.text, '毛利是正的')) no('V1-1a', '文案没提「毛利是正的」⇒ 老板会以为毛利也亏了');
ok('V1-1b', '同一条里点出固定开销（房租/人工）');
if (!has(s1.d.text, '房租')) no('V1-1b', '没点出房租人工 ⇒ 归因白判了');
ok('V1-1c', '不得把矛头指向定价/售价（老文案的错就在这里）');
if (has(s1.d.text, '定价') || has(s1.d.text, '售价')) {
  no('V1-1c', '毛利为正的店被告知去改定价/售价 ⇒ 指反方向，老板会砍掉在赚钱的菜');
}
// 引擎侧同时核一遍：确实判出了 fixed_cost_or_scale（不是碰巧）
const attr1 = (s1.v.items.find((x) => x.code === 'PROFIT_ATTRIBUTION') || {}).params || {};
ok('V1-1d', '引擎归因确实是 fixed_cost_or_scale');
if (attr1.cause !== 'fixed_cost_or_scale') no('V1-1d', '归因码=' + attr1.cause + ' ⇒ 场景没跑到预期分支');

// V1-2 毛利率为负
const s2 = run(
  { account_id: 'a', total_factor_real_profit_fen: -2000000, income_total_fen: 8000000,
    gross_profit_fen: -500000, gross_margin_pct: -6.3 },
  { ok: true, breakevenFen: 16000000, safeMarginPct: -100 });
console.log('   [毛利负] ' + s2.d.text);
ok('V1-2a', '毛利为负 ⇒ 指向定价配方');
if (!has(s2.d.text, '定价')) no('V1-2a', '没提定价 ⇒ 卖一单亏一单的店不知道该动哪');
ok('V1-2b', '此时不得把矛头指向房租（反向也不能串）');
if (has(s2.d.text, '房租')) no('V1-2b', '毛利为负却说房租 ⇒ 两个分支串了');

// V1-3 没亏但没到保本线
const s3 = run(
  { account_id: 'a', total_factor_real_profit_fen: 100000, income_total_fen: 9000000,
    gross_profit_fen: 3200000, gross_margin_pct: 35 },
  { ok: true, breakevenFen: 9800000, safeMarginPct: -8.9 });
console.log('   [没到保本线] ' + s3.d.text);
ok('V1-3a', '带出差额金额（98000−90000 = ¥8,000）');
if (!has(s3.d.text, '8,000')) no('V1-3a', '句子=' + s3.d.text + ' ⇒ 差额没带出来');
ok('V1-3b', '说清缺的是客流（volume_gap 被用上）');
if (!has(s3.d.text, '客流')) no('V1-3b', '缺口性质没进句子 ⇒ 判了 GAP_KIND 却没用');

// V1-4 健康店：必须闭嘴
const s4 = run(
  { account_id: 'a', total_factor_real_profit_fen: 2500000, income_total_fen: 15000000,
    gross_profit_fen: 7000000, gross_margin_pct: 46 },
  { ok: true, breakevenFen: 10000000, safeMarginPct: 33.3 });
ok('V1-4', '健康店返回空串 ⇒ 顶部保留原来那句（不抢健康文案的位置）');
if (s4.d.text !== '') no('V1-4', '健康店也改写了顶部：' + s4.d.text);

// V1-5 缺毛利字段：不许猜方向
const s5 = run(
  { account_id: 'a', total_factor_real_profit_fen: -500000, income_total_fen: 5000000 },
  { ok: false, reason: 'noFixed', needRevenue: false });
console.log('   [亏了·缺毛利] ' + s5.d.text);
ok('V1-5', '缺毛利字段时不给方向（不猜定价，也不猜房租）');
if (has(s5.d.text, '定价') || has(s5.d.text, '房租')) no('V1-5', '缺数据却给了方向 ⇒ 编结论');

// V1-6 颜色
const s6 = run(
  { account_id: 'a', total_factor_real_profit_fen: 400000, income_total_fen: 8000000,
    gross_profit_fen: 2600000, gross_margin_pct: 32 },
  { ok: true, breakevenFen: 7000000, safeMarginPct: 6.2 });
ok('V1-6a', '亏损⇒红；边际薄⇒黄；健康⇒不改色');
if (s1.d.level !== 'red') no('V1-6a', '亏损店 level=' + s1.d.level);
if (s6.d.level !== 'yellow') no('V1-6a', '边际薄 level=' + s6.d.level + '（句子：' + s6.d.text + '）');
if (s4.d.level !== '') no('V1-6a', '健康店 level=' + s4.d.level);

// V1-7 金额格式
ok('V1-7', '分→元：四舍五入到元 + 千分位（1234567 分 ⇒ ¥12,346）');
if (view.money(1234567, '¥') !== '¥12,346') no('V1-7', '实得 ' + view.money(1234567, '¥'));

console.log('\n===== V2 · 接线单源 =====');
const pageSrc = fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/result.js'), 'utf8');
const packSrc = fs.readFileSync(path.join(ROOT, 'utils/diagnosisPack.js'), 'utf8');

ok('V2-1', '页面用 `bandVerdict.text || bandText` 覆盖原句（不是另加一块）');
if (!/bandVerdict\.text\s*\|\|\s*bandText/.test(pageSrc)) no('V2-1', '没找到覆盖写法 ⇒ 判断可能根本没上屏');
if (!/bandClass:\s*bandVerdict\.text\s*\?/.test(pageSrc)) no('V2-1', '颜色没跟着判断走');

ok('V2-2', '页面 facts 来自 `pack.buildFacts`（与诊断包同一份字段映射）');
if (!/pack\.buildFacts\(/.test(pageSrc)) no('V2-2', '页面自己拼 facts ⇒ 两处映射迟早分叉');
if (/total_factor_real_profit_fen\s*:/.test(pageSrc)) {
  no('V2-2', '页面里又出现了 facts 字段字面量 ⇒ 第二套映射');
}

ok('V2-3', '诊断包内部也走 `buildFacts`（同一函数，不是两份代码）');
if (!/buildFacts\(\{\s*hasLedger/.test(packSrc)) no('V2-3', '诊断包没用 buildFacts ⇒ 抽出单源后没接回去');

ok('V2-4', '判断层异常有兜底（try/catch 返回空串，不拖垮结果页）');
if (!/buildVerdict\(res\)\s*\{[\s\S]{0,600}catch/.test(pageSrc)) no('V2-4', 'buildVerdict 没有 catch ⇒ 判断层一异常，整个结果页数字都不出');

console.log('\n===== V3 · 覆盖完整性（新增判断码必须先认领）=====');
const vvSrc = fs.readFileSync(path.join(ROOT, 'utils/verdictView.js'), 'utf8');
const codes = [];
const re = /push\('([A-Z_]+)'/g;
let m;
const interpSrc = fs.readFileSync(path.join(ROOT, 'utils/interpretation.js'), 'utf8');
while ((m = re.exec(interpSrc))) if (codes.indexOf(m[1]) < 0) codes.push(m[1]);
const handled = codes.filter((c) => new RegExp('by\\.' + c + '\\b').test(vvSrc)
  || new RegExp("params\\('" + c + "'\\)").test(vvSrc));
const silent = view.SILENT || [];
const unclaimed = codes.filter((c) => handled.indexOf(c) < 0 && silent.indexOf(c) < 0);
ok('V3-1', '判断码共 ' + codes.length + ' 个：处理 ' + handled.length + ' / 明示不上屏 ' + silent.length + ' / 无人认领 ' + unclaimed.length);
if (unclaimed.length) no('V3-1', '这些码既没处理也没进 SILENT：' + unclaimed.join(',') + ' ⇒ 新判断会静默不上屏');
const both = codes.filter((c) => handled.indexOf(c) >= 0 && silent.indexOf(c) >= 0);
ok('V3-2', '没有码同时出现在「处理」与「不上屏」两处（口径不能两头挂）');
if (both.length) no('V3-2', '两头挂：' + both.join(','));
ok('V3-3', 'SILENT 里没有不存在的码（防手写错码）');
const ghost = silent.filter((c) => codes.indexOf(c) < 0);
if (ghost.length) no('V3-3', 'SILENT 有幽灵码：' + ghost.join(','));

console.log('\n===== V4 · 反恒真（证明上面那些断言不是白写的）=====');

// V4-1 只有薄边际码 ⇒ 不许吐亏损句
const d41 = view.pick({ items: [{ code: 'THIN_SAFE_MARGIN', level: 'amber', params: { safeMarginPct: 5, linePct: 10 } }] });
ok('V4-1', '只有 THIN_SAFE_MARGIN 时不吐亏损句（分支真按 code 判）');
if (has(d41.text, '本月亏损')) no('V4-1', '没亏损码却说本月亏损 ⇒ pick 的优先级是恒真的');

// 变异：临时改一份源码跑，证明 V1-1c 有牙
const MUT_DIR = path.join(ROOT, '_mut');
function mutated(tag, from, to) {
  if (!fs.existsSync(MUT_DIR)) fs.mkdirSync(MUT_DIR);
  const f = path.join(MUT_DIR, 'vv_' + tag + '.js');
  const src = fs.readFileSync(path.join(ROOT, 'utils/verdictView.js'), 'utf8');
  if (src.indexOf(from) < 0) throw new Error('变异锚点不存在：' + from);
  fs.writeFileSync(f, src.replace(from, to));
  const mod = require(f);
  delete require.cache[require.resolve(f)];
  return mod;
}
try {
  // V4-2：把「固定开销」分支指到「定价」文案上 —— 正是原页面的错
  const m2 = mutated('swap42', "return { text: R.bandVerdictLossFixed, level: 'red' };",
    "return { text: R.bandVerdictLossPricing, level: 'red' };");
  const d42 = m2.pick(s1.v);
  if (has(d42.text, '定价')) ok('V4-2', '变异「固定开销→定价文案」被抓到（V1-1c 有牙）');
  else no('V4-2', '把归因指反了仍未被 V1-1c 的逻辑识别 ⇒ 核心断言恒真');

  // V4-3：恒不出话（在归一化之后、分支之前直接返回空串）
  //   锚点必须选「所有分支之前」：场景 1 同时命中 LOSS 与 BELOW_BREAKEVEN，
  //   只关掉 LOSS 分支会顺流到保本线分支、仍有话说 ⇒ 那样测出来是假绿（本轮实测踩过）。
  const m3 = mutated('empty43', "  const R = TERMS.resultPage;",
    "  if (true) return { text: '', level: '' };\n  const R = TERMS.resultPage;");
  const d43 = m3.pick(s1.v);
  if (d43.text === '') ok('V4-3', '变异「恒不出话」被抓到（V1-1 系列真的在测输出）');
  else no('V4-3', 'pick 关掉主分支后仍有话说 ⇒ V1 系列测的不是它');
} finally {
  try {
    fs.readdirSync(MUT_DIR).forEach((n) => fs.unlinkSync(path.join(MUT_DIR, n)));
    fs.rmdirSync(MUT_DIR);
  } catch (e) { /* 清理失败不影响判据 */ }
}

console.log('\n===== 判断句守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
