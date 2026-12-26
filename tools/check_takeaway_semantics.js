// tools/check_takeaway_semantics.js —— 外卖页「词不达意 / 方向相反 / 已砍估算不复活」守卫（R715 起，R976 重写）
//
// 李老师 2026-12-26 拍板（方案 B）：「成本卡给的是成本，外卖的收入只有商家实收一个来源」。
//   → 本页只做三件事：选菜/套餐（只取成本卡的单份成本）→ 填商家实收 → 这单赚多少 = 实收 − 菜品成本 − 包材成本。
//   旧设计里「用成本卡售价当外卖价」的整套（堂食价备注 / 标准单应付 / 佣金 / 配送 / 补贴 / 瀑布 / 到手率 /
//   总额法 / 外卖实付价 / 费用明细折叠）整体删除，本守卫防它复活。
//
// 守四组：
//   A · 方向词（包材 = 你买的餐盒，算成本；不再有「打包费·顾客付 / 配送费·顾客承担」这类收入项）
//   B · 菜品卡售价口径 → 已砍：页面不得出现 堂食价/外卖加价/满减/标准单应付，菜品行只显示「每份成本」
//   C · 例子占位：实收占位给出「去哪抄」；费率例子占位（commissionRatePh 等）已删
//   D · 销量导入已从本页移除（防复活）· E · t:{} 登记齐全 · X · 反恒真
//   S · 说明块视觉重量（不得回退成不透明色块）
//   R976 · 估算整套已砍 + 唯一收入入口 = 商家实收 + 反算 = requiredReceipt
//
// 运行：node tools/check_takeaway_semantics.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;
const TK = TERMS.ledger.takeaway;

const PAGE_JS = path.join(ROOT, 'subpkg/biz/takeaway/index.js');
const PAGE_WXML = path.join(ROOT, 'subpkg/biz/takeaway/index.wxml');
const SRC = fs.readFileSync(PAGE_JS, 'utf8');
const W = fs.readFileSync(PAGE_WXML, 'utf8');
const W_PLAIN = W.replace(/<!--[\s\S]*?-->/g, ' ');
const SRC_PLAIN = SRC.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
const WXSS_SRC = fs.readFileSync(path.join(ROOT, 'subpkg/biz/takeaway/index.wxss'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? '  (' + detail + ')' : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? '  (' + detail + ')' : '')); }
}

// 剥掉注释再判 —— 注释里写着旧词不算数（本仓 R708 踩过）
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

const COST_WORDS = ['成本', '你买', '你花', '支出'];
function hasAny(txt, words) {
  const s = String(txt || '');
  return words.some((w) => s.indexOf(w) >= 0);
}

console.log('\n== A · 方向词：包材（成本）不再与「打包费（收入）」成对出现 ==');
ok('A-① `packTitle`（成本）自述了成本方向', hasAny(TK.packTitle, COST_WORDS), TK.packTitle);
ok('A-② 收入侧的打包费/顾客配送费字段已整体删除（面板上不再有两个"餐盒"要老板填两次）',
  ['packFee', 'deliveryCustomer', 'packFeePh', 'deliveryCustomerPh', 'deliveryFee'].every((k) => TK[k] === undefined)
  && !/pack_fee|delivery_customer/.test(SRC_PLAIN));
ok('A-③ 旧的跨区指路句 `packNote`（指向费用明细区）已随费用明细一起删除',
  TK.packNote === undefined && W_PLAIN.indexOf('packNote') < 0);
ok('A-④ 包材区只填「你买餐盒花的钱」，标题自己说清方向，不靠备注补',
  /包材/.test(TK.packTitle) && /餐盒/.test(TK.packTitle));

console.log('\n== B · 菜品售价口径（堂食价那套已砍） ==');
ok('B-① `dishPriceNote`（堂食价/加价/满减备注）已删除', TK.dishPriceNote === undefined);
ok('B-② 页面与术语不再出现「堂食价 / 外卖加价 / 满减 / 标准单应付」',
  !/堂食价|外卖加价|满减|标准单应付/.test(W_PLAIN)
  && !/堂食价|外卖加价|满减|标准单应付/.test(SRC_PLAIN)
  && !/堂食价|外卖加价|满减|标准单应付/.test(JSON.stringify(TK)));
ok('B-③ 菜品行只显示「每份成本」（来自成本卡），挂在 wxml 上',
  W_PLAIN.indexOf('{{t.unitCostLab}}') >= 0 && W_PLAIN.indexOf('{{item.unit_cost_yuan}}') >= 0,
  TK.unitCostLab);
ok('B-④ 页面 lookup 恒返回 price_fen: 0（成本卡售价不进外卖口径）',
  /price_fen:\s*0/.test(SRC_PLAIN) && /unit_cost_fen:\s*d\.unit_cost_fen/.test(SRC_PLAIN));
ok('B-⑤ 菜品行下方有「菜品成本合计」（选完菜先看一眼成本，不用点计算）',
  /dishCostTotal/.test(W_PLAIN) && /dishCostTotalYuan/.test(SRC));

console.log('\n== C · 占位提示（去哪抄商家实收） ==');
ok('C-① 实收占位 `actualPh` 说清去哪抄（商家实收 / 预计入账），并挂到 input',
  typeof TK.actualPh === 'string' && /商家实收|预计/.test(TK.actualPh)
  && W_PLAIN.indexOf('{{t.actualPh}}') >= 0, TK.actualPh);
ok('C-② 费率例子占位（佣金/配送/补贴/打包费·顾客付）已删',
  ['commissionRatePh', 'commissionMinPh', 'commissionFixedPh', 'packFeePh', 'deliveryCustomerPh']
    .every((k) => TK[k] === undefined));
ok('C-③ 实收说明 `actualNote` 点明「不是顾客付了多少」且渲染在页面上',
  /不是顾客付了多少/.test(TK.actualNote || '') && W_PLAIN.indexOf('{{t.actualNote}}') >= 0);

console.log('\n== D · 销量导入已整体从本页移除（防复活：本页只留单均测算） ==');
ok('D-① 本页 wxml 不再有导入 tab（无 data-tab="import" / tab === import）',
  !/data-tab="import"/.test(W) && !/tab === 'import'/.test(W) && W.indexOf('t.importTab') < 0,
  '无 import tab');
ok('D-② 本页 wxml 不再有导入 UI（粘贴框 / 选文件 / 结果条 / 诊断卡）',
  W.indexOf('importPasteText') < 0 && W.indexOf('onChooseFile') < 0
  && W.indexOf('importDone') < 0 && W.indexOf('importDiagText') < 0,
  '导入 UI 已清');
ok('D-③ 本页 JS 不再有导入方法（不留死代码，orphan-handler 也不许报孤儿）',
  !/async onConfirmImport\s*\(/.test(SRC) && !/onParsePaste\s*\(/.test(SRC)
  && !/onChooseFile\s*\(/.test(SRC) && !/onCopyAiFix\s*\(/.test(SRC),
  '导入方法已清');
ok('D-④ 本页不再残留已删导入常量/解析器的引用（否则 ReferenceError）',
  SRC.indexOf('DISH_SHAPES') < 0 && SRC.indexOf('IMPORT_PLATFORM_OPTIONS') < 0
  && SRC.indexOf('parsePastedText') < 0 && SRC.indexOf('billImportOn') < 0,
  '常量/解析器引用已清');
ok('D-⑤ 本页不再声明导入态 data 字段（importShape / hintFold / importDone 等）',
  !/\bimportShape\b/.test(SRC) && !/\bhintFold\b/.test(SRC) && !/\bimportDone\b/.test(SRC),
  '导入态字段已清');
ok('D-⑥ 反恒真：旧样本含 data-tab="import" ⇒ D-① 的判据会判红',
  /data-tab="import"/.test('<view data-tab="import">{{t.importTab}}</view>') === true);

console.log('\n== E · 页面 t:{} 登记齐全（漏登记 = 真机静默空白，本仓红线） ==');
['leadNote', 'actualNote', 'resultNote', 'qtyBadTip', 'actualPh', 'calcBtn',
  'itemCostLocked', 'itemCostUnlockBtn', 'reverseResult']
  .forEach((k) => {
    ok('E · t.' + k + ' 在页面 t:{} 里登记且取到非空串',
      new RegExp('\\b' + k + ':\\s*TK\\.' + k).test(SRC) && typeof TK[k] === 'string' && TK[k].length > 0);
  });

console.log('\n== X · 反恒真（证明上面这些判据抓得住回退） ==');
ok('X-① 若收入侧退回「打包费·顾客付（元）」⇒ A-② 会判红（字段/词复活）',
  hasAny('打包费·顾客付（元）', ['顾客付']) && !hasAny('包材', COST_WORDS), '旧样本已被证伪');
ok('X-② 若成本侧退回「包材」⇒ A-① 会判红（无成本方向词）',
  !hasAny('包材', COST_WORDS), '包材');
ok('X-③ 同一句但只在注释里出现 ⇒ 剥注释后应判空（防止靠注释骗过）',
  stripComments("// dishPriceNote: '堂食价'\nconst x = 1;").indexOf('堂食价') < 0);
ok('X-④ 删掉 wxml 的实收说明渲染 ⇒ C-③ 会判红',
  W.replace('{{t.actualNote}}', '').indexOf('{{t.actualNote}}') < 0);

// ===== S · 说明块视觉重量守卫（R724j，样式不得回退成不透明色块） =====
console.log('\n== S · 说明块视觉重量（去底色、留左侧竖线、字号 ≥28rpx） ==');
const mBaseNote = /\.base-note\s*\{([^}]*)\}/.exec(WXSS_SRC);
const baseNoteRule = mBaseNote ? mBaseNote[1] : '';
ok('S-① `.base-note` 规则可解析（解析不出 = 判据失效，宁红不猜）', !!mBaseNote,
  mBaseNote ? baseNoteRule.replace(/\s+/g, ' ').slice(0, 60) + '…' : '未找到');
const mBg = /background\s*:\s*([^;]+)/.exec(baseNoteRule);
const bgVal = mBg ? mBg[1].trim() : '';
const opaqueBg = !!bgVal && bgVal !== 'transparent' && bgVal !== 'none' && bgVal !== 'initial';
ok('S-② 🔴 不得回退成不透明色块（说明文字连成色块墙，老板整段跳过）',
  !!baseNoteRule && !opaqueBg, bgVal || '(无 background)');
ok('S-③ 必须保留「这是说明」的视觉标记（左侧竖线），纯裸文字会和正文混在一起',
  /border-left\s*:\s*\d+rpx\s+solid/.test(baseNoteRule),
  (baseNoteRule.match(/border-left\s*:\s*[^;]+/) || ['(无 border-left)'])[0]);
const mFs = /font-size\s*:\s*(\d+)rpx/.exec(baseNoteRule);
ok('S-④ 字号 ≥28rpx（AD 红线下限，说明文字也不能变小来省地方）',
  !!mFs && Number(mFs[1]) >= 28, mFs ? mFs[1] + 'rpx' : '未声明');

// ===== R976 · 方案 B：砍掉估算，只留实收一条路 =====
console.log('\n== R976 · 估算整套已砍 + 唯一收入入口 = 商家实收 ==');
ok('R976-① 估算/瀑布/到手率/总额法/费用折叠整体移除（wxml/JS 无相关节点与方法）',
  !/paramsOpen|onToggleParamsFold|onToggleMore|moreOpen|more-body|waterfall|receiptRate|is_actual|profit_accrual|onSaveParams/.test(W_PLAIN + SRC_PLAIN));
ok('R976-② 估算期术语键整体删除（防被其他页悄悄接回）',
  ['modeCash', 'modeAccrual', 'modeAccrualDesc', 'moreCaliber', 'moreCaliberHint', 'commissionBaseNote',
    'commissionMode', 'commissionRate', 'commissionMin', 'commissionFixed', 'deliveryFee', 'deliverySubsidy',
    'promoFee', 'packFee', 'deliveryCustomer', 'subsidyTitle', 'subsidyUser', 'subsidyMerchant', 'payer',
    'payment', 'receiptRate', 'wfTitle', 'wfReceipt', 'revenue', 'expense', 'stdPayment', 'actualModeTip',
    'estimateNote', 'marginNote', 'marginNoteEstimate', 'accrualUnavailable', 'listedPriceLabel',
    'listedPriceNote', 'actualTooHighTip']
    .every((k) => TK[k] === undefined));
ok('R976-③ 唯一收入入口：实收必填（onCalc 里没填实收就不出数，api.say(needActualTip)）',
  /actual_receipt_fen > 0/.test(SRC_PLAIN) && /api\.say\(TK\.needActualTip\)/.test(SRC_PLAIN)
  && /actualReceiptYuan:\s*''/.test(SRC));
ok('R976-④ 结果只出四个数（实收/菜品成本/包材成本/这单赚多少），不再出标准单应付/到手率',
  ['receipt', 'dish_cost', 'pack_cost', 'profit'].every((k) => new RegExp(k + ':').test(SRC_PLAIN))
  && !/payment_fen/.test(SRC_PLAIN));
ok('R976-⑤ 反算改用 requiredReceipt（实收口径逆运算），不再调 reverseListedPrice',
  /requiredReceipt\(/.test(SRC_PLAIN) && !/reverseListedPrice/.test(SRC_PLAIN)
  && W_PLAIN.indexOf('{{t.reverseResult}}') >= 0);
ok('R976-⑥ 会计/行业术语不上屏：到手率 / 总额法 / 毛利率 / 标准单 不再出现在本页术语',
  !/到手率|总额法|毛利率|标准单/.test(JSON.stringify(TK)));

console.log('\n============================================================');
console.log('===== 外卖页语义守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
