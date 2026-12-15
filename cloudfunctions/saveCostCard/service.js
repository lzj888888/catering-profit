// cloudfunctions/saveCostCard/service.js —— 批次 3 · POC2 成本卡保存（Service 层纯逻辑，嵌快照 / 判环 / 成本引擎）
//
// ⚠️ 本函数包自包含：云函数无法跨包 require，故把 calcBom 的成本引擎 + detectCycle 的 DFS 判环
//    在这里各内联一份。与 calcBom/service.js 及 detectCycle/service.js 保持**同源同口径**；
//    锚点由 saveCostCard/selftest.js 与 calcBom/selftest.js 双侧核对，防漂移。
//
// 核心公式（与 calcBom 一致，见其文件头注释）：
//   净料单位成本 = round4(采购单价÷换算系数÷(出成率/100))，以「万分之一元」整数表达；
//   明细合计      = Σ(用量 × 净料单位成本快照)，高精度累积；
//   单品总成本     = (明细合计 + 辅料) ÷ (1 − 制作损耗率 ÷ 100)，**仅最后一步 round 到分**；
//   模式 B 单份     = 整批总成本 ÷ 本批次产出份数（整批辅料勿×份数）。
//
// 快照机制（核心红线）：保存瞬间，把每个原料当时的 net_unit_cost 复制进明细行快照，
//   之后改原料价**不影响**已保存成本卡。本函数只构建「快照明细 + 算好的输出」，不接触 DB。

// ===================== 单位换算 / 精度（与 calcBom 同款） =====================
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

// ===================== 快照明细构建 =====================
/**
 * 把「成本卡行（material_id + qty）」映射为「带净料单位成本快照的行」。
 * @param {Array<{material_id:string,quantity:number}>} cardLines 用户录入行
 * @param {Map<string,object>} materialsById 原料映射（含对应 shop_material 文档字段）
 * @returns {{ lines: Array, childVirtualIds: Array<string> }}
 *   lines[].net_unit_cost 为「万分」整数快照；childVirtualIds = 本卡引用的虚拟半成品 id（判环用）
 * @throws {code:'RESOURCE_NOT_FOUND'} 引用了不存在的/软删原料
 */
function buildSnapshotLines(cardLines, materialsById) {
  const lines = [];
  const childVirtualIds = [];
  for (const ln of (cardLines || [])) {
    // 🔴 R896q（三司会诊定案·S2）：**缺换算的原料不许进成本卡**。
    //   实测后果：convert_factor<=0 时 netUnitCostWan 按 1 算 ⇒ 若原料档案里 net 是 0，
    //   菜品该项成本算成 **0 分**（不是虚高，是虚低）⇒ 毛利虚高、零报错。
    //   口径（两家审过的精确分支，不用 `!== 2` 那种会把未来新类型静默放过的写法）：
    //     · 原料行(input_type=1)：cf 必须 >0 且有限；否则整卡拒收（原子性：一行非法全卡不存）
    //     · 手工行(input_type=2)：**不受本校验约束**（它没有原料档案，正常路径已被
    //       index.js:195 的 .filter(l => l.input_type !== 2) 挡在外面；此处 continue 是防御未来直调）
    //     · 虚拟原料(is_virtual)：不受 cf 约束（成本来自子卡汇总，本身不是采购原料）
    if (Number(ln.input_type || 1) === 2) continue;
    const mat = materialsById.get(String(ln.material_id));
    if (!mat) {
      const e = new Error(`原料 ${ln.material_id} 不存在或已软删`);
      e.code = 'RESOURCE_NOT_FOUND';
      throw e;
    }
    if (mat.is_virtual) childVirtualIds.push(String(ln.material_id));
    if (!mat.is_virtual) {
      const cf = Number(mat.convert_factor);
      if (!Number.isFinite(cf) || cf <= 0) {
        const e = new Error(`原料「${mat.name || ln.material_id}」缺少换算（1 个采购单位等于多少克/毫升/个），无法算成本。请先去原料档案补全，再建这张成本卡。`);
        e.code = 'MATERIAL_CONVERT_MISSING';
        throw e;
      }
    }
    lines.push({
      material_id: String(ln.material_id),
      material_name: mat.name || '',
      quantity: Number(ln.quantity) || 0,
      net_unit_cost: Number(mat.net_unit_cost) || 0, // 万分快照（保存时上手复制）
      // 任务1（S0）：快照补 5 字段（v1.0 M3.3 保存快照机制要求 7 项，连同上面的 name/net_unit_cost 共 7 项）
      brand_spec: mat.brand_spec || '',
      purchase_unit: mat.purchase_unit || '',
      purchase_price: mat.purchase_price != null ? mat.purchase_price : 0, // 整数分，直接取不换算
      convert_factor: mat.convert_factor != null ? mat.convert_factor : 0,
      yield_rate: mat.yield_rate != null ? mat.yield_rate : 0,
      // R896ns：基准单位随快照落库（克/毫升/个）。克数表要用它写「用量｜单位」。
      //   不落就会重蹈 R798 的坑：只能从采购单位推族，「瓶」→个、「箱」→个，
      //   而实际基准是毫升/克 ⇒ 印出「生抽 15 个」这种错行。
      //   老数据无此字段 ⇒ 导出侧回落 baseWordOf(purchase_unit)（与改前行为一致，不回归）。
      base_unit: mat.base_unit || '',
      // R896ns：组件分类来源（manual=老板手选 / auto=按名推断）。
      //   历史缺陷：出厂值恒为 main 且导出无条件按名猜 ⇒ 手选被覆盖（R626）。
      line_kind: ln.line_kind || '',
      line_kind_source: ln.line_kind_source || '',
    });
  }
  return { lines, childVirtualIds };
}

// ===================== 成本引擎（与 calcBom.calcCostCard 同款） =====================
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

// ===================== 循环引用预检（与 detectCycle 同款 DFS） =====================
// edgesFromVirtual：Map<虚拟半成品id, 它引用的虚拟半成品id[]>（已有半成品图）
// 本次保存会成为虚拟半成品 outputId，其 lines 引用了 childVirtualIds。
// 若从 child 沿已有「半成品→被引半成品」链能回到 outputId（或产自分自引）→ 判环。
const MAX_DEPTH = 5;
function wouldCreateCycle(outputId, childVirtualIds, edgesFromVirtual) {
  if (!outputId) return false;
  if (childVirtualIds.includes(outputId)) return true; // 直接引用自身
  for (const start of childVirtualIds) {
    // DFS 从 start 出发看能否回到 outputId
    const stack = [String(start)];
    const visiting = new Set();
    const dfs = (node, depth) => {
      if (depth > MAX_DEPTH) return true;
      if (String(node) === String(outputId)) return true;
      visiting.add(node);
      const kids = edgesFromVirtual.get(String(node)) || [];
      for (const k of kids) {
        if (stack.includes(k) || visiting.has(k)) return true;
        stack.push(k);
        if (dfs(k, depth + 1)) return true;
        stack.pop();
      }
      visiting.delete(node);
      return false;
    };
    if (dfs(start, 1)) return true;
  }
  return false;
}


// 🔴 R926z：模式 B 产出单位（份/斤/两/克/毫升）→ 虚拟半成品原料的档案字段。
//   · 份（默认/旧卡）保持原口径：purchase_unit='份'、convert_factor=1、net=unitCostFen×100（万分/基准单位）
//   · 重量/体积单位：purchase_unit 选真单位；convert_factor 取基准换算（斤500/两50/克1/毫升1）；
//     net_unit_cost **直接按整批总成本 ÷ 总克(毫升)数**算（万分/克），不能拿按"份"四舍五入到分的
//     unitCostFen 反推——克价常不足 1 分，会放大误差。
const VIRTUAL_BATCH_UNITS = ['份', '斤', '两', '克', '毫升'];
const BATCH_UNIT_FACTOR = { '斤': 500, '两': 50, '克': 1, '毫升': 1 };
function virtualMaterialFields(batchTotalFen, unitCostFen, batchOutput, batchUnit) {
  const u = VIRTUAL_BATCH_UNITS.indexOf(batchUnit) >= 0 ? batchUnit : '份';
  const out = Number(batchOutput) > 0 ? Number(batchOutput) : 1;
  if (u === '份') {
    return { purchase_unit: '份', purchase_price: Math.round(Number(unitCostFen) || 0), convert_factor: 1,
      base_unit: '', yield_rate: 100, net_unit_cost: Math.round((Number(unitCostFen) || 0) * 100) };
  }
  const factor = BATCH_UNIT_FACTOR[u];
  const totalFen = (batchTotalFen != null && Number.isFinite(Number(batchTotalFen)))
    ? Number(batchTotalFen) : Math.round((Number(unitCostFen) || 0) * out);
  const totalBase = out * factor;
  return {
    purchase_unit: u,
    purchase_price: Math.round(totalFen / out),   // 展示用每单位（分）；真值看 net_unit_cost
    convert_factor: factor,
    base_unit: u === '毫升' ? '毫升' : '克',
    yield_rate: 100,
    net_unit_cost: Math.round((totalFen * 100) / totalBase), // (分×100=万分) ÷ 克(毫升) = 万分/基准单位
  };
}

module.exports = { netUnitCostWan, buildSnapshotLines, calcCostCard, wouldCreateCycle, MAX_DEPTH, judgeCardQuota, pickDependentCards, virtualMaterialFields };

// ===================== M3.22（批次 A1）· 成本卡配额判定（纯函数，可独立单测）=====================
// 🔴 引擎段（netUnitCostWan / buildSnapshotLines / calcCostCard / wouldCreateCycle）一字未改；
//   本函数**只新增**、不碰引擎，module.exports 仅追加 judgeCardQuota（不改动/重排既有导出）。
// 额度唯一真相源 = feature_permissions.plan_free.limits（Controller 读入后注入）。
// 维度铁律：按 shop_id 统计活跃逻辑卡号数（card_code 去重、版本不计、is_deleted=false 由 DataAdapter 过滤）。

/**
 * 成本卡配额判定（纯逻辑，不引 SDK）。
 * @param {object} limits { shop, cost_card, hard_shop, hard_card }（缺失/该 scope 值缺失 ⇒ 抛 SYSTEM_ERROR）
 * @param {number} activeCount 该 shop_id 下活跃逻辑卡号数（card_code 去重后的大小）
 * @param {boolean} [isPaid] R215b：付费档 ⇒ 跳过免费额度、只留硬上限（缺省 false ⇒ 行为不变）
 * @returns {{ hit_free_limit:boolean, hit_hard_limit:boolean, free_limit:number, hard_limit:number, is_paid:boolean }}
 * @throws {{code:'SYSTEM_ERROR'}} limits 缺失或 cost_card/hard_card 缺失
 */
function judgeCardQuota(limits, activeCount, isPaid) {
  const used = Number(activeCount) || 0;
  const freeLimit = limits && limits.cost_card;
  const hardLimit = limits && limits.hard_card;
  if (freeLimit === undefined || freeLimit === null || hardLimit === undefined || hardLimit === null) {
    const e = new Error('配额配置缺失（plan_id=plan_free，scope=cost_card）');
    e.code = 'SYSTEM_ERROR'; // 与 common/errors.js::ERROR_CODES.SYSTEM_ERROR 同值（本 Service 层零依赖，不 require common）
    throw e;
  }
  const paid = !!isPaid;                   // 缺省 false ⇒ 既有调用方（selftest）行为不变
    // 🔴 R215b：付费档解锁「账套/卡数不限」（specs 01_架构总览:167、04_核对清单:118）。
    //   付费期 ⇒ 跳过免费额度，只留硬上限（hit_hard_limit 不受影响，付费也受 200 限制）。
    //   权益到期后 isPaid 回落 false ⇒ 自动回到「只冻结新增、存量照常可用」（方案 A，不删任何存量）。
  return {
    free_limit: freeLimit,
    hard_limit: hardLimit,
    is_paid: paid,
    hit_free_limit: !paid && used >= freeLimit,
    hit_hard_limit: used >= hardLimit,
  };
}
// ===================== R786（交叉审计）· 半成品 → 依赖它的成品卡 =====================
// 背景：成本卡是快照隔离。改了半成品（改配方 / 同步原料价）之后，引用它的成品卡**不会跟着变**，
//   改前没有任何提示 ⇒ 老板以为 10 道用红油的菜都更新了，实际全是旧成本。
// 纪律（与 M3.19「影响面页只展示、绝不一键改卡」同一条）：这里只**报出**名单，绝不自动级联改卡。
// 三条不变量（少一条就让提示虚增或指错）：
//   ① 只认**最新版本** —— 旧版本明细行还在库里（只 INSERT 不 UPDATE），算进来会虚增数量；
//   ② 排除半成品自己 —— 否则红油卡会把自己算成"用到红油"；
//   ③ 同一张卡只出现一次（去重：一张卡若有两行都引用它）。
// ⚠️ 本函数在 saveCostCard / syncCostCard 两个包内各有一份**逐字相同**的副本
//   （云函数不能跨包 require）。一致性由 tools/check_material_price_impact.js 的 ⑭ 组对拍。
/**
 * @param {Array<object>} allCards 全店 shop_cost_card 行（含全部历史版本）
 * @param {Array<object>} allLines 全店 shop_cost_card_line 行
 * @param {string} virtualMaterialId 被改动的虚拟原料 id（空 ⇒ 返回空数组）
 * @param {string} selfCardCode 半成品自己的 card_code（要排除）
 * @returns {Array<{card_code:string, name:string}>}
 */
function pickDependentCards(allCards, allLines, virtualMaterialId, selfCardCode) {
  const out = [];
  const vid = String(virtualMaterialId || '');
  if (!vid) return out;
  // ① card_code → 最新版本号 + 名称
  const latest = new Map();
  for (const c of (allCards || [])) {
    const code = String((c && c.card_code) || '');
    if (!code) continue;
    const v = Number(c.version) || 0;
    const cur = latest.get(code);
    if (!cur || v > cur.version) latest.set(code, { version: v, name: (c && c.name) || '' });
  }
  const seen = new Set();
  for (const ln of (allLines || [])) {
    if (String((ln && ln.material_id) || '') !== vid) continue;
    const code = String((ln && ln.card_code) || '');
    if (!code) continue;
    if (code === String(selfCardCode || '')) continue;        // ② 排除自己
    const L = latest.get(code);
    if (!L) continue;                                          // 卡已软删/不存在
    if ((Number(ln.card_version) || 0) !== L.version) continue; // ① 只认最新版本
    if (seen.has(code)) continue;                               // ③ 去重
    seen.add(code);
    out.push({ card_code: code, name: L.name });
  }
  return out;
}
