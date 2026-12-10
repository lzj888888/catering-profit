// AUDIT_R896NZZ_独立探针.js —— 最严交叉审计 · 独立探针（不复用本轮新增的 check_takeaway_net* 守卫）
//
// 方法来源：review/PLAN_2026-12-02_R835_交叉审计方案与3天上线规划.md（八线/双路取证/不采信自述/fail-closed）
//        + review/AUDIT_2026-12-08_R896nzg_活动模块交叉审计.md（独立脚本 + 页面桩 + 变异回灌）
//        + 技能 engine-truth-audit（数字必须来自生产引擎真跑；源码本体抽取执行，不抄实现）
// 纪律：只读，不改任何产品文件；抽不到源码段即 fail-closed，不许静默下结论。
// 运行：node review/evidence/r896nzz_audit/AUDIT_R896NZZ_独立探针.js

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');

const { validateInput } = require(path.join(ROOT, 'cloudfunctions/saveLedger/validate.js'));
const { calcMonthlyProfit } = require(path.join(ROOT, 'cloudfunctions/saveLedger/service.js'));
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const api = require(path.join(ROOT, 'utils/api.js'));

const rel = (p) => path.join(ROOT, p);
const read = (p) => fs.readFileSync(rel(p), 'utf8');
const inputJsSrc = read('subpkg/biz/month/input.js');
const inputWxml = read('subpkg/biz/month/input.wxml');
const resultJsSrc = read('subpkg/biz/month/result.js');
const resultWxml = read('subpkg/biz/month/result.wxml');
const glIdx = read('cloudfunctions/getLedger/index.js');

const rows = [];
function rec(line, name, ok, evidenceA, evidenceB, note) {
  rows.push({ line, name, ok: !!ok, evidenceA, evidenceB, note: note || '' });
  console.log((ok ? '  ✅ ' : '  ❌ ') + line + ' ' + name + (note ? ' — ' + note : ''));
}
function failClosed(what) {
  console.log('  ❌ FAIL-CLOSED: ' + what);
  process.exitCode = 2;
}

// ── 生产源码本体抽取（engine-truth-audit §A：不抄实现）──
function extractFn(src, header, nextHeader) {
  const a = src.indexOf(header);
  if (a < 0) return null;
  const b = nextHeader ? src.indexOf(nextHeader, a + header.length) : -1;
  const seg = b < 0 ? src.slice(a) : src.slice(a, b);
  const end = seg.lastIndexOf('\n}');
  if (end < 0) return null;
  return seg.slice(0, end + 2);
}
const toSnakeSeg = extractFn(glIdx, 'function toSnake(items) {', '// =====');
const normSeg = extractFn(glIdx, 'function normalizeToCamel(rawItems) {', 'function toSnake(items) {');
if (!toSnakeSeg || !normSeg) failClosed('getLedger/index.js 抽不到 toSnake / normalizeToCamel 本体');
const toSnake = new Function(toSnakeSeg + '\n; return toSnake;')();
const normalizeToCamel = new Function(normSeg + '\n; return normalizeToCamel;')();

// ── 页面桩（自己写，不复用 check_takeaway_net_behavior.js）──
global.wx = Object.assign({
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
  showToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
  navigateTo() {}, navigateBack() {}, stopPullDownRefresh() {}, setClipboardData() {},
  setNavigationBarTitle() {},
}, global.wx || {});
global.getApp = () => ({ globalData: { shop_id: 'audit_shop' } });
function loadPage(p, srcText) {
  let cfg = null;
  const dir = path.dirname(rel(p));
  const fq = (q) => require(q.startsWith('.') ? path.resolve(dir, q) : q);
  const prev = global.Page;
  global.Page = (c) => { cfg = c; };
  const m = { exports: {} };
  try {
    new Function('module', 'exports', 'require', '__dirname', '__filename', srcText)(
      m, m.exports, fq, dir, rel(p));
  } finally { global.Page = prev; }
  return cfg;
}
function inst(cfg) {
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data || {}));
  p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  return p;
}

const ic = loadPage('subpkg/biz/month/input.js', inputJsSrc);
const rc = loadPage('subpkg/biz/month/result.js', resultJsSrc);
if (!ic || !rc) failClosed('Page 配置未捕获');
const ip = inst(ic);
const rp = inst(rc);
const platforms = (TERMS.ledger.income.find((g) => g.category === 'takeaway') || {}).items || [];

console.log('===== L1 财务口径闭合（引擎真跑 vs 独立重算）=====');
// 独立公式：不调用引擎，纯整数加总
function independent(incList, expList, material) {
  const inc = incList.reduce((a, b) => a + b, 0);
  const exp = expList.reduce((a, b) => a + b, 0);
  return { inc, exp, profit: inc - exp - material };
}
const CASES = [
  { name: '只外卖两平台 + 包装耗材', inc: [{ category: 'takeaway', amountFen: 123456 }, { category: 'takeaway', amountFen: 50000 }], exp: [{ category: 'operation', amountFen: 3000 }], material: 0 },
  { name: '外卖 + 堂食混合', inc: [{ category: 'takeaway', amountFen: 88888 }, { category: 'dine_in', amountFen: 222222 }], exp: [{ category: 'operation', amountFen: 45678 }], material: 10000 },
  { name: '旧账含已删平台费用项（不得二次扣）', inc: [{ category: 'takeaway', amountFen: 100000 }], exp: [{ category: 'marketing', amountFen: 12000 }, { category: 'operation', amountFen: 3000 }], material: 0 },
  { name: '全零空账', inc: [], exp: [], material: 0 },
  { name: '大额边界', inc: [{ category: 'takeaway', amountFen: 999999999 }], exp: [{ category: 'operation', amountFen: 1 }], material: 0 },
];
let l1ok = 0;
for (const c of CASES) {
  const eng = calcMonthlyProfit({ incomeItems: c.inc, expenseItems: c.exp, directConsumeFen: c.material });
  const ind = independent(c.inc.map((x) => x.amountFen), c.exp.map((x) => x.amountFen), c.material);
  const same = eng.incomeTotalFen === ind.inc && eng.expenseTotalFen === ind.exp
    && eng.totalFactorRealProfitFen === ind.profit;
  if (same) l1ok++;
  rec('L1', c.name, same,
    '引擎 calcMonthlyProfit 真跑 income=' + eng.incomeTotalFen + ' profit=' + eng.totalFactorRealProfitFen,
    '独立整数重算 income=' + ind.inc + ' profit=' + ind.profit);
}
rec('L1', '5 组引擎 ≡ 独立重算（零漂移）', l1ok === CASES.length, '引擎 5 组真跑', '独立公式 5 组重算', l1ok + '/5');
// 本批核心：净额不得二次扣 —— 结果页 netFen 必须等于收入本身
const settle0 = rp.buildSettle([{ category: 'takeaway', amount_fen: 173456 }], []);
const raw0 = rp._settleRaw || {};
rec('L1', '结果页到手额 ≡ 收入（平台费用不再扣一次）',
  raw0.netFen === 173456 && raw0.platformFeeFen === 0 && raw0.subsidyFen === 0,
  'buildSettle 真跑 netFen=' + raw0.netFen,
  'git diff ba7bd0e result.js buildSettle 无减法式',
  'netFen/incomeFen=' + raw0.netFen + '/' + raw0.incomeFen);

console.log('===== L2 数据链路一致（前端 → 落库 → 回读 → 结果页）=====');
ip.initGroups();
const gi = ip.data.incomeGroups.findIndex((g) => g.category === 'takeaway');
ip.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gi, ridx: 0 } }, detail: { value: '1234.56' } });
ip.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gi, ridx: 1 } }, detail: { value: '500' } });
const payload = {
  shop_id: 'audit_shop', month: '2026-12',
  income_items: ip.buildItems(ip.data.incomeGroups),
  expense_items: [{ category: 'operation', name: '运营费用', sub_items: [{ sub_item: '包装耗材', amount_fen: 3000 }] }],
  direct_consume_fen: 0,
};
const v = validateInput(payload);
const twClean = (v.incomeItems || []).find((x) => x.category === 'takeaway');
const snakeOut = toSnake(v.incomeItems);          // 生产 getLedger 出参映射本体
const twOut = snakeOut.find((x) => x.category === 'takeaway');
rec('L2', 'getLedger 真实出参含大类 amount_fen（不是我上轮手造的假数据）',
  !!twOut && twOut.amount_fen === 173456 && twOut.sub_items.length === 2,
  'getLedger/index.js::toSnake 本体抽取执行 → ' + JSON.stringify(twOut),
  'saveLedger/index.js:148 落库 amount_fen=it.amountFen',
  '上轮 behavior 守卫 D 段用的是手造 [{amount_fen:173456}]');
const settleFromReal = rp.buildSettle(snakeOut, []);
rec('L2', '用真实出参喂结果页，展示值与引擎一致',
  settleFromReal.net === api.fenToYuan(173456, 2) && settleFromReal.has === true,
  'buildSettle(toSnake(validateInput(...))) = ' + settleFromReal.net,
  'api.fenToYuan(173456,2) = ' + api.fenToYuan(173456, 2));
// 元/分双向
rec('L2', '元→分→元 无损', api.yuanToFen('1234.56') === 123456 && Number(api.fenToYuan(123456, 2).replace(/,/g, '')) === 1234.56,
  'api.yuanToFen("1234.56")=' + api.yuanToFen('1234.56'), 'api.fenToYuan(123456,2)=' + api.fenToYuan(123456, 2));
// 旧格式（camelCase）回读兼容
const camelLegacy = normalizeToCamel([{ category: 'takeaway', amountFen: 8888, subItems: [] }]);
rec('L2', '旧格式 camelCase 账本仍可归一', camelLegacy[0].amountFen === 8888,
  'normalizeToCamel 本体执行 → ' + JSON.stringify(camelLegacy[0]),
  'getLedger/index.js:18-20 注释声明旧格式兼容');
// wxml 的 t.* 键 → input.js t 映射 → terms 值非空
const used = [...new Set([...inputWxml.matchAll(/\{\{\s*t\.([A-Za-z0-9_]+)/g)].map((m) => m[1]))];
const tBlock = inputJsSrc.slice(inputJsSrc.indexOf('  data: {'), inputJsSrc.indexOf('    inputMode:'));
const missing = used.filter((k) => tBlock.indexOf(k + ':') < 0);
const emptyVals = used.filter((k) => {
  const m = new RegExp(k + ':\\s*([^,\\n]+)').exec(tBlock);
  return !m;
});
rec('L2', 'input.wxml 用到的 t.* 键全部在 input.js 映射',
  missing.length === 0 && emptyVals.length === 0 && used.length > 10,
  'wxml 提取 ' + used.length + ' 个键', 'input.js t 块逐键反查',
  missing.length ? '缺 ' + missing.join(',') : '零缺失');

console.log('===== L5 文案承诺兑现（只查真正渲染的对客文案）=====');
const shownKeys = ['secTitle', 'netPh', 'netHint', 'totalAutoHint', 'boundaryNote', 'periodNote', 'foldEmpty'];
const tm = TERMS.ledger.takeawayMode || {};
const shownVals = shownKeys.map((k) => [k, tm[k]]);
const badInstruct = shownVals.filter(([k, s]) => typeof s === 'string' && /结算金额|实际到账|补录平台明细|抄「|App →/.test(s));
rec('L5', '渲染文案无「结算金额 / 实际到账 / 平台菜单」肯定指令',
  badInstruct.length === 0,
  'terms 7 个渲染键值逐条扫',
  'input.wxml 绑定表 ' + shownKeys.join('/'),
  badInstruct.length ? badInstruct.map((x) => x[0]).join(',') : '零命中');
rec('L5', '「包装耗材」费用项真存在（文案承诺有实现）',
  (TERMS.ledger.expense.find((g) => g.category === 'operation') || {}).items.indexOf('包装耗材') >= 0
  && /exp_op_packaging/.test(read('cloudfunctions/initDb/collections.js')),
  'terms.ledger.expense[operation].items', 'initDb/collections.js 种子 exp_op_packaging');
rec('L5', 'platformHints 已彻底删除（不写死导航）',
  tm.platformHints === undefined && !/tw-plat-hint/.test(inputWxml) && !/platformHints\s*\|/.test(inputJsSrc),
  'TERMS 键不存在', 'input.wxml 无 tw-plat-hint / input.js 无引用');
// 结果页渲染文案
const settleShown = ['settleTitle', 'settleIncome', 'settleNote'].map((k) => [k, TERMS.resultPage[k]]);
rec('L5', '结果页三句文案与净额口径一致',
  settleShown.every(([k, s]) => typeof s === 'string' && s.length > 0)
  && !/平台佣金|配送费|到手率/.test(TERMS.resultPage.settleNote),
  'terms.resultPage 三键', 'result.wxml 实际绑定');
rec('L5', '结果页不再渲染恒真比率 / 重复到手金额行',
  !/\{\{settle\.netRate\}\}|\{\{settle\.net\}\}/.test(resultWxml),
  'result.wxml 全文扫', 'git diff ba7bd0e 删两行');

console.log('===== L7 老板视角（独立页面桩 + 极端输入 + 旧账回读）=====');
// 折叠态：initGroups 默认 expanded=false，需确认空态提示存在且 t 映射非空
const g0 = ip.data.incomeGroups[gi];
rec('L7', '外卖组默认折叠时有空态占位（老板知道点哪）',
  g0.expanded === false && typeof TERMS.ledger.takeawayMode.foldEmpty === 'string'
  && TERMS.ledger.takeawayMode.foldEmpty.length > 0 && /twFoldEmpty/.test(inputWxml),
  'initGroups 真跑 expanded=' + g0.expanded,
  'terms.foldEmpty + wxml 绑定 twFoldEmpty');
// 只填 1 个平台
const p1 = inst(ic); p1.initGroups();
const gi1 = p1.data.incomeGroups.findIndex((g) => g.category === 'takeaway');
p1.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gi1, ridx: 2 } }, detail: { value: '88.88' } });
const items1 = p1.buildItems(p1.data.incomeGroups);
const tw1 = items1.find((x) => x.category === 'takeaway');
rec('L7', '只填 1 个平台：提交 1 行、其余空行不进云端',
  tw1.sub_items.length === 1 && tw1.sub_items[0].sub_item === platforms[2]
  && tw1.sub_items[0].amount_fen === 8888,
  'buildItems 真跑 ' + JSON.stringify(tw1),
  '独立计数：4 行里仅第 3 行有值');
// 极端输入
const EXT = ['', '-100', 'abc', '1e309', '99999999999999', '0', '0.001'];
let extBad = [];
for (const val of EXT) {
  const px = inst(ic); px.initGroups();
  const gx = px.data.incomeGroups.findIndex((g) => g.category === 'takeaway');
  px.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gx, ridx: 0 } }, detail: { value: val } });
  const itx = px.buildItems(px.data.incomeGroups);
  const twx = itx.find((x) => x.category === 'takeaway');
  const sis = (twx && twx.sub_items) || [];
  for (const si of sis) {
    if (!Number.isInteger(si.amount_fen) || si.amount_fen < 0 || !Number.isFinite(si.amount_fen)) {
      extBad.push(val + '→' + JSON.stringify(si));
    }
  }
}
rec('L7', '7 组极端输入不产生 NaN / 负数分 / Infinity 落库',
  extBad.length === 0, 'buildItems 真跑 7 组', 'amount_fen 逐行整数/非负校验',
  extBad.length ? extBad.join(' | ') : '零异常');
// 旧账回读：单行为旧形态时 expanded 会是 false —— 老板能否编辑？
const back = ip.rebuildFromItems(TERMS.ledger.income,
  [{ category: 'takeaway', name: '外卖', amount_fen: 8888 }], TERMS.ledger.incomeScope);
const bTw = back.find((x) => x.category === 'takeaway');
rec('L7', '旧账（无 sub_items 单行）回读金额不丢',
  bTw.rows.length === 1 && String(bTw.rows[0].amountYuan) === String(api.fenToYuan(8888)),
  'rebuildFromItems 真跑 → ' + JSON.stringify(bTw.rows[0]),
  'getLedger normalizeToCamel 兼容旧格式');
console.log('  ⚠️ 观察项（不自动判红）：旧单行账回读 expanded=' + bTw.expanded +
  '（false=折叠态，老板需点标题展开才能改输入框；这是 round109 折叠设计的既有行为，非本批引入）');

console.log('===== 横向排查（同族问题是否还在别处）=====');
const walk = (dir, out) => {
  for (const e of fs.readdirSync(rel(dir), { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(p, out); continue; }
    if (!/\.(wxml|js|json)$/.test(e.name)) continue;
    out.push(p);
  }
};
const faces = [];
['miniprogram', 'subpkg', 'utils'].forEach((d) => walk(d, faces));
const hits = [];
for (const f of faces) {
  const t = read(f);
  t.split(/\r?\n/).forEach((l, i) => {
    if (/^\s*(\/\/|<!--|\*)/.test(l)) return;           // 注释不算对客文案
    if (/结算金额|实际到账|补录平台明细/.test(l)) hits.push({ file: f, line: i + 1, text: l.trim().slice(0, 110) });
  });
}
// R835/engine-truth-audit §F：差异必须逐条归因，未归因的余数才是真漂移。
// ① 账单解析器的 CSV 表头列名（平台真实列名，importSalesBill 在用）⇒ 预期、非对客。
// ② i18n 单源里「没有任何 wxml 绑定」的历史遗留键 ⇒ 死文案，登记待办而非缺陷。
const wxmlBound = new Set();
for (const f of faces.filter((x) => /\.wxml$/.test(x))) {
  for (const m of read(f).matchAll(/\{\{\s*t\.([A-Za-z0-9_]+)/g)) wxmlBound.add(m[1]);
}
const attributed = [];
const unexplained = [];
for (const h of hits) {
  if (/utils\/billParse\.js$/.test(h.file)) {
    attributed.push(h.file + ':' + h.line + ' → 账单 CSV 表头列名常量（importSalesBill/service.js 消费），非对客');
    continue;
  }
  const km = /^\s*([A-Za-z0-9_]+):/.exec(h.text);
  const key = km && km[1];
  // 只认「全站 wxml 里真出现 {{t.XXX}}」；js 里有映射不算绑定（那正是死文案的特征）。
  const twKey = key ? 'tw' + key.charAt(0).toUpperCase() + key.slice(1) : '';
  const bound = !!key && (wxmlBound.has(key) || wxmlBound.has(twKey));
  if (/miniprogram\/i18n\/terms\.js/.test(h.file) && key && !bound) {
    attributed.push(h.file + ':' + h.line + ' → `' + key + '` 历史遗留键，全站 wxml 零绑定（死文案，登记待办）');
    continue;
  }
  unexplained.push(h.file + ':' + h.line + ' ' + h.text);
}
rec('L5', '全站非注释源码无「未归因」的结算/到账/补录平台明细对客残留',
  unexplained.length === 0,
  '扫描 ' + faces.length + ' 个 wxml/js/json，命中 ' + hits.length + ' 处',
  '逐条归因后余数 ' + unexplained.length + '；已归因：' + attributed.join(' ; '),
  unexplained.length ? unexplained.slice(0, 6).join(' | ') : attributed.length + ' 处全部归因');

console.log('===== L3/L4/L6 本批未触碰面（差集归因）=====');
const changed = require('child_process').execFileSync('git', ['show', '--name-only', '--format=', 'ba7bd0e'],
  { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
const authTouched = changed.filter((f) => /cloudfunctions\/.*\/index\.js$/.test(f) && !/cx_/.test(f));
// 精确判据：只看「产品隐私/配置面」。tools/ 下守卫文件名含 privacy 属测试元数据，不算产品面。
const PRODUCT_PRIVACY = /^(miniprogram\/config\/|app\.json$|project\.config\.json$|.*隐私政策.*|miniprogram\/app\.js$)/;
const privacyTouched = changed.filter((f) => PRODUCT_PRIVACY.test(f));
const guardOnly = changed.filter((f) => /privacy|隐私/.test(f) && !PRODUCT_PRIVACY.test(f));
const guardDiff = guardOnly.length ? require('child_process').execFileSync(
  'git', ['show', '--format=', '--unified=1', 'ba7bd0e', '--'].concat(guardOnly),
  { cwd: ROOT, encoding: 'utf8' }) : '';
const guardIsMetaOnly = guardOnly.length === 0 || /第\s*\d+\s*套件/.test(guardDiff);
rec('L3', '本批未改任何云函数 Controller（权限面零变动）', authTouched.length === 0,
  'git show ba7bd0e --name-only 共 ' + changed.length + ' 文件', '逐个筛 cloudfunctions/*/index.js');
rec('L4', '本批未改产品隐私/配置面（tools 守卫命中已归因）',
  privacyTouched.length === 0 && guardIsMetaOnly,
  'git show 产品面命中 ' + privacyTouched.length,
  '非产品面命中 ' + guardOnly.join(',') + '；其 diff 仅序号声明=' + guardIsMetaOnly);
rec('L6', 'ACTIVE_ENV 仍 dev、未切 prod',
  /ACTIVE_ENV:\s*'dev'/.test(read('miniprogram/config/env.js')),
  'env.js 真读', 'git show 中无 config/env.js');

const bad = rows.filter((r) => !r.ok);
console.log('\n===== 独立探针结果：' + (rows.length - bad.length) + ' 通过 / ' + bad.length + ' 红 =====');
if (bad.length) bad.forEach((b) => console.log('  ❌ ' + b.line + ' ' + b.name + ' | A=' + b.evidenceA + ' | B=' + b.evidenceB));
process.exit(bad.length ? 1 : 0);
