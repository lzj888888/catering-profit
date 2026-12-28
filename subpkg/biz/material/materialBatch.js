// subpkg/biz/material/materialBatch.js —— 原料批量录入「粘贴 → 原料行」的**纯函数**层（round204）
//
// 为什么单独抽一层（而不写在页面里）：
//   ① 解析器是这次新能力的**全部正确性所在** —— 分隔符、表头、列序、缺列、非法单位、计数族换算
//      全在这里判对错；写进 `onLoad` 里就只能靠真机点（真机一次只能测一种粘贴形态）。
//   ② 本仓既有定式（R150 的 specDerive / R151 的 units / M3.17 的 takeawayDerive）：
//      计算逻辑下沉成**无 wx 依赖的纯函数**，守卫直接 `require` 实跑 ⇒ 判据是行为、不是 grep。
//
// ⚠️ 引擎红线：本文件**不算成本**。净料单位成本由云侧 `netUnitCostWan` 算，这里只负责把
//   「老板手抄的一行」整理成 `saveMaterial` 认得的入参（元→分、换算系数、出成率）。
// ⚠️ 单位口径一律取 `utils/units.js` 单源：本文件**不抄第二份**倍率表，也不自己造默认单位词
//   （默认采购单位由调用方从 `TERMS.card.matUnitDefault` 传入）。
// 🔴 与 edit.js 同一条纪律：计数族（个/只/条/瓶/包/份/箱/桶/件）**没有通用换算**，
//   `units.suggestConvert()` 对它们返回 null ⇒ 本文件**不许瞎猜**，直接判「需填换算系数」要求老板填。

const units = require('../../../utils/units.js');

// 数字形态（允许负号与小数；不允许「12元」这种带单位的串 —— 那是另一回事，判错比猜对安全）
function isNumLike(s) {
  const v = String(s == null ? '' : s).trim();
  return /^-?\d+(\.\d+)?$/.test(v);
}

// 🔴 R705：「这一格是不是合法采购单位」—— 区分「第 3 列是单位」还是「第 3 列是钱」。
//   单位池单源取 utils/units.js，本文件不抄第二份。
function isUnitWord(s) {
  return units.PURCHASE_UNITS.indexOf(String(s == null ? '' : s).trim()) >= 0;
}

// 一行 → 列数组。分隔符优先级：**Tab（Excel 复制）> 逗号 > 分号 > 两个以上空格**。
//   ⚠️ 单空格**默认不拆**：原料名里本来就有空格（「耙 牛肉」）。只有当「首段之后的段全是数字」时
//      才按单空格拆 —— 那几乎只可能是手打的「炸鸡腿 18.5」这类速记。
function splitRow(line) {
  const s = String(line == null ? '' : line).replace(/\r/g, '');
  if (!s.trim()) return null;
  if (s.indexOf('\t') >= 0) return s.split('\t').map((x) => x.trim());
  if (/[,，]/.test(s)) return s.split(/[,，]/).map((x) => x.trim());
  if (/[;；]/.test(s)) return s.split(/[;；]/).map((x) => x.trim());
  // 🔴 R896e（全维度桩测发现）：竖线分隔 —— Markdown 表格、部分 ERP/生鲜平台导出都是 `|` 分隔。
  //   改前不认 ⇒ 整行落进「按空白切」分支 ⇒ 名字变成「巴沙鱼|箱装|件|195|…」整串，导进去是垃圾。
  //   ⚠️ 只在**真的成表**时切（≥2 根竖线），避免把名称里的单个 `|` 误当分隔。
  if ((s.match(/\|/g) || []).length >= 2) {
    return s.split('|').map((x) => x.trim()).filter((x, i, arr) => !(i === 0 && x === '') && !(i === arr.length - 1 && x === ''));
  }
  const parts = s.trim().split(/\s+/);
  if (parts.length >= 2 && parts.slice(1).every(isNumLike)) return parts;
  const wide = s.trim().split(/\s{2,}/).map((x) => x.trim());
  return wide.length >= 2 ? wide : parts;
}

// 表头行识别：必须「名称类 + 价格类」同时在场。
//   （只认名称类会把「炸鸡腿 名称待定」误当表头 ⇒ 丢一条真数据，比不识别更坏）
// 🔴 R896e（全维度桩测发现）：改前这里用**另一套正则** HEAD_NAME_RE / HEAD_PRICE_RE，
//   与下方 HEAD_KEYS 是**两份词表** ⇒ 已漂移：HEAD_KEYS.price 认「进货价/成本价」，
//   而 HEAD_PRICE_RE 只认「进价」⇒ 表头写「进货价」时 isHeaderRow 判 false、映射直接不启用，
//   又退回按固定位置读（正是那个 11000 倍静默错的老路）。
//   ⇒ 现在单源：直接看 matchField 有没有命中 name 和 price，词表只留一份。
// 🔴 R896e 补：销售表的「售价/销售额/销量/销售数量」不在原料价格词表里（不该映射成原料单价），
//   但表头识别必须认它们 —— 否则销售表表头会被当数据行解析（素材守卫 E-③ 就是这条）。
const HEAD_SALES_RE = /销售额|销量|销售数量|销售金额|份数/i;
function isHeaderRow(cells) {
  const fields = (cells || []).map((c) => matchField(c));
  const hasName = fields.indexOf('name') >= 0;
  // 价格侧要分两种：
  //   · 原料表的价格列（单价/进价/成本价…）⇒ matchField 给 price
  //   · 销售表的价格/数量列（售价/销售额/销量/销售数量）⇒ 不该映射成原料单价，
  //     但**必须**让表头被认出来（否则销售表表头会被当一条原料，正是 E-③ 那条回归）。
  const hasSalesCol = (cells || []).some((c) => HEAD_SALES_RE.test(String(c == null ? '' : c)));
  const hasPrice = fields.indexOf('price') >= 0 || hasSalesCol;
  return hasName && hasPrice;
}

// 🔴 R896e（改动3，本轮最关键）：表头用来**对齐列**，不再只是跳过。
//
// 为什么必须做（实测）：表头 `品名 规格 单位 每件克重 单价 出成率` + 数据 `巴沙鱼 箱装 件 20000 195 95`
//   改前按固定位置读 ⇒ 价=20000、换算=195 ⇒ 净料 107.96 元/克（应为 0.0103），**差 11000 倍、ok=true 零报错**。
//
// 三家一致的设计（都采纳）：
//   · 扫前 3 行找表头（第 1 行常是"XX餐厅采购表"）
//   · 关键词分优先级：精确 > 前缀 > 包含；**同列多命中/同字段多命中 ⇒ 整体回退**（认错比不认更糟）
//   · 必填字段（名称/单位/单价/换算/出成率）必须全匹配才启用；规格/分类可缺
//   · 映射后**合理性验算**（单价列应为正数、出成率列应在 0~100）⇒ 不符则回退
const HEAD_KEYS = {
  name: ['名称', '品名', '原料名', '材料名', '原料', '材料', '商品名', '菜品名'],
  brand_spec: ['规格', '品牌', '包装', '规格型号', '型号'],
  purchase_unit: ['采购单位', '单位', '计价单位'],
  price: ['单价', '价格', '进价', '采购价', '报价', '成本价', '进货价'],
  convert: ['每采购单位数量', '换算系数', '换算', '克重', '每件克重', '包装克重', '净重', '内容量', '单重'],
  // ⚠️ 键名必须与 buildColumnMap 的 need 数组 / pickColumns 的读取名**完全一致**（本轮踩过：写成 yield 导致永远匹配不上）
  yield_rate: ['出成率', '净料率', '成品率', '出料率'],
  // 🔴 R1007：导出模板的「规格单位」列（kg/克/ml）是换算的配套列，必须读进来与「每采购单位数量」拼成「20kg」；
  //   此前被当只读列忽略 ⇒ 模板里「20 | kg」被读成纯数字 20，计数族按「20个」默认不勾、净料价差 1000 倍。
  base_unit: ['规格单位', '换算单位', '基准单位', '基本单位'],
  category: ['分类', '类别'],
};
// 关键词 → 字段。**按长度倒序**匹配（"每件克重"先于"克重"，"采购单位"先于"单位"），防短词抢占。
const HEAD_TOKENS = (() => {
  const out = [];
  for (const field of Object.keys(HEAD_KEYS)) {
    for (const kw of HEAD_KEYS[field]) out.push({ field, kw });
  }
  return out.sort((a, b) => b.kw.length - a.kw.length);
})();

// 🔴 R1007（真实导出表回导审计抓到的 P0）：导出模板 9 列中「原料ID（勿改）」「净料成本(元/规格单位)」
//   「规格单位」三列是只读/配套列，却分别命中 name / brand_spec ⇒ 与「原料名称」「规格」撞车，
//   导致 buildColumnMap 判定「同字段多列」整体回退，按固定位置读 ⇒ 导出的表自己导回来全表错乱。
//   这里显式排除只读/派生列（确定性排除，不猜），并剥离括号里的单位说明（「单价(元/采购单位)」→「单价」）。
const META_HEAD_RE = /(?:^|[（(])?(?:原料)?id(?:[）)]|$)|编号|勿改|净料成本/i;
function matchField(cell) {
  const s0 = String(cell == null ? '' : cell).normalize('NFKC').toLowerCase();
  if (META_HEAD_RE.test(s0)) return '';
  const s = s0.replace(/[（(][^）)]*[）)]/g, '').replace(/\s/g, '');
  if (!s) return '';
  for (const t of HEAD_TOKENS) {
    if (s === t.kw.toLowerCase()) return t.field;          // 精确
  }
  for (const t of HEAD_TOKENS) {
    if (s.indexOf(t.kw.toLowerCase()) === 0) return t.field; // 前缀
  }
  for (const t of HEAD_TOKENS) {
    if (s.indexOf(t.kw.toLowerCase()) >= 0) return t.field;  // 包含
  }
  return '';
}

/**
 * 表头 → 列映射。返回 { map } 或 { map: null, reason }（null ⇒ 回退固定位置）。
 *   map = { name: i, brand_spec: i, purchase_unit: i, price: i, convert: i, yield_rate: i, category: i }
 */
function buildColumnMap(cells) {
  const map = {};
  for (let i = 0; i < cells.length; i++) {
    const f = matchField(cells[i]);
    if (!f) continue;
    // 同一字段命中两列 ⇒ 无法判断哪列是真的 ⇒ 整体回退（认错列比不认更糟）
    //   实测样本：`原料名称 | 原料分类 | …` 两列都命中 name
    if (map[f] != null) return { map: null, reason: '同字段多列：' + f };
    // ⚠️ 「同列多字段」不可能发生：matchField 只返回**优先级最高的一个**字段
    //   （精确 > 前缀 > 包含，词长倒序），冲突在那一层已消解。故此处不设死分支。
    map[f] = i;
  }
  // 必填：名称/采购单位/单价/换算/出成率（规格、分类可缺）
  const need = ['name', 'purchase_unit', 'price', 'convert', 'yield_rate'];
  const missing = need.filter((k) => map[k] == null);
  if (missing.length) return { map: null, reason: '缺必填列：' + missing.join('/') };
  return { map };
}


// 列 → 字段。**两套列序**（都是老板真实会写出来的）：
//   ① 位置语义（Excel 标准 6 列）：名称 | 规格/品牌 | 采购单位 | 采购单价(元) | 换算系数 | 出成率(%)
//   ② 速记（2~3 列）：名称 | 采购单价(元) [| 采购单位]
//   判别：第 2 列是数字 **且**（总列数 ≤3 或 第 4 列为空）⇒ 走 ②。
//   否则一律走 ① —— 「箱装24」这种规格串不是数字，不会误判。
// 🔴 R896（三家一致 B+C）：① 扩到 7 列，第 7 列 = 分类（可选）。
//   不改前 6 列的位置语义 ⇒ 老表照旧能用（守卫 A 组回归）。
const FIELD = { NAME: 0, BRAND: 1, UNIT: 2, PRICE: 3, CONV: 4, YIELD: 5, CATEGORY: 6 };

// 🔴 R896：分类中文 → 枚举。**只认确定的写法**，认不出就判红（不猜、不静默落 other）。
//   为什么不做模糊匹配：豆包/功夫一致反对"猜分类"——同一原料在不同业态归类不同
//   （腐竹在华南算干货、木耳在东北算干货、鸡蛋在烘焙算原料），猜错会静默污染分品类核算。
//   映射表本身是"老板写的就是这个词"的等值翻译，不是猜测。
const CATEGORY_ALIAS = {
  '肉类': 'meat', '肉': 'meat', '荤': 'meat', '荤菜': 'meat', 'meat': 'meat',
  '蔬菜': 'veg', '菜': 'veg', '素': 'veg', '素菜': 'veg', '果蔬': 'veg', 'veg': 'veg',
  '干货': 'dry', '干': 'dry', '粮油': 'dry', '米面': 'dry', 'dry': 'dry',
  '调味': 'season', '调料': 'season', '调味品': 'season', 'season': 'season',
  '包材': 'pack', '包装': 'pack', '耗材': 'pack', 'pack': 'pack',
  '其他': 'other', '其它': 'other', 'other': 'other',
};
// 供 UI 与守卫复用的合法中文类名（顺序固定，与 CATEGORY_ALIAS 的键一一对应到 6 类）
const CATEGORY_LABELS_CN = ['肉类', '蔬菜', '干货', '调味', '包材', '其他'];

/**
 * 分类串 → 枚举。返回 { value } 或 { error }。
 * 🔴 空串 ⇒ { value: '' }（交给调用方的「本批默认分类」兜底，本函数不擅自填 other）。
 */
function parseCategory(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { value: '' };
  const hit = CATEGORY_ALIAS[s] || CATEGORY_ALIAS[s.toLowerCase()];
  if (hit) return { value: hit };
  return { error: '分类不在可选池：' + s + '（' + CATEGORY_LABELS_CN.join('/') + '）' };
}


function pickColumns(cells, colMap) {
  const c = (cells || []).map((x) => String(x == null ? '' : x).trim());
  // 🔴 R896e（改动3）：有表头映射 ⇒ 按映射读，不再走位置语义/速记形态。
  //   这是「表头写了每件克重却按单价读」那个 11000 倍静默错误的修复点。
  if (colMap) {
    const rawConv = colMap.convert != null ? c[colMap.convert] : '';
    const baseUnit = colMap.base_unit != null ? c[colMap.base_unit] : '';
    // 🔴 R1007：模板「每采购单位数量=20 + 规格单位=kg」两列合成「20kg」再走 parseConvertValue；
    //   换算列已经自带单位（「20kg」「500克」）时不拼，避免重复。
    const convert = (rawConv && isNumLike(rawConv) && baseUnit) ? (rawConv + baseUnit) : rawConv;
    return {
      name: colMap.name != null ? c[colMap.name] : '',
      brand_spec: colMap.brand_spec != null ? c[colMap.brand_spec] : '',
      purchase_unit: colMap.purchase_unit != null ? c[colMap.purchase_unit] : '',
      priceYuan: colMap.price != null ? c[colMap.price] : '',
      convert,
      yieldRate: colMap.yield_rate != null ? c[colMap.yield_rate] : '',
      category: colMap.category != null ? c[colMap.category] : '',
    };
  }
  const quick = c.length >= 2 && isNumLike(c[FIELD.BRAND]) && (c.length <= 3 || c[FIELD.PRICE] === '');
  if (quick) {
    // R896：速记形态没有分类列 ⇒ category 恒空串（由「本批默认分类」兜底），不能留 undefined
    return { name: c[0], brand_spec: '', purchase_unit: c[2] || '', priceYuan: c[1], convert: '', yieldRate: '', category: '' };
  }
  // 🔴 R705 第三形态「名称 | 规格/分类 | 单价」（三列，第 3 列是钱不是单位）
  //   实测事故（李老师 2026-11-11 真机）：粘「耙牛肉 卤味烧腊 68」，老逻辑走位置语义把第 3 列
  //   当**采购单位** ⇒ 报「单位不在可选池：68」，12 条全坏、一条都导不进。
  //   为什么要判 `!isUnitWord(c[2])`：否则「炸鸡腿 箱装24 件」会被误当价格（那第 3 列 '件' 在池里
  //   ⇒ 仍走位置语义，行为零变化）。判据宁可窄 —— 只认这三列、且第 3 列确实不是单位词。
  if (c.length === 3 && !isNumLike(c[1]) && isNumLike(c[2]) && !isUnitWord(c[2])) {
    return { name: c[0], brand_spec: c[1], purchase_unit: '', priceYuan: c[2], convert: '', yieldRate: '', category: '' };
  }
  return {
    name: c[FIELD.NAME] || '',
    brand_spec: c[FIELD.BRAND] || '',
    purchase_unit: c[FIELD.UNIT] || '',
    priceYuan: c[FIELD.PRICE] || '',
    convert: c[FIELD.CONV] || '',
    yieldRate: c[FIELD.YIELD] || '',
    // R896：第 7 列 = 分类（可选）。列数不足时自动是空串，老表零影响。
    category: c[FIELD.CATEGORY] || '',
  };
}

// 🔴 R896e（改动7/功夫⑧）：合计/小计行判据 —— 单源复用销量导入的同一口径。
//   为什么必须拦：实测 `合计` 行会被当成一条原料（价=195、换算=24000）并 ok=true 入库，
//   之后被领用就直接污染成本。销量导入早有 isTotalRow（R883），原料侧没接。
const TOTAL_ROW_RE = /^(合计|小计|总计|总价|总额|备注|说明|注|—|——|-{2,})$/;
function isTotalRowName(name) {
  const s = String(name == null ? '' : name).normalize('NFKC').trim();
  return TOTAL_ROW_RE.test(s) || /^合计[（(].*[）)]$/.test(s);
}

// 🔴 R705：整表拦截 —— 「这不是原料表」
//   老板会把**菜品销售表**当原料表粘进来（李老师 2026-11-11 就是这么测的）：
//     「菜品名称 | 菜品分类 | 销售数量 | 销售额(元) | 售价」/「耙牛肉 | 卤味烧腊 | 12 | 816 | 68」
//   老逻辑按位置语义读 ⇒ 第 3 列「12」被当采购单位 ⇒ 每条都报「单位不在可选池：12」，12 条全坏。
//   🔴 为什么必须**拦**而不是「尽力解析」：销量/销售额对原料毫无意义，硬解析会把
//      「销售额 816 元」记成一份原料的采购价 —— 假数字会进成本卡和毛利榜，比报错危险得多。
//   判据（宁可窄）：列数 ≥4 + 第 2 列不是数字 + 第 3 列是数字却**不是合法单位**
//     ⇒ 位置语义里的「第 3 列 = 采购单位」立不住 ⇒ 这不是我们认识的那种表。
//   反证：标准六列「炸鸡腿|箱装24|件|195|24000|95」第 3 列 '件' 合法 ⇒ 不拦（回归靠守卫）。
function looksLikeSalesTable(cells) {
  const c = (cells || []).map((x) => String(x == null ? '' : x).trim());
  if (c.length < 4) return false;         // 三列以内走 pickColumns 的第三形态，不拦
  if (isNumLike(c[1])) return false;      // 第 2 列是数字 ⇒ 速记形态，不是销售表
  if (!isNumLike(c[2])) return false;     // 第 3 列不是数字 ⇒ 正常位置语义
  if (isUnitWord(c[2])) return false;     // 第 3 列是合法单位 ⇒ 正常位置语义
  return true;
}

// 一行 → { ok, errors, row }。row 是**可直接喂 saveMaterial** 的入参形态（元→分在这一层做完）。
// ⚠️ 错误**不静默兜底**：缺啥报啥，让老板在预览页看见红字自己补 —— 与 edit.js「不许静默改掉老板敲的数」同律。
// 🔴 R896e（三家一致 改动1）：换算列支持「数字+单位」。
//
// 为什么必须做：批量第 5 列改前只收纯数字，老板填 `20`（想表达 20 公斤）会被当 20 克
//   ⇒ 净料成本虚高 1000 倍、零报错（实测）。而单条编辑页早就是句子式「1 件 = [20] [公斤]」，会折算。
//   同一个概念两个页面两种待遇 ⇒ 批量必须能表达单位。
//
// 三家一致的设计约束（都采纳）：
//   · **非贪婪**：`20公斤装 195元` 只能吃 `20公斤`，绝不能把 195 吞进来（否则 20195 公斤）
//   · **Unicode 归一化**：全角数字/字母、异体 g 都要认（`２０ｋｇ`、`500ɡ`）
//   · **跨字段族校验**：采购单位「公斤」（重量族）+ 换算「20个」（计数族）⇒ 判红（否则静默算出 1公斤=20个）
//   · **有歧义不猜**：`20K`（K 可能是 kg 也可能是千）、`约20公斤`（约数）、`20-24公斤`（区间）⇒ 判红
//
// 返回：{ value: 折算后的基准单位数, baseUnit: 基准词, entryQty: 原始数字, entryUnit: 原始单位 } 或 { error }
const UNIT_ALIAS = {
  // 重量 → 克
  '克': ['克', 'g', 'gram', 'grams'], 'g': ['克'],
  '公斤': ['公斤', '千克', 'kg', 'kilogram'], '千克': ['公斤', '千克', 'kg'],
  '斤': ['斤', '市斤'], '两': ['两'],
  '吨': ['吨', 't', 'ton'],
  // 体积 → 毫升
  '毫升': ['毫升', 'ml'], 'ml': ['毫升'],
  '升': ['升', 'l', 'liter', 'litre'],
  // 计量族 → 个
  '个': ['个', '只', '条', '瓶', '包', '份', '枚', '粒', '盒', '袋', '罐'],
};
// 包装单位（不是基准单位，但可作采购单位）：换算成什么由老板填 ⇒ 不受族校验限制。
// 🔴 R896e 修正（李老师实测「1 瓶 = 500 毫升」被判红）：改前硬编码 ['件','箱','桶','包','份']，
//   **漏了瓶/罐/盒/袋/个…** ⇒ 「瓶装料酒 1瓶=500ml」这种最常见的调料场景被误判「不同类」。
//   正确判据：**计数族里的任何一个都可当包装单位**（1件=20公斤 / 1瓶=500毫升 / 1箱=360个 都合法）。
//   ⇒ 从 units 的计量族动态取，不再手写列表（手写必漂移，本轮就是这么踩的）。
const PACK_UNITS = units.PURCHASE_UNITS.filter((u) => units.familyOf(u) === 'count');
// 🔴 R896e：吨的重量倍率。`units.js` 的 PURCHASE_UNITS 里没有吨（它不是常用采购单位），
//   但报价单会写「0.02吨」⇒ 这里本地补倍率，**不改 units 单源**（改它会牵动 L3 覆盖守卫）。
//   ⚠️ 与 units 口径一致：基准单位 = 克，1 吨 = 1,000,000 克。
const EXTRA_FACTOR = { '吨': 1000000 };

// 归一后单位字 → 标准单位
function normUnitWord(w) {
  const s = String(w == null ? '' : w).normalize('NFKC').toLowerCase().trim();
  for (const std of Object.keys(UNIT_ALIAS)) {
    if (UNIT_ALIAS[std].some((x) => x.toLowerCase() === s)) return std;
  }
  // 包装单位（件/箱/桶）不是基准单位，单独识别出来用于判红「不能当含量单位」
  if (['件', '箱', '桶'].indexOf(s) >= 0) return 'PACK:' + s;
  return '';
}

/**
 * 解析第 5 列。返回 { value, baseUnit, entryQty, entryUnit } / { error } / { empty: true }
 *   · 空串 ⇒ { empty: true }（交给「建议换算」或「批级默认」兜底，本函数不擅自填）
 *   · 纯数字 ⇒ { value: n, baseUnit: '', entryQty: n, entryUnit: '' }（baseUnit 由调用方按采购单位族补）
 */
function parseConvertValue(raw) {
  let s = String(raw == null ? '' : raw).normalize('NFKC').trim();
  if (!s) return { empty: true };
  // 全角数字已由 NFKC 归一；去千分位（只接受标准千分位，打错的如 24,00 判红）
  const numRaw = s.replace(/,/g, '');
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s) || !s.includes(',')) {
    // 通过
  } else if (s.includes(',')) {
    return { error: '千分位格式错误：' + raw };
  }
  s = numRaw;

  // 装饰剥离：`1件=20公斤` / `20公斤/件` / `20公斤装` / `每件20公斤`
  let work = s
    .replace(/^\s*1\s*[x×*]?\s*(件|箱|桶|个|只|条|瓶|包|份)\s*[=＝]\s{0,}/i, '')   // 1件=
    .replace(/^\s*每\s*(件|箱|桶|个|只|条|瓶|包|份)\s{0,}/i, '')                   // 每件
    .replace(/\s*[\/／]\s*(件|箱|桶|个|只|条|瓶|包|份)\s*$/i, '')               // /件
    .replace(/\s*装\s*$/i, '')                                                  // 装
    .trim();

  // 纯数字
  if (/^\d+(\.\d+)?$/.test(work)) {
    const n = Number(work);
    return n > 0 ? { value: n, baseUnit: '', entryQty: n, entryUnit: '' } : { error: '换算需为正数：' + raw };
  }

  // 数字 + 单位。🔴 R896e（功夫坑1 / 豆包坑2）：**单位只认已知词表**，不用「任意非数字字符」贪心。
  //   改前用 `[^\s\d]+` 会把「20公斤装」整个当单位 ⇒ 报「单位不认识」；更糟的是「20公斤装 195元」可能吞掉 195。
  //   现在用交替表精确匹配，匹配到即停。
  const UNIT_ALT = '克|g|公斤|千克|kg|斤|两|吨|t|毫升|ml|升|l|个|只|条|瓶|包|份|枚|粒|盒|袋|罐';
  const m = work.match(new RegExp('^(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_ALT + ')?', 'i'));
  if (!m) return { error: '换算无法识别：' + raw };
  const qty = Number(m[1]);
  if (!(qty > 0)) return { error: '换算需为正数：' + raw };
  const unitRaw = (m[2] || '').trim();
  let rest = work.slice(m[0].length).trim().replace(/^装\s{0,}/i, '').trim();
  // 残留内容处理：只剩"元/¥/块"这类价格备注 ⇒ 标黄忽略（老板把备注写进这格，很常见）；
  //   还残留其他数字 ⇒ 判红（多数字挤一格无法判断哪个是换算）。
  let extraWarn = '';
  if (rest) {
    if (/\d/.test(rest)) {
      if (/元|¥|￥|块|钱/.test(rest)) extraWarn = '换算列还写了「' + rest + '」，已忽略（只取 ' + m[1] + (unitRaw || '') + '）';
      else return { error: '换算列混写了多个数字，只填一个数：' + raw };
    } else if (/^[A-Za-z]{1,3}$/.test(rest)) {
      // 🔴 R896e：残留是字母缩写（`20K`）⇒ 判红。K 可能是 kg 也可能是"千"，猜错就是 1000 倍。
      //   宁可要求写全（kg / 公斤），不静默当"无单位 = 20 克"。
      return { error: '换算单位写法有歧义「' + rest + '」，请写全（如 kg / 公斤 / 克）：' + raw };
    } else if (!/^(装|左右|上下)$/.test(rest)) {
      extraWarn = '换算列还写了「' + rest + '」，已忽略';
    }
  }
  if (!unitRaw) return { value: qty, baseUnit: '', entryQty: qty, entryUnit: '', extraWarn };

  const std = normUnitWord(unitRaw);
  if (!std) return { error: '换算单位不认识：' + unitRaw + '（可用：克/公斤/斤/两/吨/毫升/升/个）' };
  if (std.indexOf('PACK:') === 0) return { error: '换算列不能填包装单位「' + std.slice(5) + '」，请填每' + std.slice(5) + '多少克/个：' + raw };

  // 折算到基准单位（吨走本地倍率表，其余走 units 单源）
  const factor = EXTRA_FACTOR[std] || units.factorOf(std);   // 克:1 公斤:1000 斤:500 两:50 吨:1000000 毫升:1 升:1000 个:1
  const baseUnit = units.baseWordOf(std);
  return {
    value: Math.round(qty * factor * 1e6) / 1e6,
    baseUnit,
    entryQty: qty,
    entryUnit: std,
    extraWarn,
  };
}

function buildRow(cells, defaultUnit, batchCategory, colMap, convSemantic) {
  const p = pickColumns(cells, colMap);
  const errors = [];
  const warns = [];
  const name = String(p.name || '').trim();
  if (!name) errors.push('缺名称');


  const rawUnit = String(p.purchase_unit || '').trim();
  let purchase_unit = rawUnit || String(defaultUnit || '');
  // 单位非法时**只报这一条**：再叠一条「换算系数必填」是噪音（根因是单位，不是系数）
  const unitInvalid = !!rawUnit && units.PURCHASE_UNITS.indexOf(rawUnit) < 0;
  if (unitInvalid) errors.push('单位不在可选池：' + rawUnit);

  // 🔴 R896e（改动4）：单价**缺失/为0/为负一律判红**。
  //   改前空着就跳过 ⇒ 0 元入库 ⇒ 净料成本 0 ⇒ 用到它的菜毛利率 100%（缺数≠0 红线，与 R894 零价卡同族）。
  //   老板要零价（赠品/样品），单条编辑页去填；批量入口不接受"没说清楚就是 0"。
  let priceFen = 0;
  const priceStr = String(p.priceYuan == null ? '' : p.priceYuan).trim();
  const priceBlank = priceStr === '' || ['-', '—', '/', '无', '面议', '待定', 'N/A', 'n/a'].indexOf(priceStr) >= 0;
  if (priceBlank) {
    errors.push('单价缺失，不能按 0 元入库');
  } else if (!isNumLike(priceStr)) {
    errors.push('单价不是数字：' + priceStr);
  } else {
    const pv = Number(priceStr);
    if (!(pv > 0)) errors.push('单价必须大于 0：' + priceStr);
    else priceFen = Math.round(Number((pv * 100).toFixed(10)));
  }

  let convert_factor = null;
  let base_unit = '';
  let entry_qty = 0;
  let entry_unit = '';
  let conv_was_plain = false;   // 🔴 R896e：老板换算列**只写了数字**（没写单位）⇒ 页面据此标黄
  const rawConv = String(p.convert == null ? '' : p.convert).trim();
  if (rawConv !== '') {
    const cv = parseConvertValue(rawConv);
    if (cv.error) errors.push(cv.error);
    else if (cv.empty) { /* 不会走到 */ }
    else {
      convert_factor = cv.value;
      base_unit = cv.baseUnit;         // '' ⇒ 纯数字，下面按采购单位族补
      entry_qty = cv.entryQty;
      entry_unit = cv.entryUnit;
      conv_was_plain = !cv.baseUnit;   // 没解析出单位 ⇒ 是纯数字
      if (cv.extraWarn) warns.push(cv.extraWarn);   // R896e：换算格里的备注被忽略时说出来
      // 🔴 R896e（豆包坑4，我方修正）：跨字段族校验。
      //   ⚠️ 初版我写反了 —— 把「1件=20公斤」这种**最合法**的场景也拦了（采购买包装单位、换算填重量，正是常态）。
      //   正确判据：只有**采购单位本身是计量单位**（公斤/克/升/个，非包装）时，换算才必须同族；
      //     采购单位是**包装单位**（件/箱/桶/包/份）时，换算可以是任何族 —— 一箱装 24 个、一件 20 公斤都合法。
      //   反例（必须拦）：采购单位「公斤」（重量）+ 换算「20个」（计数）⇒ 静默算出 1公斤=20个。
      if (base_unit) {
        const puIsPack = PACK_UNITS.indexOf(purchase_unit) >= 0;
        if (!puIsPack && units.isCrossFamily(purchase_unit, cv.entryUnit)) {
          errors.push('采购单位「' + purchase_unit + '」和换算单位「' + cv.entryUnit + '」不同类，请核对');
        }
      }
    }
  } else {
    const sug = units.suggestConvert(purchase_unit);
    // 🔴 计数族（箱/桶/件…）没有通用换算 ⇒ 不许填建议值、更不许填 1 ⇒ 直接要求老板填
    if (sug == null && !unitInvalid) errors.push('换算系数必填（' + purchase_unit + ' 没有通用换算）');
    else convert_factor = sug;
  }
  // 纯数字/未填换算 ⇒ 基准单位按采购单位族补（件→个、斤→克），与编辑页 baseWordOf 同口径。
  // 🔴 R896e：但**表头已明确是克重/净重**时，按表头语义走（20000 克重 ≠ 20000 个），且不再标黄。
  if (conv_was_plain && convSemantic) {
    base_unit = ({ weight: '克', volume: '毫升' })[convSemantic] || base_unit;
    conv_was_plain = false;   // 表头已说明单位 ⇒ 不是"没写单位"，不标黄
  }
  if (!base_unit && convert_factor > 0) base_unit = units.baseWordOf(purchase_unit);
  if (!entry_qty && convert_factor > 0) { entry_qty = convert_factor; entry_unit = base_unit; }

  let yield_rate = 100;
  const rawYield = String(p.yieldRate == null ? '' : p.yieldRate).trim().replace(/[％%]\s*$/, '');
  if (rawYield !== '') {
    if (!isNumLike(rawYield)) errors.push('出成率不是数字：' + p.yieldRate);
    else {
      const y = Number(rawYield);
      if (!(y > 0 && y <= 100)) errors.push('出成率需在 0~100：' + p.yieldRate);
      else {
        yield_rate = y;
        // 🔴 R896e（豆包）：裸小数 `0.95` 极可能是「95% 写成小数」⇒ 只提示不拦（0.95% 也真实存在）
        const hadPct = /[％%]\s*$/.test(String(p.yieldRate || ''));
        if (!hadPct && y < 1) warns.push('出成率填了 ' + rawYield + '，是按 ' + rawYield + '% 算还是 95%？');
        else if (y < 50) warns.push('出成率 ' + y + '% 偏低，去骨/摘洗类正常，其他请核对');
      }
    }
  }

  // 🔴 R896：分类优先级 = **行级（第 7 列）> 本批默认 > other**。
  //   改前无条件写死 'other'（这是"其他里堆一堆"的根因）；现在：
  //     · 第 7 列写了合法中文 ⇒ 用它；写了不认识的 ⇒ 判红（不猜，三家一致）；
  //     · 第 7 列空 ⇒ 用本批默认分类（老板在页面选的）；批级也没选 ⇒ 才落 'other'。
  let category = 'other';
  const catParsed = parseCategory(p.category);
  if (catParsed.error) errors.push(catParsed.error);
  else if (catParsed.value) category = catParsed.value;
  else if (batchCategory) category = String(batchCategory);

  const row = {
    name,
    brand_spec: String(p.brand_spec || ''),
    purchase_unit,
    purchase_price_fen: priceFen,
    convert_factor: convert_factor == null ? 0 : convert_factor,
    yield_rate,
    // 🔴 R896e（改动5，两家一致）：补三个字段，与编辑页口径完全一致。
    //   缺 base_unit ⇒ 列表/编辑页会回落成 baseWordOf(采购单位)，把「1件=20000克」显示成「1件=20000个」（实测）。
    //   entry_qty/entry_unit = 老板原始写的数字+单位（20 / 公斤），编辑页回填时优先用它。
    base_unit,
    entry_qty,
    entry_unit,
    // 🔴 R896e：换算列是否为纯数字（无单位）。页面用它判"要不要标黄提示"，
    //   ⚠️ 不能让页面去猜列位置（踩过：取 cells[3] 实际是单价列）。
    conv_was_plain,
    // 批量录入不碰虚拟原料 / 别名备注留空（与 edit.js 新增态一致）
    is_virtual: false,
    category,
    aliases: '[]',
    remark: '',
    std_key: '',
  };
  return { ok: errors.length === 0, errors, warns, row };
}

/**
 * 🔴 R896（李老师问「再次/多次导入有没有影响」）：原料行**内容指纹**。
 *
 * 为什么需要：`saveMaterial` 新增分支每次 `genId()` INSERT ⇒ 天然非幂等；页面改前用
 *   `'matb_' + Date.now()` 当 client_request_id ⇒ **每次点导入都是新键** ⇒ 同一份表重导
 *   = 库里多一条同名原料（实测 1→2→3 条）。成本卡按 id 取价，两条同名原料会给出两个价。
 *
 * 判据：**内容完全相同的行**才算同一条（名称+单位+单价+换算+出成率+分类）。
 *   ⚠️ 同名但规格/价格不同 ⇒ **指纹不同 ⇒ 仍允许导入**（"巴沙鱼 箱装" 与 "巴沙鱼 散装"
 *   是两条合法原料，不能替老板合并 —— 本仓红线：不替老板编数据/不擅自改他的档案）。
 *   同名不同价的重复风险由**预览页提示**暴露，不静默处理。
 */
function materialFingerprint(row) {
  const r = row || {};
  return [
    String(r.name == null ? '' : r.name).trim(),
    String(r.brand_spec == null ? '' : r.brand_spec).trim(),
    String(r.purchase_unit == null ? '' : r.purchase_unit).trim(),
    Number(r.purchase_price_fen) || 0,
    Number(r.convert_factor) || 0,
    Number(r.yield_rate) || 0,
    // 🔴 R896e（李老师实测「今天导一次明天又导一次」暴露）：**分类不进指纹**。
    //   原因：分类是老板后来整理的标签（库里可能是「肉类」，导入表里往往没写、落默认 other），
    //   把它算进指纹 ⇒ 同名同规格同价的两条"指纹不同" ⇒ 每次重导都被判成「改价」，
    //   老板会看到一片假的"价格有变"提醒（实测：库里 5 元 + 新表 5 元 却判 diff）。
    //   ⇒ 指纹只保留**决定成本的那几项**：名称/规格/单位/单价/换算/出成率。
    //   分类变化仍然会落库（走保存），只是不再影响"是不是同一条原料"的判断。
  ].join('|');
}

/**
 * 🔴 R896（李老师问「跨月数据进来有没有影响、有差异的」）：把本次要导入的行与**库里已有原料**比对。
 *
 * 为什么要比：原料库没有"月份"概念（它是主档案，不是流水），但老板会每月导一次新价目表。
 *   同名同规格但价格变了 ⇒ 改前行为是**再建一条**，库里出现两条同名同规格不同价的原料，
 *   成本卡按 id 取价 ⇒ 不同菜可能引用不同那条 ⇒ 同一道菜两个成本，且零报错。
 *
 * 返回三分类（**只分类、不决定**，怎么处理由页面/老板定）：
 *   · same   同名 + 同规格 + **内容完全相同** ⇒ 真重复（幂等会挡住，不重复建）
 *   · diff   同名 + 同规格 + 价格/换算/出成率有变 ⇒ **疑似改价**（最需要老板确认的那类）
 *   · new    库里没有同名 ⇒ 全新
 *   · dupSpec 同名但规格不同 ⇒ 合法的两条（如「巴沙鱼 箱装」vs「散装」），不提示
 *
 * ⚠️ 这里**不做任何自动更新/自动删除**：本仓红线「不替老板编数据、不擅自改他的档案」。
 *   页面只把分类结果摆给老板看，让他决定跳过/新建/去改价。
 */
function classifyAgainstDb(rows, dbMaterials, fingerprintOf) {
  const fp = fingerprintOf || materialFingerprint;
  const byName = new Map();
  for (const m of (dbMaterials || [])) {
    if (!m || m.is_virtual) continue;                 // 虚拟原料不参与（只读）
    const k = String(m.name || '').trim();
    if (!k) continue;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(m);
  }
  const out = [];
  for (const r of rows) {
    const row = r.row || {};
    const k = String(row.name || '').trim();
    const hits = byName.get(k) || [];
    // 库里同名原料的指纹（用与本次行同一套口径，避免"同物不同算"）
    const sameSpec = hits.filter((m) => String(m.brand_spec || '').trim() === String(row.brand_spec || '').trim()
      && String(m.purchase_unit || '').trim() === String(row.purchase_unit || '').trim());
    if (!hits.length) out.push({ index: r.index, kind: 'new', targetId: '' });
    else if (!sameSpec.length) out.push({ index: r.index, kind: 'dupSpec', targetId: '' });
    else {
      const cur = sameSpec[0];
      const curFp = fp({
        name: cur.name, brand_spec: cur.brand_spec, purchase_unit: cur.purchase_unit,
        purchase_price_fen: cur.purchase_price_fen != null ? cur.purchase_price_fen : cur.purchase_price,
        convert_factor: cur.convert_factor, yield_rate: cur.yield_rate, category: cur.category,
      });
      const isSame = curFp === fp(row);
      out.push({ index: r.index, kind: isSame ? 'same' : 'diff', targetId: cur.id || '' });
    }
  }
  return out;
}

// 入口：整段粘贴文本 → { rows, headerSkipped, blankLines }
//   rows: [{ index, ok, errors, row, cells }]（index 从 1 起，与界面行号一致）
//   🔴 R896：`batchCategory` = 页面「本批默认分类」选择（枚举值，空 ⇒ 不设）。仅对**没写分类列**的行生效。
function parsePaste(text, defaultUnit, batchCategory) {
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  const rows = [];
  let headerSkipped = false;
  let blankLines = 0;
  const headSkipped = [];   // 被当分类抬头跳过的行（整表只有它时要回退判红）
  let blocked = null;   // 'sales_table' ⇒ 整表拦（判据见 looksLikeSalesTable）
  let sample = '';      // 拦下来时给老板看「我读到的是什么」，否则他不知道自己粘了啥
  // 🔴 R896e（改动3）：表头映射。扫**前 3 行**找表头（第 1 行常是"XX餐厅采购表"）。
  let colMap = null;
  let colMapNote = '';
  let colMapConvSemantic = '';   // 表头兑换列的计量族（weight/volume/''），用于纯数字默认基准词   // 给预览页显示的映射说明 / 回退原因
  let headerLineSeen = -1;

  // 预扫：前 3 个非空行里，找匹配关键词最多的一行当表头
  const preScan = [];
  for (let i = 0; i < lines.length && preScan.length < 3; i++) {
    const cs = splitRow(lines[i]);
    if (!cs) continue;
    if (cs.every((c) => String(c == null ? '' : c).trim() === '')) continue;
    preScan.push({ idx: i, cells: cs });
  }
  for (const cand of preScan) {
    if (!isHeaderRow(cand.cells)) continue;
    const r = buildColumnMap(cand.cells);
    headerLineSeen = cand.idx;
    if (r.map) {
      colMap = r.map;
      // 🔴 R896e：表头那一列如果是「克重/净重/内容量」这类**明确重量语义**的词，
      //   就记下它的计量族 ⇒ 纯数字换算按该族基准词理解，不再标黄（表头是老板自己写的，不是猜）。
      //   反例：表头只写「换算」或「换算系数」⇒ 无语义 ⇒ 纯数字仍标黄让老板确认。
      const convHead = cand.cells[r.map.convert] || '';
      const convSem = /克重|净重|内容量|单重|重量/.test(convHead) ? 'weight'
        : (/体积|容量|毫升/.test(convHead) ? 'volume' : '');
      colMapConvSemantic = convSem;
      colMapNote = convSem
        ? '已按表头识别列顺序（换算列是「' + convHead + '」，纯数字按' + (convSem === 'weight' ? '克' : '毫升') + '算）'
        : '已按表头识别列顺序';
    } else {
      colMap = null;
      colMapNote = '表头没认全（' + r.reason + '），按标准顺序读，请核对';
    }
    break;
  }

  let first = true;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const cells = splitRow(line);
    if (!cells) { blankLines += 1; continue; }
    // 🔴 R211：**全是分隔符的空行**必须按空行跳过（`,,,,,` / `				` / `;;;`）。
    //   起因＝给老板填的空模板：留出几十行空格让老板照着填，而老板多半整块 Ctrl+A 复制 ⇒
    //   这些空行跟着进来。**漏这条的实测代价**：CSV 模板 40 个空行 ⇒ 预览页冒出 40 条「缺名称」红行，
    //   把 3 条真数据淹在红海里。空行不是坏数据，**它压根不是数据** —— 不该进民法典 ERROR 清单。
    if (cells.every((c) => String(c == null ? '' : c).trim() === '')) { blankLines += 1; continue; }
    if (first) {
      first = false;
      if (isHeaderRow(cells)) { headerSkipped = true; continue; }
    }
    // 表头行（预扫命中的那一行）直接跳过，不当数据
    if (li === headerLineSeen) { headerSkipped = true; continue; }
    // 🔴 R896e（改动7）：幽灵行过滤（四类，两家一致）
    //   ② 仅品名有值、其余核心列全空 ⇒ 分类抬头，跳过（不进 rows，不算坏行）
    //   ③ 品名是合计/小计/总计 ⇒ 不跳过而是**判红**（让老板看见"这是汇总行，请删掉"）
    const cellsNorm = cells.map((c) => String(c == null ? '' : c).trim());
    const coreIdx = colMap
      ? [colMap.price, colMap.convert, colMap.yield_rate, colMap.purchase_unit].filter((x) => x != null)
      : [FIELD.PRICE, FIELD.CONV, FIELD.YIELD, FIELD.UNIT];
    const coreAllEmpty = coreIdx.every((i) => !cellsNorm[i]);
    if (coreAllEmpty && cellsNorm.filter(Boolean).length <= 1) {
      // 只剩品名一个值（或全空）⇒ 分类抬头 —— 跳过，不产生红行。
      // 🔴 R896e（全维度桩测）：但整张表**只有这一行**时不能跳 —— 那多半是老板真想建一条、
      //   只是忘了填单价，静默跳过等于"点了导入什么都没发生"。先记下来，末尾兜底判红。
      headSkipped.push(cells);
      blankLines += 1; continue;
    }
    // 拦判定只看**第一条真数据**：一旦判为销售表，后面不再产出行
    if (!rows.length && !blocked && !colMap && looksLikeSalesTable(cells)) {
      blocked = 'sales_table';
      sample = cells.join(' · ');
    }
    if (blocked) continue;
    const b = buildRow(cells, defaultUnit, batchCategory, colMap, colMapConvSemantic);
    // 🔴 R896e（改动4/功夫⑧）：合计/小计行判红 —— 实测会被当成原料入库（价非 0 时兜不住）
    if (isTotalRowName(b.row.name)) b.errors.push('这是汇总/备注行，请删除后再导入');
    const ok = b.errors.length === 0;
    rows.push({ index: rows.length + 1, ok, errors: b.errors, warns: b.warns || [], row: b.row, cells });
  }
  // 🔴 R896：批内**同名**检测 —— 同一份表里出现两次同名原料，多数是重复粘贴（老板粘了两遍）。
  //   只标记、不删行、不合并（同名不同规格是合法的两条，删了就是替老板做决定）。
  //   页面据 row.dupInBatch 显示「本表内重复」，让老板自己决定勾哪条。
  const nameCount = new Map();
  for (const r of rows) {
    if (!r.ok) continue;
    const k = String((r.row && r.row.name) || '').trim();
    if (!k) continue;
    nameCount.set(k, (nameCount.get(k) || 0) + 1);
  }
  for (const r of rows) {
    const k = String((r.row && r.row.name) || '').trim();
    r.dupInBatch = !!(k && (nameCount.get(k) || 0) > 1);
    // 内容指纹：页面用它当幂等键 ⇒ 同一份表重导不会重复建档（见 materialFingerprint 注释）
    r.fingerprint = r.ok ? materialFingerprint(r.row) : '';
  }
  // 🔴 R896e：整表只有一行且是「单列名称」⇒ 它不是分类抬头，是老板忘填单价的原料 ⇒ 判红
  if (!rows.length && !blocked && headSkipped.length) {
    const b = buildRow(headSkipped[0], defaultUnit, batchCategory, colMap, colMapConvSemantic);
    rows.push({ index: 1, ok: false, errors: b.errors, warns: b.warns || [], row: b.row, cells: headSkipped[0] });
  }

  return { rows, headerSkipped, blankLines, blocked, sample, dupNames: Array.from(nameCount.entries()).filter(([, n]) => n > 1).map(([k]) => k), colMap, colMapNote };
}

module.exports = {
  parsePaste,
  looksLikeSalesTable,
  isUnitWord,
  splitRow,
  isHeaderRow,
  pickColumns,
  buildRow,
  isNumLike,
  // R896：分类映射与合法中文类名（页面 picker 与守卫都从这里取，不各写一份）
  parseCategory,
  CATEGORY_LABELS_CN,
  // R896：内容指纹（页面当幂等键用 ⇒ 同表重导不重复建档）
  materialFingerprint,
  // R896e：单位解析 / 表头映射 / 合计行判定（页面与守卫共用）
  parseConvertValue,
  buildColumnMap,
  isTotalRowName,
  // R896：与库内已有原料比对（跨月/多次导入的差异分类，只分类不决定）
  classifyAgainstDb,
};
