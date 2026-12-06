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

module.exports = {
  SEASON_RE, AUX_RE, SEMI_RE, PACK_RE, FOOD_CORE_RE,
  inferKind, sectionOf, wanToYuan, fenToYuan,
  buildRecipeCard, buildRecipeSheets, FREE_HEADER, PAID_COLS,
};
