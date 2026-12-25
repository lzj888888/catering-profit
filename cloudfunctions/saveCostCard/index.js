// cloudfunctions/saveCostCard/index.js —— 批次 3 · POC2 成本卡保存（Controller 层 · 写）
//
// 分层归属：
//   Controller：鉴权中间件（批次 0）→ 校验/清洗 → 读原料（DataAdapter，软删自动排除）
//               → 构建快照明细 + 循环预检 + 成本计算（Service 纯函数）
//               → 只 INSERT 新版本（shop_cost_card + shop_cost_card_line 明细行含净料单位成本快照）
//               → 模式 B 自动生成/更新虚拟半成品原料（shop_material，is_virtual=true）。
//
// ⚠️ 铁律：
//   · 成本卡主表**只 INSERT 不 UPDATE**（改 = 另存新版本；版本号自然数递增，经 card_code 关联历史版本）。
//     本实现不翻转 is_latest（查询一律取 card_code 下版本号最大者），真正做到只增不改。
//   · 明细行必须**完整存储当时的净料单位成本快照值**，不得仅存 material_id 做关联（快照隔离本质）。
//   · 循环引用：保存半成品（模式 B）前用 detectCycle 同款 DFS 预检，命中抛 BOM_CYCLE_DETECTED、**数据不入库**。
//   · 幂等：同一 shop_id + client_request_id 重复调用不重复落库，直接返回首次结果。
//
// 🔴 R157：本文件有**两处**「读该店全部成本卡」——第 4 步判环的 loadEdgesFromVirtual（要按 card_code
//   取每张半成品卡的最新版本）与第 8.5 步的免费配额计数（要按 card_code 去重）。两处都必须走
//   `da.listAll()`（分页取全），理由与 getCostCard/checkQuota 相同：`shop_cost_card` 是版本模型
//   （只 INSERT 不 UPDATE），行数 = Σ(各 card_code 的版本数)；用 `da.list()` 时总行数一旦 > 1000，
//   被截断的部分会让**判环漏边**（可能放过 A→B→A 循环引用）与**配额少算**（放大免费档泄漏）。

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopAccess, genId } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { buildComboLines, judgeComboRef } = common.comboDerive;   // M3.16 套餐（派生层单源）
const { buildSnapshotLines, calcCostCard, wouldCreateCycle, judgeCardQuota, netUnitCostWan, pickDependentCards, virtualMaterialFields } = require('./service');
const { validateInput } = require('./validate');

// 🔒 R213 写限流（批次 0 §2.2.5 · openid 维度 60 次/分钟）
//   单源 cloudfunctions/common/rateLimit.js —— 已挂在聚合入口 common.rateLimit 上（sync_common 派生出
//   cx_rateLimit.js，本目录内即有），故本次接线**零 common 改动**、无需重跑 sync_common。
//   ⚠️ store 必须放**模块级单例**：若写在 exports.main 里 `makeRateLimiter(new Map())`，每次调用都是
//      新桶 ⇒ 计数永远为 1 ⇒ 限流恒不触发（零件齐全却等于没接线，正是 R212 挖出的那个盲区）。
//      守卫 tools/check_rate_limit_params.js::A8 把这一点钉死（含"不得在 main 内建 store"的负判据）。
const RATE_STORE = new Map();
const rateLimitCheck = common.rateLimit.makeRateLimiter(RATE_STORE);

// 🔒 R73：重放形态的幂等实现已收回单源 common/idempotency.js::findPriorResult
// （此前本文件内联了一份 getIdempotent，与单源构成"同一语义两份实现"）。
// 键格式同样由单源 shopKey() 统一产出，本文件不再自己拼字符串。

// 构建「虚拟半成品 → 其引用的虚拟半成品 id[]」映射（判环用）。
// 遍历该店虚拟原料，找到每个虚拟对应源半成品成本卡（parent_card_id 关联）的最新版本，收集其引用到的虚拟 id。
async function loadEdgesFromVirtual(da, shopId) {
  const virtRes = await da.list('shop_material', { shop_id: shopId, is_virtual: true });
  const virtuals = (virtRes && virtRes.data) || [];
  const byCardCode = new Map(); // card_code -> 本卡对应的虚拟物料 id
  for (const v of virtuals) {
    if (v.parent_card_id) byCardCode.set(String(v.parent_card_id), String(v.material_id || v.id));
  }
  const edges = new Map(); // virtualId -> [referenced virtualId...]
  // 一次拉全该店所有成本卡，内存里去重按 card_code 取最新版本
  const cardsRes = await da.listAll('shop_cost_card', { shop_id: shopId });
  const latestByCode = new Map();
  for (const c of (cardsRes && cardsRes.data) || []) {
    const cc = c.card_code;
    if (!cc) continue;
    const cur = latestByCode.get(cc);
    if (!cur || (c.version || 0) > (cur.version || 0)) latestByCode.set(cc, c);
  }
  // 对每个最新半成品卡，读它的明细行，找引用到的虚拟 id
  for (const [cc, card] of latestByCode) {
    if (card.calc_mode !== 2) continue; // 仅半成品（模式 B）
    const virtualId = byCardCode.get(cc);
    if (!virtualId) continue;
    const out = [];
    try {
      // ⚠️ 明细行的软删过滤也走 DataAdapter（统一注入 is_deleted=false）
      const lineRes = await da.list('shop_cost_card_line', { shop_id: shopId, cost_card_row_id: card.id });
      for (const ln of ((lineRes && lineRes.data) || [])) {
        // 该行引用的原料是否在本店的虚拟原料集合里
        if (byCardCode.has(ln.material_id) || virtuals.some((v) => String(v.material_id || v.id) === String(ln.material_id))) {
          if (String(ln.material_id) !== virtualId) out.push(String(ln.material_id));
        }
      }
    } catch (e) { /* 明细读取失败不阻断主流程 */ }
    edges.set(virtualId, out);
  }
  return edges;
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const shopId = event && event.shop_id;
  const owner = await assertShopAccess(db, shopId, userId, 'm3_edit');
  if (owner.error) return fail(owner.error, owner.msg);

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  // ===== 3. 幂等预检 =====
  // 🔴 2026-12-22 审计修复（P2）：幂等预检**前移到限流之前** —— 重放请求命中即返回首次结果，
  //   不消耗写额度（旧顺序下网络重试/双击会被限流误伤，正当用户撞 RATE_LIMITED）。
  const da = makeAdapter(db);
  const clientRequestId = v.input.client_request_id;
  if (clientRequestId) {
    const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
    if (prior) return ok(prior); // 重复调用：直接返回首次结果，不重复落库、不计费
  }

  // ===== 2.5 写限流（R213）=====
  //   本函数所有分支皆写库（只 INSERT 新版本 / 软删 / 模式 B 虚拟原料落库）⇒ 无条件计入写限额。
  //   位置说明：放在「通过鉴权 + 通过校验 + 幂等预检」之后 —— 非法请求与重放当场返回，不占用限额；
  //   能走到这里的请求都是会真正落库的，正是限流要保护的对象。
  const rl = await rateLimitCheck(userId);
  if (rl.limited) return fail(rl.code);

  // ===== 3.5. M3.7（批次 P0）软删分支：软删该 card_code 所有版本（is_deleted=true，历史版本不物理删）=====
  // 🔴 R912：成本录入员做死「删除」，只能录/改配方与原料，不可删老板的成本卡。
  if (v.card._delete && owner.role && owner.role !== 'owner') {
    return fail(ERROR_CODES.FORBIDDEN, '成本录入员不可删除成本卡');
  }
  if (v.card._delete) {
    const cardsRes = await da.listIncludingDeleted('shop_cost_card', { shop_id: shopId, card_code: v.card.card_code });
    const versions = (cardsRes && cardsRes.data) || [];
    if (versions.length === 0) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `成本卡 ${v.card.card_code} 不存在`);
    for (const c of versions) {
      await da.softDelete('shop_cost_card', c._id || c.id, userId);
    }
    // 🔴 R926ag：删半成品卡时**级联软删**它自动生成的虚拟原料（is_virtual=true, parent_card_id=card_code）。
    //   为什么：虚拟原料设计上只读、不能单独删（防卡与原料脱节）；删卡不清它 ⇒ 永远删不掉的孤儿
    //   （李老师 2026-12-16 真机：旧「自制牛油锅底」卡生成的虚拟原料在原料库删不掉）。卡没了，影子原料跟着走。
    const virtRes = await da.list('shop_material', { shop_id: shopId, is_virtual: true });
    const vms = ((virtRes && virtRes.data) || []).filter((x) => String(x.parent_card_id) === String(v.card.card_code));
    for (const vm of vms) {
      await da.softDelete('shop_material', vm._id || vm.material_id || vm.id, userId);
    }
    return ok({ shop_id: shopId, card_code: v.card.card_code, deleted: true, versions: versions.length, virtual_deleted: vms.length, client_request_id: clientRequestId || '' });
  }

  // ===== 4. M3.16 套餐（card_type=3）：读子卡 + 校验引用 =====
  const card = v.card;
  const isCombo = card.card_type === 3;
  let comboSnapLines = null;   // 套餐快照明细（喂引擎；非套餐为 null）
  if (isCombo) {
    // 🔴 A10（2026-11-05 · 规范 v1.1 §1）：**删除套餐专属付费墙（m3_combo）**。
    //   套餐就是一张 shop_cost_card，走到本函数末尾的第 8.5 步时**照样受成本卡配额约束**
    //   （按 card_code 去重计数：免费 5 张，付费按套餐表）⇒ 权益已经收到了，不需要第二道墙。
    //   ⚠️ 别在这里补配额判断：配额只允许一个判定点（8.5 步），此处再判 = 第二份真相源。
    //   能力键 `m3_combo` 仍留在 common/entitlement.js::PAID_FEATURES 里（防旧客户端/回滚），
    //   但**已无调用点** —— 「键存在」不等于「有墙」。

    // 读每个子卡的最新版本（同店 card_code 下 version 最大者；软删由 DataAdapter 过滤）
    const comboSubCards = [];
    for (const ln of card.lines) {
      const ref = ln.sub_card_ref;
      const cardsRes = await da.list('shop_cost_card', { shop_id: shopId, card_code: ref });
      const vers = (cardsRes && cardsRes.data) || [];
      let sub = null;
      for (const c of vers) if ((c.version || 0) > (sub ? (sub.version || 0) : -1)) sub = c;
      // 引用校验：版本不存在/已软删/非本店 → SUB_CARD_VERSION_INVALID；子卡是套餐 → COMBO_NEST_NOT_ALLOWED
      const verdict = judgeComboRef(ln, sub);
      if (!verdict.ok) {
        return fail(ERROR_CODES[verdict.code] || verdict.code,
          verdict.code === 'COMBO_NEST_NOT_ALLOWED' ? '套餐里不能引用另一个套餐' : '引用的菜品版本已失效，请重新选择');
      }
      comboSubCards.push({
        card_code: sub.card_code,
        name: sub.name,
        unit_cost_fen: sub.total_cost || 0,   // 子卡单份成本（整数分，该版本锁定值）
        quantity: ln.quantity,
        version: sub.version,
      });
    }
    // 入参变换：子卡成本(分) × 100 → 万分 net_unit_cost，喂同一个 calcCostCard
    comboSnapLines = buildComboLines(comboSubCards);
  }

  // ===== 4b. 读本卡引用的原料（仅非套餐；input_type=1 行；input_type=2 临时手工行不查档案）=====
  const materialsById = new Map();
  let missing = null;
  if (!isCombo) {
    for (const ln of card.lines) {
      if (ln.input_type === 2) continue;               // 手工行无 material_id，不查档案
      if (materialsById.has(String(ln.material_id))) continue;
      // 🔴 R833：da.get 不注入 shop_id ⇒ 必须自己校验取到的原料属于本店，
      //   否则可在自己卡里引用别店 material_id，把别店原料价读进自家成本快照。
      const got = await da.get('shop_material', String(ln.material_id));
      const mat = got && String(got.shop_id || '') === String(shopId || '') ? got : null;
      if (!mat) { missing = ln.material_id; break; }
      materialsById.set(String(ln.material_id), mat);
    }
    if (missing) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `引用的原料 ${missing} 不存在或已软删`);
  }

  // ===== 5. 构建快照明细（含净料单位成本快照）+ 收集引用的虚拟 id =====
  // M3.16：套餐走 buildComboLines 的入参变换（引擎眼里与原料行同形状，引擎一行不改）。
  // M3.3（批次 P0）：input_type=1 行走 buildSnapshotLines（从原料档案取快照）；
  //   input_type=2 行用 netUnitCostWan(单价分, 换算=1, 出成率) 就地算净料单位成本（不查档案、不落档案）。
  //   ⚠️ 不改 buildSnapshotLines / netUnitCostWan 两具名函数，仅在 Controller 层分流合并。
  let snap;
  if (isCombo) {
    snap = { lines: comboSnapLines, childVirtualIds: [] };
  } else {
    try {
      snap = buildSnapshotLines(card.lines.filter((l) => l.input_type !== 2), materialsById);
    } catch (e) {
      if (e && e.code) return fail(e.code, e.message);
      return fail(ERROR_CODES.SYSTEM_ERROR, e && e.message);
    }
    // 手工行快照（按 card.lines 原始顺序与档案行交错合并，保持 sort_order 稳定）
    const manualLines = [];
    for (const ln of card.lines) {
      if (ln.input_type !== 2) continue;
      // 净料单位成本：有 net_unit_cost 快照（复制/回填）直接用；否则 netUnitCostWan(单价分, 1, 出成率) 算
      const nuc = (ln.net_unit_cost !== undefined)
        ? ln.net_unit_cost
        : netUnitCostWan(ln.unit_price_fen, 1, ln.yield_rate);
      manualLines.push({
        material_id: '',
        material_name: ln.name,
        quantity: ln.quantity,
        net_unit_cost: nuc,
        input_type: 2,
        // 任务1（S0）：手工行无原料可查，5 字段按缺省值；yield_rate 有真值就存真值
        brand_spec: '',
        purchase_unit: '',
        purchase_price: 0,
        convert_factor: 0,
        yield_rate: Number(ln.yield_rate) || 0,
        // M3.14（R150）：组件分类 + 分组名（引擎不认识 ⇒ 对成本零影响；在此**只做搬运**）
        // R896ns：**保留空值**，不再兜 main —— 兜了就会让「未分类」与「明确主料」不可区分，
        //   自动推断/R626 手选语义全部失效（本层是「前端 → 快照 → 落库」三段链的中间接缝）。
        line_kind: ln.line_kind || '',
        line_kind_source: ln.line_kind_source || '',
        group_name: ln.group_name || '',
        // 🔴 R640b（真机复测扒出来的）：原单位口径必须**在快照拼装这一层**就带上。
        //   R639 只改了下面「落库」那一层 ⇒ 这里不带 ⇒ `ln.price_unit` 恒 undefined
        //   ⇒ 落库永远空 ⇒ 读回回落克价 ⇒ **等于白改**（老板复测仍然是克数）。
        //   教训：这条链是「前端提交 → validate → 快照拼装 → 落库 → 读回」，
        //   任何一层漏了都白做，判据必须盯**每一层的接缝**，不能只看落库那一行。
        price_unit: ln.price_unit || '',
        manual_price_fen: ln.manual_price_fen || 0,
        manual_yield: ln.manual_yield || 0,
      });
    }
    const mergedLines = [];
    let archiveCursor = 0;
    for (const ln of card.lines) {
      if (ln.input_type === 2) {
        mergedLines.push(manualLines.shift());
      } else {
        // M3.14：档案行的 line_kind/group_name 由**入参**带过来（buildSnapshotLines 是引擎段，一字不改
        //   ⇒ 与手工行同样在本层"搬运"，不在引擎里加字段）
        // R896ns：同样保留空值 + 带上来源标记（见上）。
        mergedLines.push(Object.assign({}, snap.lines[archiveCursor++], {
          input_type: 1,
          line_kind: ln.line_kind || '',
          line_kind_source: ln.line_kind_source || '',
          group_name: ln.group_name || '',
        }));
      }
    }
    snap.lines = mergedLines;
  }

  // 🔴 R912 成本录入员字段保护（写侧）：成员不得改售价/促销价。
  //   成本卡是版本模型（只 INSERT 不 UPDATE），若简单把成员的 priceFen 清零会抹掉老板已设售价；
  //   故服务端沿用该 card_code 最新版的 price_list / price_promo 覆盖入参，引擎、落库、毛利同源一致。
  if (owner.role && owner.role !== 'owner') {
    const existRes = await da.list('shop_cost_card', { shop_id: shopId, card_code: card.card_code });
    let latest = null;
    for (const c of ((existRes && existRes.data) || [])) {
      if (!latest || (c.version || 0) > (latest.version || 0)) latest = c;
    }
    card.priceFen = latest && latest.price_list != null ? latest.price_list : 0;
    card.activityPriceFen = latest && latest.price_promo != null ? latest.price_promo : 0;
  }

  // ===== 6. 循环引用预检（仅半成品"生产/引用半成品"参与；命中即拒、不入库）=====
  if (card.mode === 'B') {
    // 本半成品的虚拟输出 id（编辑时用既有虚拟，新建用临时 id）
    let outputVirtualId = null;
    if (card.card_code) {
      const virtRes = await da.list('shop_material', { shop_id: shopId, is_virtual: true });
      for (const v of ((virtRes && virtRes.data) || [])) {
        if (String(v.parent_card_id) === String(card.card_code)) { outputVirtualId = String(v.material_id || v.id); break; }
      }
    }
    if (!outputVirtualId) outputVirtualId = 'tmp_new_' + genId('vm_');
    const edges = await loadEdgesFromVirtual(da, shopId);
    if (wouldCreateCycle(outputVirtualId, snap.childVirtualIds, edges)) {
      return fail(ERROR_CODES.BOM_CYCLE_DETECTED, '检测到半成品循环引用（A→B→A），禁止保存，数据不入库');
    }
  }

  // ===== 7. 计算成本（Service 纯引擎，口径与 calcBom 完全一致）=====
  let result;
  try {
    result = calcCostCard({
      mode: card.mode,
      lines: snap.lines,
      auxFen: card.auxFen,
      lossPct: card.lossPct,
      batchOutput: card.batchOutput,
      priceFen: card.priceFen,
      targetMarginPct: card.targetMarginPct,
    });
  } catch (e) {
    // R81：引擎对非法 mode 抛 INVALID_PARAM（透传为响亮失败），其余按系统错误兜底
    if (e && e.code) return fail(e.code, e.msg || e.message);
    return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '成本计算失败');
  }

  // ===== 8. 确定 version（只 INSERT，不 UPDATE；最新 = 该 card_code 版本号最大者）=====
  let cardCode = card.card_code;
  let nextVersion = 1;
  const now = nowUtc();
  if (cardCode) {
    const existRes = await da.list('shop_cost_card', { shop_id: shopId, card_code: cardCode });
    for (const c of ((existRes && existRes.data) || [])) {
      if ((c.version || 0) >= nextVersion) nextVersion = (c.version || 0) + 1;
    }
  } else {
    cardCode = cardCode || genId('cc_'); // 新卡：新 card_code，version=1
  }

  // 🔴 R955：付费到期超宽限期后，超额存量成本卡只读（B 方案 · A 语义：冻结 + 标注截止日）
  //   只拦「编辑已有卡」（version≥2）；新建卡走 8.5 配额（超额已被 FREE_LIMIT_EXCEEDED 拦）；
  //   删除（_delete 分支）不拦 —— 删到 ≤ 额度即可自助恢复。判定单源 = common.cardAccessOf。
  if (card.card_code && nextVersion >= 2) {
    try {
      const fpR = await db.collection('feature_permissions').where({ plan_id: 'plan_free' }).limit(1).get();
      const fpD = fpR && fpR.data && fpR.data[0];
      const lim = fpD && fpD.limits;
      if (!lim || lim.cost_card === undefined || lim.cost_card === null) {
        return fail(ERROR_CODES.SYSTEM_ERROR, '配额配置缺失（plan_id=plan_free）');
      }
      const allR = await da.listAll('shop_cost_card', { shop_id: shopId });
      const expAt = await common.entitlement.loadExpireAt(db, shopId);
      const tNow = nowUtc();
      const acc = common.cardAccessOf({
        cards: (allR && allR.data) || [],
        expireAt: expAt, paid: common.isPaid(expAt, tNow), now: tNow, freeLimit: Number(lim.cost_card),
      });
      if (common.isCardReadonly(acc, cardCode)) return fail(ERROR_CODES.CARD_READONLY);
    } catch (e) {
      return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '只读判定失败');
    }
  }

  // ===== 8.2. R917：别名冲突预检（必须在落库前、且只报不拦）=====
  //   为什么只报不拦：别名撞车不像「mode 非法」那样会让成本算错 ——
  //   引擎算的是这张卡自己的成本，别名只影响「销量表哪一行算到这张卡」。
  //   拦下来会让老板保存不了卡（更糟），但不说又变成「填了没生效」（R913q 的病）。
  //   ⇒ 策略：**照常保存**，把冲突放进返回值 `alias_conflicts`，由页面明确提示「这个别名已经属于另一道菜」。
  //   ⚠️ 只在「该别名已被别的 card_code 占用」时记一条；同一 card_code 的历史版本不算冲突。
  const aliasConflicts = [];
  if ((card.aliases || []).length) {
    try {
      const idx = common.buildDishCardIndex
        ? common.buildDishCardIndex(((await da.listAll('shop_cost_card', { shop_id: shopId })) || {}).data || [])
        : null;
      if (idx) {
        for (const a of card.aliases) {
          const nm = common.dishKey.normalizeDishName(a);
          const owner = nm ? idx.nameToCode.get(nm) : '';
          if (owner && owner !== cardCode) {
            const oc = idx.latestByCode.get(owner) || {};
            aliasConflicts.push({ alias: a, owner_code: owner, owner_name: oc.name || '' });
          }
        }
      }
    } catch (e) { /* 预检失败不影响主流程：别名冲突是提示级信息，不是保存前提 */ }
  }

  // ===== 8.5. M3.22（批次 A1）写侧真拦截：免费配额/硬上限 =====
  // 只有**新逻辑卡**才占额度（card_code 为空 = 新卡；或该 shop_id 下该 card_code 无在库版本 = version=1）；
  // 已存在卡号的「追加新版本」（version≥2）不占额度。
  // 维度 = shop_id（与 checkQuota/index.js 成本卡维度同口径：card_code 去重、版本不计、软删由 DataAdapter 过滤）。
  // 🔴 R643（会审 R636 段1）：保存成功后要能告诉老板「还能建 N 张」，
  //   所以配额余量必须**出参**带出去。改前只在超额时拦、从不告知余量 ⇒
  //   老板到第 21 张才第一次知道有额度这回事（事后剥夺，体验最差的一档）。
  let quotaOut = null;
  if (!card.card_code || nextVersion === 1) {
    let limits = null;
    try {
      const fpRes = await db.collection('feature_permissions').where({ plan_id: 'plan_free' }).limit(1).get();
      const fp = fpRes && fpRes.data && fpRes.data[0];
      limits = fp && fp.limits;
    } catch (e) { /* 读配置异常 → 视为缺失，走下方 SYSTEM_ERROR 响亮失败 */ }
    if (!limits || typeof limits !== 'object') {
      return fail(ERROR_CODES.SYSTEM_ERROR, '配额配置缺失（plan_id=plan_free）');
    }
    // M3.28（批次 Q2）：同上口径（只计可算数，草稿不占额度；`!== 'draft'` 兼容无该字段的存量行）
    const cardsRes = await da.listAll('shop_cost_card', { shop_id: shopId });
    const codes = new Set();
    for (const c of ((cardsRes && cardsRes.data) || [])) {
      if (!c.card_code) continue;
      if (c.calc_status === 'draft') continue;
      codes.add(c.card_code);
    }
    const activeCount = codes.size;
    let verdict;
    let paidForQuota = false;
    try {
      // 🔴 R215b：付费判定走单源（只读 expire_at）
      const paid = common.isPaid(await common.entitlement.loadExpireAt(db, shopId));
      paidForQuota = paid;
      verdict = judgeCardQuota(limits, activeCount, paid);
    } catch (e) {
      return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '配额判定失败');
    }
    if (verdict.hit_hard_limit) {
      return fail(ERROR_CODES.HARD_CAP_EXCEEDED);   // 文案由前端 msgOf(code) 映射（禁硬编码中文）
    }
    if (verdict.hit_free_limit) {
      return fail(ERROR_CODES.FREE_LIMIT_EXCEEDED); // 文案由前端 msgOf(code) 映射（禁硬编码中文）
    }
    // 未超限：本次保存**会**占掉一个额度 ⇒ 余量按 activeCount+1 算
    const usedAfter = activeCount + 1;
    quotaOut = {
      used: usedAfter,
      limit: Number(limits.cost_card) || 0,
      remain: Math.max(0, (Number(limits.cost_card) || 0) - usedAfter),
      is_paid: !!paidForQuota,
    };
  }

  // 🔴 R786（交叉审计 F2）：把「这张卡的成本可不可信」在**写入时**定下来。
  //   为什么不在读的时候算：getDishReview 只读 shop_cost_card（不读明细行），
  //   而可信度必须看每一行的净料成本 —— 写时算一次，读侧零额外查询。
  //   判据与 getCostCard/resolve.js::assessCardTrust 同口径（无有效行 ⇒ 不可信）。
  const trustMissing = [];
  if (snap.lines.length === 0) trustMissing.push('明细行');
  else if (!snap.lines.some((l) => (Number(l.quantity) || 0) > 0 && (Number(l.net_unit_cost) || 0) > 0)) trustMissing.push('有效用量/成本');

  const createdBy = userId;
  const cardDoc = {
    card_code: cardCode,
    version: nextVersion,
    shop_id: shopId,
    // M3.28（批次 Q2）：可算状态位。本函数是"先算后插"，故所有经此落库的行必然是 'calculated'。
    //   'draft' 目前**无任何生产者**（尚无"只存不算"的入口），此字段是为将来草稿态预留的空间 + 计数口径的锚点。
    //   ⚠️ 计数侧按 `!== 'draft'` 兼容存量（见 checkQuota/index.js 注释），新增也必须显式赋值，不可依赖默认值。
    calc_status: 'calculated',
    // R786：成本可信度（true=有行成本是 0/缺 ⇒ 毛利率不可信）。存量卡无此字段 ⇒ 读侧按 total_cost>0 兜底
    cost_untrusted: trustMissing.length > 0,
    cost_missing: trustMissing,
    name: card.name,
    category: card.category || '',
    tags: card.tags || '',
    // 🔴 R917：别名落库（**JSON 数组字符串**，与 getDishReview 的解析口径一致）。
    //   之前这个字段谁都没写 ⇒ 读侧 `JSON.parse(c.aliases || '[]')` 永远拿空数组，
    //   「填了别名永不生效」是死链路，不是配置问题。读取侧已就位，这里补齐写入。
    //   ⚠️ 存字符串不存数组：云数据库对数组字段的查询/比较容易踩坑，且历史契约就是字符串。
    aliases: JSON.stringify(card.aliases || []),
    // M3.16（批次 C）：卡片类型（1=单品 / 3=套餐）。存量卡缺字段时 getCostCard 按 1 兜底（fail-soft）。
    card_type: card.card_type || 1,
    calc_mode: card.mode === 'B' ? 2 : 1,
    batch_output: card.mode === 'B' ? card.batchOutput : null,
    batch_unit: card.mode === 'B' ? (card.batchUnit || '份') : null,
    loss_rate: card.lossPct,
    aux_cost: card.auxFen,
    price_list: card.priceFen,
    price_promo: card.activityPriceFen || 0,   // M3.3：活动特价（分，0=未设）
    total_cost: result.unit_cost_fen, // 落库必须为整数分（INT）
    material_total_fen: result.material_total_fen,
    gross_profit_fen: result.gross_profit_fen,
    gross_margin_pct: result.gross_margin_pct,
    reverse_price_fen: result.reverse_price_fen,
    parent_card_id: card.parent_card_code || '',
    created_by: createdBy,
    client_request_id: clientRequestId || '',
    // M3.15（R150）：多规格定义**快照**落库（TEXT/JSON 数组）。
    //   🔴 只存「定义」（name/coef/price_fen），**不存规格成本** —— 规格成本是展示/试算值，
    //      绝不写进 total_cost（规范 M3.15 硬约束 ②）。
    specs_json: common.specsToJson(card.specs),
  };

  // ===== 9. 落库（只 INSERT）=====
  const cardInsert = await da.insert('shop_cost_card', cardDoc);
  const cardRowId = cardInsert && cardInsert._id;
  const lineRows = [];
  if (cardRowId) {
    for (let i = 0; i < snap.lines.length; i++) {
      const ln = snap.lines[i];
      await da.insert('shop_cost_card_line', {
        cost_card_row_id: cardRowId,
        card_code: cardCode,
        card_version: nextVersion,
        shop_id: shopId,
        material_id: ln.material_id,
        material_name: ln.material_name,     // 快照：名称
        quantity: ln.quantity,               // 用量（g 或 份）
        net_unit_cost: ln.net_unit_cost,     // 快照：净料单位成本（万分整数）★快照隔离本体
        // 任务1（S0）：快照补 5 字段（brand_spec/purchase_unit/purchase_price 分/convert_factor/yield_rate）
        brand_spec: ln.brand_spec || '',
        purchase_unit: ln.purchase_unit || '',
        purchase_price: ln.purchase_price || 0,
        convert_factor: ln.convert_factor || 0,
        yield_rate: ln.yield_rate || 0,
        line_net_cost: result.lines[i].line_net_cost_fen,
        input_type: ln.input_type || 1,      // M3.3：按行真实值（1=档案 / 2=临时手工）
        // M3.16（批次 C）：套餐子卡行（line_type=2）—— 记录 sub_card_ref（子卡逻辑卡号）+ sub_version（锁定版本）。
        //   子卡后续升版不影响本套餐（锁版本 D5）；原料行/手工行落 line_type=1 / 空引用。
        line_type: ln.line_type || 1,        // 1 = 原料行 / 2 = 子卡行
        sub_card_ref: ln.sub_card_ref || '',
        sub_version: ln.sub_version || 0,
        // M3.14（R150）：组件分类 + 分组名（**引擎不读**；成本合计一分不变，分组只是视图）
        // 🔴 R896ns：保留空值（不再 `|| 'main'`）。空 = 未分类，导出侧按原料名推断；
        //   兜成 main 会让「未分类」与「明确主料」永久不可区分，自动推断也就永远没机会生效。
        line_kind: ln.line_kind || '',
        line_kind_source: ln.line_kind_source || '',
        // R896ns：基准单位（克/毫升/个）随快照落库 —— 克数表要写「用量｜单位」，
        //   没有它只能从采购单位推族（「瓶」→个），会把「生抽 15 毫升」印成「15 个」。
        base_unit: ln.base_unit || '',
        group_name: ln.group_name || '',
        // 🔴 R639：老板填的原单位口径（只供二次打开时还原显示，**引擎不读**）。
        //   net_unit_cost 仍是唯一计算依据 ⇒ 成本一分不变。
        price_unit: ln.price_unit || '',
        manual_price_fen: ln.manual_price_fen || 0,
        manual_yield: ln.manual_yield || 0,
        sort_order: i + 1,
      });
      lineRows.push({
        material_id: ln.material_id,
        net_unit_cost: ln.net_unit_cost,
        line_net_cost_fen: result.lines[i].line_net_cost_fen,
      });
    }
  }

  // ===== 10. 模式 B：自动生成 / 更新虚拟半成品原料（shop_material，is_virtual=true）=====
  let virtualMaterialId = null;
  if (card.mode === 'B') {
    // 既有虚拟（上次同卡）→ 更新其"每份成本"；否则新建
    let vm = null;
    if (cardCode) {
      const virtRes = await da.list('shop_material', { shop_id: shopId, is_virtual: true });
      vm = ((virtRes && virtRes.data) || []).find((x) => String(x.parent_card_id) === String(cardCode)) || null;
    }
    // 🔴 R926z：按 batch_unit（份/斤/两/克/毫升）生成虚拟原料真实单位与精度字段
    const vmFields = virtualMaterialFields(result.batch_total_fen, result.unit_cost_fen, card.batchOutput, card.batchUnit);
    if (vm) {
      // 🔴 round116 同族修复：`vm` 来自 `da.list()`（含 `_id`）⇒ 必须优先用 `_id`；
      //   原写法用业务 `id` ⇒ 真云静默 0 行。
      await db.collection('shop_material').doc(vm._id || vm.id || vm.material_id).update({
        data: Object.assign({ name: card.name }, vmFields, { updated_at: now, is_deleted: false }),
      });
      virtualMaterialId = String(vm.material_id || vm.id);
    } else {
      virtualMaterialId = genId('vm_');
      await da.insert('shop_material', Object.assign({
        material_id: virtualMaterialId,
        id: virtualMaterialId,
        shop_id: shopId,
        name: card.name,
        brand_spec: '半成品',
        is_virtual: true,
        parent_card_id: cardCode,
      }, vmFields));
    }
  }

  // 🔴 R786（交叉审计 F4）：保存**半成品**后，引用它虚拟原料的成品卡也不会跟着变（快照隔离）。
  //   改前只有 syncCostCard 返回 dependent_cards（R784），**保存这条路一个字都不提示** ⇒
  //   老板改完红油配方以为 10 道菜都更新了，实际全是旧成本 —— 而且"改配方"比"点同步"更自然、更常见。
  //   纪律同 R784：只**报出**名单，绝不自动级联改卡（一次悄悄改 10 张卡比不改更危险）。
  //   ⚠️ 只在真的更新了虚拟原料时才算（virtualMaterialId 非空）——普通菜保存不做这两次全表查询。
  let dependentCards = [];
  if (virtualMaterialId) {
    try {
      const allRes = await da.listAll('shop_cost_card', { shop_id: shopId });
      const lineRes = await da.listAll('shop_cost_card_line', { shop_id: shopId, material_id: virtualMaterialId });
      // 选卡规则单源：service.js::pickDependentCards（与 syncCostCard 同字副本，守卫 ⑭ 对拍）
      dependentCards = pickDependentCards((allRes && allRes.data) || [], (lineRes && lineRes.data) || [], virtualMaterialId, cardCode);
    } catch (e) {
      // fail-soft：依赖查不到不能把保存本身搞失败（卡已经落库了）
      dependentCards = [];
    }
  }

  const out = {
    shop_id: shopId,
    card_code: cardCode,
    version: nextVersion,
    // 🔴 R387：与 getCostCard 同一形状（kind + 业务键），不暴露库内主键
    inputs_ref: { kind: 'cost_card', card_code: cardCode, version: nextVersion },
    card_row_id: cardRowId,
    total_cost_fen: result.unit_cost_fen,      // 整数分锚点
    material_total_fen: result.material_total_fen,
    gross_profit_fen: result.gross_profit_fen,
    gross_margin_pct: result.gross_margin_pct,
    reverse_price_fen: result.reverse_price_fen,
    lines: lineRows,
    virtual_material_id: virtualMaterialId,
    dependent_cards: dependentCards,   // R786：只报出不改卡（前端据此提示「去同步」）
    client_request_id: clientRequestId || '',
    quota: quotaOut,        // R643：{used, limit, remain, is_paid}；编辑已有卡（不占额度）时为 null
    // 🔴 R917：别名冲突（提示级，不影响保存成功）。空数组 = 没冲突。
    //   页面必须显式显示（否则「填了别名却没生效」又变成静默失败）。
    alias_conflicts: aliasConflicts.length ? aliasConflicts : [],
  };

  // 幂等登记：键必须走单源 shopKey()，与上面 findPriorResult 的**查重键同源** ——
  // 两处若各自拼字符串，就会出现「登记了却查不到」的静默失效（幂等看着有、实际没有）。
  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'SAVE_COST_CARD',
        operator_type: 'user',
        operator_id: userId,
        shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }

  return ok(out);
};