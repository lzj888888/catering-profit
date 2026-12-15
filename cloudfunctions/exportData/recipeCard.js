// cloudfunctions/exportData/recipeCard.js —— R896nr 标准配方卡导出的**纯函数层**
//
// 三家（豆包+功夫+我方）两轮会诊定案（review/PLAN_2026-12-07_R896nr_标准卡三司定稿与实施.md）：
//   · 只导当前一张卡：2 sheet（单卡 + 署名）；单卡 sheet 上半投料表、下半成本汇总。
//   · 原料名按词表分「主辅料/调料其他」两区块（分类**只影响排版**，不影响成本）。
//   · 调料**全逐项露价**，汇总区另有"调料/零散料合计"兜底行（不与逐项重复相加，兜底默认 0）。
//   · 未付费**物理不写入**任何付费数值（净料单价/行成本/成本汇总/A4 排版数值），
//     只保留自录 6 列 + 可见占位列；不用隐藏列/隐藏 sheet（可被取消隐藏 ⇒ 泄露）。
//
// ⚠️ 本文件是 exportData **自有模块**（非 cx_ 前缀）—— sync_common 只管 cloudfunctions/common/ 单源派生的
//    cx_*.js。本模块不被派生，避免为一份词表让 61 个云函数目录都多一个文件。
//    词表同源由 tools/check_recipe_export.js 逐正则比对 utils/lineKind.js 守卫（漂移即红）。

'use strict';

// ===== 词表（与 utils/lineKind.js 同源；顺序即优先级）=====
const SEASON_RE = /油|盐|糖|醋|酱油|生抽|老抽|豉油|酱|料酒|黄酒|淀粉|生粉|味精|鸡精|鸡粉|蚝油|豆瓣|豆豉|花椒|辣椒|胡椒|香料|八角|桂皮|香叶|丁香|小茴香|孜然|咖喱|五香|醪糟|酵母|膨松|碱|苏打|嫩肉粉|硼砂|色素|香精/;
const AUX_RE = /葱|姜|蒜|香菜|芹菜|青椒|尖椒|彩椒|杭椒|泡椒|榨菜|芽菜|冬菜|梅干菜|酸豆角|胡萝卜|木耳|青笋|莴笋/;
const SEMI_RE = /半成品|预制|成品料|料包|底料|丸子|虾滑|酥肉|酱料包/;
const PACK_RE = /餐盒|打包|包装|一次性|纸杯|塑料|袋子|吸管|餐巾/;
const FOOD_CORE_RE = /花生|米饭|大米|面粉|面条|粉丝|豆腐|鸡肉|鸡腿|鸡胸|鸡翅|鸡爪|鸡蛋|猪肉|牛肉|羊肉|鱼|虾|肉末|肉馅|排骨|青菜|白菜|土豆|茄子|番茄|萝卜|藕|笋|菌|菇|木耳/;

function stripParen(v) {
  return String(v == null ? '' : v).replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();
}

// 按原料名推断组件类型；未命中返回 'main'（主料）。
// 与 utils/lineKind.js::inferLineKind 同算法（守卫逐样本比对）。
function inferKind(name) {
  const s = stripParen(name);
  if (!s) return 'main';
  if (PACK_RE.test(s)) return 'pack';
  if (SEMI_RE.test(s)) return 'semi';
  if (/(酱|汁|膏|油|醋)$/.test(s)) return 'season';
  const isFoodCore = FOOD_CORE_RE.test(s);
  if (SEASON_RE.test(s) && !isFoodCore) return 'season';
  if (AUX_RE.test(s)) return 'aux';
  return 'main';
}

// 区块归类：season/pack ⇒ 'other'（调料/其他）；main/aux/semi ⇒ 'main'（主辅料）
// 定稿：分「主辅料/调料其他」两段；半成品归主辅料（它是主体成本）。
function sectionOf(kind) {
  return (kind === 'season' || kind === 'pack') ? 'other' : 'main';
}

// 万元分之一元 → 元（净料单价快照口径：saveCostCard/service.js:100-107 用 wan/10000 得元）
function wanToYuan(wan) {
  const n = Number(wan);
  return Number.isFinite(n) ? n / 10000 : 0;
}
// 分 → 元（与 exportData/index.js::yuan 同口径；此处独立免交叉 require）
function fenToYuan(fen) {
  const n = Number(fen);
  return Number.isFinite(n) ? Math.round(n) / 100 : 0;
}

const FREE_HEADER = ['原料名称', '规格/品牌', '投料用量(g/ml)', '采购计价单位', '采购单价(元)', '净料率(%)', '净料单价(元/基准单位)', '该行成本(元)'];
const PAID_COLS = [6, 7];   // 付费列下标：净料单价、该行成本（未付费物理不写入数值，只留可见占位）

/**
 * 构造标准卡 sheet 的 header + rows。
 * @param {object} p
 *   p.card        {object} 卡文档（name/card_code/version/updated_at/price_list/total_cost/gross_margin_pct）
 *   p.lines       {Array}  明细行（material_name/brand_spec/quantity/purchase_unit/purchase_price/yield_rate/net_unit_cost/line_kind）
 *   p.paid        {boolean} 是否有导出权益
 *   p.exportDate  {string} 导出日期 YYYY-MM-DD
 *   p.dataDate    {string} 数据更新日期 YYYY-MM-DD（卡 updated_at，无则空）
 * @returns {object} { header, body, summary, staleDays, sections }
 */
function buildRecipeCard(p) {
  const card = p && p.card && typeof p.card === 'object' ? p.card : {};
  const lines = Array.isArray(p && p.lines) ? p.lines : [];
  const paid = !!(p && p.paid);
  const header = FREE_HEADER.slice();

  const grouped = { main: [], other: [] };
  let sumMain = 0, sumItemSeason = 0;

  for (const ln of lines) {
    const name = String((ln && ln.material_name) || '').trim();
    if (!name) continue;
    const kind = inferKind(name);
    const sec = sectionOf(kind);
    const qty = Number(ln && ln.quantity) || 0;
    const priceYuan = fenToYuan(ln && ln.purchase_price);
    const yieldRate = Number(ln && ln.yield_rate);
    const yieldTxt = Number.isFinite(yieldRate) ? String(yieldRate) : '';
    const netYuan = wanToYuan(ln && ln.net_unit_cost);
    // 行成本 = 用量(基准克) × 净料单价(元/基准单位)，与 saveCostCard/service.js:101 同口径
    const lineCost = qty * netYuan;
    if (sec === 'main') sumMain += lineCost; else sumItemSeason += lineCost;
    grouped[sec].push({
      name,
      spec: String((ln && ln.brand_spec) || ''),
      qty,
      unit: String((ln && ln.purchase_unit) || ''),
      priceYuan,
      yieldTxt,
      netYuan,
      lineCost,
    });
  }

  // 未付费：付费列物理不写数值（只留可见占位文字），成本汇总整段不写
  const rowOf = (r) => [
    r.name, r.spec, r.qty, r.unit, r.priceYuan, r.yieldTxt,
    paid ? Number(r.netYuan.toFixed(6)) : '付费解锁',
    paid ? Number(r.lineCost.toFixed(4)) : '付费解锁',
  ];
  const body = [];
  body.push(['【主辅料】']);
  for (const r of grouped.main) body.push(rowOf(r));
  body.push(['【调料/其他】']);
  for (const r of grouped.other) body.push(rowOf(r));

  // 成本汇总（付费才写数值）
  const summary = [];
  if (paid) {
    summary.push(['成本汇总', '']);
    summary.push(['主辅料合计(元)', Number(sumMain.toFixed(2))]);
    summary.push(['调料/零散料合计(元)', Number(sumItemSeason.toFixed(2))]); // 兜底默认 0：已全部逐项计价
    summary.push(['食材成本合计(元)', Number((sumMain + sumItemSeason).toFixed(2))]);
    const price = fenToYuan(card.price_list);
    const total = fenToYuan(card.total_cost);
    summary.push(['卡内单份成本(元)', total]);
    summary.push(['自填售价(元)', price]);
    summary.push(['毛利率(%)', Number(card.gross_margin_pct) || 0]);
  } else {
    summary.push(['成本汇总', '付费解锁后显示成本/毛利/建议价']);
  }

  // 数据新鲜度（天）
  let staleDays = null;
  if (p && p.stamp && card.updated_at) {
    const t = Date.parse(String(card.updated_at));
    if (Number.isFinite(t)) staleDays = Math.max(0, Math.floor((Number(p.stamp) - t) / 86400000));
  }

  return {
    header,
    body,
    summary,
    staleDays,
    sections: { main: grouped.main.length, other: grouped.other.length },
    totals: { main: sumMain, season: sumItemSeason },
  };
}

function buildRecipeSheets(result, p) {
  const card = (p && p.card) || {};
  const paid = !!(p && p.paid);
  const dataDate = (p && p.dataDate) || '';
  const exportDate = (p && p.exportDate) || '';
  const name = String(card.name || '').slice(0, 31) || '标准配方卡';
  // 单 sheet：首行是表头（xlsxSheetsBase64 固定 [header].concat(rows)），
  //   表头用 8 列投料列名；卡元信息/提示/汇总都塞进 8 列宽的行里（A4 打印版式）。
  const W = FREE_HEADER.length;
  const line = (cells) => {
    const r = cells.slice(0, W);
    while (r.length < W) r.push('');
    return r;
  };
  const rows = [];
  rows.push(line(['标准配方卡：' + name]));
  rows.push(line(['菜品编码', card.card_code || '', '版本', String(card.version || 1), '数据更新日期', dataDate || '未知', '导出日期', exportDate]));
  // 🔴 R896ns 补做（R896ns 首版只在克数表加了口径，含价卡漏了 —— 两家定案原文要求「同一渲染逻辑」一并修）：
  //   整锅模式（calc_mode=2）的用量是**整锅量**，成本却已摊成单份；不标口径 ⇒ 老板核对时
  //   会把「盐 500g」当成一份的量（与厨房同样会误读）。
  const cMode = card.calc_mode === 2 || card.calc_mode === '2' ? 'B' : 'A';
  const cOut = Number(card.batch_output) > 0 ? Number(card.batch_output) : 1;
  // 🔴 R926z：产出单位（默认「份」；斤/两/克/毫升时按真实单位说）
  const cUnit = (typeof card.batch_unit === 'string' && card.batch_unit) ? card.batch_unit : '份';
  rows.push(line(['用量口径', cMode === 'B' ? ('整锅投料量（一锅出 ' + cOut + ' ' + cUnit + '）；成本与毛利按' + (cUnit === '份' ? '单份' : '每' + cUnit) + '计') : '每份用量']));
  rows.push(line(['自填售价(元)', fenToYuan(card.price_list)]));
  if (!paid) rows.push(line(['提示：当前为免费版，仅含自录投料数据；成本/毛利/标准排版需付费解锁']));
  const stale = result && result.staleDays;
  if (stale != null) {
    rows.push(line([stale > 90
      ? '⚠️ 采购价距上次更新超过 90 天，建议核对最新采购价后使用'
      : '本卡采购价为您自行录入的快照价格；若距上次更新超过 30 天，建议核对最新采购价后使用']));
  }
  rows.push(line([]));
  rows.push(line(['【投料明细 · 用量按净重计】']));
  for (const r of result.body) rows.push(line(r));
  rows.push(line([]));
  for (const r of result.summary) rows.push(line(r));
  return [{ name: name.slice(0, 31), header: FREE_HEADER, rows }];
}

// ===================== R896ns：克数表（不露价） =====================
//
// 三家（豆包+功夫+我方）两轮会诊定案（review/PLAN_2026-12-07_R896ns_克数表三司裁定.md）：
//   · 与含价成本卡**并存**：成本卡走 template='cost'（付费），克数表走 template='gram'（免费）。
//   · 克数表**零价格**：不得出现采购单价/净料单价/行成本/毛利率/净料率。
//   · 列 = 原料名称（规格/品牌）｜用量｜单位，按【主料】【辅料】【调料】三段分组。
//   · 🔴 口径必须标注：单份模式标「每份用量」；整锅模式标「整锅投料量（一锅出 N 份）」。
//     引擎只把**成本**除以份数、**克数不除**（saveCostCard/service.js:112-121）——
//     不标口径会让厨房把整锅量当成一份量（真跑证据：review/evidence/r896ns/batch_semantics_probe.js）。
//   · 单位按族（utils/units.js:71-78）：重量→克、体积→毫升、计数→个；
//     表头不得硬写 (g/ml)，否则「鸡蛋 3 个」会被印成「3 g」。

const GRAM_HEADER = ['原料名称（规格/品牌）', '用量', '单位'];

// 与 utils/units.js::UNIT_FAMILY / FAMILY_BASE_WORD 同源（守卫逐项比对；云函数不能 require 前端 utils）
const UNIT_FAMILY = {
  '克': 'weight', '千克': 'weight', '公斤': 'weight', '斤': 'weight', '两': 'weight',
  '毫升': 'volume', '升': 'volume',
  '个': 'count', '只': 'count', '条': 'count', '瓶': 'count',
  '包': 'count', '份': 'count', '箱': 'count', '桶': 'count', '件': 'count',
  '袋': 'count', '盒': 'count', '罐': 'count',
};
const FAMILY_BASE_WORD = { weight: '克', volume: '毫升', count: '个' };

/**
 * 该行的基准单位词（克/毫升/个）。
 * 优先用快照里的 base_unit（R896ns 起落库）；老数据无此字段 ⇒ 按采购单位的族回落
 * （与前端 edit.js:1189 `units.baseWordOf(m.base_unit || m.purchase_unit)` 同口径）。
 * ⚠️ 回落不完美：「瓶/箱」的族是 count，会让毫升原料印成「个」。
 *    所以新卡一律走 base_unit，回落只用于存量兼容，不追求精确。
 */
function baseUnitOf(unit) {
  const u = String(unit == null ? '' : unit).trim();
  // base_unit 直接是「克/毫升/个」这种词，命中就直接返回
  if (u === '克' || u === '毫升' || u === '个') return u;
  return FAMILY_BASE_WORD[UNIT_FAMILY[u] || 'weight'];
}

/** 取某行的显示单位：base_unit 优先，其次按采购单位推。 */
function unitOfLine(line) {
  const ln = line || {};
  const bu = String(ln.base_unit || '').trim();
  if (bu) return baseUnitOf(bu);
  return baseUnitOf(ln.purchase_unit);
}

/**
 * 解析某行的组件类型：**手选优先，未选才按原料名推断**。
 *
 * 历史缺陷（R896ns 一并修）：
 *   · `emptyLine()` 出厂值恒为 'main'（subpkg/biz/card/edit.js:42），自动推断只认 undefined ⇒ 从未生效；
 *   · 旧导出**无条件** inferKind(name)，老板手选「调料」会被覆盖（R626 教训：「我明明填了却变了」）。
 * 兼容规则（豆包方案，两家一致）：
 *   · line_kind_source === 'manual' 且是合法值 ⇒ 用手选；
 *   · line_kind_source === 'auto' ⇒ 用 line_kind（推断结果）或现推；
 *   · 旧数据（无 source）：line_kind !== 'main' ⇒ 视为手选（因为历史上恒为 main，非 main 必是手点）；
 *                    line_kind === 'main' ⇒ 按名称推断（无法区分"手选主料"与"出厂默认"，如实按推断处理）。
 */
function resolveKind(line) {
  const ln = line || {};
  const k = String(ln.line_kind || '').trim();
  const src = String(ln.line_kind_source || '').trim();
  const valid = (v) => LINE_KINDS_OK.indexOf(v) >= 0;
  if (src === 'manual' && valid(k)) return k;
  if (src === 'auto') return valid(k) ? k : inferKind(ln.material_name);
  if (k && k !== 'main' && valid(k)) return k;
  return inferKind(ln.material_name);
}
const LINE_KINDS_OK = ['main', 'aux', 'season', 'semi', 'pack'];

/**
 * 构造克数表（无任何价格）。
 * @param {object} p
 *   p.card   {object} 卡 doc（name/card_code/version/calc_mode/batch_output/updated_at）
 *   p.lines  {Array}  明细行（material_name/brand_spec/quantity/purchase_unit/line_kind/line_kind_source）
 *   p.exportDate {string}
 *   p.dataDate   {string}
 * @returns {object} { header, body, sections, scopeLabel, batchOutput, mode }
 */
function buildGramCard(p) {
  const card = (p && p.card && typeof p.card === 'object') ? p.card : {};
  const lines = Array.isArray(p && p.lines) ? p.lines : [];
  // calc_mode: 1=单份（A）/ 2=整锅（B）；存量缺字段按单份兜底（与 getCostCard 同口径）
  const mode = card.calc_mode === 2 || card.calc_mode === '2' ? 'B' : 'A';
  const out = Number(card.batch_output) > 0 ? Number(card.batch_output) : null;
  const gramUnit = (typeof card.batch_unit === 'string' && card.batch_unit) ? card.batch_unit : '份';
  const scopeLabel = mode === 'B'
    ? ('整锅投料量（一锅出 ' + (out || 1) + ' ' + gramUnit + '）')
    : '每份用量';

  const grouped = { main: [], aux: [], season: [], semi: [], pack: [] };
  for (const ln of lines) {
    const name = String((ln && ln.material_name) || '').trim();
    if (!name) continue;
    const spec = String((ln && ln.brand_spec) || '').trim();
    const qty = Number(ln && ln.quantity) || 0;
    grouped[resolveKind(ln)].push({
      name: spec ? (name + '（' + spec + '）') : name,
      qty,
      unit: unitOfLine(ln),
    });
  }

  // 三段：主辅料（main/aux/semi）+ 调料 + 包装其他；段内保留原顺序
  const body = [];
  const sec = (title, arr) => {
    if (!arr.length) return;
    body.push([title, '', '']);
    for (const r of arr) body.push([r.name, r.qty, r.unit]);
  };
  sec('【主料】', grouped.main);
  sec('【辅料】', grouped.aux);
  if (grouped.semi.length) sec('【半成品】', grouped.semi);
  sec('【调料】', grouped.season);
  if (grouped.pack.length) sec('【包装/其他】', grouped.pack);

  return {
    header: GRAM_HEADER.slice(),
    body,
    scopeLabel,
    mode,
    batchOutput: out,
    sections: {
      main: grouped.main.length, aux: grouped.aux.length, semi: grouped.semi.length,
      season: grouped.season.length, pack: grouped.pack.length,
    },
    totals: {
      rows: body.filter((r) => String(r[0]).charAt(0) !== '【').length,
    },
  };
}

function buildGramSheets(result, p) {
  const card = (p && p.card) || {};
  const dataDate = (p && p.dataDate) || '';
  const exportDate = (p && p.exportDate) || '';
  const title = String(card.name || '').slice(0, 24) || '菜品';
  const name = (title + '·克数表').slice(0, 31);
  const W = GRAM_HEADER.length;
  const line = (cells) => {
    const r = cells.slice(0, W);
    while (r.length < W) r.push('');
    return r;
  };
  const rows = [];
  rows.push(line(['标准配方卡（克数表）· ' + title]));
  rows.push(line(['菜品编码', card.card_code || '', '版本 ' + (card.version || 1)]));
  // 🔴 口径行：说清这张纸上的数字是「一份」还是「一锅」
  rows.push(line(['用量口径', result.scopeLabel]));
  rows.push(line(['数据更新', dataDate || '未知', '导出 ' + exportDate]));
  rows.push(line([]));
  for (const r of result.body) rows.push(line(r));
  rows.push(line([]));
  rows.push(line(['说明：本表只写投料克数，不含任何价格与成本。']));
  return [{ name: name, header: GRAM_HEADER, rows }];
}

module.exports = {
  SEASON_RE, AUX_RE, SEMI_RE, PACK_RE, FOOD_CORE_RE,
  inferKind, sectionOf, wanToYuan, fenToYuan,
  buildRecipeCard, buildRecipeSheets, FREE_HEADER, PAID_COLS,
  GRAM_HEADER, UNIT_FAMILY, FAMILY_BASE_WORD, baseUnitOf, unitOfLine, resolveKind,
  buildGramCard, buildGramSheets,
};
