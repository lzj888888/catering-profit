// R926o：前后端日期归一"真差异"守卫
// 前端 normDate（粘贴预览）与云端 normalizeDate（导入门禁）对合法日期必须逐条一致；
// 非法输入两者语义不同（前端返 '' 让该行报错 / 云端原样交门禁拦）——效果等价，白名单不判差异。
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const FE = require(path.join(ROOT, 'utils/pasteParser.js')).normDate;
const SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/service.js'), 'utf8');
function ex(n) { const m = SRC.match(new RegExp('function ' + n + '\\([^)]*\\)[\\s\\S]*?\\n}')); if (!m) throw new Error('抽不到 ' + n); return m[0]; }
const BE = new Function(SRC.match(/const RANGE_LINK = [^;]+;/)[0] + '\n' + ex('isDateRangeLike') + '\n' + ex('normalizeDate') + '\nreturn normalizeDate;')();

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
console.log('===== R926o 前后端日期真差异守卫 =====');

// 合法日期：必须逐条一致
const VALID = ['20260910', '2026-09-10', '2026/9/1', '2026.09.10', '2026-09-10 12:00', '20260910abc', '2026-1-1', '2026-02-30', '  2026-09-10  ', ''];
VALID.forEach((v) => ok('合法/空 ' + JSON.stringify(v) + ' 前后端一致', FE(v) === BE(v), '前端=' + JSON.stringify(FE(v)) + ' 云端=' + JSON.stringify(BE(v))));

// 区间日期：绝不静默截取首日（前端必须原样返回，交预览报错）
// 数字区间必须原样（否则会截首日）；中文"X月X日-X月X日"前端直接拒绝（返''），归到下方非法组，效果等价。
['2026-06-12~2026-07-15'].forEach((v) =>
  ok('区间 ' + JSON.stringify(v) + ' 不截取首日', FE(v) === v, '前端=' + JSON.stringify(FE(v))));

// 非法输入：前端返回 ''（更严），云端原样——效果等价，判"前端必须拒绝"
const INVALID = ['2026091', '202609101', '2026-13-40', 'abc', '6月12日-7月15日'];
INVALID.forEach((v) => ok('非法 ' + JSON.stringify(v) + ' 前端拒绝', FE(v) === '', '前端=' + JSON.stringify(FE(v))));

// 反恒真：喂一个"把区间截首日"的坏 normDate，判据必须不通过
const badFE = (s) => { const m = String(s).match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); return m ? m[0] : ''; };
ok('反恒真：坏实现把区间截首日 ⇒ 判据不通过', badFE('2026-06-12~2026-07-15') !== '2026-06-12~2026-07-15');

// 🔴 R976（方案 B）：外卖页砍掉「按费率估算」，只留实收一条路 —— 估算口径文案必须整体消失（防复活）
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.ledger.takeaway;
const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.wxml'), 'utf8');
ok('R976 估算口径文案已删（marginNote / marginNoteEstimate / estimateNote / actualModeTip / accrualUnavailable 均为 undefined）',
  ['marginNote', 'marginNoteEstimate', 'estimateNote', 'actualModeTip', 'accrualUnavailable', 'modeAccrual', 'moreCaliber']
    .every((k) => TERMS[k] === undefined));
ok('R976 wxml 不再渲染估算分支（无 !is_actual / marginNoteEstimate / estimateNote）',
  WXML.indexOf('is_actual') < 0 && WXML.indexOf('marginNoteEstimate') < 0 && WXML.indexOf('estimateNote') < 0);
ok('反恒真：旧术语表样本里出现 marginNoteEstimate ⇒ 判据不通过（证明上面不是恒真）',
  !(['marginNote', 'marginNoteEstimate', 'estimateNote'].every((k) => ({ marginNote: 'x' })[k] === undefined)));

// 🔴 R976：buildOrder 只传菜品/包材/商家实收（不含估算的佣金率/售价等参数）
const PAGE = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.js'), 'utf8');
const bo = PAGE.slice(PAGE.indexOf('buildOrder() {'), PAGE.indexOf('lookup(id) {'));
ok('buildOrder 只传菜品/包材/实收（不含 paramsOpen / commission_rate / listed_price / 补贴）',
  bo.indexOf('paramsOpen') < 0 && bo.indexOf('actual_receipt_fen') >= 0
  && bo.indexOf('commission_rate') < 0 && bo.indexOf('listed_price') < 0 && bo.indexOf('s_merchant') < 0);

// 🔴 R926p（独立审计待办3）：0销售额行（真实美团表赠品SKU）不静默收下
const PV = require(path.join(ROOT, 'utils/pasteParser.js'));
const mx = PV.parsePastedText('日期\t商品名称\t销量\t销售额\n2026-09-10\t赠品汤\t3\t0\n2026-09-10\t红烧肉\t2\t40');
const vr = PV.validateRows(mx, { nameIdx: 1, qtyIdx: 2, amountIdx: 3, dateIdx: 0 });
ok('零金额行统计（赠品3份/0元）', vr.stats.zeroAmount === 1 && vr.stats.rows === 2,
  'zeroAmount=' + vr.stats.zeroAmount + ' rows=' + vr.stats.rows);
ok('零金额行不被剔除（确实卖了份数）', vr.valid.some((r) => r.name === '赠品汤' && r.qty === 3));
ok('反恒真：无零金额行时统计为0',
  PV.validateRows(PV.parsePastedText('日期\t商品名称\t销量\t销售额\n2026-09-10\t红烧肉\t2\t40'),
    { nameIdx: 1, qtyIdx: 2, amountIdx: 3, dateIdx: 0 }).stats.zeroAmount === 0);

// 🔴 R976（方案 B）：dishPriceNote（堂食价/加价/满减那套估算备注）已整体删除，不得复活
ok('R976：dishPriceNote / listedPrice* / stdPayment / payment 等估算期术语已删除',
  ['dishPriceNote', 'listedPriceLabel', 'listedPricePh', 'listedPriceNote', 'stdPayment',
    'payment', 'receiptRate', 'wfTitle'].every((k) => TERMS[k] === undefined)
  && WXML.replace(/<!--[\s\S]*?-->/g, '').indexOf('dishPriceNote') < 0
  && WXML.replace(/<!--[\s\S]*?-->/g, '').indexOf('堂食价') < 0);

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
