// cloudfunctions/getMaterial/service.js —— 纯函数：DB 原料文档 → 出参（含净料单位成本）。
// 净料单位成本口径（与 calcBom 严格一致）：round4(采购单价÷换算系数÷(出成率/100))，以「万分」整数表达。
const { ERROR_CODES } = require('./common');

// 与 calcBom/service.js 完全一致（单源同口径）：净料单位成本 = round 到 4 位小数（元）→ 万分整数。
// 保持与 calcBom.service.netUnitCostWan 相同的实现，防止快照口径漂移。
function netUnitCostWan(purchasePriceFen, convertFactor, yieldRate) {
  // 🔴 R298（D2）：出成率 / 换算系数**夹紧**（口径同前端 utils/units.js::yieldRateOf：未填=100）。
  //   原实现裸除 ⇒ yieldRate=0 时 ÷0 = Infinity、缺失时 NaN、>100 时成本被系统性低估（静默错账）。
  //   手工行路径（saveCostCard/index.js）云端**无 validate 兜底** ⇒ 必须在本函数内 fail-closed。
  //   越界 / 缺失 / 非数 ⇒ 100（不折损，中性值）；换算系数 ≤0 ⇒ 1。
  const y = Number(yieldRate);
  const yr = (Number.isFinite(y) && y > 0 && y <= 100) ? y : 100;
  const cf = Number(convertFactor) > 0 ? Number(convertFactor) : 1;
  const yuan = (purchasePriceFen / 100) / cf / (yr / 100);
  return Math.round(yuan * 10000);
}

// DB 原料文档 → 契约出参条目 { id, name, is_virtual, unit_cost_fen, net_unit_cost, ... }。
// unit_cost_fen：展示用「分」单位成本（元→分）；net_unit_cost：万分整数（精确快照值）。
function docToOutput(doc) {
  const costWan = Number(doc.net_unit_cost);
  const unitCostFen = Math.round(costWan / 100); // 万分 → 分（1 万分 = 0.01 元 = 1 分）
  return {
    id: doc.id || doc.material_id || doc._id,
    name: doc.name || '',
    brand_spec: doc.brand_spec || '',
    purchase_unit: doc.purchase_unit || '',
    // 🔴 R793（自测抓出）：写侧已经存了 base_unit，**读侧白名单没跟上** ⇒ 前端拿不到，
    //   于是「改完单位还是变回个」。写侧改了必须同时改读侧——这是 R297-⑥ 同族的老坑。
    base_unit: doc.base_unit || '',
    // 🔴 R798：原始录入留痕（老板填的 20 斤），列表据此显示「1件=20斤（=10000克）」
    entry_qty: doc.entry_qty || 0,
    entry_unit: doc.entry_unit || '',
    purchase_price_fen: doc.purchase_price != null ? doc.purchase_price : 0,
    convert_factor: doc.convert_factor != null ? doc.convert_factor : 1,
    yield_rate: doc.yield_rate != null ? doc.yield_rate : 100,
    is_virtual: !!doc.is_virtual,
    net_unit_cost: costWan,                 // 万分整数（0.0001元），精确快照值
    unit_cost_fen: unitCostFen,             // 分整数（用万分换算）
    // M3.30（批次 P0）：三可选字段（供列表搜索/分类筛选；aliases 为 JSON 数组字符串，仅检索用）
    category: doc.category || '',
    aliases: doc.aliases || '[]',
    remark: doc.remark || '',
    // M3.20（批次 B 收尾）：std_key 原样返回（本料取自词库哪一条；只读提示用，云端不校验）
    std_key: doc.std_key || '',
    // round156：列表排序用（「最近编辑在前」）。**原料列表此前一个时间字段都没有** ⇒ 排序无从谈起。
    //   存量原料可能没有 updated_at ⇒ 退回 created_at（fail-soft，不回填）。
    updated_at: doc.updated_at != null ? doc.updated_at : (doc.created_at != null ? doc.created_at : 0),
  };
}

module.exports = { docToOutput, netUnitCostWan, ERROR_CODES };