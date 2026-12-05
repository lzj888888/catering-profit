// utils/materialBatch.js —— 原料批量录入「粘贴 → 原料行」的**纯函数**层（round204）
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

const units = require('./units.js');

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
  const parts = s.trim().split(/\s+/);
  if (parts.length >= 2 && parts.slice(1).every(isNumLike)) return parts;
  const wide = s.trim().split(/\s{2,}/).map((x) => x.trim());
  return wide.length >= 2 ? wide : parts;
}

// 表头行识别：仅对**首行**判，且必须「名称类 + 价格类」同时在场。
//   （只认名称类会把「炸鸡腿 名称待定」误当表头 ⇒ 丢一条真数据，比不识别更坏）
const HEAD_NAME_RE = /名称|品名|原料名|材料名|原料|材料|商品/i;
// 🔴 R705：补「售价 / 销售额」—— 菜品销售表的表头原样粘进来时，老正则一条都匹配不上
//   （「销售额(元)」既没有「单价」也没有「金额」子串），于是表头被当数据行解析。
const HEAD_PRICE_RE = /单价|价格|金额|进价|采购价|售价|销售额|销量|price/i;
function isHeaderRow(cells) {
  const joined = (cells || []).join(' ');
  return HEAD_NAME_RE.test(joined) && HEAD_PRICE_RE.test(joined);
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


function pickColumns(cells) {
  const c = (cells || []).map((x) => String(x == null ? '' : x).trim());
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
function buildRow(cells, defaultUnit, batchCategory) {
  const p = pickColumns(cells);
  const errors = [];
  const name = String(p.name || '').trim();
  if (!name) errors.push('缺名称');

  const rawUnit = String(p.purchase_unit || '').trim();
  let purchase_unit = rawUnit || String(defaultUnit || '');
  // 单位非法时**只报这一条**：再叠一条「换算系数必填」是噪音（根因是单位，不是系数）
  const unitInvalid = !!rawUnit && units.PURCHASE_UNITS.indexOf(rawUnit) < 0;
  if (unitInvalid) errors.push('单位不在可选池：' + rawUnit);

  let priceFen = 0;
  if (String(p.priceYuan || '').trim() !== '') {
    if (!isNumLike(p.priceYuan)) errors.push('单价不是数字：' + p.priceYuan);
    else priceFen = Math.round(Number((Number(p.priceYuan) * 100).toFixed(10)));
  }

  let convert_factor = null;
  const rawConv = String(p.convert || '').trim();
  if (rawConv !== '') {
    if (!isNumLike(rawConv) || !(Number(rawConv) > 0)) errors.push('换算系数需为正数：' + rawConv);
    else convert_factor = Number(rawConv);
  } else {
    const sug = units.suggestConvert(purchase_unit);
    // 🔴 计数族（箱/桶/件…）没有通用换算 ⇒ 不许填建议值、更不许填 1 ⇒ 直接要求老板填
    if (sug == null && !unitInvalid) errors.push('换算系数必填（' + purchase_unit + ' 没有通用换算）');
    else convert_factor = sug;
  }

  let yield_rate = 100;
  const rawYield = String(p.yieldRate || '').trim();
  if (rawYield !== '') {
    if (!isNumLike(rawYield)) errors.push('出成率不是数字：' + rawYield);
    else {
      const y = Number(rawYield);
      if (!(y > 0 && y <= 100)) errors.push('出成率需在 0~100：' + rawYield);
      else yield_rate = y;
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
    // 批量录入不碰虚拟原料 / 别名备注留空（与 edit.js 新增态一致）
    is_virtual: false,
    category,
    aliases: '[]',
    remark: '',
    std_key: '',
  };
  return { ok: errors.length === 0, errors, row };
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
    String(r.category == null ? '' : r.category).trim(),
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
  let blocked = null;   // 'sales_table' ⇒ 整表拦（判据见 looksLikeSalesTable）
  let sample = '';      // 拦下来时给老板看「我读到的是什么」，否则他不知道自己粘了啥
  let first = true;
  for (const line of lines) {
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
    // 拦判定只看**第一条真数据**：一旦判为销售表，后面不再产出行
    if (!rows.length && !blocked && looksLikeSalesTable(cells)) {
      blocked = 'sales_table';
      sample = cells.join(' · ');
    }
    if (blocked) continue;
    const b = buildRow(cells, defaultUnit, batchCategory);
    rows.push({ index: rows.length + 1, ok: b.ok, errors: b.errors, row: b.row, cells });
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
  return { rows, headerSkipped, blankLines, blocked, sample, dupNames: Array.from(nameCount.entries()).filter(([, n]) => n > 1).map(([k]) => k) };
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
  // R896：与库内已有原料比对（跨月/多次导入的差异分类，只分类不决定）
  classifyAgainstDb,
};
