// cloudfunctions/getCostCard/service.js —— 纯函数：成本卡/明细行 doc → 出参（snake_case 契约形态）。
// 最新版本判定（默认返回最新）= card_code 下 version 最大者（版本自然数递增，只 INSERT 不 UPDATE）。
const { ERROR_CODES } = require('./common');
const { specsFromJson } = require('./common');

// 版本行 doc → 出参条目（不含明细行，明细另行装配）
function cardToOutput(doc) {
  return {
    card_code: doc.card_code || '',
    version: doc.version || 1,
    // 🔴 R387（AI 解释锚点）：统一的「这份结论来自哪张卡的哪一版」。
    //   为什么不用 _id / card_row_id：它们是**库内主键**，跨环境（dev/prod）不稳定，
    //   换环境后引用就失效；而 (card_code, version) 是业务键，重建库也认得。
    //   kind 留给以后 M1 月度（kind:'month'）等复用同一形状，避免每个模块各造一套。
    inputs_ref: { kind: 'cost_card', card_code: doc.card_code || '', version: doc.version || 1 },
    name: doc.name || '',
    category: doc.category || '',
    tags: doc.tags || '',
    // 🔴 R917：别名出参（**数组**，与 specs 同一范式：库里存 JSON 字符串，出参一律数组）。
    //   为什么必须在这里出来：编辑页要回显「已经填过哪些别名」；
    //   不给的话老板改别的时候看不到原来的，一保存就覆盖成空 ⇒ 静默丢数据。
    //   存量卡无此字段 ⇒ 空数组（fail-soft）。解析用单源，吃 JSON串/数组/逗号串三种形态。
    aliases: (() => {
      const { parseAliases } = require('./cx_dishCardIndex');
      // 传空 selfName：这里只做回显，不该因为「别名==卡名」就把已有数据悄悄吞掉
      // （清洗在写侧做，读侧照实返回，老板自己看得见才好改）
      return parseAliases(doc.aliases, '');
    })(),
    // M3.16（批次 C）：卡片类型（1=单品 / 3=套餐）。存量卡缺字段 ⇒ 1（fail-soft）。
    card_type: doc.card_type === 3 ? 3 : 1,
    calc_mode: doc.calc_mode === 2 ? 'B' : 'A',
    batch_output: doc.batch_output != null ? doc.batch_output : null,
    batch_unit: doc.batch_unit || '份',
    loss_rate: doc.loss_rate != null ? doc.loss_rate : 0,
    aux_fen: doc.aux_cost != null ? doc.aux_cost : 0,
    price_fen: doc.price_list != null ? doc.price_list : 0,
    price_promo_fen: doc.price_promo != null ? doc.price_promo : 0,
    total_cost_fen: doc.total_cost != null ? doc.total_cost : 0,
    material_total_fen: doc.material_total_fen != null ? doc.material_total_fen : 0,
    gross_profit_fen: doc.gross_profit_fen != null ? doc.gross_profit_fen : 0,
    gross_margin_pct: doc.gross_margin_pct != null ? doc.gross_margin_pct : 0,
    reverse_price_fen: doc.reverse_price_fen != null ? doc.reverse_price_fen : 0,
    created_at: doc.created_at != null ? doc.created_at : 0,
    // round156：列表排序用（「最近编辑在前」）。改前只出 created_at ⇒ 老板改完一道菜回到列表，
    //   它仍停在原位（"看着乱"的直接来源）。存量卡可能没有 updated_at ⇒ 退回 created_at（fail-soft）。
    updated_at: doc.updated_at != null ? doc.updated_at : (doc.created_at != null ? doc.created_at : 0),
    // M3.15（R150）：多规格定义快照（TEXT/JSON ⇒ 出参一律**数组**）。
    //   存量卡无此字段 ⇒ `specsFromJson(undefined)` 返回 []（fail-soft，不报错不回填）。
    specs: specsFromJson(doc.specs_json),
    lines: [],
  };
}

// 明细行 doc → 出参（含净料单位成本快照）
function lineToOutput(doc) {
  return {
    material_id: doc.material_id || '',
    material_name: doc.material_name || '',
    quantity: doc.quantity != null ? doc.quantity : 0,
    net_unit_cost: doc.net_unit_cost != null ? doc.net_unit_cost : 0, // 万分整数快照
    line_net_cost_fen: doc.line_net_cost != null ? doc.line_net_cost : 0,
    // 任务1（S0）：快照 5 字段出参（fail-soft：存量行缺这 5 字段 ⇒ 给缺省值，不报错不回填）
    brand_spec: doc.brand_spec || '',
    purchase_unit: doc.purchase_unit || '',
    purchase_price: doc.purchase_price != null ? doc.purchase_price : 0,
    convert_factor: doc.convert_factor != null ? doc.convert_factor : 0,
    yield_rate: doc.yield_rate != null ? doc.yield_rate : 0,
    // M3.14（R150）：组件分类 + 分组名出参（存量行缺字段 ⇒ 'main' / ''）
    input_type: doc.input_type === 2 ? 2 : 1,
    line_kind: doc.line_kind || 'main',
    group_name: doc.group_name || '',
    // M3.16（批次 C）：套餐子卡行出参（存量行缺字段 ⇒ 1 / '' / 0）
    line_type: doc.line_type === 2 ? 2 : 1,    // 1 = 原料行 / 2 = 子卡行
    sub_card_ref: doc.sub_card_ref || '',
    sub_version: doc.sub_version != null ? doc.sub_version : 0,
    // 🔴 R640c（真机第三次复测扒出来的）：本函数是**白名单投影** —— 没列在这里的字段一律不出参。
    //   R639/R640b 把原单位口径加在「提交 → 校验 → 快照 → 落库」四层，
    //   但**到这里被滤掉** ⇒ 前端拿不到 ⇒ 回落克价 ⇒ 老板看到的还是「0.00x 元/克」。
    //   ⚠️ 这条链是五层：提交 → 校验 → 快照 → 落库 → **出参投影**，任何一层漏了都白做。
    //   存量行缺这三个字段 ⇒ 给缺省值（fail-soft），前端据此回落克价，不瞎猜。
    price_unit: doc.price_unit || '',
    manual_price_fen: doc.manual_price_fen != null ? doc.manual_price_fen : 0,
    manual_yield: doc.manual_yield != null ? doc.manual_yield : 0,
  };
}

// 🔴 R547（M6）：全店明细行 → 「卡行 _id → 该卡的行数组」。
//   为什么放在 service（纯函数）而不是 Controller：Controller 要 require wx-server-sdk，
//   本机 node 跑不了 ⇒ 放在那里就**测不到**，只能靠"读代码觉得对"（本仓最忌讳的判据）。
//   为什么必须"一次取全 + 内存分组"：原来在 for 循环里逐卡查（N 张卡 = N 次串行往返）。
//   三条不变量（改这段必须同时满足）：
//     ① 只按 `cost_card_row_id` 分组（卡 `_id` 是版本行的物理主键），孤儿行（无该字段）丢弃；
//     ② 组内**保持库返回顺序**（不排序：排序属展示层）。
function groupLinesByCard(rows) {
  const byRow = new Map();
  for (const ln of (rows || [])) {
    const rid = ln && ln.cost_card_row_id;
    if (!rid) continue;
    if (!byRow.has(rid)) byRow.set(rid, []);
    byRow.get(rid).push(lineToOutput(ln));
  }
  return byRow;
}

/**
 * 🔴 R896v（三司会诊 R896u 定案）：这张卡是不是「按旧价算的」。
 *
 * 为什么要有（实测后果）：巴沙鱼 10 元 → 100 元，成本卡里的酸菜鱼还是 0.15 元，
 *   实际该是 1.50 元。老板在**列表**上扫一眼看到 0.15，按它定价 ⇒ 每份亏 1.35 元，且零提示。
 *   列表是决策界面，显示旧数据不标注 = 误导性决策依据。
 *
 * 判据（刻意 fail-closed，宁可少标不可误标）：
 *   · 只比 **net_unit_cost 快照 vs 原料当前净料单位成本** —— 不比 purchase_price：
 *     换算率/出成率变了但净料价没变时，对菜品成本毫无影响，标「旧价」就是误报。
 *   · 手工行（input_type=2）没有原料档案 ⇒ 跳过
 *   · 套餐子卡行（line_type=2）成本来自子卡 ⇒ 跳过（子卡自己有独立提示）
 *   · 原料已软删 / 查不到当前净料价 ⇒ **不标**（无法比较时不能瞎标）
 *   · 空卡 / 无行 ⇒ 不标
 *
 * @param {Array} lines 该卡明细行（含 material_id / net_unit_cost / input_type / line_type）
 * @param {Map<string, number>} curNetByMat material_id → 当前 net_unit_cost（万分之元）
 * @returns {{stale: boolean, names: string[]}} names 最多 3 个，供提示用
 */
function isPriceStale(lines, curNetByMat) {
  const out = { stale: false, names: [] };
  if (!Array.isArray(lines) || !curNetByMat) return out;
  for (const l of lines) {
    if (Number(l.input_type) === 2 || Number(l.line_type) === 2) continue;
    const mid = String(l.material_id || '');
    if (!mid || !curNetByMat.has(mid)) continue;
    const cur = Number(curNetByMat.get(mid));
    const snap = Number(l.net_unit_cost);
    if (Number.isFinite(cur) && Number.isFinite(snap) && cur !== snap) {
      out.stale = true;
      if (out.names.length < 3) out.names.push(String(l.material_name || ''));
    }
  }
  return out;
}

/**
 * 🔴 R896z（三司会诊 R896x/R896y 定案）：套餐卡是不是「成本待同步」。
 *
 * 与 isPriceStale 分开：单品的中间态是「原料涨了、卡没同步」（该消除）；
 *   套餐的中间态是「子卡成本变了、套餐快照还锁在旧版本」（快照隔离的设计特性）。
 *   ⇒ 两者是**不同性质**的事，文案也不同（单品「旧价」/ 套餐「成本待同步」），不能混用一个函数。
 *   （豆包原话：套餐标「旧价」会被读成"售价过时了"；功夫也反对混用。）
 *
 * 判据（豆包给的精确口径，两家认可）：
 *   · 比「套餐行存的子卡成本」vs「该子卡**最新已发布版本**的成本」——不比版本号
 *     （子卡改名/只升版但成本没变 ⇒ 不标）
 *   · 套餐行的 net_unit_cost = 子卡单份成本(分) × 100 ⇒ 还原成分再比（整数比较，不用浮点）
 *   · **舍入尾差不强提醒**（两家都提）：差异 ≥0.5 元 或 相对 ≥5% 才算
 *     —— 四舍五入差 1 分就亮标签是噪音（功夫：「1 分钱变化也算太敏感」）
 *   · 子卡已删 / 查不到最新版 ⇒ 不标（fail-closed）
 *   · 只返回一个布尔（卡级聚合，一个套餐一个标签，不逐行标）
 *
 * @param {Array} lines 该卡的明细行
 * @param {Map<string, {total_cost:number}>} latestCardByCode card_code → 该卡最新版本 doc
 * @returns {{stale: boolean, names: string[]}}
 */
function isComboStale(lines, latestCardByCode) {
  const out = { stale: false, names: [] };
  if (!Array.isArray(lines) || !latestCardByCode) return out;
  for (const l of lines) {
    if (Number(l.line_type) !== 2) continue;          // 只看子卡行
    const ref = String(l.sub_card_ref || '');
    if (!ref) continue;
    const latest = latestCardByCode.get(ref);
    if (!latest) continue;                             // 子卡已删/找不到 ⇒ 不标（fail-closed）
    const snapFen = Number(l.net_unit_cost) / 100;      // 行里存的是 分×100
    const curFen = Number(latest.total_cost);           // 子卡最新版本成本（分）
    if (!Number.isFinite(snapFen) || !Number.isFinite(curFen)) continue;
    const diffFen = Math.abs(curFen - snapFen);
    const pct = snapFen > 0 ? diffFen / snapFen : 1;
    // 舍入尾差不提醒：差异 ≥0.5 元 或 相对 ≥5%（两家都要求，防噪音）
    if (diffFen >= 50 || pct >= 0.05) {
      out.stale = true;
      if (out.names.length < 3) out.names.push(String(l.sub_card_ref || ''));
    }
  }
  return out;
}

/**
 * 🔴 R896aa（李老师拍板：「团购定价要的是此刻的真实成本，不是半年前的快照」）：
 * 按**当前**原料净料价重算这张卡的成本与毛利 —— 只算给你看，**不落库、不动任何数据**。
 *
 * 为什么必须有（这是标记的另一半）：标记只说「这卡旧了」，但没给「现在应该是多少」。
 *   老板拿它做团购定价时，仍然要自己去点同步、再回来看 ⇒ 不顺畅、结果也不放心。
 *   有了这个数，他一眼就能判断"要不要调价、要不要同步"。
 *   这同时满足豆包的条件：「批量同步前要看得到成本、毛利前后差异」。
 *
 * 口径（必须与 saveCostCard / syncCostCard 完全一致，否则会算出一个"第三个真相"）：
 *   · 走同一个 calcCostCard 引擎，入参字段与主表同源（loss_rate / aux_fen / price_fen / batch_output）
 *   · 原料行换成当前 net_unit_cost；手工行(input_type=2)与子卡行(line_type=2)保持原值
 *   · **套餐**的「当前」= 用子卡**最新已发布版本**的成本重算（与 syncCostCard 的套餐分支同口径；
 *     子卡自己若也是旧价，那是子卡的问题，套餐同步后拿到的就是这个数）
 *   · 算不出来（引擎抛错）⇒ 返回 null，**不编数**（fail-closed）
 *
 * @param {object} cardDoc   卡的主表 doc（含 loss_rate/aux_cost/price_list/batch_output/calc_mode）
 * @param {Array}  lines     该卡明细行
 * @param {Map}    curNetByMat      material_id → 当前 net_unit_cost
 * @param {Map}    latestCardByCode card_code → 子卡最新版本 doc
 * @returns {{cost_fen:number, margin_pct:number}|null}
 */
function calcCurrentCost(cardDoc, lines, curNetByMat, latestCardByCode) {
  if (!cardDoc || !Array.isArray(lines) || lines.length === 0) return null;
  try {
    const fresh = lines.map((l) => {
      if (Number(l.input_type) === 2) return l;                 // 手工行：没有原料档案，保持原值
      if (Number(l.line_type) === 2) {                           // 套餐子卡行：换子卡最新版成本
        const sub = latestCardByCode && latestCardByCode.get(String(l.sub_card_ref || ''));
        if (!sub || sub.total_cost == null) return l;             // 找不到就不换（不编数）
        // 子卡成本(分) × 100 → 万分之元（与 syncCostCard::buildComboLines 同口径）
        return Object.assign({}, l, { net_unit_cost: Number(sub.total_cost) * 100 });
      }
      const cur = curNetByMat && curNetByMat.get(String(l.material_id || ''));
      return (cur == null) ? l : Object.assign({}, l, { net_unit_cost: Number(cur) });
    });
    const out = calcCostCard({
      mode: cardDoc.calc_mode === 2 ? 'B' : 'A',
      lines: fresh,
      auxFen: cardDoc.aux_cost != null ? cardDoc.aux_cost : 0,
      lossPct: cardDoc.loss_rate != null ? cardDoc.loss_rate : 0,
      batchOutput: cardDoc.batch_output != null ? cardDoc.batch_output : 0,
      priceFen: cardDoc.price_list != null ? cardDoc.price_list : 0,
    });
    return { cost_fen: out.unit_cost_fen, margin_pct: out.gross_margin_pct };
  } catch (e) {
    return null;   // 引擎拒算 ⇒ 不编数
  }
}

// 🔴 R896aa：成本引擎**第四份扁平派生副本**（本仓不允许跨云函数共享代码，规范 v1.1 §2 定的是扁平派生）。
//   ⚠️ 必须与 calcBom / saveCostCard / syncCostCard 三份**行为等价** —— 由 tools/check_m3_engine_parity.js 守。
//   逐字复制自 saveCostCard/service.js（R298 B2 十进制安全修复已含），未做任何改动。
function calcCostCard(p) {
  const lines = (p && Array.isArray(p.lines)) ? p.lines : [];
  // R81：mode 白名单（断言式）—— 非法值**抛错**，不再静默兜底 A。
  //   与 validate.js 构成双保险：validate 守入口，这里守引擎（syncCostCard 等旁路也会经过）。
  //   历史兜底会把 'b' / 2 / 'C' / '' / 缺失 静默当 A ⇒ 成本语义悄悄变错且无报错。
  //   'INVALID_PARAM' 与 common/errors.js::ERROR_CODES.INVALID_PARAM 同值（Service 层保持零依赖）。
  if (!p || (p.mode !== 'A' && p.mode !== 'B')) {
    throw { code: 'INVALID_PARAM', msg: 'card.mode 必须是 "A" 或 "B"（当前值：' + JSON.stringify(p && p.mode !== undefined ? p.mode : null) + '）' };
  }
  const mode = p.mode;
  const lossPct = p && Number.isFinite(p.lossPct) ? p.lossPct : 0;
  const auxFen = (p && Number.isFinite(p.auxFen)) ? p.auxFen : 0;

  let detailSumYuan = 0;
  const lineOut = [];
  for (const ln of lines) {
    const qty = Number(ln.quantity) || 0;
    const wan = Number(ln.net_unit_cost) || 0;
    const yuan = qty * (wan / 10000);
    detailSumYuan += yuan;
    // 🔴 R298（B2）：**十进制安全** —— 原式 `Math.round(<元> * 100)` 在半步（真值恰为 x.xx5）会
    //   **少进 1 分**（实测 qty=0.1 × 净料 14500 万分之元 ⇒ 真值 14.5 分，原式取 14）。根因与
    //   `money.yuanToFen` 同一处浮点：`toFixed(10)` 只消 1e-13 量级噪声、不动真实半步。
    //   成本引擎三副本（calcBom / saveCostCard / syncCostCard）**必须同源同口径**。
    lineOut.push({ quantity: qty, net_unit_cost: wan, line_net_cost_fen: Math.round(Number((yuan * 100).toFixed(10))) });
  }
  const materialTotalFen = Math.round(Number((detailSumYuan * 100).toFixed(10)));

  const divisor = 1 - lossPct / 100;
  const rawTotalYuan = (detailSumYuan + auxFen / 100) / divisor;
  let unitCostFen = Math.round(Number((rawTotalYuan * 100).toFixed(10)));

  let batchTotalFen = null;
  if (mode === 'B') {
    batchTotalFen = unitCostFen;
    const out = p.batchOutput && p.batchOutput > 0 ? p.batchOutput : 1;
    unitCostFen = Math.round(batchTotalFen / out);
  }

  const priceFen = p && Number.isFinite(p.priceFen) ? p.priceFen : 0;
  let grossProfitFen = 0, grossMarginPct = 0;
  if (priceFen > 0) {
    grossProfitFen = priceFen - unitCostFen;
    grossMarginPct = Math.round((grossProfitFen / priceFen) * 10000) / 100;
  }
  let reversePriceFen = 0;
  if (p && Number.isFinite(p.targetMarginPct) && p.targetMarginPct > 0 && p.targetMarginPct < 100) {
    reversePriceFen = Math.round(unitCostFen / (1 - p.targetMarginPct / 100));
  }
  return {
    material_total_fen: materialTotalFen,
    lines: lineOut,
    unit_cost_fen: unitCostFen,
    batch_total_fen: batchTotalFen,
    gross_profit_fen: grossProfitFen,
    gross_margin_pct: grossMarginPct,
    reverse_price_fen: reversePriceFen,
  };
}

module.exports = { cardToOutput, lineToOutput, groupLinesByCard, isPriceStale, isComboStale, calcCurrentCost, calcCostCard, ERROR_CODES };