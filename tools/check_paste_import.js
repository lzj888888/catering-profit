// tools/check_paste_import.js —— R885 · 粘贴导入「文本→矩阵→校验→云函数解析」真跑守卫
//
// 为什么要有：粘贴导入是本轮新建的通道（AI 转标准文本→主动粘贴，绕开"文件必须进微信"）。
//   它若列错位/合计行没滤/日期没归一，会静默错账。本守卫真跑 pasteParser + 云函数解析器，
//   并与云端 isTotalRow/normDate 对拍（前端副本 vs 云端单源口径一致）。
//
// 判据组：
//   A 文本→矩阵（制表符/连续空格/千分位/全角数字）
//   B 列语义识别（销量/销售额调换也能定位）
//   C 6 类校验（表头/合计/日期/必填/数值/统计）
//   D 前后端口径对拍（isTotalRow）
//   E 云函数 paste_import 全链路真跑（预览 + 落库不翻倍）
//   F 变异回灌（抹掉合计过滤必须转红）
// 运行：node tools/check_paste_import.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');

  // xlsx 兜底：门禁环境无 NODE_PATH，但 require service.js 时它顶层 require('xlsx')。
  // 必须在 require service.js **之前**装钩子（与 R883 import-takeaway 守卫同款）。
  const WS = process.env.B3_XLSX_WS || 'C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules';
  let XLSX_LIB = null;
  for (const p of [path.join(ROOT, 'node_modules', 'xlsx'), path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'node_modules', 'xlsx'), path.join(WS, 'xlsx')]) {
    try { const m = require(p); if (m && m.utils && m.utils.book_new) { XLSX_LIB = m; break; } } catch (e) { /* next */ }
  }
  const _origLoadTop = Module._load;
  Module._load = function (req) {
    if (req === 'xlsx' && XLSX_LIB) return XLSX_LIB;
    return _origLoadTop.apply(this, arguments);
  };

  const P = require(path.join(ROOT, 'utils', 'pasteParser.js'));
  const S = require(path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'service.js'));

  let pass = 0, failN = 0;
  const check = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); } else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); } };

  console.log('\n===== A · 文本→矩阵 =====');
  const txt = '日期\t商品名称\t销量\t销售额\n2026-09-07\t耙牛肉\t30\t1,280\n2026-09-07\t小面\t60\t300\n\t合计\t90\t1,580';
  const m = P.parsePastedText(txt);
  check('A1 制表符分列，4 行', m.length === 4 && m[0].length === 4, JSON.stringify(m[0]));
  check('A2 千分位 1,280 → 1280', m[1][3] === '1280', m[1][3]);
  const m2 = P.parsePastedText('宫保鸡丁  28\n鱼香肉丝  32');
  check('A3 连续空格切列（菜名内单空格不被切碎）', m2[0][0] === '宫保鸡丁' && m2[0][1] === '28', JSON.stringify(m2[0]));
  check('A4 全角数字归一', P.cleanCell('１２３') === '123', P.cleanCell('１２３'));

  console.log('\n===== B · 列语义识别（防同列数错位）=====');
  const cols = P.detectColumnsByHeader(['日期', '商品名称', '销售额', '销量']);
  check('B1 销量/销售额调换也能定位', cols.qty === 3 && cols.amount === 2, JSON.stringify(cols));
  const cols2 = P.detectColumnsByHeader(['营业日期', '菜品名称', '销售数量', '商品销售额']);
  check('B2 别名（营业日期/菜品名称/销售数量）能识别', cols2.date === 0 && cols2.name === 1 && cols2.qty === 2 && cols2.amount === 3, JSON.stringify(cols2));

  console.log('\n===== C · 6 类校验 =====');
  check('C1 日期归一 2026-9-7 → 2026-09-07', P.normDate('2026-9-7') === '2026-09-07');
  check('C2 日期归一 2026/09/07 → 2026-09-07', P.normDate('2026/09/07') === '2026-09-07');
  check('C3 乱日期「1月5日」返回空（要标红）', P.normDate('1月5日') === '');
  const r = P.validateRows(m, { dateIdx: 0, nameIdx: 1, qtyIdx: 2, amountIdx: 3 });
  check('C4 表头+合计都跳过（零误报）', r.stats.skipped === 2 && r.stats.errors === 0, JSON.stringify(r.stats));
  check('C5 2 道真菜进 valid', r.valid.length === 2, r.valid.map((x) => x.name).join(','));
  check('C6 金额元→分正确', r.valid[0].amountFen === 128000 && r.valid[1].amountFen === 30000);
  const bad = P.validateRows([['2026-09-07', '耙牛肉', 'abc', '300']], { dateIdx: 0, nameIdx: 1, qtyIdx: 2, amountIdx: 3 });
  check('C7 销量非数字 → 报错且不进数据', bad.valid.length === 0 && bad.errors.length === 1, JSON.stringify(bad.errors));
  const badDate = P.validateRows([['1月5日', '耙牛肉', 30, 300]], { dateIdx: 0, nameIdx: 1, qtyIdx: 2, amountIdx: 3 });
  check('C8 日期无法识别 → 报错且不进数据', badDate.valid.length === 0 && badDate.errors.length === 1);

  console.log('\n===== D · 前后端口径对拍（isTotalRow）=====');
  for (const n of ['合计', '小计', '总计', '合计（12项）', '合计套餐', '红烧肉', '']) {
    check('D ' + JSON.stringify(n) + ' 前后端一致', P.isTotalRow(n) === S.isTotalRow(n), '前端=' + P.isTotalRow(n) + ' 云端=' + S.isTotalRow(n));
  }

  console.log('\n===== E · 云函数解析器真跑（paste 矩阵喂现有解析器）=====');
  const rows = [['日期', '商品名称', '销量', '销售额']].concat(r.valid.map((x) => [x.date, x.name, String(x.qty), String(x.amountFen / 100)]));
  const parsed = S.parseDishSalesC(rows, { platform: 'pos' });
  const names = [];
  parsed.groups.forEach((g) => g.rows.forEach((x) => names.push(x.dishKey)));
  check('E1 云函数解析器吃 paste 矩阵成功', names.length === 2, names.join(','));
  check('E2 合计行没混进去', names.indexOf('合计') < 0);
  check('E3 菜名正确', names.indexOf('耙牛肉') >= 0 && names.indexOf('小面') >= 0);
  check('E4 DSI-1 七列也能解析（paste 支持的标准格式）', (() => {
    const dsi = require(path.join(ROOT, 'cloudfunctions', 'importSalesBill', 'dsi1.js'));
    const out = dsi.parse([
      ['日期', '渠道', '平台', '商品名称', '销量', '销售额', '备注'],
      ['2026-09-07', '堂食', '', '耙牛肉', 30, 300, ''],
      ['', '堂食', '', '合计', 90, 600, ''],
    ]);
    return out.ok && out.rows.length === 1 && out.rows[0].name === '耙牛肉';
  })());

  console.log('\n===== F · 变异回灌（判据有牙）=====');
  const fs = require('fs');
  const PPATH = path.join(ROOT, 'utils', 'pasteParser.js');
  const src = fs.readFileSync(PPATH, 'utf8');
  const anchor = "    if (isHeaderRow || isNoiseLine(cells.join('\\t')) || isTotalRow(name) || !name) { skipped++; return; }";
  check('F0 合计过滤锚点唯一存在', src.indexOf(anchor) >= 0);
  const mutant = src.replace(anchor, "    if (!name) { skipped++; return; }");
  const tmp = path.join(ROOT, 'utils', '_r885_mutant_pasteParser.js');
  fs.writeFileSync(tmp, mutant, 'utf8');
  let mutOk = false;
  try {
    const MP = require(tmp);
    // ⚠️ 用「合计行带合法日期」的样本 —— 否则合计行会被日期校验拦下，
    //    哪怕抹掉了合计过滤也进不了 valid，变异回灌就假红（判据没牙的假象）。
    const withDate = MP.parsePastedText('日期\t商品名称\t销量\t销售额\n2026-09-07\t耙牛肉\t30\t300\n2026-09-07\t合计\t90\t600');
    const mr = MP.validateRows(withDate, { dateIdx: 0, nameIdx: 1, qtyIdx: 2, amountIdx: 3 });
    mutOk = mr.valid.some((x) => x.name === '合计');
  } catch (e) { mutOk = false; }
  try { delete require.cache[require.resolve(tmp)]; } catch (e) { /* ignore */ }
  try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
  check('F1 抹掉表头/合计过滤后，「合计」混进 valid（判据有牙）', mutOk === true);

  // 🔴 R913r：一次导入上限必须容得下「200 道菜 × 31 天 = 6200 行」——
  //   原来 5000 行，老板导整月大菜单表会被直接拒（提示「请分批粘贴」，手机上分批是灾难）。
  //   这里只钉**源码里的上限字面量**与**切片上限**都不许退回 5000。
  const billSrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/index.js'), 'utf8');
  const capM = billSrc.match(/raw\.rows\.length > (\d+)/);
  const sliceM = billSrc.match(/raw\.rows\.slice\(0, (\d+)\)/);
  const cap = capM ? Number(capM[1]) : 0;
  const sliceCap = sliceM ? Number(sliceM[1]) : 0;
  check('G1 行数上限 ≥ 6200（200 道菜 × 31 天得导得进来）', cap >= 6200, '上限=' + cap);
  check('G2 切片上限与校验上限一致（不许校验放行、切片又截断）', sliceCap === cap, '切片=' + sliceCap + ' / 上限=' + cap);

  // 🔴 R913y（三司会诊 P0）：区间汇总表不许被 normalizeDate 截成单日 ——
  //   原来「2026-06-12~2026-07-15」会变成 2026-06-12 ⇒ 30 天的量记到 1 天（静默算错，门禁也拦不到）。
  {
    const src2 = fs.readFileSync(path.join(ROOT, 'cloudfunctions/importSalesBill/service.js'), 'utf8');
    const m1 = src2.match(/const RANGE_LINK[\s\S]*?^function isDateRangeLike\(v\) \{[\s\S]*?^\}/m);
    const m2 = src2.match(/^function normalizeDate\(v\) \{[\s\S]*?^\}/m);
    let isRange = null, nd = null;
    if (m1 && m2) {
      const mod = new Function(m1[0] + '\n' + m2[0] + '\nreturn { isDateRangeLike, normalizeDate };')();
      isRange = mod.isDateRangeLike; nd = mod.normalizeDate;
    }
    check('G3 区间表被识别（含 ~ / 至 / 中文月日）',
      !!isRange && isRange('2026-06-12~2026-07-15') === true && isRange('7月1日至7月15日') === true
        && isRange('6月12日-7月15日') === true);
    check('G4 🔴 区间表归一后不被截成单日（防「30 天量记到 1 天」）',
      !!nd && nd('2026-06-12~2026-07-15') === '2026-06-12~2026-07-15',
      nd ? nd('2026-06-12~2026-07-15') : '(抽不到函数)');
    check('G5 单日不被误判成区间（防误拦正常表）',
      !!isRange && isRange('2026-06-12') === false && isRange('20260612') === false && isRange('6月12日') === false);

  // 🔴 R913z（李老师：表头名称在不同表格里可能不一致）：别名扩充后
  //   ① 老板真实写法（品名/菜名/产品名称/份数/营业额…）必须认得出
  //   ② 不能把费用表/库存表/营收日报误吞成菜品销售表（这是扩别名最大的风险）
  {
    const Module2 = require('module');
    const origLoad = Module2._load;
    Module2._load = function (req) { if (req === 'xlsx') return { read: () => ({}), utils: {} }; return origLoad.apply(this, arguments); };
    let svc = null;
    try { svc = require(path.join(ROOT, 'cloudfunctions/importSalesBill/service.js')); } catch (e) { svc = null; }
    Module2._load = origLoad;
    const mx = (hdr) => ({ sheets: { s: { rows: [hdr, [], hdr] } } });
    const C = svc ? svc.DISH_SHAPES.C : null;
    const shapeOf = (hdr) => (svc ? svc.detectDishMatrix(mx(hdr)).shape : null);
    check('G6 表头变体识别：品名/菜名/产品名称 三种写法都认成菜品销售表',
      !!svc && shapeOf(['日期', '品名', '销量', '总销售额']) === C
        && shapeOf(['日期', '菜名', '销售量', '营业额']) === C
        && shapeOf(['日期', '产品名称', '份数', '销售金额']) === C);
    check('G7 别名不许误吞：费用表 / 库存表 / 营收日报 都不能被认成菜品销售表',
      !!svc && shapeOf(['日期', '费用类型', '金额']) !== C
        && shapeOf(['日期', '原料', '数量', '单价']) !== C
        && shapeOf(['日期', '班次', '现金', '微信']) !== C);
    check('G8 原标准列名不回归', !!svc && shapeOf(['日期', '商品名称', '销量', '销售额']) === C);

    // 🔴 R913ad（李老师：「有的菜单没分凉菜热菜」「品名/菜名/产品名称叫法不一致」）：
    //   老板自己做的表（4 列：日期/品名/销量/销售额）必须能读进来。
    //   形态 A 是硬编码列位，救不了这种表 ⇒ 新增通用形态 G，按列名定位。
    //   判据靠 platform（前端显式传的 pos），因为别名归一后堂食表与外卖表头长得一样。
    const mx2 = (rows) => ({ sheets: { s: { rows } } });
    const boss = [['日期', '品名', '销量', '销售额'],
      ['2026-12-01', '红烧肉', '30', '990'], ['2026-12-01', '拍黄瓜', '50', '600']];
    const G = svc ? svc.DISH_SHAPES.G : null;
    const shapeDeep = (rows, pf) => (svc ? svc.detectDishMatrix(mx2(rows), pf).shape : null);

    check('G9 通用表：老板自己的 4 列表在堂食语境下认成 G（不再要求收取银机那种固定排布）',
      !!svc && shapeDeep(boss, 'pos') === G, String(shapeDeep(boss, 'pos')));
    check('G10 同一张表在外卖语境下仍认成 C（不许因为加 G 而抢走外卖表）',
      !!svc && shapeDeep(boss, 'meituan') === C, String(shapeDeep(boss, 'meituan')));

    // 真解析一遍：必须取出 2 行、红烧肉 30 份 / 990 元（不是 0 —— 0 就是落回了硬编码列位）
    let gRows = [];
    if (svc && shapeDeep(boss, 'pos') === G) {
      const r = svc.parseDishSalesC(boss, { platform: 'pos' });
      gRows = (r.groups || []).reduce((a, g) => a.concat(g.rows || []), []);
    }
    const hong = gRows.find((x) => String(x.name).indexOf('红烧肉') >= 0);
    check('G11 通用表真解析：红烧肉 30 份 / 990 元（若是 0 说明落回了硬编码列位）',
      !!hong && Number(hong.qty) === 30 && Number(hong.amountFen) === 99000,
      hong ? ('qty=' + hong.qty + ' amountFen=' + hong.amountFen) : '(没解析出行)');

    check('G12 通用表不许误吞：库存表 / 费用表 / 营收日报都不能认成 G',
      !!svc && shapeDeep([['日期', '原料', '数量', '单价']], 'pos') !== G
        && shapeDeep([['日期', '费用类型', '金额']], 'pos') !== G
        && shapeDeep([['日期', '班次', '现金', '微信']], 'pos') !== G);
  }
  }

  console.log('\n===== R885 粘贴导入守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})();
