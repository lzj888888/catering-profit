// cloudfunctions/saveCostCard/validate.js —— 入参校验（纯函数）。
// 契约（core/10 §3）：saveCostCard 入参 { shop_id, card:{name,lines:[{material_id,qty}]}, client_request_id }。
// 金额铁律（R27）：*_fen 必须 JSON number（整数分）；字符串一律 INVALID_PARAM。
const { ERROR_CODES } = require('./common');
const { LINE_KINDS, sanitizeSpecs } = require('./common');

// 🔴 R917：别名清洗（写侧唯一入口）。
//   为什么单独抽一个函数而不是塞进 validateInput 里：
//     ① 它要能被单测/守卫直接调（不构造整个 event 就能验边界）
//     ② 规则有硬上限（条数 / 单条长度），改的时候只想看一处
//   规则：
//     · 输入容忍 数组 / JSON 字符串 / 逗号(，,;；、)分隔串 —— 老板三种写法都可能
//     · 逐条 trim + 折叠内部空白；空串丢弃
//     · **排除与卡名本身归一后相同**的条目（那不算别名，会把重名检测搞乱）
//     · 去重（归一后相同只留一条）；最多 20 条、单条最多 30 字（超了截断，不报错——
//       别名是辅助信息，为了它整单保存失败不值得）
function sanitizeAliases(raw, selfName) {
  // 归一函数从公共层取（与本文件其余校验同源，避免又出现第二套归一规则）
  const norm = (s) => {
    if (s == null) return '';
    let t = String(s).trim().replace(/\s+/g, ' ');
    try { t = t.normalize('NFKC'); } catch (e) { /* 老运行时原样 */ }
    return t;
  };
  let arr = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    const s = raw.trim();
    try {
      const p = JSON.parse(s);
      arr = Array.isArray(p) ? p : s.split(/[,，;；、]/);
    } catch (e) {
      arr = s.split(/[,，;；、]/);
    }
  }
  const self = norm(selfName);
  const out = [];
  const seen = new Set();
  for (const a of arr) {
    if (out.length >= 20) break;
    let nm = norm(a);
    if (!nm) continue;
    if (nm.length > 30) nm = nm.slice(0, 30);
    if (nm === self) continue;          // 别名与卡名相同 = 冗余
    if (seen.has(nm)) continue;
    seen.add(nm);
    out.push(nm);
  }
  return out;
}

function validateInput(event) {
  const err = (m) => ({ error: ERROR_CODES.INVALID_PARAM, msg: m });
  if (!event || typeof event !== 'object') return err('event 必须是对象');
  const src = event.input || event;
  if (typeof src.shop_id !== 'string' || !src.shop_id) return err('shop_id 必须是非空字符串');

  const card = src.card;
  if (!card || typeof card !== 'object') return err('card 必须是对象');

  // M3.7（批次 P0）软删分支：card._delete=true 时只校验 card_code，跳过 name/lines 必填。
  if (card._delete === true) {
    if (typeof card.card_code !== 'string' || !card.card_code) return err('删除菜品需提供 card.card_code');
    return {
      error: null,
      shop_id: src.shop_id,
      card: { _delete: true, card_code: card.card_code, name: '', mode: 'A', lines: [], auxFen: 0, lossPct: 0, batchOutput: 0, priceFen: 0, targetMarginPct: 0, specs: [] },
      input: { client_request_id: src.client_request_id || '' },
    };
  }

  if (typeof card.name !== 'string' || !card.name.trim()) return err('card.name 必须是非空字符串');

  // M3.16（批次 C）：卡片类型 card_type —— 1 = 单品（默认）/ 3 = 套餐（2 空置不用）。
  //   ⚠️ 套餐（3）时：明细行是**子卡行**（line_type=2，带 sub_card_ref + 份数），
  //     不是原料行（material_id）；核算模式固定 mode='A'（份聚合）。
  const rawCardType = (card.card_type === undefined || card.card_type === null) ? 1 : Number(card.card_type);
  if (rawCardType !== 1 && rawCardType !== 3) {
    return err('card.card_type 非法（当前值：' + JSON.stringify(card.card_type) + '；合法值：1=单品 / 3=套餐）');
  }
  const cardType = rawCardType;

  const lines = card.lines || [];
  if (!Array.isArray(lines)) return err('card.lines 必须是数组');
  if (lines.length === 0) return err('card.lines 不能为空');
  const cLines = [];
  for (const ln of lines) {
    if (!ln || typeof ln !== 'object') return err('明细行必须是对象');
    const qty = ln.qty != null ? ln.qty : ln.quantity;
    if (typeof qty !== 'number' || !isFinite(qty) || qty <= 0) {
      return err(`明细行的 qty/quantity 必须是 >0 的 number（克或份）`);
    }
    // M3.16：套餐子卡行 —— 只认 sub_card_ref + quantity，无 material_id / name
    if (cardType === 3) {
      const ref = (typeof ln.sub_card_ref === 'string') ? ln.sub_card_ref.trim() : '';
      if (!ref) return err('套餐明细行必须提供 sub_card_ref（被引用菜品卡号）');
      cLines.push({ input_type: 1, line_type: 2, sub_card_ref: ref, quantity: qty, line_kind: 'main', group_name: '' });
      continue;
    }
    // M3.3（批次 P0）：录入方式 1=从原料档案选择 / 2=临时手工录入（默认 1）
    const inputType = (ln.input_type === 2) ? 2 : 1;
    // M3.14（R150）：组件类型 line_kind（主料/辅料/调料/半成品/耗材包装）——
    //   · 缺字段 / 空串 ⇒ 按 `main` 兜底（**存量行**没有这个字段，fail-soft；兜底只作用于入参，不回写存量数据）
    //   · 给了**非法值** ⇒ 响亮拒（那是前端 bug；静默降级会让"半份缩放"按错的口径生效）
    // M3.14：分组名 group_name（自由文本，**仅展示折叠用**，引擎不认识 ⇒ 对成本零影响）
    const rawKind = (ln.line_kind === undefined || ln.line_kind === null) ? '' : String(ln.line_kind);
    if (rawKind && LINE_KINDS.indexOf(rawKind) < 0) {
      return err(`明细行 line_kind 非法（当前值：${JSON.stringify(rawKind)}；合法值：${LINE_KINDS.join('/')}）`);
    }
    // 🔴 R896ns：**不再把空值兜成 main**。
    //   改前 `rawKind || 'main'` 让「未分类」与「明确主料」在库里不可区分，
    //   而前端出厂值又恒为 main ⇒ 自动推断永远没机会生效（R678 的意图被两层默认值堵死）。
    //   现在：空串 = 未分类（导出侧按原料名推断），显式值 = 尊重（含老板手选）。
    //   对引擎零影响 —— 成本计算与 line_kind 无关，只有规格缩放（cx_specDerive）读它，
    //   而那边的默认系数本就是 1（kindOf 未命中按 main 处理），行为不变。
    const lineKind = rawKind;
    // R896ns：来源标记（manual=老板手选 / auto=按名推断）。只影响导出分区，
    //   不进任何成本计算。非法值一律当 auto（fail-soft，不因装饰字段拒整卡）。
    const rawSrc = (ln.line_kind_source === undefined || ln.line_kind_source === null) ? '' : String(ln.line_kind_source);
    const kindSource = (rawSrc === 'manual' || rawSrc === 'auto') ? rawSrc : '';
    const groupName = (typeof ln.group_name === 'string') ? ln.group_name.trim().slice(0, 20) : '';
    if (inputType === 2) {
      // 临时手工录入：material_id 为空、不存原料档案；须填名称。
      // 净料单位成本二选一：① 录入时传 unit_price_fen + yield_rate（后端 netUnitCostWan 算）；
      //   ② 复制/编辑回填时传 net_unit_cost（万分整数快照，直接落库，不再重算）。
      if (typeof ln.name !== 'string' || !ln.name.trim()) return err('手工录入行 name 必须是非空字符串');
      const upf = ln.unit_price_fen;
      const yr = ln.yield_rate;
      const nuc = ln.net_unit_cost;
      const hasInput = (upf !== undefined && yr !== undefined);
      const hasSnapshot = (nuc !== undefined);
      if (hasInput && hasSnapshot) return err('手工录入行 unit_price_fen/yield_rate 与 net_unit_cost 二选一，不能同时传');
      if (hasInput) {
        if (typeof upf !== 'number' || !Number.isInteger(upf) || upf < 0) return err('手工录入行 unit_price_fen 必须是非负整数分（JSON number）');
        if (typeof yr !== 'number' || !(yr > 0) || !isFinite(yr) || yr > 100) return err('手工录入行 yield_rate 必须是 (0,100] 的 number');
      } else if (hasSnapshot) {
        if (typeof nuc !== 'number' || !Number.isInteger(nuc) || nuc < 0) return err('手工录入行 net_unit_cost 必须是非负整数（万分快照）');
      } else {
        return err('手工录入行需传 unit_price_fen+yield_rate 或 net_unit_cost（二选一）');
      }
      cLines.push({
        material_id: '', input_type: 2, name: ln.name.trim(), quantity: qty,
        unit_price_fen: hasInput ? upf : undefined, yield_rate: hasInput ? yr : undefined,
        net_unit_cost: hasSnapshot ? nuc : undefined, line_kind: lineKind, line_kind_source: kindSource, group_name: groupName,
        // 🔴 R639：老板填的**原单位口径**（只用于回显还原，不进任何计算）。
        //   改前手工行只留折算后的 net_unit_cost（元/克）⇒ 二次打开显示「0.003 元/克」，
        //   而老板按「3 元/公斤」进货，对克价无感、也看不出涨价。引擎仍只读 net_unit_cost。
        price_unit: typeof ln.price_unit === 'string' ? ln.price_unit.trim().slice(0, 8) : '',
        manual_price_fen: (Number.isInteger(ln.manual_price_fen) && ln.manual_price_fen >= 0) ? ln.manual_price_fen : 0,
        manual_yield: (Number(ln.manual_yield) > 0 && Number(ln.manual_yield) <= 100) ? Number(ln.manual_yield) : 100,
      });
    } else {
      if (typeof ln.material_id !== 'string' || !ln.material_id) {
        return err('明细行 material_id 必须是非空字符串');
      }
      cLines.push({ material_id: ln.material_id, input_type: 1, quantity: qty, line_kind: lineKind, line_kind_source: kindSource, group_name: groupName });
    }
  }

  // R81：mode 白名单 —— 非法值一律**响亮拒**，禁止静默兜底 A。
  // 历史兜底会把 'b' / 2 / 'C' / '' / 缺失 静默当成 A ⇒ 不生成虚拟半成品、忽略 batch_output、
  // 落库 calc_mode:1 ⇒ **成本语义悄悄变错且无任何报错**（本仓唯一"已知会静默算错成本"的开口）。
  if (card.mode !== 'A' && card.mode !== 'B') {
    return err('card.mode 必须是 "A" 或 "B"（当前值：' + JSON.stringify(card.mode === undefined ? null : card.mode) + '）');
  }
  const mode = card.mode;
  const auxFen = (typeof card.aux_fen === 'number') ? card.aux_fen
    // 🔴 R298（B2）：**十进制安全** —— 原式 `Math.round(<元> * 100)` 在半步（真值恰为 x.xx5）会
    //   **少进 1 分**（实测 qty=0.1 × 净料 14500 万分之元 ⇒ 真值 14.5 分，原式取 14）。根因与
    //   `money.yuanToFen` 同一处浮点：`toFixed(10)` 只消 1e-13 量级噪声、不动真实半步。
    //   成本引擎三副本（calcBom / saveCostCard / syncCostCard）**必须同源同口径**。
    : (typeof card.auxYuan === 'number' ? Math.round(Number((card.auxYuan * 100).toFixed(10))) : 0);
  if (!Number.isInteger(auxFen) || auxFen < 0) return err('card.aux_fen/auxYuan 辅料分摊必须是非负值');

  const lossPct = (typeof card.loss_pct === 'number') ? card.loss_pct : 0;
  if (typeof lossPct !== 'number' || !isFinite(lossPct) || lossPct < 0 || lossPct >= 100) {
    return err('card.loss_pct 制作损耗率必须 ∈ [0,100)（%）');
  }

  const batchOutput = (typeof card.batch_output === 'number' && Number.isInteger(card.batch_output) && card.batch_output > 0) ? card.batch_output : 0;
  if (mode === 'B' && !(batchOutput > 0)) return err('模式 B 必须提供 card.batch_output（>0 整数产出量）');
  // 🔴 R926z：模式 B 产出单位（默认「份」= 旧行为；可选 斤/两/克/毫升 → 虚拟原料带真实单位）
  const BATCH_UNITS = ['份', '斤', '两', '克', '毫升'];
  const rawBatchUnit = (typeof card.batch_unit === 'string') ? card.batch_unit.trim() : '';
  if (mode === 'B' && rawBatchUnit && BATCH_UNITS.indexOf(rawBatchUnit) < 0) return err('card.batch_unit 必须是 份/斤/两/克/毫升 之一');
  const batchUnit = rawBatchUnit || '份';

  const priceFen = (typeof card.price_fen === 'number') ? card.price_fen
    : (typeof card.priceYuan === 'number' ? Math.round(Number((card.priceYuan * 100).toFixed(10))) : 0);
  if (!Number.isInteger(priceFen) || priceFen < 0) return err('card.price_fen/priceYuan 建议售价必须是非负值');

  // M3.3（批次 P0）活动特价：可选，非负分（或元 → 分）
  const activityPriceFen = (typeof card.activity_price_fen === 'number') ? card.activity_price_fen
    : (typeof card.activity_price_yuan === 'number' ? Math.round(Number((card.activity_price_yuan * 100).toFixed(10))) : 0);
  if (!Number.isInteger(activityPriceFen) || activityPriceFen < 0) return err('card.activity_price_* 活动特价必须是非负值');

  // 🔴 R853：与 calcBom 同口径，目标毛利率必须 ∈ [0,100)
  const targetMarginPct = (typeof card.target_margin_pct === 'number') ? card.target_margin_pct : 0;
  if (targetMarginPct < 0 || targetMarginPct >= 100) {
    return err('card.target_margin_pct 必须 ∈ [0,100)（%）');
  }

  // M3.15（R150）多规格：`card.specs` = [{spec_key, price_fen?, name?, coef?, enabled?}]。
  //   系数与可读名缺省由 common/specDerive.js::SPEC_PRESETS 补齐（**单源**），落库**快照**。
  //   ⚠️ 合法域见规范 §M3.26 错误表（系数 0~1；spec_key 非空且不重复）。
  // 🔴 R896nt：这是**写侧**（新建版本）⇒ `rejectRetired: true`，半份/小份一律拒收。
  //   读侧（getCostCard/getCardVersions 用 specsFromJson）不传此参数 ⇒ 老卡照样读得出、不报错。
  const specsCheck = sanitizeSpecs(card.specs, { rejectRetired: true });
  if (specsCheck.error) return err(specsCheck.error);

  return {
    error: null,
    shop_id: src.shop_id,
    card: {
      name: card.name.trim(),
      mode: cardType === 3 ? 'A' : mode,   // 套餐固定按份聚合（mode 无意义）
      card_type: cardType,
      lines: cLines,
      auxFen,
      lossPct,
      batchOutput,
      batchUnit: mode === 'B' ? batchUnit : '',
      priceFen,
      activityPriceFen,
      targetMarginPct,
      specs: specsCheck.value,
      card_code: (typeof card.card_code === 'string' && card.card_code) ? card.card_code : '',
      category: (typeof card.category === 'string') ? card.category : '',
      tags: (typeof card.tags === 'string') ? card.tags : '',
      // 🔴 R917：别名（销量表里的其他写法）—— 老板把「红烧肉」在销量表里叫「本店红烧肉」，
      //   不填别名就永远匹配不上。**这是读侧 R913q 起就在读、但写侧从来没存的字段**（死链路）。
      //   入参容忍三种：数组 / JSON 字符串 / 逗号分隔串；统一清洗为**数组**再交给落库层。
      //   ⚠️ 不在这里做「是否与别的卡重名」判断 —— 那要看全店卡片，属于落库阶段（见 index.js）。
      aliases: sanitizeAliases(card.aliases, card.name),
      parent_card_code: (typeof card.parent_card_code === 'string') ? card.parent_card_code : '',
    },
    input: { client_request_id: src.client_request_id || '' },
  };
}

module.exports = { validateInput, sanitizeAliases, ERROR_CODES };